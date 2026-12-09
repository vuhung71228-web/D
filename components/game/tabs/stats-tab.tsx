"use client"

import { useGameSelector, useGameActions } from "@/lib/game/state/store"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { RealmBanner } from "@/components/game/realm-banner"
import { IndieSceneCard, IndieCornerOrnaments } from "@/components/game/indie-art"
import { cn } from "@/lib/utils"
import { Sparkles, Plus, Brain, Sword, Shield, Heart, RotateCcw, GitBranch } from "lucide-react"

export function StatsTab() {
  const playerStats = useGameSelector(s => s.playerStats)
  const statPoints = useGameSelector(s => s.statPoints)
  const skillPoints = useGameSelector(s => s.skillPoints)
  const gold = useGameSelector(s => s.gold)
  const gems = useGameSelector(s => s.gems)
  const { dispatch, resetPlayerStats } = useGameActions()
  const ps = playerStats

  const STATS: {
    key: keyof typeof ps
    label: string
    color: string
    boxCls: string
    perPoint: number
    pctMode: boolean
    icon: React.ReactNode
  }[] = [
    { key: "attackBonus", label: "Sức Mạnh (ATK)", color: "text-[#e0715b]", boxCls: "border-[#e0715b]/35 bg-[#1b1520]", perPoint: 4, pctMode: true, icon: <Sword className="size-4" /> },
    { key: "magicBonus", label: "Trí Tuệ (MAG)", color: "text-purple-300", boxCls: "border-purple-400/35 bg-[#191628]", perPoint: 5, pctMode: true, icon: <Brain className="size-4" /> },
    { key: "defenseBonus", label: "Phòng Thủ (DEF)", color: "text-[#7ab6e8]", boxCls: "border-[#7ab6e8]/35 bg-[#141a28]", perPoint: 4, pctMode: true, icon: <Shield className="size-4" /> },
    { key: "hpBonus", label: "Sinh Lực (HP)", color: "text-[#6ec89a]", boxCls: "border-[#6ec89a]/35 bg-[#131e1c]", perPoint: 30, pctMode: true, icon: <Heart className="size-4" /> },
    { key: "speedBonus", label: "Nhanh Nhẹn (SPD)", color: "text-[#7ab6e8]", boxCls: "border-[#7ab6e8]/35 bg-[#141926]", perPoint: 2, pctMode: false, icon: <Sparkles className="size-4" /> },
    { key: "critBonus", label: "Chí Mạng (CRIT)", color: "text-[#e2b154]", boxCls: "border-[#e2b154]/35 bg-[#1d1a16]", perPoint: 1, pctMode: false, icon: <Sparkles className="size-4" /> },
  ]

  return (
    <div className="tab-workspace">
      <RealmBanner
        theme="stats"
        compact
        title="Hồ Sơ Chỉ Huy"
        subtitle="Phân bổ điểm tiềm năng tăng cường sức mạnh cho toàn bộ anh hùng trong đội hình."
        icon={<Sparkles className="size-4" />}
        right={
          <div className="flex flex-wrap items-center gap-2 text-xs rounded-lg border border-[#c79a4b]/35 bg-[#151824]/90 px-3 py-1.5 tabular-nums">
            <span className="text-[#e2b154] font-semibold">Chỉ số: {statPoints}</span>
            <span className="text-[#c79a4b]/45" aria-hidden>·</span>
            <span className="text-[#6ec89a] font-semibold">Kỹ năng: {skillPoints}</span>
          </div>
        }
      />

      {/* Horizontal Commander's Study */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 lg:flex-1 lg:min-h-0 lg:overflow-y-auto pr-0.5">
        {/* Left: Commander Ledger & Stat Allocation */}
        <Card className="md:col-span-7 indie-parchment-panel relative border-[#c79a4b]/40 flex flex-col">
          <IndieCornerOrnaments tone="brass" />
          <CardHeader className="py-3 px-4 border-b border-[#c79a4b]/20">
            <CardTitle className="font-display text-sm sm:text-base flex items-center justify-between text-[#f8f1e0]">
              <span>Sổ Tay Chỉ Huy</span>
              <span className="text-xs font-mono text-[#e2b154] tabular-nums">Khả dụng: {statPoints} điểm</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-3">
            <div className="grid sm:grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-[#e2b154]/45 bg-[#1b1926] p-3 flex items-center justify-between">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-[#e2b154] font-bold">Điểm khả dụng</p>
                  <p className="text-[10px] text-[#c7c0b2]">Lên cấp +3 chỉ số · +1 kỹ năng</p>
                </div>
                <p className="font-display text-3xl font-extrabold text-[#f8f1e0] tabular-nums">{statPoints}</p>
              </div>
              <div className="rounded-xl border border-[#c79a4b]/35 bg-[#161824] p-3 flex flex-col justify-between gap-1.5">
                <div className="flex items-center justify-between text-[11px] text-[#d7cfc0]">
                  <span className="text-[10px] uppercase tracking-wider text-[#e2b154] font-bold">Tẩy Điểm Chỉ Số</span>
                  <span className="tabular-nums">
                    <span className="text-[#e2b154] font-bold">10,000🪙</span> · <span className="text-[#7ab6e8] font-bold">1,000💎</span>
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full h-7 text-xs border-[#c79a4b]/50 bg-[#1c1f2e] text-[#f4ecd8] hover:bg-[#c79a4b]/20"
                  disabled={gold < 10000 || gems < 1000}
                  onClick={resetPlayerStats}
                >
                  <RotateCcw className="size-3 mr-1.5 text-[#e2b154]" />
                  Reset Điểm Chỉ Số
                </Button>
                {(gold < 10000 || gems < 1000) && (
                  <p className="text-[10px] text-[#e0715b] tabular-nums">
                    {gold < 10000 ? `Thiếu ${(10000 - gold).toLocaleString()}🪙` : ""}
                    {gold < 10000 && gems < 1000 ? " · " : ""}
                    {gems < 1000 ? `Thiếu ${(1000 - gems).toLocaleString()}💎` : ""}
                  </p>
                )}
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-2">
              {STATS.map((s) => (
                <div key={s.key} className={cn("flex items-center justify-between rounded-xl border p-2.5", s.boxCls)}>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={s.color}>{s.icon}</span>
                    <div className="min-w-0">
                      <p className={cn("text-xs font-display font-bold truncate", s.color)}>{s.label}</p>
                      <p className="text-[10px] text-[#c7c0b2] tabular-nums">
                        {s.pctMode
                          ? `+2%/điểm · Đã nâng: ${ps[s.key] / s.perPoint}`
                          : `+${s.perPoint}/điểm · Hiện: +${ps[s.key]}`}
                      </p>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    className={statPoints > 0 ? "btn-gold h-7 px-2.5 shrink-0" : "h-7 px-2.5 shrink-0"}
                    disabled={statPoints <= 0}
                    onClick={() => dispatch({ type: "INC_STAT", key: s.key })}
                    aria-label={`Tăng ${s.label}`}
                  >
                    <Plus className="size-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Right: Guild Study Diorama & Star Chart Guide */}
        <div className="md:col-span-5 flex flex-col gap-2.5">
          <IndieSceneCard
            art="guildStudy"
            tone="jade"
            eyebrow="Thư Phòng Thiên Phú"
            title={`${skillPoints} Điểm Kỹ Năng`}
            subtitle="Nhận +1 điểm kỹ năng mỗi khi Chỉ Huy thăng cấp · Phân bổ tại Tinh Bàn Thiên Phú."
            heightClass="min-h-[120px]"
            rightSlot={
              <div className="size-12 rounded-xl border border-[#6ec89a]/45 bg-[#12191c]/90 flex items-center justify-center">
                <GitBranch className="size-5 text-[#6ec89a]" />
              </div>
            }
          />

          <div className="indie-parchment-panel relative rounded-xl border border-[#c79a4b]/30 p-3.5 space-y-2 flex-1">
            <IndieCornerOrnaments tone="jade" />
            <p className="text-xs font-display font-bold text-[#e2b154] uppercase tracking-wider">
              Hướng Dẫn Tinh Bàn Thiên Phú
            </p>
            <div className="space-y-1.5 text-[11px] text-[#d7cfc0] leading-snug">
              <p>🔹 Vào tab <span className="text-[#6ec89a] font-bold">Cây Kỹ Năng</span> để phân bổ điểm theo chòm sao.</p>
              <p>🔹 Mỗi nút thiên phú yêu cầu nút liền trước đã được khai mở.</p>
              <p>🔹 Nút <span className="text-[#e2b154] font-bold">KEYSTONE</span> mang hiệu ứng đặc biệt tối thượng.</p>
              <p>🔹 Nút <span className="text-[#7ab6e8] font-bold">NOTABLE</span> mở lối dẫn tới các tinh tú cao cấp.</p>
              <p>🔹 Nút <span className="text-amber-300 font-bold">Hỗn Hợp</span> kết hợp 2 nhánh, đòi hỏi điều kiện từ hai phía.</p>
              <p>🔹 Nút <span className="text-purple-300 font-bold">Siêu Việt</span> ở tâm tinh bàn cần cả 4 nút Hỗn Hợp.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
