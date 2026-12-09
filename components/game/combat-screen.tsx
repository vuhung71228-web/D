"use client"

import { useEffect, useMemo, useRef, useState, useCallback, memo } from "react"
import { useGame, useGameSelector, useGameActions } from "@/lib/game/state/store"
import { canCastSkill, warFireStage, warFireDmgPct, warFireHealReduction, WAR_FIRE_START_ROUND, WAR_FIRE_MAX_STAGE } from "@/lib/game/engine/combat"
import { ITEMS_BY_ID } from "@/lib/game/data/items"
import { HEROES_BY_ID } from "@/lib/game/data/heroes"
import { RARITY_BG_CLASS, RARITY_TEXT_CLASS } from "@/lib/game/data/rarity"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { useAvatar } from "@/hooks/use-avatar"
import { getHeroAvatarImgClass } from "@/lib/game/avatar/resolve-avatar"
import { useSound, useMusicPlayer } from "@/hooks/use-sound"
import type { VfxEvent } from "@/hooks/use-vfx"
import { preloadAvatars } from "@/lib/game/avatar/avatar-cache"
import { CombatArenaCanvas, type CombatArenaCanvasHandle } from "@/components/game/combat-arena-canvas"
import {
  parseCombatLogLine,
  resolveSkillAnimation,
  resolveBasicAttackAnimation,
  type SkillAnimSpec,
  type ProjectileKind,
  type UltCutsceneKind,
} from "@/lib/game/vfx/skill-vfx-map"
import {
  Sword, Shield, Sparkles, Crosshair, Heart, Zap,
  FlaskConical, X, Wind, Swords, ChevronRight,
  AlertTriangle, Star, ChevronDown,
  BarChart2, ScrollText, Eye, Info, Dna,
  ArrowUp, ArrowDown, Crown, Skull,
  Flame, Snowflake, Sun, Moon, Anchor, Waves, Leaf, Clock, Orbit,
} from "lucide-react"
import { PASSIVES } from "@/lib/game/data/skills"
import { BLESSINGS_BY_ID } from "@/lib/game/data/blessings"
import { SkillEmblem } from "@/components/game/skill-emblem"
import { ItemArtwork } from "@/components/game/item-artwork"
import { INDIE_ART } from "@/components/game/indie-art"
import type { BattleUnit, Skill } from "@/lib/game/types"

const ROLE_ICON = {
  warrior: Sword, assassin: Zap, mage: Sparkles,
  marksman: Crosshair, tank: Shield, support: Heart,
}
const ROLE_LABEL: Record<string, string> = {
  warrior: "Chiến Binh", assassin: "Sát Thủ", mage: "Pháp Sư",
  marksman: "Xạ Thủ", tank: "Hộ Vệ", support: "Hỗ Trợ",
}

function hpFillClass(pct: number): string {
  if (pct > 0.6) return "hp-fill-high"
  if (pct > 0.3) return "hp-fill-mid"
  return "hp-fill-low"
}
// ── Status effect descriptions for tooltip popup ─────────────────────────────
const STATUS_DESCRIPTIONS: Record<string, { name: string; icon: string; desc: string; type: "buff" | "debuff" | "neutral" }> = {
  burn:    { name: "Bỏng",       icon: "🔥", desc: "Mất HP mỗi lượt (phép thuật). Không stack. Giảm heal nhận -40%. Mạnh hơn khi HP cao.", type: "debuff" },
  poison:  { name: "Độc",        icon: "☠",  desc: "Mất HP mỗi lượt (sát thương thật). Có thể stack, mỗi stack tăng 30% sát thương.", type: "debuff" },
  bleed:   { name: "Chảy Máu",  icon: "🩸", desc: "Mất HP mỗi lượt (vật lý, xuyên giáp). Không stack, leo thang +25%/lượt.", type: "debuff" },
  stun:    { name: "Choáng",     icon: "💫", desc: "Bị bỏ qua lượt, không thể hành động.", type: "debuff" },
  shield:  { name: "Khiên",      icon: "🛡", desc: "Hấp thụ sát thương nhận vào. Giá trị là % HP tối đa được bảo vệ.", type: "buff" },
  taunt:   { name: "Khiêu Khích",icon: "📣", desc: "70% xác suất khiến địch tấn công vào đơn vị này.", type: "buff" },
  regen:   { name: "Hồi Sinh",   icon: "💚", desc: "Hồi HP mỗi lượt dựa trên % HP tối đa.", type: "buff" },
  atkUp:   { name: "Tăng Công",  icon: "⬆", desc: "Tăng sát thương vật lý/phép thuật gây ra.", type: "buff" },
  atkDown: { name: "Giảm Công",  icon: "⬇", desc: "Giảm sát thương vật lý/phép thuật gây ra.", type: "debuff" },
  defUp:   { name: "Tăng Thủ",   icon: "🔰", desc: "Tăng lượng giáp phòng thủ, giảm sát thương vật lý nhận vào.", type: "buff" },
  defDown: { name: "Giảm Thủ",   icon: "⚠", desc: "Giảm lượng giáp phòng thủ, tăng sát thương vật lý nhận vào.", type: "debuff" },
  spdUp:   { name: "Tăng Tốc",   icon: "💨", desc: "Tăng tốc độ, có thể cải thiện thứ tự lượt và đòn bổ sung.", type: "buff" },
  spdDown: { name: "Giảm Tốc",   icon: "🐢", desc: "Giảm tốc độ, ảnh hưởng thứ tự lượt và đòn bổ sung.", type: "debuff" },
  warFire: { name: "Chiến Hỏa",  icon: "⚔️🔥", desc: "Lửa chiến trường leo thang! Gây sát thương thật mỗi vòng và giảm hiệu quả hồi máu. Không thể xóa bỏ.", type: "debuff" },
}

const STATUS_COLOR: Record<string, string> = {
  burn: "bg-orange-500/20 border-orange-500/50 text-orange-300",
  poison: "bg-green-700/20 border-green-700/50 text-green-400",
  bleed: "bg-red-600/20 border-red-600/50 text-red-300",
  stun: "bg-yellow-500/20 border-yellow-500/50 text-yellow-300",
  shield: "bg-sky-500/20 border-sky-500/50 text-sky-300",
  taunt: "bg-orange-600/20 border-orange-500/60 text-orange-200",
  regen: "bg-emerald-500/20 border-emerald-500/50 text-emerald-300",
  atkUp: "bg-blue-500/20 border-blue-500/50 text-blue-300",
  atkDown: "bg-red-500/20 border-red-500/50 text-red-300",
  defUp: "bg-cyan-500/20 border-cyan-500/50 text-cyan-300",
  defDown: "bg-orange-500/20 border-orange-500/50 text-orange-300",
  spdUp: "bg-violet-500/20 border-violet-500/50 text-violet-300",
  spdDown: "bg-slate-500/20 border-slate-500/50 text-slate-300",
  warFire: "bg-red-700/30 border-red-600/70 text-red-200 status-warfire",
}
const STATUS_ICON: Record<string, string> = {
  burn: "🔥", poison: "☠", bleed: "🩸", stun: "💫",
  shield: "🛡", taunt: "📣", regen: "💚", atkUp: "⬆", atkDown: "⬇",
  defUp: "🔰", defDown: "⚠", spdUp: "💨", spdDown: "🐢",
  warFire: "⚔️🔥",
}
function hpBarColor(pct: number): string {
  if (pct > 0.6) return "bg-emerald-500"
  if (pct > 0.3) return "bg-amber-500"
  return "bg-rose-500"
}

function fmtShortNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}k`
  return n.toLocaleString()
}

// ── Damage Stats ─────────────────────────────────────────────────────────────
interface DmgStat { uid: string; name: string; side: "player" | "enemy"; dmg: number; heal: number; taken: number; rarity: string }

const DamageStatsPanel = memo(function DamageStatsPanel({ units, dmgMap }: {
  units: BattleUnit[]
  dmgMap: Record<string, { dmg: number; heal: number; taken: number }>
}) {
  const stats: DmgStat[] = units.map(u => ({
    uid: u.uid,
    name: u.name.split(" ")[0],
    side: u.side as "player" | "enemy",
    dmg: dmgMap[u.uid]?.dmg ?? 0,
    heal: dmgMap[u.uid]?.heal ?? 0,
    taken: dmgMap[u.uid]?.taken ?? 0,
    rarity: u.rarity,
  }))

  const playerStats = stats.filter(s => s.side === "player").sort((a, b) => b.dmg - a.dmg)
  const enemyStats  = stats.filter(s => s.side === "enemy").sort((a, b) => b.dmg - a.dmg)
  const maxDmg = Math.max(...stats.map(s => s.dmg), 1)
  const maxTaken = Math.max(...stats.map(s => s.taken), 1)

  const Row = ({ s }: { s: DmgStat }) => (
    <div className="space-y-0.5">
      <div className="flex items-center justify-between gap-1">
        <span className={cn("text-[9px] font-fantasy font-bold truncate max-w-[60px]", RARITY_TEXT_CLASS[s.rarity])}>
          {s.name}
        </span>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {s.heal > 0 && (
            <span className="text-[8px] text-emerald-400 font-mono">+{s.heal.toLocaleString()}💚</span>
          )}
          {s.taken > 0 && (
            <span className="text-[8px] text-sky-400 font-mono">↙{s.taken.toLocaleString()}🛡</span>
          )}
          <span className={cn("text-[9px] font-mono font-bold", s.side === "player" ? "text-rose-400" : "text-orange-400")}>
            {s.dmg.toLocaleString()}⚔
          </span>
        </div>
      </div>
      {/* Dealt bar */}
      <div className="h-1 bg-muted/40 rounded-full overflow-hidden">
        <div
          className={cn("h-full rounded-full transition-all duration-500", s.side === "player" ? "bg-rose-500" : "bg-orange-500")}
          style={{ width: `${(s.dmg / maxDmg) * 100}%` }}
        />
      </div>
      {/* Taken bar */}
      {s.taken > 0 && (
        <div className="h-0.5 bg-muted/30 rounded-full overflow-hidden">
          <div
            className="h-full rounded-full bg-sky-500/70 transition-all duration-500"
            style={{ width: `${(s.taken / maxTaken) * 100}%` }}
          />
        </div>
      )}
    </div>
  )

  return (
    <div className="space-y-2.5 px-2.5 py-2">
      {/* Legend */}
      <div className="flex items-center gap-3 text-[7px] text-muted-foreground border-b border-border/30 pb-1.5">
        <span className="flex items-center gap-0.5"><span className="inline-block w-2 h-1 rounded bg-rose-500 mr-0.5"/>⚔ Gây ra</span>
        <span className="flex items-center gap-0.5"><span className="inline-block w-2 h-0.5 rounded bg-sky-500/70 mr-0.5"/>🛡 Nhận vào</span>
        <span className="flex items-center gap-0.5 text-emerald-400">💚 Hồi máu</span>
      </div>
      {/* Player team */}
      <div>
        <p className="text-[7px] uppercase tracking-widest text-primary/60 font-fantasy mb-1.5 flex items-center gap-1">
          <Shield className="size-2.5" />Đồng minh
        </p>
        <div className="space-y-1.5">
          {playerStats.map(s => <Row key={s.uid} s={s} />)}
          {playerStats.length === 0 && <p className="text-[9px] text-muted-foreground italic">–</p>}
        </div>
      </div>
      {/* Enemy team */}
      <div>
        <p className="text-[7px] uppercase tracking-widest text-destructive/60 font-fantasy mb-1.5 flex items-center gap-1">
          <Sword className="size-2.5" />Kẻ địch
        </p>
        <div className="space-y-1.5">
          {enemyStats.map(s => <Row key={s.uid} s={s} />)}
          {enemyStats.length === 0 && <p className="text-[9px] text-muted-foreground italic">–</p>}
        </div>
      </div>
    </div>
  )
})

// ── Turn Order Preview (Portrait Timeline) ───────────────────────────────────
const TurnOrderChip = memo(function TurnOrderChip({ unit, isActive }: { unit: BattleUnit; isActive: boolean }) {
  const Icon = ROLE_ICON[unit.role] || Sword
  const tpl = HEROES_BY_ID[unit.templateId]
  const avatarSrc = useAvatar(tpl ? {
    templateId: unit.templateId, name: unit.name, role: unit.role,
    rarity: unit.rarity, origins: unit.origins, isEnemy: unit.side === "enemy", flavor: tpl.flavor,
  } : null)
  const isUltReady = unit.energy >= unit.energyMax
  const dead = unit.hp <= 0

  return (
    <div className={cn(
      "flex items-center gap-1 pl-0.5 pr-1.5 sm:pl-1 sm:pr-2 py-0.5 rounded-lg border flex-shrink-0 transition-transform duration-200",
      isActive
        ? "bg-[#e2b154]/22 border-[#e2b154]/85 scale-[1.04]"
        : unit.side === "enemy"
          ? "bg-[#2e161d]/75 border-[#e05d4e]/35"
          : "bg-[#161c2c]/85 border-[#7ab6e8]/30",
      dead && "opacity-30 grayscale",
    )}>
      {isActive && <ChevronRight className="size-2.5 sm:size-3 text-amber-300 -mr-0.5 shrink-0" />}
      <div className={cn(
        "size-4 sm:size-5 rounded-full overflow-hidden border grid place-items-center shrink-0 bg-background/70",
        isActive ? "border-amber-300" : unit.side === "enemy" ? "border-rose-400/50" : "border-sky-400/50",
      )}>
        {avatarSrc
          ? <img src={avatarSrc} alt={unit.name} referrerPolicy="no-referrer" className={getHeroAvatarImgClass(unit.templateId)} />
          : <Icon className={cn("size-2.5", RARITY_TEXT_CLASS[unit.rarity])} />
        }
      </div>
      <span className={cn("font-combat-title text-[9px] sm:text-[10px] font-bold tracking-tight whitespace-nowrap", isActive ? "text-amber-200" : unit.side === "enemy" ? "text-rose-200" : "text-slate-200")}>
        {unit.isBoss && "👑 "}
        {unit.name.split(" ")[0]}
      </span>
      {isUltReady && !dead && <span className="text-[8px] text-fuchsia-300 leading-none">★</span>}
    </div>
  )
})

const TurnOrderBar = memo(function TurnOrderBar({ combat }: { combat: NonNullable<ReturnType<typeof useGame>["state"]["combat"]> }) {
  const upcoming = useMemo(() => {
    return combat.order
      .slice(combat.activeUnitIndex, combat.activeUnitIndex + 8)
      .map(uid => combat.units.find(u => u.uid === uid))
      .filter(Boolean) as BattleUnit[]
  }, [combat.order, combat.activeUnitIndex, combat.units])

  return (
    <div className="turn-order-bar flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 [@media(max-height:540px)]:py-0.5 overflow-x-auto flex-shrink-0">
      <span className="text-[8px] sm:text-[9px] uppercase tracking-widest text-amber-300/80 mr-0.5 sm:mr-1 flex-shrink-0 font-combat-title font-bold">
        Lượt
      </span>
      {upcoming.map((u, i) => (
        <TurnOrderChip key={`${u.uid}-${i}`} unit={u} isActive={i === 0} />
      ))}
    </div>
  )
})

// ── Enemy Inspect Modal ──────────────────────────────────────────────────────
const STAT_LABELS: Record<string, { label: string; icon: string; color: string }> = {
  atk:      { label: "Vật lý",    icon: "⚔",  color: "text-red-400" },
  mag:      { label: "Phép thuật", icon: "✦",  color: "text-violet-400" },
  def:      { label: "Phòng thủ", icon: "🛡",  color: "text-sky-400" },
  res:      { label: "Kháng phép", icon: "🔰",  color: "text-indigo-400" },
  spd:      { label: "Tốc độ",    icon: "💨",  color: "text-green-400" },
  crit:     { label: "Crit",      icon: "💥",  color: "text-amber-400" },
  critDmg:  { label: "Crit DMG",  icon: "🎯",  color: "text-orange-400" },
  acc:      { label: "Chính xác", icon: "🏹",  color: "text-emerald-400" },
  eva:      { label: "Né tránh",  icon: "🌬",  color: "text-cyan-400" },
  lifesteal:{ label: "Hút máu",   icon: "🩸",  color: "text-rose-400" },
}

const RARITY_LABEL: Record<string, string> = {
  common: "Thường", rare: "Hiếm", epic: "Sử Thi",
  legendary: "Huyền Thoại", mythic: "Thần Thoại",
  celestial: "Thiên Thể", transcendent: "Siêu Việt",
  divine: "Thần Thánh", primordial: "Nguyên Thủy",
}
const ORIGIN_LABEL: Record<string, string> = {
  human: "Người", elf: "Tiên", demon: "Quỷ", undead: "Linh Hồn",
  dragon: "Rồng", beast: "Thú", spirit: "Thần Linh", machine: "Máy Móc",
  divine: "Thần Thánh", primordial: "Nguyên Thủy",
}

function HeroInspectModal({ unit, onClose }: { unit: BattleUnit; onClose: () => void }) {
  const tpl = HEROES_BY_ID[unit.templateId]
  const Icon = ROLE_ICON[unit.role] || Sword
  const isEnemy = unit.side === "enemy"
  const avatarSrc = useAvatar(tpl ? {
    templateId: unit.templateId, name: unit.name, role: unit.role,
    rarity: unit.rarity, origins: unit.origins, isEnemy, flavor: tpl.flavor,
  } : null)
  const [tab, setTab] = useState<"stats" | "skills" | "equip">("stats")
  const [statusPopup, setStatusPopup] = useState<{ kind: string; name: string; value: number; turns: number } | null>(null)

  const passive = unit.passiveId ? PASSIVES[unit.passiveId] : null
  const blessing = unit.blessingPactId ? BLESSINGS_BY_ID[unit.blessingPactId] : null

  const hpPct = unit.hpMax > 0 ? (unit.hp / unit.hpMax) * 100 : 0
  const shieldStatuses = unit.statuses.filter(s => s.kind === "shield" && s.value > 0)
  const totalShieldPct = shieldStatuses.reduce((acc, s) => acc + s.value, 0)
  const shieldHp = Math.round(unit.hpMax * totalShieldPct)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-2.5 sm:p-4 bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className={cn(
          "relative w-full max-w-sm sm:max-w-md max-h-[92dvh] flex flex-col rounded-2xl border-2 bg-card/95 shadow-2xl overflow-hidden",
          RARITY_BG_CLASS[unit.rarity],
        )}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center gap-3 p-3 sm:p-4 border-b border-border/60 shrink-0">
          <div className={cn("size-12 sm:size-14 rounded-xl border-2 overflow-hidden flex-shrink-0 bg-background/60", RARITY_BG_CLASS[unit.rarity])}>
            {avatarSrc
              ? <img src={avatarSrc} alt={unit.name} className={getHeroAvatarImgClass(unit.templateId)} />
              : <Icon className={cn("size-6 m-auto mt-3 sm:mt-4", RARITY_TEXT_CLASS[unit.rarity])} />
            }
          </div>
          <div className="flex-1 min-w-0">
            <p className={cn("font-fantasy text-base font-bold leading-tight", RARITY_TEXT_CLASS[unit.rarity])}>{unit.name}</p>
            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
              <span className={cn("text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border", RARITY_TEXT_CLASS[unit.rarity], "border-current/30 bg-current/10")}>
                {RARITY_LABEL[unit.rarity] || unit.rarity}
              </span>
              <span className="text-[9px] text-muted-foreground">{ROLE_LABEL[unit.role]} · Lv{unit.level}</span>
              {unit.origins.map(o => (
                <span key={o} className="text-[8px] bg-muted/60 text-muted-foreground px-1 rounded">{ORIGIN_LABEL[o] || o}</span>
              ))}
            </div>
            {/* HP bar */}
            <div className="mt-1.5">
              <div className="h-1.5 bg-muted/60 rounded-full overflow-hidden relative">
                <div className={cn("h-full rounded-full transition-all duration-500", hpBarColor(hpPct / 100))} style={{ width: `${hpPct}%` }} />
                {shieldHp > 0 && (
                  <div
                    className="absolute top-0 left-0 h-full rounded-full bg-sky-400/70 border-r border-sky-300/80 transition-all duration-500"
                    style={{ width: `${Math.min(totalShieldPct * 100, hpPct)}%` }}
                  />
                )}
              </div>
              <p className="text-[8px] font-mono text-muted-foreground mt-0.5">
                {unit.hp.toLocaleString()} / {unit.hpMax.toLocaleString()} HP
                {shieldHp > 0 && <span className="text-sky-400 ml-1">🛡 {shieldHp.toLocaleString()}</span>}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="absolute top-3 right-3 p-1 rounded-md hover:bg-muted/60 text-muted-foreground hover:text-foreground transition-colors">
            <X className="size-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-border/60 shrink-0">
          {(["stats", "skills", "equip"] as const).map(t => (
            <button key={t} onClick={() => setTab(t)}
              className={cn(
                "flex-1 py-1.5 sm:py-2 text-[10px] font-fantasy uppercase tracking-wider transition-colors",
                tab === t ? "bg-primary/15 text-primary border-b-2 border-primary" : "text-muted-foreground hover:text-foreground",
              )}>
              {t === "stats" ? "📊 Chỉ số" : t === "skills" ? "✦ Kỹ năng" : "🎒 Trang bị"}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="overflow-y-auto flex-1 min-h-0 p-3 space-y-2">

          {/* ── Stats Tab ── */}
          {tab === "stats" && (
            <div className="space-y-2">
              {/* Core stats grid */}
              <div className="grid grid-cols-2 gap-1.5">
                {(["atk","mag","def","res","spd","crit","critDmg","acc","eva","lifesteal"] as const).map(key => {
                  const val = unit.stats[key]
                  if (val === undefined || val === 0) return null
                  const s = STAT_LABELS[key]
                  return (
                    <div key={key} className="flex items-center justify-between bg-muted/30 rounded-lg px-2.5 py-1.5 border border-border/40">
                      <span className="text-[9px] text-muted-foreground flex items-center gap-1">
                        <span>{s.icon}</span>{s.label}
                      </span>
                      <span className={cn("text-[11px] font-bold font-mono", s.color)}>
                        {["crit","critDmg","acc","eva","lifesteal"].includes(key)
                          ? `${val}%`
                          : val.toLocaleString()}
                      </span>
                    </div>
                  )
                })}
              </div>

              {/* Energy */}
              <div className="flex items-center justify-between bg-muted/30 rounded-lg px-2.5 py-1.5 border border-border/40">
                <span className="text-[9px] text-muted-foreground">⚡ Năng lượng</span>
                <span className="text-[11px] font-bold font-mono text-violet-400">{unit.energy}/{unit.energyMax}</span>
              </div>

              {/* Synergy / traits */}
              {unit.synergyText.length > 0 && (
                <div className="bg-primary/5 border border-primary/20 rounded-lg p-2.5">
                  <p className="text-[8px] uppercase tracking-widest text-primary/60 font-fantasy mb-1.5 flex items-center gap-1">
                    <Dna className="size-2.5" />Tộc hệ đang hoạt động
                  </p>
                  <div className="space-y-0.5">
                    {unit.synergyText.map((t, i) => (
                      <p key={i} className="text-[9px] text-muted-foreground leading-snug">• {t}</p>
                    ))}
                  </div>
                </div>
              )}

              {/* Passive */}
              {passive && (
                <div className="bg-violet-500/5 border border-violet-500/20 rounded-lg p-2.5">
                  <p className="text-[8px] uppercase tracking-widest text-violet-400/60 font-fantasy mb-1 flex items-center gap-1">
                    <Star className="size-2.5" />Bị động
                  </p>
                  <p className="text-[10px] font-semibold text-violet-300">{passive.name}</p>
                  <p className="text-[9px] text-muted-foreground mt-0.5">{passive.description}</p>
                </div>
              )}

              {/* Blessing/Pact */}
              {blessing && (
                <div className={cn("border rounded-lg p-2.5", blessing.kind === "blessing" ? "bg-amber-500/5 border-amber-500/20" : "bg-red-500/5 border-red-500/20")}>
                  <p className={cn("text-[8px] uppercase tracking-widest font-fantasy mb-1 flex items-center gap-1", blessing.kind === "blessing" ? "text-amber-400/70" : "text-red-400/70")}>
                    {blessing.kind === "blessing" ? "🌟 Phước Lành" : "🔮 Giao Ước"}
                  </p>
                  <p className={cn("text-[10px] font-semibold", blessing.kind === "blessing" ? "text-amber-300" : "text-red-300")}>{blessing.name}</p>
                  <p className="text-[9px] text-muted-foreground mt-0.5">{blessing.description}</p>
                </div>
              )}

              {/* Active statuses */}
              {unit.statuses.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[8px] uppercase tracking-widest text-muted-foreground font-fantasy">Trạng thái hiện tại</p>
                  <p className="text-[7px] text-muted-foreground/60 italic">Bấm vào icon để xem chi tiết</p>
                  <div className="flex flex-wrap gap-1">
                    {unit.statuses.filter(s => !s.kind.startsWith("__")).map(s => (
                      <button
                        key={s.id}
                        onClick={() => setStatusPopup({ kind: s.kind, name: s.name, value: s.value, turns: s.turns })}
                        className={cn("text-[9px] px-1.5 py-0.5 rounded border flex items-center gap-0.5 hover:scale-105 transition-transform cursor-pointer", STATUS_COLOR[s.kind] || "bg-muted border-muted-foreground/30 text-muted-foreground")}
                      >
                        {STATUS_ICON[s.kind]}{s.name} <span className="opacity-60">({s.turns < 9990 ? s.turns + "t" : "∞"})</span>
                        <Info className="size-2 opacity-50 ml-0.5" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── Skills Tab ── */}
          {tab === "skills" && (
            <div className="space-y-2">
              {unit.skills.map((skill, i) => {
                const cd = unit.cooldowns[i]
                const isUlt = skill.ultimate === true
                const lv = unit.skillLevels[i] ?? 1
                return (
                  <div key={skill.id} className={cn(
                    "rounded-lg border p-3 flex items-start gap-2.5",
                    isUlt ? "border-violet-500/40 bg-violet-950/20" : "border-border/50 bg-muted/20",
                  )}>
                    <SkillEmblem skill={skill} size="sm" />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        {isUlt && <Star className="size-3 text-violet-400 flex-shrink-0" />}
                        <p className={cn("font-fantasy text-[11px] font-bold flex-1 truncate", isUlt ? "text-violet-300" : RARITY_TEXT_CLASS[unit.rarity])}>{skill.name}</p>
                        <span className="text-[8px] bg-muted/60 text-muted-foreground px-1.5 py-0.5 rounded font-mono">Lv{lv}</span>
                        {cd > 0
                          ? <span className="text-[8px] text-amber-400 bg-amber-500/10 border border-amber-500/30 px-1 rounded">⏳ {cd}t</span>
                          : <span className="text-[8px] text-emerald-400">✓</span>
                        }
                      </div>
                      <p className="text-[9px] text-muted-foreground leading-snug">{skill.description}</p>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[8px] bg-muted/40 px-1 rounded text-muted-foreground capitalize">{skill.targeting === "all-enemies" ? "AOE địch" : skill.targeting === "all-allies" ? "AOE đồng minh" : skill.targeting === "self" ? "Bản thân" : skill.targeting === "enemy" ? "1 địch" : "1 đồng minh"}</span>
                        {skill.cooldown > 0 && <span className="text-[8px] bg-muted/40 px-1 rounded text-muted-foreground">CD: {skill.cooldown}t</span>}
                        {isUlt && <span className="text-[8px] bg-violet-500/20 text-violet-300 px-1 rounded border border-violet-500/30">★ Chiêu Tối Thượng</span>}
                      </div>
                    </div>
                  </div>
                )
              })}
              {unit.skills.length === 0 && (
                <p className="text-xs text-muted-foreground italic text-center py-4">Không có kỹ năng</p>
              )}
            </div>
          )}

          {/* ── Equipment Tab ── */}
          {tab === "equip" && (
            <div className="space-y-2">
              {(["weapon","armor","trinket"] as const).map(slot => {
                const itemId = unit.equipment[slot]
                const item = itemId ? ITEMS_BY_ID[itemId] : null
                const slotEmoji = slot === "weapon" ? "⚔" : slot === "armor" ? "🛡" : "💍"
                const slotName = slot === "weapon" ? "Vũ Khí" : slot === "armor" ? "Giáp" : "Trang Sức"
                if (!item) {
                  return (
                    <div key={slot} className="flex items-center gap-3 rounded-lg border border-border/30 bg-muted/10 px-3 py-2.5 opacity-50">
                      <span className="text-lg">{slotEmoji}</span>
                      <div>
                        <p className="text-[9px] uppercase tracking-wider text-muted-foreground font-fantasy">{slotName}</p>
                        <p className="text-[10px] text-muted-foreground italic">Trống</p>
                      </div>
                    </div>
                  )
                }
                const rarityColors: Record<string,string> = {
                  common:"text-gray-300", rare:"text-blue-400", epic:"text-purple-400",
                  legendary:"text-yellow-400", mythic:"text-red-400", celestial:"text-cyan-400",
                  transcendent:"text-pink-400", divine:"text-amber-300", primordial:"text-rose-600"
                }
                const rarityBg: Record<string,string> = {
                  common:"border-gray-500/30 bg-gray-500/5", rare:"border-blue-500/30 bg-blue-500/5",
                  epic:"border-purple-500/30 bg-purple-500/5", legendary:"border-yellow-500/30 bg-yellow-500/5",
                  mythic:"border-red-500/30 bg-red-500/5", celestial:"border-cyan-500/30 bg-cyan-500/5",
                  transcendent:"border-pink-500/30 bg-pink-500/5", divine:"border-amber-500/30 bg-amber-500/5",
                  primordial:"border-rose-600/30 bg-rose-600/5",
                }
                return (
                  <div key={slot} className={cn("rounded-lg border p-3 space-y-1.5", rarityBg[item.rarity] || "border-border/30 bg-muted/10")}>
                    <div className="flex items-center gap-2.5">
                      <ItemArtwork item={item} size="sm" />
                      <div className="flex-1 min-w-0">
                        <p className="text-[8px] uppercase tracking-wider text-muted-foreground font-fantasy">{slotName}</p>
                        <p className={cn("font-fantasy text-[11px] font-bold truncate", rarityColors[item.rarity] || "text-foreground")}>{item.name}</p>
                      </div>
                      <span className={cn("text-[8px] px-1 rounded border font-bold uppercase", rarityColors[item.rarity] || "", "border-current/30 bg-current/5 flex-shrink-0")}>
                        {RARITY_LABEL[item.rarity] || item.rarity}
                      </span>
                    </div>
                    <p className="text-[9px] text-muted-foreground leading-snug">{item.description}</p>
                    {item.stats && Object.keys(item.stats).length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {Object.entries(item.stats).map(([k, v]) => {
                          if (!v) return null
                          const s = STAT_LABELS[k]
                          return (
                            <span key={k} className={cn("text-[8px] px-1 py-0.5 rounded bg-muted/40 font-mono", s?.color || "text-muted-foreground")}>
                              {s?.icon}{k}: +{["crit","critDmg","acc","eva","lifesteal"].includes(k) ? `${v}%` : v.toLocaleString()}
                            </span>
                          )
                        })}
                      </div>
                    )}
                    {item.passive && (
                      <div className="bg-amber-500/10 border border-amber-500/20 rounded px-2 py-1.5 mt-1">
                        <p className="text-[8px] text-amber-400/80 uppercase tracking-widest font-fantasy mb-0.5">✦ Bị động</p>
                        <p className="text-[9px] text-muted-foreground">{item.passive.description}</p>
                      </div>
                    )}
                  </div>
                )
              })}

              {/* Item passives summary */}
              {unit.itemPassives.length > 0 && (
                <div className="bg-amber-500/5 border border-amber-500/20 rounded-lg p-2.5">
                  <p className="text-[8px] uppercase tracking-widest text-amber-400/60 font-fantasy mb-1.5">Hiệu ứng trang bị</p>
                  {unit.itemPassives.map((ip, i) => (
                    <p key={i} className="text-[9px] text-muted-foreground leading-snug">• {ip.description}</p>
                  ))}
                </div>
              )}

              {Object.values(unit.equipment).filter(Boolean).length === 0 && (
                <p className="text-xs text-muted-foreground italic text-center py-4">Kẻ địch không có trang bị</p>
              )}
            </div>
          )}
        </div>
      </div>
      {statusPopup && (
        <StatusTooltipModal status={statusPopup} onClose={() => setStatusPopup(null)} />
      )}
    </div>
  )
}

// ── Status Tooltip Modal ─────────────────────────────────────────────────────
function StatusTooltipModal({ status, onClose }: {
  status: { kind: string; name: string; value: number; turns: number }
  onClose: () => void
}) {
  const info = STATUS_DESCRIPTIONS[status.kind]
  const isBuff = info?.type === "buff"
  const isDebuff = info?.type === "debuff"

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className={cn(
          "relative w-full max-w-xs rounded-2xl border-2 bg-card/95 shadow-2xl p-4 space-y-3",
          isBuff ? "border-emerald-500/50" : isDebuff ? "border-rose-500/50" : "border-border",
        )}
        onClick={e => e.stopPropagation()}
      >
        <button onClick={onClose} className="absolute top-3 right-3 p-1 rounded-md hover:bg-muted/60 text-muted-foreground">
          <X className="size-4" />
        </button>
        <div className="flex items-center gap-3">
          <span className="text-3xl">{info?.icon || "❓"}</span>
          <div>
            <p className={cn("font-fantasy text-base font-bold", isBuff ? "text-emerald-300" : isDebuff ? "text-rose-300" : "text-foreground")}>
              {info?.name || status.name}
            </p>
            <span className={cn(
              "text-[8px] uppercase tracking-widest font-bold px-1.5 py-0.5 rounded border",
              isBuff ? "text-emerald-400 border-emerald-500/40 bg-emerald-500/10" : isDebuff ? "text-rose-400 border-rose-500/40 bg-rose-500/10" : "text-muted-foreground border-border",
            )}>
              {isBuff ? "Buff" : isDebuff ? "Debuff" : "Trạng thái"}
            </span>
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          {info?.desc || "Hiệu ứng trạng thái đặc biệt."}
        </p>
        <div className="flex gap-3 bg-muted/30 rounded-lg p-2.5 border border-border/40">
          {status.turns < 9990 && (
            <div className="text-center">
              <p className="text-[8px] text-muted-foreground uppercase tracking-wider">Còn lại</p>
              <p className="text-sm font-bold font-mono text-amber-400">{status.turns} lượt</p>
            </div>
          )}
          {status.value > 0 && status.kind !== "stun" && (
            <div className="text-center">
              <p className="text-[8px] text-muted-foreground uppercase tracking-wider">Giá trị</p>
              <p className="text-sm font-bold font-mono text-primary">
                {status.kind === "shield" ? `${Math.round(status.value * 100)}%` : status.value.toLocaleString()}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Unit Card (2D Indie Battle Token) ────────────────────────────────────────
function unitCardPropsEqual(
  prev: { unit: BattleUnit; active: boolean; isPlayer?: boolean; clickable?: boolean; targetHighlight?: "enemy" | "ally"; onInspect?: (unit: BattleUnit) => void; onStatusClick?: (s: { kind: string; name: string; value: number; turns: number }) => void; turnOrderIndex?: number },
  next: typeof prev
) {
  if (prev.active !== next.active) return false
  if (prev.clickable !== next.clickable) return false
  if (prev.targetHighlight !== next.targetHighlight) return false
  if (prev.turnOrderIndex !== next.turnOrderIndex) return false
  const pu = prev.unit, nu = next.unit
  return (
    pu.hp === nu.hp &&
    pu.energy === nu.energy &&
    pu.row === nu.row &&
    pu.isResting === nu.isResting &&
    pu.dead === nu.dead &&
    pu.cooldowns[0] === nu.cooldowns[0] &&
    pu.cooldowns[1] === nu.cooldowns[1] &&
    pu.cooldowns[2] === nu.cooldowns[2] &&
    pu.statuses.length === nu.statuses.length &&
    pu.statuses === nu.statuses
  )
}

const UnitCard = memo(function UnitCard({
  unit, active, isPlayer, clickable, targetHighlight, onClick, onInspect, onStatusClick, onVfxReady, cardRef,
  turnOrderIndex,
}: {
  unit: BattleUnit; active: boolean; isPlayer?: boolean
  clickable?: boolean; targetHighlight?: "enemy" | "ally"; onClick?: () => void
  onInspect?: (unit: BattleUnit) => void
  onStatusClick?: (status: { kind: string; name: string; value: number; turns: number }) => void
  onVfxReady?: (uid: string, trigger: (e: VfxEvent) => void) => void
  cardRef?: (uid: string, el: HTMLElement | null) => void
  turnOrderIndex?: number
}) {
  const Icon = ROLE_ICON[unit.role] || Sword
  const dead = unit.hp <= 0
  const hpPct = unit.hpMax > 0 ? Math.max(0, Math.min(100, (unit.hp / unit.hpMax) * 100)) : 0
  const energyPct = Math.max(0, Math.min(100, (unit.energy / unit.energyMax) * 100))
  const isUltReady = unit.energy >= unit.energyMax

  const [ghostHpPct, setGhostHpPct] = useState(hpPct)
  const [hitKey, setHitKey] = useState(0)
  const [hitType, setHitType] = useState<"" | "hit-flash" | "hit-shake" | "death-fade">("")
  const [vfxClass, setVfxClass] = useState<string>("")
  const [vfxOverlay, setVfxOverlay] = useState<string>("")
  const [vfxKey, setVfxKey] = useState(0)
  const [lungeKey, setLungeKey] = useState(0)
  const [lungeDir, setLungeDir] = useState<"" | "attack-lunge" | "attack-lunge-left">("")
  const [unitImgError, setUnitImgError] = useState(false)
  const prevHp = useRef(unit.hp)
  const prevActive = useRef(active)
  const vfxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lungeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (vfxTimerRef.current) clearTimeout(vfxTimerRef.current)
      if (hitTimerRef.current) clearTimeout(hitTimerRef.current)
      if (lungeTimerRef.current) clearTimeout(lungeTimerRef.current)
    }
  }, [])

  // Trailing ghost HP drop
  useEffect(() => {
    if (hpPct < ghostHpPct) {
      const t = setTimeout(() => setGhostHpPct(hpPct), 130)
      return () => clearTimeout(t)
    }
    setGhostHpPct(hpPct)
  }, [hpPct, ghostHpPct])

  const triggerCssReaction = useCallback((event: VfxEvent) => {
    const cardClass: Record<string, string> = {
      attack:       "hit-shake",
      crit:         "crit-slam",
      skill:        "skill-glow",
      skill_dark:   "debuff-corrupt",
      heal:         "heal-pulse",
      heal_self:    "heal-pulse",
      miss:         "miss-dodge",
      death:        "",
      shield_hit:   "shield-hit",
      shield_gain:  "shield-gain",
      buff:         "buff-shimmer",
      debuff:       "debuff-corrupt",
      stun:         "stun-wobble",
      victory:      "victory-bounce",
      dot_burn:     "dot-tick",
      dot_poison:   "dot-tick",
      dot_bleed:    "dot-tick",
      fire_nova:    "hit-shake",
      ice_shatter:  "hit-shake",
      thunder:      "crit-slam",
      void_rift:    "debuff-corrupt",
      holy_light:   "buff-shimmer",
      slash_heavy:  "crit-slam",
      multi_hit:    "hit-shake",
      soul_drain:   "debuff-corrupt",
      earth_quake:  "hit-shake",
      arrow_volley: "hit-shake",
      arrow_shot:   "hit-shake",
      poison_cloud: "debuff-corrupt",
      resurrection: "heal-pulse",
      dragon_roar:  "crit-slam",
      shadow_step:  "debuff-corrupt",
      time_warp:    "skill-glow",
      cyber_blast:  "skill-glow",
      bite_fangs:   "crit-slam",
      claw_rake:    "hit-shake",
      bleed_splash: "hit-shake",
      cannon_blast: "crit-slam",
      boss_inferno: "crit-slam",
      boss_abyss:   "crit-slam",
      boss_frost:   "hit-shake",
      boss_storm:   "crit-slam",
      boss_plague:  "debuff-corrupt",
      boss_reaper:  "crit-slam",
    }
    const overlayClass: Record<string, string> = {
      crit:         "crit-flash",
      skill:        "skill-flash",
      skill_dark:   "dark-skill-flash",
      heal:         "heal-flash",
      heal_self:    "heal-flash",
      attack:       "hit-flash",
      bite_fangs:   "crit-flash",
      claw_rake:    "hit-flash",
      bleed_splash: "hit-flash",
      cannon_blast: "crit-flash",
      boss_inferno: "crit-flash",
      boss_abyss:   "dark-skill-flash",
      boss_frost:   "skill-flash",
      boss_storm:   "crit-flash",
      boss_plague:  "dark-skill-flash",
      boss_reaper:  "crit-flash",
      thunder:      "crit-flash",
      dragon_roar:  "crit-flash",
      void_rift:    "dark-skill-flash",
    }
    const cc = cardClass[event] ?? ""
    const oc = overlayClass[event] ?? ""
    if (cc || oc) {
      setVfxKey(k => k + 1)
      setVfxClass(cc)
      setVfxOverlay(oc)
      if (vfxTimerRef.current) clearTimeout(vfxTimerRef.current)
      vfxTimerRef.current = setTimeout(() => {
        setVfxClass("")
        setVfxOverlay("")
      }, 560)
    }
  }, [])

  useEffect(() => {
    onVfxReady?.(unit.uid, triggerCssReaction)
  }, [unit.uid, triggerCssReaction, onVfxReady])

  useEffect(() => {
    if (unit.hp < prevHp.current && unit.hp > 0) {
      setHitType((prevHp.current - unit.hp) > unit.hpMax * 0.15 ? "hit-shake" : "hit-flash")
      setHitKey(k => k + 1)
      if (hitTimerRef.current) clearTimeout(hitTimerRef.current)
      hitTimerRef.current = setTimeout(() => setHitType(""), 450)
    }
    if (unit.hp <= 0 && prevHp.current > 0) {
      setHitType("death-fade")
      setHitKey(k => k + 1)
    }
    prevHp.current = unit.hp
  }, [unit.hp, unit.hpMax])

  useEffect(() => {
    if (active && !prevActive.current && unit.hp > 0) {
      setLungeDir(isPlayer ? "attack-lunge" : "attack-lunge-left")
      setLungeKey(k => k + 1)
      if (lungeTimerRef.current) clearTimeout(lungeTimerRef.current)
      lungeTimerRef.current = setTimeout(() => setLungeDir(""), 440)
    }
    prevActive.current = active
  }, [active, isPlayer, unit.hp])

  const statusKinds = unit.statuses.map(s => s.kind)
  const dotAuraClass = statusKinds.includes("bleed")
    ? "unit-dot-bleed"
    : statusKinds.includes("burn")
      ? "unit-dot-burn"
      : statusKinds.includes("poison")
        ? "unit-dot-poison"
        : ""

  const statusGlowClass = (() => {
    if (!statusKinds.length) return ""
    if (statusKinds.includes("taunt"))  return "status-taunt"
    if (statusKinds.includes("burn"))   return "status-burn"
    if (statusKinds.includes("bleed"))  return "status-bleed"
    if (statusKinds.includes("stun"))   return "status-stun"
    if (statusKinds.includes("poison")) return "status-poison"
    if (statusKinds.includes("shield")) return "status-shield"
    if (statusKinds.includes("regen"))  return "status-regen"
    if (statusKinds.some(k => k.endsWith("Up")))   return "status-buff"
    if (statusKinds.some(k => k.endsWith("Down"))) return "status-debuff"
    return ""
  })()

  const tpl = HEROES_BY_ID[unit.templateId]
  const avatarSrc = useAvatar(tpl ? {
    templateId: unit.templateId,
    name: unit.name,
    role: unit.role,
    rarity: unit.rarity,
    origins: unit.origins,
    isEnemy: !isPlayer,
    flavor: tpl.flavor,
  } : null)

  const shieldStatuses = unit.statuses.filter(s => s.kind === "shield" && s.value > 0)
  const totalShieldPct = shieldStatuses.reduce((acc, s) => acc + s.value, 0)
  const shieldHp = Math.round(unit.hpMax * totalShieldPct)
  const shieldBarPct = Math.min(totalShieldPct * 100, 100)
  const visibleStatuses = unit.statuses.filter(s => !s.kind.startsWith("__"))

  return (
    <div
      ref={el => cardRef?.(unit.uid, el)}
      data-unit-uid={unit.uid}
      data-side={unit.side}
      className={cn(
        "relative flex flex-col",
        unit.isBoss
          ? "w-[92px] min-[390px]:w-[104px] sm:w-[168px] md:w-[190px] lg:w-[214px] [@media(max-height:540px)]:!w-[126px]"
          : "w-[74px] min-[390px]:w-[82px] sm:w-[132px] md:w-[146px] lg:w-[164px] [@media(max-height:540px)]:!w-[102px]",
      )}
    >
      <div key={`lunge-${lungeKey}`} className={cn("h-full", lungeDir || undefined)}>
        <button
          type="button"
          onClick={clickable ? onClick : (onInspect && !dead ? () => onInspect(unit) : onClick)}
          disabled={dead || (!clickable && !onInspect)}
          className={cn(
            "relative rounded-xl border p-1 sm:p-2 text-left unit-card w-full h-full flex flex-col justify-between",
            !isPlayer && (unit.isBoss ? "unit-card-boss" : "unit-card-enemy"),
            "transition-transform duration-150",
            RARITY_BG_CLASS[unit.rarity],
            active && "active-unit-glow ring-2 ring-[#e2b154]/95",
            !active && statusGlowClass,
            !dead && dotAuraClass,
            clickable && !dead && [
              "cursor-pointer",
              targetHighlight === "enemy" && "border-[#e05d4e]/90 hover:border-[#f28f84] hover:scale-[1.03] ring-2 ring-[#e05d4e]/75",
              targetHighlight === "ally" && "border-[#7ab6e8]/90 hover:border-[#a8d0ee] hover:scale-[1.03] ring-2 ring-[#7ab6e8]/75",
            ],
            !clickable && onInspect && !dead && isPlayer && "cursor-pointer hover:border-[#e2b154]/70 hover:scale-[1.015]",
            !clickable && onInspect && !dead && !isPlayer && "cursor-pointer hover:border-[#e05d4e]/70 hover:scale-[1.015]",
            dead && "opacity-30 grayscale pointer-events-none",
            !dead && vfxClass,
          )}
        >
          {hitType && (
            <div key={`hit-${hitKey}`}
              className={cn("absolute inset-0 rounded-xl pointer-events-none z-20", hitType)}
              style={{ background: hitType === "death-fade" ? "transparent" : "rgba(255,255,255,0.55)" }}
            />
          )}
          {vfxOverlay && (
            <div key={`vfx-overlay-${vfxKey}`}
              className={cn("absolute inset-0 rounded-xl pointer-events-none z-25", vfxOverlay)}
            />
          )}
          {active && (
            <span className="absolute -top-2 [@media(max-height:540px)]:-top-1.5 left-1/2 -translate-x-1/2 text-[7px] sm:text-[8px] font-bold bg-gradient-to-r from-amber-400 to-yellow-300 text-slate-950 px-1.5 sm:px-2 [@media(max-height:540px)]:px-1 py-0.5 [@media(max-height:540px)]:py-0 rounded-md font-combat-title tracking-wide whitespace-nowrap z-10 shadow perf-pulse">
              ▶ LƯỢT
            </span>
          )}
          {unit.isBoss && !dead && (
            <span className="absolute -top-2 [@media(max-height:540px)]:-top-1.5 left-1 sm:left-2 inline-flex items-center gap-0.5 text-[7px] sm:text-[8px] font-bold bg-gradient-to-r from-rose-600 to-amber-500 text-white px-1 sm:px-1.5 py-0.5 [@media(max-height:540px)]:py-0 rounded-md border border-amber-300/60 shadow z-10">
              <Crown className="size-2 sm:size-2.5" />BOSS
            </span>
          )}
          {!active && !dead && !unit.isBoss && turnOrderIndex !== undefined && turnOrderIndex > 0 && (
            <span className={cn(
              "absolute -top-2 -left-1.5 [@media(max-height:540px)]:-top-1.5 min-w-[14px] h-[14px] sm:min-w-[17px] sm:h-[17px] [@media(max-height:540px)]:!min-w-[13px] [@media(max-height:540px)]:!h-[13px] flex items-center justify-center",
              "text-[7.5px] sm:text-[9px] [@media(max-height:540px)]:!text-[7px] font-bold font-combat-num rounded border z-10 px-0.5 sm:px-1 shadow-sm",
              isPlayer
                ? "bg-sky-500 border-sky-200/70 text-slate-950"
                : "bg-rose-600 border-rose-300/60 text-white",
            )}>
              {turnOrderIndex}
            </span>
          )}
          {isUltReady && !dead && (
            <span className="absolute -top-2 [@media(max-height:540px)]:-top-1.5 right-0.5 sm:right-1 text-[7px] sm:text-[8px] bg-gradient-to-r from-fuchsia-600 to-violet-500 text-white px-1 sm:px-1.5 py-0.5 [@media(max-height:540px)]:py-0 rounded border border-fuchsia-300/50 z-10 font-bold">
              ★ULT
            </span>
          )}
          {unit.isResting && !dead && (
            <span className="hidden sm:inline-flex [@media(max-height:540px)]:!hidden absolute -top-2 left-6 text-[7px] bg-emerald-700 text-emerald-100 px-1.5 py-0.5 rounded-md z-10">💤 Nghỉ</span>
          )}

          {/* Header: Avatar + Name + Role + Row badge */}
          <div className="flex items-center gap-1 sm:gap-2 [@media(max-height:540px)]:gap-1 mb-1 mt-0.5 [@media(max-height:540px)]:mb-0.5 [@media(max-height:540px)]:mt-0">
            <div className={cn(
              "unit-card-avatar rounded-lg border bg-background/60 flex-shrink-0 overflow-hidden grid place-items-center relative",
              unit.isBoss ? "size-8 sm:size-11 border-amber-400/70" : "size-7 sm:size-9",
              RARITY_BG_CLASS[unit.rarity],
              active && "ring-1 ring-amber-300",
            )}>
              {avatarSrc && !unitImgError ? (
                <img
                  src={avatarSrc}
                  alt={unit.name}
                  referrerPolicy="no-referrer"
                  onError={() => setUnitImgError(true)}
                  className={getHeroAvatarImgClass(unit.templateId)}
                />
              ) : (
                <Icon className={cn("size-3.5 sm:size-4", RARITY_TEXT_CLASS[unit.rarity])} />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-0.5">
                <p className={cn("font-combat-title text-[9px] sm:text-[11px] [@media(max-height:540px)]:!text-[9px] font-bold leading-tight truncate", RARITY_TEXT_CLASS[unit.rarity])}>
                  {unit.name.split(" ")[0]}
                </p>
                <span className={cn(
                  "hidden sm:inline [@media(max-height:540px)]:!hidden text-[7px] px-1 py-0.2 rounded font-bold tracking-wider shrink-0 border",
                  unit.row === "front"
                    ? "text-amber-300 border-amber-400/35 bg-amber-500/10"
                    : "text-sky-300 border-sky-400/35 bg-sky-500/10",
                )}>
                  {unit.row === "front" ? "TRC" : "SAU"}
                </span>
              </div>
              <div className="hidden sm:flex [@media(max-height:540px)]:!hidden items-center justify-between gap-1 mt-0.5">
                <p className="text-[8px] text-slate-300/80 leading-none truncate">{ROLE_LABEL[unit.role] || unit.role}</p>
                <span className="text-[8px] text-slate-400 font-combat-num leading-none shrink-0">Lv{unit.level}</span>
              </div>
              <div className="flex sm:hidden [@media(max-height:540px)]:!flex items-center justify-between text-[7.5px] font-combat-num text-slate-300/90 leading-none mt-0.5">
                <span className="truncate">{fmtShortNum(unit.hp)}</span>
                {shieldHp > 0 && <span className="text-sky-300 font-bold">🛡</span>}
              </div>
            </div>
          </div>

          {/* HP + Ghost Trail + Shield Bar */}
          <div className="mb-0.5 sm:mb-1 [@media(max-height:540px)]:!mb-0.5">
            <div className="hp-bar-track h-1.5 sm:h-2 [@media(max-height:540px)]:!h-1.5 rounded-full overflow-hidden mb-0.5 [@media(max-height:540px)]:!mb-0 relative">
              <div className="hp-ghost-trail absolute top-0 left-0 h-full rounded-full" style={{ width: `${ghostHpPct}%` }} />
              <div className={cn("relative h-full rounded-full transition-all duration-300", hpFillClass(hpPct / 100))} style={{ width: `${hpPct}%` }} />
              {shieldHp > 0 && (
                <div
                  className="absolute top-0 left-0 h-full rounded-full bg-sky-300/75 border-r-2 border-white/80 transition-all duration-300"
                  style={{ width: `${Math.min(shieldBarPct, hpPct)}%` }}
                />
              )}
            </div>
            <div className="hidden sm:flex [@media(max-height:540px)]:!hidden items-center justify-between text-[8px] font-combat-num text-slate-300 leading-none">
              <span>{unit.hp.toLocaleString()}/{unit.hpMax.toLocaleString()}</span>
              {shieldHp > 0 && (
                <span className="text-sky-300 font-bold">🛡{shieldHp.toLocaleString()}</span>
              )}
            </div>
          </div>

          {/* Energy bar */}
          <div className="mb-0.5 sm:mb-1 [@media(max-height:540px)]:!mb-0.5">
            <div className="h-1 bg-slate-950/90 border border-violet-500/25 rounded-full overflow-hidden">
              <div className={cn("h-full rounded-full transition-all duration-300", isUltReady ? "energy-bar-fill" : "bg-violet-500/75")} style={{ width: `${energyPct}%` }} />
            </div>
          </div>

          {/* Status badges (<span role="button"> — never nested <button>) */}
          {visibleStatuses.length > 0 && (
            <div className="flex flex-wrap gap-0.5 items-center">
              {visibleStatuses.slice(0, 2).map((s) => (
                <span
                  key={s.id}
                  role="button"
                  tabIndex={clickable ? -1 : 0}
                  title={`${s.name} (${s.turns < 9990 ? s.turns + "t" : "∞"}) — Bấm để xem`}
                  onClick={(e) => {
                    if (clickable) return
                    e.stopPropagation()
                    onStatusClick?.({ kind: s.kind, name: s.name, value: s.value, turns: s.turns })
                  }}
                  onKeyDown={(e) => {
                    if (clickable) return
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault()
                      e.stopPropagation()
                      onStatusClick?.({ kind: s.kind, name: s.name, value: s.value, turns: s.turns })
                    }
                  }}
                  className={cn("inline-flex items-center text-[6.5px] sm:text-[7px] [@media(max-height:540px)]:!text-[6.5px] px-0.5 sm:px-1 [@media(max-height:540px)]:!px-0.5 rounded border cursor-pointer hover:scale-105 transition-transform leading-tight", STATUS_COLOR[s.kind] || "bg-muted border-muted-foreground/30 text-muted-foreground")}
                >
                  <span>{STATUS_ICON[s.kind]}</span>
                  <span className="hidden sm:inline [@media(max-height:540px)]:!hidden ml-0.5">{s.name.slice(0, 4)}</span>
                </span>
              ))}
              {visibleStatuses.length > 2 && (
                <span className="text-[6.5px] sm:text-[7px] text-slate-400 font-combat-num">+{visibleStatuses.length - 2}</span>
              )}
            </div>
          )}

          {/* Equipment mini icons (desktop/tablet) */}
          {Object.values(unit.equipment).filter(Boolean).length > 0 && (
            <div className="hidden sm:flex [@media(max-height:540px)]:!hidden flex-wrap gap-0.5 mt-1">
              {(["weapon", "armor", "trinket"] as const).map(slot => {
                const itemId = unit.equipment[slot]
                if (!itemId) return null
                const item = ITEMS_BY_ID[itemId]
                if (!item) return null
                const slotIcon = slot === "weapon" ? "⚔" : slot === "armor" ? "🛡" : "💍"
                const rarityColors: Record<string, string> = {
                  common: "text-gray-400", rare: "text-blue-400", epic: "text-purple-400",
                  legendary: "text-yellow-400", mythic: "text-red-400", celestial: "text-cyan-400",
                  transcendent: "text-pink-400", divine: "text-amber-300", primordial: "text-rose-500",
                }
                return (
                  <span key={slot}
                    title={`${item.name}\n${item.description}${item.passive ? `\n✦ ${item.passive.description}` : ""}`}
                    className={cn("text-[8px] px-1 rounded border border-current/30 bg-current/5 cursor-help", rarityColors[item.rarity] || "text-gray-400")}>
                    {slotIcon}
                  </span>
                )
              })}
            </div>
          )}

          {clickable && !dead && (
            <div
              className="absolute inset-0 z-30 rounded-xl cursor-pointer"
              onClick={onClick}
            />
          )}
        </button>
      </div>
    </div>
  )
}, unitCardPropsEqual)

// ── Skill Button (Tactical Dock) ─────────────────────────────────────────────
const SkillButton = memo(function SkillButton({ skill, index, unit, selected, onSelect }: {
  skill: Skill; index: 0 | 1 | 2; unit: BattleUnit; selected: boolean; onSelect: () => void
}) {
  const cd = unit.cooldowns[index]
  const isUlt = skill.ultimate === true
  const check = canCastSkill(unit, index)
  const canCast = check.ok
  const isAOE = ["all-enemies", "all-allies", "self"].includes(skill.targeting)
  const [pressing, setPressing] = useState(false)

  const handleClick = useCallback(() => {
    if (!canCast) return
    setPressing(true)
    setTimeout(() => setPressing(false), 180)
    onSelect()
  }, [canCast, onSelect])

  return (
    <Button
      variant={selected ? "default" : isUlt ? "outline" : "secondary"}
      className={cn(
        "skill-btn h-auto py-1 px-1.5 sm:py-1.5 sm:px-2.5 [@media(max-height:540px)]:!py-1 [@media(max-height:540px)]:!px-2 flex flex-col items-start gap-0.5 relative overflow-hidden text-left rounded-xl",
        isUlt && "skill-btn-ult",
        isUlt && unit.energy >= 100 && "skill-btn-ult-ready border-fuchsia-400",
        selected && "!border-amber-300 ring-2 ring-amber-400/80 scale-[1.02]",
        !canCast && "opacity-45 cursor-not-allowed",
        pressing && "btn-press",
      )}
      disabled={!canCast}
      onClick={handleClick}
    >
      {isUlt && (
        <div className="absolute bottom-0 left-0 h-1 rounded-b transition-all duration-500"
          style={{ width: `${unit.energy}%`, background: unit.energy >= 100 ? "#e879f9" : "#7c3aed" }} />
      )}
      {selected && <div className="absolute inset-0 bg-amber-400/10 pointer-events-none rounded-xl" />}
      <div className="flex items-center gap-1 sm:gap-2 w-full">
        <SkillEmblem skill={skill} size="sm" className="!size-5 sm:!size-7 [@media(max-height:540px)]:!size-5 rounded-md sm:rounded-lg shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-0.5 sm:gap-1 w-full">
            {isUlt && <Star className="size-2.5 sm:size-3 text-fuchsia-300 shrink-0" />}
            <span className={cn("font-combat-title text-[9.5px] sm:text-[11px] [@media(max-height:540px)]:!text-[10px] font-bold truncate", isUlt ? "text-fuchsia-200" : "text-slate-100")}>{skill.name}</span>
            {isAOE && <span className="ml-auto hidden sm:inline [@media(max-height:540px)]:!hidden text-[7px] font-bold bg-sky-500/20 text-sky-300 border border-sky-400/35 px-1 rounded shrink-0">AOE</span>}
          </div>
          <span className={cn("text-[8px] sm:text-[9px] font-combat-num block leading-none mt-0.5 truncate", canCast ? "text-emerald-300" : "text-slate-400")}>
            {cd > 0 ? `⏳ ${cd}t` : isUlt ? (unit.energy >= 100 ? "★ SẴN SÀNG" : `⚡ ${unit.energy}/100`) : "✓ Sẵn sàng"}
          </span>
        </div>
      </div>
      <span className="hidden md:line-clamp-1 [@media(max-height:540px)]:!hidden text-[9px] text-slate-300/80 text-left leading-snug">{skill.description}</span>
    </Button>
  )
})

const ActiveHeroMiniBadge = memo(function ActiveHeroMiniBadge({ unit }: { unit: BattleUnit }) {
  const Icon = ROLE_ICON[unit.role] || Sword
  const tpl = HEROES_BY_ID[unit.templateId]
  const avatarSrc = useAvatar(tpl ? {
    templateId: unit.templateId, name: unit.name, role: unit.role,
    rarity: unit.rarity, origins: unit.origins, isEnemy: unit.side === "enemy", flavor: tpl.flavor,
  } : null)
  const hpPct = unit.hpMax > 0 ? Math.max(0, Math.min(100, (unit.hp / unit.hpMax) * 100)) : 0
  return (
    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
      <div className={cn("size-7 sm:size-8 rounded-lg border-2 overflow-hidden shrink-0 grid place-items-center bg-background/70", RARITY_BG_CLASS[unit.rarity])}>
        {avatarSrc
          ? <img src={avatarSrc} alt={unit.name} referrerPolicy="no-referrer" className={getHeroAvatarImgClass(unit.templateId)} />
          : <Icon className={cn("size-3.5 sm:size-4", RARITY_TEXT_CLASS[unit.rarity])} />
        }
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-1">
          <span className={cn("font-combat-title text-[11px] sm:text-xs font-bold truncate", RARITY_TEXT_CLASS[unit.rarity])}>
            {unit.name}
          </span>
          <span className="hidden sm:inline text-[8px] px-1.5 py-0.2 rounded bg-amber-500/15 border border-amber-400/35 text-amber-200 shrink-0">
            {ROLE_LABEL[unit.role] || unit.role}
          </span>
        </div>
        <div className="flex items-center gap-2 text-[8.5px] sm:text-[9px] font-combat-num text-slate-300 leading-none mt-0.5">
          <span>❤ {fmtShortNum(unit.hp)} ({Math.round(hpPct)}%)</span>
          <span className="text-fuchsia-300">⚡ {unit.energy}/{unit.energyMax}</span>
        </div>
      </div>
    </div>
  )
})

// ── Action Panel (Tactical Command Dock) ─────────────────────────────────────
const ActionPanel = memo(function ActionPanel({
  activeUnit, selectedSkill, setSelectedSkill, selectedPotionUid, setSelectedPotionUid, fireAOEorSelf, awaiting, onSkipTurn, onChangeRow, combat,
}: {
  activeUnit: BattleUnit | undefined
  selectedSkill: 0 | 1 | 2 | "basic" | "potion" | null
  setSelectedSkill: (v: 0 | 1 | 2 | "basic" | "potion" | null) => void
  selectedPotionUid: string | null
  setSelectedPotionUid: (v: string | null) => void
  fireAOEorSelf: (idx: 0 | 1 | 2) => void
  awaiting: boolean
  onSkipTurn: () => void
  onChangeRow: (unitUid: string) => void
  combat: NonNullable<ReturnType<typeof useGame>["state"]["combat"]>
}) {
  const inventory = useGameSelector(s => s.inventory)
  const [showPotionPicker, setShowPotionPicker] = useState(false)

  const potions = inventory
    .map((i) => ({ inv: i, item: ITEMS_BY_ID[i.itemId] }))
    .filter((x): x is typeof x & { item: NonNullable<typeof x.item> } => !!x.item && x.item.kind === "potion")
  const potionCount = potions.reduce((a, p) => a + p.inv.quantity, 0)
  const potionCdRoundsLeft = Math.max(0, 2 - (combat.round - (combat.potionLastUsedRound ?? -99)))
  const potionOnCd = potionCdRoundsLeft > 0

  if (!activeUnit) return null
  const isPlayerTurn = activeUnit.side === "player" && awaiting

  const requiresTarget = (sk: Skill) => sk.targeting === "enemy" || sk.targeting === "ally"

  const handleSkillClick = (idx: 0 | 1 | 2) => {
    const sk = activeUnit.skills[idx]
    if (!sk) return
    if (requiresTarget(sk)) { setSelectedSkill(selectedSkill === idx ? null : idx) }
    else { fireAOEorSelf(idx) }
  }

  const targetHint = (() => {
    if (selectedSkill === "basic") return "⚔ Chọn 1 kẻ địch để tấn công..."
    if (selectedSkill === "potion" && selectedPotionUid) return "🧪 Chọn 1 đồng minh để dùng thuốc..."
    if (typeof selectedSkill === "number") {
      const sk = activeUnit.skills[selectedSkill]
      if (!sk) return null
      return sk.targeting === "ally" ? `💙 Chọn đồng minh để dùng "${sk.name}"...` : `🎯 Chọn kẻ địch để dùng "${sk.name}"...`
    }
    return null
  })()

  return (
    <div className="combat-action-dock rounded-xl sm:rounded-2xl border border-[#c79a4b]/35 p-1.5 sm:p-2.5 space-y-1 sm:space-y-1.5 [@media(max-height:540px)]:!space-y-1">
      <div className="flex items-center justify-between gap-2">
        <ActiveHeroMiniBadge unit={activeUnit} />
        <div className="flex items-center gap-1.5 shrink-0">
          {!isPlayerTurn && (
            <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-combat-title text-rose-300 bg-rose-500/15 border border-rose-500/30 rounded-lg px-2 py-0.5 sm:py-1">
              <Sparkles className="size-3 animate-spin" />
              Lượt địch...
            </span>
          )}
          {isPlayerTurn && targetHint && (
            <div className="flex items-center gap-1 text-[9.5px] sm:text-[11px] text-amber-200 bg-amber-500/15 border border-amber-400/35 rounded-lg px-2 py-0.5 sm:py-1 max-w-[165px] sm:max-w-xs truncate">
              <AlertTriangle className="size-3 shrink-0 text-amber-300" />
              <span className="truncate">{targetHint}</span>
            </div>
          )}
          {selectedSkill !== null && (
            <Button size="sm" variant="ghost" className="h-6 sm:h-7 px-1.5 sm:px-2 text-[10px] text-slate-300 hover:text-white"
              onClick={() => { setSelectedSkill(null); setSelectedPotionUid(null); setShowPotionPicker(false) }}>
              <X className="size-3 mr-0.5" />Hủy
            </Button>
          )}
        </div>
      </div>

      {isPlayerTurn && (
        <>
          <div className="grid grid-cols-3 gap-1 sm:gap-1.5">
            {activeUnit.skills.map((skill, i) => !skill ? null : (
              <SkillButton key={skill.id} skill={skill} index={i as 0 | 1 | 2}
                unit={activeUnit} selected={selectedSkill === i} onSelect={() => handleSkillClick(i as 0 | 1 | 2)} />
            ))}
          </div>

          <div className="grid grid-cols-4 gap-1 sm:gap-1.5">
            <Button variant="outline" size="sm"
              className={cn("gap-1 text-[10.5px] sm:text-xs h-7 sm:h-8 [@media(max-height:540px)]:!h-6 px-1.5 font-semibold", selectedSkill === "basic" && "border-amber-400 bg-amber-500/15 text-amber-200",
                activeUnit.isResting && activeUnit.range === "melee" && "opacity-40 cursor-not-allowed")}
              title={activeUnit.isResting && activeUnit.range === "melee" ? "Đang nghỉ ngơi — không thể tấn công thường" : undefined}
              onClick={() => {
                if (activeUnit.isResting && activeUnit.range === "melee") return
                setSelectedSkill(selectedSkill === "basic" ? null : "basic")
              }}>
              <Swords className="size-3 sm:size-3.5" />Đánh
            </Button>
            <Button variant="outline" size="sm"
              className={cn(
                "gap-1 text-[10.5px] sm:text-xs h-7 sm:h-8 [@media(max-height:540px)]:!h-6 px-1 font-semibold",
                activeUnit.row === "back"
                  ? "border-emerald-500/60 text-emerald-300 hover:bg-emerald-500/10"
                  : "hover:border-sky-400/50 hover:text-sky-300",
                activeUnit.isResting && "border-emerald-500/60 text-emerald-300"
              )}
              title={activeUnit.row === "front"
                ? "Lui về hàng sau (tướng cận chiến sẽ nghỉ ngơi, hồi 4% HP/lượt)"
                : "Tiến lên hàng trước (kết thúc nghỉ ngơi)"}
              onClick={() => { onChangeRow(activeUnit.uid); setSelectedSkill(null) }}>
              {activeUnit.row === "front"
                ? <><ArrowDown className="size-3 sm:size-3.5 shrink-0" /><span className="truncate">Lui sau{activeUnit.range === "melee" ? " 💤" : ""}</span></>
                : <><ArrowUp className="size-3 sm:size-3.5 shrink-0" /><span className="truncate">Tiến lên</span></>
              }
            </Button>
            <Button variant="outline" size="sm"
              className={cn("gap-1 text-[10.5px] sm:text-xs h-7 sm:h-8 [@media(max-height:540px)]:!h-6 px-1.5 font-combat-num font-semibold", showPotionPicker && "border-amber-400 bg-amber-500/15 text-amber-200",
                potionOnCd && "opacity-60 border-orange-500/40")}
              disabled={potionCount === 0 || potionOnCd}
              title={potionOnCd ? `Hồi chiêu — ${potionCdRoundsLeft} vòng nữa` : "Dùng thuốc (1 lần/2 vòng, không mất lượt)"}
              onClick={() => { setShowPotionPicker(v => !v); if (selectedSkill !== "potion") setSelectedSkill(null) }}>
              <FlaskConical className="size-3 sm:size-3.5" />
              {potionOnCd ? `${potionCdRoundsLeft}v` : `${potionCount}`}
            </Button>
            <Button variant="outline" size="sm"
              className="gap-1 text-[10.5px] sm:text-xs h-7 sm:h-8 [@media(max-height:540px)]:!h-6 px-1.5 text-slate-300 hover:text-amber-300 hover:border-amber-400/50"
              onClick={() => { onSkipTurn(); setSelectedSkill(null) }}>
              <Wind className="size-3 sm:size-3.5" /><span className="truncate">Bỏ qua</span>
            </Button>
          </div>

          {showPotionPicker && potions.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 pt-1 border-t border-white/10 max-h-28 overflow-y-auto">
              {potions.map(({ inv, item }) => (
                <Button key={inv.uid} size="sm" variant={selectedPotionUid === inv.uid ? "default" : "outline"}
                  className="h-auto py-1 px-2 flex flex-col items-start gap-0.5 text-left"
                  onClick={() => { setSelectedPotionUid(inv.uid); setSelectedSkill("potion"); setShowPotionPicker(false) }}>
                  <span className={cn("font-combat-title text-[10px] font-bold truncate w-full", RARITY_TEXT_CLASS[item.rarity])}>{item.name}</span>
                  <span className="text-[9px] font-combat-num opacity-75">×{inv.quantity}</span>
                </Button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
})

// ── Side Panel (Log + Stats — Slide-over drawer on mobile, inline on lg+) ────
type SidePanelTab = "log" | "stats"

const SidePanel = memo(function SidePanel({
  combat,
  logRef,
  dmgMap,
  isOpen,
  onToggle,
}: {
  combat: NonNullable<ReturnType<typeof useGame>["state"]["combat"]>
  logRef: React.RefObject<HTMLDivElement>
  dmgMap: Record<string, { dmg: number; heal: number; taken: number }>
  isOpen: boolean
  onToggle: () => void
}) {
  const [tab, setTab] = useState<SidePanelTab>("log")
  const lastLogCount = combat.log.length

  if (!isOpen) return null

  return (
    <>
      {/* Mobile / tablet backdrop */}
      <div
        className="fixed inset-0 z-55 bg-black/55 lg:hidden"
        onClick={onToggle}
        aria-hidden="true"
      />
      <aside className={cn(
        "fixed inset-y-0 right-0 z-60 w-[min(86vw,300px)] bg-[#131724]/98 border-l border-[#c79a4b]/40 shadow-2xl flex flex-col",
        "lg:static lg:z-auto lg:w-64 lg:bg-card/45 lg:border-l lg:border-border lg:shadow-none lg:flex-shrink-0",
      )}>
        <div className="flex items-center justify-between px-2.5 py-2 border-b border-border flex-shrink-0 min-h-[38px]">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setTab("log")}
              className={cn(
                "flex items-center gap-1 px-2 py-1 rounded text-[9px] font-fantasy uppercase tracking-wider transition-colors",
                tab === "log" ? "bg-primary/20 text-primary" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <ScrollText className="size-3" />
              Nhật ký
              {lastLogCount > 0 && (
                <span className="ml-0.5 text-[8px] bg-primary/20 text-primary px-1 rounded">{lastLogCount}</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setTab("stats")}
              className={cn(
                "flex items-center gap-1 px-2 py-1 rounded text-[9px] font-fantasy uppercase tracking-wider transition-colors",
                tab === "stats" ? "bg-primary/20 text-primary" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <BarChart2 className="size-3" />
              Sát thương
            </button>
          </div>
          <button
            type="button"
            onClick={onToggle}
            className="p-1 rounded hover:bg-muted/60 text-muted-foreground hover:text-foreground transition-colors"
            title="Đóng bảng"
          >
            <X className="size-4" />
          </button>
        </div>

        {tab === "log" && (
          <div ref={logRef} className="flex-1 overflow-y-auto p-2.5 space-y-0.5 text-[10px] font-mono min-h-0">
            {combat.log.map((l, idx) => (
              <p key={`${l.id}-${idx}`} className={cn(
                "leading-relaxed py-0.5 border-b border-border/20",
                idx === combat.log.length - 1 && "slide-in-right",
                l.kind === "damage"  && "text-rose-400",
                l.kind === "heal"    && "text-emerald-400",
                l.kind === "status"  && "text-violet-400",
                l.kind === "victory" && "text-amber-400 font-bold",
                l.kind === "defeat"  && "text-destructive font-bold",
                l.kind === "system"  && "text-primary/80 font-semibold",
                (!l.kind || l.kind === "info") && "text-muted-foreground",
              )}>{l.text.replace(/\s*\[src:[^\]]*\]/g, "")}</p>
            ))}
          </div>
        )}

        {tab === "stats" && (
          <div className="flex-1 overflow-y-auto min-h-0">
            <DamageStatsPanel units={combat.units} dmgMap={dmgMap} />
          </div>
        )}
      </aside>
    </>
  )
})

// ── Main Combat Screen ───────────────────────────────────────────────────────
export function CombatScreen() {
  const { dispatch, combatChooseSkill, combatBasicAttack, combatUsePotion, combatFlee, combatSkipTurn, combatChangeRow, towerContinue, towerGiveUp } = useGameActions()
  // PERF (Dirty Flag): chỉ re-render khi các field quan trọng thay đổi
  // Log append không trigger re-render nữa
  const combat = useGameSelector(s => s.combat, (a, b) => {
    if (a === b) return true
    if (!a || !b) return a === b
    return (
      a.round               === b.round               &&
      a.activeUnitIndex     === b.activeUnitIndex      &&
      a.awaitingPlayerInput === b.awaitingPlayerInput  &&
      a.ended               === b.ended                &&
      a.stage               === b.stage                &&
      a.log.length          === b.log.length           &&
      a.units               === b.units                &&
      a.watchMode           === b.watchMode            &&
      a.watchSpeed          === b.watchSpeed           &&
      a.order               === b.order
    )
  })
  const towerState = useGameSelector(s => s.towerState)
  const heroes = useGameSelector(s => s.heroes)
  const team = useGameSelector(s => s.team)
  const highestStage = useGameSelector(s => s.highestStage)
  const winStreak = useGameSelector(s => s.winStreak ?? 0)
  const perfectStreak = useGameSelector(s => s.perfectStreak ?? 0)
  const isTowerMode = !!towerState

  // Compute what rewards will actually be applied (mirrors reducer logic)
  const displayedRewards = useMemo(() => {
    if (!combat?.rewards) return null
    const isWatchMode = !!combat.watchMode
    const isReplay = !isTowerMode && combat.stage < highestStage
    if (isReplay || isWatchMode) {
      return {
        ...combat.rewards,
        gold: Math.floor(combat.rewards.gold / 2),
        gems: Math.floor(combat.rewards.gems / 2),
        xp: Math.floor(combat.rewards.xp / 2),
        items: [],
        isHalved: true,
      }
    }
    return { ...combat.rewards, isHalved: false }
  }, [combat?.rewards, combat?.watchMode, combat?.stage, isTowerMode, highestStage])
  const { play: playSound } = useSound()
  const { startMusic, stopMusic } = useMusicPlayer()
  const prevEndedRef = useRef<string | null | undefined>(null)
  const prevStageRef = useRef<number | null>(null)

  const arenaRef = useRef<HTMLDivElement>(null)
  const arenaCanvasRef = useRef<CombatArenaCanvasHandle>(null)
  const unitElemMap = useRef<Record<string, HTMLElement | null>>({})
  const registerUnitElem = useCallback((uid: string, el: HTMLElement | null) => {
    unitElemMap.current[uid] = el
  }, [])

  const getUnitBox = useCallback((uid: string) => {
    const arenaEl = arenaRef.current
    const el = unitElemMap.current[uid]
    if (!arenaEl || !el) return null
    const aRect = arenaEl.getBoundingClientRect()
    const uRect = el.getBoundingClientRect()
    return {
      x: uRect.left + uRect.width / 2 - aRect.left,
      y: uRect.top + uRect.height / 2 - aRect.top,
      w: uRect.width,
      h: uRect.height,
    }
  }, [])

  const launchProjectile = useCallback((fromUid: string, toUid: string, kind: ProjectileKind, color?: string) => {
    const from = getUnitBox(fromUid)
    const to = getUnitBox(toUid)
    if (!from || !to) return
    arenaCanvasRef.current?.launchProjectile({
      kind,
      fromX: from.x,
      fromY: from.y,
      toX: to.x,
      toY: to.y,
      color,
    })
  }, [getUnitBox])

  const spawnArenaShockwave = useCallback((targetUid: string, color: string, maxRadius = 135) => {
    const box = getUnitBox(targetUid)
    if (!box) return
    arenaCanvasRef.current?.spawnShockwave({
      x: box.x,
      y: box.y,
      color,
      maxRadius,
    })
  }, [getUnitBox])

  const spawnArenaEffect = useCallback((target: BattleUnit, event: VfxEvent, isCrit?: boolean, tintColor?: string) => {
    const box = getUnitBox(target.uid)
    if (!box) return
    arenaCanvasRef.current?.spawnEffect({
      event,
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      side: target.side as "player" | "enemy",
      isCrit,
      tintColor,
    })
  }, [getUnitBox])

  const spawnArenaFloat = useCallback((targetUid: string, text: string, color: string, variant: "normal" | "crit" | "heal" | "dot" | "miss" = "normal") => {
    const box = getUnitBox(targetUid)
    if (!box) return
    arenaCanvasRef.current?.spawnFloatingText({
      x: box.x,
      y: box.y - box.h * 0.25,
      text,
      color,
      variant,
    })
  }, [getUnitBox])

  const [cutIn, setCutIn] = useState<{
    id: number
    unitName: string
    skillName: string
    badge: string
    subtitle?: string
    color: string
    isBoss: boolean
    isUlt: boolean
    ultTheme?: UltCutsceneKind
    avatarSrc?: string
    unitTemplateId?: string
  } | null>(null)
  const [isArenaShaking, setIsArenaShaking] = useState(false)
  const [bossFlashColor, setBossFlashColor] = useState<string | null>(null)
  const cutInTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const shakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastSkillByCasterRef = useRef<Record<string, { spec: SkillAnimSpec; skillName: string; ts: number }>>({})

  useEffect(() => {
    return () => {
      if (cutInTimerRef.current) clearTimeout(cutInTimerRef.current)
      if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current)
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current)
    }
  }, [])

  const triggerCutInAndShake = useCallback((
    caster: BattleUnit,
    skillName: string,
    spec: SkillAnimSpec,
    skillId?: string,
    targetUid?: string,
  ) => {
    const perfOff = typeof document !== "undefined" && document.documentElement.classList.contains("perf-mode")
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    const avatarEl = unitElemMap.current[caster.uid]?.querySelector("img")
    const avatarSrc = avatarEl?.getAttribute("src") ?? undefined
    const isTrueUlt = !!spec.isUlt
    const fast = typeof window !== "undefined" && window.localStorage.getItem("aetheria-combat-speed") === "2"
    const cutsceneDurMs = isTrueUlt ? (fast ? 900 : 1450) : 1350

    setCutIn({
      id: Date.now(),
      unitName: caster.name,
      skillName,
      badge: spec.badgeLabel,
      subtitle: spec.ultSubtitle,
      color: spec.tintColor,
      isBoss: !!caster.isBoss,
      isUlt: isTrueUlt,
      ultTheme: spec.ultTheme,
      avatarSrc,
      unitTemplateId: caster.templateId,
    })
    if (cutInTimerRef.current) clearTimeout(cutInTimerRef.current)
    cutInTimerRef.current = setTimeout(() => setCutIn(null), cutsceneDurMs)

    if (isTrueUlt && !reduced && typeof window !== "undefined") {
      // Pause AI turn stepper briefly so the Ultimate cutscene finishes cleanly before next bot acts
      const holdMs = fast ? 650 : 1220
      ;(window as any).__aetheriaUltHoldUntilMs = Math.max(
        (window as any).__aetheriaUltHoldUntilMs ?? 0,
        Date.now() + holdMs,
      )
    }

    if (!reduced && spec.ultTheme) {
      const cBox = getUnitBox(caster.uid)
      const tBox = targetUid ? getUnitBox(targetUid) : null
      arenaCanvasRef.current?.playUltCutscene({
        theme: spec.ultTheme,
        skillId,
        color: spec.tintColor,
        casterX: cBox?.x ?? 0,
        casterY: cBox?.y ?? 0,
        targetX: tBox?.x ?? 0,
        targetY: tBox?.y ?? 0,
        casterSide: caster.side,
        durationMs: cutsceneDurMs,
      })
    }

    if (!perfOff && !reduced) {
      setIsArenaShaking(true)
      if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current)
      shakeTimerRef.current = setTimeout(() => setIsArenaShaking(false), isTrueUlt ? 520 : 380)

      setBossFlashColor(spec.tintColor)
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current)
      flashTimerRef.current = setTimeout(() => setBossFlashColor(null), isTrueUlt ? 540 : 420)
      arenaCanvasRef.current?.triggerImpactFlash(spec.tintColor, isTrueUlt ? 0.44 : 0.32)
    }
  }, [getUnitBox])

  // Bắt đầu nhạc chiến đấu khi stage thay đổi (trận mới)
  useEffect(() => {
    if (!combat) return
    if (combat.stage === prevStageRef.current) return
    prevStageRef.current = combat.stage
    const isBossStage = (combat.stage > 0 && combat.stage % 10 === 0) || combat.units.some(u => u.isBoss)
    startMusic(isBossStage ? "boss" : "battle")
    if (isBossStage) {
      playSound("boss_appear")
    }
  }, [combat?.stage, combat?.units, startMusic, playSound])

  // Khi combat unmount, về lobby
  useEffect(() => {
    return () => { startMusic("lobby") }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const [selectedSkill, setSelectedSkill] = useState<0 | 1 | 2 | "basic" | "potion" | null>(null)
  const [selectedPotionUid, setSelectedPotionUid] = useState<string | null>(null)
  const vfxTriggers = useRef<Record<string, (e: VfxEvent) => void>>({})
  const registerVfx = useCallback((uid: string, trigger: (e: VfxEvent) => void) => {
    vfxTriggers.current[uid] = trigger
  }, [])
  const fireVfx = useCallback((uid: string, event: VfxEvent) => {
    vfxTriggers.current[uid]?.(event)
  }, [])
  const [sidePanelOpen, setSidePanelOpen] = useState(() => (
    typeof window !== "undefined" ? window.innerWidth >= 1024 : false
  ))
  const [defeatOverlayHidden, setDefeatOverlayHidden] = useState(false)
  const [inspectedUnitUid, setInspectedUnitUid] = useState<string | null>(null)
  const [statusPopup, setStatusPopup] = useState<{ kind: string; name: string; value: number; turns: number } | null>(null)
  const [arenaBgOk, setArenaBgOk] = useState(true)
  const [normalFast, setNormalFast] = useState(false)
  useEffect(() => {
    try {
      if (window.localStorage.getItem("aetheria-combat-speed") === "2") {
        setNormalFast(true)
      }
    } catch { /* ignore */ }
  }, [])
  const toggleNormalFast = useCallback(() => {
    setNormalFast(prev => {
      const next = !prev
      try { window.localStorage.setItem("aetheria-combat-speed", next ? "2" : "1") } catch { /* ignore */ }
      return next
    })
  }, [])
  const inspectedUnit = inspectedUnitUid
    ? combat?.units.find(u => u.uid === inspectedUnitUid) ?? null
    : null
  const logRef = useRef<HTMLDivElement>(null)
  const prevLogLen = useRef(0)

  const handleInspectUnit = useCallback((u: BattleUnit) => {
    setInspectedUnitUid(u.uid)
  }, [])
  const handleStatusClick = useCallback((s: { kind: string; name: string; value: number; turns: number }) => {
    setStatusPopup(s)
  }, [])

  const dmgMapRef = useRef<Record<string, { dmg: number; heal: number; taken: number }>>({})
  const [dmgMap, setDmgMap] = useState<Record<string, { dmg: number; heal: number; taken: number }>>({})

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [combat?.log.length])

  // Parse new log entries → floating numbers + damage stats + per-skill VFX & projectiles
  useEffect(() => {
    if (!combat) return
    const newEntries = combat.log.slice(prevLogLen.current)
    prevLogLen.current = combat.log.length
    if (!newEntries.length) return

    const byUid = new Map(combat.units.map(u => [u.uid, u]))
    const findUnit = (uid?: string, name?: string) =>
      (uid ? byUid.get(uid) : undefined) ?? (name ? combat.units.find(u => u.name === name) : undefined)

    const dmgAdditions: Record<string, { dmg: number; heal: number; taken: number }> = {}
    const dmgTargetPairs = new Set<string>()
    for (const entry of newEntries) {
      const p = parseCombatLogLine(entry.text)
      if (p.dmg) {
        const a = findUnit(entry.casterUid, p.dmg.attacker)
        const t = findUnit(entry.targetUid, p.dmg.target)
        if (a && t) dmgTargetPairs.add(`${a.uid}->${t.uid}`)
      }
    }

    let projBudget = 8
    const now = Date.now()

    for (const entry of newEntries) {
      const text = entry.text
      const parsed = parseCombatLogLine(text)

      // 1. Victory / Defeat
      if (entry.kind === "victory") {
        combat.units.filter(u => u.side === "player").forEach(u => fireVfx(u.uid, "victory"))
        continue
      }
      if (entry.kind === "defeat") {
        combat.units.filter(u => u.side === "player").forEach(u => fireVfx(u.uid, "defeat"))
        continue
      }

      // 2. Skill Cast ("★ Caster dùng [Skill]")
      if (entry.kind === "info" && entry.skillId && entry.casterUid) {
        const caster = byUid.get(entry.casterUid)
        const spec = resolveSkillAnimation(entry.skillId, caster)
        const skillName = parsed.skill?.skillName ?? entry.skillId
        lastSkillByCasterRef.current[entry.casterUid] = { spec, skillName, ts: now }

        playSound(spec.sfx)
        fireVfx(entry.casterUid, spec.vfx)

        if (caster) {
          spawnArenaEffect(caster, spec.vfx, false, spec.tintColor)
          if (spec.isBossOrUlt) {
            spawnArenaShockwave(caster.uid, spec.tintColor, caster.isBoss ? 175 : spec.isUlt ? 165 : 130)
            triggerCutInAndShake(caster, skillName, spec, entry.skillId, entry.targetUid)
          }
        }

        if (entry.targetUid && spec.projectile && projBudget > 0 && !dmgTargetPairs.has(`${entry.casterUid}->${entry.targetUid}`)) {
          projBudget--
          launchProjectile(entry.casterUid, entry.targetUid, spec.projectile, spec.tintColor)
          fireVfx(entry.targetUid, spec.vfx)
          const tgt = byUid.get(entry.targetUid)
          if (tgt) spawnArenaEffect(tgt, spec.vfx, false, spec.tintColor)
        }
        continue
      }

      // 3. Damage hit
      if (parsed.dmg) {
        const attacker = findUnit(entry.casterUid, parsed.dmg.attacker)
        const target   = findUnit(entry.targetUid, parsed.dmg.target)
        const dmgVal = parsed.dmg.amount
        const isCrit = parsed.dmg.isCrit

        if (target) {
          spawnArenaFloat(
            target.uid,
            isCrit ? `💥 ${dmgVal.toLocaleString()}` : `-${dmgVal.toLocaleString()}`,
            isCrit ? "#fde047" : "#fb7185",
            isCrit ? "crit" : "normal",
          )
        }
        if (attacker) {
          if (!dmgAdditions[attacker.uid]) dmgAdditions[attacker.uid] = { dmg: 0, heal: 0, taken: 0 }
          dmgAdditions[attacker.uid].dmg += dmgVal
        }
        if (target && dmgVal > 0) {
          if (!dmgAdditions[target.uid]) dmgAdditions[target.uid] = { dmg: 0, heal: 0, taken: 0 }
          dmgAdditions[target.uid].taken += dmgVal
        }

        const isSkillHit = text.includes("✦") || text.includes("✯")
        const recent = attacker ? lastSkillByCasterRef.current[attacker.uid] : undefined
        const useSkillSpec = isSkillHit && recent && (now - recent.ts) < 1600
        const spec = useSkillSpec ? recent.spec : resolveBasicAttackAnimation(attacker)

        if (attacker && target && spec.projectile && projBudget > 0) {
          projBudget--
          launchProjectile(attacker.uid, target.uid, spec.projectile, spec.tintColor)
        }

        if (target) {
          fireVfx(target.uid, isCrit ? "crit" : spec.vfx)
          spawnArenaEffect(target, spec.vfx, isCrit, spec.tintColor)
          if (isCrit || spec.isBossOrUlt) {
            spawnArenaShockwave(target.uid, isCrit ? "#fde047" : spec.tintColor, isCrit ? 120 : 105)
          }
          if (isCrit) {
            arenaCanvasRef.current?.triggerImpactFlash("#fde047", 0.22)
          }
        }
        if (isCrit) {
          playSound("crit")
          if (attacker) fireVfx(attacker.uid, "crit")
        } else if (!useSkillSpec) {
          playSound(spec.sfx)
        }

        const hasShield = target?.statuses.some(s => s.kind === "shield" && s.value > 0)
        if (hasShield && target) {
          fireVfx(target.uid, "shield_hit")
          spawnArenaEffect(target, "shield_hit", false, "#38bdf8")
          playSound("shield_block")
        }
        continue
      }

      // 4. Heal
      if (parsed.heal) {
        const caster = findUnit(entry.casterUid, parsed.heal.caster)
        const target = findUnit(entry.targetUid, parsed.heal.target)
        const healVal = parsed.heal.amount
        if (target) {
          spawnArenaFloat(target.uid, `+${healVal.toLocaleString()}`, "#4ade80", "heal")
          fireVfx(target.uid, parsed.heal.self ? "heal_self" : "heal")
          spawnArenaEffect(target, parsed.heal.self ? "heal_self" : "heal", false, "#4ade80")
        }
        const statOwner = caster ?? (parsed.heal.self ? target : undefined)
        if (statOwner) {
          if (!dmgAdditions[statOwner.uid]) dmgAdditions[statOwner.uid] = { dmg: 0, heal: 0, taken: 0 }
          dmgAdditions[statOwner.uid].heal += healVal
        }
        playSound("heal")
        continue
      }

      // 5. DoT (🔥 burn, 🩸 bleed, ☠️ poison)
      if (parsed.dot) {
        const target = findUnit(entry.targetUid, parsed.dot.target)
        const dotCaster = parsed.dot.srcUid ? byUid.get(parsed.dot.srcUid) : undefined
        const dotVal = parsed.dot.amount
        const dotIcon = parsed.dot.kind === "burn" ? "🔥" : parsed.dot.kind === "bleed" ? "🩸" : "☠"
        const dotColor = parsed.dot.kind === "burn" ? "#fb923c" : parsed.dot.kind === "bleed" ? "#fb7185" : "#4ade80"
        const dotVfx: VfxEvent = parsed.dot.kind === "burn" ? "dot_burn" : parsed.dot.kind === "bleed" ? "dot_bleed" : "dot_poison"

        if (target) {
          spawnArenaFloat(target.uid, `${dotIcon}-${dotVal.toLocaleString()}`, dotColor, "dot")
          fireVfx(target.uid, dotVfx)
          spawnArenaEffect(target, dotVfx, false, dotColor)
        }
        if (dotCaster) {
          if (!dmgAdditions[dotCaster.uid]) dmgAdditions[dotCaster.uid] = { dmg: 0, heal: 0, taken: 0 }
          dmgAdditions[dotCaster.uid].dmg += dotVal
        }
        if (target && dotVal > 0) {
          if (!dmgAdditions[target.uid]) dmgAdditions[target.uid] = { dmg: 0, heal: 0, taken: 0 }
          dmgAdditions[target.uid].taken += dotVal
        }
        playSound(parsed.dot.kind === "burn" ? "dot_burn" : parsed.dot.kind === "bleed" ? "dot_bleed" : "dot_poison")
        continue
      }

      // 6. Miss
      if (parsed.miss) {
        const attacker = findUnit(entry.casterUid, parsed.miss.attacker)
        const target   = findUnit(entry.targetUid, parsed.miss.target)
        const dodgeUnit = target ?? attacker
        if (dodgeUnit) {
          spawnArenaFloat(dodgeUnit.uid, "NÉ!", "#93c5fd", "miss")
          fireVfx(dodgeUnit.uid, "miss")
          spawnArenaEffect(dodgeUnit, "miss", false, "#93c5fd")
        }
        playSound("miss")
        continue
      }

      // 7. Death
      if (parsed.death) {
        const deadUnit = findUnit(entry.targetUid, parsed.death.target)
        const isBossStage = (combat.stage > 0 && combat.stage % 10 === 0) || !!deadUnit?.isBoss
        if (deadUnit?.side === "enemy" && isBossStage) playSound("death_boss")
        else playSound("death")
        if (deadUnit) {
          fireVfx(deadUnit.uid, "death")
          spawnArenaEffect(deadUnit, "death", false, "#f43f5e")
        }
        continue
      }

      // 8. Shield / Stun / Buff / Debuff
      if (parsed.shieldBreak) {
        const tgt = findUnit(entry.targetUid, parsed.shieldBreak.target)
        playSound("shield_break")
        if (tgt) {
          fireVfx(tgt.uid, "shield_hit")
          spawnArenaEffect(tgt, "shield_hit", false, "#38bdf8")
        }
      } else if (parsed.shieldGain) {
        const tgt = findUnit(entry.targetUid, parsed.shieldGain.target)
        playSound("shield_block")
        if (tgt) {
          fireVfx(tgt.uid, "shield_gain")
          spawnArenaEffect(tgt, "shield_gain", false, "#38bdf8")
        }
      } else if (parsed.stun) {
        const tgt = findUnit(entry.targetUid, parsed.stun.target)
        playSound("stun")
        if (tgt) {
          fireVfx(tgt.uid, "stun")
          spawnArenaEffect(tgt, "stun", false, "#facc15")
        }
      } else if (parsed.buff) {
        const tgt = findUnit(entry.targetUid, parsed.buff.target)
        playSound("buff")
        if (tgt) {
          fireVfx(tgt.uid, "buff")
          spawnArenaEffect(tgt, "buff", false, "#fbbf24")
        }
      } else if (parsed.debuff) {
        const tgt = findUnit(entry.targetUid, parsed.debuff.target)
        playSound("debuff")
        if (tgt) {
          fireVfx(tgt.uid, "debuff")
          spawnArenaEffect(tgt, "debuff", false, "#c084fc")
        }
      }
    }

    if (Object.keys(dmgAdditions).length) {
      const next = { ...dmgMapRef.current }
      for (const [uid, delta] of Object.entries(dmgAdditions)) {
        next[uid] = {
          dmg:   (next[uid]?.dmg   ?? 0) + delta.dmg,
          heal:  (next[uid]?.heal  ?? 0) + delta.heal,
          taken: (next[uid]?.taken ?? 0) + delta.taken,
        }
      }
      dmgMapRef.current = next
      setDmgMap(next)
    }
  }, [combat?.log.length, combat, fireVfx, launchProjectile, playSound, spawnArenaEffect, spawnArenaFloat, spawnArenaShockwave, triggerCutInAndShake])

  useEffect(() => {
    setSelectedSkill(null)
    setSelectedPotionUid(null)
  }, [combat?.activeUnitIndex, combat?.round])

  useEffect(() => {
    if (!combat) return
    dmgMapRef.current = {}
    setDmgMap({})
    setDefeatOverlayHidden(false)
    setCutIn(null)
    lastSkillByCasterRef.current = {}
    const requests = combat.units.map((u) => {
      const tpl = HEROES_BY_ID[u.templateId]
      return {
        templateId: u.templateId, name: u.name, role: u.role,
        rarity: u.rarity, origins: u.origins,
        isEnemy: u.side === "enemy", flavor: tpl?.flavor,
      }
    })
    preloadAvatars(requests)
    prevLogLen.current = combat.log.length
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [combat?.stage, !!combat])

  // Victory/Defeat sound (triggered by combat.ended changing)
  useEffect(() => {
    if (!combat) return
    const ended = combat.ended
    if (ended && ended !== prevEndedRef.current) {
      if (ended === "victory") {
        stopMusic()
        playSound("victory")
      } else if (ended === "defeat") {
        stopMusic()
        playSound("defeat")
      }
    }
    prevEndedRef.current = ended
  }, [combat?.ended, playSound, stopMusic])



  const activeUnit = useMemo(() => {
    if (!combat) return undefined
    return combat.units.find((u) => u.uid === combat.order[combat.activeUnitIndex])
  }, [combat])

  // PERF (Rules of Hooks): useMemo phải đứng TRƯỚC mọi early return
  const playerUnits = useMemo(
    () => combat?.units.filter((u) => u.side === "player") ?? [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [combat?.units]
  )
  const enemyUnits = useMemo(
    () => combat?.units.filter((u) => u.side === "enemy") ?? [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [combat?.units]
  )
  const turnOrderMap = useMemo<Record<string, number>>(() => {
    if (!combat) return {}
    const map: Record<string, number> = {}
    combat.order.slice(combat.activeUnitIndex).forEach((uid, i) => { map[uid] = i })
    return map
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [combat?.order, combat?.activeUnitIndex])

  // PERF: memoize warFire state BEFORE early return (Rules of Hooks)
  const warFireInfo = useMemo(() => {
    if (!combat) return { stage: 0, roundsLeft: 0 }
    return { stage: warFireStage(combat.round), roundsLeft: WAR_FIRE_START_ROUND - combat.round }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [combat?.round])

  if (!combat) return null

  const targetMode = (() => {
    if (selectedSkill === "basic") return "enemy"
    if (selectedSkill === "potion") return "ally"
    if (typeof selectedSkill === "number") {
      const sk = activeUnit?.skills[selectedSkill]
      if (sk?.targeting === "enemy") return "enemy"
      if (sk?.targeting === "ally")  return "ally"
    }
    return null
  })()

  const onUnitClick = (target: BattleUnit) => {
    // Enemy click: if no skill/action selected (or in watch mode), open inspect
    if (target.side === "enemy") {
      const hasActionSelected = selectedSkill === "basic" || typeof selectedSkill === "number"
      const canAct = combat.awaitingPlayerInput && activeUnit && activeUnit.side === "player"
      if (!hasActionSelected || !canAct) {
        setInspectedUnitUid(target.uid)
        return
      }
    }

    if (!combat.awaitingPlayerInput || !activeUnit || activeUnit.side !== "player") return

    // Tanker/tank/defender cannot target back row enemies
    if ((activeUnit.role === "tank" || activeUnit.role === "defender") && target.side === "enemy" && target.row === "back") {
      return // silently blocked
    }

    if (selectedSkill === "basic") {
      if (target.side !== "enemy" || target.hp <= 0) return
      combatBasicAttack(target.uid); setSelectedSkill(null); return
    }
    if (selectedSkill === "potion") {
      if (target.side !== "player" || target.hp <= 0 || !selectedPotionUid) return
      combatUsePotion(selectedPotionUid, target.uid)
      setSelectedSkill(null); setSelectedPotionUid(null); return
    }
    if (typeof selectedSkill === "number") {
      const skill = activeUnit.skills[selectedSkill]
      if (!skill) return
      if (skill.targeting === "enemy" && (target.side !== "enemy" || target.hp <= 0)) return
      if (skill.targeting === "ally"  && (target.side !== "player" || target.hp <= 0)) return
      // Tanker cannot target enemy back row with skills either
      if ((activeUnit.role === "tank" || activeUnit.role === "defender") && target.side === "enemy" && target.row === "back") return
      combatChooseSkill(selectedSkill, target.uid)
      setSelectedSkill(null)
    }
  }

  const fireAOEorSelf = (idx: 0 | 1 | 2) => {
    if (!activeUnit) return
    const skill = activeUnit.skills[idx]
    if (!skill) return
    const needsTarget = skill.targeting === "enemy" || skill.targeting === "ally"
    if (needsTarget) { setSelectedSkill(idx) }
    else { combatChooseSkill(idx, null); setSelectedSkill(null) }
  }

  // ── Victory / Defeat ─────────────────────────────────────────────────────
  // When defeat overlay is hidden, render the battlefield normally but with a floating exit button
  if (combat.ended === "defeat" && defeatOverlayHidden) {
    // Fall through to main layout below — the floating button is rendered there
  } else if (combat.ended) {
    const isVictory = combat.ended === "victory"
    const isDefeat  = combat.ended === "defeat"

    // ── Tower Post-Victory: Heal + Swap UI ─────────────────────────────
    if (isTowerMode && isVictory && towerState.postVictoryStep === "choose_hero") {
      const benchHeroes = heroes.filter(h => !team.includes(h.uid))
      return (
        <div className="fixed inset-0 z-50 grid place-items-center bg-background/95 backdrop-blur-md p-4">
          <div className="max-w-lg w-full rounded-2xl border-2 border-primary/30 bg-card ornate-border p-6 space-y-4">
            <div className="text-center">
              <div className="text-4xl mb-1 animate-bounce">🏆</div>
              <h2 className="font-fantasy text-2xl font-bold text-rarity-legendary">TẦNG {towerState.floor} HOÀN THÀNH!</h2>
              <p className="text-sm text-muted-foreground mt-1">Tất cả anh hùng được hồi <span className="text-emerald-400 font-bold">30% HP tối đa</span></p>
            </div>

            {/* Rewards */}
            {displayedRewards && (
              <div className="space-y-1 text-sm bg-muted/30 rounded-lg p-3 text-left">
                <p className="font-fantasy text-[9px] uppercase tracking-widest text-muted-foreground mb-1">Phần thưởng tầng</p>
                <div className="flex justify-between"><span className="text-muted-foreground">Vàng</span><span className="font-bold text-amber-400">+{displayedRewards.gold.toLocaleString()}🪙</span></div>
                {displayedRewards.gems > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Đá quý</span><span className="font-bold text-cyan-400">+{displayedRewards.gems}💎</span></div>}
                <div className="flex justify-between"><span className="text-muted-foreground">Kinh nghiệm</span><span className="font-bold text-primary">+{displayedRewards.xp} XP</span></div>
              </div>
            )}

            {/* Swap hero section */}
            <div>
              <p className="text-xs font-fantasy font-semibold text-muted-foreground mb-2 uppercase tracking-wide">🔄 Thay thế anh hùng từ kho (tùy chọn)</p>
              {benchHeroes.length === 0 ? (
                <p className="text-xs text-muted-foreground italic">Không có anh hùng trong kho</p>
              ) : (
                <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto">
                  {benchHeroes.map(h => {
                    const tpl = HEROES_BY_ID[h.templateId]
                    if (!tpl) return null
                    const isSelected = towerState.pendingSwapHeroUid === h.uid
                    return (
                      <button
                        key={h.uid}
                        onClick={() => dispatch({ type: "TOWER_SET_PENDING_SWAP", heroUid: isSelected ? null : h.uid, slot: isSelected ? null : (towerState.pendingSwapSlot ?? 0) })}
                        className={cn(
                          "text-left p-2 rounded-lg border text-xs transition-all",
                          isSelected
                            ? "border-primary bg-primary/20 text-primary"
                            : "border-border bg-muted/20 hover:border-primary/50"
                        )}
                      >
                        <div className={cn("font-fantasy font-bold truncate", RARITY_TEXT_CLASS[tpl.rarity])}>{tpl.name}</div>
                        <div className="text-muted-foreground">{tpl.role} · Lv{h.level}</div>
                      </button>
                    )
                  })}
                </div>
              )}

              {/* If a bench hero is selected, let player pick which slot */}
              {towerState.pendingSwapHeroUid && (
                <div className="mt-2">
                  <p className="text-xs text-muted-foreground mb-1">Chọn vị trí thay thế trong đội:</p>
                  <div className="flex gap-1 flex-wrap">
                    {team.map((uid, i) => {
                      const h = uid ? heroes.find(x => x.uid === uid) : null
                      const tpl = h ? HEROES_BY_ID[h.templateId] : null
                      return (
                        <button
                          key={i}
                          onClick={() => dispatch({ type: "TOWER_SET_PENDING_SWAP", heroUid: towerState.pendingSwapHeroUid, slot: i })}
                          className={cn(
                            "px-2 py-1 rounded border text-xs",
                            towerState.pendingSwapSlot === i
                              ? "border-primary bg-primary/20 text-primary"
                              : "border-border bg-muted/20 hover:border-primary/50"
                          )}
                        >
                          {tpl ? <span className={RARITY_TEXT_CLASS[tpl.rarity]}>{tpl.name.split(" ")[0]}</span> : <span className="text-muted-foreground">Trống {i+1}</span>}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Confirm swap button */}
              {towerState.pendingSwapHeroUid && towerState.pendingSwapSlot !== null && (
                <button
                  onClick={() => {
                    dispatch({ type: "TOWER_SWAP_HERO", heroUid: towerState.pendingSwapHeroUid!, slot: towerState.pendingSwapSlot! })
                  }}
                  className="mt-2 w-full py-1.5 rounded-lg bg-primary/20 border border-primary/50 text-primary text-xs font-fantasy font-semibold hover:bg-primary/30"
                >
                  ✅ Xác nhận thay thế
                </button>
              )}
            </div>

            {/* Action buttons */}
            <div className="flex gap-3">
              <button
                onClick={towerGiveUp}
                className="flex-1 py-2 rounded-lg border border-destructive/50 text-destructive text-sm font-fantasy hover:bg-destructive/10 transition-colors"
              >
                🏳 Bỏ Cuộc
              </button>
              <button
                onClick={() => {
                  // Apply 30% heal and advance
                  dispatch({ type: "TOWER_HEAL_TEAM" })
                  dispatch({ type: "END_COMBAT" })
                  towerContinue()
                }}
                className="flex-2 flex-grow py-2 rounded-lg bg-primary text-primary-foreground text-sm font-fantasy font-bold hover:bg-primary/90 transition-colors"
              >
                ⬆ Tiếp Tục — Tầng {towerState.floor + 1}
              </button>
            </div>
          </div>
        </div>
      )
    }

    // ── Standard Victory / Defeat ──────────────────────────────────────
    return (
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-background/95 backdrop-blur-md p-0 sm:p-4">
        <div className="w-full sm:max-w-md max-h-[92dvh] sm:max-h-[90dvh] flex flex-col rounded-t-2xl sm:rounded-2xl border-2 border-primary/30 bg-card ornate-border overflow-hidden">

          {/* ── Scrollable content area ── */}
          <div className="flex-1 overflow-y-auto overscroll-contain px-6 pt-6 pb-2 space-y-4 text-center">
            <div className={cn("text-5xl mb-2", isVictory && "animate-bounce")}>
              {isVictory ? "🏆" : isDefeat ? "💀" : "🏃"}
            </div>
            <h2 className={cn("font-fantasy text-3xl font-bold tracking-wide",
              isVictory ? "text-rarity-legendary" : isDefeat ? "text-destructive" : "text-muted-foreground")}>
              {isVictory ? "CHIẾN THẮNG!" : isDefeat ? (isTowerMode ? `THẤT BẠI — Tầng ${towerState?.floor}` : "THẤT BẠI") : "ĐÃ BỎ CHẠY"}
            </h2>
            {displayedRewards && isVictory && (
              <div className="space-y-1.5 text-sm bg-muted/30 rounded-lg p-4 text-left">
                <p className="font-fantasy text-[9px] uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-2">
                  Phần thưởng
                  {displayedRewards.isHalved && (
                    <span className="text-amber-400 bg-amber-500/15 border border-amber-500/30 rounded px-1.5 py-0.5 text-[9px] normal-case">½ chơi lại</span>
                  )}
                </p>
                <div className="flex justify-between"><span className="text-muted-foreground">Vàng</span><span className="font-bold text-amber-400">+{displayedRewards.gold.toLocaleString()}🪙</span></div>
                {displayedRewards.gems > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Đá quý</span><span className="font-bold text-cyan-400">+{displayedRewards.gems}💎</span></div>}
                <div className="flex justify-between"><span className="text-muted-foreground">Kinh nghiệm</span><span className="font-bold text-primary">+{displayedRewards.xp} XP</span></div>
                {displayedRewards.items.map((it, i) => {
                  const item = ITEMS_BY_ID[it.itemId]
                  return <div key={i} className="flex justify-between"><span className="text-muted-foreground">Vật phẩm</span><span className={cn("font-bold", item ? RARITY_TEXT_CLASS[item.rarity] : "")}>{item?.name} ×{it.quantity}</span></div>
                })}
              </div>
            )}

            {/* Streak loss warning on defeat */}
            {isDefeat && !isTowerMode && winStreak > 0 && (
              <div className="text-left bg-red-950/30 rounded-lg p-3 border border-red-500/30">
                <p className="text-[11px] text-red-300 font-bold flex items-center gap-1.5 mb-1">
                  💔 Chuỗi diệt mất!
                </p>
                <p className="text-[10px] text-red-400/80">
                  Chuỗi thắng ×{winStreak}{perfectStreak > 0 ? ` & Hoàn hảo ×${perfectStreak}` : ""} đã bị phá do thua trận.
                </p>
              </div>
            )}

            {/* Damage summary on end screen */}
            {Object.keys(dmgMap).length > 0 && (
              <div className="text-left bg-muted/20 rounded-lg p-3 border border-border">
                <p className="font-fantasy text-[9px] uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-1">
                  <BarChart2 className="size-3" />Thống kê sát thương
                </p>
                <DamageStatsPanel units={combat.units} dmgMap={dmgMap} />
              </div>
            )}
          </div>

          {/* ── Pinned action buttons at bottom — always visible ── */}
          <div className="flex-shrink-0 px-6 pb-6 pt-3 border-t border-border/40 bg-card space-y-2">
            {isDefeat ? (
              <>
                <button
                  className="w-full py-2.5 rounded-xl bg-muted/40 border border-border hover:bg-muted/70 text-foreground text-sm font-fantasy font-semibold transition-colors flex items-center justify-center gap-2"
                  onClick={() => setDefeatOverlayHidden(true)}
                >
                  <Eye className="size-4" />
                  Xem lại trận chiến
                </button>
                <Button size="lg" className="w-full font-fantasy tracking-wider" onClick={() => dispatch({ type: "END_COMBAT" })}>
                  Quay lại
                </Button>
              </>
            ) : (
              <Button size="lg" className="w-full font-fantasy tracking-wider" onClick={() => dispatch({ type: "END_COMBAT" })}>
                Tiếp tục →
              </Button>
            )}
          </div>

        </div>
      </div>
    )
  }

  // ── Main Layout (Tactical Arena HUD) ──────────────────────────────────────
  const hasBossInStage = (combat.stage > 0 && combat.stage % 10 === 0) || enemyUnits.some(u => u.isBoss)

  return (
    <div
      data-boss={hasBossInStage ? "true" : "false"}
      className="fixed inset-0 z-50 bg-[#10131e] flex flex-col combat-screen-root overflow-hidden"
    >
      {/* Hand-Painted 2D Stone Bridge Backdrop + Warm Storybook Scrim */}
      {arenaBgOk && (
        <img
          src={INDIE_ART.combatBridge}
          alt="Cầu Đá Chiến Trường Aetheria"
          referrerPolicy="no-referrer"
          onError={() => setArenaBgOk(false)}
          className="absolute inset-0 w-full h-full object-cover object-center opacity-55 pointer-events-none select-none z-0"
        />
      )}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none z-0 bg-gradient-to-b from-[#10131e]/82 via-[#121523]/28 to-[#10131e]/90"
      />

      {/* Floating defeat review bar */}
      {defeatOverlayHidden && combat.ended === "defeat" && (
        <div className="relative z-40 flex items-center justify-between gap-3 px-4 py-2 bg-destructive/15 border-b border-destructive/40 flex-shrink-0">
          <div className="flex items-center gap-2 text-destructive text-xs font-combat-title font-semibold">
            <Skull className="size-4" />
            Đang xem lại trận thua
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setDefeatOverlayHidden(false)}
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-muted/60 border border-border text-foreground text-xs font-combat-title hover:bg-muted transition-colors"
            >
              <ScrollText className="size-3" />
              Xem kết quả
            </button>
            <button
              onClick={() => dispatch({ type: "END_COMBAT" })}
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-destructive/20 border border-destructive/50 text-destructive text-xs font-combat-title font-semibold hover:bg-destructive/30 transition-colors"
            >
              <X className="size-3" />
              Thoát
            </button>
          </div>
        </div>
      )}

      {/* Top Tactical Header */}
      <div className="relative z-10 combat-header px-2 sm:px-3 py-1 flex items-center justify-between gap-1.5 flex-shrink-0">
        <div className="flex items-center gap-1 sm:gap-2 min-w-0">
          <h2 className="font-combat-title text-[11px] sm:text-sm font-bold text-amber-300 tracking-wide truncate flex items-center gap-1">
            {hasBossInStage && <Crown className="size-3 sm:size-4 text-rose-400 shrink-0" />}
            <span>{isTowerMode ? "🗼 Tháp" : hasBossInStage ? "Boss" : "⚔ Đấu"} · T{combat.stage}</span>
          </h2>
          <span className="text-[9.5px] sm:text-[10px] bg-slate-900/80 border border-sky-400/25 rounded-md px-1.5 py-0.5 text-sky-200 font-combat-num shrink-0 whitespace-nowrap">
            V{combat.round}
          </span>
          {warFireInfo.stage > 0 ? (
            <span className="flex items-center gap-0.5 text-[8.5px] sm:text-[9px] bg-red-700/35 text-red-200 border border-red-500/55 rounded-md px-1.5 py-0.5 font-bold font-combat-num shrink-0">
              🔥C{warFireInfo.stage} <span className="hidden sm:inline">· -{Math.round(warFireDmgPct(warFireInfo.stage)*100)}%</span>
            </span>
          ) : warFireInfo.roundsLeft <= 3 && warFireInfo.roundsLeft > 0 ? (
            <span className="hidden sm:flex items-center gap-1 text-[9px] bg-orange-700/25 text-orange-200 border border-orange-500/45 rounded-md px-1.5 py-0.5 font-combat-num">
              ⚠️ Chiến Hỏa sau {warFireInfo.roundsLeft}v
            </span>
          ) : null}
          {combat.watchMode && (
            <span className="hidden sm:flex items-center gap-1 text-[9px] bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 rounded-md px-1.5 py-0.5">
              <Eye className="size-2.5" />Xem
            </span>
          )}
          {combat.isPvp && !combat.awaitingPlayerInput && !combat.ended && (
            <span className="flex items-center gap-1 text-[8.5px] sm:text-[9px] bg-amber-500/15 text-amber-300 border border-amber-500/35 rounded-md px-1.5 py-0.5">
              ⏳ Chờ...
            </span>
          )}
          {combat.isPvp && combat.awaitingPlayerInput && !combat.ended && (
            <span className="flex items-center gap-1 text-[8.5px] sm:text-[9px] bg-rose-500/15 text-rose-300 border border-rose-500/35 rounded-md px-1.5 py-0.5">
              ⚔️ Lượt bạn!
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {!combat.watchMode && !combat.isPvp && (
            <Button
              size="sm"
              variant="ghost"
              onClick={toggleNormalFast}
              title={normalFast ? "Tốc độ lượt địch: x2 — Bấm để về x1" : "Tốc độ lượt địch: x1 — Bấm để tăng x2"}
              className={cn(
                "text-[10px] h-6 sm:h-7 px-1.5 sm:px-2 font-combat-num font-bold",
                normalFast ? "text-amber-300 bg-amber-500/15 border border-amber-400/40" : "text-slate-300"
              )}
            >
              {normalFast ? "⚡x2" : "▶x1"}
            </Button>
          )}
          <Button
            size="sm" variant="ghost"
            className={cn("text-slate-300 gap-1 text-[10px] h-6 sm:h-7 px-1.5 sm:px-2", sidePanelOpen && "text-amber-300 bg-amber-500/10")}
            onClick={() => setSidePanelOpen(v => !v)}
          >
            <ScrollText className="size-3.5" />
            <span className="hidden xs:inline">{sidePanelOpen ? "Ẩn" : "Nhật ký"}</span>
          </Button>
          {isTowerMode ? (
            <Button size="sm" variant="ghost" className="text-rose-300 hover:text-rose-200 text-[10px] h-6 sm:h-7 px-1.5 sm:px-2" onClick={() => towerGiveUp()}>
              <Wind className="size-3.5 sm:mr-1" /><span className="hidden sm:inline">Bỏ cuộc</span>
            </Button>
          ) : (
            <Button size="sm" variant="ghost" className="text-slate-300 text-[10px] h-6 sm:h-7 px-1.5 sm:px-2" onClick={() => combatFlee()}>
              <Wind className="size-3.5 sm:mr-1" /><span className="hidden sm:inline">Bỏ chạy</span>
            </Button>
          )}
        </div>
      </div>

      <div className="relative z-10 flex flex-col flex-1 min-h-0">
        <TurnOrderBar combat={combat} />

        <div className="combat-main flex-1 flex flex-row overflow-hidden min-h-0">
          {/* Center Column: Battlefield + Pinned Tactical Dock */}
          <div className="flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden">
            {/* Battlefield Stage */}
            <div
              ref={arenaRef}
              className={cn(
                "relative flex-1 flex flex-col justify-between px-1.5 sm:px-4 lg:px-5 py-1.5 sm:py-2.5 [@media(max-height:540px)]:py-0.5 [@media(max-height:540px)]:px-1.5 overflow-hidden min-h-0 combat-arena-floor",
                isArenaShaking && "arena-boss-shake",
              )}
            >
              {/* Unified 60fps Arena VFX Canvas (slashes, skills, projectiles, shockwaves, floating text) */}
              <CombatArenaCanvas ref={arenaCanvasRef} />

              {/* Subtle Skill/Boss Flash Overlay */}
              {bossFlashColor && (
                <div
                  aria-hidden="true"
                  className="boss-flash-overlay pointer-events-none absolute inset-0 z-30"
                  style={{ background: `radial-gradient(circle at 50% 45%, ${bossFlashColor}55, transparent 70%)` }}
                />
              )}

              {/* Bespoke Ultimate Cutscene vs Compact Boss/Signature Cut-In */}
              {cutIn && cutIn.isUlt ? (() => {
                const UltIcon =
                  cutIn.ultTheme === "thunder_oath" ? Zap :
                  cutIn.ultTheme === "void_eclipse" ? Moon :
                  cutIn.ultTheme === "glacial_prison" ? Snowflake :
                  cutIn.ultTheme === "dragon_ascension" ? Flame :
                  cutIn.ultTheme === "starfall_constellation" ? Star :
                  cutIn.ultTheme === "divine_ascension" ? Sun :
                  cutIn.ultTheme === "orbital_railgun" ? Crosshair :
                  cutIn.ultTheme === "time_singularity" ? Clock :
                  cutIn.ultTheme === "infinite_blade" ? Swords :
                  cutIn.ultTheme === "naval_broadside" ? Anchor :
                  cutIn.ultTheme === "leviathan_tsunami" ? Waves :
                  cutIn.ultTheme === "world_tree_bloom" ? Leaf :
                  cutIn.ultTheme === "plague_apocalypse" ? Skull :
                  cutIn.ultTheme === "abyssal_scythe" ? Skull :
                  cutIn.ultTheme === "cosmic_shatter" ? Orbit :
                  Shield
                return (
                  <div
                    key={cutIn.id}
                    aria-live="polite"
                    className={cn(
                      "ult-cutscene-banner pointer-events-none absolute top-3 sm:top-5 left-1/2 z-40 w-[92%] max-w-md border-2 px-3 sm:px-5 py-2 sm:py-2.5 shadow-2xl overflow-hidden",
                      cutIn.ultTheme && `ult-frame--${cutIn.ultTheme}`,
                    )}
                    style={{ borderColor: cutIn.color }}
                  >
                    <div className="flex items-center gap-2.5 sm:gap-3.5 relative z-10">
                      {cutIn.avatarSrc ? (
                        <div
                          className="size-11 sm:size-14 [@media(max-height:540px)]:!size-9 rounded-xl overflow-hidden border-2 shrink-0 shadow-lg"
                          style={{ borderColor: cutIn.color, boxShadow: `0 0 18px ${cutIn.color}66` }}
                        >
                          <img src={cutIn.avatarSrc} alt={cutIn.unitName} className={getHeroAvatarImgClass(cutIn.unitTemplateId)} />
                        </div>
                      ) : (
                        <div
                          className="size-11 sm:size-14 [@media(max-height:540px)]:!size-9 rounded-xl border-2 shrink-0 grid place-items-center bg-slate-950/80"
                          style={{ borderColor: cutIn.color }}
                        >
                          <UltIcon className="size-6 sm:size-7 [@media(max-height:540px)]:!size-5" style={{ color: cutIn.color }} />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <span
                            className="inline-flex items-center gap-1 text-[8px] sm:text-[9px] font-black px-1.5 sm:px-2 py-0.5 rounded text-slate-950 uppercase tracking-wider shrink-0"
                            style={{ background: cutIn.color }}
                          >
                            <UltIcon className="size-2.5" />
                            {cutIn.badge}
                          </span>
                          {cutIn.subtitle && (
                            <span className="text-[8.5px] sm:text-[10px] font-bold uppercase tracking-widest truncate" style={{ color: cutIn.color }}>
                              {cutIn.subtitle}
                            </span>
                          )}
                        </div>
                        <p className="font-combat-title text-xs sm:text-base font-black text-white truncate drop-shadow">
                          {cutIn.skillName}
                        </p>
                        <p className="text-[9.5px] sm:text-[11px] font-semibold text-slate-200/85 truncate">
                          {cutIn.unitName} tung Tuyệt Kỹ!
                        </p>
                      </div>
                    </div>
                  </div>
                )
              })() : cutIn ? (
                <div
                  key={cutIn.id}
                  aria-live="polite"
                  className="boss-cutin-banner pointer-events-none absolute top-2 sm:top-3 left-1/2 -translate-x-1/2 z-40 max-w-[94%] sm:max-w-lg"
                >
                  <div
                    className="flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl border-2 shadow-2xl overflow-hidden relative"
                    style={{
                      background: cutIn.isBoss
                        ? "linear-gradient(125deg, rgba(84,12,28,0.96), rgba(20,8,30,0.96))"
                        : "linear-gradient(125deg, rgba(16,32,70,0.96), rgba(10,16,38,0.96))",
                      borderColor: cutIn.color,
                    }}
                  >
                    {cutIn.avatarSrc && (
                      <div className="size-8 sm:size-10 rounded-lg overflow-hidden border-2 shrink-0" style={{ borderColor: cutIn.color }}>
                        <img src={cutIn.avatarSrc} alt={cutIn.unitName} className={getHeroAvatarImgClass(cutIn.unitTemplateId)} />
                      </div>
                    )}
                    <span
                      className="text-[8px] sm:text-[9px] font-black px-1.5 sm:px-2 py-0.5 rounded text-slate-950 uppercase tracking-wider shrink-0"
                      style={{ background: cutIn.color }}
                    >
                      {cutIn.badge}
                    </span>
                    <div className="min-w-0">
                      <p className="font-combat-title text-[11px] sm:text-sm font-black text-white truncate">
                        {cutIn.unitName} · {cutIn.skillName}
                      </p>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* 2D Horizontal Left-vs-Right Battlefield */}
              <div className="relative z-10 flex-1 min-h-0 flex items-stretch justify-between gap-1 sm:gap-3 lg:gap-4 [@media(max-height:540px)]:gap-1">
                {/* LEFT HALF: Ally Squad facing Right */}
                <div className="flex-1 min-w-0 flex flex-col justify-between">
                  <div className="flex items-center justify-between px-0.5 mb-0.5 sm:mb-1 [@media(max-height:540px)]:mb-0">
                    <p className="text-[8.5px] sm:text-[10px] [@media(max-height:540px)]:!text-[8px] uppercase tracking-wider text-[#7ab6e8] font-combat-title font-bold flex items-center gap-1">
                      <Shield className="size-2.5 sm:size-3" />
                      <span>Đồng minh ({playerUnits.filter(u => u.hp > 0).length}/{playerUnits.length})</span>
                    </p>
                  </div>

                  <div className="flex-1 flex items-center justify-end gap-1 sm:gap-2.5 lg:gap-3 [@media(max-height:540px)]:gap-1.5 min-h-0">
                    {/* Ally Back Row (far left) */}
                    {playerUnits.some(u => u.row === "back") && (
                      <div className="flex flex-col items-center justify-center gap-1 sm:gap-1.5 [@media(max-height:540px)]:gap-0.5 sm:-translate-y-1 [@media(max-height:540px)]:translate-y-0">
                        <span className="text-[7px] sm:text-[8px] uppercase tracking-wider text-[#7ab6e8]/80 font-combat-title">Sau</span>
                        <div className="flex flex-col gap-1 sm:gap-2 [@media(max-height:540px)]:!gap-1 items-center">
                          {playerUnits.filter(u => u.row === "back").map((u) => (
                            <UnitCard key={u.uid} unit={u} active={u.uid === activeUnit?.uid} isPlayer
                              clickable={combat.awaitingPlayerInput && targetMode === "ally" && !u.dead}
                              targetHighlight={targetMode === "ally" ? "ally" : undefined}
                              onClick={() => onUnitClick(u)}
                              onInspect={handleInspectUnit}
                              onStatusClick={handleStatusClick}
                              onVfxReady={registerVfx}
                              cardRef={registerUnitElem}
                              turnOrderIndex={turnOrderMap[u.uid]} />
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Ally Front Row (center-left) */}
                    {playerUnits.some(u => u.row === "front") && (
                      <div className="flex flex-col items-center justify-center gap-1 sm:gap-1.5 [@media(max-height:540px)]:gap-0.5">
                        <span className="text-[7px] sm:text-[8px] uppercase tracking-wider text-[#e2b154]/85 font-combat-title">Trước</span>
                        <div className="flex flex-col gap-1 sm:gap-2 [@media(max-height:540px)]:!gap-1 items-center">
                          {playerUnits.filter(u => u.row === "front").map((u) => (
                            <UnitCard key={u.uid} unit={u} active={u.uid === activeUnit?.uid} isPlayer
                              clickable={combat.awaitingPlayerInput && targetMode === "ally" && !u.dead}
                              targetHighlight={targetMode === "ally" ? "ally" : undefined}
                              onClick={() => onUnitClick(u)}
                              onInspect={handleInspectUnit}
                              onStatusClick={handleStatusClick}
                              onVfxReady={registerVfx}
                              cardRef={registerUnitElem}
                              turnOrderIndex={turnOrderMap[u.uid]} />
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Fallback if no explicit row */}
                    {!playerUnits.some(u => u.row === "front") && !playerUnits.some(u => u.row === "back") && (
                      <div className="flex flex-col gap-1 sm:gap-2 [@media(max-height:540px)]:!gap-1 items-center justify-center">
                        {playerUnits.map((u) => (
                          <UnitCard key={u.uid} unit={u} active={u.uid === activeUnit?.uid} isPlayer
                            clickable={combat.awaitingPlayerInput && targetMode === "ally" && !u.dead}
                            targetHighlight={targetMode === "ally" ? "ally" : undefined}
                            onClick={() => onUnitClick(u)}
                            onInspect={handleInspectUnit}
                            onStatusClick={handleStatusClick}
                            onVfxReady={registerVfx}
                            cardRef={registerUnitElem}
                            turnOrderIndex={turnOrderMap[u.uid]} />
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* CENTER VERTICAL BRASS VS CREST */}
                <div className="flex flex-col items-center justify-center gap-1 sm:gap-2 py-2 [@media(max-height:540px)]:py-0.5 shrink-0 select-none">
                  <div className="flex-1 w-px bg-gradient-to-b from-transparent via-[#c79a4b]/45 to-[#c79a4b]/20" />
                  <div className="flex flex-col items-center gap-0.5 rounded-lg sm:rounded-xl border border-[#c79a4b]/45 bg-[#151824]/90 px-1 sm:px-2 py-1 sm:py-1.5 [@media(max-height:540px)]:!py-0.5 shadow">
                    <Swords className="size-3 sm:size-3.5 text-[#e2b154]" />
                    <span className="hidden min-[390px]:inline font-combat-title text-[8px] sm:text-[9px] font-black tracking-widest text-[#e8cf97]">VS</span>
                  </div>
                  <div className="flex-1 w-px bg-gradient-to-t from-transparent via-[#c79a4b]/45 to-[#c79a4b]/20" />
                </div>

                {/* RIGHT HALF: Enemy Squad / Boss facing Left */}
                <div className="flex-1 min-w-0 flex flex-col justify-between">
                  <div className="flex items-center justify-between px-0.5 mb-0.5 sm:mb-1 [@media(max-height:540px)]:mb-0">
                    {hasBossInStage ? (
                      <span className="hidden sm:inline [@media(max-height:540px)]:!hidden text-[9px] text-[#e2b154] font-combat-title font-bold">👑 Trận Chiến Boss</span>
                    ) : <span />}
                    <p className="text-[8.5px] sm:text-[10px] [@media(max-height:540px)]:!text-[8px] uppercase tracking-wider text-[#e0715b] font-combat-title font-bold flex items-center gap-1 ml-auto">
                      <span>Kẻ địch ({enemyUnits.filter(u => u.hp > 0).length}/{enemyUnits.length})</span>
                      <Sword className="size-2.5 sm:size-3" />
                    </p>
                  </div>

                  <div className="flex-1 flex items-center justify-start gap-1 sm:gap-2.5 lg:gap-3 [@media(max-height:540px)]:gap-1.5 min-h-0">
                    {/* Enemy Front Row (center-right) */}
                    {enemyUnits.some(u => u.row === "front") && (
                      <div className="flex flex-col items-center justify-center gap-1 sm:gap-1.5 [@media(max-height:540px)]:gap-0.5">
                        <span className="text-[7px] sm:text-[8px] uppercase tracking-wider text-[#e0715b]/85 font-combat-title">Trước</span>
                        <div className="flex flex-col gap-1 sm:gap-2 [@media(max-height:540px)]:!gap-1 items-center">
                          {enemyUnits.filter(u => u.row === "front").map((u) => (
                            <UnitCard key={u.uid} unit={u} active={u.uid === activeUnit?.uid}
                              clickable={combat.awaitingPlayerInput && targetMode === "enemy" && !u.dead}
                              targetHighlight={targetMode === "enemy" ? "enemy" : undefined}
                              onClick={() => onUnitClick(u)}
                              onInspect={handleInspectUnit}
                              onStatusClick={handleStatusClick}
                              onVfxReady={registerVfx}
                              cardRef={registerUnitElem}
                              turnOrderIndex={turnOrderMap[u.uid]} />
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Enemy Back Row (far right) */}
                    {enemyUnits.some(u => u.row === "back") && (
                      <div className="flex flex-col items-center justify-center gap-1 sm:gap-1.5 [@media(max-height:540px)]:gap-0.5 sm:-translate-y-1 [@media(max-height:540px)]:translate-y-0">
                        <span className="text-[7px] sm:text-[8px] uppercase tracking-wider text-[#b89de8]/80 font-combat-title">Sau</span>
                        <div className="flex flex-col gap-1 sm:gap-2 [@media(max-height:540px)]:!gap-1 items-center">
                          {enemyUnits.filter(u => u.row === "back").map((u) => {
                            const isTankerBlocked = activeUnit && (activeUnit.role === "tank" || activeUnit.role === "defender") && u.side === "enemy"
                            return (
                              <UnitCard key={u.uid} unit={u} active={u.uid === activeUnit?.uid}
                                clickable={combat.awaitingPlayerInput && targetMode === "enemy" && !u.dead && !isTankerBlocked}
                                targetHighlight={targetMode === "enemy" ? "enemy" : undefined}
                                onClick={() => onUnitClick(u)}
                                onInspect={handleInspectUnit}
                                onStatusClick={handleStatusClick}
                                onVfxReady={registerVfx}
                                cardRef={registerUnitElem}
                                turnOrderIndex={turnOrderMap[u.uid]} />
                            )
                          })}
                        </div>
                      </div>
                    )}

                    {/* Fallback if no explicit row */}
                    {!enemyUnits.some(u => u.row === "back") && !enemyUnits.some(u => u.row === "front") && (
                      <div className="flex flex-col gap-1 sm:gap-2 [@media(max-height:540px)]:!gap-1 items-center justify-center">
                        {enemyUnits.map((u) => (
                          <UnitCard key={u.uid} unit={u} active={u.uid === activeUnit?.uid}
                            clickable={combat.awaitingPlayerInput && targetMode === "enemy" && !u.dead}
                            targetHighlight={targetMode === "enemy" ? "enemy" : undefined}
                            onClick={() => onUnitClick(u)}
                            onInspect={handleInspectUnit}
                            onStatusClick={handleStatusClick}
                            onVfxReady={registerVfx}
                            cardRef={registerUnitElem}
                            turnOrderIndex={turnOrderMap[u.uid]} />
                        ))}
                      </div>
                    )}
                  </div>

                  {combat.enemyReserveUnits && combat.enemyReserveUnits.length > 0 && (
                    <div className="flex gap-1 items-center justify-end px-1 pt-0.5 mt-0.5 border-t border-[#e05d4e]/25">
                      <span className="text-[7.5px] sm:text-[8px] text-[#e0715b]/80 font-combat-title mr-0.5">⚠ Dự bị:</span>
                      {combat.enemyReserveUnits.map((_, i) => (
                        <div key={i} className="w-4 h-5 sm:w-5 sm:h-6 rounded bg-[#2d141c]/85 border border-[#e05d4e]/40 flex items-center justify-center" title="Tướng dự bị địch (chưa lộ diện)">
                          <span className="text-[9px] sm:text-[10px] text-[#e0715b] font-bold">?</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Bottom Pinned Tactical Command Dock */}
            <div className="flex-shrink-0 px-1.5 sm:px-4 pb-1.5 sm:pb-2.5 pt-1 [@media(max-height:540px)]:pb-1 [@media(max-height:540px)]:pt-0.5">
              {combat.watchMode ? (
                <div className="combat-action-dock rounded-xl sm:rounded-2xl border border-emerald-400/35 px-3 py-1.5 sm:py-2 flex items-center gap-2 sm:gap-3">
                  <div className="size-2 rounded-full bg-emerald-400 perf-pulse flex-shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="font-combat-title text-[11px] sm:text-xs text-emerald-300 font-bold tracking-wide truncate">
                      👁 AI đang điều khiển — Vòng {combat.round} · Lượt {combat.turn}
                    </p>
                  </div>
                  <button
                    onClick={() => dispatch({ type: "SET_WATCH_SPEED", speed: combat.watchSpeed === 2 ? 1 : 2 })}
                    className={cn(
                      "flex-shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-combat-num font-bold transition-colors",
                      combat.watchSpeed === 2
                        ? "bg-amber-500/20 border-amber-400/60 text-amber-300"
                        : "bg-slate-900/70 border-white/15 text-slate-300 hover:border-emerald-400/40"
                    )}
                    title={combat.watchSpeed === 2 ? "Đang x2 — Bấm để về x1" : "Bấm để tăng x2 tốc độ"}
                  >
                    {combat.watchSpeed === 2 ? "⚡ x2" : "▶ x1"}
                  </button>
                </div>
              ) : (
                <ActionPanel
                  activeUnit={activeUnit}
                  selectedSkill={selectedSkill}
                  setSelectedSkill={setSelectedSkill}
                  selectedPotionUid={selectedPotionUid}
                  setSelectedPotionUid={setSelectedPotionUid}
                  fireAOEorSelf={fireAOEorSelf}
                  awaiting={combat.awaitingPlayerInput}
                  onSkipTurn={combatSkipTurn}
                  onChangeRow={combatChangeRow}
                  combat={combat}
                />
              )}
            </div>
          </div>

          {/* Side panel: Log + Stats, collapsible */}
          <SidePanel
            combat={combat}
            logRef={logRef}
            dmgMap={dmgMap}
            isOpen={sidePanelOpen}
            onToggle={() => setSidePanelOpen(v => !v)}
          />
        </div>
      </div>

      {/* Hero Inspect Modal (both ally and enemy) */}
      {inspectedUnit && (
        <HeroInspectModal
          unit={inspectedUnit}
          onClose={() => setInspectedUnitUid(null)}
        />
      )}

      {/* Status/Buff/Debuff Popup */}
      {statusPopup && (
        <StatusTooltipModal
          status={statusPopup}
          onClose={() => setStatusPopup(null)}
        />
      )}
    </div>
  )
}
