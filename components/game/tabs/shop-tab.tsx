"use client"

import { useState, useRef, useEffect } from "react"
import { useGameSelector, useGameActions, getEventPriceMultiplier } from "@/lib/game/state/store"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  DIG_RATES,
  RARITY_BG_CLASS,
  RARITY_LABEL,
  RARITY_ORDER,
  RARITY_TEXT_CLASS,
} from "@/lib/game/data/rarity"
import { ITEMS_BY_ID } from "@/lib/game/data/items"
import type { ShopKind, ShopStockItem } from "@/lib/game/types"
import { cn } from "@/lib/utils"
import { useSound } from "@/hooks/use-sound"
import { RollRevealModal } from "@/components/game/roll-reveal-modal"
import { RealmBanner } from "@/components/game/realm-banner"
import { ItemArtwork, resolveItemArtworkSrc } from "@/components/game/item-artwork"
import { INDIE_ART, IndieCornerOrnaments } from "@/components/game/indie-art"
import type { RollResult } from "@/components/game/roll-reveal-modal"
import {
  Coins,
  Sword as SwordIcon,
  Shield as ShieldIcon,
  Gem as GemIcon,
  FlaskConical,
  Pickaxe,
  Zap,
  ShoppingBag,
  Lock,
  Sparkles,
} from "lucide-react"

const BATTLES_PER_DAY = 5

