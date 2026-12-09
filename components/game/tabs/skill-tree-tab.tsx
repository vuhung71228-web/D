"use client"

import { useRef, useState, useCallback } from "react"
import { useGameSelector, useGameActions } from "@/lib/game/state/store"
import {
  SKILL_TREE, SKILL_TREE_BY_ID, BRANCH_COLOR, BRANCH_LABEL,
  canLearnNode, computeSkillTreePassives, EMPTY_PASSIVES,
  type SkillTreeNode,
} from "@/lib/game/data/skill-tree"
import type { SkillTreePassives } from "@/lib/game/types"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { RealmBanner } from "@/components/game/realm-banner"
import { ZoomIn, ZoomOut, Maximize2, Sparkles, Info } from "lucide-react"
import { cn } from "@/lib/utils"

// ─── Canvas constants ────────────────────────────────────────────────────────
const W = 1000
const H = 1000
const PAD = 30

function tx(xPct: number) { return PAD + (xPct / 100) * (W - PAD * 2) }
function ty(yPct: number) { return PAD + (yPct / 100) * (H - PAD * 2) }

const NODE_R: Record<string, number> = { small: 13, medium: 19, large: 27 }

const BRANCH_ORDER = [
  "berserker","paladin","elementalist","chronomancer",
  "phantom","druid","warlock","commander","hybrid","apex",
] as const

// ─── Edge ────────────────────────────────────────────────────────────────────
function Edge({ from, to, learned, canLearn }: {
  from: SkillTreeNode; to: SkillTreeNode; learned: boolean; canLearn: boolean
}) {
  const color = BRANCH_COLOR[to.branch]
  return (
    <line
      x1={tx(from.x)} y1={ty(from.y)} x2={tx(to.x)} y2={ty(to.y)}
      stroke={learned ? color : canLearn ? color + "55" : "#1e293b"}
      strokeWidth={learned ? 2.5 : 1.5}
      strokeDasharray={learned ? undefined : "5 4"}
      strokeLinecap="round"
      style={{ transition: "all 0.3s" }}
    />
  )
}

// ─── Node ────────────────────────────────────────────────────────────────────
function Node({ node, rank, canLearn, isSelected, onClick }: {
  node: SkillTreeNode; rank: number; canLearn: boolean; isSelected: boolean; onClick: () => void
}) {
  const cx = tx(node.x); const cy = ty(node.y)
  const r = NODE_R[node.size ?? "small"]
  const learned = rank > 0
  const color = BRANCH_COLOR[node.branch]
  const isApex = node.branch === "apex"
  const isNexus = node.id === "nexus"
  const isKeystone = node.tag === "keystone"

  return (
    <g onClick={onClick} style={{ cursor: "pointer" }}>
      {/* Outer glow for learned keystone */}
      {learned && isKeystone && (
        <circle cx={cx} cy={cy} r={r + 9} fill="none" stroke={color}
          strokeWidth={1.5} opacity={0.35}
          style={{ animation: "pulse 2.5s infinite" }} />
      )}
      {/* Can-learn ring */}
      {!learned && canLearn && (
        <circle cx={cx} cy={cy} r={r + 5} fill="none" stroke={color}
          strokeWidth={1.5} strokeDasharray="4 3" opacity={0.8} />
      )}
      {/* Selected ring */}
      {isSelected && (
        <circle cx={cx} cy={cy} r={r + 6} fill="none" stroke="#fff"
          strokeWidth={2} opacity={0.9} />
      )}
      {/* Background */}
      <circle cx={cx} cy={cy} r={r}
        fill={learned ? color + "28" : isApex ? "#0a0a1a" : "#080f1a"}
        stroke={learned ? color : canLearn ? color + "88" : "#1e293b"}
        strokeWidth={learned ? (isKeystone ? 2.5 : 2) : 1.5}
        style={{ transition: "all 0.25s" }}
      />
      {/* Keystone diamond */}
      {isKeystone && !isNexus && (
        <polygon
          points={diamond(cx, cy, r - 5)}
          fill={learned ? color + "33" : "none"}
          stroke={learned ? color + "88" : color + "33"}
          strokeWidth={0.8}
        />
      )}
      {/* Rank arc */}
      {!isNexus && !isApex && node.maxRank > 1 && rank > 0 && (
        <RankArc cx={cx} cy={cy} r={r + 2} rank={rank} maxRank={node.maxRank} color={color} />
      )}
      {/* Icon */}
      <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central"
        fontSize={isNexus ? 14 : isKeystone ? 12 : 9}
        fontWeight="bold" fontFamily="serif"
        fill={learned ? color : canLearn ? color + "cc" : "#334155"}
        style={{ userSelect: "none", transition: "fill 0.25s" }}>
        {isNexus ? "✦" : isApex ? "★" : node.name[0]}
      </text>
      {/* Rank number */}
      {learned && rank > 0 && !isNexus && (
        <text x={cx + r - 3} y={cy - r + 5} textAnchor="middle" dominantBaseline="central"
          fontSize={6.5} fontWeight="bold" fill="#fff" style={{ userSelect: "none" }}>
          {rank}
        </text>
      )}
    </g>
  )
}

