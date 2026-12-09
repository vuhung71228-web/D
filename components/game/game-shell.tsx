"use client"

import { useGameSelector } from "@/lib/game/state/store"
import { checkObjectiveCompletion } from "@/lib/game/data/quests"
import { useEffect, useMemo, useRef, useState } from "react"
import {
  Swords, Sparkles, ShoppingBag, Backpack,
  Users, Brain, Scroll, Feather, Skull, Castle, CalendarDays, Globe,
  BookOpen, ScrollText, GitBranch, Lock, Shield, RotateCw, X, PanelLeftClose, PanelLeftOpen,
} from "lucide-react"
import { Header } from "./header"
import { CombatScreen } from "./combat-screen"
import dynamic from "next/dynamic"
import { cn } from "@/lib/utils"
import { useMusicPlayer, useSound } from "@/hooks/use-sound"

function TabLoading() {
  return (
    <div className="flex items-center justify-center py-20">
      <div className="flex flex-col items-center gap-3">
        <div className="game-spinner" />
        <span className="text-xs text-[#d7cfc0] font-medium tracking-wide">Đang mở bản đồ khu vực...</span>
      </div>
    </div>
  )
}

const BattleTab       = dynamic(() => import("./tabs/battle-tab").then(m => m.BattleTab),       { loading: TabLoading, ssr: false })
const RecruitTab      = dynamic(() => import("./tabs/recruit-tab").then(m => m.RecruitTab),     { loading: TabLoading, ssr: false })
const ShopTab         = dynamic(() => import("./tabs/shop-tab").then(m => m.ShopTab),           { loading: TabLoading, ssr: false })
const InventoryTab    = dynamic(() => import("./tabs/inventory-tab").then(m => m.InventoryTab), { loading: TabLoading, ssr: false })
const HeroesTab       = dynamic(() => import("./tabs/heroes-tab").then(m => m.HeroesTab),       { loading: TabLoading, ssr: false })
const StatsTab        = dynamic(() => import("./tabs/stats-tab").then(m => m.StatsTab),         { loading: TabLoading, ssr: false })
const SkillTreeTab    = dynamic(() => import("./tabs/skill-tree-tab").then(m => m.SkillTreeTab), { loading: TabLoading, ssr: false })
const QuestTab        = dynamic(() => import("./tabs/quest-tab").then(m => m.QuestTab),         { loading: TabLoading, ssr: false })
const BlessingPactTab = dynamic(() => import("./tabs/blessing-pact-tab").then(m => m.BlessingPactTab), { loading: TabLoading, ssr: false })
const RaidTab         = dynamic(() => import("./tabs/raid-tab").then(m => m.RaidTab),           { loading: TabLoading, ssr: false })
const TowerTab        = dynamic(() => import("./tabs/tower-tab").then(m => m.TowerTab),         { loading: TabLoading, ssr: false })
const EventTab        = dynamic(() => import("./tabs/event-tab").then(m => m.EventTab),         { loading: TabLoading, ssr: false })
const CommunityTab    = dynamic(() => import("./tabs/community-tab").then(m => m.CommunityTab), { loading: TabLoading, ssr: false })
const CodexTab        = dynamic(() => import("./tabs/codex-tab").then(m => m.CodexTab),         { loading: TabLoading, ssr: false })
const BattleLogTab    = dynamic(() => import("./tabs/battle-log-tab").then(m => m.BattleLogTab),{ loading: TabLoading, ssr: false })

type TabId =
  | "battle" | "recruit" | "shop" | "inventory" | "heroes"
  | "codex" | "stats" | "skilltree" | "quests" | "blessings"
  | "raid" | "tower" | "events" | "battlelog" | "community"

interface TabDef {
  id: TabId
  label: string
  icon: React.ElementType
  iconColor: string
  iconBg: string
  activeClass: string
  barColor: string
  tabBg: string
  group: "main" | "manage" | "content" | "extra"
}

