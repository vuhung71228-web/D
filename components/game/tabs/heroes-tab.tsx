"use client"

import { RARITY_SKILL_MULT } from "@/lib/game/data/rarity"
import { useState } from "react"
import { useGameSelector, useGameActions, computeHeroStats, RARITY_LABEL, getTrainCostMultiplier } from "@/lib/game/state/store"
import { xpToNextLevel } from "@/lib/game/engine/combat"
import { HEROES_BY_ID } from "@/lib/game/data/heroes"
import { ITEMS_BY_ID } from "@/lib/game/data/items"
import { ORIGIN_LABEL, ROLE_LABEL } from "@/lib/game/data/factions"
import { PASSIVES, SKILLS, SKILL_EVOLUTION_MAP, SKILL_LEVEL_REQUIREMENTS, checkSkillUnlockCondition, getUnlockConditionText } from "@/lib/game/data/skills"
import { ORDER_INNATES } from "@/lib/game/data/order-innates"

// Mirror from combat.ts — skill scale formula

/** Tính % scale thực tế của skill tại một cấp nhất định */
function getSkillScaleInfo(skill: { effects?: Array<{ damage?: { scale: number }; heal?: { scale: number } }> }, skillLvl: number, rarity: string) {
  if (!skill?.effects) return null
  const rarityMult = RARITY_SKILL_MULT[rarity] ?? 1.0
  const scaleMult = (1 + (skillLvl - 1) * 0.15) * rarityMult

  const dmgEffects = skill.effects.filter(e => e.damage).map(e => e.damage!.scale)
  const healEffects = skill.effects.filter(e => e.heal).map(e => e.heal!.scale)

  if (dmgEffects.length === 0 && healEffects.length === 0) return null

  const parts: string[] = []
  if (dmgEffects.length > 0) {
    parts.push(`⚔ ${dmgEffects.map(s => Math.round(s * scaleMult * 100) + "%").join(" + ")}`)
  }
  if (healEffects.length > 0) {
    parts.push(`💚 ${healEffects.map(s => Math.round(s * scaleMult * 100) + "%").join(" + ")}`)
  }
  return parts.join("  ")
}
import {
  RARITY_BG_CLASS,
  RARITY_GLOW,
  RARITY_TEXT_CLASS,
  RARITY_ORDER,
} from "@/lib/game/data/rarity"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { HeroCard } from "@/components/game/hero-card"
import { HeroSplashHeader, OrnateGoldDivider, SkillShowcaseCard } from "@/components/game/hero-showcase"
import { RealmBanner } from "@/components/game/realm-banner"
import { IndieEmptyVignette } from "@/components/game/indie-art"
import { SkillEmblem } from "@/components/game/skill-emblem"
import { ItemArtwork } from "@/components/game/item-artwork"
import { cn } from "@/lib/utils"
import {
  Sparkles,
  Trash2,
  Plus,
  ArrowUpCircle,
  Shield as ShieldIcon,
  Sword as SwordIcon,
  Gem as GemIcon,
  Zap,
} from "lucide-react"
import type { EquipSlot, Rarity } from "@/lib/game/types"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"

// ── Auto-Sell Compact Strip ──────────────────────────────────────────────────
function AutoSellStrip() {
  const autoSellRarities = useGameSelector(s => s.autoSellRarities)
  const { setAutoSellRarities } = useGameActions()
  const current = new Set(autoSellRarities as Rarity[])
  const SELLABLE: Rarity[] = ["common", "rare", "epic"]

  const toggle = (rarity: Rarity) => {
    const next = new Set(current)
    next.has(rarity) ? next.delete(rarity) : next.add(rarity)
    setAutoSellRarities([...next] as Rarity[])
  }

  const RARITY_STYLE: Record<string, { base: string; active: string; label: string }> = {
    common: { base: "border-slate-500/50 text-slate-300", active: "bg-slate-500/35 border-slate-300 text-white", label: "Thường" },
    rare:   { base: "border-blue-400/50 text-blue-300",   active: "bg-blue-500/35 border-blue-300 text-blue-100", label: "Hiếm" },
    epic:   { base: "border-purple-400/50 text-purple-300", active: "bg-purple-500/35 border-purple-300 text-purple-100", label: "Sử Thi" },
  }

  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-300 mr-0.5">
        <Zap className="size-3.5 text-orange-400" />
        Tự bán:
      </span>
      {SELLABLE.map((rarity) => {
        const active = current.has(rarity)
        const s = RARITY_STYLE[rarity]
        return (
          <button
            key={rarity}
            type="button"
            onClick={() => toggle(rarity)}
            title="Tự động bán ngay khi triệu hồi ra bậc hiếm này"
            className={cn(
              "px-2 py-0.5 rounded-md border text-[11px] font-bold transition-all cursor-pointer",
              active ? s.active : cn("bg-[#141724]/80 opacity-65 hover:opacity-100", s.base),
            )}
          >
            {active ? "✓ " : ""}{s.label}
          </button>
        )
      })}
    </div>
  )
}
// ────────────────────────────────────────────────────────────────────────────

