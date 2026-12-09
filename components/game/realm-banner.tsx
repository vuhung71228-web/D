"use client"

import { useState } from "react"
import { cn } from "@/lib/utils"
import { INDIE_ART, IndieCornerOrnaments } from "./indie-art"

export type RealmTheme =
  | "battle"
  | "heroes"
  | "recruit"
  | "shop"
  | "inventory"
  | "raid"
  | "tower"
  | "quests"
  | "blessings"
  | "events"
  | "stats"
  | "skilltree"
  | "codex"
  | "battlelog"
  | "community"

export const REALM_META: Record<
  RealmTheme,
  {
    banner: string
    badge: string
    accentBorder: string
    eyebrowColor: string
    tone: "brass" | "crimson" | "jade" | "azure"
    gradientFallback: string
  }
> = {
  battle: {
    banner: INDIE_ART.worldMap,
    badge: "Bản Đồ Chiến Dịch",
    accentBorder: "border-[#e2b154]/45",
    eyebrowColor: "text-[#f8de7e]",
    tone: "brass",
    gradientFallback: "linear-gradient(135deg, #1b1f31 0%, #24212e 55%, #191620 100%)",
  },
  heroes: {
    banner: "/images/sanctuary_heroes_banner_1796707227317.jpg",
    badge: "Thánh Đường Anh Hùng",
    accentBorder: "border-[#6eb5eb]/45",
    eyebrowColor: "text-[#9cd0f5]",
    tone: "azure",
    gradientFallback: "linear-gradient(135deg, #162033 0%, #19293e 55%, #131826 100%)",
  },
  recruit: {
    banner: INDIE_ART.tavernAltar,
    badge: "Lữ Quán & Tế Đàn Ánh Sao",
    accentBorder: "border-[#df82d9]/45",
    eyebrowColor: "text-[#f0b4ec]",
    tone: "brass",
    gradientFallback: "linear-gradient(135deg, #211932 0%, #2a1d39 55%, #161829 100%)",
  },
  shop: {
    banner: INDIE_ART.forgeVault,
    badge: "Lò Rèn & Chợ Hoàng Gia",
    accentBorder: "border-[#e2b154]/50",
    eyebrowColor: "text-[#f8de7e]",
    tone: "brass",
    gradientFallback: "linear-gradient(135deg, #251c17 0%, #1e2130 60%, #151b22 100%)",
  },
  inventory: {
    banner: INDIE_ART.forgeVault,
    badge: "Kho Báu & Cổ Vật",
    accentBorder: "border-[#6ec89a]/45",
    eyebrowColor: "text-[#9ae0bc]",
    tone: "jade",
    gradientFallback: "linear-gradient(135deg, #142423 0%, #172330 55%, #141926 100%)",
  },
  raid: {
    banner: INDIE_ART.spireCitadel,
    badge: "Pháo Đài Hắc Ám",
    accentBorder: "border-[#e05d4e]/50",
    eyebrowColor: "text-[#f49b8f]",
    tone: "crimson",
    gradientFallback: "linear-gradient(135deg, #28131b 0%, #241628 55%, #141624 100%)",
  },
  tower: {
    banner: INDIE_ART.spireCitadel,
    badge: "Tháp Vô Tận",
    accentBorder: "border-[#be8ef0]/50",
    eyebrowColor: "text-[#d9bdf6]",
    tone: "azure",
    gradientFallback: "linear-gradient(135deg, #1b1734 0%, #221b3d 55%, #141727 100%)",
  },
  quests: {
    banner: INDIE_ART.guildStudy,
    badge: "Bảng Ủy Thác Bang Hội",
    accentBorder: "border-[#e2b154]/45",
    eyebrowColor: "text-[#f8de7e]",
    tone: "brass",
    gradientFallback: "linear-gradient(135deg, #211f1a 0%, #182233 60%, #141c24 100%)",
  },
  blessings: {
    banner: INDIE_ART.tavernAltar,
    badge: "Khế Ước & Thánh Phúc",
    accentBorder: "border-[#6ec89a]/45",
    eyebrowColor: "text-[#9ae0bc]",
    tone: "jade",
    gradientFallback: "linear-gradient(135deg, #142228 0%, #192135 60%, #1e182e 100%)",
  },
  events: {
    banner: INDIE_ART.guildStudy,
    badge: "Biên Niên Sự Kiện",
    accentBorder: "border-[#f0be59]/45",
    eyebrowColor: "text-[#f8de7e]",
    tone: "brass",
    gradientFallback: "linear-gradient(135deg, #261a15 0%, #1d2034 60%, #141b29 100%)",
  },
  stats: {
    banner: INDIE_ART.guildStudy,
    badge: "Thư Phòng Chỉ Huy",
    accentBorder: "border-[#6eb5eb]/45",
    eyebrowColor: "text-[#9cd0f5]",
    tone: "azure",
    gradientFallback: "linear-gradient(135deg, #152035 0%, #19263e 55%, #131826 100%)",
  },
  skilltree: {
    banner: INDIE_ART.worldMap,
    badge: "Tinh Bàn Thiên Phú",
    accentBorder: "border-[#6ec89a]/45",
    eyebrowColor: "text-[#9ae0bc]",
    tone: "jade",
    gradientFallback: "linear-gradient(135deg, #132522 0%, #172338 55%, #1b1a30 100%)",
  },
  codex: {
    banner: INDIE_ART.guildStudy,
    badge: "Bách Khoa Toàn Thư",
    accentBorder: "border-[#e2b154]/45",
    eyebrowColor: "text-[#f8de7e]",
    tone: "brass",
    gradientFallback: "linear-gradient(135deg, #1d1b2c 0%, #172336 55%, #231b15 100%)",
  },
  battlelog: {
    banner: INDIE_ART.combatBridge,
    badge: "Biên Niên Sử Chiến Trận",
    accentBorder: "border-[#e05d4e]/45",
    eyebrowColor: "text-[#f49b8f]",
    tone: "crimson",
    gradientFallback: "linear-gradient(135deg, #24151e 0%, #1a2134 60%, #131724 100%)",
  },
  community: {
    banner: INDIE_ART.tavernAltar,
    badge: "Hội Quán Lữ Khách",
    accentBorder: "border-[#6eb5eb]/45",
    eyebrowColor: "text-[#9cd0f5]",
    tone: "brass",
    gradientFallback: "linear-gradient(135deg, #171d32 0%, #1d253d 55%, #14212d 100%)",
  },
}