const TABS: TabDef[] = [
  {
    id: "battle", label: "Chiến Đấu", icon: Swords,
    iconColor: "text-[#f8de7e]", iconBg: "bg-[#e2b154]/20 border-[#e2b154]/45",
    activeClass: "bg-gradient-to-r from-[#e2b154]/28 via-[#c78b33]/16 to-transparent border-[#e2b154]/65",
    barColor: "bg-[#e2b154]", tabBg: "tab-bg-battle", group: "main",
  },
  {
    id: "heroes", label: "Anh Hùng", icon: Users,
    iconColor: "text-[#6eb5eb]", iconBg: "bg-[#6eb5eb]/18 border-[#6eb5eb]/40",
    activeClass: "bg-gradient-to-r from-[#6eb5eb]/26 via-[#4b8bbf]/14 to-transparent border-[#6eb5eb]/60",
    barColor: "bg-[#6eb5eb]", tabBg: "tab-bg-heroes", group: "main",
  },
  {
    id: "recruit", label: "Triệu Hồi", icon: Sparkles,
    iconColor: "text-[#df82d9]", iconBg: "bg-[#df82d9]/18 border-[#df82d9]/40",
    activeClass: "bg-gradient-to-r from-[#df82d9]/26 via-[#be8ef0]/14 to-transparent border-[#df82d9]/60",
    barColor: "bg-[#df82d9]", tabBg: "tab-bg-recruit", group: "main",
  },
  {
    id: "shop", label: "Cửa Hàng", icon: ShoppingBag,
    iconColor: "text-[#f0be59]", iconBg: "bg-[#f0be59]/18 border-[#f0be59]/40",
    activeClass: "bg-gradient-to-r from-[#f0be59]/26 via-[#d49635]/14 to-transparent border-[#f0be59]/60",
    barColor: "bg-[#f0be59]", tabBg: "tab-bg-shop", group: "main",
  },
  {
    id: "inventory", label: "Kho Đồ", icon: Backpack,
    iconColor: "text-[#6ec89a]", iconBg: "bg-[#6ec89a]/18 border-[#6ec89a]/40",
    activeClass: "bg-gradient-to-r from-[#6ec89a]/26 via-[#378d62]/14 to-transparent border-[#6ec89a]/60",
    barColor: "bg-[#6ec89a]", tabBg: "tab-bg-inventory", group: "main",
  },
  {
    id: "raid", label: "Raid Boss", icon: Skull,
    iconColor: "text-[#e77161]", iconBg: "bg-[#e05d4e]/18 border-[#e05d4e]/40",
    activeClass: "bg-gradient-to-r from-[#e05d4e]/28 via-[#c13d32]/14 to-transparent border-[#e05d4e]/65",
    barColor: "bg-[#e05d4e]", tabBg: "tab-bg-raid", group: "extra",
  },
  {
    id: "tower", label: "Tháp Vô Tận", icon: Castle,
    iconColor: "text-[#be8ef0]", iconBg: "bg-[#be8ef0]/18 border-[#be8ef0]/40",
    activeClass: "bg-gradient-to-r from-[#be8ef0]/28 via-[#8b5cf6]/14 to-transparent border-[#be8ef0]/65",
    barColor: "bg-[#be8ef0]", tabBg: "tab-bg-tower", group: "extra",
  },
  {
    id: "quests", label: "Nhiệm Vụ", icon: Scroll,
    iconColor: "text-[#f8de7e]", iconBg: "bg-[#e2b154]/15 border-[#e2b154]/35",
    activeClass: "bg-gradient-to-r from-[#e2b154]/24 via-[#c78b33]/12 to-transparent border-[#e2b154]/58",
    barColor: "bg-[#e2b154]", tabBg: "tab-bg-quests", group: "manage",
  },
  {
    id: "blessings", label: "Phúc & Kèo", icon: Feather,
    iconColor: "text-[#6ec89a]", iconBg: "bg-[#6ec89a]/15 border-[#6ec89a]/35",
    activeClass: "bg-gradient-to-r from-[#6ec89a]/24 via-[#378d62]/12 to-transparent border-[#6ec89a]/58",
    barColor: "bg-[#6ec89a]", tabBg: "tab-bg-blessings", group: "manage",
  },
  {
    id: "events", label: "Sự Kiện", icon: CalendarDays,
    iconColor: "text-[#f0be59]", iconBg: "bg-[#f0be59]/15 border-[#f0be59]/35",
    activeClass: "bg-gradient-to-r from-[#f0be59]/24 via-[#e05d4e]/12 to-transparent border-[#f0be59]/58",
    barColor: "bg-[#f0be59]", tabBg: "tab-bg-quests", group: "manage",
  },
  {
    id: "stats", label: "Chỉ Số", icon: Brain,
    iconColor: "text-[#6eb5eb]", iconBg: "bg-[#6eb5eb]/15 border-[#6eb5eb]/35",
    activeClass: "bg-gradient-to-r from-[#6eb5eb]/24 via-[#4b8bbf]/12 to-transparent border-[#6eb5eb]/58",
    barColor: "bg-[#6eb5eb]", tabBg: "tab-bg-stats", group: "manage",
  },
  {
    id: "skilltree", label: "Kỹ Năng", icon: GitBranch,
    iconColor: "text-[#6ec89a]", iconBg: "bg-[#6ec89a]/15 border-[#6ec89a]/35",
    activeClass: "bg-gradient-to-r from-[#6ec89a]/24 via-[#6eb5eb]/12 to-transparent border-[#6ec89a]/58",
    barColor: "bg-[#6ec89a]", tabBg: "tab-bg-stats", group: "manage",
  },
  {
    id: "codex", label: "Thư Viện", icon: BookOpen,
    iconColor: "text-[#f8de7e]", iconBg: "bg-[#e2b154]/15 border-[#e2b154]/35",
    activeClass: "bg-gradient-to-r from-[#e2b154]/24 via-[#6eb5eb]/12 to-transparent border-[#e2b154]/58",
    barColor: "bg-[#e2b154]", tabBg: "tab-bg-heroes", group: "content",
  },
  {
    id: "battlelog", label: "Nhật Ký", icon: ScrollText,
    iconColor: "text-[#e77161]", iconBg: "bg-[#e05d4e]/15 border-[#e05d4e]/35",
    activeClass: "bg-gradient-to-r from-[#e05d4e]/24 via-[#c13d32]/12 to-transparent border-[#e05d4e]/58",
    barColor: "bg-[#e05d4e]", tabBg: "tab-bg-battle", group: "content",
  },
  {
    id: "community", label: "Cộng Đồng", icon: Globe,
    iconColor: "text-[#6eb5eb]", iconBg: "bg-[#6eb5eb]/15 border-[#6eb5eb]/35",
    activeClass: "bg-gradient-to-r from-[#6eb5eb]/24 via-[#6ec89a]/12 to-transparent border-[#6eb5eb]/58",
    barColor: "bg-[#6eb5eb]", tabBg: "tab-bg-stats", group: "content",
  },
]

