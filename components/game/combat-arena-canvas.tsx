"use client"

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react"
import type { ProjectileKind, UltCutsceneKind } from "@/lib/game/vfx/skill-vfx-map"
import type { VfxEvent } from "@/hooks/use-vfx"

export interface ArenaProjectileRequest {
  kind: ProjectileKind
  fromX: number
  fromY: number
  toX: number
  toY: number
  durationMs?: number
  color?: string
}

export interface ArenaShockwaveRequest {
  x: number
  y: number
  color: string
  maxRadius?: number
}

export interface ArenaEffectRequest {
  event: VfxEvent
  x: number
  y: number
  w?: number
  h?: number
  side?: "player" | "enemy"
  fromX?: number
  fromY?: number
  isCrit?: boolean
  tintColor?: string
}

export interface ArenaFloatingTextRequest {
  x: number
  y: number
  text: string
  color: string
  variant?: "normal" | "crit" | "heal" | "dot" | "miss"
}

export interface ArenaUltCutsceneRequest {
  theme: UltCutsceneKind
  skillId?: string
  color: string
  casterX: number
  casterY: number
  targetX?: number
  targetY?: number
  casterSide: "player" | "enemy"
  durationMs?: number
}

export interface CombatArenaCanvasHandle {
  launchProjectile: (req: ArenaProjectileRequest) => void
  spawnShockwave: (req: ArenaShockwaveRequest) => void
  spawnEffect: (req: ArenaEffectRequest) => void
  spawnFloatingText: (req: ArenaFloatingTextRequest) => void
  triggerImpactFlash: (color: string, intensity?: number) => void
  playUltCutscene: (req: ArenaUltCutsceneRequest) => void
}

interface ActiveProjectile {
  kind: ProjectileKind
  fromX: number
  fromY: number
  toX: number
  toY: number
  startMs: number
  durationMs: number
  color: string
  arcOffset: number
  boltPts?: [number, number][]
  detonated?: boolean
}

interface ActiveShockwave {
  x: number
  y: number
  color: string
  startMs: number
  durationMs: number
  maxRadius: number
}

type SlashKind =
  | "crescent"
  | "cross"
  | "flurry"
  | "claws"
  | "fangs"
  | "sky_bolt"
  | "holy_pillar"
  | "void_vortex"
  | "fire_burst"
  | "ice_burst"
  | "earth_crack"
  | "arrow_rain"
  | "shield_hex"
  | "heal_aura"
  | "stun_orbit"
  | "miss_whoosh"
  | "dragon_cone"
  | "cannon_boom"
  | "poison_plume"
  | "death_shatter"
  | "impact_star"

interface ActiveSlashEffect {
  kind: SlashKind
  x: number
  y: number
  scale: number
  dir: number // +1 facing right, -1 facing left
  color: string
  color2: string
  startMs: number
  durationMs: number
  seed: number
  boltPts?: [number, number][]
}

interface ActiveParticle {
  x: number
  y: number
  vx: number
  vy: number
  gravity: number
  drag: number
  size: number
  color: string
  shape: "spark" | "dot" | "shard" | "ring" | "ember"
  angle: number
  spin: number
  startMs: number
  durationMs: number
}

interface ActiveFloatingText {
  x: number
  y: number
  vx: number
  vy: number
  text: string
  color: string
  variant: "normal" | "crit" | "heal" | "dot" | "miss"
  startMs: number
  durationMs: number
}

interface ActiveFlash {
  color: string
  intensity: number
  startMs: number
  durationMs: number
}

interface ActiveUltCutscene {
  theme: UltCutsceneKind
  skillId: string
  color: string
  casterX: number
  casterY: number
  targetX: number
  targetY: number
  casterSide: "player" | "enemy"
  startMs: number
  durationMs: number
  seed: number
}

const MAX_PROJECTILES = 28
const MAX_SHOCKWAVES  = 12
const MAX_EFFECTS     = 44
const MAX_PARTICLES   = 180
const MAX_FLOATS      = 24

function isMotionDisabled(): boolean {
  if (typeof window === "undefined") return true
  if (document.documentElement.classList.contains("perf-mode")) return false
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false
}

function isPerfMode(): boolean {
  return typeof document !== "undefined" && document.documentElement.classList.contains("perf-mode")
}

function eventToColors(ev: VfxEvent, tint?: string): [string, string] {
  switch (ev) {
    case "attack":       return [tint ?? "#fbbf24", "#ffffff"]
    case "crit":         return ["#fbbf24", "#fef08a"]
    case "slash_heavy":  return [tint ?? "#f43f5e", "#fef08a"]
    case "multi_hit":    return [tint ?? "#38bdf8", "#f8fafc"]
    case "claw_rake":    return ["#ef4444", "#fca5a5"]
    case "bite_fangs":   return ["#dc2626", "#fef2f2"]
    case "bleed_splash": return ["#e11d48", "#fda4af"]
    case "fire_nova":
    case "boss_inferno":
    case "dragon_roar":  return ["#f97316", "#fde047"]
    case "ice_shatter":
    case "boss_frost":   return ["#38bdf8", "#e0f2fe"]
    case "thunder":
    case "boss_storm":   return ["#facc15", "#38bdf8"]
    case "void_rift":
    case "boss_abyss":
    case "boss_reaper":
    case "skill_dark":
    case "shadow_step":  return ["#a855f7", "#f43f5e"]
    case "holy_light":
    case "resurrection": return ["#fde047", "#ffffff"]
    case "heal":
    case "heal_self":    return ["#4ade80", "#bbf7d0"]
    case "shield_gain":
    case "shield_hit":   return ["#38bdf8", "#bae6fd"]
    case "buff":         return ["#fbbf24", "#6ee7b7"]
    case "debuff":       return ["#c084fc", "#f43f5e"]
    case "poison_cloud":
    case "boss_plague":
    case "dot_poison":   return ["#22c55e", "#bef264"]
    case "dot_burn":     return ["#fb923c", "#fde047"]
    case "dot_bleed":    return ["#f43f5e", "#fda4af"]
    case "arrow_volley":
    case "arrow_shot":   return ["#38bdf8", "#fef08a"]
    case "cannon_blast": return ["#fb923c", "#fef08a"]
    case "earth_quake":  return ["#d97706", "#fde68a"]
    case "cyber_blast":  return ["#22d3ee", "#e0f2fe"]
    case "time_warp":    return ["#2dd4bf", "#c4b5fd"]
    case "stun":         return ["#facc15", "#ffffff"]
    case "miss":         return ["#93c5fd", "#e0f2fe"]
    case "death":        return ["#94a3b8", "#f43f5e"]
    default:             return [tint ?? "#a78bfa", "#ffffff"]
  }
}

function eventToSlashKind(ev: VfxEvent): SlashKind {
  switch (ev) {
    case "attack":       return "crescent"
    case "crit":         return "cross"
    case "slash_heavy":  return "cross"
    case "multi_hit":    return "flurry"
    case "claw_rake":    return "claws"
    case "bite_fangs":   return "fangs"
    case "bleed_splash": return "claws"
    case "thunder":
    case "boss_storm":   return "sky_bolt"
    case "holy_light":
    case "resurrection": return "holy_pillar"
    case "void_rift":
    case "boss_abyss":
    case "boss_reaper":
    case "soul_drain":
    case "shadow_step":
    case "skill_dark":   return "void_vortex"
    case "fire_nova":
    case "boss_inferno": return "fire_burst"
    case "dragon_roar":  return "dragon_cone"
    case "ice_shatter":
    case "boss_frost":   return "ice_burst"
    case "earth_quake":  return "earth_crack"
    case "arrow_volley":
    case "arrow_shot":   return "arrow_rain"
    case "cannon_blast": return "cannon_boom"
    case "poison_cloud":
    case "boss_plague":
    case "dot_poison":   return "poison_plume"
    case "shield_gain":
    case "shield_hit":   return "shield_hex"
    case "heal":
    case "heal_self":
    case "buff":         return "heal_aura"
    case "stun":         return "stun_orbit"
    case "miss":         return "miss_whoosh"
    case "death":        return "death_shatter"
    case "dot_burn":     return "fire_burst"
    case "dot_bleed":    return "claws"
    default:             return "impact_star"
  }
}

