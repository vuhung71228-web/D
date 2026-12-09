"use client"

import { useCallback } from "react"

// ═══════════════════════════════════════════════════════════════════════════════
//  DARK FANTASY RPG — AUDIO ENGINE v5
//  Nhạc nền hoàn toàn viết lại: có nhịp điệu, có giai điệu, có cảm xúc
//
//  Vấn đề v4 đã fix:
//  - Drone sawtooth→lowpass 650Hz = âm "ngang" → giờ dùng sine+triangle, filter cao hơn
//  - Bass 1 osc liên tục = rề rề → giờ mỗi nốt tạo osc riêng, có attack rõ
//  - Drum thiếu snare/transient → thêm snare thật, hi-hat pattern phong phú
//  - Không có melody → thêm melody arpeggio layer cho cả 3 mode
//  - Lobby quá thưa → có chuyển động âm nhạc thực sự
// ═══════════════════════════════════════════════════════════════════════════════

export type SoundName =
  | "attack" | "attack_heavy" | "crit"
  | "bite" | "claw" | "bow" | "slash" | "cannon"
  | "skill" | "skill_dark" | "skill_fire" | "skill_ice" | "skill_lightning" | "skill_holy"
  | "boss_skill" | "raid_gong"
  | "heal" | "miss" | "death" | "death_boss"
  | "victory" | "defeat"
  | "buy" | "coin" | "levelup" | "ui_click"
  | "dot" | "dot_burn" | "dot_bleed" | "dot_poison"
  | "shield_block" | "shield_break" | "stun" | "freeze"
  | "boss_appear" | "buff" | "debuff" | "charge"
  | "treasure" | "quest_complete" | "item_equip" | "summon"
  | "gacha_meteor" | "gacha_burst" | "gacha_rare"
  | "dig_pickaxe" | "dig_found" | "dig_empty"
  | "event_notify"
  | "ult_thunder" | "ult_eclipse" | "ult_ice" | "ult_dragon"
  | "ult_starfall" | "ult_divine" | "ult_railgun" | "ult_singularity"
  | "ult_blade" | "ult_naval" | "ult_tsunami" | "ult_nature"
  | "ult_plague" | "ult_reaper" | "ult_cosmic" | "ult_beast"

export type MusicMode = "lobby" | "battle" | "boss"

// ─────────────────────────────────────────────────────────────────────────────
//  SINGLETON AUDIO CONTEXT
// ─────────────────────────────────────────────────────────────────────────────
let _sharedCtx: AudioContext | null = null

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null
  if (!_sharedCtx || _sharedCtx.state === "closed") {
    try { _sharedCtx = new (window.AudioContext || (window as any).webkitAudioContext)() }
    catch { return null }
  }
  if (_sharedCtx.state === "suspended") _sharedCtx.resume()
  return _sharedCtx
}

// ─────────────────────────────────────────────────────────────────────────────
//  MASTER BUS
// ─────────────────────────────────────────────────────────────────────────────
let _masterComp: DynamicsCompressorNode | null = null

function getMaster(): DynamicsCompressorNode | null {
  const ctx = getCtx(); if (!ctx) return null
  if (_masterComp) return _masterComp
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -18; comp.knee.value = 10
  comp.ratio.value = 6; comp.attack.value = 0.005; comp.release.value = 0.15
  comp.connect(ctx.destination)
  _masterComp = comp; return comp
}

// ─────────────────────────────────────────────────────────────────────────────
//  REVERB CACHE
// ─────────────────────────────────────────────────────────────────────────────
const _reverbCache = new Map<number, ConvolverNode>()

function getReverb(decaySec: number): ConvolverNode | null {
  const ctx = getCtx(); if (!ctx) return null
  const key = Math.round(decaySec * 4)
  if (_reverbCache.has(key)) return _reverbCache.get(key)!
  const len = Math.ceil(ctx.sampleRate * decaySec)
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.5)
  }
  const conv = ctx.createConvolver(); conv.buffer = buf
  _reverbCache.set(key, conv); return conv
}

// ─────────────────────────────────────────────────────────────────────────────
//  SHARED NOISE BUFFER
// ─────────────────────────────────────────────────────────────────────────────
let _noiseBuf: AudioBuffer | null = null

function getNoiseBuf(): AudioBuffer | null {
  const ctx = getCtx(); if (!ctx) return null
  if (_noiseBuf) return _noiseBuf
  const len = ctx.sampleRate
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const d   = buf.getChannelData(0)
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
  _noiseBuf = buf; return buf
}

// ─────────────────────────────────────────────────────────────────────────────
//  SFX BUS HELPER
// ─────────────────────────────────────────────────────────────────────────────
function makeBus(dryVol: number, wetVol: number, reverbSec: number) {
  const ctx = getCtx(), master = getMaster()
  if (!ctx || !master) return null
  const dry = ctx.createGain(); dry.gain.value = dryVol; dry.connect(master)
  const wet = ctx.createGain(); wet.gain.value = wetVol
  const rev = getReverb(reverbSec)
  if (rev) { wet.connect(rev); rev.connect(master) } else { wet.connect(master) }
  return { ctx, dry, wet }
}

// ─────────────────────────────────────────────────────────────────────────────
//  SFX PRIMITIVES
// ─────────────────────────────────────────────────────────────────────────────
function thump(out: AudioNode, f: number, v: number, dur: number, delay = 0) {
  const ctx = getCtx(); if (!ctx) return
  const t = ctx.currentTime + delay
  const osc = ctx.createOscillator(), g = ctx.createGain()
  osc.type = "sine"
  osc.frequency.setValueAtTime(f, t)
  osc.frequency.exponentialRampToValueAtTime(Math.max(f * 0.1, 20), t + dur * 0.8)
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur)
  osc.connect(g); g.connect(out); osc.start(t); osc.stop(t + dur + 0.01)
}

function noiseBlip(out: AudioNode, dur: number, v: number, lp: number, hp: number, delay = 0) {
  const ctx = getCtx(); if (!ctx) return
  const t = ctx.currentTime + delay
  const buf = getNoiseBuf(); if (!buf) return
  const src = ctx.createBufferSource(); src.buffer = buf
  src.playbackRate.value = 1 + Math.random() * 0.1
  const lf = ctx.createBiquadFilter(); lf.type = "lowpass"; lf.frequency.value = lp
  const hf = ctx.createBiquadFilter(); hf.type = "highpass"; hf.frequency.value = hp
  const g = ctx.createGain()
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur)
  src.connect(hf); hf.connect(lf); lf.connect(g); g.connect(out)
  src.start(t); src.stop(t + Math.min(dur, 1.0))
}

function metalRing(out: AudioNode, f: number, v: number, dur: number, delay = 0) {
  const ctx = getCtx(); if (!ctx) return
  const t = ctx.currentTime + delay
  ;[1, 2.756, 5.404, 8.933].forEach(r => {
    const osc = ctx.createOscillator(), g = ctx.createGain()
    osc.type = "sine"; osc.frequency.value = Math.min(20000, f * r)
    g.gain.setValueAtTime(v / (r * 0.8 + 0.2), t)
    g.gain.exponentialRampToValueAtTime(0.001, t + dur / Math.sqrt(r))
    osc.connect(g); g.connect(out); osc.start(t); osc.stop(t + dur)
  })
}

function swoosh(out: AudioNode, fs: number, fe: number, v: number, dur: number, delay = 0) {
  const ctx = getCtx(); if (!ctx) return
  const t = ctx.currentTime + delay
  const buf = getNoiseBuf(); if (!buf) return
  const src = ctx.createBufferSource(); src.buffer = buf
  const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 4
  bp.frequency.setValueAtTime(fs, t); bp.frequency.exponentialRampToValueAtTime(Math.max(fe, 20), t + dur)
  const g = ctx.createGain()
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + dur * 0.2)
  g.gain.exponentialRampToValueAtTime(0.001, t + dur)
  src.connect(bp); bp.connect(g); g.connect(out); src.start(t); src.stop(t + Math.min(dur, 1.0))
}

function darkStab(out: AudioNode, root: number, v: number, dur: number, delay = 0) {
  const ctx = getCtx(); if (!ctx) return
  const t = ctx.currentTime + delay
  ;[1, 1.189, 1.498].forEach((r, i) => {
    const osc = ctx.createOscillator(), g = ctx.createGain()
    osc.type = i === 0 ? "sawtooth" : "triangle"; osc.frequency.value = root * r
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v / (i + 1), t + 0.02)
    g.gain.exponentialRampToValueAtTime(0.001, t + dur)
    osc.connect(g); g.connect(out); osc.start(t); osc.stop(t + dur + 0.05)
  })
}

function heartbeat(out: AudioNode, delay = 0) {
  thump(out, 58, 0.55, 0.13, delay); thump(out, 46, 0.32, 0.2, delay + 0.11)
  thump(out, 58, 0.42, 0.13, delay + 0.38); thump(out, 46, 0.25, 0.2, delay + 0.49)
}

