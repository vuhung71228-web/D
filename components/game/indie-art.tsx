"use client"

import React from "react"
import indieWorldMap from "@/src/assets/images/indie_world_map_1796777111433.jpg"
import indieCombatBridge from "@/src/assets/images/indie_combat_bridge_1796777110717.jpg"
import indieTavernAltar from "@/src/assets/images/indie_tavern_altar_1796777112197.jpg"
import indieGuildStudy from "@/src/assets/images/indie_guild_study_1796777112528.jpg"
import indieForgeVault from "@/src/assets/images/indie_forge_vault_1796777112546.jpg"
import indieSpireCitadel from "@/src/assets/images/indie_spire_citadel_1796777113026.jpg"

export const INDIE_ART = {
  worldMap: indieWorldMap.src,
  combatBridge: indieCombatBridge.src,
  tavernAltar: indieTavernAltar.src,
  guildStudy: indieGuildStudy.src,
  forgeVault: indieForgeVault.src,
  spireCitadel: indieSpireCitadel.src,
} as const

export type IndieArtKey = keyof typeof INDIE_ART

/**
 * Hand-drawn ink flourish divider with central diamond compass seal
 */
export function IndieFlourishDivider({
  label,
  className = "",
}: {
  label?: string
  className?: string
}) {
  return (
    <div className={`flex items-center gap-3 select-none ${className}`}>
      <div className="h-[1px] flex-1 bg-gradient-to-r from-transparent via-[#c79a4b]/50 to-[#c79a4b]/80" />
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        className="shrink-0 text-[#e2b154]"
        aria-hidden="true"
      >
        <path
          d="M8 1.5L10.2 5.8L14.5 8L10.2 10.2L8 14.5L5.8 10.2L1.5 8L5.8 5.8L8 1.5Z"
          stroke="currentColor"
          strokeWidth="1.2"
          fill="currentColor"
          fillOpacity="0.18"
        />
        <circle cx="8" cy="8" r="1.5" fill="currentColor" />
      </svg>
      {label ? (
        <span className="font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-[#e8cf97] whitespace-nowrap shrink-0">
          {label}
        </span>
      ) : null}
      {label ? (
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          className="shrink-0 text-[#e2b154]"
          aria-hidden="true"
        >
          <path
            d="M8 1.5L10.2 5.8L14.5 8L10.2 10.2L8 14.5L5.8 10.2L1.5 8L5.8 5.8L8 1.5Z"
            stroke="currentColor"
            strokeWidth="1.2"
            fill="currentColor"
            fillOpacity="0.18"
          />
          <circle cx="8" cy="8" r="1.5" fill="currentColor" />
        </svg>
      ) : null}
      <div className="h-[1px] flex-1 bg-gradient-to-l from-transparent via-[#c79a4b]/50 to-[#c79a4b]/80" />
    </div>
  )
}

/**
 * Hand-drawn brass corner brackets for illustrated storybook frames
 */
export function IndieCornerOrnaments({
  tone = "brass",
}: {
  tone?: "brass" | "crimson" | "jade" | "azure"
}) {
  const stroke =
    tone === "crimson"
      ? "#e0715b"
      : tone === "jade"
        ? "#6ec89a"
        : tone === "azure"
          ? "#7ab6e8"
          : "#e2b154"

  return (
    <>
      <svg
        width="18"
        height="18"
        viewBox="0 0 18 18"
        fill="none"
        className="pointer-events-none absolute top-1.5 left-1.5 z-10 opacity-75"
        aria-hidden="true"
      >
        <path
          d="M1 12V3.5C1 2.12 2.12 1 3.5 1H12"
          stroke={stroke}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <circle cx="3.8" cy="3.8" r="1.2" fill={stroke} />
      </svg>
      <svg
        width="18"
        height="18"
        viewBox="0 0 18 18"
        fill="none"
        className="pointer-events-none absolute top-1.5 right-1.5 z-10 opacity-75"
        aria-hidden="true"
      >
        <path
          d="M17 12V3.5C17 2.12 15.88 1 14.5 1H6"
          stroke={stroke}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <circle cx="14.2" cy="3.8" r="1.2" fill={stroke} />
      </svg>
      <svg
        width="18"
        height="18"
        viewBox="0 0 18 18"
        fill="none"
        className="pointer-events-none absolute bottom-1.5 left-1.5 z-10 opacity-75"
        aria-hidden="true"
      >
        <path
          d="M1 6V14.5C1 15.88 2.12 17 3.5 17H12"
          stroke={stroke}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <circle cx="3.8" cy="14.2" r="1.2" fill={stroke} />
      </svg>
      <svg
        width="18"
        height="18"
        viewBox="0 0 18 18"
        fill="none"
        className="pointer-events-none absolute bottom-1.5 right-1.5 z-10 opacity-75"
        aria-hidden="true"
      >
        <path
          d="M17 6V14.5C17 15.88 15.88 17 14.5 17H6"
          stroke={stroke}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <circle cx="14.2" cy="14.2" r="1.2" fill={stroke} />
      </svg>
    </>
  )
}