export function ShopTab() {
  const gold = useGameSelector(s => s.gold)
  const battlesWon = useGameSelector(s => s.battlesWon)
  const battlesToNextRestock = BATTLES_PER_DAY - (battlesWon % BATTLES_PER_DAY)

  return (
    <div className="tab-workspace">
      <RealmBanner
        theme="shop"
        compact
        title="Chợ Hoàng Gia & Lò Rèn"
        subtitle="Rèn luyện thần khí, mua dược phẩm, khai quật cổ vật và săn kho báu Huyền Bảo."
        icon={<ShoppingBag className="size-3.5" />}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded-lg border border-amber-400/45 bg-amber-500/15 px-2.5 py-1 text-xs backdrop-blur-sm">
              <span className="text-slate-300">Vàng:</span>{" "}
              <span className="font-mono font-extrabold text-amber-300">{gold.toLocaleString()}🪙</span>
            </div>
            <div className="rounded-lg border border-emerald-400/45 bg-emerald-500/15 px-2.5 py-1 text-xs backdrop-blur-sm">
              <span className="text-slate-300">Restock:</span>{" "}
              <span className="font-mono font-extrabold text-emerald-300">{battlesToNextRestock} trận</span>
            </div>
          </div>
        }
      />

      <Tabs defaultValue="weapon" className="lg:flex-1 lg:min-h-0 flex flex-col gap-2">
        <TabsList className="flex flex-nowrap overflow-x-auto max-w-full justify-start h-auto gap-1 bg-card/60 ornate-border p-1 shrink-0">
          <TabsTrigger value="weapon" className="font-fantasy text-xs h-7 px-2.5">
            <SwordIcon className="size-3.5 mr-1" />
            Vũ Khí
          </TabsTrigger>
          <TabsTrigger value="armor" className="font-fantasy text-xs h-7 px-2.5">
            <ShieldIcon className="size-3.5 mr-1" />
            Giáp
          </TabsTrigger>
          <TabsTrigger value="trinket" className="font-fantasy text-xs h-7 px-2.5">
            <GemIcon className="size-3.5 mr-1" />
            Trang Sức
          </TabsTrigger>
          <TabsTrigger value="potion" className="font-fantasy text-xs h-7 px-2.5">
            <FlaskConical className="size-3.5 mr-1" />
            Thuốc
          </TabsTrigger>
          <TabsTrigger value="dig" className="font-fantasy text-xs h-7 px-2.5">
            <Pickaxe className="size-3.5 mr-1" />
            Đào Cổ Vật
          </TabsTrigger>
          <TabsTrigger value="premium" className="font-fantasy text-xs h-7 px-2.5">
            <Sparkles className="size-3.5 mr-1" />
            Huyền Bảo
          </TabsTrigger>
        </TabsList>

        <TabsContent value="weapon" className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto pr-0.5 mt-0">
          <ShopGrid kind="weapon" title="Cửa Hàng Vũ Khí" />
        </TabsContent>
        <TabsContent value="armor" className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto pr-0.5 mt-0">
          <ShopGrid kind="armor" title="Cửa Hàng Giáp" />
        </TabsContent>
        <TabsContent value="trinket" className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto pr-0.5 mt-0">
          <ShopGrid kind="trinket" title="Cửa Hàng Trang Sức" />
        </TabsContent>
        <TabsContent value="potion" className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto pr-0.5 mt-0">
          <ShopGrid kind="potion" title="Cửa Hàng Thuốc" />
        </TabsContent>
        <TabsContent value="dig" className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto pr-0.5 mt-0">
          <DigSite />
        </TabsContent>
        <TabsContent value="premium" className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto pr-0.5 mt-0">
          <PremiumShop />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function ShopGrid({ kind, title }: { kind: ShopKind; title: string }) {
  const stock = useGameSelector(s => s.shopStock?.[kind])
  const gold = useGameSelector(s => s.gold)
  const battlesWon = useGameSelector(s => s.battlesWon)
  const { buyShopItem } = useGameActions()
  const { playSound } = useSound()
  const _activeEvents = useGameSelector(s => s.activeEvents ?? [])
  const state = { activeEvents: _activeEvents } as any
  const battlesToNextRestock = BATTLES_PER_DAY - (battlesWon % BATTLES_PER_DAY)
  const dayNumber = stock?.dayNumber ?? 1

  if (!stock) {
    return (
      <Card className="ornate-border">
        <CardContent className="py-8 text-center text-muted-foreground">
          Đang tải cửa hàng...
        </CardContent>
      </Card>
    )
  }

  const items = stock.items
  const priceMult = getEventPriceMultiplier(state)

  return (
    <Card className="ornate-border">
      <CardHeader className="py-2.5 px-4 border-b border-white/10">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <CardTitle className="font-fantasy text-sm flex items-center gap-2">
            <ShoppingBag className="size-4" />
            {title}
          </CardTitle>
          <div className="text-[11px] text-muted-foreground">
            Ngày {dayNumber} · Tự restock mỗi 5 trận (còn <span className="font-bold text-primary">{battlesToNextRestock}</span> trận)
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-2.5 sm:p-3">
        <div className="grid grid-cols-1 min-[520px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
          {items.map((si, idx) => (
            <ShopItemCard
              key={`${si.itemId}-${idx}`}
              stockItem={si}
              gold={gold}
              priceMult={priceMult}
              onBuy={() => {
                playSound("buy")
                setTimeout(() => playSound("coin"), 85)
                buyShopItem(kind, idx)
              }}
            />
          ))}
          {items.length === 0 && (
            <p className="col-span-full text-center text-muted-foreground py-6 text-sm">
              Hết hàng — nhấn Restock để lấy hàng mới.
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

function ShopItemCard({
  stockItem,
  gold,
  priceMult = 1,
  onBuy,
}: {
  stockItem: ShopStockItem
  gold: number
  priceMult?: number
  onBuy: () => void
}) {
  const item = ITEMS_BY_ID[stockItem.itemId]
  if (!item) return null
  const soldOut = stockItem.stock <= 0
  const hasInnate = !!stockItem.innate
  const finalPrice = Math.round(item.basePrice * priceMult)
  const isPriceInflated = priceMult > 1

  return (
    <div
      className={cn(
        "rounded-xl border-2 p-3 relative flex flex-col justify-between shadow-lg bg-[#151824]/95",
        RARITY_BG_CLASS[item.rarity],
        soldOut && "opacity-50",
      )}
    >
      <div>
      {hasInnate && (
        <div className="absolute top-2 right-2">
          <Zap className="size-3.5 text-rarity-legendary" title="Có nội tại" />
        </div>
      )}
      <div className="flex items-start gap-2.5 pr-4">
        <ItemArtwork item={item} size="md" />
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-1">
            <h4
              className={cn(
                "font-fantasy font-bold text-sm leading-tight",
                RARITY_TEXT_CLASS[item.rarity],
              )}
            >
              {item.name}
            </h4>
            <span className="text-[9px] uppercase tracking-wider text-slate-300/80 shrink-0">
              {RARITY_LABEL[item.rarity]}
            </span>
          </div>
          <p className="text-[10px] text-slate-300/85 mt-1 italic leading-snug line-clamp-2">
            {item.description}
          </p>
        </div>
      </div>
      {/* Stats grid */}
      {item.stats && Object.keys(item.stats).length > 0 && (
        <div className="mt-2 rounded border border-border/60 bg-background/40 px-2 py-1.5">
          <p className="text-[9px] uppercase tracking-widest text-muted-foreground mb-1">Chỉ Số</p>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5">
            {(Object.entries(item.stats) as [string, number][]).map(([k, v]) => {
              const STAT_LBL: Record<string, string> = { hp:"HP", atk:"ATK", mag:"MAG", def:"DEF", res:"RES", spd:"TỐC", crit:"CRIT%", critDmg:"CRIT DMG%", acc:"ACC%", eva:"TRÁNH%", lifesteal:"HÚT MÁU%" }
              const STAT_CLR: Record<string, string> = { hp:"text-green-400", atk:"text-red-400", mag:"text-purple-400", def:"text-blue-400", res:"text-cyan-400", spd:"text-yellow-400", crit:"text-orange-400", critDmg:"text-orange-300", acc:"text-sky-400", eva:"text-teal-400", lifesteal:"text-pink-400" }
              const isFraction = ["crit","critDmg","acc","eva","lifesteal"].includes(k)
              return (
                <div key={k} className="flex items-center justify-between gap-1">
                  <span className="text-[10px] text-muted-foreground">{STAT_LBL[k] ?? k.toUpperCase()}</span>
                  <span className={`text-[10px] font-bold ${STAT_CLR[k] ?? "text-primary"}`}>{isFraction ? `+${v}%` : `+${v}`}</span>
                </div>
              )
            })}
          </div>
        </div>
      )}
      {/* statMult display */}
      {item.statMult && Object.keys(item.statMult).length > 0 && (
        <div className="mt-2 rounded border border-border/60 bg-background/40 px-2 py-1.5">
          <p className="text-[9px] uppercase tracking-widest text-muted-foreground mb-1">Tỉ Lệ % Chỉ Số Gốc</p>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5">
            {(Object.entries(item.statMult) as [string, number][]).map(([k, v]) => {
              const STAT_LBL: Record<string, string> = { hp:"HP", atk:"ATK", mag:"MAG", def:"DEF", res:"RES", spd:"TỐC", crit:"CRIT%", critDmg:"CRIT DMG%", acc:"ACC%", eva:"TRÁNH%", lifesteal:"HÚT MÁU%" }
              const STAT_CLR: Record<string, string> = { hp:"text-green-400", atk:"text-red-400", mag:"text-purple-400", def:"text-blue-400", res:"text-cyan-400", spd:"text-yellow-400", crit:"text-orange-400", critDmg:"text-orange-300", acc:"text-sky-400", eva:"text-teal-400", lifesteal:"text-pink-400" }
              return (
                <div key={k} className="flex items-center justify-between gap-1">
                  <span className="text-[10px] text-muted-foreground">{STAT_LBL[k] ?? k.toUpperCase()}</span>
                  <span className="text-[10px] text-emerald-400 font-bold">+{Math.round(v * 100)}% gốc</span>
                </div>
              )
            })}
          </div>
        </div>
      )}
      {/* Innate bonus display */}
      {stockItem.innate && (
        <div className="mt-2 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1.5">
          <p className="text-[9px] uppercase tracking-widest text-amber-400/80 mb-0.5">⚡ Nội Tại Ngẫu Nhiên</p>
          <span className="text-[10px] font-bold text-amber-300">
            {stockItem.innate.isPct
              ? `+${Math.round(stockItem.innate.value * 100)}% ${stockItem.innate.label} gốc`
              : `+${stockItem.innate.value} ${stockItem.innate.label}`}
          </span>
        </div>
      )}
      {item.passive && (
        <div className="mt-2 rounded border border-violet-500/40 bg-violet-500/10 px-2 py-1.5">
          <p className="text-[9px] uppercase tracking-widest text-violet-400/80 mb-0.5">
            ✦ Nội Tại Trang Bị{"name" in item.passive ? ` — ${(item.passive as any).name}` : ""}
          </p>
          <p className="text-[10px] text-violet-200 leading-snug">{item.passive.description}</p>
        </div>
      )}
      {item.potion && (
        <div className="mt-2 text-[11px] text-muted-foreground italic">
          {item.potion.healPct
            ? `Hồi ${Math.round(item.potion.healPct * 100)}% HP`
            : item.potion.buff
            ? `Buff: ${item.potion.buff.name}`
            : ""}
          {item.potion.cleanse && " · Thanh tẩy"}
        </div>
      )}
      </div>
      <div className="mt-3 flex items-center justify-between">
        <div className="flex items-center gap-1 text-rarity-legendary font-bold">
          <Coins className="size-4" />
          <span className="font-mono">{finalPrice}</span>
          {isPriceInflated && (
            <span className="text-[9px] text-red-400 font-semibold ml-0.5">📈+25%</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className={cn(
            "text-[10px] font-mono",
            soldOut ? "text-destructive" : stockItem.stock <= 1 ? "text-yellow-400" : "text-muted-foreground"
          )}>
            {soldOut ? "Hết" : item.kind === "equip" ? "×1 (duy nhất)" : `×${stockItem.stock}`}
          </span>
          <Button
            size="sm"
            className={gold >= finalPrice && !soldOut ? "btn-gold px-3.5 h-7 text-xs" : "h-7 text-xs"}
            onClick={onBuy}
            disabled={gold < finalPrice || soldOut}
          >
            Mua
          </Button>
        </div>
      </div>
    </div>
  )
}

function DigSite() {
  const gold = useGameSelector(s => s.gold)
  const inventory = useGameSelector(s => s.inventory)
  const { digArtifact } = useGameActions()
  const { playSound } = useSound()
  const [digging, setDigging] = useState(false)
  const [digReveal, setDigReveal] = useState<RollResult[] | null>(null)

  const prevUidsRef = useRef<Set<string>>(new Set())
  const waitingRef = useRef(false)

  useEffect(() => {
    if (!waitingRef.current) return
    waitingRef.current = false
    const newItems: RollResult[] = inventory
      .filter(i => !prevUidsRef.current.has(i.uid))
      .flatMap(i => {
        const item = ITEMS_BY_ID[i.itemId]
        if (!item || item.kind !== "artifact") return []
        return Array.from({ length: i.quantity }, () => ({
          id: item.id,
          name: item.name,
          rarity: item.rarity,
          avatarSrc: resolveItemArtworkSrc(item),
        }))
      })
    setDigReveal(newItems.length > 0 ? newItems : [{ id: "nothing", name: "Không tìm thấy gì", rarity: "common" as const }])
  }, [inventory])

  const handleDig = (count: 1 | 10 | 100) => {
    prevUidsRef.current = new Set(inventory.map(i => i.uid))
    waitingRef.current = true
    setDigging(true)
    playSound("dig_pickaxe")
    setTimeout(() => {
      digArtifact(count)
      setDigging(false)
    }, count === 1 ? 900 : 400)
  }

  return (
    <>
    {digReveal && <RollRevealModal results={digReveal} mode="dig" onClose={() => setDigReveal(null)} />}
    <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
      <Card className="md:col-span-7 lg:col-span-8 ornate-border">
        <CardHeader className="py-2 px-3.5 border-b border-white/10">
          <CardTitle className="font-fantasy text-sm flex items-center gap-2">
            <Pickaxe className="size-4 text-primary" />
            Khu Khai Quật Cổ Vật
          </CardTitle>
        </CardHeader>
        <CardContent className="p-3 space-y-2.5">
          <div
            className={cn(
              "relative h-36 md:h-44 lg:h-52 rounded-xl border border-[#c79a4b]/45 flex items-end justify-center p-4 overflow-hidden bg-[#151824]",
              digging && "dig-site-active",
            )}
          >
            <img
              src={INDIE_ART.forgeVault}
              alt="Khu Khai Quật Cổ Vật"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-75 pointer-events-none select-none"
            />
            <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-[#121420]/95 via-[#141724]/52 to-transparent pointer-events-none" />
            <IndieCornerOrnaments tone="jade" />
            {digging && <div className="dig-site-dust" />}
            <div className="text-center z-10">
              <Pickaxe
                className={cn(
                  "size-9 mx-auto text-[#e2b154] drop-shadow-[0_2px_10px_rgba(226,177,84,0.5)]",
                  digging && "dig-pickaxe-anim",
                )}
              />
              <p className="font-fantasy text-lg font-bold mt-1 text-[#f8f1e0]">
                {digging ? "Đang khai quật..." : "Đào sâu vào lòng đất"}
              </p>
              <p className="text-xs text-[#d7cfc0]/90 italic">
                Có thể tìm thấy cổ vật truyền thuyết hoặc kho báu của các vị thần.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {([1, 10, 100] as const).map((count) => (
              <Button
                key={count}
                size="lg"
                className={cn(
                  "font-fantasy",
                  count === 100 ? "btn-gold" : count === 10 ? "btn-emerald" : "btn-cyan"
                )}
                disabled={gold < 60 * count || digging}
                onClick={() => handleDig(count)}
              >
                <Coins className="size-4 mr-1.5" />
                {count === 1 ? `Đào — 60 🪙` : `Đào ×${count} — ${(60 * count).toLocaleString()} 🪙`}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="md:col-span-5 lg:col-span-4 ornate-border">
        <CardHeader className="py-2.5 px-4 border-b border-white/10">
          <CardTitle className="font-fantasy text-sm">Tỉ lệ khai quật</CardTitle>
        </CardHeader>
        <CardContent className="p-3 space-y-1.5 text-xs">
          <div className="flex items-center justify-between px-2.5 py-1.5 rounded border border-border bg-card/50">
            <span className="text-muted-foreground">Không có gì</span>
            <span className="font-mono">{(DIG_RATES.nothing * 100).toFixed(0)}%</span>
          </div>
          {RARITY_ORDER.map((r) => (
            <div
              key={r}
              className="flex items-center justify-between px-2.5 py-1.5 rounded border border-border bg-card/50"
            >
              <span className={cn("font-fantasy font-bold", RARITY_TEXT_CLASS[r])}>
                {RARITY_LABEL[r]}
              </span>
              <span className="font-mono">
                {(DIG_RATES[r] * 100).toFixed(1)}%
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
    </>
  )
}

// ============================================================
// Premium Shop — Cửa Hàng Huyền Bảo
// ============================================================
function PremiumShop() {
  const level = useGameSelector(s => s.level)
  const towerRecord = useGameSelector(s => s.towerRecord ?? 0)
  const gold = useGameSelector(s => s.gold)
  const premiumShopStock = useGameSelector(s => s.premiumShopStock)
  const battlesWon = useGameSelector(s => s.battlesWon ?? 0)
  const activeEvents = useGameSelector(s => s.activeEvents)
  const { buyPremiumShopItem, restockPremiumShop } = useGameActions()
  const { playSound } = useSound()

  let tier: 1 | 2 | 3 | null = null
  if (level >= 100 && towerRecord >= 60) tier = 3
  else if (level >= 70 && towerRecord >= 40) tier = 2
  else if (level >= 50) tier = 1

  // ── Locked state ────────────────────────────────────────
  if (tier === null) {
    return (
      <Card className="ornate-border">
        <CardContent className="py-12 flex flex-col items-center gap-4">
          <div className="size-20 rounded-2xl bg-gradient-to-br from-[#e2b154]/20 via-[#2a212e]/60 to-[#141724] border-2 border-[#c79a4b]/50 shadow-[0_0_24px_rgba(226,177,84,0.28)] flex items-center justify-center orb-float">
            <Lock className="size-8 text-[#e2b154]" />
          </div>
          <div className="text-center space-y-1">
            <h3 className="font-fantasy text-xl font-bold text-muted-foreground">Cửa Hàng Huyền Bảo</h3>
            <p className="text-sm text-muted-foreground max-w-xs">
              Cửa hàng bí ẩn chỉ bán trang bị cực phẩm. Đạt đủ điều kiện để mở khóa.
            </p>
          </div>
          <div className="w-full max-w-sm space-y-2 text-sm">
            {[
              { req: "Cấp 50", met: level >= 50, cur: level, max: 50, info: "60% Legend · 30% Mythic · 10% Transcendent" },
              { req: "Cấp 70 + Tầng 40", met: level >= 70 && towerRecord >= 40, cur: Math.min(level, 70), max: 70, info: "60% Mythic · 35% Transcendent · 5% Divine" },
              { req: "Cấp 100 + Tầng 60", met: level >= 100 && towerRecord >= 60, cur: Math.min(level, 100), max: 100, info: "65% Transcendent · 34% Divine · 1% Primordial" },
            ].map(({ req, met, info }) => (
              <div key={req} className={cn(
                "flex flex-col gap-0.5 px-3 py-2 rounded-lg border text-xs",
                met ? "border-green-500/50 bg-green-500/10 text-green-400" : "border-border bg-card/40 text-muted-foreground"
              )}>
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{met ? "✅" : "🔒"} {req}</span>
                  <span className={met ? "text-green-400" : "text-muted-foreground"}>{met ? "Đạt" : `${level}/${req.includes("50") ? 50 : req.includes("70") ? 70 : 100}`}</span>
                </div>
                <span className="text-muted-foreground italic">{info}</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    )
  }

  const stock = premiumShopStock
  const battlesToRestock = BATTLES_PER_DAY - (battlesWon % BATTLES_PER_DAY)
  const dayNumber = stock?.dayNumber ?? 1

  const tierConfig = {
    1: { label: "Cấp 1 · Huyền Thoại", desc: "60% Legend · 30% Mythic · 10% Transcendent", border: "border-yellow-500/60", text: "text-yellow-400", glow: "from-yellow-500/15 to-orange-500/10", next: level < 70 || towerRecord < 40 ? `Cấp 2: Cần Lv70 + Tầng 40 (hiện: Lv${level}, T${towerRecord})` : null },
    2: { label: "Cấp 2 · Thần Thoại", desc: "60% Mythic · 35% Transcendent · 5% Divine", border: "border-purple-400/60", text: "text-purple-300", glow: "from-purple-500/15 to-pink-500/10", next: level < 100 || towerRecord < 60 ? `Cấp 3: Cần Lv100 + Tầng 60 (hiện: Lv${level}, T${towerRecord})` : null },
    3: { label: "Cấp 3 · Nguyên Thủy", desc: "65% Transcendent · 34% Divine · 1% Primordial", border: "border-cyan-400/60", text: "text-cyan-300", glow: "from-cyan-500/15 to-blue-500/10", next: null },
  }[tier]

  return (
    <Card className={cn("ornate-border border-2", tierConfig.border)}>
      <CardHeader className="pb-2">
        <div className={cn("rounded-xl p-3 bg-gradient-to-r mb-1", tierConfig.glow)}>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <CardTitle className={cn("font-fantasy flex items-center gap-2 text-base", tierConfig.text)}>
              <Sparkles className="size-5" />
              Cửa Hàng Huyền Bảo
              <span className="text-xs font-normal opacity-80 border border-current/40 px-2 py-0.5 rounded">
                {tierConfig.label}
              </span>
            </CardTitle>
            <div className="text-xs text-muted-foreground bg-card/60 px-2 py-1 rounded border border-border">
              📅 Ngày {dayNumber} · Restock sau <span className={cn("font-bold", tierConfig.text)}>{battlesToRestock}</span> trận
            </div>
          </div>
          <p className="text-xs text-muted-foreground mt-1">{tierConfig.desc}</p>
        </div>
        {tierConfig.next && (
          <p className="text-[11px] text-muted-foreground italic px-1">🔒 {tierConfig.next}</p>
        )}
      </CardHeader>
      <CardContent>
        {!stock ? (
          <div className="py-8 text-center text-muted-foreground text-sm">Đang tải...</div>
        ) : (
          <div className="grid grid-cols-1 min-[520px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
            {stock.items.map((si, idx) => (
              <ShopItemCard
                key={`premium-${si.itemId}-${idx}`}
                stockItem={si}
                gold={gold}
                onBuy={() => {
                  playSound("buy")
                  setTimeout(() => playSound("coin"), 85)
                  buyPremiumShopItem(idx)
                }}
              />
            ))}
            {stock.items.length === 0 && (
              <p className="col-span-4 text-center text-muted-foreground py-8 text-sm">
                Hết hàng — nhấn làm mới để lấy hàng mới.
              </p>
            )}
          </div>
        )}
        <div className="mt-4 flex justify-end">
          <Button
            variant="outline"
            size="sm"
            className={cn("font-fantasy gap-1.5 border", tierConfig.border, tierConfig.text)}
            onClick={() => {
              playSound("ui_click")
              restockPremiumShop()
            }}
          >
            <Sparkles className="size-3.5" />
            Làm Mới Huyền Bảo
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