// ─────────────────────────────────────────────────────────────────────────────
//  SOUND EFFECT DEFINITIONS
// ─────────────────────────────────────────────────────────────────────────────
const SOUNDS: Record<SoundName, () => void> = {
  attack: () => {
    const b = makeBus(0.7, 0.25, 0.5); if (!b) return
    swoosh(b.dry, 1400, 3800, 0.35, 0.065)
    noiseBlip(b.dry, 0.05, 0.6, 5500, 900, 0.04)
    metalRing(b.wet, 1900, 0.12, 0.22, 0.04)
    thump(b.dry, 120, 0.25, 0.15, 0.04)
  },
  attack_heavy: () => {
    const b = makeBus(0.65, 0.38, 0.85); if (!b) return
    swoosh(b.dry, 450, 2000, 0.42, 0.11)
    noiseBlip(b.dry, 0.12, 0.8, 2500, 120, 0.09)
    thump(b.dry, 82, 0.62, 0.42, 0.09); thump(b.dry, 52, 0.4, 0.6, 0.13)
    metalRing(b.wet, 820, 0.2, 0.65, 0.09)
  },
  crit: () => {
    const b = makeBus(0.55, 0.5, 1.0); if (!b) return
    const { ctx } = b
    swoosh(b.dry, 900, 4500, 0.5, 0.07)
    noiseBlip(b.dry, 0.18, 0.9, 800, 50, 0.05)
    thump(b.dry, 165, 0.85, 0.36, 0.05); thump(b.dry, 80, 0.6, 0.52, 0.07)
    metalRing(b.wet, 2600, 0.35, 0.85, 0.05)
    const t = ctx.currentTime + 0.05
    const osc = ctx.createOscillator(), g = ctx.createGain()
    osc.type = "square"; osc.frequency.setValueAtTime(3800, t); osc.frequency.exponentialRampToValueAtTime(200, t + 0.04)
    g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.06)
    osc.connect(g); g.connect(b.dry); osc.start(t); osc.stop(t + 0.07)
  },
  skill: () => {
    const b = makeBus(0.45, 0.6, 1.3); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    const ch = ctx.createOscillator(), chG = ctx.createGain(); ch.type = "sawtooth"
    ch.frequency.setValueAtTime(55, t); ch.frequency.exponentialRampToValueAtTime(440, t + 0.18)
    chG.gain.setValueAtTime(0, t); chG.gain.linearRampToValueAtTime(0.25, t + 0.1); chG.gain.exponentialRampToValueAtTime(0.001, t + 0.2)
    ch.connect(chG); chG.connect(b.wet); ch.start(t); ch.stop(t + 0.22)
    swoosh(b.wet, 180, 3200, 0.5, 0.2, 0.15)
    ;[220, 440, 660, 880, 1100].forEach((f, i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain(); osc.type = "sine"; osc.frequency.value = f
      g.gain.setValueAtTime(0, t + 0.17); g.gain.linearRampToValueAtTime(0.11 / (i * 0.5 + 1), t + 0.21)
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.7 + i * 0.08)
      osc.connect(g); g.connect(b.wet); osc.start(t + 0.17); osc.stop(t + 0.8 + i * 0.08)
    })
  },
  skill_dark: () => {
    const b = makeBus(0.4, 0.7, 1.9); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    darkStab(b.wet, 55, 0.3, 1.0)
    noiseBlip(b.dry, 0.3, 0.55, 500, 30, 0)
    thump(b.dry, 46, 0.5, 0.85); thump(b.dry, 34, 0.3, 1.2, 0.12)
    ;[175, 262, 350].forEach((f, i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain(); osc.type = "sine"
      osc.frequency.setValueAtTime(f, t + i * 0.06); osc.frequency.linearRampToValueAtTime(f * 0.65, t + 0.9)
      g.gain.setValueAtTime(0.08, t + i * 0.06); g.gain.exponentialRampToValueAtTime(0.001, t + 1.05)
      osc.connect(g); g.connect(b.wet); osc.start(t + i * 0.06); osc.stop(t + 1.1)
    })
  },
  skill_fire: () => {
    const b = makeBus(0.55, 0.45, 0.75); if (!b) return
    swoosh(b.dry, 280, 2600, 0.55, 0.16)
    noiseBlip(b.dry, 0.06, 0.5, 4200, 1100, 0)
    noiseBlip(b.dry, 0.06, 0.45, 4200, 1100, 0.05)
    noiseBlip(b.dry, 0.06, 0.4, 4200, 1100, 0.1)
    noiseBlip(b.wet, 0.45, 0.35, 1600, 75, 0.04)
    thump(b.dry, 140, 0.6, 0.28, 0.1)
  },
  skill_ice: () => {
    const b = makeBus(0.48, 0.6, 1.1); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    metalRing(b.wet, 2200, 0.18, 0.85, 0); metalRing(b.wet, 2800, 0.15, 0.7, 0.03); metalRing(b.wet, 3400, 0.12, 0.55, 0.06)
    swoosh(b.dry, 3200, 750, 0.32, 0.2); noiseBlip(b.dry, 0.12, 0.42, 7500, 2800, 0); thump(b.dry, 90, 0.38, 0.25, 0.05)
    const fz = ctx.createOscillator(), fG = ctx.createGain(); fz.type = "triangle"
    fz.frequency.setValueAtTime(1600, t); fz.frequency.exponentialRampToValueAtTime(380, t + 0.32)
    fG.gain.setValueAtTime(0, t); fG.gain.linearRampToValueAtTime(0.28, t + 0.04); fG.gain.exponentialRampToValueAtTime(0.001, t + 0.42)
    fz.connect(fG); fG.connect(b.wet); fz.start(t); fz.stop(t + 0.45)
  },
  skill_lightning: () => {
    const b = makeBus(0.6, 0.45, 0.65); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    noiseBlip(b.dry, 0.055, 1.1, 11000, 180, 0); noiseBlip(b.dry, 0.2, 0.6, 3200, 75, 0.04); thump(b.dry, 195, 0.72, 0.16)
    ;[880, 1760, 3520].forEach((f, i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain(); osc.type = "square"; osc.frequency.value = f
      g.gain.setValueAtTime(0.1 / (i + 1), t + i * 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 0.1 + i * 0.015)
      osc.connect(g); g.connect(b.wet); osc.start(t + i * 0.01); osc.stop(t + 0.14)
    })
  },
  skill_holy: () => {
    const b = makeBus(0.32, 0.82, 2.4); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    ;[523, 659, 784, 1047, 1319].forEach((f, i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain(); osc.type = "sine"; osc.frequency.value = f
      g.gain.setValueAtTime(0, t + i * 0.055); g.gain.linearRampToValueAtTime(0.18 / (i * 0.35 + 1), t + i * 0.055 + 0.04)
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.055 + 1.1)
      osc.connect(g); g.connect(b.wet); osc.start(t + i * 0.055); osc.stop(t + i * 0.055 + 1.2)
    })
    noiseBlip(b.dry, 0.04, 0.5, 8500, 3800, 0.05); metalRing(b.wet, 1050, 0.26, 2.4, 0.06)
  },
  heal: () => {
    const b = makeBus(0.28, 0.72, 1.7); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    ;[261, 311, 392, 466, 622, 784].forEach((f, i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain()
      const lfo = ctx.createOscillator(), lG = ctx.createGain()
      lfo.frequency.value = 5; lG.gain.value = 4; lfo.connect(lG); lG.connect(osc.frequency)
      osc.type = "sine"; osc.frequency.value = f; const d = i * 0.09
      g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(0.18, t + d + 0.03); g.gain.exponentialRampToValueAtTime(0.001, t + d + 0.5)
      osc.connect(g); g.connect(b.wet); osc.start(t + d); lfo.start(t + d); osc.stop(t + d + 0.55); lfo.stop(t + d + 0.55)
    })
    metalRing(b.wet, 1350, 0.09, 1.4, 0.1)
  },
  miss: () => {
    const b = makeBus(0.6, 0, 0); if (!b) return
    swoosh(b.dry, 2000, 600, 0.25, 0.12); noiseBlip(b.dry, 0.08, 0.15, 2000, 450, 0.02)
  },
  death: () => {
    const b = makeBus(0.42, 0.68, 2.0); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    noiseBlip(b.dry, 0.09, 0.68, 2000, 70, 0); thump(b.dry, 100, 0.52, 0.3, 0); thump(b.dry, 68, 0.6, 0.52, 0.18)
    const br = ctx.createOscillator(), bG = ctx.createGain(); br.type = "sine"
    br.frequency.setValueAtTime(110, t + 0.3); br.frequency.exponentialRampToValueAtTime(48, t + 1.2)
    bG.gain.setValueAtTime(0, t + 0.3); bG.gain.linearRampToValueAtTime(0.18, t + 0.45); bG.gain.exponentialRampToValueAtTime(0.001, t + 1.4)
    br.connect(bG); bG.connect(b.wet); br.start(t + 0.3); br.stop(t + 1.5)
  },
  death_boss: () => {
    const b = makeBus(0.4, 0.82, 3.2); if (!b) return
    heartbeat(b.wet, 0); noiseBlip(b.dry, 0.16, 0.95, 3200, 25, 0.4)
    thump(b.dry, 125, 0.9, 0.62, 0.4); thump(b.dry, 50, 0.7, 1.5, 0.44); darkStab(b.wet, 52, 0.4, 3.0, 0.5)
    const { ctx } = b, t = ctx.currentTime
    const fl = ctx.createOscillator(), fG = ctx.createGain(); fl.type = "sawtooth"
    fl.frequency.setValueAtTime(205, t + 0.5); fl.frequency.exponentialRampToValueAtTime(16, t + 2.6)
    fG.gain.setValueAtTime(0.35, t + 0.5); fG.gain.exponentialRampToValueAtTime(0.001, t + 2.8)
    fl.connect(fG); fG.connect(b.wet); fl.start(t + 0.5); fl.stop(t + 2.9)
  },
  victory: () => {
    const b = makeBus(0.45, 0.62, 2.0); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    noiseBlip(b.dry, 0.08, 0.62, 4200, 160, 0); thump(b.dry, 140, 0.62, 0.26); metalRing(b.wet, 920, 0.17, 1.1, 0.02)
    ;[[220,0.1],[277,0.22],[330,0.35],[440,0.48],[554,0.62],[659,0.76]].forEach(([f,d]) => {
      const osc = ctx.createOscillator(), fi = ctx.createBiquadFilter(), g = ctx.createGain()
      osc.type = "sawtooth"; osc.frequency.value = f as number; fi.type = "lowpass"
      fi.frequency.setValueAtTime(700, t+(d as number)); fi.frequency.linearRampToValueAtTime(3000, t+(d as number)+0.05); fi.frequency.exponentialRampToValueAtTime(350, t+(d as number)+0.38)
      g.gain.setValueAtTime(0, t+(d as number)); g.gain.linearRampToValueAtTime(0.24, t+(d as number)+0.02); g.gain.exponentialRampToValueAtTime(0.001, t+(d as number)+0.44)
      osc.connect(fi); fi.connect(g); g.connect(b.wet); osc.start(t+(d as number)); osc.stop(t+(d as number)+0.48)
    })
    ;[220, 277, 330, 440].forEach((f, i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain(); osc.type = i===0?"sawtooth":"triangle"; osc.frequency.value = f
      g.gain.setValueAtTime(0, t+0.95); g.gain.linearRampToValueAtTime(0.2/(i*0.5+1), t+1.05); g.gain.exponentialRampToValueAtTime(0.001, t+2.6)
      osc.connect(g); g.connect(b.wet); osc.start(t+0.95); osc.stop(t+2.65)
    })
    metalRing(b.wet, 850, 0.2, 3.0, 0.92); metalRing(b.wet, 1280, 0.15, 2.4, 0.96)
  },
  defeat: () => {
    const b = makeBus(0.32, 0.78, 3.0); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    heartbeat(b.wet, 0); heartbeat(b.wet, 0.82)
    thump(b.wet, 50, 0.28, 0.2, 1.78); thump(b.wet, 40, 0.14, 0.28, 1.9)
    ;[330,294,262,233,196,175,147].forEach((f,i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain(); osc.type = "triangle"; osc.frequency.value = f; const d = 0.42+i*0.22
      g.gain.setValueAtTime(0,t+d); g.gain.linearRampToValueAtTime(0.17,t+d+0.04); g.gain.exponentialRampToValueAtTime(0.001,t+d+0.85)
      osc.connect(g); g.connect(b.wet); osc.start(t+d); osc.stop(t+d+0.9)
    })
    darkStab(b.wet, 52, 0.26, 3.2, 1.85)
    const dr = ctx.createOscillator(), dG = ctx.createGain(); dr.type = "sawtooth"; dr.frequency.value = 52
    dG.gain.setValueAtTime(0, t+2.0); dG.gain.linearRampToValueAtTime(0.2, t+2.5); dG.gain.exponentialRampToValueAtTime(0.001, t+4.8)
    dr.connect(dG); dG.connect(b.wet); dr.start(t+2.0); dr.stop(t+4.9)
  },
  buy: () => {
    const b = makeBus(0.45, 0.52, 0.65); if (!b) return
    ;[1600,1950,2280,1780,2100].forEach((f,i) => metalRing(b.wet, f, 0.15, 0.52, i*0.05))
    thump(b.dry, 200, 0.2, 0.15, 0.02)
  },
  levelup: () => {
    const b = makeBus(0.42, 0.65, 1.8); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    const su = ctx.createOscillator(), sG = ctx.createGain(); su.type = "sine"
    su.frequency.setValueAtTime(36, t); su.frequency.exponentialRampToValueAtTime(160, t+0.5)
    sG.gain.setValueAtTime(0.4, t); sG.gain.exponentialRampToValueAtTime(0.001, t+0.55)
    su.connect(sG); sG.connect(b.dry); su.start(t); su.stop(t+0.58)
    noiseBlip(b.wet, 0.4, 0.4, 6200, 160, 0)
    ;[220,277,330,415,554].forEach((f,i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain(); osc.type = i<2?"sawtooth":"triangle"
      osc.frequency.setValueAtTime(f*0.45, t+0.28); osc.frequency.exponentialRampToValueAtTime(f, t+0.44)
      g.gain.setValueAtTime(0,t+0.26); g.gain.linearRampToValueAtTime(0.22/(i*0.4+1),t+0.42); g.gain.exponentialRampToValueAtTime(0.001,t+1.55+i*0.1)
      osc.connect(g); g.connect(b.wet); osc.start(t+0.26); osc.stop(t+1.65+i*0.1)
    })
    metalRing(b.wet, 1050, 0.2, 2.1, 0.5); metalRing(b.wet, 1580, 0.15, 1.6, 0.55)
  },
  ui_click: () => {
    const b = makeBus(0.5, 0.35, 0.25); if (!b) return
    metalRing(b.wet, 1200, 0.1, 0.16); noiseBlip(b.dry, 0.018, 0.25, 5200, 1000, 0)
  },
  dot: () => {
    const b = makeBus(0.45, 0.4, 0.42); if (!b) return
    noiseBlip(b.dry, 0.08, 0.28, 3000, 600, 0); thump(b.wet, 88, 0.2, 0.11)
  },
  dot_burn: () => {
    const b = makeBus(0.5, 0.18, 0.28); if (!b) return
    noiseBlip(b.dry, 0.055, 0.38, 4500, 1400, 0); noiseBlip(b.dry, 0.038, 0.25, 2000, 380, 0.024); thump(b.dry, 175, 0.2, 0.09, 0.01)
  },
  dot_bleed: () => {
    const b = makeBus(0.42, 0.32, 0.48); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    noiseBlip(b.dry, 0.07, 0.32, 1400, 160, 0); thump(b.wet, 62, 0.25, 0.16)
    const dr = ctx.createOscillator(), dG = ctx.createGain(); dr.type = "sine"
    dr.frequency.setValueAtTime(600, t); dr.frequency.exponentialRampToValueAtTime(265, t+0.11)
    dG.gain.setValueAtTime(0.16, t); dG.gain.exponentialRampToValueAtTime(0.001, t+0.14)
    dr.connect(dG); dG.connect(b.wet); dr.start(t); dr.stop(t+0.16)
  },
  dot_poison: () => {
    const b = makeBus(0.28, 0.62, 0.65); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    ;[108,144,128].forEach((f,i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain(); osc.type = "sine"
      osc.frequency.setValueAtTime(f, t+i*0.028); osc.frequency.linearRampToValueAtTime(f*0.76, t+i*0.028+0.13)
      g.gain.setValueAtTime(0.12, t+i*0.028); g.gain.exponentialRampToValueAtTime(0.001, t+i*0.028+0.2)
      osc.connect(g); g.connect(b.wet); osc.start(t+i*0.028); osc.stop(t+0.26)
    })
    noiseBlip(b.wet, 0.09, 0.16, 1100, 260, 0.02)
  },
  shield_block: () => {
    const b = makeBus(0.52, 0.48, 0.7); if (!b) return
    noiseBlip(b.dry, 0.065, 0.72, 6200, 520, 0); thump(b.dry, 180, 0.52, 0.2)
    metalRing(b.wet, 1100, 0.3, 0.6); metalRing(b.wet, 780, 0.2, 0.8, 0.02)
  },
  shield_break: () => {
    const b = makeBus(0.58, 0.52, 0.95); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    for (let i=0;i<6;i++) metalRing(b.wet, 1750+i*260, 0.2, 0.65, i*0.02)
    noiseBlip(b.dry, 0.1, 0.8, 5200, 280, 0); thump(b.dry, 155, 0.68, 0.28); thump(b.dry, 75, 0.48, 0.42, 0.055)
    const rn = ctx.createOscillator(), rG = ctx.createGain(); rn.type = "sine"
    rn.frequency.setValueAtTime(2600, t+0.04); rn.frequency.exponentialRampToValueAtTime(300, t+0.65)
    rG.gain.setValueAtTime(0.26, t+0.04); rG.gain.exponentialRampToValueAtTime(0.001, t+0.82)
    rn.connect(rG); rG.connect(b.wet); rn.start(t+0.04); rn.stop(t+0.9)
  },
  stun: () => {
    const b = makeBus(0.36, 0.68, 0.9); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    metalRing(b.wet, 2000, 0.3, 1.5)
    const wb = ctx.createOscillator(), wL = ctx.createOscillator(), wG = ctx.createGain(), lG = ctx.createGain()
    wb.type = "sine"; wb.frequency.value = 440; wL.frequency.value = 12; lG.gain.value = 80
    wL.connect(lG); lG.connect(wb.frequency)
    wG.gain.setValueAtTime(0, t); wG.gain.linearRampToValueAtTime(0.2, t+0.05); wG.gain.exponentialRampToValueAtTime(0.001, t+0.8)
    wb.connect(wG); wG.connect(b.wet); wb.start(t); wL.start(t); wb.stop(t+0.85); wL.stop(t+0.85)
    thump(b.dry, 205, 0.4, 0.15); noiseBlip(b.dry, 0.04, 0.38, 4000, 800, 0)
  },
  freeze: () => {
    const b = makeBus(0.45, 0.58, 1.25); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    noiseBlip(b.dry, 0.035, 0.85, 11000, 4800, 0); noiseBlip(b.dry, 0.07, 0.5, 4200, 750, 0.015)
    metalRing(b.wet, 2300, 0.18, 1.1, 0.03); metalRing(b.wet, 3000, 0.15, 0.85, 0.06); metalRing(b.wet, 4100, 0.12, 0.65, 0.09)
    thump(b.dry, 72, 0.35, 0.2, 0.04)
    const iz = ctx.createOscillator(), iG = ctx.createGain(); iz.type = "triangle"
    iz.frequency.setValueAtTime(3000, t); iz.frequency.exponentialRampToValueAtTime(400, t+0.32)
    iG.gain.setValueAtTime(0, t); iG.gain.linearRampToValueAtTime(0.28, t+0.04); iG.gain.exponentialRampToValueAtTime(0.001, t+0.46)
    iz.connect(iG); iG.connect(b.wet); iz.start(t); iz.stop(t+0.5)
  },
  boss_appear: () => {
    const b = makeBus(0.42, 0.85, 3.8); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    noiseBlip(b.dry, 0.38, 0.75, 380, 18, 0); thump(b.dry, 52, 0.88, 0.95); thump(b.dry, 40, 0.68, 1.4, 0.14)
    darkStab(b.wet, 44, 0.52, 2.4, 0.28); swoosh(b.wet, 115, 750, 0.65, 0.75, 0.18); heartbeat(b.wet, 0.55)
    const dr = ctx.createOscillator(), dG = ctx.createGain(); dr.type = "sawtooth"
    dr.frequency.setValueAtTime(34, t+0.45); dr.frequency.linearRampToValueAtTime(42, t+1.7)
    dG.gain.setValueAtTime(0,t+0.45); dG.gain.linearRampToValueAtTime(0.35,t+0.85); dG.gain.exponentialRampToValueAtTime(0.001,t+3.3)
    dr.connect(dG); dG.connect(b.wet); dr.start(t+0.45); dr.stop(t+3.4)
    metalRing(b.wet, 400, 0.46, 3.8, 0.52); metalRing(b.wet, 265, 0.36, 3.2, 0.57)
  },
  buff: () => {
    const b = makeBus(0.35, 0.68, 1.1); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    swoosh(b.wet, 190, 2600, 0.38, 0.16)
    ;[328,413,521,655].forEach((f,i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain(); osc.type = "triangle"; osc.frequency.value = f; const d = i*0.065
      g.gain.setValueAtTime(0,t+d); g.gain.linearRampToValueAtTime(0.14,t+d+0.04); g.gain.exponentialRampToValueAtTime(0.001,t+d+0.5)
      osc.connect(g); g.connect(b.wet); osc.start(t+d); osc.stop(t+d+0.55)
    })
    metalRing(b.wet, 920, 0.16, 1.1, 0.2)
  },
  debuff: () => {
    const b = makeBus(0.38, 0.65, 1.4); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    ;[230,194,163,137].forEach((f,i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain(); osc.type = "sawtooth"; osc.frequency.value = f; const d = i*0.075
      g.gain.setValueAtTime(0,t+d); g.gain.linearRampToValueAtTime(0.13/(i*0.3+1),t+d+0.04); g.gain.exponentialRampToValueAtTime(0.001,t+d+0.55)
      osc.connect(g); g.connect(b.wet); osc.start(t+d); osc.stop(t+d+0.6)
    })
    noiseBlip(b.dry, 0.12, 0.28, 1400, 180, 0); darkStab(b.wet, 108, 0.16, 0.95, 0.09)
  },
  charge: () => {
    const b = makeBus(0.38, 0.65, 1.5); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    const bd = ctx.createOscillator(), bG = ctx.createGain(); bd.type = "sawtooth"
    bd.frequency.setValueAtTime(38, t); bd.frequency.exponentialRampToValueAtTime(310, t+0.58)
    bG.gain.setValueAtTime(0,t); bG.gain.linearRampToValueAtTime(0.32,t+0.28); bG.gain.exponentialRampToValueAtTime(0.001,t+0.62)
    bd.connect(bG); bG.connect(b.dry); bd.start(t); bd.stop(t+0.65)
    noiseBlip(b.wet, 0.055, 0.2, 5200, 1900, 0.1); noiseBlip(b.wet, 0.055, 0.2, 5200, 1900, 0.22); noiseBlip(b.wet, 0.055, 0.2, 5200, 1900, 0.34)
    noiseBlip(b.dry, 0.07, 0.5, 7500, 2800, 0.55); metalRing(b.wet, 1550, 0.22, 0.75, 0.52)
  },
  treasure: () => {
    const b = makeBus(0.42, 0.68, 1.4); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    noiseBlip(b.dry, 0.1, 0.35, 1700, 110, 0); thump(b.dry, 130, 0.42, 0.2, 0.07)
    ;[2050,1720,2400,1940,2250,1620,2600].forEach((f,i) => metalRing(b.wet, f, 0.18, 0.75, 0.11+i*0.06))
    ;[523,659,784,1047,1319,1568].forEach((f,i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain(); osc.type = "sine"; osc.frequency.value = f; const d = 0.16+i*0.05
      g.gain.setValueAtTime(0,t+d); g.gain.linearRampToValueAtTime(0.12/(i*0.38+1),t+d+0.04); g.gain.exponentialRampToValueAtTime(0.001,t+d+0.85)
      osc.connect(g); g.connect(b.wet); osc.start(t+d); osc.stop(t+d+0.95)
    })
  },
  quest_complete: () => {
    const b = makeBus(0.4, 0.68, 1.9); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    ;[[390,0],[521,0.17],[656,0.34],[781,0.52]].forEach(([f,d]) => {
      const osc = ctx.createOscillator(), g = ctx.createGain(); osc.type = "triangle"; osc.frequency.value = f as number
      g.gain.setValueAtTime(0,t+(d as number)); g.gain.linearRampToValueAtTime(0.26,t+(d as number)+0.03); g.gain.exponentialRampToValueAtTime(0.001,t+(d as number)+0.52)
      osc.connect(g); g.connect(b.wet); osc.start(t+(d as number)); osc.stop(t+(d as number)+0.56)
    })
    metalRing(b.wet, 1020, 0.26, 2.4, 0.5); noiseBlip(b.dry, 0.07, 0.38, 4800, 1100, 0.48); thump(b.dry, 160, 0.4, 0.26, 0.52)
  },
  item_equip: () => {
    const b = makeBus(0.48, 0.52, 0.75); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    noiseBlip(b.dry, 0.045, 0.62, 7200, 2400, 0)
    metalRing(b.wet, 1400, 0.2, 0.66); metalRing(b.wet, 1020, 0.17, 0.86, 0.032); thump(b.dry, 170, 0.32, 0.16, 0.018)
    const hm = ctx.createOscillator(), hG = ctx.createGain(); hm.type = "sine"
    hm.frequency.setValueAtTime(215, t+0.04); hm.frequency.linearRampToValueAtTime(430, t+0.22)
    hG.gain.setValueAtTime(0,t+0.04); hG.gain.linearRampToValueAtTime(0.16,t+0.1); hG.gain.exponentialRampToValueAtTime(0.001,t+0.5)
    hm.connect(hG); hG.connect(b.wet); hm.start(t+0.04); hm.stop(t+0.54)
  },
  summon: () => {
    const b = makeBus(0.35, 0.82, 2.7); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    const pt = ctx.createOscillator(), pL = ctx.createOscillator(), pG = ctx.createGain(), pLG = ctx.createGain()
    pt.type = "sawtooth"; pt.frequency.setValueAtTime(52, t); pt.frequency.exponentialRampToValueAtTime(430, t+0.85)
    pL.frequency.value = 7.5; pLG.gain.value = 22; pL.connect(pLG); pLG.connect(pt.frequency)
    pG.gain.setValueAtTime(0,t); pG.gain.linearRampToValueAtTime(0.38,t+0.38); pG.gain.exponentialRampToValueAtTime(0.001,t+1.0)
    pt.connect(pG); pG.connect(b.wet); pt.start(t); pL.start(t); pt.stop(t+1.1); pL.stop(t+1.1)
    noiseBlip(b.dry, 0.13, 0.72, 4200, 110, 0.82); thump(b.dry, 88, 0.76, 0.62, 0.85); thump(b.dry, 52, 0.52, 0.86, 0.89)
    ;[521,656,781,985,1316].forEach((f,i) => metalRing(b.wet, f, 0.2, 1.9, 0.88+i*0.055))
    darkStab(b.wet, 80, 0.26, 1.7, 0.86)
  },
  // ── Combat weapon / beast / boss SFX ──────────────────────────────────────
  bite: () => {
    const b = makeBus(0.68, 0.3, 0.55); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    // Low beast snarl -> sudden jaw snap
    const gr = ctx.createOscillator(), grG = ctx.createGain()
    gr.type = "sawtooth"; gr.frequency.setValueAtTime(145, t); gr.frequency.exponentialRampToValueAtTime(62, t + 0.12)
    grG.gain.setValueAtTime(0.24, t); grG.gain.exponentialRampToValueAtTime(0.001, t + 0.14)
    gr.connect(grG); grG.connect(b.dry); gr.start(t); gr.stop(t + 0.15)
    noiseBlip(b.dry, 0.045, 0.85, 3600, 480, 0.06)
    noiseBlip(b.dry, 0.05, 0.7, 2200, 220, 0.085)
    thump(b.dry, 130, 0.62, 0.16, 0.065)
    metalRing(b.wet, 1650, 0.14, 0.18, 0.065)
  },
  claw: () => {
    const b = makeBus(0.66, 0.34, 0.6); if (!b) return
    // Triple rapid ripping slashes
    ;[0, 0.048, 0.095].forEach((d, idx) => {
      swoosh(b.dry, 2200 + idx * 450, 720, 0.48, 0.07, d)
      noiseBlip(b.dry, 0.04, 0.58, 5800, 1200, d + 0.015)
      thump(b.dry, 110 - idx * 14, 0.34, 0.1, d + 0.015)
    })
  },
  bow: () => {
    const b = makeBus(0.62, 0.38, 0.65); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    // Bowstring twang
    const tw = ctx.createOscillator(), twG = ctx.createGain()
    tw.type = "triangle"; tw.frequency.setValueAtTime(240, t); tw.frequency.exponentialRampToValueAtTime(115, t + 0.11)
    twG.gain.setValueAtTime(0.32, t); twG.gain.exponentialRampToValueAtTime(0.001, t + 0.13)
    tw.connect(twG); twG.connect(b.dry); tw.start(t); tw.stop(t + 0.14)
    // High-speed arrow flight whistle + crisp stick impact
    swoosh(b.wet, 3200, 1100, 0.42, 0.14, 0.02)
    noiseBlip(b.dry, 0.032, 0.62, 6400, 1600, 0.11)
    thump(b.dry, 185, 0.36, 0.09, 0.11)
  },
  slash: () => {
    const b = makeBus(0.64, 0.38, 0.65); if (!b) return
    swoosh(b.dry, 1750, 4400, 0.46, 0.08)
    metalRing(b.wet, 2350, 0.2, 0.32, 0.025)
    noiseBlip(b.dry, 0.048, 0.68, 6200, 950, 0.03)
    thump(b.dry, 125, 0.38, 0.14, 0.03)
  },
  cannon: () => {
    const b = makeBus(0.68, 0.52, 1.4); if (!b) return
    noiseBlip(b.dry, 0.24, 0.95, 1800, 40, 0)
    thump(b.dry, 95, 0.9, 0.48, 0)
    thump(b.wet, 44, 0.72, 0.75, 0.04)
    swoosh(b.wet, 1600, 320, 0.42, 0.22, 0.05)
  },
  boss_skill: () => {
    const b = makeBus(0.45, 0.8, 2.4); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    thump(b.dry, 68, 0.88, 0.55, 0)
    thump(b.dry, 42, 0.7, 0.85, 0.08)
    darkStab(b.wet, 58, 0.42, 1.5, 0.04)
    swoosh(b.wet, 180, 2400, 0.6, 0.28, 0.02)
    noiseBlip(b.dry, 0.22, 0.78, 3200, 60, 0.08)
    ;[520, 780, 1040].forEach((f, i) => metalRing(b.wet, f, 0.22, 1.6, 0.08 + i * 0.04))
    const roar = ctx.createOscillator(), rG = ctx.createGain()
    roar.type = "sawtooth"; roar.frequency.setValueAtTime(128, t); roar.frequency.exponentialRampToValueAtTime(48, t + 0.65)
    rG.gain.setValueAtTime(0.26, t); rG.gain.exponentialRampToValueAtTime(0.001, t + 0.72)
    roar.connect(rG); rG.connect(b.wet); roar.start(t); roar.stop(t + 0.75)
  },
  raid_gong: () => {
    const b = makeBus(0.4, 0.85, 3.4); if (!b) return
    thump(b.dry, 55, 0.85, 0.85, 0)
    ;[210, 315, 420, 635].forEach((f, i) => metalRing(b.wet, f, 0.3 / (i * 0.4 + 1), 3.0, i * 0.015))
    noiseBlip(b.dry, 0.14, 0.55, 2400, 90, 0)
  },
  // ── Economy, Gacha, Excavation & Event SFX ────────────────────────────────
  coin: () => {
    const b = makeBus(0.5, 0.5, 0.6); if (!b) return
    ;[2200, 2850, 3420].forEach((f, i) => metalRing(b.wet, f, 0.16, 0.36, i * 0.048))
    thump(b.dry, 240, 0.16, 0.08, 0)
  },
  gacha_meteor: () => {
    const b = makeBus(0.4, 0.78, 2.0); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    swoosh(b.wet, 240, 4200, 0.55, 0.68, 0)
    const gl = ctx.createOscillator(), gG = ctx.createGain()
    gl.type = "sine"; gl.frequency.setValueAtTime(220, t); gl.frequency.exponentialRampToValueAtTime(1180, t + 0.72)
    gG.gain.setValueAtTime(0.01, t); gG.gain.linearRampToValueAtTime(0.24, t + 0.45); gG.gain.exponentialRampToValueAtTime(0.001, t + 0.82)
    gl.connect(gG); gG.connect(b.wet); gl.start(t); gl.stop(t + 0.85)
    ;[660, 880, 1100].forEach((f, i) => metalRing(b.wet, f, 0.11, 0.9, 0.25 + i * 0.1))
  },
  gacha_burst: () => {
    const b = makeBus(0.5, 0.78, 2.2); if (!b) return
    thump(b.dry, 110, 0.82, 0.45, 0)
    thump(b.dry, 55, 0.65, 0.7, 0.05)
    noiseBlip(b.dry, 0.18, 0.78, 5200, 140, 0)
    ;[523, 659, 784, 1047, 1319].forEach((f, i) => metalRing(b.wet, f, 0.2, 1.5, 0.03 + i * 0.045))
  },
  gacha_rare: () => {
    const b = makeBus(0.38, 0.85, 2.8); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    thump(b.dry, 96, 0.78, 0.52, 0)
    ;[523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98].forEach((f, i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain()
      osc.type = i % 2 === 0 ? "triangle" : "sine"; osc.frequency.value = f
      const d = i * 0.07
      g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(0.2, t + d + 0.03)
      g.gain.exponentialRampToValueAtTime(0.001, t + d + 1.45)
      osc.connect(g); g.connect(b.wet); osc.start(t + d); osc.stop(t + d + 1.5)
    })
    metalRing(b.wet, 2093, 0.24, 2.2, 0.24)
  },
  dig_pickaxe: () => {
    const b = makeBus(0.7, 0.35, 0.6); if (!b) return
    // Crisp iron pickaxe clink + rock crunch
    metalRing(b.wet, 2750, 0.22, 0.28, 0)
    metalRing(b.wet, 1980, 0.16, 0.22, 0.015)
    noiseBlip(b.dry, 0.09, 0.72, 2600, 180, 0.01)
    thump(b.dry, 135, 0.5, 0.16, 0.005)
  },
  dig_found: () => {
    const b = makeBus(0.45, 0.72, 1.5); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    ;[587.3, 784.0, 987.8, 1174.7, 1568.0].forEach((f, i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain()
      osc.type = "sine"; osc.frequency.value = f
      const d = i * 0.06
      g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(0.18, t + d + 0.025)
      g.gain.exponentialRampToValueAtTime(0.001, t + d + 0.8)
      osc.connect(g); g.connect(b.wet); osc.start(t + d); osc.stop(t + d + 0.85)
    })
    metalRing(b.wet, 1960, 0.22, 1.3, 0.12)
  },
  dig_empty: () => {
    const b = makeBus(0.65, 0.25, 0.45); if (!b) return
    thump(b.dry, 88, 0.42, 0.18, 0)
    noiseBlip(b.dry, 0.11, 0.45, 950, 90, 0.01)
  },
  event_notify: () => {
    const b = makeBus(0.4, 0.75, 1.9); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    ;[392.0, 493.88, 587.33, 783.99].forEach((f, i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain()
      osc.type = i === 0 ? "triangle" : "sine"; osc.frequency.value = f
      const d = i * 0.085
      g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(0.19, t + d + 0.03)
      g.gain.exponentialRampToValueAtTime(0.001, t + d + 1.05)
      osc.connect(g); g.connect(b.wet); osc.start(t + d); osc.stop(t + d + 1.1)
    })
    metalRing(b.wet, 1568, 0.2, 1.4, 0.2)
  },
  // ── Unique Multi-Stage Ultimate SFX Themes ────────────────────────────────
  ult_thunder: () => {
    const b = makeBus(0.58, 0.62, 1.9); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    // 1. Static arc charge buildup
    swoosh(b.wet, 900, 6800, 0.45, 0.22, 0)
    ;[1320, 1980, 2640].forEach((f, i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain()
      osc.type = "square"; osc.frequency.setValueAtTime(f, t + i * 0.05)
      g.gain.setValueAtTime(0.08, t + i * 0.05); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22 + i * 0.05)
      osc.connect(g); g.connect(b.wet); osc.start(t + i * 0.05); osc.stop(t + 0.28 + i * 0.05)
    })
    // 2. Razor lightning strike crack + rolling sky thunderclap
    noiseBlip(b.dry, 0.075, 1.15, 14000, 240, 0.24)
    noiseBlip(b.dry, 0.09, 0.9, 10000, 180, 0.34)
    thump(b.dry, 160, 0.92, 0.28, 0.24)
    thump(b.wet, 52, 0.85, 1.15, 0.28)
    noiseBlip(b.wet, 0.95, 0.72, 950, 35, 0.3)
  },
  ult_eclipse: () => {
    const b = makeBus(0.42, 0.82, 2.8); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    // 1. Gravity eclipse pull & dark choir chord
    darkStab(b.wet, 58, 0.44, 1.6, 0)
    const sub = ctx.createOscillator(), sG = ctx.createGain()
    sub.type = "sine"; sub.frequency.setValueAtTime(140, t); sub.frequency.exponentialRampToValueAtTime(34, t + 0.45)
    sG.gain.setValueAtTime(0.01, t); sG.gain.linearRampToValueAtTime(0.55, t + 0.26); sG.gain.exponentialRampToValueAtTime(0.001, t + 0.55)
    sub.connect(sG); sG.connect(b.dry); sub.start(t); sub.stop(t + 0.58)
    // 2. Vacuum crescent tear & heavy void boom
    swoosh(b.dry, 3600, 240, 0.52, 0.2, 0.3)
    noiseBlip(b.dry, 0.28, 0.88, 1200, 30, 0.46)
    thump(b.dry, 44, 0.92, 0.95, 0.46)
    metalRing(b.wet, 415, 0.24, 1.9, 0.48)
  },
  ult_ice: () => {
    const b = makeBus(0.45, 0.72, 2.1); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    // 1. Freezing blizzard sweep & ascending crystal chimes
    swoosh(b.wet, 4200, 900, 0.48, 0.35, 0)
    ;[1760, 2349, 2793, 3520].forEach((f, i) => metalRing(b.wet, f, 0.17, 1.2, 0.04 + i * 0.065))
    // 2. Massive glacial shatter
    const ch = ctx.createOscillator(), cG = ctx.createGain()
    ch.type = "triangle"; ch.frequency.setValueAtTime(2400, t + 0.28); ch.frequency.exponentialRampToValueAtTime(220, t + 0.56)
    cG.gain.setValueAtTime(0.32, t + 0.28); cG.gain.exponentialRampToValueAtTime(0.001, t + 0.62)
    ch.connect(cG); cG.connect(b.wet); ch.start(t + 0.28); ch.stop(t + 0.65)
    noiseBlip(b.dry, 0.16, 0.9, 12000, 2600, 0.36)
    thump(b.dry, 84, 0.72, 0.45, 0.36)
  },
  ult_dragon: () => {
    const b = makeBus(0.55, 0.7, 2.2); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    // 1. Deep resonant dragon roar (FM growl + lowpass roar sweep)
    const mod = ctx.createOscillator(), mG = ctx.createGain()
    const car = ctx.createOscillator(), cG = ctx.createGain()
    const lp = ctx.createBiquadFilter(); lp.type = "bandpass"; lp.Q.value = 1.6
    lp.frequency.setValueAtTime(420, t); lp.frequency.exponentialRampToValueAtTime(1150, t + 0.22); lp.frequency.exponentialRampToValueAtTime(240, t + 0.85)
    mod.frequency.value = 38; mG.gain.value = 65
    car.type = "sawtooth"; car.frequency.setValueAtTime(124, t); car.frequency.exponentialRampToValueAtTime(54, t + 0.85)
    mod.connect(mG); mG.connect(car.frequency)
    cG.gain.setValueAtTime(0.01, t); cG.gain.linearRampToValueAtTime(0.58, t + 0.12); cG.gain.exponentialRampToValueAtTime(0.001, t + 0.92)
    car.connect(lp); lp.connect(cG); cG.connect(b.wet); cG.connect(b.dry)
    mod.start(t); car.start(t); mod.stop(t + 0.95); car.stop(t + 0.95)
    // 2. Blazing breath inferno explosion
    swoosh(b.dry, 240, 3200, 0.62, 0.32, 0.22)
    noiseBlip(b.wet, 0.55, 0.82, 2400, 70, 0.28)
    thump(b.dry, 76, 0.88, 0.62, 0.26)
  },
  ult_starfall: () => {
    const b = makeBus(0.42, 0.78, 2.4); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    // 1. Constellation chime arpeggio
    ;[659.25, 880, 1174.66, 1567.98, 2093].forEach((f, i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain()
      osc.type = "sine"; osc.frequency.value = f; const d = i * 0.055
      g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(0.18, t + d + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + d + 0.85)
      osc.connect(g); g.connect(b.wet); osc.start(t + d); osc.stop(t + d + 0.9)
    })
    // 2. Triple falling meteor whistles + cosmic impacts
    ;[0.24, 0.38, 0.52].forEach((d, i) => {
      swoosh(b.dry, 3600 - i * 350, 260, 0.45, 0.16, d)
      thump(b.dry, 125 - i * 16, 0.75, 0.34, d + 0.12)
      noiseBlip(b.dry, 0.12, 0.65, 3400, 90, d + 0.12)
    })
  },
  ult_divine: () => {
    const b = makeBus(0.35, 0.88, 3.0); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    // 1. Cathedral radiant chord + ascending golden bells
    ;[261.63, 392.0, 493.88, 659.25, 783.99, 1046.5].forEach((f, i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain()
      osc.type = i < 2 ? "triangle" : "sine"; osc.frequency.value = f; const d = i * 0.045
      g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(0.2 / (i * 0.25 + 1), t + d + 0.06)
      g.gain.exponentialRampToValueAtTime(0.001, t + d + 1.55)
      osc.connect(g); g.connect(b.wet); osc.start(t + d); osc.stop(t + d + 1.65)
    })
    metalRing(b.wet, 1046.5, 0.28, 2.5, 0.18)
    metalRing(b.wet, 1567.98, 0.2, 2.1, 0.24)
    thump(b.dry, 98, 0.58, 0.42, 0.22)
  },
  ult_railgun: () => {
    const b = makeBus(0.55, 0.52, 1.4); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    // 1. Cyber lock-on telemetry pips
    ;[0, 0.07, 0.14].forEach((d, i) => {
      const pip = ctx.createOscillator(), pG = ctx.createGain()
      pip.type = "square"; pip.frequency.value = 1800 + i * 420
      pG.gain.setValueAtTime(0.14, t + d); pG.gain.exponentialRampToValueAtTime(0.001, t + d + 0.048)
      pip.connect(pG); pG.connect(b.dry); pip.start(t + d); pip.stop(t + d + 0.055)
    })
    // 2. Capacitor charge whine -> rail blast
    const ch = ctx.createOscillator(), cG = ctx.createGain()
    ch.type = "sawtooth"; ch.frequency.setValueAtTime(160, t + 0.08); ch.frequency.exponentialRampToValueAtTime(2900, t + 0.34)
    cG.gain.setValueAtTime(0.01, t + 0.08); cG.gain.linearRampToValueAtTime(0.26, t + 0.32); cG.gain.exponentialRampToValueAtTime(0.001, t + 0.38)
    ch.connect(cG); cG.connect(b.wet); ch.start(t + 0.08); ch.stop(t + 0.4)
    noiseBlip(b.dry, 0.22, 1.05, 11000, 120, 0.34)
    thump(b.dry, 130, 0.95, 0.45, 0.34)
    swoosh(b.wet, 5200, 180, 0.55, 0.38, 0.35)
  },
  ult_singularity: () => {
    const b = makeBus(0.45, 0.78, 2.5); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    // 1. Arcane clockwork ticks accelerating
    ;[0, 0.09, 0.16, 0.21, 0.25].forEach(d => {
      metalRing(b.wet, 3100, 0.16, 0.14, d)
      noiseBlip(b.dry, 0.02, 0.36, 7000, 2200, d)
    })
    // 2. Time-warp frequency inversion + dimensional detonation
    const wr = ctx.createOscillator(), wG = ctx.createGain()
    wr.type = "sine"; wr.frequency.setValueAtTime(980, t + 0.24); wr.frequency.exponentialRampToValueAtTime(52, t + 0.46)
    wG.gain.setValueAtTime(0.32, t + 0.24); wG.gain.exponentialRampToValueAtTime(0.001, t + 0.56)
    wr.connect(wG); wG.connect(b.wet); wr.start(t + 0.24); wr.stop(t + 0.58)
    thump(b.dry, 46, 0.95, 0.85, 0.42)
    darkStab(b.wet, 73.4, 0.38, 1.4, 0.44)
  },
  ult_blade: () => {
    const b = makeBus(0.62, 0.48, 1.2); if (!b) return
    // 1. Crisp katana draw chime
    metalRing(b.wet, 3200, 0.28, 0.55, 0)
    swoosh(b.dry, 1200, 5600, 0.46, 0.08, 0)
    // 2. Five lightning-fast crisscross anime slashes
    ;[0.12, 0.19, 0.25, 0.31, 0.38].forEach((d, i) => {
      swoosh(b.dry, 2400 + i * 350, 700, 0.52, 0.065, d)
      metalRing(b.wet, 2100 + i * 240, 0.18, 0.24, d + 0.01)
      noiseBlip(b.dry, 0.036, 0.72, 7500, 1200, d + 0.01)
    })
    // 3. Final execution clang + deep thud
    thump(b.dry, 88, 0.9, 0.42, 0.46)
    metalRing(b.wet, 1480, 0.32, 1.15, 0.46)
  },
  ult_naval: () => {
    const b = makeBus(0.62, 0.58, 1.8); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    // 1. Deep warship foghorn brass blast
    ;[98, 146.83].forEach((f, idx) => {
      const horn = ctx.createOscillator(), lp = ctx.createBiquadFilter(), hG = ctx.createGain()
      horn.type = "sawtooth"; horn.frequency.value = f
      lp.type = "lowpass"; lp.frequency.value = 480
      hG.gain.setValueAtTime(0, t); hG.gain.linearRampToValueAtTime(0.28 / (idx + 1), t + 0.08)
      hG.gain.exponentialRampToValueAtTime(0.001, t + 0.58)
      horn.connect(lp); lp.connect(hG); hG.connect(b.wet); horn.start(t); horn.stop(t + 0.62)
    })
    // 2. Triple staggered cannon broadsides
    ;[0.22, 0.36, 0.5].forEach((d, i) => {
      noiseBlip(b.dry, 0.22, 0.95, 1900, 45, d)
      thump(b.dry, 94 - i * 10, 0.92, 0.46, d)
      swoosh(b.wet, 1400, 260, 0.42, 0.2, d + 0.03)
    })
  },
  ult_tsunami: () => {
    const b = makeBus(0.5, 0.75, 2.3); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    // 1. Crashing ocean surf crescendo
    swoosh(b.wet, 180, 2600, 0.65, 0.45, 0)
    noiseBlip(b.wet, 0.75, 0.78, 1800, 75, 0.16)
    // 2. Deep Leviathan tide horn
    const lv = ctx.createOscillator(), lG = ctx.createGain()
    lv.type = "triangle"; lv.frequency.setValueAtTime(84, t + 0.05); lv.frequency.exponentialRampToValueAtTime(48, t + 0.78)
    lG.gain.setValueAtTime(0, t + 0.05); lG.gain.linearRampToValueAtTime(0.42, t + 0.22); lG.gain.exponentialRampToValueAtTime(0.001, t + 0.85)
    lv.connect(lG); lG.connect(b.wet); lv.start(t + 0.05); lv.stop(t + 0.9)
    thump(b.dry, 62, 0.86, 0.62, 0.32)
  },
  ult_nature: () => {
    const b = makeBus(0.35, 0.8, 2.4); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    // World-Tree lush harmonic bloom + wind-chime cascade
    ;[293.66, 369.99, 440, 587.33, 739.99, 880, 1174.66].forEach((f, i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain()
      osc.type = i % 2 === 0 ? "triangle" : "sine"; osc.frequency.value = f; const d = i * 0.06
      g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(0.18, t + d + 0.04)
      g.gain.exponentialRampToValueAtTime(0.001, t + d + 1.15)
      osc.connect(g); g.connect(b.wet); osc.start(t + d); osc.stop(t + d + 1.2)
    })
    swoosh(b.wet, 650, 3200, 0.32, 0.45, 0.04)
    metalRing(b.wet, 1480, 0.16, 1.8, 0.26)
  },
  ult_plague: () => {
    const b = makeBus(0.45, 0.72, 1.9); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    // 1. Bubbling cauldron + venomous tritone hiss
    ;[135, 192, 152, 224, 168].forEach((f, i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain()
      const d = i * 0.065
      osc.type = "sine"; osc.frequency.setValueAtTime(f, t + d); osc.frequency.exponentialRampToValueAtTime(f * 1.45, t + d + 0.08)
      g.gain.setValueAtTime(0.16, t + d); g.gain.exponentialRampToValueAtTime(0.001, t + d + 0.14)
      osc.connect(g); g.connect(b.wet); osc.start(t + d); osc.stop(t + d + 0.16)
    })
    darkStab(b.wet, 78, 0.32, 1.2, 0.12)
    noiseBlip(b.wet, 0.55, 0.52, 2600, 420, 0.2)
    thump(b.dry, 68, 0.65, 0.42, 0.28)
  },
  ult_reaper: () => {
    const b = makeBus(0.5, 0.76, 2.3); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    // 1. Cold spectral scythe sweep & chain rattle
    swoosh(b.dry, 2900, 320, 0.56, 0.24, 0.04)
    metalRing(b.wet, 1850, 0.24, 0.9, 0.16)
    metalRing(b.wet, 925, 0.22, 1.2, 0.2)
    // 2. Haunting soul-harvest glide + heavy drop
    const gh = ctx.createOscillator(), gG = ctx.createGain()
    gh.type = "sine"; gh.frequency.setValueAtTime(520, t + 0.15); gh.frequency.exponentialRampToValueAtTime(140, t + 0.85)
    gG.gain.setValueAtTime(0, t + 0.15); gG.gain.linearRampToValueAtTime(0.24, t + 0.26); gG.gain.exponentialRampToValueAtTime(0.001, t + 0.95)
    gh.connect(gG); gG.connect(b.wet); gh.start(t + 0.15); gh.stop(t + 1.0)
    thump(b.dry, 56, 0.9, 0.68, 0.24)
  },
  ult_cosmic: () => {
    const b = makeBus(0.45, 0.8, 2.5); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    // 1. Dimensional prism cracks
    ;[0, 0.07, 0.14].forEach((d, i) => {
      metalRing(b.wet, 2400 + i * 520, 0.2, 0.5, d)
      noiseBlip(b.dry, 0.035, 0.7, 9800, 2600, d)
    })
    // 2. Radiant prismatic burst chord
    ;[293.66, 440, 554.37, 880, 1108.73].forEach((f, i) => {
      const osc = ctx.createOscillator(), g = ctx.createGain()
      osc.type = i === 0 ? "sawtooth" : "triangle"; osc.frequency.value = f
      g.gain.setValueAtTime(0, t + 0.22); g.gain.linearRampToValueAtTime(0.18 / (i * 0.35 + 1), t + 0.27)
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.35)
      osc.connect(g); g.connect(b.wet); osc.start(t + 0.22); osc.stop(t + 1.4)
    })
    thump(b.dry, 72, 0.9, 0.58, 0.24)
  },
  ult_beast: () => {
    const b = makeBus(0.65, 0.5, 1.4); if (!b) return
    const { ctx } = b, t = ctx.currentTime
    // 1. Feral beast roar + rapid triple rend + ground-slam shockwave
    const br = ctx.createOscillator(), bG = ctx.createGain()
    br.type = "sawtooth"; br.frequency.setValueAtTime(165, t); br.frequency.exponentialRampToValueAtTime(58, t + 0.35)
    bG.gain.setValueAtTime(0.36, t); bG.gain.exponentialRampToValueAtTime(0.001, t + 0.4)
    br.connect(bG); bG.connect(b.dry); br.start(t); br.stop(t + 0.42)
    ;[0.12, 0.2, 0.28].forEach((d, idx) => {
      swoosh(b.dry, 2400 + idx * 350, 620, 0.55, 0.08, d)
      noiseBlip(b.dry, 0.05, 0.72, 5200, 800, d + 0.01)
    })
    thump(b.dry, 78, 0.95, 0.55, 0.36)
    noiseBlip(b.dry, 0.18, 0.85, 2200, 60, 0.36)
  },
}