/**
 * Illustrated Empty-State Vignette (custom hand-drawn ink SVG so empty panels feel crafted)
 */
export function IndieEmptyVignette({
  variant = "scroll",
  title,
  subtitle,
  action,
}: {
  variant?: "scroll" | "sword" | "chest" | "compass"
  title: string
  subtitle?: string
  action?: React.ReactNode
}) {
  return (
    <div className="indie-parchment-panel relative flex flex-col items-center justify-center gap-3 rounded-xl px-6 py-8 text-center">
      <IndieCornerOrnaments />
      <div className="flex h-14 w-14 items-center justify-center rounded-full border border-[#c79a4b]/40 bg-[#1c2132]/90 shadow-inner">
        {variant === "sword" ? (
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none" className="text-[#e2b154]" aria-hidden="true">
            <path d="M21 5L23 7L12 18L10 16L21 5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
            <path d="M8 14L14 20M6.5 19.5L9 22L5.5 22.5L6.5 19.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="20" cy="8" r="1" fill="currentColor" />
          </svg>
        ) : variant === "chest" ? (
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none" className="text-[#e2b154]" aria-hidden="true">
            <rect x="4" y="10" width="20" height="12" rx="2" stroke="currentColor" strokeWidth="1.5" />
            <path d="M4 13H24M9 10V7.5C9 6.67 9.67 6 10.5 6H17.5C18.33 6 19 6.67 19 7.5V10" stroke="currentColor" strokeWidth="1.5" />
            <circle cx="14" cy="14" r="1.8" fill="currentColor" />
          </svg>
        ) : variant === "compass" ? (
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none" className="text-[#e2b154]" aria-hidden="true">
            <circle cx="14" cy="14" r="9.5" stroke="currentColor" strokeWidth="1.5" />
            <path d="M17.5 10.5L15.4 15.4L10.5 17.5L12.6 12.6L17.5 10.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
            <circle cx="14" cy="14" r="1.2" fill="currentColor" />
          </svg>
        ) : (
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none" className="text-[#e2b154]" aria-hidden="true">
            <path d="M8 6H20C21.1 6 22 6.9 22 8V20C22 21.1 21.1 22 20 22H8C6.9 22 6 21.1 6 20V8C6 6.9 6.9 6 8 6Z" stroke="currentColor" strokeWidth="1.5" />
            <path d="M10 11H18M10 14.5H18M10 18H14.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        )}
      </div>
      <div className="space-y-1 max-w-md">
        <p className="font-display text-sm font-bold text-[#f4ecd8]">{title}</p>
        {subtitle ? (
          <p className="text-xs leading-relaxed text-[#b9b4aa]">{subtitle}</p>
        ) : null}
      </div>
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  )
}

/**
 * Reusable 2D Indie Illustrated Scene Card with WCAG-safe gradient scrim
 */
export function IndieSceneCard({
  art,
  eyebrow,
  title,
  subtitle,
  rightSlot,
  footerSlot,
  tone = "brass",
  heightClass = "min-h-[118px]",
  className = "",
  children,
}: {
  art: IndieArtKey | string
  eyebrow?: string
  title: string
  subtitle?: string
  rightSlot?: React.ReactNode
  footerSlot?: React.ReactNode
  tone?: "brass" | "crimson" | "jade" | "azure"
  heightClass?: string
  className?: string
  children?: React.ReactNode
}) {
  const src = art in INDIE_ART ? INDIE_ART[art as IndieArtKey] : art

  return (
    <div
      className={`indie-scene-frame relative overflow-hidden rounded-xl border border-[#c79a4b]/35 bg-[#151824] shadow-[0_12px_28px_rgba(4,5,10,0.6)] ${heightClass} ${className}`}
    >
      <img
        src={src}
        alt=""
        referrerPolicy="no-referrer"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-75 transition-transform duration-700"
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(96deg, rgba(16,18,28,0.95) 0%, rgba(16,18,28,0.82) 48%, rgba(16,18,28,0.48) 100%)",
        }}
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-10"
        style={{
          background:
            "linear-gradient(to top, rgba(14,16,25,0.9) 0%, rgba(14,16,25,0) 100%)",
        }}
      />
      <IndieCornerOrnaments tone={tone} />

      <div className="relative z-10 flex h-full flex-col justify-between gap-3 px-4 py-3.5 sm:px-5 sm:py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 max-w-2xl">
            {eyebrow ? (
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#e2b154]">
                {eyebrow}
              </p>
            ) : null}
            <h3 className="font-display text-base sm:text-lg font-bold tracking-tight text-[#f8f1e0] drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]">
              {title}
            </h3>
            {subtitle ? (
              <p className="mt-0.5 text-xs leading-relaxed text-[#d7cfc0]">
                {subtitle}
              </p>
            ) : null}
          </div>
          {rightSlot ? <div className="shrink-0">{rightSlot}</div> : null}
        </div>
        {children}
        {footerSlot ? (
          <div className="border-t border-[#c79a4b]/20 pt-2">{footerSlot}</div>
        ) : null}
      </div>
    </div>
  )
}
