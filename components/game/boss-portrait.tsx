"use client"

import { useState } from "react"
import { cn } from "@/lib/utils"
import { Flame, Snowflake, Zap, Skull, Sparkles, Crown, Shield, Biohazard } from "lucide-react"

interface BossVisualProps {
  name: string
  element: string
  rarity: string
  spawnSize?: 1 | 2
  auraColor?: string
  phaseNumber?: number
  isAttacking?: boolean
  isHit?: boolean
  className?: string
}

const ELEMENT_VISUAL: Record<
  string,
  {
    art: string
    ring: string
    glow: string
    tintOverlay: string
    Icon: React.ElementType
    label: string
    sigilColor: string
  }
> = {
  fire: {
    art: "/images/boss_infernal_dragon_1796708775459.jpg",
    ring: "border-orange-400/85",
    glow: "rgba(249, 115, 22, 0.58)",
    tintOverlay: "from-orange-600/20 via-transparent to-red-950/75",
    Icon: Flame,
    label: "Hỏa Ngục",
    sigilColor: "#fb923c",
  },
  ice: {
    art: "/images/boss_frost_lich_1796713256391.jpg",
    ring: "border-cyan-300/85",
    glow: "rgba(34, 211, 238, 0.60)",
    tintOverlay: "from-cyan-500/18 via-transparent to-slate-950/80",
    Icon: Snowflake,
    label: "Băng Giá",
    sigilColor: "#67e8f9",
  },
  lightning: {
    art: "/images/boss_storm_colossus_1796713257264.jpg",
    ring: "border-amber-300/85",
    glow: "rgba(251, 191, 36, 0.58)",
    tintOverlay: "from-sky-500/18 via-transparent to-slate-950/80",
    Icon: Zap,
    label: "Lôi Điện",
    sigilColor: "#fde047",
  },
  shadow: {
    art: "/images/boss_shadow_reaper_1796713256540.jpg",
    ring: "border-purple-400/85",
    glow: "rgba(168, 85, 247, 0.58)",
    tintOverlay: "from-purple-600/22 via-transparent to-black/85",
    Icon: Skull,
    label: "Bóng Tối",
    sigilColor: "#c084fc",
  },
  poison: {
    art: "/images/boss_venom_hydra_1796713257447.jpg",
    ring: "border-emerald-400/85",
    glow: "rgba(16, 185, 129, 0.56)",
    tintOverlay: "from-emerald-500/20 via-transparent to-emerald-950/85",
    Icon: Biohazard,
    label: "Độc Tố",
    sigilColor: "#34d399",
  },
  holy: {
    art: "/images/boss_astral_titan_1796708777707.jpg",
    ring: "border-yellow-200/90",
    glow: "rgba(253, 224, 71, 0.62)",
    tintOverlay: "from-amber-400/18 via-transparent to-indigo-950/80",
    Icon: Sparkles,
    label: "Thánh Quang",
    sigilColor: "#fef08a",
  },
  chaos: {
    art: "/images/boss_chaos_demon_1796713257197.jpg",
    ring: "border-rose-400/90",
    glow: "rgba(244, 63, 94, 0.64)",
    tintOverlay: "from-rose-600/24 via-transparent to-black/85",
    Icon: Flame,
    label: "Hỗn Mang",
    sigilColor: "#fb7185",
  },
}

function hashBossName(name: string): number {
  let h = 0
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) >>> 0
  }
  return h
}

