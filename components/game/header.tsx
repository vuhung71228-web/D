"use client"

import { useGameSelector, useGameActions, useGameState, useLoadSave } from "@/lib/game/state/store"
import { useCloudSave } from "@/lib/game/services/use-cloud-save"
import { playerXpToNextLevel } from "@/lib/game/engine/combat"
import { Coins, Gem, RefreshCcw, Volume2, VolumeX, Music, Music2, Maximize, Minimize, Gauge } from "lucide-react"
import { useState, useCallback, useEffect } from "react"
import { toggleSoundMuted, getSoundMuted, toggleMusicMuted, getMusicMuted, useMusicPlayer } from "@/hooks/use-sound"
import { CloudSaveWidget } from "./cloud-save-widget"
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
import type { GameState } from "@/lib/game/types"

function useFullscreen() {
  const [isFullscreen, setIsFullscreen] = useState(false)

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement)
    document.addEventListener("fullscreenchange", onChange)
    return () => document.removeEventListener("fullscreenchange", onChange)
  }, [])

  const toggle = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        const el = document.documentElement
        if (el.requestFullscreen) {
          await el.requestFullscreen()
        } else if ((el as any).webkitRequestFullscreen) {
          await (el as any).webkitRequestFullscreen()
        }
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen()
        } else if ((document as any).webkitExitFullscreen) {
          await (document as any).webkitExitFullscreen()
        }
      }
    } catch {
      // Ignore mobile fullscreen restriction
    }
  }, [])

  return { isFullscreen, toggle }
}

export interface HeaderProps {
  activeTabLabel?: string
  activeTabIcon?: React.ElementType
  activeTabColor?: string
}