// ═══════════════════════════════════════════════════════════════════════════════
//  BACKGROUND MUSIC ENGINE v5 — VIẾT LẠI HOÀN TOÀN
//
//  Vấn đề v4:
//  - Drone sawtooth qua LP 650Hz → âm mù, ngang, không có màu sắc
//  - Bass 1 osc liên tục = blur, không nghe rõ nốt, thiếu attack
//  - Drum: kick + noise body quá mờ, thiếu snare, hi-hat không pattern
//  - Không có melody → nhạc không có hồn
//
//  V5 fix:
//  1. KICK rõ: sine 80→25Hz trong 0.18s, gain 0→peak→0 = punch thật
//  2. SNARE thật: noise HP 2500Hz + snap tone 200Hz, transient sắc
//  3. HI-HAT pattern thật: open/closed theo groove, không chỉ upbeat
//  4. BASS: mỗi nốt = 1 osc riêng, attack nhanh, release có shape
//     → nghe rõ từng bước, có groove
//  5. MELODY: arpeggio sine qua reverb lớn — chỉ cần 8-16 nốt/phrase
//     → có giai điệu, người chơi nhận ra được
//  6. PAD: sine chord trầm, vol thấp, reverb dài — nền hòa âm ấm
//
//  Scales:
//  - LOBBY : D minor (Dm–Bb–F–C) — tối nhưng có chiều sâu, không deadpan
//  - BATTLE: A Phrygian (Am–Bb–C–Am) — căng thẳng, aggressive
//  - BOSS  : B diminished arpeggio — dissonant, terrifying
// ═══════════════════════════════════════════════════════════════════════════════

