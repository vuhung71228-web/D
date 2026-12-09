"use client"

import { useEffect, useState, useRef } from "react"
import { INDIE_ART, IndieCornerOrnaments } from "./indie-art"

const TAB_IMPORTS: Array<{ label: string; load: () => Promise<unknown> }> = [
  { label: "Mở bản đồ vương quốc Aetheria...", load: () => import("./tabs/battle-tab") },
]

function CompassRing({
  size = 240,
  spin = 18,
  opacity = 0.25,
  color = "#e2b154",
  reverse = false,
  dashRatio = 0.05,
  dotCount = 8,
}: {
  size?: number
  spin?: number
  opacity?: number
  color?: string
  reverse?: boolean
  dashRatio?: number
  dotCount?: number
}) {
  const r = size / 2 - 4
  const circ = 2 * Math.PI * r
  const dashOn = (circ * dashRatio).toFixed(2)
  const dashOff = (circ * (0.12 - dashRatio)).toFixed(2)
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden
      style={{
        opacity,
        position: "absolute",
        animation: `${reverse ? "spinR" : "spinF"} ${spin}s linear infinite`,
        willChange: "transform",
      }}
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="1.2"
        strokeDasharray={`${dashOn} ${dashOff}`}
      />
      {Array.from({ length: dotCount }).map((_, i) => {
        const a = (i / dotCount) * Math.PI * 2
        const cx = (size / 2 + r * Math.cos(a)).toFixed(2)
        const cy = (size / 2 + r * Math.sin(a)).toFixed(2)
        return (
          <circle
            key={i}
            cx={cx}
            cy={cy}
            r={i % 2 === 0 ? 2.5 : 1.5}
            fill={color}
            opacity={i % 2 === 0 ? 0.9 : 0.5}
          />
        )
      })}
    </svg>
  )
}

export function GameLoadingScreen({ onComplete }: { onComplete: () => void }) {
  const [currentLabel, setCurrentLabel] = useState("Khởi động biên niên sử Aetheria...")
  const [completedCount, setCompletedCount] = useState(0)
  const [fadeOut, setFadeOut] = useState(false)
  const [visible, setVisible] = useState(true)
  const [phase, setPhase] = useState<"loading" | "done">("loading")
  const [bgLoaded, setBgLoaded] = useState(true)
  const [crestLoaded, setCrestLoaded] = useState(true)
  const doneTimersRef = useRef<ReturnType<typeof setTimeout>[]>([])
  const finishedRef = useRef(false)
  const total = TAB_IMPORTS.length

  useEffect(() => {
    let mounted = true
    let done = 0

    const finishLoading = (msg: string) => {
      if (!mounted || finishedRef.current) return
      finishedRef.current = true
      setPhase("done")
      setCurrentLabel(msg)
      const t1 = setTimeout(() => {
        if (!mounted) return
        setFadeOut(true)
        const t2 = setTimeout(() => {
          if (!mounted) return
          setVisible(false)
          onComplete()
        }, 260)
        doneTimersRef.current.push(t2)
      }, 180)
      doneTimersRef.current.push(t1)
    }

    const fallbackTimer = setTimeout(() => {
      finishLoading("Sẵn sàng xuất trận!")
    }, 2200)
    doneTimersRef.current.push(fallbackTimer)

    TAB_IMPORTS.forEach(({ label, load }) => {
      load()
        .then(() => {
          if (!mounted) return
          done++
          setCurrentLabel(label)
          setCompletedCount(done)
          if (done === total) finishLoading("Chào mừng trở lại, Lữ Khách!")
        })
        .catch(() => {
          if (!mounted) return
          done++
          setCompletedCount(done)
          if (done === total) finishLoading("Sẵn sàng xuất trận!")
        })
    })

    return () => {
      mounted = false
      doneTimersRef.current.forEach(clearTimeout)
      doneTimersRef.current = []
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!visible) return null

  const pct = phase === "done" ? 100 : Math.round((completedCount / total) * 95)

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center overflow-hidden select-none bg-[#10131e]"
      style={{
        opacity: fadeOut ? 0 : 1,
        transition: "opacity 0.32s cubic-bezier(0.4,0,0.2,1)",
        pointerEvents: fadeOut ? "none" : "auto",
      }}
    >
      {bgLoaded && (
        <img
          src={INDIE_ART.worldMap}
          alt="Vương Quốc Aetheria"
          referrerPolicy="no-referrer"
          onError={() => setBgLoaded(false)}
          className="absolute inset-0 w-full h-full object-cover opacity-55 pointer-events-none"
        />
      )}

      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "radial-gradient(ellipse 80% 65% at 50% 48%, rgba(16,19,30,0.42) 0%, rgba(14,16,25,0.88) 78%, rgba(10,12,19,0.98) 100%)",
        }}
      />

      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
      >
        <CompassRing size={380} spin={30} opacity={0.22} color="#e2b154" dashRatio={0.05} dotCount={12} />
        <CompassRing size={280} spin={20} opacity={0.18} color="#6ec89a" dashRatio={0.06} dotCount={8} reverse />
      </div>

      {/* Horizontal storybook splash card */}
      <div
        className="relative flex flex-col sm:flex-row items-center gap-5 px-6 py-5 w-[calc(100%-2rem)] max-w-xl rounded-2xl border border-[#c79a4b]/50 bg-[#171b2a]/92 shadow-[0_24px_64px_rgba(0,0,0,0.88)]"
        style={{ animation: "contentRise 0.4s cubic-bezier(0.22,0.61,0.36,1) forwards" }}
      >
        <IndieCornerOrnaments tone="brass" />

        <div className="size-20 sm:size-24 rounded-2xl border-2 border-[#e2b154]/80 bg-[#111420] overflow-hidden shrink-0 shadow-[0_8px_24px_rgba(0,0,0,0.65)]">
          {crestLoaded ? (
            <img
              src="/images/emblem_crest_icon_1796707228267.jpg"
              alt="Aetheria Emblem"
              referrerPolicy="no-referrer"
              onError={() => setCrestLoaded(false)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full grid place-items-center text-[#e2b154] font-bold text-2xl">A</div>
          )}
        </div>

        <div className="flex-1 min-w-0 w-full space-y-3 text-center sm:text-left">
          <div>
            <h1 className="font-fantasy text-3xl sm:text-4xl font-black tracking-[0.12em] text-[#f5eedc]">
              AETHERIA
            </h1>
            <p className="text-[11px] font-semibold tracking-[0.22em] uppercase text-[#e2b154] mt-0.5">
              Biên Niên Sử Indie 2D
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between items-center text-xs">
              <span className="font-medium text-[#d7cfc0] truncate">{currentLabel}</span>
              <span className="font-mono font-bold tabular-nums text-[#f8de7e] ml-2">{pct}%</span>
            </div>
            <div className="relative h-2.5 rounded-full bg-[#10131e] border border-[#c79a4b]/40 overflow-hidden">
              <div
                className="h-full rounded-full transition-[width] duration-200"
                style={{
                  width: `${pct}%`,
                  background: "linear-gradient(90deg, #6ec89a 0%, #e2b154 60%, #f8de7e 100%)",
                }}
              />
            </div>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes spinF  { to { transform: rotate(360deg);  } }
        @keyframes spinR  { to { transform: rotate(-360deg); } }
        @keyframes contentRise { 0%{opacity:0;transform:translateY(14px)} 100%{opacity:1;transform:translateY(0)} }
      `}</style>
    </div>
  )
}