export const CombatArenaCanvas = forwardRef<CombatArenaCanvasHandle>(function CombatArenaCanvas(_, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const dprRef    = useRef(1)
  const projRef   = useRef<ActiveProjectile[]>([])
  const waveRef   = useRef<ActiveShockwave[]>([])
  const slashRef  = useRef<ActiveSlashEffect[]>([])
  const partRef   = useRef<ActiveParticle[]>([])
  const floatRef  = useRef<ActiveFloatingText[]>([])
  const flashRef  = useRef<ActiveFlash | null>(null)
  const ultRef    = useRef<ActiveUltCutscene | null>(null)
  const rafRef    = useRef<number | null>(null)
  const ctxRef    = useRef<CanvasRenderingContext2D | null>(null)

  const syncSize = () => {
    const c = canvasRef.current
    if (!c) return
    const rect = c.getBoundingClientRect()
    const cssW = Math.max(1, Math.round(rect.width || c.clientWidth || c.offsetWidth))
    const cssH = Math.max(1, Math.round(rect.height || c.clientHeight || c.offsetHeight))
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    dprRef.current = dpr
    const targetW = Math.round(cssW * dpr)
    const targetH = Math.round(cssH * dpr)
    if (c.width !== targetW || c.height !== targetH) {
      c.width = targetW
      c.height = targetH
    }
  }

  const pushParticles = (
    x: number,
    y: number,
    count: number,
    color1: string,
    color2: string,
    speed: number,
    shape: ActiveParticle["shape"] = "spark",
    gravity = 0,
    dur = 420,
    sizeBase = 3,
  ) => {
    if (isPerfMode() && count > 4) count = Math.ceil(count / 2)
    const now = performance.now()
    const batch: ActiveParticle[] = []
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2
      const sp = speed * (0.45 + Math.random() * 0.9)
      batch.push({
        x: x + (Math.random() - 0.5) * 8,
        y: y + (Math.random() - 0.5) * 8,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        gravity,
        drag: 0.93,
        size: sizeBase * (0.7 + Math.random() * 0.7),
        color: i % 2 === 0 ? color1 : color2,
        shape,
        angle: a,
        spin: (Math.random() - 0.5) * 0.25,
        startMs: now,
        durationMs: dur * (0.75 + Math.random() * 0.45),
      })
    }
    partRef.current = [...partRef.current.slice(-(MAX_PARTICLES - batch.length)), ...batch]
  }

  const startLoop = () => {
    if (rafRef.current !== null) return

    const tick = (now: number) => {
      const c = canvasRef.current
      if (!c || !c.isConnected) {
        rafRef.current = null
        projRef.current = []
        waveRef.current = []
        slashRef.current = []
        partRef.current = []
        floatRef.current = []
        flashRef.current = null
        ultRef.current = null
        return
      }
      if (!ctxRef.current) {
        ctxRef.current = c.getContext("2d", { alpha: true })
      }
      const ctx = ctxRef.current
      if (!ctx) {
        rafRef.current = null
        return
      }

      // Guarantee exact 1:1 CSS-pixel-to-backing-store ratio so shapes never stretch horizontally
      syncSize()
      const dpr = dprRef.current
      const cssW = c.width / dpr
      const cssH = c.height / dpr
      const minDim = Math.min(cssW, cssH)
      const uScale = Math.max(0.54, Math.min(1.22, minDim / 320))

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, cssW, cssH)

      // -1. Ultimate Cutscene Cinematic Layer (16 bespoke choreographies)
      if (ultRef.current) {
        const u = ultRef.current
        const p = Math.max(0, (now - u.startMs) / Math.max(1, u.durationMs))
        if (p >= 1) {
          ultRef.current = null
        } else {
          const env = p < 0.14 ? p / 0.14 : p > 0.82 ? Math.max(0, (1 - p) / 0.18) : 1
          const tx = u.targetX > 0 ? u.targetX : (u.casterSide === "player" ? cssW * 0.72 : cssW * 0.28)
          const ty = u.targetY > 0 ? u.targetY : cssH * 0.5
          const cx = u.casterX > 0 ? u.casterX : (u.casterSide === "player" ? cssW * 0.26 : cssW * 0.74)
          const cy = u.casterY > 0 ? u.casterY : cssH * 0.5
          const dir = u.casterSide === "enemy" ? -1 : 1
          const perf = isPerfMode()

          // Dark cinematic scrim + letterbox bars
          ctx.save()
          ctx.globalAlpha = 0.62 * env
          ctx.fillStyle = "#040611"
          ctx.fillRect(0, 0, cssW, cssH)
          const barH = Math.max(8, cssH * 0.075 * env)
          ctx.globalAlpha = 0.88 * env
          ctx.fillStyle = "#020308"
          ctx.fillRect(0, 0, cssW, barH)
          ctx.fillRect(0, cssH - barH, cssW, barH)
          ctx.restore()

          ctx.save()
          ctx.globalCompositeOperation = "lighter"

          switch (u.theme) {
            case "thunder_oath": {
              // Storm canopy flash + 3 sky-splitting bolts + spinning electric sigil
              ctx.globalAlpha = 0.45 * env
              const sky = ctx.createLinearGradient(0, 0, 0, cssH * 0.42)
              sky.addColorStop(0, "#1e1b4b")
              sky.addColorStop(1, "transparent")
              ctx.fillStyle = sky
              ctx.fillRect(0, 0, cssW, cssH * 0.42)

              // Spinning thunder rune around target
              ctx.save()
              ctx.translate(tx, ty)
              ctx.rotate(p * Math.PI * 3)
              const sigR = Math.max(12, Math.min(cssW, cssH) * 0.24 * Math.min(1, p * 2.2))
              ctx.globalAlpha = 0.78 * env
              ctx.strokeStyle = "#fde047"
              ctx.lineWidth = 2.5
              ctx.beginPath()
              ctx.arc(0, 0, sigR, 0, Math.PI * 2)
              ctx.stroke()
              ctx.beginPath()
              for (let k = 0; k < 6; k++) {
                const a = (k / 6) * Math.PI * 2
                const px = Math.cos(a) * sigR
                const py = Math.sin(a) * sigR
                if (k === 0) ctx.moveTo(px, py)
                else ctx.lineTo(px, py)
              }
              ctx.closePath()
              ctx.strokeStyle = "#38bdf8"
              ctx.stroke()
              ctx.restore()

              // 3 staggered massive sky bolts
              ;[0.12, 0.34, 0.56].forEach((st, idx) => {
                const bp = (p - st) / 0.34
                if (bp < 0 || bp > 1) return
                const bx = tx + (idx - 1) * Math.round(46 * uScale)
                const segs = 9
                ctx.beginPath()
                ctx.moveTo(bx - 24 * uScale * dir, 0)
                for (let i = 1; i < segs; i++) {
                  const s = i / segs
                  const j = Math.sin(i * 9.3 + idx * 7 + u.seed * 20) * 20 * uScale
                  ctx.lineTo(bx + j, ty * s + (1 - s) * 6)
                }
                ctx.lineTo(bx, Math.min(cssH - 6, ty + 14 * uScale))
                ctx.globalAlpha = (1 - bp) * 0.55
                ctx.strokeStyle = "#38bdf8"
                ctx.lineWidth = Math.max(6, 12 * uScale)
                ctx.lineCap = "round"
                ctx.lineJoin = "round"
                ctx.stroke()
                ctx.globalAlpha = 1 - bp
                ctx.strokeStyle = "#fef9c3"
                ctx.lineWidth = Math.max(2, 3.6 * uScale)
                ctx.stroke()
              })
              break
            }

            case "void_eclipse": {
              // Giant descending eclipse moon + twin diagonal crescent scythe tears
              const ex = cssW * 0.5
              const ey = cssH * 0.46
              const moonR = Math.max(16, Math.min(cssW, cssH) * 0.26 * Math.min(1, p * 2.4))
              ctx.save()
              ctx.globalCompositeOperation = "source-over"
              ctx.globalAlpha = 0.92 * env
              ctx.beginPath()
              ctx.arc(ex, ey, moonR, 0, Math.PI * 2)
              ctx.fillStyle = "#090212"
              ctx.fill()
              ctx.restore()

              ctx.globalAlpha = 0.9 * env
              ctx.beginPath()
              ctx.arc(ex, ey, moonR + 4, 0, Math.PI * 2)
              ctx.strokeStyle = "#c026d3"
              ctx.lineWidth = Math.max(2.5, 4.5 * uScale)
              ctx.stroke()
              ctx.beginPath()
              ctx.arc(ex, ey, Math.max(8, moonR * 1.25), p * 4, p * 4 + Math.PI * 1.4)
              ctx.strokeStyle = "#f43f5e"
              ctx.lineWidth = Math.max(1.8, 2.8 * uScale)
              ctx.stroke()

              const sliceP = Math.max(0, Math.min(1, (p - 0.35) / 0.45))
              if (sliceP > 0) {
                const maxSlice = Math.min(cssW * 0.38, minDim * 0.95)
                for (const sgn of [-1, 1]) {
                  ctx.save()
                  ctx.translate(tx, ty)
                  ctx.rotate(sgn * 0.62)
                  const sl = Math.max(20, maxSlice * sliceP)
                  ctx.globalAlpha = (1 - sliceP * 0.5) * env
                  ctx.beginPath()
                  ctx.moveTo(-sl, 0)
                  ctx.lineTo(sl, 0)
                  ctx.strokeStyle = sgn < 0 ? "#e879f9" : "#fb7185"
                  ctx.lineWidth = Math.max(2, (1 - sliceP) * 16 * uScale)
                  ctx.lineCap = "round"
                  ctx.stroke()
                  ctx.restore()
                }
              }
              break
            }

            case "glacial_prison": {
              // Frost mandala + rising ice obelisk cage + shatter burst
              const iceOpen = Math.min(1, p / 0.38)
              const shatter = Math.max(0, (p - 0.62) / 0.38)
              ctx.save()
              ctx.translate(tx, ty)
              ctx.rotate(p * 1.2)
              const rad = Math.max(12, Math.min(cssW, cssH) * 0.28 * iceOpen)
              ctx.globalAlpha = 0.8 * env * (1 - shatter * 0.6)
              for (let k = 0; k < 6; k++) {
                ctx.rotate(Math.PI / 3)
                ctx.beginPath()
                ctx.moveTo(0, 0)
                ctx.lineTo(rad, 0)
                ctx.moveTo(rad * 0.55, -rad * 0.14)
                ctx.lineTo(rad * 0.72, 0)
                ctx.lineTo(rad * 0.55, rad * 0.14)
                ctx.strokeStyle = "#7dd3fc"
                ctx.lineWidth = Math.max(1.5, 2.4 * uScale)
                ctx.stroke()
              }
              ctx.restore()

              // Rising crystalline ice spires
              const spireN = perf ? 4 : 7
              for (let i = 0; i < spireN; i++) {
                const ox = tx + (i - (spireN - 1) / 2) * 26 * uScale
                const h = Math.max(8, (54 + (i % 2) * 24) * uScale * iceOpen * (1 - shatter * 0.7))
                const spread = shatter * (i - (spireN - 1) / 2) * 22 * uScale
                const baseY = Math.min(cssH - 6, ty + 28 * uScale)
                ctx.globalAlpha = (0.85 - shatter * 0.8) * env
                ctx.beginPath()
                ctx.moveTo(ox + spread, baseY - h)
                ctx.lineTo(ox + spread - 10 * uScale, baseY)
                ctx.lineTo(ox + spread + 10 * uScale, baseY)
                ctx.closePath()
                ctx.fillStyle = i % 2 === 0 ? "#38bdf8" : "#e0f2fe"
                ctx.fill()
              }
              break
            }

            case "dragon_ascension": {
              // Glowing vertical dragon-eye slit + fiery dragon-breath wave cone
              const eyeEnv = p < 0.45 ? Math.min(1, p / 0.18) : Math.max(0, 1 - (p - 0.45) / 0.25)
              if (eyeEnv > 0) {
                const ex = cssW * 0.5
                const ey = cssH * 0.36
                ctx.save()
                ctx.translate(ex, ey)
                ctx.globalAlpha = 0.92 * eyeEnv
                ctx.beginPath()
                ctx.ellipse(0, 0, Math.max(14, 58 * uScale * eyeEnv), Math.max(6, 24 * uScale * eyeEnv), 0, 0, Math.PI * 2)
                ctx.fillStyle = "#f97316"
                ctx.fill()
                ctx.beginPath()
                ctx.ellipse(0, 0, Math.max(2, 7 * uScale * eyeEnv), Math.max(6, 21 * uScale * eyeEnv), 0, 0, Math.PI * 2)
                ctx.fillStyle = "#fef08a"
                ctx.fill()
                ctx.restore()
              }
              const breathP = Math.max(0, Math.min(1, (p - 0.26) / 0.62))
              if (breathP > 0) {
                const bx = cx + (tx - cx) * breathP
                const by = cy + (ty - cy) * breathP
                const breathR = Math.max(18, Math.min(145, minDim * 0.46) * breathP)
                const g = ctx.createRadialGradient(bx, by, 4, bx, by, breathR)
                g.addColorStop(0, "#fef08a")
                g.addColorStop(0.45, "#f97316")
                g.addColorStop(1, "transparent")
                ctx.globalAlpha = 0.9 * (1 - breathP * 0.45) * env
                ctx.fillStyle = g
                ctx.beginPath()
                ctx.arc(bx, by, breathR, 0, Math.PI * 2)
                ctx.fill()
              }
              break
            }

            case "starfall_constellation": {
              // Constellation line nodes + raining diagonal meteors (proportional span on wide mobile arenas)
              const spanHalf = Math.min(cssW * 0.34, minDim * 0.95)
              const midX = cssW * 0.5
              const nodes: [number, number][] = [
                [midX - spanHalf * 0.85, cssH * 0.22],
                [midX - spanHalf * 0.42, cssH * 0.14],
                [midX, cssH * 0.26],
                [midX + spanHalf * 0.45, cssH * 0.15],
                [midX + spanHalf * 0.85, cssH * 0.24],
              ]
              const lineP = Math.min(1, p / 0.42)
              ctx.globalAlpha = 0.88 * env
              ctx.strokeStyle = "#67e8f9"
              ctx.lineWidth = Math.max(1.5, 2.2 * uScale)
              ctx.beginPath()
              nodes.forEach(([nx, ny], idx) => {
                if (idx === 0) ctx.moveTo(nx, ny)
                else if (idx / (nodes.length - 1) <= lineP + 0.15) ctx.lineTo(nx, ny)
              })
              ctx.stroke()
              nodes.forEach(([nx, ny]) => {
                ctx.beginPath()
                ctx.arc(nx, ny, Math.max(2.5, 4.2 * uScale), 0, Math.PI * 2)
                ctx.fillStyle = "#ffffff"
                ctx.fill()
              })
              const mCount = perf ? 4 : 7
              for (let i = 0; i < mCount; i++) {
                const mp = Math.max(0, Math.min(1, (p - 0.24 - i * 0.07) / 0.42))
                if (mp <= 0 || mp >= 1) continue
                const sx = tx - 110 * uScale * dir + i * 28 * uScale * dir
                const sy = 8
                const mx = sx + (tx - sx) * mp
                const my = sy + (ty - sy) * mp
                ctx.globalAlpha = (1 - mp * 0.2) * env
                ctx.beginPath()
                ctx.moveTo(mx - 32 * uScale * dir, my - 30 * uScale)
                ctx.lineTo(mx, my)
                ctx.strokeStyle = i % 2 === 0 ? "#38bdf8" : "#fde047"
                ctx.lineWidth = Math.max(2.5, 4.5 * uScale)
                ctx.lineCap = "round"
                ctx.stroke()
                ctx.beginPath()
                ctx.arc(mx, my, Math.max(3, 5 * uScale), 0, Math.PI * 2)
                ctx.fillStyle = "#ffffff"
                ctx.fill()
              }
              break
            }

            case "divine_ascension": {
              // Spinning golden cathedral halo behind caster + descending light pillars
              ctx.save()
              ctx.translate(cx, cy)
              ctx.rotate(p * Math.PI * 1.4)
              const hr = Math.max(16, Math.min(84, minDim * 0.30) * Math.min(1, p * 2.5))
              ctx.globalAlpha = 0.88 * env
              ctx.strokeStyle = "#fde047"
              ctx.lineWidth = Math.max(2, 2.8 * uScale)
              ctx.beginPath()
              ctx.arc(0, 0, hr, 0, Math.PI * 2)
              ctx.stroke()
              for (let k = 0; k < 8; k++) {
                ctx.rotate(Math.PI / 4)
                ctx.beginPath()
                ctx.moveTo(hr * 0.65, 0)
                ctx.lineTo(hr * 1.25, 0)
                ctx.strokeStyle = "#fef9c3"
                ctx.lineWidth = 2
                ctx.stroke()
              }
              ctx.restore()

              // Heaven beams
              const beamGap = Math.min(68, Math.max(28, cssW * 0.065))
              for (let i = 0; i < 3; i++) {
                const bx = (u.skillId === "resurrection" || u.skillId === "dawnRebirth" ? cx : tx) + (i - 1) * beamGap
                const bp = Math.max(0, Math.min(1, (p - 0.18 - i * 0.08) / 0.55))
                if (bp <= 0) continue
                const w = Math.max(8, Math.min(34, minDim * 0.12) * (1 - bp * 0.4))
                const beam = ctx.createLinearGradient(bx - w, 0, bx + w, 0)
                beam.addColorStop(0, "transparent")
                beam.addColorStop(0.5, "#fef08a")
                beam.addColorStop(1, "transparent")
                ctx.globalAlpha = Math.sin(bp * Math.PI) * 0.85
                ctx.fillStyle = beam
                ctx.fillRect(bx - w, 0, w * 2, cssH)
              }
              break
            }

            case "orbital_railgun": {
              // Tactical cyber crosshair lock-on -> blinding horizontal railgun blast
              const lockP = Math.min(1, p / 0.38)
              ctx.save()
              ctx.translate(tx, ty)
              ctx.rotate(-lockP * Math.PI)
              const rr = Math.max(14, Math.min(92, minDim * 0.32) * (1.4 - lockP * 0.7))
              ctx.globalAlpha = 0.9 * env
              ctx.strokeStyle = "#22d3ee"
              ctx.lineWidth = Math.max(1.8, 2.4 * uScale)
              ctx.beginPath()
              ctx.arc(0, 0, rr, 0, Math.PI * 2)
              ctx.stroke()
              ctx.beginPath()
              ctx.moveTo(-rr * 1.3, 0); ctx.lineTo(-rr * 0.5, 0)
              ctx.moveTo(rr * 0.5, 0); ctx.lineTo(rr * 1.3, 0)
              ctx.moveTo(0, -rr * 1.3); ctx.lineTo(0, -rr * 0.5)
              ctx.moveTo(0, rr * 0.5); ctx.lineTo(0, rr * 1.3)
              ctx.stroke()
              ctx.restore()

              const beamP = Math.max(0, (p - 0.36) / 0.56)
              if (beamP > 0) {
                const bh = Math.max(4, Math.min(36, minDim * 0.14) * Math.sin(Math.min(1, beamP) * Math.PI))
                const bg = ctx.createLinearGradient(0, ty - bh, 0, ty + bh)
                bg.addColorStop(0, "transparent")
                bg.addColorStop(0.5, "#ffffff")
                bg.addColorStop(1, "transparent")
                ctx.globalAlpha = 0.96
                ctx.fillStyle = "#22d3ee"
                ctx.fillRect(0, ty - bh * 0.75, cssW, bh * 1.5)
                ctx.fillStyle = bg
                ctx.fillRect(0, ty - bh * 0.38, cssW, bh * 0.76)
              }
              break
            }

            case "time_singularity": {
              // Arcane clock dial spinning + imploding singularity sphere
              const ex = cssW * 0.5
              const ey = cssH * 0.48
              const implode = p < 0.5 ? 1 - p * 0.35 : 0.82 + (p - 0.5) * 1.15
              const dialR = Math.max(14, Math.min(cssW, cssH) * 0.32 * implode)
              ctx.save()
              ctx.translate(ex, ey)
              ctx.globalAlpha = 0.85 * env
              ctx.strokeStyle = "#2dd4bf"
              ctx.lineWidth = Math.max(2, 2.8 * uScale)
              ctx.beginPath()
              ctx.arc(0, 0, dialR, 0, Math.PI * 2)
              ctx.stroke()
              for (let k = 0; k < 12; k++) {
                const a = (k / 12) * Math.PI * 2
                ctx.beginPath()
                ctx.moveTo(Math.cos(a) * dialR * 0.82, Math.sin(a) * dialR * 0.82)
                ctx.lineTo(Math.cos(a) * dialR, Math.sin(a) * dialR)
                ctx.strokeStyle = "#c4b5fd"
                ctx.stroke()
              }
              // Clock hands spinning fast backward
              ctx.beginPath()
              ctx.moveTo(0, 0)
              ctx.lineTo(Math.cos(-p * 18) * dialR * 0.72, Math.sin(-p * 18) * dialR * 0.72)
              ctx.moveTo(0, 0)
              ctx.lineTo(Math.cos(-p * 5) * dialR * 0.48, Math.sin(-p * 5) * dialR * 0.48)
              ctx.strokeStyle = "#ffffff"
              ctx.lineWidth = Math.max(2, 3 * uScale)
              ctx.stroke()
              ctx.restore()
              break
            }

            case "infinite_blade": {
              // High-contrast anime manga crisscross katana cuts centered inside a proportional box (never flattened on wide mobile screens)
              const boxW = Math.min(cssW * 0.88, cssH * 2.1)
              const offX = (cssW - boxW) * 0.5
              const cuts = [
                [0.08, 0.14, 0.92, 0.86, 0.10],
                [0.92, 0.16, 0.10, 0.84, 0.22],
                [0.04, 0.52, 0.96, 0.42, 0.34],
                [0.24, 0.06, 0.76, 0.94, 0.45],
                [0.80, 0.08, 0.26, 0.92, 0.55],
              ]
              for (const [x1, y1, x2, y2, st] of cuts) {
                const cp = Math.max(0, Math.min(1, (p - st) / 0.22))
                if (cp <= 0) continue
                const fadeC = p > 0.72 ? Math.max(0, (1 - p) / 0.28) : 1
                const sx1 = offX + x1 * boxW
                const sx2 = offX + x2 * boxW
                ctx.globalAlpha = fadeC * 0.95
                ctx.beginPath()
                ctx.moveTo(sx1, y1 * cssH)
                ctx.lineTo(sx1 + (sx2 - sx1) * cp, (y1 + (y2 - y1) * cp) * cssH)
                ctx.strokeStyle = u.color
                ctx.lineWidth = Math.max(4, 8.5 * uScale)
                ctx.lineCap = "round"
                ctx.stroke()
                ctx.strokeStyle = "#ffffff"
                ctx.lineWidth = Math.max(1.8, 2.6 * uScale)
                ctx.stroke()
              }
              break
            }

            case "naval_broadside": {
              // Maritime wave crests + 4 parabolic flaming cannonball salvos
              ctx.globalAlpha = 0.68 * env
              ctx.beginPath()
              ctx.moveTo(0, cssH)
              const waveAmp = Math.max(5, cssH * 0.035)
              for (let x = 0; x <= cssW; x += 28) {
                ctx.lineTo(x, cssH * 0.85 + Math.sin(x * 0.03 + p * 9) * waveAmp)
              }
              ctx.lineTo(cssW, cssH)
              ctx.closePath()
              ctx.fillStyle = "#0ea5e955"
              ctx.fill()

              const arcPeak = Math.min(88, cssH * 0.34)
              for (let i = 0; i < 4; i++) {
                const sp = Math.max(0, (p - 0.16 - i * 0.12) / 0.45)
                if (sp <= 0 || sp >= 1) continue
                const txI = tx + (i - 1.5) * 26 * uScale
                const tyI = ty + ((i % 2) - 0.5) * 28 * uScale
                const bx = cx + (txI - cx) * sp
                const by = cy + (tyI - cy) * sp - Math.sin(sp * Math.PI) * arcPeak
                ctx.globalAlpha = env
                ctx.beginPath()
                ctx.arc(bx, by, Math.max(5, 9.5 * uScale), 0, Math.PI * 2)
                ctx.fillStyle = "#fb923c"
                ctx.fill()
                ctx.beginPath()
                ctx.arc(bx, by, Math.max(2.5, 4.8 * uScale), 0, Math.PI * 2)
                ctx.fillStyle = "#fef08a"
                ctx.fill()
              }
              break
            }

            case "leviathan_tsunami": {
              // Sweeping crashing giant tidal wave crest across arena
              const wx = (dir > 0 ? -0.15 + p * 1.25 : 1.15 - p * 1.25) * cssW
              const waveR = Math.max(22, cssH * 0.40)
              const grad = ctx.createRadialGradient(wx, cssH * 0.52, 8, wx, cssH * 0.52, waveR * 1.2)
              grad.addColorStop(0, "#e0f2fe")
              grad.addColorStop(0.45, "#06b6d4")
              grad.addColorStop(1, "transparent")
              ctx.globalAlpha = 0.82 * env
              ctx.fillStyle = grad
              ctx.beginPath()
              ctx.arc(wx, cssH * 0.52, waveR, 0, Math.PI * 2)
              ctx.fill()
              break
            }

            case "world_tree_bloom": {
              // Expanding emerald tree-root ring + blooming golden/emerald petal burst
              const grow = Math.min(1, p / 0.55)
              ctx.save()
              ctx.translate(cssW * 0.5, cssH * 0.54)
              ctx.globalAlpha = 0.82 * env
              const trunkR = Math.max(14, Math.min(cssW, cssH) * 0.34 * grow)
              for (let k = 0; k < 10; k++) {
                const a = (k / 10) * Math.PI * 2 + p * 1.1
                ctx.beginPath()
                ctx.moveTo(0, 0)
                ctx.quadraticCurveTo(
                  Math.cos(a + 0.35) * trunkR * 0.6,
                  Math.sin(a + 0.35) * trunkR * 0.6,
                  Math.cos(a) * trunkR,
                  Math.sin(a) * trunkR,
                )
                ctx.strokeStyle = k % 2 === 0 ? "#4ade80" : "#bbf7d0"
                ctx.lineWidth = Math.max(1.8, 2.8 * uScale)
                ctx.stroke()
              }
              ctx.restore()
              break
            }

            case "plague_apocalypse": {
              // Forbidden toxic alchemy seal + billowing neon-green/violet miasma orbs
              ctx.save()
              ctx.translate(tx, ty)
              ctx.rotate(-p * Math.PI * 1.6)
              const pr = Math.max(16, Math.min(90, minDim * 0.30) * Math.min(1, p * 2.2))
              ctx.globalAlpha = 0.84 * env
              ctx.strokeStyle = "#4ade80"
              ctx.lineWidth = Math.max(1.8, 2.6 * uScale)
              ctx.beginPath()
              ctx.arc(0, 0, pr, 0, Math.PI * 2)
              ctx.stroke()
              ctx.strokeRect(-pr * 0.64, -pr * 0.64, pr * 1.28, pr * 1.28)
              ctx.rotate(Math.PI / 4)
              ctx.strokeStyle = "#a855f7"
              ctx.strokeRect(-pr * 0.64, -pr * 0.64, pr * 1.28, pr * 1.28)
              ctx.restore()
              break
            }

            case "abyssal_scythe": {
              // Colossal sweeping spectral reaper scythe crescent
              const sweepP = Math.max(0, Math.min(1, (p - 0.14) / 0.62))
              if (sweepP > 0) {
                const rad = Math.max(30, Math.min(cssW, cssH) * 0.42)
                const a0 = -Math.PI * 0.85
                const a1 = a0 + Math.PI * 1.35 * sweepP
                ctx.save()
                ctx.translate(tx, ty)
                ctx.globalAlpha = 0.92 * env
                ctx.beginPath()
                ctx.arc(0, 0, rad, a0, a1)
                ctx.strokeStyle = "#e11d48"
                ctx.lineWidth = Math.max(6, 18 * uScale * (1 - sweepP * 0.35))
                ctx.lineCap = "round"
                ctx.stroke()
                ctx.beginPath()
                ctx.arc(0, 0, Math.max(10, rad * 0.96), a0 + 0.1, a1)
                ctx.strokeStyle = "#fbcfe8"
                ctx.lineWidth = Math.max(2, 4.5 * uScale)
                ctx.stroke()
                ctx.restore()
              }
              break
            }

            case "cosmic_shatter": {
              // Stained-glass dimensional fracture lines radiating proportionally from center
              const burst = Math.max(0, (p - 0.5) * 32 * uScale)
              ctx.save()
              ctx.translate(cssW * 0.5, cssH * 0.5)
              ctx.globalAlpha = 0.88 * env
              const arms = perf ? 6 : 10
              const maxLen = Math.min(Math.max(cssW, cssH) * 0.5, minDim * 1.45)
              for (let i = 0; i < arms; i++) {
                const a = (i / arms) * Math.PI * 2 + u.seed * 3
                const len = Math.max(20, maxLen * Math.min(1, p * 2.4))
                ctx.beginPath()
                ctx.moveTo(Math.cos(a) * burst, Math.sin(a) * burst)
                ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len)
                ctx.strokeStyle = i % 3 === 0 ? "#e879f9" : i % 3 === 1 ? "#38bdf8" : "#fde047"
                ctx.lineWidth = Math.max(2, 3 * uScale)
                ctx.stroke()
              }
              ctx.restore()
              break
            }

            case "crimson_frenzy":
            default: {
              // Glowing predatory beast eyes / triple claw tear scaled to arena height
              const eyeEnv = p < 0.42 ? Math.min(1, p / 0.16) : Math.max(0, 1 - (p - 0.42) / 0.25)
              if (eyeEnv > 0) {
                for (const sgn of [-1, 1]) {
                  ctx.globalAlpha = 0.9 * eyeEnv
                  ctx.beginPath()
                  ctx.ellipse(cssW * 0.5 + sgn * 32 * uScale, cssH * 0.34, Math.max(5, 16 * uScale * eyeEnv), Math.max(2.5, 5.5 * uScale * eyeEnv), sgn * -0.25, 0, Math.PI * 2)
                  ctx.fillStyle = u.color
                  ctx.fill()
                }
              }
              const tearP = Math.max(0, Math.min(1, (p - 0.24) / 0.52))
              if (tearP > 0) {
                const rx = 74 * uScale
                const ry = 50 * uScale
                for (let k = -1; k <= 1; k++) {
                  ctx.globalAlpha = (1 - tearP * 0.3) * env
                  ctx.beginPath()
                  ctx.moveTo(tx - rx * dir, ty + k * 19 * uScale - ry)
                  ctx.lineTo(tx - rx * dir + rx * 2 * dir * tearP, ty + k * 19 * uScale - ry + ry * 2 * tearP)
                  ctx.strokeStyle = k === 0 ? "#ffffff" : u.color
                  ctx.lineWidth = Math.max(2.2, (k === 0 ? 6.5 : 4) * uScale)
                  ctx.lineCap = "round"
                  ctx.stroke()
                }
              }
              break
            }
          }

          ctx.restore()
        }
      }

      // 0. Full-arena impact flash (directional radial pulse)
      if (flashRef.current) {
        const fl = flashRef.current
        const p = Math.max(0, (now - fl.startMs) / Math.max(1, fl.durationMs))
        if (p >= 1) {
          flashRef.current = null
        } else {
          ctx.save()
          ctx.globalCompositeOperation = "lighter"
          ctx.globalAlpha = Math.max(0, (1 - p) * fl.intensity)
          const grad = ctx.createRadialGradient(
            cssW * 0.5,
            cssH * 0.45,
            20,
            cssW * 0.5,
            cssH * 0.45,
            Math.max(24, Math.max(cssW, cssH) * 0.65),
          )
          grad.addColorStop(0, fl.color)
          grad.addColorStop(1, "transparent")
          ctx.fillStyle = grad
          ctx.fillRect(0, 0, cssW, cssH)
          ctx.restore()
        }
      }

      // 1. Shockwaves
      const aliveWaves: ActiveShockwave[] = []
      for (const wv of waveRef.current) {
        const p = Math.max(0, (now - wv.startMs) / Math.max(1, wv.durationMs))
        if (p >= 1) continue
        aliveWaves.push(wv)
        const ease = Math.max(0, 1 - Math.pow(1 - Math.min(1, p), 2.4))
        const r = Math.max(0.5, 10 + wv.maxRadius * ease)
        ctx.save()
        ctx.globalCompositeOperation = "lighter"
        ctx.globalAlpha = Math.max(0, 1 - p) * 0.85
        ctx.beginPath()
        ctx.arc(wv.x, wv.y, r, 0, Math.PI * 2)
        ctx.strokeStyle = wv.color
        ctx.lineWidth = Math.max(1.4, (1 - p) * 6.5)
        ctx.stroke()

        ctx.beginPath()
        ctx.arc(wv.x, wv.y, Math.max(0.5, r * 0.68), 0, Math.PI * 2)
        ctx.strokeStyle = "#ffffff"
        ctx.globalAlpha = Math.max(0, 1 - p) * 0.52
        ctx.lineWidth = Math.max(1, (1 - p) * 2.5)
        ctx.stroke()
        ctx.restore()
      }
      waveRef.current = aliveWaves

      // 2. Arena-scale Slash & Skill VFX
      const aliveSlash: ActiveSlashEffect[] = []
      for (const ef of slashRef.current) {
        const p = Math.max(0, (now - ef.startMs) / Math.max(1, ef.durationMs))
        if (p >= 1) continue
        aliveSlash.push(ef)

        const s = Math.max(0.1, ef.scale)
        const fade = p < 0.2 ? Math.max(0, p / 0.2) : Math.max(0, 1 - (p - 0.2) / 0.8)
        const snap = Math.max(0, 1 - Math.pow(1 - Math.min(1, p * 1.45), 3))

        ctx.save()
        ctx.translate(ef.x, ef.y)
        ctx.globalCompositeOperation = "lighter"

        switch (ef.kind) {
          case "crescent": {
            const rot = (ef.seed - 0.5) * 0.85 - 0.35 * ef.dir
            ctx.rotate(rot)
            const rad = Math.max(0.5, 54 * s)
            const startA = -Math.PI * 0.58 + (1 - snap) * 0.35
            const endA   = startA + Math.PI * 1.15 * snap
            // Outer elemental sweep
            ctx.globalAlpha = fade * 0.72
            ctx.beginPath()
            ctx.arc(-10 * ef.dir, 0, rad, startA, endA)
            ctx.strokeStyle = ef.color
            ctx.lineWidth = Math.max(0.5, (1 - p * 0.5) * 14 * s)
            ctx.lineCap = "round"
            ctx.stroke()
            // White-hot blade edge
            ctx.globalAlpha = fade * 0.96
            ctx.beginPath()
            ctx.arc(-8 * ef.dir, 0, Math.max(0.5, rad * 0.98), startA + 0.08, endA)
            ctx.strokeStyle = ef.color2
            ctx.lineWidth = Math.max(0.5, (1 - p * 0.5) * 4.5 * s)
            ctx.stroke()
            break
          }

          case "cross": {
            const rad = 64 * s
            for (let k = 0; k < 2; k++) {
              const prog = Math.max(0, Math.min(1, (p - k * 0.14) / 0.78))
              if (prog <= 0) continue
              const alpha = (1 - prog) * 0.95
              const angle = (k === 0 ? -0.65 : 0.65) + (ef.seed - 0.5) * 0.25
              const len = rad * (0.55 + prog * 0.65)
              ctx.save()
              ctx.rotate(angle)
              ctx.globalAlpha = alpha * 0.65
              ctx.beginPath()
              ctx.moveTo(-len, 0)
              ctx.quadraticCurveTo(0, -10 * s, len, 0)
              ctx.quadraticCurveTo(0, 10 * s, -len, 0)
              ctx.fillStyle = ef.color
              ctx.fill()

              ctx.globalAlpha = alpha
              ctx.beginPath()
              ctx.moveTo(-len * 0.95, 0)
              ctx.lineTo(len * 0.95, 0)
              ctx.strokeStyle = "#ffffff"
              ctx.lineWidth = Math.max(1.5, (1 - prog) * 4 * s)
              ctx.lineCap = "round"
              ctx.stroke()
              ctx.restore()
            }
            // Central burst star
            ctx.globalAlpha = Math.max(0, (1 - p) * 0.8)
            ctx.beginPath()
            ctx.arc(0, 0, Math.max(0.5, (12 + 24 * snap) * s), 0, Math.PI * 2)
            ctx.fillStyle = ef.color2 + "44"
            ctx.fill()
            break
          }

          case "flurry": {
            const angles = [-0.75, 0.25, -0.25, 0.85]
            for (let i = 0; i < angles.length; i++) {
              const localP = (p - i * 0.14) / 0.45
              if (localP <= 0 || localP >= 1) continue
              const l = (45 + i * 7) * s
              ctx.save()
              ctx.translate(((i % 2) - 0.5) * 20 * s, ((i - 1.5) * 10) * s)
              ctx.rotate(angles[i])
              ctx.globalAlpha = (1 - localP) * 0.9
              ctx.beginPath()
              ctx.moveTo(-l * localP, 0)
              ctx.lineTo(l, 0)
              ctx.strokeStyle = ef.color
              ctx.lineWidth = 7 * s * (1 - localP)
              ctx.lineCap = "round"
              ctx.stroke()
              ctx.beginPath()
              ctx.moveTo(-l * localP * 0.9, 0)
              ctx.lineTo(l * 0.95, 0)
              ctx.strokeStyle = "#ffffff"
              ctx.lineWidth = 2.5 * s * (1 - localP)
              ctx.stroke()
              ctx.restore()
            }
            break
          }

          case "claws": {
            ctx.rotate(-0.55 * ef.dir)
            for (let i = -1; i <= 1; i++) {
              const offset = i * 13 * s
              const x1 = -44 * s * snap
              const x2 = 44 * s * snap
              ctx.globalAlpha = fade * 0.72
              ctx.beginPath()
              ctx.moveTo(x1, offset - 3)
              ctx.quadraticCurveTo(0, offset + 5, x2, offset - 2)
              ctx.strokeStyle = ef.color
              ctx.lineWidth = (1 - p * 0.45) * 6.5 * s
              ctx.lineCap = "round"
              ctx.stroke()

              ctx.globalAlpha = fade
              ctx.beginPath()
              ctx.moveTo(x1 * 0.85, offset - 2)
              ctx.quadraticCurveTo(0, offset + 4, x2 * 0.95, offset - 1)
              ctx.strokeStyle = "#ffffff"
              ctx.lineWidth = (1 - p * 0.45) * 2.2 * s
              ctx.stroke()
            }
            break
          }

          case "fangs": {
            const gap = (1 - Math.sin(Math.min(1, p * 1.6) * Math.PI * 0.5)) * 28 * s
            ctx.globalAlpha = fade
            for (const dirY of [-1, 1]) {
              for (const ox of [-18 * s, 0, 18 * s]) {
                const fh = (ox === 0 ? 28 : 22) * s
                ctx.beginPath()
                ctx.moveTo(ox - 6 * s, dirY * gap)
                ctx.lineTo(ox, dirY * (gap - fh))
                ctx.lineTo(ox + 6 * s, dirY * gap)
                ctx.closePath()
                ctx.fillStyle = ox === 0 ? "#ffffff" : ef.color
                ctx.fill()
              }
            }
            break
          }

          case "sky_bolt": {
            if (!ef.boltPts) {
              const pts: [number, number][] = [[(ef.seed - 0.5) * 38, -ef.y - 20]]
              const steps = 8
              for (let i = 1; i < steps; i++) {
                const frac = i / steps
                pts.push([
                  (ef.seed - 0.5) * 38 * (1 - frac) + (Math.random() - 0.5) * 42,
                  (-ef.y - 20) * (1 - frac),
                ])
              }
              pts.push([0, 0])
              ef.boltPts = pts
            }
            const flashAlpha = p < 0.25 ? 1 : Math.max(0, 1 - (p - 0.25) / 0.75)
            ctx.globalAlpha = flashAlpha * 0.55
            ctx.beginPath()
            ef.boltPts.forEach(([bx, by], i) => (i === 0 ? ctx.moveTo(bx, by) : ctx.lineTo(bx, by)))
            ctx.strokeStyle = ef.color2
            ctx.lineWidth = 14 * s
            ctx.lineJoin = "round"
            ctx.lineCap = "round"
            ctx.stroke()

            ctx.globalAlpha = flashAlpha
            ctx.beginPath()
            ef.boltPts.forEach(([bx, by], i) => (i === 0 ? ctx.moveTo(bx, by) : ctx.lineTo(bx, by)))
            ctx.strokeStyle = "#ffffff"
            ctx.lineWidth = 4 * s
            ctx.stroke()

            // Ground impact circle
            ctx.globalAlpha = fade * 0.85
            ctx.beginPath()
            ctx.ellipse(0, 12 * s, Math.max(0.5, 42 * snap * s), Math.max(0.5, 14 * snap * s), 0, 0, Math.PI * 2)
            ctx.strokeStyle = ef.color
            ctx.lineWidth = 3
            ctx.stroke()
            break
          }

          case "holy_pillar": {
            const halfW = Math.max(0.5, (28 * (1 - p * 0.35)) * s)
            const topY = -ef.y - 10
            const grad = ctx.createLinearGradient(-halfW, 0, halfW, 0)
            grad.addColorStop(0, "transparent")
            grad.addColorStop(0.25, ef.color + "77")
            grad.addColorStop(0.5, "#ffffff")
            grad.addColorStop(0.75, ef.color + "77")
            grad.addColorStop(1, "transparent")
            ctx.globalAlpha = fade * 0.85
            ctx.fillStyle = grad
            ctx.fillRect(-halfW, topY, halfW * 2, ef.y + 42 * s)

            // Halo rune ring
            ctx.globalAlpha = fade * 0.9
            ctx.beginPath()
            ctx.ellipse(0, 18 * s, Math.max(0.5, 46 * snap * s), Math.max(0.5, 15 * snap * s), 0, 0, Math.PI * 2)
            ctx.strokeStyle = ef.color
            ctx.lineWidth = 3
            ctx.stroke()
            break
          }

          case "void_vortex": {
            const spin = p * Math.PI * 3
            const r = Math.max(0.5, (46 * (1 - p * 0.4) + 12 * snap) * s)
            ctx.globalAlpha = fade * 0.85
            ctx.beginPath()
            ctx.arc(0, 0, r, 0, Math.PI * 2)
            ctx.strokeStyle = ef.color
            ctx.lineWidth = 5 * s
            ctx.stroke()
            for (let i = 0; i < 3; i++) {
              const a0 = spin + (i * Math.PI * 2) / 3
              ctx.beginPath()
              ctx.arc(0, 0, Math.max(0.5, r * 0.72), a0, a0 + Math.PI * 0.45)
              ctx.strokeStyle = ef.color2
              ctx.lineWidth = 3 * s
              ctx.stroke()
            }
            ctx.beginPath()
            ctx.arc(0, 0, Math.max(0.5, r * 0.35), 0, Math.PI * 2)
            ctx.fillStyle = "#ffffff"
            ctx.globalAlpha = fade * 0.45
            ctx.fill()
            break
          }

          case "fire_burst":
          case "dragon_cone": {
            const count = ef.kind === "dragon_cone" ? 7 : 6
            const maxR = (ef.kind === "dragon_cone" ? 72 : 56) * s * snap
            ctx.globalAlpha = fade * 0.8
            for (let i = 0; i < count; i++) {
              const a = (i / count) * Math.PI * 2 + ef.seed * 6 + p * 2
              const tx = Math.cos(a) * maxR
              const ty = Math.sin(a) * maxR * 0.85
              ctx.beginPath()
              ctx.moveTo(0, 0)
              ctx.quadraticCurveTo(tx * 0.5 - 10, ty * 0.5 + 10, tx, ty)
              ctx.strokeStyle = i % 2 === 0 ? ef.color : ef.color2
              ctx.lineWidth = Math.max(0.5, (1 - p * 0.4) * 8 * s)
              ctx.lineCap = "round"
              ctx.stroke()
            }
            ctx.beginPath()
            ctx.arc(0, 0, Math.max(0.5, 26 * (1 - p * 0.3) * s), 0, Math.PI * 2)
            ctx.fillStyle = ef.color2
            ctx.globalAlpha = fade * 0.65
            ctx.fill()
            break
          }

          case "ice_burst": {
            const shards = 6
            const rad = 58 * snap * s
            ctx.globalAlpha = fade * 0.92
            for (let i = 0; i < shards; i++) {
              const a = (i / shards) * Math.PI * 2 + ef.seed
              ctx.save()
              ctx.rotate(a)
              ctx.beginPath()
              ctx.moveTo(10 * s, 0)
              ctx.lineTo(rad, -5 * s)
              ctx.lineTo(rad + 14 * s, 0)
              ctx.lineTo(rad, 5 * s)
              ctx.closePath()
              ctx.fillStyle = i % 2 === 0 ? ef.color : ef.color2
              ctx.fill()
              ctx.restore()
            }
            break
          }

          case "earth_crack": {
            ctx.globalAlpha = fade * 0.9
            for (let i = 0; i < 6; i++) {
              const a = (i / 6) * Math.PI * 2 + ef.seed
              const r = 64 * snap * s
              ctx.beginPath()
              ctx.moveTo(0, 8 * s)
              ctx.lineTo(Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.35 + 10 * s)
              ctx.lineTo(Math.cos(a + 0.15) * r, Math.sin(a + 0.15) * r * 0.45 + 12 * s)
              ctx.strokeStyle = i % 2 === 0 ? ef.color : ef.color2
              ctx.lineWidth = 4 * (1 - p * 0.5)
              ctx.lineCap = "round"
              ctx.stroke()
            }
            break
          }

          case "arrow_rain": {
            const dropH = Math.min(120, Math.max(55, ef.y * 0.92))
            for (let i = 0; i < 5; i++) {
              const lp = Math.max(0, Math.min(1, (p - i * 0.08) / 0.55))
              if (lp <= 0) continue
              const ox = (i - 2) * 16 * s
              const oy = -dropH * (1 - lp) + (i % 2) * 8
              ctx.save()
              ctx.translate(ox, oy)
              ctx.rotate(Math.PI * 0.42)
              ctx.globalAlpha = (1 - Math.max(0, (p - 0.5) * 2)) * 0.95
              ctx.beginPath()
              ctx.moveTo(-26 * s, 0)
              ctx.lineTo(14 * s, 0)
              ctx.strokeStyle = ef.color2
              ctx.lineWidth = 2.6 * s
              ctx.stroke()
              ctx.restore()
            }
            break
          }

          case "cannon_boom": {
            const rad = Math.max(0.5, 64 * snap * s)
            ctx.globalAlpha = fade * 0.85
            ctx.beginPath()
            ctx.arc(0, 0, rad, 0, Math.PI * 2)
            ctx.fillStyle = ef.color + "55"
            ctx.fill()
            ctx.beginPath()
            ctx.arc(0, 0, Math.max(0.5, rad * 0.55), 0, Math.PI * 2)
            ctx.fillStyle = "#ffffff"
            ctx.globalAlpha = fade * 0.75
            ctx.fill()
            break
          }

          case "poison_plume": {
            ctx.globalAlpha = fade * 0.7
            for (let i = 0; i < 5; i++) {
              const a = (i / 5) * Math.PI * 2 + p * 1.5
              const dist = 28 * snap * s
              ctx.beginPath()
              ctx.arc(Math.cos(a) * dist, Math.sin(a) * dist - p * 22, Math.max(0.5, (14 + i * 3) * s), 0, Math.PI * 2)
              ctx.fillStyle = ef.color
              ctx.fill()
            }
            break
          }

          case "shield_hex": {
            const r = (36 + 10 * snap) * s
            ctx.globalAlpha = fade * 0.9
            ctx.beginPath()
            for (let i = 0; i < 6; i++) {
              const a = (i / 6) * Math.PI * 2 - Math.PI / 6
              const hx = Math.cos(a) * r
              const hy = Math.sin(a) * r
              if (i === 0) ctx.moveTo(hx, hy)
              else ctx.lineTo(hx, hy)
            }
            ctx.closePath()
            ctx.strokeStyle = ef.color
            ctx.lineWidth = 3.5 * s
            ctx.stroke()
            ctx.fillStyle = ef.color + "28"
            ctx.fill()
            break
          }

          case "heal_aura": {
            ctx.globalAlpha = fade * 0.85
            ctx.beginPath()
            ctx.ellipse(0, 22 * s, Math.max(0.5, 40 * snap * s), Math.max(0.5, 13 * snap * s), 0, 0, Math.PI * 2)
            ctx.strokeStyle = ef.color
            ctx.lineWidth = 3
            ctx.stroke()
            // Rising "+" runes
            for (let i = -1; i <= 1; i++) {
              const py = 10 * s - p * 52 * s - Math.abs(i) * 10
              const px = i * 20 * s
              ctx.beginPath()
              ctx.moveTo(px - 5, py)
              ctx.lineTo(px + 5, py)
              ctx.moveTo(px, py - 5)
              ctx.lineTo(px, py + 5)
              ctx.strokeStyle = ef.color2
              ctx.lineWidth = 2.4
              ctx.stroke()
            }
            break
          }

          case "stun_orbit": {
            ctx.globalAlpha = fade
            for (let i = 0; i < 3; i++) {
              const a = p * Math.PI * 4 + (i * Math.PI * 2) / 3
              const sx = Math.cos(a) * 28 * s
              const sy = -36 * s + Math.sin(a) * 9 * s
              ctx.beginPath()
              ctx.arc(sx, sy, Math.max(0.5, 4 * s), 0, Math.PI * 2)
              ctx.fillStyle = ef.color
              ctx.fill()
            }
            break
          }

          case "miss_whoosh": {
            ctx.globalAlpha = fade * 0.85
            for (let i = -1; i <= 1; i++) {
              ctx.beginPath()
              ctx.moveTo(-26 * s, i * 11 * s)
              ctx.lineTo(26 * s * snap, i * 11 * s)
              ctx.strokeStyle = ef.color
              ctx.lineWidth = 2.5
              ctx.lineCap = "round"
              ctx.stroke()
            }
            break
          }

          case "death_shatter": {
            ctx.globalAlpha = fade * 0.85
            for (let i = 0; i < 8; i++) {
              const a = (i / 8) * Math.PI * 2 + ef.seed
              const dist = 54 * p * s
              ctx.beginPath()
              ctx.arc(Math.cos(a) * dist, Math.sin(a) * dist - p * 26, Math.max(0.5, (6 - p * 4) * s), 0, Math.PI * 2)
              ctx.fillStyle = i % 2 === 0 ? ef.color : ef.color2
              ctx.fill()
            }
            break
          }

          default: {
            // impact_star
            ctx.globalAlpha = fade * 0.92
            for (let i = 0; i < 4; i++) {
              const a = (i / 4) * Math.PI + ef.seed
              const len = 42 * snap * s
              ctx.beginPath()
              ctx.moveTo(-Math.cos(a) * len, -Math.sin(a) * len)
              ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len)
              ctx.strokeStyle = i % 2 === 0 ? ef.color : ef.color2
              ctx.lineWidth = Math.max(0.5, 4 * (1 - p * 0.4))
              ctx.lineCap = "round"
              ctx.stroke()
            }
            break
          }
        }
        ctx.restore()
      }
      slashRef.current = aliveSlash

      // 3. Projectiles + auto-impact sparks on arrival
      const aliveProj: ActiveProjectile[] = []
      for (const pr of projRef.current) {
        const rawT = Math.max(0, (now - pr.startMs) / Math.max(1, pr.durationMs))
        if (rawT >= 1) {
          if (!pr.detonated) {
            pr.detonated = true
            pushParticles(pr.toX, pr.toY, 8, pr.color, "#ffffff", 4.2, "spark", 0.08, 340, 2.8)
          }
          continue
        }
        aliveProj.push(pr)

        const t = Math.max(0, Math.min(1, rawT))
        const arcY = (pr.kind === "arrow" || pr.kind === "cannon" || pr.kind === "fireball")
          ? Math.sin(t * Math.PI) * pr.arcOffset
          : 0
        const x = pr.fromX + (pr.toX - pr.fromX) * t
        const y = pr.fromY + (pr.toY - pr.fromY) * t - arcY

        const tPrev = Math.max(0, t - 0.06)
        const arcPrev = (pr.kind === "arrow" || pr.kind === "cannon" || pr.kind === "fireball")
          ? Math.sin(tPrev * Math.PI) * pr.arcOffset
          : 0
        const px = pr.fromX + (pr.toX - pr.fromX) * tPrev
        const py = pr.fromY + (pr.toY - pr.fromY) * tPrev - arcPrev
        const angle = Math.atan2(y - py, x - px) || Math.atan2(pr.toY - pr.fromY, pr.toX - pr.fromX)

        ctx.save()
        ctx.globalCompositeOperation = "lighter"
        if (pr.kind === "lightning") {
          if (!pr.boltPts) {
            const pts: [number, number][] = [[pr.fromX, pr.fromY]]
            const steps = 7
            const dx = pr.toX - pr.fromX
            const dy = pr.toY - pr.fromY
            const nx = -dy
            const ny = dx
            const norm = Math.hypot(nx, ny) || 1
            for (let i = 1; i < steps; i++) {
              const s = i / steps
              const jitter = (Math.random() - 0.5) * 34
              pts.push([pr.fromX + dx * s + (nx / norm) * jitter, pr.fromY + dy * s + (ny / norm) * jitter])
            }
            pts.push([pr.toX, pr.toY])
            pr.boltPts = pts
          }
          const alpha = 1 - t
          ctx.globalAlpha = alpha * 0.55
          ctx.beginPath()
          pr.boltPts.forEach(([bx, by], idx) => (idx === 0 ? ctx.moveTo(bx, by) : ctx.lineTo(bx, by)))
          ctx.strokeStyle = "#38bdf8"
          ctx.lineWidth = 8
          ctx.lineJoin = "round"
          ctx.lineCap = "round"
          ctx.stroke()

          ctx.globalAlpha = alpha
          ctx.beginPath()
          pr.boltPts.forEach(([bx, by], idx) => (idx === 0 ? ctx.moveTo(bx, by) : ctx.lineTo(bx, by)))
          ctx.strokeStyle = "#fef9c3"
          ctx.lineWidth = 2.6
          ctx.stroke()
        } else if (pr.kind === "arrow") {
          ctx.translate(x, y)
          ctx.rotate(angle)
          const wake = ctx.createLinearGradient(-46, 0, 12, 0)
          wake.addColorStop(0, "transparent")
          wake.addColorStop(0.65, "rgba(56, 189, 248, 0.55)")
          wake.addColorStop(1, "rgba(254, 240, 138, 0.98)")
          ctx.beginPath()
          ctx.moveTo(-46, 0)
          ctx.lineTo(10, 0)
          ctx.strokeStyle = wake
          ctx.lineWidth = 3.6
          ctx.lineCap = "round"
          ctx.stroke()
          ctx.beginPath()
          ctx.moveTo(15, 0)
          ctx.lineTo(6, -4.5)
          ctx.lineTo(8, 0)
          ctx.lineTo(6, 4.5)
          ctx.closePath()
          ctx.fillStyle = "#ffffff"
          ctx.fill()
        } else if (pr.kind === "cannon") {
          ctx.translate(x, y)
          ctx.rotate(angle)
          const trail = ctx.createLinearGradient(-36, 0, 0, 0)
          trail.addColorStop(0, "transparent")
          trail.addColorStop(0.5, "rgba(251, 146, 60, 0.65)")
          trail.addColorStop(1, "#fef08a")
          ctx.beginPath()
          ctx.moveTo(-36, 0)
          ctx.lineTo(0, 0)
          ctx.strokeStyle = trail
          ctx.lineWidth = 8
          ctx.lineCap = "round"
          ctx.stroke()
          ctx.beginPath()
          ctx.arc(0, 0, 7, 0, Math.PI * 2)
          ctx.fillStyle = "#fb923c"
          ctx.fill()
          ctx.beginPath()
          ctx.arc(0, 0, 3.6, 0, Math.PI * 2)
          ctx.fillStyle = "#fef9c3"
          ctx.fill()
        } else if (pr.kind === "blade_wave" || pr.kind === "claw_slash") {
          ctx.translate(x, y)
          ctx.rotate(angle)
          const c1 = pr.kind === "claw_slash" ? "#ef4444" : pr.color
          ctx.beginPath()
          ctx.arc(0, 0, 22, -Math.PI * 0.44, Math.PI * 0.44)
          ctx.strokeStyle = c1
          ctx.lineWidth = 6.5
          ctx.lineCap = "round"
          ctx.stroke()
          ctx.beginPath()
          ctx.arc(2, 0, 20, -Math.PI * 0.36, Math.PI * 0.36)
          ctx.strokeStyle = "#ffffff"
          ctx.lineWidth = 2.4
          ctx.stroke()
        } else {
          const palette: Record<string, [string, string]> = {
            fireball: ["#f97316", "#fef08a"],
            frost: ["#0ea5e9", "#e0f2fe"],
            venom: ["#22c55e", "#bbf7d0"],
            shadow: ["#a855f7", "#f43f5e"],
            holy: ["#f59e0b", "#fef9c3"],
          }
          const [outer, core] = palette[pr.kind] ?? [pr.color, "#ffffff"]
          ctx.translate(x, y)
          ctx.rotate(angle)
          const grad = ctx.createLinearGradient(-42, 0, 6, 0)
          grad.addColorStop(0, "transparent")
          grad.addColorStop(0.55, outer + "bb")
          grad.addColorStop(1, core)
          ctx.beginPath()
          ctx.moveTo(-42, 0)
          ctx.lineTo(4, 0)
          ctx.strokeStyle = grad
          ctx.lineWidth = 8
          ctx.lineCap = "round"
          ctx.stroke()
          ctx.beginPath()
          ctx.arc(0, 0, 11, 0, Math.PI * 2)
          ctx.fillStyle = outer + "66"
          ctx.fill()
          ctx.beginPath()
          ctx.arc(0, 0, 5.5, 0, Math.PI * 2)
          ctx.fillStyle = core
          ctx.fill()
        }
        ctx.restore()
      }
      projRef.current = aliveProj

      // 4. Additive Sparks & Debris Particles
      const aliveParts: ActiveParticle[] = []
      for (const pt of partRef.current) {
        const p = Math.max(0, (now - pt.startMs) / Math.max(1, pt.durationMs))
        if (p >= 1) continue
        aliveParts.push(pt)
        pt.vx *= pt.drag
        pt.vy = pt.vy * pt.drag + pt.gravity
        pt.x += pt.vx
        pt.y += pt.vy
        pt.angle += pt.spin
        const alpha = Math.max(0, 1 - p)

        ctx.save()
        ctx.globalCompositeOperation = "lighter"
        ctx.globalAlpha = alpha
        ctx.translate(pt.x, pt.y)
        ctx.rotate(pt.angle)
        if (pt.shape === "spark") {
          ctx.beginPath()
          ctx.moveTo(-pt.size * 2.4, 0)
          ctx.lineTo(pt.size * 1.4, 0)
          ctx.strokeStyle = pt.color
          ctx.lineWidth = Math.max(1, pt.size * 0.6)
          ctx.lineCap = "round"
          ctx.stroke()
        } else if (pt.shape === "shard") {
          ctx.beginPath()
          ctx.moveTo(pt.size * 1.5, 0)
          ctx.lineTo(0, -pt.size * 0.65)
          ctx.lineTo(-pt.size * 1.5, 0)
          ctx.lineTo(0, pt.size * 0.65)
          ctx.closePath()
          ctx.fillStyle = pt.color
          ctx.fill()
        } else {
          ctx.beginPath()
          ctx.arc(0, 0, Math.max(0.6, pt.size * (1 - p * 0.45)), 0, Math.PI * 2)
          ctx.fillStyle = pt.color
          ctx.fill()
        }
        ctx.restore()
      }
      partRef.current = aliveParts

      // 5. Crisp Outlined Canvas Floating Damage / Heal / Dodge Text
      const aliveFloats: ActiveFloatingText[] = []
      for (const fl of floatRef.current) {
        const p = Math.max(0, (now - fl.startMs) / Math.max(1, fl.durationMs))
        if (p >= 1) continue
        aliveFloats.push(fl)

        fl.x += fl.vx
        fl.y += fl.vy
        fl.vy *= 0.94

        const popScale = p < 0.14
          ? 0.6 + (p / 0.14) * 0.72
          : p < 0.28
            ? 1.32 - ((p - 0.14) / 0.14) * 0.32
            : 1.0
        const alpha = p > 0.68 ? Math.max(0, 1 - (p - 0.68) / 0.32) : 1
        const textScale = cssH < 300 ? 0.85 : 1
        const basePx = Math.round((fl.variant === "crit" ? 19 : fl.variant === "heal" ? 14 : fl.variant === "miss" ? 13 : 15) * textScale)

        ctx.save()
        ctx.globalAlpha = alpha
        ctx.translate(fl.x, fl.y)
        ctx.scale(Math.max(0.1, popScale), Math.max(0.1, popScale))
        ctx.font = `900 ${basePx}px ui-monospace, SFMono-Regular, Menlo, monospace`
        ctx.textAlign = "center"
        ctx.textBaseline = "middle"
        ctx.lineJoin = "round"
        ctx.lineWidth = fl.variant === "crit" ? 4 : 3
        ctx.strokeStyle = "rgba(8, 10, 18, 0.94)"
        ctx.strokeText(fl.text, 0, 0)
        ctx.fillStyle = fl.color
        ctx.fillText(fl.text, 0, 0)
        ctx.restore()
      }
      floatRef.current = aliveFloats

      if (
        ultRef.current !== null ||
        aliveProj.length > 0 ||
        aliveWaves.length > 0 ||
        aliveSlash.length > 0 ||
        aliveParts.length > 0 ||
        aliveFloats.length > 0 ||
        flashRef.current !== null
      ) {
        rafRef.current = requestAnimationFrame(tick)
      } else {
        rafRef.current = null
      }
    }

    rafRef.current = requestAnimationFrame(tick)
  }

  useEffect(() => {
    syncSize()
    const c = canvasRef.current
    if (!c) return
    const ro = new ResizeObserver(syncSize)
    ro.observe(c)
    return () => {
      ro.disconnect()
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
    }
  }, [])

  useImperativeHandle(ref, () => ({
    launchProjectile(req: ArenaProjectileRequest) {
      if (isMotionDisabled()) return
      syncSize()
      const c = canvasRef.current
      const cssH = c ? c.height / dprRef.current : 360
      const now = performance.now()
      const durationMs = req.durationMs ?? (req.kind === "lightning" ? 190 : req.kind === "arrow" ? 175 : 215)
      const maxArc = Math.min(26, Math.max(8, cssH * 0.09))
      projRef.current = [
        ...projRef.current.slice(-(MAX_PROJECTILES - 1)),
        {
          kind: req.kind,
          fromX: req.fromX,
          fromY: req.fromY,
          toX: req.toX,
          toY: req.toY,
          startMs: now,
          durationMs,
          color: req.color ?? "#fbbf24",
          arcOffset: req.kind === "arrow" ? maxArc * (0.75 + Math.random() * 0.45) : maxArc * 0.72,
        },
      ]
      startLoop()
    },

    spawnShockwave(req: ArenaShockwaveRequest) {
      if (isMotionDisabled()) return
      syncSize()
      const c = canvasRef.current
      const cssH = c ? c.height / dprRef.current : 360
      const clampedMaxRadius = Math.min(req.maxRadius ?? 135, Math.max(64, cssH * 0.44))
      waveRef.current = [
        ...waveRef.current.slice(-(MAX_SHOCKWAVES - 1)),
        {
          x: req.x,
          y: req.y,
          color: req.color,
          startMs: performance.now(),
          durationMs: 440,
          maxRadius: clampedMaxRadius,
        },
      ]
      startLoop()
    },

    spawnEffect(req: ArenaEffectRequest) {
      if (isMotionDisabled()) return
      syncSize()
      const [c1, c2] = eventToColors(req.event, req.tintColor)
      const kind = req.isCrit && req.event === "attack" ? "cross" : eventToSlashKind(req.event)
      const unitSpan = ((req.w ?? 92) + (req.h ?? 80)) * 0.5
      const scale = Math.max(0.58, Math.min(1.32, unitSpan / 108))
      const dir = req.side === "enemy" ? -1 : 1
      const now = performance.now()
      const durMap: Partial<Record<SlashKind, number>> = {
        flurry: 520,
        sky_bolt: 440,
        holy_pillar: 520,
        void_vortex: 540,
        arrow_rain: 480,
        cross: 390,
        crescent: 320,
      }

      slashRef.current = [
        ...slashRef.current.slice(-(MAX_EFFECTS - 1)),
        {
          kind,
          x: req.x,
          y: req.y,
          scale,
          dir,
          color: c1,
          color2: c2,
          startMs: now,
          durationMs: durMap[kind] ?? 400,
          seed: Math.random(),
        },
      ]

      // Accompanying high-speed impact sparks
      const isMinor = req.event === "dot_burn" || req.event === "dot_bleed" || req.event === "dot_poison" || req.event === "miss"
      const sparkCount = req.isCrit ? 16 : isMinor ? 5 : 10
      const shape: ActiveParticle["shape"] =
        kind === "ice_burst" ? "shard" : kind === "heal_aura" || kind === "poison_plume" ? "ember" : "spark"
      pushParticles(req.x, req.y, sparkCount, c1, c2, req.isCrit ? 6.2 : 4.5, shape, kind === "heal_aura" ? -0.06 : 0.08, 400, req.isCrit ? 3.4 : 2.6)
      startLoop()
    },

    spawnFloatingText(req: ArenaFloatingTextRequest) {
      syncSize()
      const now = performance.now()
      floatRef.current = [
        ...floatRef.current.slice(-(MAX_FLOATS - 1)),
        {
          x: req.x + (Math.random() - 0.5) * 26,
          y: req.y - 12 + (Math.random() - 0.5) * 10,
          vx: (Math.random() - 0.5) * 0.45,
          vy: req.variant === "crit" ? -1.85 : -1.35,
          text: req.text,
          color: req.color,
          variant: req.variant ?? "normal",
          startMs: now,
          durationMs: req.variant === "crit" ? 1150 : 950,
        },
      ]
      startLoop()
    },

    triggerImpactFlash(color: string, intensity = 0.28) {
      if (isMotionDisabled() || isPerfMode()) return
      syncSize()
      flashRef.current = {
        color,
        intensity,
        startMs: performance.now(),
        durationMs: 280,
      }
      startLoop()
    },

    playUltCutscene(req: ArenaUltCutsceneRequest) {
      if (isMotionDisabled()) return
      syncSize()
      const now = performance.now()
      const dur = Math.max(450, Math.min(1800, req.durationMs ?? 1280))
      ultRef.current = {
        theme: req.theme,
        skillId: req.skillId ?? "",
        color: req.color,
        casterX: req.casterX,
        casterY: req.casterY,
        targetX: req.targetX ?? 0,
        targetY: req.targetY ?? 0,
        casterSide: req.casterSide,
        startMs: now,
        durationMs: dur,
        seed: Math.random(),
      }
      // Signature burst particles at target / caster depending on theme
      const shape: ActiveParticle["shape"] =
        req.theme === "glacial_prison" || req.theme === "cosmic_shatter"
          ? "shard"
          : req.theme === "world_tree_bloom" || req.theme === "plague_apocalypse"
            ? "ember"
            : "spark"
      pushParticles(req.targetX || req.casterX, req.targetY || req.casterY, isPerfMode() ? 8 : 22, req.color, "#ffffff", 6.8, shape, 0.04, 620, 3.6)
      startLoop()
    },
  }))

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="vfx-canvas pointer-events-none absolute inset-0 w-full h-full z-35"
    />
  )
})