interface MusicLayer { cleanup: () => void }

interface MusicState {
  mode:        MusicMode | null
  masterGain:  GainNode  | null
  layers:      MusicLayer[]
  // drum sequencer
  drumTimer:   ReturnType<typeof setTimeout> | null
  drumStep:    number
  drumBpm:     number
  drumPattern: number[]   // kick pattern: accent 0..1
  snarePattern: number[]  // snare: 0 or 1
  hatPattern:  number[]   // hat: 0=off, 1=closed, 2=open
  drumVol:     number
  drumPhase:   number
  // melody sequencer
  melTimer:    ReturnType<typeof setTimeout> | null
  melStep:     number
  melNotes:    number[]
  melBpm:      number
  melVol:      number
  melPhase:    number
  melSubdiv:   number     // notes per beat (2 = 8th, 4 = 16th)
  // bass sequencer
  bassTimer:   ReturnType<typeof setTimeout> | null
  bassStep:    number
  bassNotes:   number[]
  bassBpm:     number
  bassVol:     number
  bassPhase:   number
}

const _music: MusicState = {
  mode: null, masterGain: null, layers: [],
  drumTimer: null, drumStep: 0, drumBpm: 90,
  drumPattern: [], snarePattern: [], hatPattern: [], drumVol: 0.3, drumPhase: 0,
  melTimer: null, melStep: 0, melNotes: [], melBpm: 90,
  melVol: 0.07, melPhase: 0, melSubdiv: 2,
  bassTimer: null, bassStep: 0, bassNotes: [], bassBpm: 90, bassVol: 0.18, bassPhase: 0,
}