function diamond(cx: number, cy: number, r: number) {
  return `${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`
}

function RankArc({ cx, cy, r, rank, maxRank, color }: {
  cx: number; cy: number; r: number; rank: number; maxRank: number; color: string
}) {
  const totalAngle = 270; const gapAngle = maxRank > 1 ? (360 - totalAngle) / (maxRank - 1) : 0
  const segAngle = (totalAngle - gapAngle * (maxRank - 1)) / maxRank
  return <>
    {Array.from({ length: maxRank }).map((_, i) => {
      const s = -225 + i * (segAngle + gapAngle)
      const e = s + segAngle - 2
      const sp = polar(cx, cy, r, s); const ep = polar(cx, cy, r, e)
      return <path key={i}
        d={`M ${sp.x} ${sp.y} A ${r} ${r} 0 0 1 ${ep.x} ${ep.y}`}
        stroke={i < rank ? color : color + "25"} strokeWidth={2.5} fill="none" strokeLinecap="round" />
    })}
  </>
}

function polar(cx: number, cy: number, r: number, deg: number) {
  const rad = deg * Math.PI / 180
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) }
}

// ─── Tooltip ─────────────────────────────────────────────────────────────────
function NodeTooltip({ node, rank, canLearn, skillPoints, onLearn, onClose }: {
  node: SkillTreeNode; rank: number; canLearn: boolean
  skillPoints: number; onLearn: () => void; onClose: () => void
}) {
  const color = BRANCH_COLOR[node.branch]
  const maxed = rank >= node.maxRank
  const reqNames = (node.requires ?? []).map(id => SKILL_TREE_BY_ID[id]?.name ?? id)

  return (
    <div className="absolute bottom-3 left-1/2 -translate-x-1/2 w-80 z-30 pointer-events-auto">
      <div className="rounded-xl border bg-[#141724]/98 backdrop-blur-sm overflow-hidden shadow-2xl"
        style={{ borderColor: color + "77" }}>
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#c79a4b]/20"
          style={{ background: color + "1a" }}>
          <div className="flex items-center gap-2">
            <span className="font-display font-bold text-sm" style={{ color }}>{node.name}</span>
            {node.tag === "keystone" && <Badge variant="outline" className="text-[9px] px-1 py-0 border-[#e2b154]/50 text-[#e2b154]">KEY</Badge>}
            {node.tag === "notable" && <Badge variant="outline" className="text-[9px] px-1 py-0 border-[#7ab6e8]/50 text-[#7ab6e8]">NOTABLE</Badge>}
          </div>
          <button onClick={onClose} className="text-[#b9b4aa] hover:text-[#f8f1e0] text-xs cursor-pointer">✕</button>
        </div>
        <div className="px-4 py-3 space-y-2">
          <p className="text-xs text-[#e5decb] leading-relaxed">{node.description}</p>
          {(node as any).lore && (
            <p className="text-[10px] italic text-[#c7c0b2] rounded-md bg-[#10131e] border border-[#c79a4b]/20 px-2.5 py-1.5">
              {(node as any).lore}
            </p>
          )}
          {reqNames.length > 0 && (
            <p className="text-[10px] text-[#9f998d]">Yêu cầu: {reqNames.join(" · ")}</p>
          )}
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-400">Nhánh: <span style={{ color }}>{BRANCH_LABEL[node.branch]}</span></span>
            <span className="text-slate-400">Cấp: <span className="text-white font-bold">{rank}</span><span className="text-slate-600">/{node.maxRank}</span></span>
          </div>
          {/* Rank bar */}
          <div className="flex gap-1">
            {Array.from({ length: node.maxRank }).map((_, i) => (
              <div key={i} className="h-1.5 flex-1 rounded-full"
                style={{ background: i < rank ? color : color + "22" }} />
            ))}
          </div>
          {!maxed && (
            <div className="flex items-center gap-2 pt-1">
              <span className="text-xs text-slate-400">Chi phí: <span className="text-cyan-300 font-bold">{node.cost} điểm</span></span>
              <Button size="sm" disabled={!canLearn} onClick={onLearn}
                className="ml-auto h-7 text-xs px-3" variant="outline"
                style={canLearn ? { background: color + "22", borderColor: color + "88", color } : {}}>
                {canLearn ? `Học (còn ${skillPoints} điểm)` : (node.requires?.length ?? 0) > 0 && !canLearn && rank === 0 ? "Chưa đủ điều kiện" : "Thiếu điểm"}
              </Button>
            </div>
          )}
          {maxed && <p className="text-center text-xs font-bold py-0.5" style={{ color }}>✦ Đã đạt cấp tối đa ✦</p>}
        </div>
      </div>
    </div>
  )
}