export function BossPortrait({
  name,
  element,
  rarity,
  spawnSize = 1,
  auraColor,
  phaseNumber = 1,
  isAttacking = false,
  isHit = false,
  className,
}: BossVisualProps) {
  const [imgOk, setImgOk] = useState(true)
  const meta = ELEMENT_VISUAL[element] ?? ELEMENT_VISUAL.fire
  const Icon = meta.Icon
  const accentGlow = auraColor ? `${auraColor}90` : meta.glow
  const nameHash = hashBossName(name)
  const ringAngle = nameHash % 360

  return (
    <div
      className={cn(
        "relative shrink-0 rounded-2xl overflow-hidden border-2 bg-[#14121b] select-none boss-breathe",
        spawnSize === 2 ? "w-28 h-28 sm:w-36 sm:h-32" : "w-24 h-24 sm:w-28 sm:h-28",
        meta.ring,
        isAttacking && "attack-lunge-left",
        isHit && "hit-shake",
        className,
      )}
      style={{
        boxShadow: `0 0 28px -2px ${accentGlow}, inset 0 0 24px rgba(0, 0, 0, 0.65)`,
      }}
    >
      {/* Rotating arcane halo keyed to boss phase & identity */}
      <div
        aria-hidden
        className="absolute -inset-3 rounded-full border border-dashed opacity-40 pointer-events-none rune-spin"
        style={{
          borderColor: auraColor || meta.sigilColor,
          transform: `rotate(${ringAngle}deg)`,
        }}
      />

      {imgOk ? (
        <img
          src={meta.art}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgOk(false)}
          className="absolute inset-0 w-full h-full object-cover object-top transition-transform duration-500"
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#2d141c] to-[#14121b]">
          <Icon className="size-10 text-[#e2b154]" />
        </div>
      )}

      {/* Elemental atmosphere wash */}
      <div
        aria-hidden
        className={cn("absolute inset-0 bg-gradient-to-t pointer-events-none", meta.tintOverlay)}
      />

      {/* Dynamic phase/name crest SVG overlay */}
      <svg
        viewBox="0 0 100 100"
        aria-hidden
        className="absolute inset-0 w-full h-full pointer-events-none opacity-65"
      >
        <circle
          cx="50"
          cy="50"
          r="46"
          fill="none"
          stroke={auraColor || meta.sigilColor}
          strokeWidth="0.9"
          strokeDasharray={phaseNumber >= 3 ? "4 2" : phaseNumber === 2 ? "8 4" : "2 6"}
          opacity="0.55"
        />
        {phaseNumber >= 2 && (
          <path
            d="M36 12 L42 6 L50 11 L58 6 L64 12"
            fill="none"
            stroke={auraColor || meta.sigilColor}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {phaseNumber >= 3 && (
          <>
            <path d="M10 35 L18 42 L12 52" fill="none" stroke={auraColor || meta.sigilColor} strokeWidth="1.6" />
            <path d="M90 35 L82 42 L88 52" fill="none" stroke={auraColor || meta.sigilColor} strokeWidth="1.6" />
          </>
        )}
      </svg>

      {/* Top element / phase emblem */}
      <div className="absolute top-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1 z-10 pointer-events-none">
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#10131e]/85 border border-[#c79a4b]/35 text-[9px] font-bold text-[#f5eedc]">
          <Icon className="size-2.5" style={{ color: meta.sigilColor }} />
          {meta.label}
        </span>
        {phaseNumber > 1 && (
          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#8b2824]/90 border border-[#e0715b]/50 text-[9px] font-bold text-[#f8f1e0]">
            <Crown className="size-2.5" /> P{phaseNumber}
          </span>
        )}
      </div>

      {/* Bottom rarity label */}
      <div className="absolute bottom-1.5 inset-x-1.5 flex items-center justify-between z-10 pointer-events-none">
        <span className="text-[9px] font-fantasy font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#10131e]/85 text-[#e8cf97] border border-[#c79a4b]/35">
          {rarity}
        </span>
        {spawnSize === 2 && (
          <span className="inline-flex items-center gap-0.5 text-[8px] font-bold px-1.5 py-0.5 rounded bg-[#3b151a]/90 text-[#f3b6ad] border border-[#e05d4e]/45">
            <Shield className="size-2.5" /> Boss Lớn
          </span>
        )}
      </div>
    </div>
  )
}