const TICK_MS   = 50
const LOOKAHEAD = 0.1

// ── KICK: sine pitch drop, rõ ràng, punch ─────────────────────────────────────
function playKick(when: number, vol: number) {
  const ctx = getCtx(), mg = _music.masterGain; if (!ctx || !mg) return
  const osc = ctx.createOscillator(), g = ctx.createGain()
  osc.type = "sine"
  osc.frequency.setValueAtTime(82, when)
  osc.frequency.exponentialRampToValueAtTime(28, when + 0.18)
  g.gain.setValueAtTime(0.001, when)
  g.gain.linearRampToValueAtTime(vol, when + 0.004)
  g.gain.exponentialRampToValueAtTime(0.001, when + 0.32)
  osc.connect(g); g.connect(mg); osc.start(when); osc.stop(when + 0.35)
  // Click transient
  const click = ctx.createOscillator(), cg = ctx.createGain()
  click.type = "square"; click.frequency.value = 1200
  cg.gain.setValueAtTime(vol * 0.25, when); cg.gain.exponentialRampToValueAtTime(0.001, when + 0.012)
  click.connect(cg); cg.connect(mg); click.start(when); click.stop(when + 0.015)
}

// ── SNARE: noise + snap tone ───────────────────────────────────────────────────
function playSnare(when: number, vol: number) {
  const ctx = getCtx(), mg = _music.masterGain; if (!ctx || !mg) return
  const buf = getNoiseBuf(); if (!buf) return
  // Noise body
  const src = ctx.createBufferSource(); src.buffer = buf
  src.playbackRate.value = 1 + Math.random() * 0.05
  const hp  = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 2200
  const bp  = ctx.createBiquadFilter(); bp.type = "peaking";  bp.frequency.value = 4500; bp.gain.value = 6
  const ng  = ctx.createGain()
  ng.gain.setValueAtTime(0.001, when)
  ng.gain.linearRampToValueAtTime(vol * 0.85, when + 0.003)
  ng.gain.exponentialRampToValueAtTime(0.001, when + 0.14)
  src.connect(hp); hp.connect(bp); bp.connect(ng); ng.connect(mg)
  src.start(when); src.stop(when + 0.16)
  // Snap tone
  const snap = ctx.createOscillator(), sg = ctx.createGain()
  snap.type = "triangle"; snap.frequency.value = 220
  sg.gain.setValueAtTime(vol * 0.35, when); sg.gain.exponentialRampToValueAtTime(0.001, when + 0.06)
  snap.connect(sg); sg.connect(mg); snap.start(when); snap.stop(when + 0.07)
}