// ─── Branch filter pills ──────────────────────────────────────────────────────
function BranchFilter({ active, onChange }: { active: string | null; onChange: (b: string | null) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      <button onClick={() => onChange(null)}
        className={cn("text-[10px] px-2 py-0.5 rounded-full border transition-all",
          active === null ? "bg-white/10 border-white/30 text-white" : "border-white/10 text-slate-500 hover:text-white")}>
        Tất cả
      </button>
      {BRANCH_ORDER.filter(b => b !== "hybrid" && b !== "apex").map(b => (
        <button key={b} onClick={() => onChange(active === b ? null : b)}
          className={cn("text-[10px] px-2 py-0.5 rounded-full border transition-all",
            active === b ? "text-white" : "border-white/10 text-slate-500 hover:text-white")}
          style={active === b ? { background: BRANCH_COLOR[b] + "44", borderColor: BRANCH_COLOR[b] + "88" } : {}}>
          {BRANCH_LABEL[b]}
        </button>
      ))}
    </div>
  )
}

// ─── Passive summary ──────────────────────────────────────────────────────────
function Stat({ label, value, fmt, color }: { label: string; value: number; fmt?: string; color: string }) {
  if (!value) return null
  const display = fmt === "pct" ? `+${Math.round(value * 100)}%`
    : fmt === "flat" ? `+${Math.round(value)}`
    : `+${value}`
  return (
    <div className="flex items-center justify-between py-1 px-2 rounded bg-white/[0.03] border border-white/[0.04]">
      <span className="text-[10px] text-slate-400">{label}</span>
      <span className="text-[10px] font-bold" style={{ color }}>{display}</span>
    </div>
  )
}