const SIDEBAR_GROUPS: Array<{ key: TabDef["group"]; label: string }> = [
  { key: "main",    label: "Hành Trình" },
  { key: "extra",   label: "Thử Thách" },
  { key: "manage",  label: "Tu Luyện" },
  { key: "content", label: "Biên Niên" },
]

const TAB_CONTENT: Record<TabId, React.ElementType> = {
  battle: BattleTab, recruit: RecruitTab, shop: ShopTab,
  inventory: InventoryTab, heroes: HeroesTab, stats: StatsTab,
  skilltree: SkillTreeTab, quests: QuestTab, blessings: BlessingPactTab,
  raid: RaidTab, tower: TowerTab, events: EventTab,
  battlelog: BattleLogTab, community: CommunityTab, codex: CodexTab,
}

export function GameShell() {
  const [activeTab, setActiveTab] = useState<TabId>("battle")
  const [railCollapsed, setRailCollapsed] = useState(false)
  const [crestOk, setCrestOk] = useState(true)
  const [rotateHintDismissed, setRotateHintDismissed] = useState(false)

  const { startMusic } = useMusicPlayer()
  const { playSound } = useSound()
  const seenEventKeysRef = useRef<Set<string> | null>(null)

  useEffect(() => {
    let started = false
    const start = () => {
      if (started) return
      started = true
      startMusic("lobby")
      window.removeEventListener("pointerdown", start, true)
    }
    window.addEventListener("pointerdown", start, true)
    return () => window.removeEventListener("pointerdown", start, true)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const statPoints         = useGameSelector(s => s.statPoints)
  const skillPoints        = useGameSelector(s => s.skillPoints)
  const towerState         = useGameSelector(s => s.towerState)
  const isInTower          = !!towerState
  const activeEvents       = useGameSelector(s => s.activeEvents ?? [])
  const hasCombat          = useGameSelector(s => !!s.combat)
  const battleHistoryCount = useGameSelector(s => (s.battleHistory ?? []).length)
  const heroesCount        = useGameSelector(s => s.heroes.length)
  const teamCount          = useGameSelector(s => s.team.filter(Boolean).length)
  const currentStage       = useGameSelector(s => s.currentStage)
  const claimableCount     = useGameSelector(s => {
    const qs = s.questState
    return qs
      ? (qs.active ?? []).filter(q => !q.completed && checkObjectiveCompletion(q.objective, s, qs)).length
      : 0
  })

  useEffect(() => {
    const keys = activeEvents.map((e, i) => String((e as { id?: string; title?: string }).id ?? (e as { title?: string }).title ?? i))
    if (seenEventKeysRef.current === null) {
      seenEventKeysRef.current = new Set(keys)
      return
    }
    const prev = seenEventKeysRef.current
    const hasNew = keys.some(k => !prev.has(k))
    seenEventKeysRef.current = new Set(keys)
    if (hasNew) {
      playSound("event_notify")
    }
  }, [activeEvents, playSound])

  const dots = useMemo<Partial<Record<TabId, string>>>(() => ({
    stats:     statPoints > 0          ? "bg-[#e2b154]" : "",
    skilltree: skillPoints > 0         ? "bg-[#6ec89a]" : "",
    quests:    claimableCount > 0      ? "bg-[#6ec89a]" : "",
    tower:     towerState              ? "bg-[#f0be59]" : "",
    events:    activeEvents.length > 0 ? "bg-[#e05d4e]" : "",
    battlelog: battleHistoryCount > 0  ? "bg-[#6eb5eb]" : "",
  }), [statPoints, skillPoints, claimableCount, towerState, activeEvents.length, battleHistoryCount])

  const counts = useMemo<Partial<Record<TabId, number>>>(() => ({
    stats:     statPoints > 0 ? statPoints : undefined,
    skilltree: skillPoints > 0 ? skillPoints : undefined,
    quests:    claimableCount > 0 ? claimableCount : undefined,
    events:    activeEvents.length > 0 ? activeEvents.length : undefined,
  }), [statPoints, skillPoints, claimableCount, activeEvents.length])

  const currentTabDef  = TABS.find(t => t.id === activeTab)!
  const CurrentContent = TAB_CONTENT[activeTab]

  const handleTabClick = (id: TabId) => {
    if (isInTower && id !== "tower") return
    setActiveTab(id)
  }

  return (
    <div className="game-root game-root-landscape flex flex-row h-dvh overflow-hidden w-full">
      {/* ── UNIFIED HORIZONTAL GUILD COMMAND RAIL (Always side-docked; ultra-compact on mobile) ── */}
      <aside
        className={cn(
          "flex game-sidebar-landscape flex-col shrink-0 game-sidebar h-dvh z-30 select-none transition-[width] duration-200",
          railCollapsed ? "w-12" : "w-12 sm:w-[132px] lg:w-52",
        )}
      >
        <div className="p-1.5 sm:p-2 border-b border-[#c79a4b]/25 bg-gradient-to-b from-[#1a1f32] to-transparent space-y-1.5">
          <div className="flex items-center justify-between gap-1.5">
            <div className={cn("flex items-center gap-2 min-w-0", railCollapsed && "mx-auto")}>
              <div className="size-7 lg:size-9 rounded-lg border border-[#e2b154]/65 bg-[#111420] overflow-hidden shrink-0 shadow-[0_4px_14px_rgba(0,0,0,0.55)]">
                {crestOk ? (
                  <img
                    src="/images/emblem_crest_icon_1796707228267.jpg"
                    alt="Aetheria Crest"
                    referrerPolicy="no-referrer"
                    onError={() => setCrestOk(false)}
                    className="size-full object-cover"
                  />
                ) : (
                  <div className="size-full grid place-items-center text-[#f8de7e]">
                    <Shield className="size-4" />
                  </div>
                )}
              </div>
              {!railCollapsed && (
                <div className="hidden sm:block min-w-0">
                  <div className="aetheria-logo text-xs lg:text-base leading-none">AETHERIA</div>
                  <p className="text-[9px] font-medium text-[#b8b1a1] mt-0.5 truncate [@media(max-height:580px)]:hidden">
                    2D Indie RPG
                  </p>
                </div>
              )}
            </div>

            {!railCollapsed && (
              <button
                type="button"
                onClick={() => setRailCollapsed(true)}
                title="Thu gọn thanh bên"
                aria-label="Thu gọn thanh bên"
                className="hidden sm:grid place-items-center size-6 rounded-md text-[#b8b1a1] hover:text-[#f8de7e] hover:bg-[#e2b154]/10 shrink-0 cursor-pointer"
              >
                <PanelLeftClose className="size-3.5" />
              </button>
            )}
          </div>

          {railCollapsed && (
            <button
              type="button"
              onClick={() => setRailCollapsed(false)}
              title="Mở rộng thanh bên"
              aria-label="Mở rộng thanh bên"
              className="hidden sm:grid place-items-center w-full h-6 rounded-md text-[#b8b1a1] hover:text-[#f8de7e] hover:bg-[#e2b154]/10 cursor-pointer"
            >
              <PanelLeftOpen className="size-3.5" />
            </button>
          )}

          {!railCollapsed && (
            <div className="hidden sm:grid [@media(max-height:580px)]:hidden grid-cols-3 gap-1 rounded-lg bg-[#121522]/95 border border-[#c79a4b]/25 py-1.5 px-1 text-center">
              <div>
                <p className="text-[9px] text-[#b8b1a1] leading-none">Ải</p>
                <p className="font-mono text-[11px] font-bold text-[#f8de7e] tabular-nums mt-0.5">{currentStage}</p>
              </div>
              <div className="border-x border-[#c79a4b]/20">
                <p className="text-[9px] text-[#b8b1a1] leading-none">Đội</p>
                <p className="font-mono text-[11px] font-bold text-[#6eb5eb] tabular-nums mt-0.5">{teamCount}/6</p>
              </div>
              <div>
                <p className="text-[9px] text-[#b8b1a1] leading-none">Tướng</p>
                <p className="font-mono text-[11px] font-bold text-[#6ec89a] tabular-nums mt-0.5">{heroesCount}</p>
              </div>
            </div>
          )}
        </div>

        {isInTower && !railCollapsed && (
          <div className="hidden sm:flex mx-1.5 mt-1.5 px-2 py-1 rounded-lg bg-[#261c3d] border border-[#be8ef0]/45 items-center gap-1.5 text-[10px] text-[#f2e8ff]">
            <Lock className="size-3 text-[#be8ef0] shrink-0" />
            <span className="truncate font-medium">Đang leo Tháp</span>
          </div>
        )}

        <nav className="flex-1 overflow-y-auto px-1 sm:px-1.5 py-1.5 space-y-1.5">
          {SIDEBAR_GROUPS.map(group => {
            const items = TABS.filter(t => t.group === group.key)
            return (
              <div key={group.key} className="space-y-0.5">
                {!railCollapsed && (
                  <div className="hidden sm:flex [@media(max-height:500px)]:hidden px-1.5 items-center gap-1">
                    <span className="text-[8.5px] font-bold uppercase tracking-[0.12em] text-[#e2b154]/80">
                      {group.label}
                    </span>
                    <div className="h-px flex-1 bg-gradient-to-r from-[#c79a4b]/35 to-transparent" />
                  </div>
                )}
                <div className="space-y-0.5">
                  {items.map(tab => {
                    const Icon = tab.icon
                    const isActive = activeTab === tab.id
                    const disabled = isInTower && tab.id !== "tower"
                    const dot = dots[tab.id]
                    const count = counts[tab.id]
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => handleTabClick(tab.id)}
                        disabled={disabled}
                        title={tab.label}
                        className={cn(
                          "sidebar-nav-btn relative",
                          railCollapsed ? "justify-center px-1" : "justify-center sm:justify-start",
                          isActive && cn("sidebar-nav-btn--active", tab.activeClass),
                          disabled && "sidebar-nav-btn--disabled"
                        )}
                      >
                        {isActive && (
                          <span className={cn("absolute left-0 top-1 bottom-1 w-[3px] rounded-r-full", tab.barColor)} />
                        )}
                        <span className={cn(
                          "size-5 rounded-md border flex items-center justify-center shrink-0 transition-transform",
                          isActive ? tab.iconBg : "bg-[#181c2c] border-[#c79a4b]/25"
                        )}>
                          <Icon className={cn("size-3", tab.iconColor)} />
                        </span>
                        {!railCollapsed && (
                          <span className="hidden sm:inline truncate flex-1 text-left">{tab.label}</span>
                        )}
                        {count !== undefined ? (
                          <span className={cn(
                            "px-1 py-0.5 rounded text-[8.5px] font-bold tabular-nums bg-[#e05d4e] text-white leading-none shadow-sm",
                            railCollapsed ? "absolute -top-0.5 right-0.5" : "hidden sm:inline-block"
                          )}>
                            {count}
                          </span>
                        ) : dot ? (
                          <span className={cn(
                            "size-1.5 rounded-full shrink-0",
                            railCollapsed ? "absolute top-1 right-1" : "hidden sm:inline-block",
                            dot
                          )} />
                        ) : null}
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </nav>
      </aside>

      {/* ── RIGHT WORKSPACE ── */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        <Header
          activeTabLabel={currentTabDef.label}
          activeTabIcon={currentTabDef.icon}
          activeTabColor={currentTabDef.iconColor}
        />

        {/* Tasteful non-blocking landscape hint when phone is held vertically */}
        {!rotateHintDismissed && (
          <div className="portrait:flex landscape:hidden items-center justify-between gap-2 bg-[#1c2134] border-b border-[#c79a4b]/30 px-2.5 py-1 text-[10.5px] text-[#e8cf97]">
            <div className="flex items-center gap-1.5 min-w-0">
              <RotateCw className="size-3 shrink-0 text-[#e2b154]" />
              <span className="truncate">Xoay ngang điện thoại để hiển thị màn hình ngang rộng rãi nhất</span>
            </div>
            <button
              type="button"
              onClick={() => setRotateHintDismissed(true)}
              className="p-0.5 text-[#b8b1a1] hover:text-white shrink-0"
              aria-label="Đóng nhắc nhở"
            >
              <X className="size-3" />
            </button>
          </div>
        )}

        <main className="game-content">
          <div className="w-full max-w-[1600px] mx-auto flex-1 min-h-0 flex flex-col px-1.5 sm:px-2.5 lg:px-4 py-1 sm:py-1.5">
            <div className={cn("tab-panel tab-bg-base", currentTabDef.tabBg)} key={activeTab}>
              <CurrentContent />
            </div>
          </div>
        </main>
      </div>

      {hasCombat && <CombatScreen />}
    </div>
  )
}