// ── HI-HAT: closed (short) và open (longer) ───────────────────────────────────
function playHiHat(when: number, vol: number, open: boolean) {
  const ctx = getCtx(), mg = _music.masterGain; if (!ctx || !mg) return
  const buf = getNoiseBuf(); if (!buf) return
  const src = ctx.createBufferSource(); src.buffer = buf
  src.playbackRate.value = 1.5 + Math.random() * 0.3
  const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 8000
  const hg = ctx.createGain()
  const dur = open ? 0.18 : 0.04
  hg.gain.setValueAtTime(vol, when); hg.gain.exponentialRampToValueAtTime(0.001, when + dur)
  src.connect(hp); hp.connect(hg); hg.connect(mg)
  src.start(when); src.stop(when + dur + 0.02)
}

// ── DRUM SEQUENCER ─────────────────────────────────────────────────────────────
function startDrumSequencer(bpm: number, kick: number[], snare: number[], hat: number[], vol: number) {
  _music.drumBpm = bpm; _music.drumPattern = kick; _music.snarePattern = snare
  _music.hatPattern = hat; _music.drumVol = vol; _music.drumStep = 0
  const ctx = getCtx(); if (!ctx) return
  _music.drumPhase = ctx.currentTime + 0.05

  function tick() {
    const ctx2 = getCtx(); if (!ctx2 || !_music.masterGain) return
    const beat2 = 60 / _music.drumBpm
    const now   = ctx2.currentTime
    while (true) {
      const step = _music.drumStep
      const when = _music.drumPhase + step * beat2 * 0.5 // 8th-note grid
      if (when > now + LOOKAHEAD) break
      const ki = kick[step  % kick.length]
      const si = snare[step % snare.length]
      const hi = hat[step   % hat.length]
      if (ki > 0) playKick(when, _music.drumVol * ki)
      if (si > 0) playSnare(when, _music.drumVol * si * 0.85)
      if (hi > 0) playHiHat(when, _music.drumVol * 0.38, hi === 2)
      _music.drumStep++
    }
    _music.drumTimer = setTimeout(tick, TICK_MS)
  }
  tick()
}