function PassivesSummary({ nodes }: { nodes: Record<string, number> }) {
  const stp = computeSkillTreePassives(nodes)
  const hasAny = Object.values(stp).some(v => v !== 0)
  if (!hasAny) return null
  return (
    <div className="indie-parchment-panel rounded-xl border border-[#c79a4b]/30 p-3 space-y-2">
      <p className="text-[10px] uppercase tracking-wider text-[#e2b154] font-display font-bold flex items-center gap-1.5">
        <Sparkles className="size-3 text-[#e2b154]" /> Hiệu ứng tinh tú đang kích hoạt
      </p>
      <div className="grid grid-cols-2 gap-1.5">
        <Stat label="ATK cá nhân" value={stp.atkPct} fmt="pct" color="#ef4444" />
        <Stat label="ATK toàn đội" value={stp.teamAtkPct} fmt="pct" color="#f97316" />
        <Stat label="MAG cá nhân" value={stp.magPct} fmt="pct" color="#3b82f6" />
        <Stat label="MAG toàn đội" value={stp.teamMagPct} fmt="pct" color="#06b6d4" />
        <Stat label="DEF" value={stp.defPct} fmt="pct" color="#f59e0b" />
        <Stat label="HP cá nhân" value={stp.hpPct} fmt="pct" color="#22c55e" />
        <Stat label="HP toàn đội" value={stp.teamHpPct} fmt="pct" color="#4ade80" />
        <Stat label="Crit DMG" value={stp.critDmgBonus} fmt="flat" color="#a855f7" />
        <Stat label="Lifesteal" value={stp.lifeStealBonus} fmt="flat" color="#ec4899" />
        <Stat label="Né tránh (EVA)" value={stp.evaBonus} fmt="flat" color="#67e8f9" />
        <Stat label="DoT tổng" value={stp.dotDmgBonus} fmt="pct" color="#f97316" />
        <Stat label="Burn bonus" value={stp.burnBonus} fmt="pct" color="#ef4444" />
        <Stat label="Bleed bonus" value={stp.bleedBonus} fmt="pct" color="#dc2626" />
        <Stat label="Poison bonus" value={stp.poisonBonus} fmt="pct" color="#84cc16" />
        <Stat label="Regen/lượt" value={stp.regenPct} fmt="pct" color="#34d399" />
        <Stat label="Shield đầu trận" value={stp.shieldPct} fmt="pct" color="#60a5fa" />
        <Stat label="Xử quyết" value={stp.executeDmgBonus} fmt="pct" color="#f43f5e" />
        <Stat label="Đòn mở màn" value={stp.firstHitBonus} fmt="pct" color="#fbbf24" />
        <Stat label="On-kill heal" value={stp.onKillHealPct} fmt="pct" color="#10b981" />
        <Stat label="Crit chain" value={stp.critChainBonus} fmt="flat" color="#8b5cf6" />
        <Stat label="Năng lượng đầu trận" value={stp.startEnergyBonus} fmt="flat" color="#38bdf8" />
        <Stat label="Giảm CD ult" value={stp.ultimateCdReduce} fmt="flat" color="#818cf8" />
        <Stat label="ATK/đồng đội ngã" value={stp.allyDeathAtkBonus} fmt="flat" color="#fb923c" />
        <Stat label="Phản đòn cơ hội" value={stp.tankRetaliatePct / 100} fmt="pct" color="#84cc16" />
        <Stat label="Phản đòn DMG" value={stp.retaliateDmgPct} fmt="pct" color="#4ade80" />
        <Stat label="Spellblade" value={stp.spellbladeBonus} fmt="pct" color="#c084fc" />
        <Stat label="Item synergy" value={stp.itemSynergyBonus} fmt="pct" color="#fcd34d" />
        <Stat label="Vàng bonus" value={stp.goldBonusPct} fmt="pct" color="#fde68a" />
        <Stat label="EXP bonus" value={stp.xpBonusPct} fmt="pct" color="#86efac" />
      </div>
    </div>
  )
}

