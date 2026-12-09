"use client"

import { useState, useRef, useEffect } from "react"
import { useGameSelector, useGameActions } from "@/lib/game/state/store"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { HEROES_BY_RARITY, HEROES_BY_ID } from "@/lib/game/data/heroes"
import {
  HERO_GACHA_RATES,
  HERO_GACHA_RATES_GOLD,
  RARITY_LABEL,
  RARITY_ORDER,
  RARITY_TEXT_CLASS,
} from "@/lib/game/data/rarity"
import type { Rarity } from "@/lib/game/types"
import { Gem, Sparkles, Coins, Star, ShieldAlert } from "lucide-react"
import { cn } from "@/lib/utils"
import { RollRevealModal } from "@/components/game/roll-reveal-modal"
import { RealmBanner } from "@/components/game/realm-banner"
import { INDIE_ART, IndieCornerOrnaments } from "@/components/game/indie-art"
import { resolveHeroAvatarSrc } from "@/lib/game/avatar/resolve-avatar"
import type { RollResult } from "@/components/game/roll-reveal-modal"

export function RecruitTab() {
  const gems = useGameSelector(s => s.gems)
  const gold = useGameSelector(s => s.gold)
  const [bannerTab, setBannerTab] = useState<"gem" | "gold">("gem")

  return (
    <div className="tab-workspace">
      <RealmBanner
        theme="recruit"
        compact
        title="Đài Triệu Hồi Tinh Tú"
        subtitle="Triệu hồi anh hùng Huyền Thoại, Thần Thoại, Thiên Thể hoặc chiêu mộ bằng vàng."
        icon={<Sparkles className="size-3.5" />}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg border border-[#c79a4b]/35 bg-[#141724]/90 p-0.5">
              <button
                type="button"
                onClick={() => setBannerTab("gem")}
                className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-fantasy font-bold transition-colors cursor-pointer",
                  bannerTab === "gem"
                    ? "bg-[#7ab6e8]/20 text-[#a8d0ee] border border-[#7ab6e8]/50"
                    : "text-[#cfc7b8] hover:text-[#f8f1e0]",
                )}
              >
                <Gem className="size-3.5 text-cyan-300" />
                Vực Tinh Tú
              </button>
              <button
                type="button"
                onClick={() => setBannerTab("gold")}
                className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-fantasy font-bold transition-colors cursor-pointer",
                  bannerTab === "gold"
                    ? "bg-amber-500/25 text-amber-200 border border-amber-400/50"
                    : "text-slate-300 hover:text-white",
                )}
              >
                <Coins className="size-3.5 text-amber-300" />
                Quán Lữ Hành
              </button>
            </div>
            <span className="rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-1 font-mono text-xs font-extrabold text-cyan-200">
              {gems.toLocaleString()}💎
            </span>
            <span className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 font-mono text-xs font-extrabold text-amber-300">
              {gold.toLocaleString()}🪙
            </span>
          </div>
        }
      />

      <div className="lg:flex-1 lg:min-h-0 flex flex-col">
        {bannerTab === "gem" ? <GemBanner /> : <GoldBanner />}
      </div>
    </div>
  )
}

// ── Pity bar component ────────────────────────────────────────────────────────
function PityBar({ current, hard, label, color }: { current: number; hard: number; label: string; color: string }) {
  const pct = Math.min(100, Math.round((current / hard) * 100))
  const isSoftPity = current >= Math.round(hard * 0.75)
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className={cn("font-medium", isSoftPity ? "text-yellow-300" : "text-muted-foreground")}>
          {isSoftPity && "⚡ "}Pity {label}
        </span>
        <span className={cn("font-mono font-bold", isSoftPity ? "text-yellow-300" : "text-foreground")}>
          {current} / {hard}
        </span>
      </div>
      <div className="h-2 rounded-full bg-[#141724] border border-[#c79a4b]/20 overflow-hidden">
        <div
          className={cn("h-full rounded-full transition-all duration-500", color)}
          style={{ width: `${pct}%` }}
        />
      </div>
      {isSoftPity && (
        <p className="text-[10px] text-yellow-400/80">Soft pity đang hoạt động — tỉ lệ tăng dần!</p>
      )}
    </div>
  )
}