function stopDrumSequencer() {
  if (_music.drumTimer) { clearTimeout(_music.drumTimer); _music.drumTimer = null }
}

// ── BASS SEQUENCER: mỗi nốt = 1 osc, attack rõ ──────────────────────────────
function startBassSequencer(bpm: number, notes: number[], subdiv: number, vol: number) {
  _music.bassBpm = bpm; _music.bassNotes = notes; _music.bassVol = vol; _music.bassStep = 0
  const ctx = getCtx(); if (!ctx) return
  _music.bassPhase = ctx.currentTime + 0.05
  const beat = 60 / bpm / subdiv

  function tick() {
    const ctx2 = getCtx(); if (!ctx2 || !_music.masterGain) return
    const now = ctx2.currentTime
    while (true) {
      const when = _music.bassPhase + _music.bassStep * beat
      if (when > now + LOOKAHEAD) break
      const f  = _music.bassNotes[_music.bassStep % _music.bassNotes.length]
      if (f > 0) {
        const osc = ctx2.createOscillator(), g = ctx2.createGain()
        const lp  = ctx2.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 600
        osc.type = "sawtooth"; osc.frequency.value = f
        const dur = beat * 0.75
        g.gain.setValueAtTime(0.001, when)
        g.gain.linearRampToValueAtTime(_music.bassVol, when + 0.015)
        g.gain.setValueAtTime(_music.bassVol * 0.7, when + dur * 0.6)
        g.gain.exponentialRampToValueAtTime(0.001, when + dur)
        osc.connect(lp); lp.connect(g); g.connect(_music.masterGain!)
        osc.start(when); osc.stop(when + dur + 0.01)
      }
      _music.bassStep++
    }
    _music.bassTimer = setTimeout(tick, TICK_MS)
  }
  tick()
}

function stopBassSequencer() {
  if (_music.bassTimer) { clearTimeout(_music.bassTimer); _music.bassTimer = null }
}

// ── MELODY SEQUENCER: arpeggio sine qua reverb ────────────────────────────────
function startMelodySequencer(bpm: number, notes: number[], subdiv: number, vol: number) {
  _music.melBpm = bpm; _music.melNotes = notes; _music.melVol = vol
  _music.melSubdiv = subdiv; _music.melStep = 0
  const ctx = getCtx(); if (!ctx) return
  _music.melPhase = ctx.currentTime + 0.05
  const beat = 60 / bpm / subdiv
  const rev  = getReverb(2.8)
  if (!rev || !_music.masterGain) return
  const revG = ctx.createGain(); revG.gain.value = 0.55
  revG.connect(rev); rev.connect(_music.masterGain)

  function tick() {
    const ctx2 = getCtx(); if (!ctx2 || !_music.masterGain) return
    const now  = ctx2.currentTime
    const b2   = 60 / _music.melBpm / _music.melSubdiv
    while (true) {
      const when = _music.melPhase + _music.melStep * b2
      if (when > now + LOOKAHEAD) break
      const f = _music.melNotes[_music.melStep % _music.melNotes.length]
      if (f > 0) {
        const osc = ctx2.createOscillator(), g = ctx2.createGain()
        osc.type = "triangle"; osc.frequency.value = f
        const dur = b2 * 0.55
        g.gain.setValueAtTime(0.001, when)
        g.gain.linearRampToValueAtTime(_music.melVol, when + 0.018)
        g.gain.exponentialRampToValueAtTime(0.001, when + dur)
        osc.connect(g); g.connect(revG)
        osc.start(when); osc.stop(when + dur + 0.01)
      }
      _music.melStep++
    }
    _music.melTimer = setTimeout(tick, TICK_MS)
  }
  tick()

  return () => {
    if (_music.melTimer) { clearTimeout(_music.melTimer); _music.melTimer = null }
    setTimeout(() => { try { revG.disconnect() } catch {} }, 200)
  }
}

function stopMelodySequencer() {
  if (_music.melTimer) { clearTimeout(_music.melTimer); _music.melTimer = null }
}