// ─── Main ─────────────────────────────────────────────────────────────────────
export function SkillTreeTab() {
  const skillPoints = useGameSelector(s => s.skillPoints)
  const skillTree   = useGameSelector(s => s.skillTree)
  const { dispatch } = useGameActions()
  const nodes = skillTree.nodes

  const [selected, setSelected] = useState<string | null>(null)
  const [zoom, setZoom] = useState(0.75)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const [filterBranch, setFilterBranch] = useState<string | null>(null)
  const dragStart = useRef<{ mx: number; my: number; px: number; py: number } | null>(null)

  const selectedNode = selected ? SKILL_TREE_BY_ID[selected] : null

  // Build edges
  const edges: { from: SkillTreeNode; to: SkillTreeNode }[] = []
  for (const node of SKILL_TREE) {
    for (const reqId of node.requires ?? []) {
      const from = SKILL_TREE_BY_ID[reqId]
      if (from) edges.push({ from, to: node })
    }
  }

  const visibleNodes = filterBranch
    ? SKILL_TREE.filter(n => n.branch === filterBranch || n.branch === "hybrid" || n.branch === "apex" || n.id === "nexus")
    : SKILL_TREE

  const handleLearn = useCallback((nodeId: string) => {
    dispatch({ type: "LEARN_NODE", nodeId })
  }, [dispatch])

  const onMouseDown = (e: React.MouseEvent) => {
    if ((e.target as Element).closest(".node-g")) return
    setDragging(true)
    dragStart.current = { mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y }
  }
  const onMouseMove = (e: React.MouseEvent) => {
    if (!dragging || !dragStart.current) return
    setPan({ x: dragStart.current.px + e.clientX - dragStart.current.mx, y: dragStart.current.py + e.clientY - dragStart.current.my })
  }
  const onMouseUp = () => { setDragging(false); dragStart.current = null }
  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault()
    setZoom(z => Math.min(3, Math.max(0.3, z - e.deltaY * 0.001)))
  }
  const resetView = () => { setZoom(0.75); setPan({ x: 0, y: 0 }) }

  const totalLearned = SKILL_TREE.filter(n => (nodes[n.id] || 0) > 0 && n.id !== "nexus").length
  const totalNodes = SKILL_TREE.filter(n => n.id !== "nexus").length

  return (
    <div className="tab-workspace">
      <RealmBanner
        theme="skilltree"
        compact
        title="Tinh Bàn Thiên Phú"
        subtitle="Mở khóa 8 nhánh thiên phú, 12 nhánh hỗn hợp và Keystone tối thượng"
        icon={<Sparkles className="size-3.5" />}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded-xl border border-emerald-400/45 bg-emerald-500/15 px-2.5 py-1 text-xs backdrop-blur-sm tabular-nums">
              <span className="text-slate-300">Điểm:</span>{" "}
              <span className="font-mono font-extrabold text-emerald-200">{skillPoints}</span>
            </div>
            <div className="rounded-xl border border-cyan-400/45 bg-cyan-500/15 px-2.5 py-1 text-xs backdrop-blur-sm tabular-nums">
              <span className="text-slate-300">Đã học:</span>{" "}
              <span className="font-mono font-extrabold text-cyan-200">{totalLearned}/{totalNodes}</span>
            </div>
            <div className="flex items-center gap-1 rounded-xl border border-white/15 bg-[#09132b]/85 p-1 backdrop-blur-sm">
              <Button size="icon" variant="ghost" className="size-6 text-cyan-200 hover:bg-cyan-500/20" onClick={() => setZoom(z => Math.min(3, z + 0.15))} aria-label="Phóng to"><ZoomIn className="size-3.5" /></Button>
              <Button size="icon" variant="ghost" className="size-6 text-cyan-200 hover:bg-cyan-500/20" onClick={() => setZoom(z => Math.max(0.3, z - 0.15))} aria-label="Thu nhỏ"><ZoomOut className="size-3.5" /></Button>
              <Button size="icon" variant="ghost" className="size-6 text-cyan-200 hover:bg-cyan-500/20" onClick={resetView} aria-label="Đặt lại góc nhìn"><Maximize2 className="size-3.5" /></Button>
            </div>
          </div>
        }
      />

      {/* Branch filter & hint strip */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
        <BranchFilter active={filterBranch} onChange={setFilterBranch} />
        <div className="flex items-center gap-1 text-[10px] text-muted-foreground/70">
          <Info className="size-3" />
          <span>Click node · Kéo di chuyển · Cuộn để zoom</span>
        </div>
      </div>

      {/* 2-Column Landscape Cockpit */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 lg:flex-1 lg:min-h-0">
        {/* Left: Interactive Astrolabe Star-Chart Canvas */}
        <div
          className="md:col-span-7 lg:col-span-8 relative rounded-xl border border-[#c79a4b]/40 bg-[#121523] overflow-hidden min-h-[250px] md:min-h-[290px] lg:min-h-0 lg:h-full shadow-[inset_0_0_50px_rgba(7,8,14,0.85)]"
          style={{ cursor: dragging ? "grabbing" : "grab" }}
          onMouseDown={onMouseDown} onMouseMove={onMouseMove}
          onMouseUp={onMouseUp} onMouseLeave={onMouseUp} onWheel={onWheel}
        >
          {/* Warm Astrolabe & Parchment Star-Chart Backdrop */}
          <svg className="absolute inset-0 w-full h-full pointer-events-none">
            <defs>
              <radialGradient id="bgG" cx="50%" cy="50%">
                <stop offset="0%" stopColor="#1c2033" />
                <stop offset="65%" stopColor="#121523" />
                <stop offset="100%" stopColor="#0c0e18" />
              </radialGradient>
            </defs>
            <rect width="100%" height="100%" fill="url(#bgG)" />
            {/* Concentric Brass Astrolabe Rings */}
            <circle cx="50%" cy="50%" r="16%" fill="none" stroke="#c79a4b" strokeOpacity="0.16" strokeWidth="1" strokeDasharray="3 5" />
            <circle cx="50%" cy="50%" r="31%" fill="none" stroke="#c79a4b" strokeOpacity="0.14" strokeWidth="1" />
            <circle cx="50%" cy="50%" r="45%" fill="none" stroke="#c79a4b" strokeOpacity="0.12" strokeWidth="1" strokeDasharray="6 6" />
            {/* Cardinal Astrolabe Axis Lines */}
            <line x1="50%" y1="4%" x2="50%" y2="96%" stroke="#c79a4b" strokeOpacity="0.1" strokeWidth="1" />
            <line x1="4%" y1="50%" x2="96%" y2="50%" stroke="#c79a4b" strokeOpacity="0.1" strokeWidth="1" />
            {[
              { b:"berserker", x:50, y:90 }, { b:"paladin", x:90, y:50 },
              { b:"elementalist", x:10, y:15 }, { b:"chronomancer", x:85, y:15 },
              { b:"phantom", x:10, y:50 }, { b:"druid", x:90, y:80 },
              { b:"warlock", x:10, y:80 }, { b:"commander", x:50, y:10 },
            ].map(({ b, x, y }) => (
              <circle key={b}
                cx={`${x}%`} cy={`${y}%`} r="210"
                fill={BRANCH_COLOR[b as keyof typeof BRANCH_COLOR]}
                opacity="0.04"
              />
            ))}
            {Array.from({ length: 16 }).map((_, i) =>
              Array.from({ length: 16 }).map((_, j) => (
                <circle key={`${i}-${j}`} cx={`${(i / 15) * 100}%`} cy={`${(j / 15) * 100}%`} r="0.7" fill="#e2b154" opacity="0.18" />
              ))
            )}
          </svg>

          {/* Main SVG */}
          <svg className="absolute inset-0 w-full h-full"
            viewBox={`0 0 ${W} ${H}`}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: "center center",
              transition: dragging ? "none" : "transform 0.1s ease",
            }}>
            <defs>
              <style>{`@keyframes pulse { 0%,100%{opacity:0.3} 50%{opacity:0.7} }`}</style>
            </defs>

            {edges.map(({ from, to }) => {
              const fromV = visibleNodes.find(n => n.id === from.id)
              const toV = visibleNodes.find(n => n.id === to.id)
              if (!fromV || !toV) return null
              const toRank = nodes[to.id] || 0
              const fromRank = nodes[from.id] || 0
              const learned = toRank > 0 && fromRank > 0
              const canL = canLearnNode(to, nodes) && skillPoints >= to.cost && toRank < to.maxRank
              return <Edge key={`${from.id}-${to.id}`} from={from} to={to} learned={learned} canLearn={canL} />
            })}

            {visibleNodes.map(node => {
              const rank = nodes[node.id] || 0
              const canL = canLearnNode(node, nodes) && skillPoints >= node.cost && rank < node.maxRank
              return (
                <g key={node.id} className="node-g"
                  onClick={e => { e.stopPropagation(); setSelected(node.id === selected ? null : node.id) }}>
                  <Node node={node} rank={rank} canLearn={canL} isSelected={selected === node.id} onClick={() => {}} />
                </g>
              )
            })}

            <g pointerEvents="none">
              {visibleNodes.filter(n => n.tag === "keystone" || n.tag === "notable" || n.size === "large").map(node => {
                const r = NODE_R[node.size ?? "small"]
                const rank = nodes[node.id] || 0
                const color = BRANCH_COLOR[node.branch]
                const shortName = node.name.length > 12 ? node.name.slice(0, 11) + "…" : node.name
                return (
                  <text key={node.id}
                    x={tx(node.x)} y={ty(node.y) + r + 10}
                    textAnchor="middle" fontSize={7.5} fontFamily="serif"
                    fill={rank > 0 ? color : color + "55"}
                    style={{ userSelect: "none" }}>
                    {shortName}
                  </text>
                )
              })}
            </g>
          </svg>

          {selectedNode && (
            <NodeTooltip
              node={selectedNode}
              rank={nodes[selectedNode.id] || 0}
              canLearn={canLearnNode(selectedNode, nodes) && skillPoints >= selectedNode.cost && (nodes[selectedNode.id] || 0) < selectedNode.maxRank}
              skillPoints={skillPoints}
              onLearn={() => handleLearn(selectedNode.id)}
              onClose={() => setSelected(null)}
            />
          )}

          <div className="absolute top-2 right-2 text-[10px] text-slate-500 font-mono tabular-nums">{Math.round(zoom * 100)}%</div>
        </div>

        {/* Right: Branch Progress + Passives */}
        <div className="md:col-span-5 lg:col-span-4 flex flex-col gap-2.5 lg:min-h-0 lg:overflow-y-auto pr-0.5">
          <div className="grid grid-cols-2 gap-1.5 shrink-0">
            {BRANCH_ORDER.filter(b => b !== "hybrid" && b !== "apex").map(b => {
              const bNodes = SKILL_TREE.filter(n => n.branch === b)
              const learned = bNodes.filter(n => (nodes[n.id] || 0) > 0).length
              const color = BRANCH_COLOR[b]
              return (
                <button key={b} type="button"
                  className={cn(
                    "rounded-lg border p-2 flex items-center gap-2 cursor-pointer transition-colors text-left",
                    filterBranch === b ? "border-white/40 bg-white/10" : "border-border/35 bg-card/30 hover:border-border/60"
                  )}
                  onClick={() => setFilterBranch(filterBranch === b ? null : b)}>
                  <div className="size-2.5 rounded-full shrink-0" style={{ background: color, boxShadow: `0 0 6px ${color}88` }} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-bold truncate" style={{ color }}>{BRANCH_LABEL[b]}</p>
                    <div className="flex items-center gap-1 mt-0.5">
                      <div className="flex gap-px flex-1">
                        {bNodes.map(n => (
                          <div key={n.id} className="h-1 flex-1 rounded-full"
                            style={{ background: (nodes[n.id] || 0) > 0 ? color : color + "20" }} />
                        ))}
                      </div>
                      <span className="text-[9px] text-muted-foreground ml-1 tabular-nums">{learned}/{bNodes.length}</span>
                    </div>
                  </div>
                </button>
              )
            })}
            {(() => {
              const apexNodes = SKILL_TREE.filter(n => n.branch === "apex")
              const learned = apexNodes.filter(n => (nodes[n.id] || 0) > 0).length
              const hyNodes = SKILL_TREE.filter(n => n.branch === "hybrid" && n.id !== "nexus")
              const hyLearned = hyNodes.filter(n => (nodes[n.id] || 0) > 0).length
              const color = BRANCH_COLOR.apex
              return (
                <div className="col-span-2 rounded-lg border p-2 flex items-center gap-2" style={{ borderColor: color + "44", background: color + "08" }}>
                  <div className="size-2.5 rounded-full shrink-0" style={{ background: color, boxShadow: `0 0 6px ${color}99` }} />
                  <div className="min-w-0 flex-1 flex items-center justify-between">
                    <p className="text-[10px] font-bold" style={{ color }}>Apex · Hybrid</p>
                    <p className="text-[9px] text-muted-foreground tabular-nums">{learned}/{apexNodes.length} Apex · {hyLearned}/{hyNodes.length} Hybrid</p>
                  </div>
                </div>
              )
            })()}
          </div>

          <PassivesSummary nodes={nodes} />
        </div>
      </div>
    </div>
  )
}