function GemBanner() {
  const gems = useGameSelector(s => s.gems)
  const luckBuff = useGameSelector(s => s.luckBuff)
  const gachaPity = useGameSelector(s => s.gachaPity)
  const heroes = useGameSelector(s => s.heroes)
  const { rollHero } = useGameActions()
  const displayRarities = RARITY_ORDER.filter((r) => HERO_GACHA_RATES[r] > 0)
  const pity = gachaPity ?? { gemSinceLegendary: 0, gemSinceMythic: 0, goldSinceEpic: 0 }

  const [rollResults, setRollResults] = useState<RollResult[] | null>(null)
  const [portalBgOk, setPortalBgOk] = useState(true)
  const prevUidsRef = useRef<Set<string>>(new Set())
  const waitingRef = useRef(false)

  useEffect(() => {
    if (!waitingRef.current) return
    waitingRef.current = false
    const newHeroes = heroes.filter(h => !prevUidsRef.current.has(h.uid))
    if (newHeroes.length === 0) return
    setRollResults(newHeroes.map(h => {
      const tpl = HEROES_BY_ID[h.templateId]
      const tid = tpl?.id ?? h.templateId
      return {
        id: tid,
        name: tpl?.name ?? "???",
        rarity: tpl?.rarity ?? "common",
        avatarSrc: resolveHeroAvatarSrc(tid) ?? undefined,
      }
    }))
  }, [heroes])

  const handleRoll = (count: 1 | 10 | 100) => {
    prevUidsRef.current = new Set(heroes.map(h => h.uid))
    waitingRef.current = true
    rollHero(count)
  }

  return (
    <>
    {rollResults && <RollRevealModal results={rollResults} mode="hero" onClose={() => setRollResults(null)} />}
    <div className="grid grid-cols-1 md:grid-cols-12 gap-3 lg:flex-1 lg:min-h-0">
      <Card className="md:col-span-7 lg:col-span-8 ornate-border flex flex-col lg:min-h-0 lg:overflow-hidden">
        <CardHeader className="py-2 px-3.5 border-b border-white/10 shrink-0">
          <CardTitle className="font-fantasy text-sm sm:text-base flex items-center gap-2 flex-wrap">
            <Sparkles className="size-4 text-primary" />
            Cổng Triệu Hồi Anh Hùng
            {luckBuff && (
              <span className="ml-auto text-xs font-normal text-yellow-300 flex items-center gap-1 bg-yellow-500/20 border border-yellow-500/40 rounded px-2 py-0.5">
                ✨ May Mắn +{[0,25,50,75][luckBuff.tier]}% · còn {luckBuff.rollsLeft} lần
              </span>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-3 sm:p-3.5 lg:flex-1 lg:min-h-0 flex flex-col justify-between gap-2.5 lg:overflow-y-auto">
          <div
            className="relative rounded-xl border border-[#c79a4b]/45 min-h-[120px] sm:min-h-[145px] lg:flex-1 lg:min-h-[168px] overflow-hidden flex items-end justify-center p-3.5 sm:p-5 bg-[#151824]"
          >
            {portalBgOk && (
              <img
                src={INDIE_ART.tavernAltar}
                alt="Đền Đài Triệu Hồi Tinh Tú"
                referrerPolicy="no-referrer"
                onError={() => setPortalBgOk(false)}
                className="absolute inset-0 w-full h-full object-cover opacity-85"
              />
            )}
            <div
              aria-hidden
              className="absolute inset-0 bg-gradient-to-t from-[#10131e]/95 via-[#121523]/48 to-[#10131e]/25 pointer-events-none"
            />
            <IndieCornerOrnaments tone="azure" />
            <div className="relative z-10 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#7ab6e8] mb-1">
                Nghi Thức Triệu Hồi Tinh Tú
              </p>
              <p className="font-fantasy text-xl sm:text-2xl font-bold text-[#f8f1e0] drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]">Vực Tinh Tú</p>
              <p className="text-xs text-[#d7cfc0]/90 italic max-w-md mx-auto mt-0.5">
                Hơi thở của các vị thần đang chờ một anh hùng mới được khắc lên vũ trụ.
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card/40 p-2.5 grid sm:grid-cols-2 gap-3 shrink-0">
            <PityBar
              current={pity.gemSinceLegendary}
              hard={200}
              label="Huyền Thoại (soft 150)"
              color="bg-rarity-legendary"
            />
            <PityBar
              current={pity.gemSinceMythic}
              hard={2000}
              label="Thần Thoại (soft 1500)"
              color="bg-rarity-mythic"
            />
          </div>

          <div className="grid grid-cols-3 gap-2 shrink-0">
            <Button
              size="lg"
              variant="outline"
              className="font-fantasy border-cyan-400/45 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-100"
              onClick={() => handleRoll(1)}
              disabled={gems < 30}
            >
              <Gem className="size-4 mr-1.5 text-cyan-300" />
              x1 — 30 💎
            </Button>
            <Button
              size="lg"
              className="font-fantasy btn-cyan"
              onClick={() => handleRoll(10)}
              disabled={gems < 280}
            >
              <Gem className="size-4 mr-1.5" />
              x10 — 280 💎
            </Button>
            <Button
              size="lg"
              className="font-fantasy btn-gold"
              onClick={() => handleRoll(100)}
              disabled={gems < 3000}
            >
              <Sparkles className="size-4 mr-1.5" />
              x100 — 3000 💎
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="md:col-span-5 lg:col-span-4 ornate-border flex flex-col lg:min-h-0 lg:overflow-hidden">
        <CardHeader className="py-2 px-3.5 border-b border-white/10 shrink-0">
          <CardTitle className="font-fantasy text-sm flex items-center justify-between">
            <span>Tỉ lệ rơi & Pity</span>
            <span className="text-[11px] font-mono text-muted-foreground font-normal">
              {RARITY_ORDER.reduce((a, r) => a + (HEROES_BY_RARITY[r]?.length || 0), 0)} tướng
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="p-2.5 sm:p-3 lg:flex-1 lg:min-h-0 lg:overflow-y-auto space-y-1.5">
          {displayRarities.map((r) => (
            <div
              key={r}
              className="flex items-center justify-between px-2.5 py-1.5 rounded border border-border bg-card/50"
            >
              <span className={cn("font-fantasy font-bold text-xs", RARITY_TEXT_CLASS[r])}>
                {RARITY_LABEL[r]}
              </span>
              <span className="font-mono text-xs tabular-nums">
                {(HERO_GACHA_RATES[r] * 100).toFixed(2)}%
              </span>
            </div>
          ))}
          <div className="mt-2 rounded border border-border bg-card/30 p-2.5 space-y-1 text-[10px] text-muted-foreground">
            <p className="font-bold text-foreground/80">Luật Pity & Hoàn Trả</p>
            <p>• Pull 150–199: soft pity Huyền Thoại · Pull 200: đảm bảo</p>
            <p>• Pull 1500–1999: soft pity Thần Thoại · Pull 2000: đảm bảo</p>
            <p>• x10 / x100: pull cuối đảm bảo Sử Thi+</p>
            <p>• Tướng trùng nhận lại đá quý theo độ hiếm</p>
          </div>
        </CardContent>
      </Card>
    </div>
    </>
  )
}

function GoldBanner() {
  const gold = useGameSelector(s => s.gold)
  const luckBuff = useGameSelector(s => s.luckBuff)
  const gachaPity2 = useGameSelector(s => s.gachaPity)
  const heroes = useGameSelector(s => s.heroes)
  const { rollHeroGold } = useGameActions()
  const goldRarities: Rarity[] = ["common", "rare", "epic"]
  const pity = gachaPity2 ?? { gemSinceLegendary: 0, gemSinceMythic: 0, goldSinceEpic: 0 }

  const [rollResults, setRollResults] = useState<RollResult[] | null>(null)
  const prevUidsRef = useRef<Set<string>>(new Set())
  const waitingRef = useRef(false)

  useEffect(() => {
    if (!waitingRef.current) return
    waitingRef.current = false
    const newHeroes = heroes.filter(h => !prevUidsRef.current.has(h.uid))
    if (newHeroes.length === 0) return
    setRollResults(newHeroes.map(h => {
      const tpl = HEROES_BY_ID[h.templateId]
      const tid = tpl?.id ?? h.templateId
      return {
        id: tid,
        name: tpl?.name ?? "???",
        rarity: tpl?.rarity ?? "common",
        avatarSrc: resolveHeroAvatarSrc(tid) ?? undefined,
      }
    }))
  }, [heroes])

  const handleRoll = (count: 1 | 10 | 100) => {
    prevUidsRef.current = new Set(heroes.map(h => h.uid))
    waitingRef.current = true
    rollHeroGold(count)
  }

  return (
    <>
    {rollResults && <RollRevealModal results={rollResults} mode="hero" onClose={() => setRollResults(null)} />}
    <div className="grid grid-cols-1 md:grid-cols-12 gap-3 lg:flex-1 lg:min-h-0">
      <Card className="md:col-span-7 lg:col-span-8 ornate-border flex flex-col lg:min-h-0 lg:overflow-hidden">
        <CardHeader className="py-2 px-3.5 border-b border-white/10 shrink-0">
          <CardTitle className="font-fantasy text-sm sm:text-base flex items-center gap-2 flex-wrap">
            <Star className="size-4 text-rarity-legendary" />
            Quán Lữ Hành
            {luckBuff && (
              <span className="ml-auto text-xs font-normal text-yellow-300 flex items-center gap-1 bg-yellow-500/20 border border-yellow-500/40 rounded px-2 py-0.5">
                ✨ May Mắn +{[0,25,50,75][luckBuff.tier]}% · còn {luckBuff.rollsLeft} lần
              </span>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-3 sm:p-3.5 lg:flex-1 lg:min-h-0 flex flex-col justify-between gap-2.5 lg:overflow-y-auto">
          <div className="relative rounded-xl border border-[#c79a4b]/45 min-h-[120px] sm:min-h-[145px] lg:flex-1 lg:min-h-[168px] overflow-hidden flex items-end justify-center p-3.5 sm:p-5 bg-[#151824]">
            <img
              src={INDIE_ART.tavernAltar}
              alt="Quán Lữ Hành"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-80 pointer-events-none select-none"
            />
            <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-[#121420]/95 via-[#18151d]/52 to-transparent pointer-events-none" />
            <IndieCornerOrnaments tone="brass" />
            <div className="relative z-10 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#e2b154] mb-1">
                Chiêu Mộ Bằng Vàng
              </p>
              <p className="font-fantasy text-xl sm:text-2xl font-bold text-[#f8f1e0] drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]">Quán Lữ Hành</p>
              <p className="text-xs text-[#d7cfc0]/90 italic max-w-md mx-auto mt-0.5">
                Những anh hùng lang thang ghé lại quán trọ — dùng vàng để chiêu mộ họ.
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card/40 p-2.5 shrink-0">
            <PityBar
              current={pity.goldSinceEpic}
              hard={50}
              label="Sử Thi (soft 35)"
              color="bg-rarity-epic"
            />
          </div>

          <div className="grid grid-cols-3 gap-2 shrink-0">
            <Button
              size="lg"
              variant="outline"
              className="font-fantasy border-amber-400/45 bg-amber-500/15 hover:bg-amber-500/25 text-amber-100"
              onClick={() => handleRoll(1)}
              disabled={gold < 500}
            >
              <Coins className="size-4 mr-1.5 text-amber-300" />
              x1 — 500 🪙
            </Button>
            <Button
              size="lg"
              className="font-fantasy btn-emerald"
              onClick={() => handleRoll(10)}
              disabled={gold < 4500}
            >
              <Coins className="size-4 mr-1.5" />
              x10 — 4500 🪙
            </Button>
            <Button
              size="lg"
              className="font-fantasy btn-gold"
              onClick={() => handleRoll(100)}
              disabled={gold < 50000}
            >
              <Coins className="size-4 mr-1.5" />
              x100 — 50k 🪙
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="md:col-span-5 lg:col-span-4 ornate-border flex flex-col lg:min-h-0 lg:overflow-hidden">
        <CardHeader className="py-2 px-3.5 border-b border-white/10 shrink-0">
          <CardTitle className="font-fantasy text-sm flex items-center gap-2">
            <Coins className="size-4 text-rarity-legendary" />
            Tỉ lệ rơi Quán Lữ Hành
          </CardTitle>
        </CardHeader>
        <CardContent className="p-2.5 sm:p-3 lg:flex-1 lg:min-h-0 lg:overflow-y-auto space-y-2">
          {goldRarities.map((r) => (
            <div
              key={r}
              className="flex items-center justify-between px-2.5 py-2 rounded border border-border bg-card/50"
            >
              <span className={cn("font-fantasy font-bold text-sm", RARITY_TEXT_CLASS[r])}>
                {RARITY_LABEL[r]}
              </span>
              <span className="font-mono text-sm tabular-nums">
                {(HERO_GACHA_RATES_GOLD[r] * 100).toFixed(0)}%
              </span>
            </div>
          ))}
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-200">
            ⚠️ Giới hạn tối đa <span className="font-bold">Sử Thi</span> — không thể triệu hồi Huyền Thoại trở lên từ quán này.
          </div>
          <div className="text-[11px] text-muted-foreground space-y-1 pt-1">
            <p>• Pull 35–49: soft pity Sử Thi (+7%/pull)</p>
            <p>• Pull 50: đảm bảo Sử Thi (tỉ lệ gốc 7%)</p>
            <p>• x10 / x100: pull cuối đảm bảo Hiếm+</p>
            <p>• Tướng trùng hoàn trả vàng theo độ hiếm</p>
          </div>
        </CardContent>
      </Card>
    </div>
    </>
  )
}
