"use client"

import { useState } from "react"
import { useGameSelector, useGameActions } from "@/lib/game/state/store"
import { ITEMS_BY_ID } from "@/lib/game/data/items"
import {
  RARITY_BG_CLASS,
  RARITY_LABEL,
  RARITY_TEXT_CLASS,
} from "@/lib/game/data/rarity"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { RealmBanner } from "@/components/game/realm-banner"
import { ItemArtwork } from "@/components/game/item-artwork"
import { IndieEmptyVignette } from "@/components/game/indie-art"
import { cn } from "@/lib/utils"
import { useSound } from "@/hooks/use-sound"
import { Backpack, Coins, Sparkles } from "lucide-react"

const LUCK_POTION_IDS = new Set(["p_luck_small", "p_luck_medium", "p_luck_large"])
const LUCK_POTION_TIER: Record<string, 1 | 2 | 3> = {
  p_luck_small: 1,
  p_luck_medium: 2,
  p_luck_large: 3,
}

export function InventoryTab() {
  const inventory = useGameSelector(s => s.inventory)
  const luckBuff = useGameSelector(s => s.luckBuff)
  const { sellItem, useLuckPotion } = useGameActions()
  const { playSound } = useSound()
  const [filterKind, setFilterKind] = useState<"all" | "equip" | "potion" | "artifact">("all")

  const totalUnits = inventory.reduce((s, i) => s + i.quantity, 0)

  const headerBanner = (
    <RealmBanner
      theme="inventory"
      compact
      title="Kho Báu & Cổ Vật"
      subtitle="Quản lý thần khí, thuốc hồi phục, dược phẩm may mắn và cổ vật."
      icon={<Backpack className="size-3.5" />}
      right={
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-[#c79a4b]/35 bg-[#141724]/90 p-0.5">
            {([
              ["all", "Tất Cả"],
              ["equip", "Trang Bị"],
              ["potion", "Thuốc"],
              ["artifact", "Cổ Vật"],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterKind(key)}
                className={cn(
                  "px-2.5 py-1 rounded-md text-xs font-fantasy font-bold transition-colors cursor-pointer",
                  filterKind === key
                    ? "bg-[#6ec89a]/20 text-[#96e0b7] border border-[#6ec89a]/45"
                    : "text-[#cfc7b8] hover:text-[#f8f1e0]",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="rounded-lg border border-[#6ec89a]/40 bg-[#6ec89a]/15 px-2.5 py-1 font-mono text-xs font-extrabold text-[#96e0b7]">
            {inventory.length} loại · {totalUnits} món
          </span>
        </div>
      }
    />
  )

  if (inventory.length === 0) {
    return (
      <div className="tab-workspace">
        {headerBanner}
        <div className="flex-1 flex items-center justify-center">
          <IndieEmptyVignette
            variant="chest"
            title="Kho Báu Đang Trống"
            subtitle="Hãy ghé Chợ Hoàng Gia mua trang bị hoặc khai quật cổ vật để lấp đầy rương châu báu."
          />
        </div>
      </div>
    )
  }

  // Group by kind with active filter
  const groups: Record<string, typeof inventory> = {}
  for (const inv of inventory) {
    const it = ITEMS_BY_ID[inv.itemId]
    if (!it) continue
    if (filterKind !== "all" && it.kind !== filterKind) continue
    const key =
      it.kind === "equip"
        ? `Trang Bị · ${it.slot === "weapon" ? "Vũ Khí" : it.slot === "armor" ? "Giáp" : "Trang Sức"}`
        : it.kind === "potion"
        ? "Bình Thuốc"
        : it.kind === "artifact"
        ? "Cổ Vật"
        : "Vật Liệu"
    groups[key] = groups[key] || []
    groups[key].push(inv)
  }

  return (
    <div className="tab-workspace">
      {headerBanner}

      {luckBuff && (
        <div className="rounded-xl border border-amber-400/60 bg-gradient-to-r from-amber-500/20 via-yellow-500/10 to-transparent px-3.5 py-2 flex items-center gap-3 shrink-0">
          <Sparkles className="size-4 text-amber-300 shrink-0" />
          <p className="font-fantasy font-bold text-xs text-amber-200">
            ✨ May Mắn đang hoạt động! +{[0, 25, 50, 75][luckBuff.tier]}% · còn{" "}
            <span className="text-amber-300">{luckBuff.rollsLeft}</span> lần roll
          </p>
        </div>
      )}

      <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto pr-0.5 space-y-3">
        {Object.entries(groups).length === 0 ? (
          <IndieEmptyVignette
            variant="chest"
            title="Không Có Vật Phẩm Phù Hợp"
            subtitle="Chưa có món đồ nào thuộc nhóm phân loại bạn đang chọn."
          />
        ) : (
          Object.entries(groups).map(([group, items]) => (
            <Card key={group} className="ornate-border border-[#c79a4b]/30">
              <CardHeader className="py-2.5 px-3.5 border-b border-[#c79a4b]/20">
                <CardTitle className="font-fantasy text-sm text-[#e8cf97] flex items-center gap-2">
                  <Backpack className="size-4 text-[#e2b154] shrink-0" />
                  {group}
                  <span className="text-xs font-mono text-[#6ec89a]">({items.length})</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="p-2.5 sm:p-3">
                <div className="grid grid-cols-1 min-[520px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                  {items.map((inv) => {
                    const it = ITEMS_BY_ID[inv.itemId]
                    const isLuckPotion = LUCK_POTION_IDS.has(inv.itemId)
                    const tier = LUCK_POTION_TIER[inv.itemId]
                    return (
                      <div
                        key={inv.uid}
                        className={cn(
                          "rounded-xl border-2 p-3 bg-[#151824]/90 transition-transform hover:-translate-y-0.5 flex flex-col justify-between",
                          RARITY_BG_CLASS[it.rarity],
                        )}
                      >
                        <div>
                          <div className="flex items-start gap-2.5">
                            <ItemArtwork item={it} size="md" />
                            <div className="flex-1 min-w-0">
                              <h4
                                className={cn(
                                  "font-fantasy font-bold text-sm leading-tight truncate",
                                  RARITY_TEXT_CLASS[it.rarity],
                                )}
                              >
                                {isLuckPotion && "✨ "}{it.name}
                              </h4>
                              <p className="text-[10px] uppercase tracking-wider text-[#cfc7b8]/80 mt-0.5">
                                {RARITY_LABEL[it.rarity]} · ×{inv.quantity}
                              </p>
                              <p className="text-[11px] text-[#d7cfc0]/85 mt-1 line-clamp-2 leading-snug">
                                {it.description}
                              </p>
                            </div>
                          </div>
                          {(it.stats || it.statMult) && (
                            <div className="mt-2 rounded-lg border border-[#c79a4b]/20 bg-[#111420]/70 px-2 py-1.5 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] font-mono">
                              {it.stats && Object.entries(it.stats).map(([k, v]) => {
                                const isPct = ["crit","critDmg","acc","eva","lifesteal"].includes(k)
                                const STAT_LBL: Record<string, string> = { hp:"HP", atk:"ATK", mag:"MAG", def:"DEF", res:"RES", spd:"TỐC", crit:"CRIT", critDmg:"CRIT DMG", acc:"ACC", eva:"TRÁNH", lifesteal:"HÚT MÁU" }
                                return (
                                  <span key={k} className="text-[#a8d0ee]">
                                    {(v as number) >= 0 ? "+" : ""}{v as number}{isPct ? "%" : ""} {STAT_LBL[k] ?? k.toUpperCase()}
                                  </span>
                                )
                              })}
                              {it.statMult && Object.entries(it.statMult).map(([k, v]) => {
                                const STAT_LBL: Record<string, string> = { hp:"HP", atk:"ATK", mag:"MAG", def:"DEF", res:"RES", spd:"TỐC", crit:"CRIT", critDmg:"CRIT DMG", acc:"ACC", eva:"TRÁNH", lifesteal:"HÚT MÁU" }
                                return (
                                  <span key={"pct-"+k} className="text-[#d8c8f5]">
                                    +{Math.round((v as number)*100)}% {STAT_LBL[k] ?? k.toUpperCase()} gốc
                                  </span>
                                )
                              })}
                            </div>
                          )}
                        </div>
                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1 text-amber-300 font-bold text-xs">
                            <Coins className="size-3.5" />
                            <span className="font-mono">
                              {Math.round(it.basePrice * 0.4)}
                            </span>
                            <span className="text-slate-400">/cái</span>
                          </div>
                          <div className="flex gap-1.5">
                            {isLuckPotion && (
                              <Button
                                size="sm"
                                className="btn-gold text-xs px-2.5 h-7"
                                onClick={() => {
                                  playSound("buff")
                                  useLuckPotion(inv.uid, tier)
                                }}
                              >
                                <Sparkles className="size-3 mr-1" />
                                Dùng
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 px-2.5 text-xs border-emerald-400/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                              onClick={() => {
                                playSound("coin")
                                sellItem(inv.uid)
                              }}
                            >
                              Bán
                            </Button>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  )
}