interface RealmBannerProps {
  theme: RealmTheme
  title: string
  subtitle: string
  icon?: React.ReactNode
  right?: React.ReactNode
  children?: React.ReactNode
  compact?: boolean
  className?: string
}

export function RealmBanner({
  theme,
  title,
  subtitle,
  icon,
  right,
  children,
  compact = false,
  className,
}: RealmBannerProps) {
  const meta = REALM_META[theme]
  const [imgOk, setImgOk] = useState(true)

  return (
    <section
      className={cn(
        "realm-banner-root relative overflow-hidden rounded-xl border transition-shadow shrink-0",
        meta.accentBorder,
        compact ? "min-h-[48px] sm:min-h-[54px]" : "min-h-[86px] sm:min-h-[104px]",
        className,
      )}
      style={{
        background: meta.gradientFallback,
        boxShadow: "0 12px 26px -12px rgba(4,5,10,0.72), inset 0 1px 0 rgba(248,238,214,0.12)",
      }}
    >
      {imgOk && (
        <img
          src={meta.banner}
          alt={title}
          referrerPolicy="no-referrer"
          onError={() => setImgOk(false)}
          className="absolute inset-0 w-full h-full object-cover object-center opacity-75 pointer-events-none select-none"
        />
      )}

      {/* Painterly contrast scrim so typography always meets AA readability */}
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "linear-gradient(96deg, rgba(16, 19, 30, 0.94) 0%, rgba(18, 22, 34, 0.80) 52%, rgba(16, 19, 30, 0.44) 100%)",
        }}
      />
      <div
        aria-hidden
        className="absolute inset-x-0 bottom-0 h-1/2 pointer-events-none"
        style={{
          background: "linear-gradient(0deg, rgba(16, 19, 30, 0.85) 0%, transparent 100%)",
        }}
      />

      <IndieCornerOrnaments tone={meta.tone} />

      <div className={cn("realm-banner-inner relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-2", compact ? "px-3 py-1.5 sm:px-3.5 sm:py-2" : "px-3.5 py-2.5 sm:px-5")}>
        <div className="min-w-0 flex-1">
          <div className={cn("realm-banner-eyebrow flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.18em] mb-0.5", meta.eyebrowColor)}>
            {icon && <span className="shrink-0 opacity-90">{icon}</span>}
            <span className="truncate">{meta.badge}</span>
          </div>
          <h2 className={cn("font-fantasy font-extrabold tracking-tight text-[#faf3e2] drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)] truncate", compact ? "text-sm sm:text-base lg:text-lg" : "text-base sm:text-xl")}>
            {title}
          </h2>
          <p className={cn("realm-banner-subtitle text-[#d7cfc0] truncate", compact ? "text-[11px]" : "text-xs sm:text-sm mt-0.5")}>
            {subtitle}
          </p>
        </div>

        {right && <div className="shrink-0 relative z-10 max-w-full">{right}</div>}
      </div>

      {children && (
        <div className="relative z-10 px-3 pb-2 sm:px-4">
          {children}
        </div>
      )}
    </section>
  )
}