// ── PAD LAYER: sine chord, nền hòa âm ────────────────────────────────────────
function createPadLayer(freqs: number[], vol: number): MusicLayer | null {
  const ctx = getCtx(), mg = _music.masterGain; if (!ctx || !mg) return null
  const rev = getReverb(5.0)
  const padG = ctx.createGain(); padG.gain.value = 0
  const lpf  = ctx.createBiquadFilter(); lpf.type = "lowpass"; lpf.frequency.value = 900
  padG.connect(lpf); lpf.connect(mg)
  if (rev) { padG.connect(rev); rev.connect(mg) }

  const oscs: OscillatorNode[] = []
  freqs.forEach((f, i) => {
    const osc = ctx.createOscillator(), g = ctx.createGain()
    // Chỉ dùng sine — không sawtooth → không rè
    osc.type = "sine"; osc.frequency.value = f
    osc.detune.value = (i % 2 === 0 ? 1 : -1) * 4 // ±4 cent để tạo warmth nhẹ
    // Slow tremolo
    const lfo = ctx.createOscillator(), lG = ctx.createGain()
    lfo.frequency.value = 0.18 + i * 0.07; lG.gain.value = 0.08
    lfo.connect(lG); lG.connect(g.gain)
    g.gain.value = vol / (i * 0.6 + 1)
    osc.connect(g); g.connect(padG)
    osc.start(); lfo.start()
    ;(osc as any)._lfo = lfo
    oscs.push(osc)
  })

  // Fade in
  padG.gain.setValueAtTime(0, ctx.currentTime)
  padG.gain.linearRampToValueAtTime(1, ctx.currentTime + 3.0)

  return {
    cleanup: () => {
      padG.gain.setValueAtTime(padG.gain.value, ctx.currentTime)
      padG.gain.linearRampToValueAtTime(0, ctx.currentTime + 1.8)
      setTimeout(() => {
        oscs.forEach(o => { try { o.stop(); (o as any)._lfo?.stop() } catch {} })
        try { padG.disconnect(); lpf.disconnect() } catch {}
      }, 2000)
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  MODE COMPOSERS
// ─────────────────────────────────────────────────────────────────────────────

function composeLobby() {
  // D minor — Dm(D F A) — Bb(Bb D F) — F(F A C) — C(C E G)
  // Pad: D2 F2 A2 = 73.4, 87.3, 110 Hz
  const pad = createPadLayer([73.42, 87.31, 110.0, 146.8], 0.22)
  if (pad) _music.layers.push(pad)

  // Bass line: D–F–A–C–Bb–A–G–F (D minor đi xuống rồi lên)
  // BPM 68, quarter notes
  startBassSequencer(68,
    [73.42, 87.31, 110.0, 130.8, 116.5, 110.0, 98.00, 87.31,
     73.42, 65.41, 87.31, 110.0, 98.00, 87.31, 73.42, 0],
    1, 0.22)

  // Melody: D minor arpeggio lên xuống, 8th notes — nhẹ nhàng nhưng rõ
  // D E F G A Bb A G F E D C — lặp
  startMelodySequencer(68,
    [293.7, 329.6, 349.2, 392.0, 440.0, 466.2, 440.0, 392.0,
     349.2, 329.6, 293.7, 261.6, 293.7, 0, 349.2, 0],
    2, 0.075)

  // Drums: sparse, 68 BPM — trống từ xa, không nặng
  // 8th-note grid (step = 8th)
  // kick:  1...3.5. | 1...3...
  // snare: ..2...4. | ..2...4.
  // hat:   1.1.1.1. | 1.1.1.1.
  startDrumSequencer(68,
    [0.85, 0, 0, 0, 0.4, 0, 0.6, 0,  0.85, 0, 0, 0, 0.4, 0, 0.35, 0],
    [0, 0, 0.7, 0, 0, 0, 0.7, 0,    0, 0, 0.7, 0, 0, 0, 0.7, 0],
    [1, 0, 1, 0, 1, 0, 1, 0,         1, 0, 1, 0, 1, 0, 1, 0],
    0.28)
}

function composeBattle() {
  // A Phrygian: A Bb C D E F G — energetic tactical drive
  const pad = createPadLayer([110.0, 130.8, 164.8, 220.0], 0.17)
  if (pad) _music.layers.push(pad)

  // Bass: driving syncopated Phrygian riff (BPM 124)
  startBassSequencer(124,
    [110.0, 0, 116.5, 110.0, 130.8, 0, 110.0, 146.8,
     110.0, 0, 130.8, 110.0, 116.5, 98.0, 110.0, 0],
    2, 0.24)

  // Melody: heroic Phrygian motif
  startMelodySequencer(124,
    [440.0, 466.2, 523.25, 440.0, 392.0, 349.2, 440.0, 392.0,
     349.2, 329.6, 440.0, 466.2, 523.25, 466.2, 440.0, 0],
    2, 0.072)

  startDrumSequencer(124,
    [1.0, 0, 0.45, 0, 0.9, 0.35, 0, 0.65,  1.0, 0, 0.45, 0.72, 0, 0, 0.85, 0.3],
    [0, 0, 0.9, 0, 0, 0, 0.9, 0,           0, 0, 0.9, 0, 0, 0.45, 0.9, 0],
    [1, 1, 1, 1, 1, 1, 1, 1,               1, 1, 1, 1, 2, 1, 1, 2],
    0.45)
}

function composeBoss() {
  // Dramatic Boss Theme: E harmonic minor / Phrygian Dominant epic confrontation
  // Pad: deep dark choir/organ fifths + minor second dread
  const pad = createPadLayer([82.41, 98.00, 123.47, 130.81, 164.81], 0.24)
  if (pad) _music.layers.push(pad)

  // Bass: relentless 132 BPM gallop
  startBassSequencer(132,
    [82.41, 82.41, 98.00, 82.41, 110.0, 82.41, 103.83, 98.00,
     82.41, 82.41, 123.47, 110.0, 98.00, 87.31, 82.41, 73.42],
    2, 0.26)

  // Melody: epic dark boss lead motif (high tension harmonic minor)
  startMelodySequencer(132,
    [329.63, 392.0, 415.30, 392.0, 329.63, 311.13, 329.63, 0,
     493.88, 523.25, 493.88, 415.30, 392.0, 349.23, 329.63, 311.13],
    2, 0.085)

  // Heavy double-kick war drums (132 BPM)
  startDrumSequencer(132,
    [1.0, 0.35, 0.6, 0.35, 0.95, 0.4, 0.65, 0.75, 1.0, 0.4, 0.55, 0.7, 0.9, 0.45, 0.7, 0.5],
    [0, 0, 0.92, 0, 0, 0.42, 0.92, 0,              0, 0, 0.92, 0, 0.45, 0, 0.95, 0.45],
    [1, 1, 1, 1, 2, 1, 1, 1,                       1, 1, 1, 1, 2, 1, 2, 1],
    0.52)

  // Orchestral brass/diminished stab every 4 beats
  const ctx = getCtx(), mg = _music.masterGain
  if (!ctx || !mg) return
  const rev = getReverb(3.2)
  const stabG = ctx.createGain(); stabG.gain.value = 0.0
  if (rev) { stabG.connect(rev); rev.connect(mg) } else { stabG.connect(mg) }

  const STAB_BEAT = (60 / 132) * 4 * 1000
  let stabRunning = true
  let stabIdx = 0
  const stabChords = [
    [164.81, 207.65, 246.94, 329.63],
    [174.61, 220.00, 261.63, 349.23],
    [155.56, 196.00, 246.94, 311.13],
    [164.81, 196.00, 246.94, 329.63],
  ]
  const stabInterval = setInterval(() => {
    if (!stabRunning) return
    const ctx3 = getCtx(); if (!ctx3) return
    const t = ctx3.currentTime
    const chord = stabChords[stabIdx % stabChords.length]
    stabIdx++
    chord.forEach((f, j) => {
      const osc = ctx3.createOscillator(), g = ctx3.createGain()
      osc.type = j % 2 === 0 ? "sawtooth" : "triangle"; osc.frequency.value = f
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.11 / (j * 0.45 + 1), t + 0.015)
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.62)
      osc.connect(g); g.connect(stabG); osc.start(t); osc.stop(t + 0.66)
    })
  }, STAB_BEAT)

  stabG.gain.setValueAtTime(0, ctx.currentTime)
  stabG.gain.linearRampToValueAtTime(1, ctx.currentTime + 1.5)

  _music.layers.push({
    cleanup: () => {
      stabRunning = false; clearInterval(stabInterval)
      stabG.gain.setValueAtTime(stabG.gain.value, ctx.currentTime)
      stabG.gain.linearRampToValueAtTime(0, ctx.currentTime + 1.2)
      setTimeout(() => { try { stabG.disconnect() } catch {} }, 1400)
    }
  })
}

// ─────────────────────────────────────────────────────────────────────────────
//  GLOBAL MUTE STATE
// ─────────────────────────────────────────────────────────────────────────────
let _sfxMuted   = false
let _musicMuted = false

export function getSoundMuted()   { return _sfxMuted }
export function getMusicMuted()   { return _musicMuted }
export function toggleSoundMuted() { _sfxMuted = !_sfxMuted; return _sfxMuted }
export function toggleMusicMuted() {
  _musicMuted = !_musicMuted
  if (_music.masterGain) {
    const ctx = getCtx(); if (!ctx) return _musicMuted
    _music.masterGain.gain.cancelScheduledValues(ctx.currentTime)
    _music.masterGain.gain.setValueAtTime(_music.masterGain.gain.value, ctx.currentTime)
    _music.masterGain.gain.linearRampToValueAtTime(_musicMuted ? 0 : 1, ctx.currentTime + 1.0)
  }
  return _musicMuted
}

// ─────────────────────────────────────────────────────────────────────────────
//  MUSIC CONTROL
// ─────────────────────────────────────────────────────────────────────────────
function stopAllMusic() {
  stopDrumSequencer()
  stopBassSequencer()
  stopMelodySequencer()
  _music.layers.forEach(l => l.cleanup())
  _music.layers = []
  _music.mode   = null
}

function startMusicInternal(mode: MusicMode) {
  const ctx = getCtx(); if (!ctx) return
  if (_music.mode === mode) return

  stopAllMusic()

  const master = getMaster(); if (!master) return
  const mg = ctx.createGain()
  mg.gain.value = 0
  mg.connect(master)
  _music.masterGain = mg
  _music.mode       = mode

  mg.gain.setValueAtTime(0, ctx.currentTime)
  mg.gain.linearRampToValueAtTime(_musicMuted ? 0 : 1, ctx.currentTime + 2.0)

  if      (mode === "lobby")  composeLobby()
  else if (mode === "battle") composeBattle()
  else if (mode === "boss")   composeBoss()
}

// ─────────────────────────────────────────────────────────────────────────────
//  INIT
// ─────────────────────────────────────────────────────────────────────────────
let _ready = false
function ensureReady() {
  if (_ready) return
  _ready = true
  getCtx(); getMaster(); getNoiseBuf()
}

// ─────────────────────────────────────────────────────────────────────────────
//  HOOKS
// ─────────────────────────────────────────────────────────────────────────────
export function useSound() {
  const play = useCallback((name: SoundName) => {
    if (_sfxMuted) return
    try { ensureReady(); SOUNDS[name]?.() } catch {}
  }, [])
  return { play, playSound: play }
}

export function useMusicPlayer() {
  const startMusic = useCallback((mode: MusicMode) => {
    try { ensureReady(); startMusicInternal(mode) } catch {}
  }, [])
  const stopMusic = useCallback(() => {
    try { stopAllMusic() } catch {}
  }, [])
  const getCurrentMode = useCallback(() => _music.mode, [])
  return { startMusic, stopMusic, getCurrentMode }
}