export function Header({ activeTabLabel = "Chiến Đấu", activeTabIcon: TabIcon, activeTabColor }: HeaderProps) {
  const gold = useGameSelector(s => s.gold)
  const gems = useGameSelector(s => s.gems)
  const level = useGameSelector(s => s.level)
  const xp = useGameSelector(s => s.xp)
  const stage = useGameSelector(s => s.stage)
  const { resetGame } = useGameActions()
  const state = useGameState()
  const loadSave = useLoadSave()

  const { username, status, errorMsg, login, register, logout, manualSave } = useCloudSave(
    state,
    (data: GameState) => loadSave(data),
  )

  const [isMuted, setIsMuted] = useState(() => getSoundMuted())
  const handleToggleMute = useCallback(() => {
    const next = toggleSoundMuted()
    setIsMuted(next)
  }, [])

  const [isMusicMuted, setIsMusicMuted] = useState(() => getMusicMuted())
  const { startMusic, getCurrentMode } = useMusicPlayer()
  const handleToggleMusic = useCallback(() => {
    const next = toggleMusicMuted()
    setIsMusicMuted(next)
    if (!next && !getCurrentMode()) startMusic("lobby")
  }, [startMusic, getCurrentMode])

  const [perfMode, setPerfMode] = useState(false)
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("aetheria-perf-mode") === "1"
      setPerfMode(saved)
      document.documentElement.classList.toggle("perf-mode", saved)
    } catch { /* ignore */ }
  }, [])

  const togglePerfMode = useCallback(() => {
    setPerfMode(prev => {
      const next = !prev
      try {
        window.localStorage.setItem("aetheria-perf-mode", next ? "1" : "0")
        document.documentElement.classList.toggle("perf-mode", next)
      } catch { /* ignore */ }
      return next
    })
  }, [])

  const { isFullscreen, toggle: toggleFullscreen } = useFullscreen()

  const xpNeed = playerXpToNextLevel(level)
  const xpPct = Math.min(100, (xp / xpNeed) * 100)

  const fmtCompact = (n: number) => {
    if (n >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M"
    if (n >= 10_000)    return (n / 1_000).toFixed(1).replace(/\.0$/, "") + "k"
    return n.toLocaleString()
  }

  return (
    <header className="aetheria-header sticky top-0 z-30 w-full shrink-0">
      <div className="w-full max-w-[1600px] mx-auto px-2 sm:px-3 lg:px-4 py-1 flex items-center justify-between gap-2 min-w-0">

        {/* ── Left: Active Section Title + Level/XP Gauge ── */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="flex items-center gap-1.5 shrink-0 min-w-0">
            {TabIcon && (
              <div className="size-6 sm:size-7 rounded-lg bg-[#1d2236] border border-[#c79a4b]/40 flex items-center justify-center shadow-inner shrink-0">
                <TabIcon className={`size-3.5 ${activeTabColor ?? "text-[#f8de7e]"}`} />
              </div>
            )}
            <h1 className="font-fantasy text-xs sm:text-sm lg:text-base font-extrabold tracking-tight text-[#f5eedc] whitespace-nowrap truncate max-w-[92px] sm:max-w-none">
              {activeTabLabel}
            </h1>
            <span className="hidden xl:inline-flex items-center text-[11px] font-mono font-semibold text-[#e2b154] tabular-nums whitespace-nowrap">
              · Ải {stage}
            </span>
          </div>

          <div
            className="hidden sm:flex items-center gap-1.5 min-w-0 overflow-hidden"
            title={`Cấp ${level} · ${xp.toLocaleString()}/${xpNeed.toLocaleString()} XP`}
          >
            <div className="px-1.5 py-0.5 rounded-md border border-[#c79a4b]/45 bg-[#221f19] flex items-center gap-1 shrink-0">
              <span className="text-[9px] font-bold uppercase text-[#d7cfc0]">Lv</span>
              <span className="level-badge text-[11px] font-extrabold tabular-nums">{level}</span>
            </div>
            <div className="xp-bar-track w-14 md:w-20 lg:w-28 shrink-0 hidden md:block">
              <div className="xp-bar-fill" style={{ width: `${xpPct}%` }} />
            </div>
            <span className="text-[10px] text-[#d7cfc0] font-mono tabular-nums shrink-0 hidden xl:inline whitespace-nowrap">
              {fmtCompact(xp)}/{fmtCompact(xpNeed)}
            </span>
          </div>
        </div>

        {/* ── Right: Currency + Actions ── */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <div
            className="header-chip border-[#e2b154]/45 !px-1.5 sm:!px-2 !py-0.5"
            title={gold.toLocaleString() + " Vàng"}
          >
            <span className="size-4 sm:size-5 rounded bg-[#e2b154]/20 border border-[#e2b154]/45 grid place-items-center shrink-0">
              <Coins className="size-2.5 sm:size-3 text-[#f8de7e]" />
            </span>
            <span key={gold} className="font-mono text-[11px] sm:text-xs font-bold tabular-nums text-[#f8de7e]">
              {fmtCompact(gold)}
            </span>
          </div>

          <div
            className="header-chip border-[#6ec89a]/45 !px-1.5 sm:!px-2 !py-0.5"
            title={gems.toLocaleString() + " Đá quý"}
          >
            <span className="size-4 sm:size-5 rounded bg-[#6ec89a]/20 border border-[#6ec89a]/45 grid place-items-center shrink-0">
              <Gem className="size-2.5 sm:size-3 text-[#6ec89a]" />
            </span>
            <span key={gems} className="font-mono text-[11px] sm:text-xs font-bold tabular-nums text-[#9ae0bc]">
              {fmtCompact(gems)}
            </span>
          </div>

          <div className="w-px h-4 bg-[#c79a4b]/25 mx-0.5 shrink-0 hidden md:block" />

          <button
            onClick={togglePerfMode}
            title={perfMode ? "Đồ họa: Mượt — Bấm để bật Cao" : "Đồ họa: Cao — Bấm để bật Mượt"}
            className={`header-icon-btn !size-7 ${perfMode ? "text-[#6ec89a] border-[#6ec89a]/55" : ""}`}
            aria-label="Chuyển chế độ đồ họa"
          >
            <Gauge className="size-3.5" />
          </button>

          <button onClick={handleToggleMute} title={isMuted ? "Bật âm thanh" : "Tắt âm thanh"} className="header-icon-btn !size-7">
            {isMuted ? <VolumeX className="size-3.5 text-[#e05d4e]" /> : <Volume2 className="size-3.5" />}
          </button>

          <button onClick={handleToggleMusic} title={isMusicMuted ? "Bật nhạc nền" : "Tắt nhạc nền"} className="header-icon-btn !size-7">
            {isMusicMuted ? <Music2 className="size-3.5 opacity-45" /> : <Music className="size-3.5 text-[#e2b154]" />}
          </button>

          <button onClick={toggleFullscreen} title={isFullscreen ? "Thu nhỏ" : "Toàn màn hình"} className="header-icon-btn !size-7 hidden sm:flex">
            {isFullscreen ? <Minimize className="size-3.5" /> : <Maximize className="size-3.5" />}
          </button>

          <CloudSaveWidget
            username={username} status={status} errorMsg={errorMsg}
            onLogin={login} onRegister={register} onLogout={logout} onManualSave={manualSave}
          />

          <AlertDialog>
            <AlertDialogTrigger asChild>
              <button className="header-icon-btn !size-7" aria-label="Reset game" title="Đặt lại tiến trình">
                <RefreshCcw className="size-3.5" />
              </button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle className="font-fantasy">Đặt lại tiến trình?</AlertDialogTitle>
                <AlertDialogDescription>
                  Mọi anh hùng, vật phẩm, vàng và đá quý sẽ bị xóa. Không thể hoàn tác.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Hủy</AlertDialogCancel>
                <AlertDialogAction onClick={() => resetGame()}>Đặt lại</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>
    </header>
  )
}
