"use client"

import { Component, type ReactNode, useState } from "react"
import { GameProvider } from "@/lib/game/state/store"
import { GameShell } from "@/components/game/game-shell"
import { GameLoadingScreen } from "@/components/game/game-loading-screen"

class GameErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: ReactNode }) {
    super(props)
    this.state = { hasError: false }
  }
  static getDerivedStateFromError() {
    return { hasError: true }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh flex flex-col items-center justify-center gap-3 bg-[#070e20] text-slate-100 p-6 text-center">
          <p className="font-fantasy text-lg font-bold text-amber-300">
            Aetheria gặp sự cố hiển thị tạm thời
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-lg bg-amber-500 text-slate-950 font-bold text-sm"
          >
            Tải lại game
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

export default function Page() {
  const [loaded, setLoaded] = useState(false)

  return (
    <GameErrorBoundary>
      {!loaded && <GameLoadingScreen onComplete={() => setLoaded(true)} />}
      {loaded && (
        <GameProvider>
          <GameShell />
        </GameProvider>
      )}
    </GameErrorBoundary>
  )
}