export function HeroesTab() {
  const heroes = useGameSelector(s => s.heroes)
  const gold = useGameSelector(s => s.gold)
  const { dispatch } = useGameActions()
  const [selectedUid, setSelectedUid] = useState<string | null>(
    heroes[0]?.uid || null,
  )
  const [sellMode, setSellMode] = useState(false)
  const [sellSelected, setSellSelected] = useState<Set<string>>(new Set())

  const selected =
    heroes.find((h) => h.uid === selectedUid) ||
    heroes[0] ||
    null

  const toggleSellSelect = (uid: string) => {
    setSellSelected(prev => {
      const next = new Set(prev)
      next.has(uid) ? next.delete(uid) : next.add(uid)
      return next
    })
  }

  const confirmSell = () => {
    if (sellSelected.size === 0) return
    dispatch({ type: "SACRIFICE_HERO_MULTI", uids: [...sellSelected] })
    setSellSelected(new Set())
    setSellMode(false)
  }

  const sellPreviewGold = [...sellSelected].reduce((acc, uid) => {
    const h = heroes.find(x => x.uid === uid)
    if (!h) return acc
    const tpl = HEROES_BY_ID[h.templateId]
    if (!tpl) return acc
    const rarityRankMap: Record<string, number> = {common:0,rare:1,epic:2,legendary:3,mythic:4,celestial:5}
    const rr = rarityRankMap[tpl.rarity] ?? 0
    return acc + (rr + 1) * 80 + h.level * 20
  }, 0)

  return (
    <div className="tab-workspace">
      {/* Compact 1-Line Top Command Bar */}
      <RealmBanner
        theme="heroes"
        compact
        title={`Thánh Đường Anh Hùng (${heroes.length} Tướng)`}
        subtitle="Huấn luyện, nâng cấp kỹ năng và trang bị thần khí cho đội hình."
        icon={<Sparkles className="size-3.5" />}
        right={
          <div className="flex flex-wrap items-center gap-2.5">
            <AutoSellStrip />
            <Button
              size="sm"
              variant={sellMode ? "destructive" : "outline"}
              className="h-7 px-2.5 text-xs"
              onClick={() => { setSellMode(v => !v); setSellSelected(new Set()) }}
            >
              <Trash2 className="size-3.5 mr-1" />
              {sellMode ? "Hủy Bán" : "Bán Nhiều"}
            </Button>
          </div>
        }
      />

      {/* Main 2-Column Landscape Cockpit */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 lg:flex-1 lg:min-h-0">
        {/* LEFT COLUMN: Hero Roster */}
        <Card className="md:col-span-5 lg:col-span-4 ornate-border border-[#c79a4b]/35 flex flex-col max-h-[300px] lg:max-h-none lg:min-h-0 overflow-hidden">
          <CardHeader className="py-2 px-3 border-b border-[#c79a4b]/20 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="font-fantasy text-sm text-[#e8cf97]">
                Danh Sách Tướng ({heroes.length})
              </CardTitle>
              <span className="font-mono text-[11px] text-[#e2b154] font-bold">
                {gold.toLocaleString()}🪙
              </span>
            </div>
          </CardHeader>
          <CardContent className="p-2 flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
            {sellMode && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-2 space-y-1.5 shrink-0">
                <p className="text-[11px] text-red-300">
                  Chọn nhiều tướng để hi sinh nhanh nhận vàng.
                </p>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-yellow-300 flex-1 font-mono">
                    {sellSelected.size > 0
                      ? `${sellSelected.size} tướng · +${sellPreviewGold.toLocaleString()}🪙`
                      : "Chưa chọn"}
                  </span>
                  <Button
                    size="sm"
                    variant="destructive"
                    className="h-6 px-2.5 text-xs"
                    disabled={sellSelected.size === 0}
                    onClick={confirmSell}
                  >
                    Hi sinh ({sellSelected.size})
                  </Button>
                </div>
              </div>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto pr-1 grid grid-cols-2 gap-2 content-start">
              {heroes.map((h) => {
                const isSellSelected = sellSelected.has(h.uid)
                return (
                  <div
                    key={h.uid}
                    className="relative"
                    style={{ contentVisibility: "auto", containIntrinsicSize: "0 120px" }}
                  >
                    <HeroCard
                      hero={h}
                      compact
                      showStats={false}
                      selected={sellMode ? isSellSelected : h.uid === selected?.uid}
                      onClick={() => {
                        if (sellMode) toggleSellSelect(h.uid)
                        else setSelectedUid(h.uid)
                      }}
                    />
                    {sellMode && isSellSelected && (
                      <div className="absolute top-1 right-1 bg-red-500 rounded-full size-4 flex items-center justify-center pointer-events-none">
                        <span className="text-white text-[9px] font-bold">✓</span>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </CardContent>
        </Card>

        {/* RIGHT COLUMN: Selected Hero Cockpit */}
        <div className="md:col-span-7 lg:col-span-8 flex flex-col lg:min-h-0 lg:overflow-hidden">
          {!sellMode && selected ? (
            <HeroDetail uid={selected.uid} />
          ) : !sellMode ? (
            <div className="flex-1 flex items-center justify-center">
              <IndieEmptyVignette
                variant="sword"
                title="Thánh Đường Chưa Có Anh Hùng"
                subtitle="Hãy ghé Đền Đài Triệu Hồi để chiêu mộ những chiến binh đầu tiên cho đoàn lữ hành."
              />
            </div>
          ) : (
            <Card className="ornate-border border-rose-400/35 flex-1 flex items-center justify-center">
              <CardContent className="py-12 text-center text-muted-foreground space-y-2">
                <Trash2 className="size-8 mx-auto text-rose-400 opacity-60" />
                <p className="text-sm">Chọn các anh hùng ở danh sách bên trái để hi sinh.</p>
                <p className="text-xs opacity-60">Mỗi tướng đổi được vàng và đá quý theo bậc hiếm.</p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}

function HeroDetail({ uid }: { uid: string }) {
  const heroes = useGameSelector(s => s.heroes)
  const gold = useGameSelector(s => s.gold)
  const _activeEventsH = useGameSelector(s => s.activeEvents ?? [])
  const state = { activeEvents: _activeEventsH } as any
  const { dispatch, equipBest } = useGameActions()
  const [subTab, setSubTab] = useState<"overview" | "skills">("overview")

  const owned = heroes.find((h) => h.uid === uid)
  if (!owned) return null
  const tpl = HEROES_BY_ID[owned.templateId]
  const stats = computeHeroStats(owned, tpl)
  const passive = PASSIVES[tpl.passive]
  const xpNeed = xpToNextLevel(owned.level)
  const xpPct = Math.min(100, (owned.xp / xpNeed) * 100)

  const trainXp = owned.level > 80 ? 50 : owned.level > 60 ? 75 : owned.level > 30 ? 150 : 200
  const trainCostMult = getTrainCostMultiplier(state)
  const trainOptions: { mult: number; label: string; baseCost: number }[] = [
    { mult: 1,   label: "x1",   baseCost: 100 },
    { mult: 10,  label: "x10",  baseCost: 1000 },
    { mult: 100, label: "x100", baseCost: 10000 },
  ]

  return (
    <Card
      className={cn(
        "ornate-border lg:overflow-hidden p-0 flex flex-col lg:flex-1 lg:min-h-0",
        RARITY_GLOW[tpl.rarity],
      )}
    >
      <HeroSplashHeader
        tpl={tpl}
        level={owned.level}
        compact
        rightSlot={
          <div className="flex items-center gap-1 rounded-lg border border-[#c79a4b]/35 bg-[#141724]/90 p-1">
            <button
              type="button"
              onClick={() => setSubTab("overview")}
              className={cn(
                "px-2.5 py-1 rounded-md text-xs font-fantasy font-bold transition-colors cursor-pointer",
                subTab === "overview"
                  ? "bg-[#e2b154]/20 text-[#e8cf97] border border-[#c79a4b]/50"
                  : "text-[#cfc7b8] hover:text-[#f8f1e0]",
              )}
            >
              Chỉ Số & Trang Bị
            </button>
            <button
              type="button"
              onClick={() => setSubTab("skills")}
              className={cn(
                "px-2.5 py-1 rounded-md text-xs font-fantasy font-bold transition-colors cursor-pointer",
                subTab === "skills"
                  ? "bg-[#7ab6e8]/20 text-[#a8d0ee] border border-[#7ab6e8]/50"
                  : "text-[#cfc7b8] hover:text-[#f8f1e0]",
              )}
            >
              Kỹ Năng & Nội Tại
            </button>
          </div>
        }
      />

      <CardContent className="p-3 sm:p-3.5 lg:flex-1 lg:min-h-0 lg:overflow-y-auto space-y-2.5">
        {subTab === "overview" ? (
          <>
            {/* Compact XP + Flavor Row */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
              <div className="md:col-span-6 rounded-lg bg-[#151824]/85 border border-[#c79a4b]/20 px-3 py-2 text-xs text-[#d7cfc0]/90 italic truncate" title={tpl.flavor}>
                "{tpl.flavor}"
              </div>
              <div className="md:col-span-6">
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-[#cfc7b8] font-medium">Kinh nghiệm Cấp {owned.level}</span>
                  <span className="font-mono text-[#e2b154] tabular-nums font-semibold">
                    {owned.xp.toLocaleString()} / {xpNeed.toLocaleString()} XP
                  </span>
                </div>
                <Progress value={xpPct} className="h-2 bg-[#141724]" />
              </div>
            </div>

            {/* 9 Compact Stat Chips */}
            <div className="grid grid-cols-3 sm:grid-cols-5 xl:grid-cols-9 gap-1.5 text-xs">
              {(
                [
                  ["HP", stats.hp.toLocaleString(), "text-emerald-300", "border-emerald-400/35 bg-emerald-500/12"],
                  ["ATK", stats.atk, "text-orange-300", "border-orange-400/35 bg-orange-500/12"],
                  ["MAG", stats.mag, "text-violet-300", "border-violet-400/35 bg-violet-500/12"],
                  ["DEF", stats.def, "text-cyan-300", "border-cyan-400/35 bg-cyan-500/12"],
                  ["RES", stats.res, "text-sky-300", "border-sky-400/35 bg-sky-500/12"],
                  ["SPD", stats.spd, "text-amber-300", "border-amber-400/35 bg-amber-500/12"],
                  ["CRIT", `${stats.crit}%`, "text-rose-300", "border-rose-400/35 bg-rose-500/12"],
                  ["CR.DMG", `${stats.critDmg}%`, "text-yellow-300", "border-yellow-400/35 bg-yellow-500/12"],
                  ["LIFE", `${stats.lifesteal}%`, "text-pink-300", "border-pink-400/35 bg-pink-500/12"],
                ] as const
              ).map(([k, v, cls, boxCls]) => (
                <div
                  key={k}
                  className={cn("flex flex-col items-center justify-center rounded-lg border px-2 py-1.5", boxCls)}
                >
                  <span className="text-[9px] font-bold uppercase tracking-wider text-slate-300/80">{k}</span>
                  <span className={cn("font-mono font-extrabold tabular-nums text-xs mt-0.5", cls)}>{v}</span>
                </div>
              ))}
            </div>

            {/* Action & Training Bar */}
            <div className="flex items-center justify-between gap-2 flex-wrap rounded-xl border border-[#c79a4b]/25 bg-[#151824]/80 px-3 py-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <Button size="sm" className="btn-cyan h-7 text-xs" onClick={() => equipBest(uid)}>
                  <ArrowUpCircle className="size-3.5 mr-1" />
                  Trang bị tốt nhất
                </Button>
                {trainOptions.map(({ mult, label, baseCost }) => {
                  const cost = Math.round(baseCost * trainCostMult)
                  const discounted = trainCostMult < 1
                  return (
                    <Button
                      key={mult}
                      size="sm"
                      variant="outline"
                      onClick={() => dispatch({ type: "TRAIN_HERO", uid, mult })}
                      disabled={gold < cost}
                      title={`-${cost} vàng, +${(trainXp * mult).toLocaleString()} XP${discounted ? " (Ngày Huấn Luyện -50%!)" : ""}`}
                      className={cn(
                        "h-7 px-2.5 text-xs border-amber-400/45 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200",
                        discounted && "border-emerald-400/60 bg-emerald-500/15 text-emerald-300",
                      )}
                    >
                      <Plus className="size-3.5 mr-0.5" />
                      {label}
                      <span className={cn("ml-1 text-[10px]", discounted ? "text-emerald-300" : "text-amber-300/80")}>
                        -{cost >= 1000 ? `${cost / 1000}k` : cost}g{discounted ? " ✨" : ""}
                      </span>
                    </Button>
                  )
                })}
              </div>

              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button size="sm" className="btn-crimson h-7 text-xs">
                    <Trash2 className="size-3.5 mr-1" />
                    Hi sinh
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle className="font-fantasy">
                      Hi sinh {tpl.name}?
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      Anh hùng sẽ biến mất vĩnh viễn — đổi lại ngươi nhận được vàng và đá quý theo độ hiếm.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Hủy</AlertDialogCancel>
                    <AlertDialogAction onClick={() => dispatch({ type: "SACRIFICE_HERO", uid })}>
                      Hi sinh
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>

            {/* 3 Equipment Slots Side-by-Side */}
            <div className="grid sm:grid-cols-3 gap-2.5">
              {(["weapon", "armor", "trinket"] as EquipSlot[]).map((slot) => (
                <EquipSlotPicker key={slot} heroUid={uid} slot={slot} />
              ))}
            </div>
          </>
        ) : (
          <div className="space-y-3">
            {/* Passive & Order Innate */}
            {(passive || tpl.orderInnate) && (
              <div className={cn("grid gap-2.5", passive && tpl.orderInnate ? "sm:grid-cols-2" : "grid-cols-1")}>
                {passive && (
                  <SkillShowcaseCard
                    tag="NỘI TẠI"
                    tagVariant="passive"
                    name={passive.name}
                    description={passive.description}
                    isPassive
                  />
                )}

                {tpl.orderInnate && (() => {
                  const oi = tpl.orderInnate!
                  const ek = (oi.effect as any).kind as string
                  const mechLabel =
                    ek === "reduceCooldown" ? "Giảm Cooldown" :
                    ek === "shareEnergy"    ? "Truyền Năng Lượng" :
                    ek === "hpToEnergy"     ? "Đổi HP → NL" :
                    ek === "regenOnRow"     ? "Tái Sinh Hàng" :
                    ek === "tauntSelf"      ? "Khiêu Chiến" :
                    ek === "resetSkill"     ? "Reset Kỹ Năng" :
                    ek === "stackRegen"     ? "Tái Sinh × ĐT" :
                    ek === "echoEnergy"     ? "Tích Lũy NL" :
                    ek === "transferShield" ? "Chuyển Khiên" :
                    ek === "multi"          ? "Đa Hiệu Ứng" : "Đặc Biệt"
                  return (
                    <SkillShowcaseCard
                      tag={mechLabel}
                      tagVariant="innate"
                      name={oi.name}
                      description={oi.description}
                      skill={{ effects: [{ buff: { stat: "atk", pct: 10, duration: 2 } }] } as any}
                    />
                  )
                })()}
              </div>
            )}

            <OrnateGoldDivider className="my-1" />

            <SkillLoadoutEditor uid={uid} owned={owned} tpl={tpl} />
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ============================================================
// Item Detail Card — rich stat + passive display
// ============================================================

const STAT_LABEL: Record<string, string> = {
  hp: "HP", atk: "ATK", mag: "MAG", def: "DEF", res: "RES",
  spd: "TỐC", crit: "CRIT%", critDmg: "CRIT DMG%", acc: "ACC%",
  eva: "TRÁNH%", lifesteal: "HÚT MÁU%",
}

const STAT_COLOR: Record<string, string> = {
  hp: "text-green-400", atk: "text-red-400", mag: "text-purple-400",
  def: "text-blue-400", res: "text-cyan-400", spd: "text-yellow-400",
  crit: "text-orange-400", critDmg: "text-orange-300", acc: "text-sky-400",
  eva: "text-teal-400", lifesteal: "text-pink-400",
}

function formatStatValue(key: string, val: number): string {
  if (["crit", "critDmg", "acc", "eva", "lifesteal"].includes(key)) return `+${val}%`
  return `+${val}`
}

function ItemDetailCard({
  item,
  innate,
  compact = false,
}: {
  item: import("@/lib/game/types").ItemTemplate
  innate?: import("@/lib/game/types").ItemInnate
  compact?: boolean
}) {
  const rarityLabel: Record<string, string> = {
    common: "Thường", rare: "Hiếm", epic: "Sử Thi",
    legendary: "Huyền Thoại", mythic: "Thần Thoại",
  }

  return (
    <div className="space-y-1.5">
      {/* Description */}
      {!compact && (
        <p className="text-[10px] text-muted-foreground italic leading-snug">{item.description}</p>
      )}

      {/* Base Stats */}
      {item.stats && Object.keys(item.stats).length > 0 && (
        <div className="rounded border border-border/60 bg-background/40 px-2 py-1.5">
          <p className="text-[9px] uppercase tracking-widest text-muted-foreground mb-1">Chỉ Số</p>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5">
            {(Object.entries(item.stats) as [string, number][]).map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-1">
                <span className="text-[10px] text-muted-foreground">{STAT_LABEL[k] ?? k.toUpperCase()}</span>
                <span className={`text-[10px] font-bold ${STAT_COLOR[k] ?? "text-primary"}`}>
                  {formatStatValue(k, v)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Innate bonus */}
      {innate && (
        <div className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1.5">
          <p className="text-[9px] uppercase tracking-widest text-amber-400/80 mb-0.5">⚡ Nội Tại Ngẫu Nhiên</p>
          <span className="text-[10px] font-bold text-amber-300">
            +{innate.value} {innate.label}
          </span>
        </div>
      )}

      {/* Passive ability */}
      {item.passive && (
        <div className="rounded border border-violet-500/40 bg-violet-500/10 px-2 py-1.5">
          <p className="text-[9px] uppercase tracking-widest text-violet-400/80 mb-0.5">
            ✦ Nội Tại Trang Bị
            {"name" in item.passive ? ` — ${(item.passive as any).name}` : ""}
          </p>
          <p className="text-[10px] text-violet-200 leading-snug">{item.passive.description}</p>
        </div>
      )}

      {/* Price */}
      {!compact && (
        <p className="text-[9px] text-muted-foreground text-right">
          Giá gốc: {item.basePrice.toLocaleString()}🪙 · Bán lại: {Math.round(item.basePrice * 0.4).toLocaleString()}🪙
        </p>
      )}
    </div>
  )
}
function EquipSlotPicker({
  heroUid,
  slot,
}: {
  heroUid: string
  slot: EquipSlot
}) {
  const heroes = useGameSelector(s => s.heroes)
  const inventory = useGameSelector(s => s.inventory)
  const { dispatch } = useGameActions()
  const owned = heroes.find((h) => h.uid === heroUid)
  const equippedId = owned?.equipment[slot]
  const equipped = equippedId ? ITEMS_BY_ID[equippedId] : null
  const equippedInvUid = owned?.equipmentInvUid?.[slot]
  const equippedInvEntry = equippedInvUid
    ? inventory.find(i => i.uid === equippedInvUid)
    : equippedId ? inventory.find(i => i.itemId === equippedId && i.innate) : null

  // Collect inventory uids already equipped by OTHER heroes in this slot
  const usedInvUids = new Set(
    heroes
      .filter((h) => h.uid !== heroUid)
      .map((h) => h.equipmentInvUid?.[slot])
      .filter(Boolean)
  )
  // Also collect itemIds equipped by others (for items without invUid tracking)
  const usedItemIds = new Set(
    heroes
      .filter((h) => h.uid !== heroUid)
      .map((h) => h.equipment[slot])
      .filter(Boolean)
  )

  const candidates = inventory
    .map((i) => ({ inv: i, item: ITEMS_BY_ID[i.itemId] }))
    .filter(
      (x) =>
        x.item &&
        x.item.kind === "equip" &&
        x.item.slot === slot &&
        // Each equip item is a unique instance (uid); exclude those worn by other heroes
        !usedInvUids.has(x.inv.uid),
    )

  const SLOT_ICON =
    slot === "weapon"
      ? SwordIcon
      : slot === "armor"
      ? ShieldIcon
      : GemIcon
  const SLOT_LABEL =
    slot === "weapon"
      ? "Vũ Khí"
      : slot === "armor"
      ? "Giáp"
      : "Trang Sức"

  return (
    <div className="rounded-lg border border-border bg-card/60 p-2">
      <div className="flex items-center gap-2">
        <SLOT_ICON className="size-4 text-primary" />
        <span className="font-fantasy text-xs uppercase tracking-wider text-muted-foreground">
          {SLOT_LABEL}
        </span>
      </div>
      {equipped ? (
        <div
          className={cn(
            "mt-1.5 rounded-lg border p-2 space-y-1.5",
            RARITY_BG_CLASS[equipped.rarity],
          )}
        >
          <div className="flex items-start gap-2">
            <ItemArtwork item={equipped} size="md" />
            <div className="flex-1 min-w-0">
              <p className={cn("font-fantasy text-sm font-bold leading-tight truncate", RARITY_TEXT_CLASS[equipped.rarity])}>
                {equipped.name}
              </p>
              <p className="text-[9px] uppercase tracking-widest text-muted-foreground mt-0.5">
                {RARITY_LABEL[equipped.rarity] ?? equipped.rarity}
              </p>
            </div>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-[10px] shrink-0"
              onClick={() => dispatch({ type: "EQUIP_ITEM", heroUid, slot, itemId: null })}
            >
              Tháo
            </Button>
          </div>
          <ItemDetailCard item={equipped} innate={equippedInvEntry?.innate} />
        </div>
      ) : (
        <div className="mt-1.5 rounded-lg border border-dashed border-border/60 bg-background/30 px-2.5 py-2.5 flex items-center gap-2.5 opacity-70">
          <div className="size-10 rounded-lg border border-border/50 bg-muted/20 flex items-center justify-center shrink-0">
            <SLOT_ICON className="size-4 text-muted-foreground/60" />
          </div>
          <div>
            <p className="text-[10px] font-medium text-muted-foreground">Chưa trang bị</p>
            <p className="text-[9px] text-muted-foreground/70">Chọn vật phẩm bên dưới để mặc</p>
          </div>
        </div>
      )}
      {candidates.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[11px] text-primary/80 hover:text-primary select-none">
            ▾ Chọn trang bị ({candidates.length} trong túi đồ)
          </summary>
          <div className="mt-2 space-y-2 max-h-72 overflow-y-auto pr-0.5">
            {candidates.map(({ inv, item }) => (
              <div
                key={inv.uid}
                className={cn(
                  "rounded-lg border p-2 text-[11px] space-y-1.5",
                  RARITY_BG_CLASS[item.rarity],
                )}
              >
                <div className="flex items-center gap-2">
                  <ItemArtwork item={item} size="sm" />
                  <div className="flex-1 min-w-0">
                    <p className={cn("font-fantasy font-bold text-xs truncate", RARITY_TEXT_CLASS[item.rarity])}>
                      {item.name}
                    </p>
                    <p className="text-[9px] uppercase tracking-widest text-muted-foreground">
                      {RARITY_LABEL[item.rarity] ?? item.rarity}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-6 px-2 text-[10px] shrink-0"
                    onClick={() =>
                      dispatch({
                        type: "EQUIP_ITEM",
                        heroUid,
                        slot,
                        itemId: item.id,
                        invUid: inv.uid,
                      })
                    }
                  >
                    Trang Bị
                  </Button>
                </div>
                <ItemDetailCard item={item} innate={inv.innate} compact />
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  )
}

// ============================================================
// Skill Loadout Editor
// ============================================================

function SkillLoadoutEditor({
  uid,
  owned,
  tpl,
}: {
  uid: string
  owned: import("@/lib/game/types").OwnedHero
  tpl: import("@/lib/game/types").HeroTemplate
}) {
  const battlesWon = useGameSelector(s => s.battlesWon)
  const { dispatch } = useGameActions()
  const [swapSlot, setSwapSlot] = useState<0 | 1 | 2 | null>(null)

  const loadout: [string, string, string] = owned.equippedSkillIds ?? [...tpl.skills] as [string, string, string]

  const allUnlocked = owned.unlockedSkills ?? []
  const bonusUnlocked = (tpl.bonusSkills ?? []).filter(bs =>
    allUnlocked.includes(bs.skillId) ||
    checkSkillUnlockCondition(bs.unlockCondition, owned, battlesWon)
  ).map(bs => bs.skillId)

  const ultimateSkillIds = [...tpl.skills, ...bonusUnlocked].filter(sid => SKILLS[sid]?.ultimate)
  const regularSkillIds = [...tpl.skills, ...bonusUnlocked].filter(sid => !SKILLS[sid]?.ultimate)
  const lockedBonusSkills = (tpl.bonusSkills ?? []).filter(bs => !bonusUnlocked.includes(bs.skillId))

  function getAvailableForSlot(slot: 0 | 1 | 2): string[] {
    if (slot === 2) return ultimateSkillIds
    const others = [loadout[0], loadout[1], loadout[2]].filter((_, i) => i !== slot)
    return regularSkillIds.filter(sid => !others.includes(sid))
  }

  return (
    <div className="space-y-4">
      <div>
        {/* Hero Skill Points Display */}
        <div className="flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 mb-3">
          <div className="flex items-center gap-1.5">
            <span className="text-amber-400 text-sm">⚡</span>
            <span className="text-[11px] font-bold text-amber-300">Điểm Kỹ Năng</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-bold text-amber-400">{owned.heroSkillPoints ?? 0}</span>
            <span className="text-[10px] text-muted-foreground">/ Tổng: {Math.floor(owned.level / 5)}</span>
          </div>
          <div className="text-[9px] text-muted-foreground">Skill 1,2: 1đ · Ulti: 2đ</div>
        </div>
        <p className="text-[11px] uppercase tracking-widest text-muted-foreground mb-2">
          Loadout Chiến Đấu (3 kỹ năng)
        </p>
        <div className="grid sm:grid-cols-3 gap-2">
          {([0, 1, 2] as const).map(i => {
            const sid = loadout[i]
            const isBonus = !tpl.skills.includes(sid as any)
            const lvl = isBonus ? ((owned.bonusSkillLevels ?? {})[sid] ?? 1) : owned.skillLevels[i]
            const evoId = SKILL_EVOLUTION_MAP[sid]
            const isEvolved = lvl >= 5 && !!evoId
            const displaySid = isEvolved ? evoId : sid
            const skill = SKILLS[displaySid]
            const reqs = SKILL_LEVEL_REQUIREMENTS[i] || [1, 5, 10, 20, 35]
            const nextReq = lvl < 5 ? reqs[lvl] : null
            const skillPointCost = i === 2 ? 2 : 1
            const availableSkillPts = owned.heroSkillPoints ?? 0
            const canUpgrade = lvl < 5 && owned.level >= (nextReq ?? 999) && availableSkillPts >= skillPointCost
            const isSwapping = swapSlot === i
            const available = getAvailableForSlot(i)

            return (
              <div
                key={i}
                className={cn(
                  "rounded-xl border p-3.5 bg-[#151824]/95 transition-all flex flex-col justify-between",
                  isSwapping ? "border-[#e2b154] ring-2 ring-[#e2b154]/30" :
                  i === 2 ? "border-[#e2b154]/55 bg-gradient-to-br from-[#2a212e]/95 via-[#1c1b29]/95 to-[#141724]" :
                  isEvolved ? "border-[#e05d4e]/55 bg-[#2d141c]/35" :
                  isBonus ? "border-[#b89de8]/55 bg-[#231932]/35" :
                  "border-[#c79a4b]/25",
                )}
              >
                <div>
                  <div className="flex items-start gap-2.5 mb-2">
                    <SkillEmblem skill={skill} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                        <span className={cn(
                          "px-1.5 py-0.5 rounded text-[9px] uppercase tracking-wider font-bold border leading-none",
                          i === 2
                            ? "bg-amber-400 text-slate-950 border-amber-300 font-black"
                            : "bg-sky-500/20 text-sky-300 border-sky-400/45",
                        )}>
                          {i === 2 ? "CHIÊU CUỐI" : `CHIÊU ${i + 1}`}
                        </span>
                        {isBonus && (
                          <span className="text-[9px] px-1 py-0.5 rounded bg-purple-500/20 text-purple-300 font-bold">Bonus</span>
                        )}
                        {isEvolved && (
                          <span className="text-[9px] px-1 py-0.5 rounded bg-rose-500/20 text-rose-300 font-bold">Tiến Hóa</span>
                        )}
                      </div>
                      <h4 className={cn(
                        "font-bold text-sm leading-tight text-slate-100",
                        i === 2 && "text-amber-300",
                      )}>
                        {skill?.name ?? sid}
                      </h4>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-300/85 leading-relaxed mb-2">
                    {skill?.description}
                  </p>
                </div>
                <div>
                {/* Scale info theo cấp kỹ năng */}
                {skill && (() => {
                  const curScale = getSkillScaleInfo(skill as any, lvl, (HEROES_BY_ID[owned.templateId]?.rarity ?? "common"))
                  const nxtScale = lvl < 5 ? getSkillScaleInfo(skill as any, lvl + 1, (HEROES_BY_ID[owned.templateId]?.rarity ?? "common")) : null
                  if (!curScale) return null
                  return (
                    <div className="rounded border border-primary/20 bg-primary/5 px-2 py-1 mb-2 space-y-0.5">
                      <div className="text-[10px] font-bold text-primary/80">
                        Lv{lvl}: {curScale}
                      </div>
                      {nxtScale && (
                        <div className="text-[10px] text-amber-400/80">
                          Lv{lvl + 1}: {nxtScale} <span className="text-muted-foreground">(+15% scale)</span>
                        </div>
                      )}
                    </div>
                  )
                })()}
                <div className="text-[10px] text-muted-foreground mb-2">
                  CD: {skill?.cooldown ?? "?"} lượt · Cấp {lvl}/5
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  {lvl < 5 && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-6 px-2 text-[10px]"
                      disabled={!canUpgrade}
                      title={
                        nextReq && owned.level < nextReq
                          ? `Cần Lv.${nextReq}`
                          : availableSkillPts < skillPointCost
                          ? `Không đủ điểm kỹ năng (cần ${skillPointCost}đ)`
                          : `Nâng cấp (tốn ${skillPointCost} điểm kỹ năng)`
                      }
                      onClick={() => dispatch({ type: "ADD_SKILL_POINT_HERO", uid, index: i })}
                    >
                      <Plus className="size-3" />
                      {nextReq && owned.level < nextReq ? `Lv.${nextReq}` : availableSkillPts < skillPointCost ? `${skillPointCost}đ❌` : `+1 (${skillPointCost}đ)`}
                    </Button>
                  )}
                  {available.length > 1 && (
                    <Button
                      size="sm"
                      variant={isSwapping ? "default" : "outline"}
                      className="h-6 px-2 text-[10px]"
                      onClick={() => setSwapSlot(isSwapping ? null : i)}
                    >
                      ⇄ Đổi
                    </Button>
                  )}
                  {lvl >= 5 && !isEvolved && evoId && (
                    <span className="text-[9px] text-rarity-epic">⚡→{SKILLS[evoId]?.name}</span>
                  )}
                  {lvl >= 5 && !evoId && (
                    <span className="text-[9px] text-yellow-400">✦ MAX</span>
                  )}
                </div>

                {isSwapping && (
                  <div className="mt-2 space-y-1.5 border-t border-border pt-2">
                    <p className="text-[9px] uppercase tracking-wider text-muted-foreground mb-1">Chọn kỹ năng thay thế:</p>
                    {available.map(altSid => {
                      const altSkill = SKILLS[altSid]
                      if (!altSkill) return null
                      const isCurrent = altSid === sid
                      return (
                        <button
                          key={altSid}
                          type="button"
                          className={cn(
                            "w-full text-left rounded-lg border p-2 text-[10px] transition-colors flex items-start gap-2 cursor-pointer",
                            isCurrent
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-border hover:border-primary/60 bg-background/60",
                          )}
                          onClick={() => {
                            if (!isCurrent) {
                              dispatch({ type: "EQUIP_HERO_SKILL", uid, slot: i, skillId: altSid })
                            }
                            setSwapSlot(null)
                          }}
                        >
                          <SkillEmblem skill={altSkill} size="sm" className="size-8!" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1 flex-wrap">
                              <span className="font-fantasy font-bold text-[11px]">{altSkill.name}</span>
                              {isCurrent && <span className="text-[8px] opacity-75">(đang dùng)</span>}
                            </div>
                            <span className="block text-muted-foreground text-[9px] leading-snug mt-0.5 line-clamp-2">{altSkill.description}</span>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {lockedBonusSkills.length > 0 && (
        <div>
          <p className="text-[11px] uppercase tracking-widest text-muted-foreground mb-2">
            🔒 Kỹ Năng Chưa Mở Khóa
          </p>
          <div className="grid sm:grid-cols-2 gap-2">
            {lockedBonusSkills.map(bs => {
              const skill = SKILLS[bs.skillId]
              if (!skill) return null
              return (
                <div key={bs.skillId} className="rounded-lg border border-dashed border-muted-foreground/40 p-2.5 bg-muted/10 opacity-75 flex items-start gap-2.5">
                  <SkillEmblem skill={skill} size="sm" className="opacity-70 grayscale-[35%]" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1 mb-0.5">
                      <span className="text-[10px]">🔒</span>
                      <span className="font-fantasy font-bold text-[11px] text-muted-foreground truncate">{skill.name}</span>
                    </div>
                    <p className="text-[10px] text-muted-foreground/75 mb-1 line-clamp-2">{skill.description}</p>
                    <p className="text-[9px] text-primary/70 uppercase tracking-wider">
                      Điều kiện: {getUnlockConditionText(bs.unlockCondition)}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
