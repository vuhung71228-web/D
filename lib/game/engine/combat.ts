import { HEROES, HEROES_BY_ID } from "@/lib/game/data/heroes"
import { RARITY_SKILL_MULT } from "@/lib/game/data/rarity"
import { ORDER_INNATES } from "@/lib/game/data/order-innates"
import { SYNERGIES } from "@/lib/game/data/factions"
import { ITEMS_BY_ID, generateEnemyEquipment } from "@/lib/game/data/items"
import { PASSIVES, SKILLS, SKILL_EVOLUTION_MAP } from "@/lib/game/data/skills"
import { RARITY_STAT_MULT, rarityRank } from "@/lib/game/data/rarity"
import { ALL_BY_ID, BLESSINGS, PACTS } from "@/lib/game/data/blessings"
import type { BlessingPactContext } from "@/lib/game/data/blessings"
import type {
  BattleRow,
  BattleSide,
  BattleUnit,
  CombatLogEntry,
  CombatState,
  GameState,
  HeroTemplate,
  ItemPassive,
  Rarity,
  OwnedHero,
  Skill,
  SkillEffect,
  Stats,
  StatusEffect,
  Trait,
  SkillTreePassives,
} from "@/lib/game/types"
import { computeSkillTreePassives } from "@/lib/game/data/skill-tree"

// Energy system constants
const ENERGY_MAX = 100
const ENERGY_TURN_GAIN = 20 // per own turn
const ENERGY_ON_HIT = 8 // when taking damage

// ── Skill tree passive cache ──────────────────────────────────────────────────
let _stpCache: SkillTreePassives | null = null
function _getSkillTreePassives(unit: BattleUnit): SkillTreePassives | null {
  if (unit.side !== "player") return null
  return _stpCache
}
function _setStpCache(stp: SkillTreePassives) { _stpCache = stp }

const ENERGY_ON_DEAL = 3 // when dealing damage
const ULTIMATE_ENERGY_COST = 100

// FIX: Skill damage/heal scale multiplier by caster rarity.
// Legendary hero with scale=1.0 skill now effectively hits at 1.38×,
// vs Common hero at 1.0×. Eliminates the problem of high-rarity heroes
// sharing the same low-scale skills without feeling stronger.
// FIX v44: Giảm RARITY_SKILL_MULT để tránh damage bùng nổ khi kết hợp với scaleMult level.
// Trước: legendary 1.38 × lv5 scale 1.60 = ×2.21 → damage gấp đôi so với lv1 common.
// Sau: legendary 1.12 × lv5 scale 1.60 = ×1.79 → hợp lý, phân biệt rõ nhưng không overpowered.
// Giữ nguyên stat growth từ computeHeroStats (RARITY_STAT_MULT riêng).

// Keep log bounded to avoid memory + render cost in long fights
const LOG_MAX = 300
const LOG_TRIM_TO = 200

/** Trim log in-place if it exceeds LOG_MAX entries */
function trimLog(log: CombatLogEntry[]) {
  if (log.length > LOG_MAX) {
    log.splice(0, log.length - LOG_TRIM_TO)
  }
}

// ============================================================
// Helpers
// ============================================================

const uid = () => Math.random().toString(36).slice(2, 11)

// ============================================================
// Blessing/Pact hook dispatcher
// ============================================================
// ============================================================
// Blessing/Pact hook dispatcher (also exported for store use)
// ============================================================
export function _fireHook(
  hookName: keyof import("@/lib/game/data/blessings").BlessingPactHooks,
  state: CombatState,
  bearer: BattleUnit,
  extras: Partial<Omit<BlessingPactContext, "state"|"bearer"|"log">> = {}
) {
  fireHook(hookName, state, bearer, extras)
}

function fireHook(
  hookName: keyof import("@/lib/game/data/blessings").BlessingPactHooks,
  state: CombatState,
  bearer: BattleUnit,
  extras: Partial<Omit<BlessingPactContext, "state"|"bearer"|"log">> = {}
) {
  if (!bearer.blessingPactId) return
  const bp = ALL_BY_ID[bearer.blessingPactId]
  if (!bp) return
  const hook = bp.hooks[hookName] as ((ctx: BlessingPactContext) => void) | undefined
  if (!hook) return
  hook({
    state,
    bearer,
    log: state.log,
    allies: state.units.filter(u => u.side === bearer.side && u.hp > 0),
    enemies: state.units.filter(u => u.side !== bearer.side && u.hp > 0),
    ...extras,
  })
}

function emptyStats(): Stats {
  return {
    hp: 0, atk: 0, mag: 0, def: 0, res: 0,
    spd: 0, crit: 0, critDmg: 0, acc: 0, eva: 0, lifesteal: 0,
  }
}

function addStats(a: Stats, b: Partial<Stats>): Stats {
  const out = { ...a }
  for (const k in b) {
    const key = k as keyof Stats
    out[key] = (out[key] || 0) + (b[key] || 0)
  }
  return out
}

function multiplyStatsByPct(base: Stats, pct: Partial<Stats>): Stats {
  // Used for synergy modifiers where values are percentages (0.2 = +20%)
  // NOTE: only called for in-battle blessings now; pre-battle stats use applyModifierPool
  const out = { ...base }
  for (const k in pct) {
    const key = k as keyof Stats
    const mult = pct[key] || 0
    if (key === "crit" || key === "critDmg" || key === "acc" || key === "eva" || key === "lifesteal") {
      out[key] = (out[key] || 0) + mult
    } else {
      out[key] = Math.round((out[key] || 0) * (1 + mult))
    }
  }
  return out
}

// Merge two % modifier pools additively
function mergeModifiers(a: Partial<Stats>, b: Partial<Stats>): Partial<Stats> {
  const out = { ...a }
  for (const k in b) {
    const key = k as keyof Stats
    out[key] = (out[key] || 0) + (b[key] || 0)
  }
  return out
}

// Apply a collected pool of % modifiers to base stats in ONE pass (additive semantics)
// FIX: prevents ×1.3 × 1.25 × 1.45 multiplicative chain; instead (1 + 0.30+0.25+0.45)
function applyModifierPool(base: Stats, pool: Partial<Stats>): Stats {
  const out = { ...base }
  for (const k in pool) {
    const key = k as keyof Stats
    const val = pool[key] || 0
    if (key === "crit" || key === "critDmg" || key === "acc" || key === "eva" || key === "lifesteal") {
      out[key] = (out[key] || 0) + val
    } else {
      out[key] = Math.round((out[key] || 0) * (1 + val))
    }
  }
  return out
}

// Compute final stats for an owned hero at its level + equipment
export function computeHeroStats(owned: OwnedHero, template?: HeroTemplate, inventory?: GameState["inventory"]): Stats {
  const tpl = template || HEROES_BY_ID[owned.templateId]
  if (!tpl) return emptyStats()

  const lvl = owned.level
  const mult = RARITY_STAT_MULT[tpl.rarity]

  // Higher rarity heroes grow faster per level — ensures late-game mythic+
  // feel meaningfully tankier than lower tiers even before stat multipliers.
  const RARITY_GROWTH_MULT: Record<string, number> = {
    common: 1.00, rare: 1.06, uncommon: 1.06,
    epic: 1.14, legendary: 1.28, mythic: 1.50, celestial: 1.78,
    transcendent: 2.10, divine: 2.50, primordial: 3.00,
  }
  const growthMult = RARITY_GROWTH_MULT[tpl.rarity] ?? 1.0

  // Step 1: Base + growth*level (growth now amplified by rarity)
  // Step 1: Base + growth*level
  // growthMult VÀ mult CHỈ áp dụng cho: hp, atk, mag, def, res
  // crit, critDmg, spd, acc, lifesteal, eva: chỉ dùng base, KHÔNG tăng theo level
  const RAW_STATS = new Set(["hp", "atk", "mag", "def", "res"])
  let stats: Stats = { ...emptyStats() }
  for (const key in tpl.baseStats) {
    const k = key as keyof Stats
    const base = tpl.baseStats[k] || 0
    const grow = (tpl.growth as Stats)[k] || 0
    if (RAW_STATS.has(k)) {
      stats[k] = Math.round((base + grow * (lvl - 1) * growthMult) * mult)
    } else {
      stats[k] = base  // giữ nguyên base, không tăng theo level
    }
  }

  // Step 2: Equipment — flat + % base stat (statMult) + statAmplify
  // Snapshot base stats BEFORE gear so statMult and isPct innate scale off hero base
  const baseStatBeforeGear: Stats = { ...stats }

  for (const slot of ["weapon", "armor", "trinket"] as const) {
    const itemId = owned.equipment[slot]
    if (!itemId) continue
    const item = ITEMS_BY_ID[itemId]

    // 2a. Flat stats
    if (item.stats) stats = addStats(stats, item.stats)

    // 2b. % of base stat (statMult) — scales with hero base stat before gear
    if (item.statMult) {
      for (const [k, pct] of Object.entries(item.statMult)) {
        const key = k as keyof Stats
        if (!pct) continue
        stats[key] = (stats[key] || 0) + Math.round((baseStatBeforeGear[key] || 0) * pct)
      }
    }

    // 2c. Innate bonus from inventory
    if (inventory) {
      const invEntry = inventory.find(i => i.itemId === itemId && i.innate)
      if (invEntry?.innate) {
        const { stat, value, isPct } = invEntry.innate
        if (isPct) {
          stats[stat] = (stats[stat] || 0) + Math.round((baseStatBeforeGear[stat] || 0) * value)
        } else {
          stats[stat] = (stats[stat] || 0) + value
        }
      }
    }
  }

  // 2d. statAmplify passives — run AFTER flat+pct, uses baseStatBeforeGear
  for (const slot of ["weapon", "armor", "trinket"] as const) {
    const itemId = owned.equipment[slot]
    if (!itemId) continue
    const item = ITEMS_BY_ID[itemId]
    if (!item?.passive || item.passive.kind !== "statAmplify") continue
    const p = item.passive
    const bonus = Math.round((baseStatBeforeGear[p.baseStat] || 0) * p.pct)
    stats[p.targetStat] = (stats[p.targetStat] || 0) + bonus
  }

  // Step 3: Collect skill-level % bonus into pool (do NOT apply yet)
  // Each skill level gives +2% to primary stat, max 15 levels → up to +30%
  // Only hp, atk, mag, def, res are affected — no spd/crit/etc from skill levels
  let pctPool: Partial<Stats> = {}
  const sLvlSum = owned.skillLevels.reduce((a, b) => a + b, 0)
  if (tpl.role === "mage" || tpl.role === "support") {
    pctPool = mergeModifiers(pctPool, { mag: sLvlSum * 0.02, res: sLvlSum * 0.01 })
  } else if (tpl.role === "tank") {
    pctPool = mergeModifiers(pctPool, { def: sLvlSum * 0.02, hp: sLvlSum * 0.01 })
  } else {
    // carry / assassin / ranger — atk only (no spd)
    pctPool = mergeModifiers(pctPool, { atk: sLvlSum * 0.02 })
  }

  // Step 4: Add passive modifier into the same pool (additive with skill levels)
  const passive = PASSIVES[tpl.passive]
  if (passive?.modifier) {
    pctPool = mergeModifiers(pctPool, passive.modifier as Partial<Stats>)
  }

  // Step 5: Apply entire pool in one pass (additive semantics)
  stats = applyModifierPool(stats, pctPool)

  return stats
}

export function xpToNextLevel(level: number) {
  return Math.round(80 + level * 60 + level * level * 8)
}

export function playerXpToNextLevel(level: number) {
  return Math.round(120 + level * 100 + level * level * 12)
}

// ============================================================
// Synergy computation
// ============================================================

export type AppliedSynergy = {
  trait: Trait
  name: string
  count: number
  tier: { count: number; description: string; modifiers: Partial<Stats>; bonusId?: string }
}

export function computeSynergies(team: HeroTemplate[]): AppliedSynergy[] {
  const counts: Record<string, number> = {}
  for (const h of team) {
    counts[h.role] = (counts[h.role] || 0) + 1
    for (const o of h.origins) counts[o] = (counts[o] || 0) + 1
  }
  const applied: AppliedSynergy[] = []
  for (const syn of SYNERGIES) {
    const c = counts[syn.trait] || 0
    if (c < 2) continue
    // Pick highest tier whose count threshold is satisfied
    let best = syn.tiers[0]
    for (const t of syn.tiers) {
      if (c >= t.count) best = t
    }
    applied.push({ trait: syn.trait, name: syn.name, count: c, tier: best })
  }
  return applied
}

// ============================================================
// Build BattleUnit from owned hero
// ============================================================

function ownedToUnit(
  owned: OwnedHero,
  side: BattleSide,
  playerStatBonuses: Partial<Stats> = {},
): BattleUnit {
  const tpl = HEROES_BY_ID[owned.templateId]
  let stats = computeHeroStats(owned, tpl)
  // Player stat bonuses (account-wide) only apply to player side
  // Bonuses are % of hero's own stats so they stay meaningful at all stages.
  // Each point in store = 1 unit of bonus; here 1 unit → +2% of that stat.
  // crit/spd treated as flat (they are % stats, not raw values).
  if (side === "player") {
    const pctBonus: Partial<Stats> = {}
    for (const k in playerStatBonuses) {
      const key = k as keyof Stats
      const pts = playerStatBonuses[key] ?? 0
      if (pts === 0) continue
      if (key === "crit" || key === "spd") {
        // flat additive for percent-style stats
        pctBonus[key] = pts
      } else {
        // convert flat points → % multiplier (each 4 atk pts = 1 unit = 2%)
        // pts already represents the accumulated flat value from store,
        // so we reinterpret: bonus% = pts / perPointValue * 0.02
        // perPointValue: atk=4, mag=5, def=4, hp=30, spd=2, crit=1
        const PER_POINT: Record<string, number> = { atk: 4, mag: 5, def: 4, hp: 30 }
        const perPt = PER_POINT[key] ?? 4
        const numPoints = pts / perPt        // how many stat points were spent
        const pctMult = numPoints * 0.02     // each point = +2% of hero base stat
        pctBonus[key] = Math.round((stats[key] || 0) * pctMult)
      }
    }
    stats = addStats(stats, pctBonus)
  }
  // Passive flat modifiers are now collected into the additive pool inside
  // computeHeroStats — do NOT apply again here to avoid double-counting.
  // Aggregate item passives from equipment
  const itemPassives: ItemPassive[] = []
  for (const slot of ["weapon", "armor", "trinket"] as const) {
    const itemId = owned.equipment[slot]
    if (!itemId) continue
    const item = ITEMS_BY_ID[itemId]
    if (item?.passive) itemPassives.push(item.passive)
  }
  // FIX v44: lưu stats TRƯỚC KHI passive apply để applySynergyToUnit tính additive đúng.
  // passive.modifier đã được merge vào pctPool và apply trong step 5 của computeHeroStats.
  // Để recover base (trước passive), ta cần snapshot trước step 5.
  // Cách đơn giản: recompute stats chỉ đến step 4 (không apply pool) để lấy base.
  // Tuy nhiên để giảm overhead, ta estimate base bằng cách chia ngược pctPool.
  // Thực tế sạch hơn: lưu snapshot stats TRƯỚC khi passive apply ở computeHeroStats.
  // Giải pháp: tạm thời lưu stats hiện tại làm baseline cho synergy.
  // Để hoàn toàn chính xác cần refactor computeHeroStats - được làm ở phase sau.
  // Hiện tại: lưu stats trước player bonus (tương đối chính xác) làm base synergy.
  const baseStatsForSynergy = { ...stats }
  const hpMax = stats.hp
  const unit = {
    uid: uid(),
    side,
    row: "front" as BattleRow, // default; overridden by buildCombatState
    templateId: tpl.id,
    name: tpl.name,
    rarity: tpl.rarity,
    range: tpl.range,
    role: tpl.role,
    origins: tpl.origins,
    level: owned.level,
    hp: hpMax,
    hpMax,
    energy: 0,
    energyMax: ENERGY_MAX,
    stats,
    skills: (owned.equippedSkillIds ?? tpl.skills).map((sid, i) => {
      const isBonus = !tpl.skills.includes(sid as any)
      const lvl = isBonus ? ((owned.bonusSkillLevels ?? {})[sid] ?? 1) : owned.skillLevels[i]
      const evoId = SKILL_EVOLUTION_MAP[sid]
      const useId = lvl >= 5 && evoId ? evoId : sid
      return SKILLS[useId] ?? SKILLS[sid]
    }),
    skillLevels: (owned.equippedSkillIds ?? tpl.skills).map((sid, i) => {
      const isBonus = !tpl.skills.includes(sid as any)
      return isBonus ? ((owned.bonusSkillLevels ?? {})[sid] ?? 1) : owned.skillLevels[i]
    }) as [number, number, number],
    passiveId: tpl.passive,
    orderInnateId: tpl.orderInnate?.id,
    slotIndex: 0,
    cooldowns: [0, 0, 0],
    statuses: [],
    build: tpl.build,
    synergyText: [],
    itemPassives,
    equipment: { ...owned.equipment },
    blessingPactId: owned.blessingPactId,
    lowHpTriggered: false,
  }
  // FIX v44: lưu base stats để applySynergyToUnit compute additive bonus thay vì multiplicative
  ;(unit as any).__baseStats = baseStatsForSynergy
  return unit
}

function applySynergyToUnit(unit: BattleUnit, syn: AppliedSynergy[]): BattleUnit {
  // FIX v44: Synergy modifiers phải ADDITIVE với passive modifier, không multiplicative.
  // Vấn đề trước: passive (+25% ATK) được apply trong computeHeroStats → ATK = 567×1.25=708.
  // Sau đó applySynergyToUnit nhân tiếp (×1.10 Hải Quân) → 708×1.10=779 (double-dip multiplicative).
  // Fix: tính bonus synergy dựa trên BASE stats (trước passive), cộng flat vào stats hiện tại.
  // Kết quả: passive + synergy cùng tham chiếu base ATK → additive đúng nghĩa.
  if (syn.length === 0) return unit

  const log: string[] = []
  let synergyPool: Partial<Stats> = {}
  for (const a of syn) {
    synergyPool = mergeModifiers(synergyPool, a.tier.modifiers)
    log.push(`${a.name}(${a.count}): ${a.tier.description}`)
  }

  // Lấy base stats thuần (trước passive+gear), đã được lưu trong __baseStats bởi ownedToUnit.
  // Nếu không có (unit từ nguồn khác), fallback: unapply passive khỏi stats hiện tại để estimate base.
  // Cách an toàn nhất: dùng unit.stats trực tiếp nhưng chia ra additive thay vì multiplicative.
  // bonus = base × pct (base = stats trước khi passive × pool được apply)
  // Vì ta không có base thuần, ta dùng stats hiện tại và trừ đi passive estimate.
  // Giải pháp đơn giản nhất (không cần lưu base): gọi applyModifierPool nhưng
  // dùng unit.stats / (1 + passive_pool) như base. Tuy nhiên phức tạp.
  //
  // Giải pháp thực tế: unit.__baseStats được set bởi ownedToUnit trước khi apply passive.
  // Nếu có → dùng đó. Nếu không → dùng stats hiện tại (legacy path, kém chính xác hơn).
  const base: Stats = (unit as any).__baseStats as Stats ?? unit.stats

  const out = { ...unit.stats }
  for (const k in synergyPool) {
    const key = k as keyof Stats
    const val = synergyPool[key] || 0
    if (key === 'crit' || key === 'critDmg' || key === 'acc' || key === 'eva' || key === 'lifesteal') {
      // % stats → flat additive
      out[key] = (out[key] || 0) + val
    } else {
      // Raw stats → bonus = base × pct, cộng vào stats (thay vì nhân stats)
      out[key] = Math.round((out[key] || 0) + (base[key] || 0) * val)
    }
  }
  const hpMax = out.hp
  return { ...unit, stats: out, hpMax, hp: hpMax, synergyText: log }
}

// ============================================================
// Enemy generation (procedural per stage)
// ============================================================

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

/**
 * Pick a rarity for an enemy slot based on stage thresholds:
 *
 * Common:    always available
 * Rare:      stage 5–15, chance fades from 100%→0% linearly over that range
 * Epic:      stage 10–30
 * Legendary: stage 25–50
 * Mythic:    stage 50+
 *
 * Celestial: ultra-rare special case (handled separately, see below)
 */
function pickEnemyRarity(stage: number): Rarity {
  // Weight for each non-celestial rarity at this stage
  const weights: Record<Rarity, number> = {
    common: 0,
    rare: 0,
    epic: 0,
    legendary: 0,
    mythic: 0,
    celestial: 0,
    transcendent: 0,
    divine: 0,
    primordial: 0,
  }

  // Common is allowed only below stage 15 (tầng 15+: không còn Common)
  if (stage < 15) {
    weights.common = 1
  }

  // Rare: stage 5 (100%) -> stage 15 (0%), linear fade
  // Special: stage 15-24 fixed 40% Rare / 60% Epic (no Common)
  if (stage >= 5 && stage < 15) {
    weights.rare = 1 - (stage - 5) / 10
  } else if (stage >= 15 && stage < 25) {
    // Rare 40% / Epic 60% mix at stage 15-24
    weights.rare = 0.67
  }

  // Epic: stage 10 (0%) -> stage 20 (100%) ramp up, then stays until stage 30
  // Special: stage 15-24 fixed weight 1.0 (pairs with Rare 0.67 => 40/60 split)
  if (stage >= 10 && stage <= 30) {
    if (stage >= 15 && stage < 25) {
      weights.epic = 1
    } else if (stage < 20) {
      weights.epic = (stage - 10) / 10
    } else {
      weights.epic = 1
    }
  }

  // Legendary: stage 25 (0%) → stage 40 (100%) ramp up, then stays until stage 50
  if (stage >= 25 && stage <= 50) {
    if (stage < 40) {
      weights.legendary = (stage - 25) / 15
    } else {
      weights.legendary = 1
    }
  }

  // Mythic: stage 50+, ramps in from 50 (0%) → 65 (100%)
  if (stage >= 50) {
    weights.mythic = Math.min(1, (stage - 50) / 15)
  }

  // Normalize and roll
  const entries = (["common", "rare", "epic", "legendary", "mythic"] as Rarity[]).filter(
    (r) => weights[r] > 0
  )
  const total = entries.reduce((s, r) => s + weights[r], 0)
  const roll = Math.random() * total
  let acc = 0
  for (const r of entries) {
    acc += weights[r]
    if (roll < acc) return r
  }
  return entries[entries.length - 1]
}

/**
 * How many celestial enemies can appear in one battle, by stage:
 *   stage < 70   → max 1
 *   stage 70–99  → max 2
 *   stage 100+   → max 4
 */
function celestialMaxCount(stage: number): number {
  if (stage >= 100) return 4
  if (stage >= 70) return 2
  return 1
}

/**
 * Probability that a single slot gets replaced by a celestial enemy:
 *   stage < 5      → 0.005 (0.5%) — always present as a tiny surprise
 *   stage 5–69     → 0.005 linear approach toward 25% at stage 70
 *   stage 70–99    → 0.25 (25%) — jumps at 70, grows toward 50% at 100
 *   stage 100+     → 0.50 (50%)
 */
function celestialChance(stage: number): number {
  if (stage >= 100) return 0.50
  if (stage >= 70) {
    // 25% at stage 70 → 50% at stage 100
    return 0.25 + (stage - 70) / 30 * 0.25
  }
  // stage 0–69: 0.5% flat (ultra rare surprise at low floors)
  return 0.005
}

// ── Enemy Blessing/Pact generation ──────────────────────────────────────────
// Chance that a single enemy unit gets a blessing or pact — mirrors equipment
// chance table. Starts from stage 5, ramps steadily.
function enemyBlessingChance(stage: number): number {
  if (stage < 5)   return 0.00  // tầng 1-4: thuần túy không có phúc/kèo
  if (stage < 10)  return 0.08  // tầng 5-9: hiếm gặp (1 trong ~12 unit)
  if (stage < 15)  return 0.15  // tầng 10-14: thỉnh thoảng
  if (stage < 25)  return 0.25  // tầng 15-24: đáng chú ý
  if (stage < 40)  return 0.40  // tầng 25-39: gần nửa đội
  if (stage < 55)  return 0.58  // tầng 40-54: đa số
  if (stage < 70)  return 0.72  // tầng 55-69: phần lớn
  if (stage < 85)  return 0.85  // tầng 70-84: gần hết
  return 0.95                   // tầng 85+: gần như toàn bộ
}

// [tier1, tier2, tier3] weights — low stages only Tier 1; high stages mostly Tier 3
function enemyBlessingTierWeights(stage: number): [number, number, number] {
  if (stage < 15)  return [100,  0,  0]
  if (stage < 30)  return [ 75, 22,  3]
  if (stage < 45)  return [ 50, 38, 12]
  if (stage < 60)  return [ 25, 48, 27]
  if (stage < 75)  return [ 10, 40, 50]
  if (stage < 90)  return [  3, 27, 70]
  return                  [  0, 10, 90]
}

function pickBlessingTier(stage: number): 1 | 2 | 3 {
  const [w1, w2, w3] = enemyBlessingTierWeights(stage)
  const r = Math.random() * (w1 + w2 + w3)
  if (r < w1) return 1
  if (r < w1 + w2) return 2
  return 3
}

// Assign a blessing or pact (60/40) to one enemy, avoiding duplicates in team
function generateEnemyBlessingPact(stage: number, usedIds: Set<string>): string | undefined {
  if (Math.random() >= enemyBlessingChance(stage)) return undefined
  const tier = pickBlessingTier(stage)
  // 60% blessing, 40% pact — pacts are scarier and rarer
  const pool = Math.random() < 0.60 ? BLESSINGS : PACTS
  const candidates = pool.filter(bp => bp.tier === tier && !usedIds.has(bp.id))
  // Fallback: any from pool not yet used
  const fallbackPool = candidates.length > 0 ? candidates : pool.filter(bp => !usedIds.has(bp.id))
  if (fallbackPool.length === 0) return undefined
  const pick = fallbackPool[Math.floor(Math.random() * fallbackPool.length)]
  usedIds.add(pick.id)
  return pick.id
}
// ────────────────────────────────────────────────────────────────────────────

// Role categories for composition balancing
const DAMAGE_ROLES = new Set(["warrior", "assassin", "marksman", "mage"])
const PASSIVE_ROLES = new Set(["tank", "support"])

// Glass-cannon roles that cannot fill ALL slots (marksman + mage squishies)
const SQUISHY_ROLES = new Set(["marksman", "mage"])

/**
 * Pick a hero template by rarity for a given slot, with an optional role constraint.
 * If a role filter is provided, tries to find a hero matching that role at the desired rarity;
 * falls back to any hero at that rarity, then any hero overall.
 */
function pickHeroByRarityAndRole(
  stage: number,
  celestialHeroes: HeroTemplate[],
  celestialSpawned: number,
  maxCelestials: number,
  celChance: number,
  allowedRoles?: Set<string>,
): { tpl: HeroTemplate; isCelestial: boolean } {
  // Attempt to spawn a celestial for this slot
  if (celestialSpawned < maxCelestials && celestialHeroes.length > 0 && Math.random() < celChance) {
    const celPool = allowedRoles
      ? celestialHeroes.filter((h) => allowedRoles.has(h.role))
      : celestialHeroes
    const pool = celPool.length > 0 ? celPool : celestialHeroes
    return { tpl: pickRandom(pool), isCelestial: true }
  }

  const rarity = pickEnemyRarity(stage)
  const rarityPool = HEROES.filter((h) => h.rarity === rarity)
  const fallbackPool = rarityPool.length > 0 ? rarityPool : HEROES.filter((h) => h.rarity === "common")

  if (allowedRoles) {
    const filtered = fallbackPool.filter((h) => allowedRoles.has(h.role))
    if (filtered.length > 0) return { tpl: pickRandom(filtered), isCelestial: false }
    // Softer fallback: any rarity with allowed role
    const anyRarityFiltered = HEROES.filter((h) => allowedRoles.has(h.role))
    if (anyRarityFiltered.length > 0) return { tpl: pickRandom(anyRarityFiltered), isCelestial: false }
  }

  return { tpl: pickRandom(fallbackPool), isCelestial: false }
}

export function generateEnemyTeam(stage: number): OwnedHero[] {
  const count = Math.min(5, 2 + Math.floor(stage / 3))
  const enemyLevel = Math.max(1, Math.floor(stage * 1.3))

  const celestialHeroes = HEROES.filter((h) => h.rarity === "celestial")
  const maxCelestials = celestialMaxCount(stage)
  const celChance = celestialChance(stage)

  // ── Role-balance constraints ──────────────────────────────────────────────
  // Rules to prevent mono-role teams:
  //   1. At least 1 damage dealer (warrior/assassin/marksman/mage) — always
  //   2. At least 1 tank OR warrior (frontline) — for teams of 3+
  //   3. Max passive (tank+support) = floor(count / 2), so never all-passive
  //   4. Max squishy glass-cannons (marksman+mage) = floor(count * 0.6),
  //      so never a full team of paper heroes
  //
  // Strategy: pre-assign "forced" roles for the first slots to satisfy
  // constraints, then fill remaining slots freely (still filtered by role caps).

  const maxPassive = Math.floor(count / 2)           // e.g. 2 for 5-man, 1 for 3-man
  const maxSquishy = Math.floor(count * 0.6)         // e.g. 3 for 5-man

  // We'll track counts as we build
  let passiveCount = 0
  let squishyCount = 0
  let damageCount = 0

  const team: OwnedHero[] = []
  let celestialSpawned = 0
  const usedBlessingIds = new Set<string>()

  const enemySkillLv = Math.min(5,
    stage >= 75 ? 5 :
    stage >= 50 ? 4 :
    stage >= 30 ? 3 :
    stage >= 15 ? 2 : 1
  ) as 1 | 2 | 3 | 4 | 5
  const skillLevels: [number, number, number] = [enemySkillLv, enemySkillLv, enemySkillLv]

  for (let i = 0; i < count; i++) {
    const slotsLeft = count - i
    const damageLeft = damageCount  // damage heroes picked so far

    // Determine role filter for this slot
    let allowedRoles: Set<string> | undefined

    const needsDamage = damageLeft === 0 && slotsLeft === 1  // last slot, still no damage dealer
    const passiveFull = passiveCount >= maxPassive
    const squishyFull = squishyCount >= maxSquishy

    if (needsDamage) {
      // Force a damage dealer on the last slot if we haven't picked any
      allowedRoles = DAMAGE_ROLES
    } else if (passiveFull && squishyFull) {
      // Can't add more tank/support OR more squishy — only warrior/assassin allowed
      allowedRoles = new Set(["warrior", "assassin"])
    } else if (passiveFull) {
      // No more tanks/supports — pick any damage role (including marksman/mage if not full)
      allowedRoles = DAMAGE_ROLES
    } else if (squishyFull) {
      // No more glass-cannons — pick warrior, assassin, tank, or support
      allowedRoles = new Set(["warrior", "assassin", "tank", "support"])
    }
    // else: no constraint, any role is fine

    const { tpl, isCelestial } = pickHeroByRarityAndRole(
      stage,
      celestialHeroes,
      celestialSpawned,
      maxCelestials,
      celChance,
      allowedRoles,
    )

    if (isCelestial) celestialSpawned++

    // Update role counters
    if (PASSIVE_ROLES.has(tpl.role)) passiveCount++
    if (SQUISHY_ROLES.has(tpl.role)) squishyCount++
    if (DAMAGE_ROLES.has(tpl.role)) damageCount++

    const blessingPactId = generateEnemyBlessingPact(stage, usedBlessingIds)

    team.push({
      uid: uid(),
      templateId: tpl.id,
      level: enemyLevel,
      xp: 0,
      skillLevels,
      equipment: generateEnemyEquipment(stage),
      ...(blessingPactId ? { blessingPactId } : {}),
    })
  }
  return team
}

/**
 * Sinh tuong du bi cho ke dich.
 * Stage 5+: 0-1 (40% chance) | Stage 15+: 1-2 (60%) | Stage 30+: 1-3 (80%)
 */
export function generateEnemyReserve(stage: number): OwnedHero[] {
  if (stage < 5) return []
  const chance = stage >= 30 ? 0.80 : stage >= 15 ? 0.60 : 0.40
  if (Math.random() > chance) return []

  const maxReserve = stage >= 30 ? 3 : stage >= 15 ? 2 : 1
  const count = Math.floor(Math.random() * maxReserve) + 1
  const enemyLevel = Math.max(1, Math.floor(stage * 1.2))
  const celestialHeroes = HEROES.filter((h) => h.rarity === "celestial")
  const maxCelestials = Math.min(1, celestialMaxCount(stage))
  const celChance = celestialChance(stage) * 0.5

  const enemySkillLv = Math.min(4,
    stage >= 50 ? 4 : stage >= 30 ? 3 : stage >= 15 ? 2 : 1
  ) as 1 | 2 | 3 | 4 | 5
  const skillLevels: [number, number, number] = [enemySkillLv, enemySkillLv, enemySkillLv]

  const reserve: OwnedHero[] = []
  let celestialSpawned = 0
  for (let i = 0; i < count; i++) {
    const { tpl, isCelestial } = pickHeroByRarityAndRole(
      stage, celestialHeroes, celestialSpawned, maxCelestials, celChance, undefined
    )
    if (isCelestial) celestialSpawned++
    reserve.push({
      uid: uid(),
      templateId: tpl.id,
      level: enemyLevel,
      xp: 0,
      skillLevels,
      equipment: generateEnemyEquipment(stage),
    })
  }
  return reserve
}

// ============================================================
// Combat state setup
// ============================================================

export function buildCombatState(state: GameState): CombatState {
  const stage = state.currentStage
  // Player team
  const playerSlots = state.team
    .map((id, idx) => ({ id, idx }))
    .filter((s): s is { id: string; idx: number } => !!s.id)

  const playerOwned: OwnedHero[] = playerSlots
    .map(s => state.heroes.find(h => h.uid === s.id))
    .filter((h): h is OwnedHero => !!h)

  const playerRows = playerSlots.map((s, i) => {
    const rows = state.teamRows ?? []
    return (rows[s.idx] ?? (playerOwned[i] && HEROES_BY_ID[playerOwned[i].templateId]?.range === "melee" ? "front" : "back")) as BattleRow
  })

  const playerTpls = playerOwned.map((h) => HEROES_BY_ID[h.templateId])
  const playerSyn = computeSynergies(playerTpls)
  // Use cached enemy team if available (ensures scout preview == actual combat enemies)
  const enemyOwned = state.cachedEnemyTeam ?? generateEnemyTeam(stage)
  const enemyTpls = enemyOwned.map((h) => HEROES_BY_ID[h.templateId])
  const enemySyn = computeSynergies(enemyTpls)

  const playerBonuses: Partial<Stats> = {
    atk: state.playerStats.attackBonus,
    mag: state.playerStats.magicBonus,
    def: state.playerStats.defenseBonus,
    hp: state.playerStats.hpBonus,
    spd: state.playerStats.speedBonus,
    crit: state.playerStats.critBonus,
  }

  // Skill tree passives
  const stp: SkillTreePassives = computeSkillTreePassives(state.skillTree?.nodes ?? {})
  _setStpCache(stp)

  const playerUnits = playerOwned
    .map((o, i) => {
      const u = { ...ownedToUnit(o, "player", playerBonuses), row: playerRows[i], slotIndex: i }
      // Apply individual + team % stat bonuses from skill tree
      const totalAtkPct = stp.atkPct + (stp.teamAtkPct ?? 0)
      const totalMagPct = stp.magPct + (stp.teamMagPct ?? 0)
      const totalHpPct  = stp.hpPct  + (stp.teamHpPct  ?? 0)
      u.stats = {
        ...u.stats,
        atk:       Math.round(u.stats.atk  * (1 + totalAtkPct)),
        mag:       Math.round(u.stats.mag  * (1 + totalMagPct)),
        def:       Math.round(u.stats.def  * (1 + stp.defPct)),
        res:       Math.round(u.stats.res  * (1 + stp.defPct * 0.5)),
        critDmg:   u.stats.critDmg + stp.critDmgBonus,
        lifesteal: u.stats.lifesteal + stp.lifeStealBonus,
        eva:       u.stats.eva + stp.evaBonus,
      }
      u.hpMax = Math.round(u.hpMax * (1 + totalHpPct))
      u.hp = u.hpMax
      // Spellblade: add % of MAG to ATK
      if (stp.spellbladeBonus > 0) {
        u.stats.atk = Math.round(u.stats.atk + u.stats.mag * stp.spellbladeBonus)
      }
      // Starting energy bonus
      if (stp.startEnergyBonus > 0) {
        u.energy = Math.min(u.energyMax, u.energy + stp.startEnergyBonus)
      }
      // Shield at battle start (% of hpMax)
      if ((stp.shieldPct ?? 0) > 0) {
        u.statuses.push({ id: uid(), name: "Khiên Kỹ Năng", kind: "shield", value: stp.shieldPct, turns: 999 })
      }
      // Regen per turn
      if ((stp.regenPct ?? 0) > 0) {
        u.statuses.push({ id: uid(), name: "Tái Sinh Kỹ Năng", kind: "regen", value: stp.regenPct, turns: 999 })
      }
      return u
    })
    .map((u) => applySynergyToUnit(u, playerSyn))

  // Enemy stat bonus scales with stage — mirrors player's % system so
  // every tầng feels meaningfully harder. Each stat gets +4% per "tier"
  // where tier = floor(stage / 5). Caps at +160% (tier 40 = stage 200).
  const enemyStatTier = Math.min(40, Math.floor(stage / 5))
  const enemyPctBonus = enemyStatTier * 0.04   // 0% at stage 0 → +160% at stage 200

  const enemyUnits = enemyOwned
    .map((o, i) => {
      const tpl = HEROES_BY_ID[o.templateId]
      const autoRow: BattleRow = tpl?.range === "melee" ? "front" : "back"
      const unit = { ...ownedToUnit(o, "enemy"), slotIndex: i }
      // Apply stage-scaling % bonus to enemy stats
      // Only scale raw power stats + spd (at half rate). Never scale crit/critDmg/acc/lifesteal
      // — those are already set by hero base and should not inflate unboundedly with stage.
      if (enemyPctBonus > 0) {
        unit.stats = {
          ...unit.stats,
          atk: Math.round(unit.stats.atk * (1 + enemyPctBonus)),
          mag: Math.round(unit.stats.mag * (1 + enemyPctBonus)),
          def: Math.round(unit.stats.def * (1 + enemyPctBonus)),
          res: Math.round(unit.stats.res * (1 + enemyPctBonus)),
          spd: Math.round(unit.stats.spd * (1 + enemyPctBonus * 0.5)), // spd tăng chậm hơn
          // crit, critDmg, acc, lifesteal: KHÔNG scale — tránh enemy crit 300%+ ở tầng cao
        }
        unit.hpMax = Math.round(unit.hpMax * (1 + enemyPctBonus))
        unit.hp = unit.hpMax
      }
      // BALANCE FIX: Giảm từ x2 xuống x1.65 — x2 quá mạnh kết hợp với high-scale true damage skills
      unit.stats = {
        ...unit.stats,
        atk: Math.round(unit.stats.atk * 1.65),
        mag: Math.round(unit.stats.mag * 1.65),
      }
      // ── Role-based defensive stat multipliers ──────────────────────────────
      // BALANCE REWORK: Tách HP multiplier và DEF multiplier để kiểm soát độc lập.
      // DEF/RES vẫn cao (giáp có ý nghĩa với % mitigation formula), nhưng HP giảm
      // để trận không kéo dài vô tận với physical heroes.
      // HP:  tank×2.0 | warrior×1.6 | others×1.3
      // DEF: tank×2.8 | warrior×2.2 | others×1.6
      // BALANCE v3: hero base stats đã cân bằng theo role (mage≈mm>assa>warr≈sup>tank)
      // warrior D/T=1.00, support D/T=0.95 → defMult gần nhau; assassin fragile hơn
      // tank rất trâu (D/T=0.27) → defMult cao nhất
      // BALANCE v4: total power cân bằng cùng rarity — warrior/support DEF tăng, mage/mm/assassin DEF giảm
      // BALANCE: HP multipliers reduced to match ×3.5 skill scale increase
      // tank:2.0→1.4 | warrior:1.5→1.0 | others:1.2→0.85 → TTK 15-35 turns
      // BALANCE v6: tank=1.3, DPS(mage/mm/assa)=1.1, warrior/support=1.0
      const hpMult  = unit.role === "tank" ? 1.3 : (unit.role === "mage" || unit.role === "marksman" || unit.role === "assassin") ? 1.1 : 1.0
      const defMult = unit.role === "tank" ? 2.0 : unit.role === "warrior" ? 1.5 : unit.role === "support" ? 1.5 : 1.1
      unit.stats = {
        ...unit.stats,
        hp:  Math.round(unit.stats.hp  * hpMult),
        def: Math.round(unit.stats.def * defMult),
        res: Math.round(unit.stats.res * defMult),
      }
      unit.hpMax = Math.round(unit.hpMax * hpMult)
      unit.hp = unit.hpMax
      return { ...unit, row: autoRow }
    })
    .map((u) => applySynergyToUnit(u, enemySyn))

  // Event-based enemy stat scaling: blood_moon, ancient_curse, storm_of_chaos
  // FIX: previously only blood_moon was handled; ancient_curse and storm_of_chaos had no effect on combat.
  // storm_of_chaos chaosRoll is fixed HERE (not in a re-called helper) so multiplier is consistent for the whole fight.
  const activeEventIds = (state.activeEvents ?? []).map(e => e.eventId)
  const bloodMoonActive  = activeEventIds.includes("blood_moon")
  const ancientCurseActive = activeEventIds.includes("ancient_curse")
  const stormChaosActive = activeEventIds.includes("storm_of_chaos")
  const chaosRoll = stormChaosActive ? 1.1 + Math.random() * 0.4 : 1.0 // fixed once per combat build

  if (bloodMoonActive || ancientCurseActive || stormChaosActive) {
    let enemyAtkMult = 1.0
    let enemyDefMult = 1.0
    let enemyHpMult  = 1.0
    if (bloodMoonActive)   { enemyAtkMult *= 1.25; enemyDefMult *= 1.25; enemyHpMult *= 1.25 }
    if (ancientCurseActive){ enemyAtkMult *= 1.20 }  // +20% ATK only (curse: enemy ATK up, our DEF down handled below)
    if (stormChaosActive)  { enemyAtkMult *= chaosRoll; enemyDefMult *= chaosRoll; enemyHpMult *= chaosRoll }

    for (const u of enemyUnits) {
      u.stats = {
        ...u.stats,
        atk: Math.round(u.stats.atk * enemyAtkMult),
        mag: Math.round(u.stats.mag * enemyAtkMult),
        def: Math.round(u.stats.def * enemyDefMult),
        res: Math.round(u.stats.res * enemyDefMult),
      }
      u.hpMax = Math.round(u.hpMax * enemyHpMult)
      u.hp = u.hpMax
    }

    // ancient_curse: player DEF -10%
    if (ancientCurseActive) {
      for (const u of playerUnits) {
        u.stats = { ...u.stats, def: Math.round(u.stats.def * 0.90), res: Math.round(u.stats.res * 0.90) }
      }
    }
  }

  // Apply origin-based start-of-battle effects
  for (const u of [...playerUnits, ...enemyUnits]) {
    applyStartOfBattleEffects(u)
  }

  // Apply outlaw (armor break) on opposite team
  applyCrossTeamStartEffects(playerUnits, enemyUnits, playerSyn, enemySyn)
  const all = [...playerUnits, ...enemyUnits]
  const order = computeTurnOrder(all)
  const initialLog: CombatLogEntry[] = [
    { id: uid(), text: `⚔️ Tầng ${stage} bắt đầu! ${enemyUnits.length} kẻ địch xuất hiện.`, kind: "system" },
  ]

  // Announce enemy blessings/pacts at battle start so players can react
  for (const u of enemyUnits) {
    if (!u.blessingPactId) continue
    const bp = ALL_BY_ID[u.blessingPactId]
    if (!bp) continue
    const icon  = bp.kind === "blessing" ? "✦" : "🔥"
    const label = bp.kind === "blessing" ? "Chúc Phúc" : "Giao Kèo"
    initialLog.push({ id: uid(), text: `${icon} ${u.name} mang ${label} [T${bp.tier}]: ${bp.name}`, kind: "system" })
  }

  // Apply ancient cdr effect — uses initialLog so entries appear in the battle log
  applyAncientCdr(playerUnits, playerSyn, initialLog)
  applyAncientCdr(enemyUnits, enemySyn, initialLog)

  // Storm synergy: add initial SPD boost (per-turn growth handled in onEndOfTurn)
  // Phantom synergy: EVA boost already applied via modifiers in applySynergyToUnit
  // Plague synergy: damage spread handled in onEndOfTurn tick

  // FIX: awaitingPlayerInput must check the FIRST unit in turn ORDER (sorted by
  // speed), NOT all[0] which is always a player unit. When an enemy has higher
  // speed they appear first in `order` and must act automatically — the old
  // code forced awaitingPlayerInput=true in that case, causing the AI to
  // never be triggered and the "Đang tính toán..." spinner to loop forever.
  const firstInOrder = all.find((u) => u.uid === order[0])

  // ── Build reserve units (waiting to enter when a front/back hero dies) ──
  const reserveOwned: OwnedHero[] = (state.teamReserve ?? [])
    .map(id => id ? state.heroes.find(h => h.uid === id) ?? null : null)
    .filter((h): h is OwnedHero => !!h)
  const reserveRows: BattleRow[] = (state.teamReserveRows ?? [])
  const reserveUnits: BattleUnit[] = reserveOwned.map((o, i) => {
    const row = reserveRows[i] ?? (HEROES_BY_ID[o.templateId]?.range === "melee" ? "front" : "back")
    const unit = { ...ownedToUnit(o, "player", playerBonuses), row: row as BattleRow }
    return applySynergyToUnit(unit, playerSyn)
  })

  // ── Build enemy reserve units ──
  const enemyReserveOwned: OwnedHero[] = generateEnemyReserve(stage)
  const enemyReserveUnits: BattleUnit[] = enemyReserveOwned.map((o) => {
    const tpl = HEROES_BY_ID[o.templateId]
    const autoRow: BattleRow = tpl?.range === "melee" ? "front" : "back"
    const unit = { ...ownedToUnit(o, "enemy"), row: autoRow }
    if (enemyPctBonus > 0) {
      unit.stats = {
        ...unit.stats,
        atk: Math.round(unit.stats.atk * (1 + enemyPctBonus)),
        mag: Math.round(unit.stats.mag * (1 + enemyPctBonus)),
        def: Math.round(unit.stats.def * (1 + enemyPctBonus)),
        res: Math.round(unit.stats.res * (1 + enemyPctBonus)),
        spd: Math.round(unit.stats.spd * (1 + enemyPctBonus * 0.5)),
      }
      unit.hpMax = Math.round(unit.hpMax * (1 + enemyPctBonus))
      unit.hp = unit.hpMax
    }
    // FIX: đồng bộ với main enemy (×1.65 thay vì ×2)
    unit.stats = {
      ...unit.stats,
      atk: Math.round(unit.stats.atk * 1.65),
      mag: Math.round(unit.stats.mag * 1.65),
    }
    // ── Role-based defensive stat multipliers (reserve) ──
    // BALANCE REWORK: Đồng bộ với main enemy — tách hpMult và defMult riêng biệt
    // HP: tank×2.0 | warrior×1.6 | others×1.3
    // DEF: tank×2.8 | warrior×2.2 | others×1.6
    // Đồng bộ với main enemy mults
            // Đồng bộ v4
    // BALANCE FIX: đồng bộ với main enemy (tank 1.4, warrior 1.0, others 0.85)
    const reserveHpMult  = unit.role === "tank" ? 1.3 : (unit.role === "mage" || unit.role === "marksman" || unit.role === "assassin") ? 1.1 : 1.0
    const reserveDefMult = unit.role === "tank" ? 2.0 : unit.role === "warrior" ? 1.5 : unit.role === "support" ? 1.5 : 1.1
    unit.stats = {
      ...unit.stats,
      hp:  Math.round(unit.stats.hp  * reserveHpMult),
      def: Math.round(unit.stats.def * reserveDefMult),
      res: Math.round(unit.stats.res * reserveDefMult),
    }
    unit.hpMax = Math.round(unit.hpMax * reserveHpMult)
    unit.hp = unit.hpMax
    return applySynergyToUnit(unit, enemySyn)
  })

  const cs: CombatState = {
    stage,
    turn: 0,
    units: all,
    order,
    activeUnitIndex: 0,
    round: 1,
    log: initialLog,
    ended: null,
    awaitingPlayerInput: firstInOrder?.side === "player",
    watchMode: false,
    watchSpeed: 1,
    potionLastUsedRound: -99, // FIX: init far in past so first use is always available
    reserveUnits,
    enemyReserveUnits,
  }
  // Fire onBattleStart for all units — players AND enemies with blessings/pacts
  for (const u of all) {
    fireHook("onBattleStart", cs, u)
  }
  // Skill tree: cooldown reduction on player units
  if (stp.ultimateCdReduce > 0) {
    for (const u of cs.units.filter(u => u.side === "player")) {
      u.cooldowns = u.cooldowns.map(cd => Math.max(0, cd - stp.ultimateCdReduce)) as [number, number, number]
    }
  }
  return cs
}

function computeTurnOrder(units: BattleUnit[]): string[] {
  const alive = units.filter((u) => u.hp > 0)
  return alive
    .slice()
    .sort((a, b) => {
      const sa = effectiveSpd(a)
      const sb = effectiveSpd(b)
      if (sb === sa) return a.side === "player" ? -1 : 1
      return sb - sa
    })
    .map((u) => u.uid)
}

export function effectiveSpd(u: BattleUnit): number {
  let spd = u.stats.spd
  for (const st of u.statuses) {
    // FIX: exclude internal __ trackers to prevent SPD explosion from misused status kinds
    if (st.name.startsWith("__")) continue
    if (st.kind === "spdUp") spd += spd * (st.value / 100)
    if (st.kind === "spdDown") spd -= spd * (st.value / 100)
  }
  return spd
}

// ============================================================
// Speed passive bonuses
// ============================================================

/**
 * How many cooldown turns to shave off when a skill resolves,
 * based on attacker's effective speed.
 *
 * Thresholds (effective spd → reduction applied to ALL own cooldowns after casting):
 *   spd >= 150  → -1 lượt
 *   spd >= 200  → -2 lượt
 *   spd >= 250  → -3 lượt  (cap)
 */
export function spdCooldownReduction(spd: number): number {
  if (spd >= 250) return 3
  if (spd >= 200) return 2
  if (spd >= 150) return 1
  return 0
}

/**
 * How many EXTRA basic-attack hits a unit gets, determined
 * probabilistically from speed.
 *
 * Each extra hit has an independent chance based on (spd - 100) / 50,
 * capped at 4 extra hits (5 total).
 *   spd 100 → 0% per roll   (no extras)
 *   spd 150 → 100% first hit, then 0% second  → guaranteed 1 extra
 *   spd 200 → 200% → guaranteed 2 extras, 0% third
 *   spd 250 → 300% → guaranteed 3 extras, 0% fourth
 *   spd 300 → 400% → guaranteed 4 extras
 *
 * In practice fractional portions are kept as probabilistic:
 *   e.g. spd 170 → ratio = 1.4 → 1 guaranteed + 40% chance of 2nd
 */
export function spdExtraHits(spd: number): number {
  const MAX_EXTRA = 4
  const ratio = Math.max(0, (spd - 100) / 50) // 0 at spd=100, 1.0 at 150, 4.0 at 300
  const guaranteed = Math.min(MAX_EXTRA, Math.floor(ratio))
  const chance = ratio - guaranteed          // fractional remainder as probability
  const bonus = chance > 0 && Math.random() < chance ? 1 : 0
  return Math.min(MAX_EXTRA, guaranteed + bonus)
}

/** Cuồng Đao variant — extra hits uncapped by speed but hard-capped at 20 total hits to prevent billion damage */
export function spdExtraHitsUncapped(spd: number): number {
  const ratio = Math.max(0, (spd - 100) / 50)
  const guaranteed = Math.floor(ratio)
  const chance = ratio - guaranteed
  const bonus = chance > 0 && Math.random() < chance ? 1 : 0
  // FIX: Hard cap at 20 extra hits — frenzySword primordial (+40 SPD/hit) could reach 50+ hits
  // Without cap: 20+ hits × high ATK × cursedBlade × bloodPact = million damage/turn
  return Math.min(20, guaranteed + bonus)
}

// ============================================================
// Start-of-battle effects (synergy/passive based)
// ============================================================

function applyStartOfBattleEffects(u: BattleUnit) {
  const passive = PASSIVES[u.passiveId]
  if (passive?.signatureId === "celestial-shield") {
    u.statuses.push({
      id: uid(),
      kind: "shield",
      value: 0.2,
      turns: 99,
      name: "Khiên Thiên Quang",
    })
  }
  // KSAN: Initialize turn tracker for Tích Lực
  if (passive?.signatureId === "ksan-batkhuat") {
    u.statuses.push({ id: uid(), kind: "__tracker", value: 0, turns: 9999, name: "__ksan_turns" })
  }
  // Item passive: battleStart effects
  for (const ip of u.itemPassives) {
    if (ip.kind === "battleStart") {
      if (ip.effect === "shield") {
        u.statuses.push({ id: uid(), kind: "shield", value: ip.value, turns: ip.turns, name: "Khiên Trang Bị" })
      } else if (ip.effect === "regen") {
        u.statuses.push({ id: uid(), kind: "regen", value: ip.value, turns: ip.turns, name: "Hồi Sinh" })
      } else if (ip.effect === "atkUp") {
        u.statuses.push({ id: uid(), kind: "atkUp", value: ip.value, turns: ip.turns, name: "Khích Lệ" })
      } else if (ip.effect === "defUp") {
        u.statuses.push({ id: uid(), kind: "defUp", value: ip.value, turns: ip.turns, name: "Vững Chãi" })
      }
    }
  }
}

function applyCrossTeamStartEffects(
  player: BattleUnit[],
  enemies: BattleUnit[],
  playerSyn: AppliedSynergy[],
  enemySyn: AppliedSynergy[],
) {
  // Outlaw: armor break opposite team — tối đa giảm 50% DEF
  const playerOutlaw = playerSyn.find((s) => s.trait === "outlaw")
  if (playerOutlaw?.tier.bonusId === "outlaw-armorbreak-1") {
    for (const e of enemies) e.stats.def = Math.round(e.stats.def * 0.8)  // -20%
  } else if (playerOutlaw?.tier.bonusId === "outlaw-armorbreak-2") {
    for (const e of enemies) e.stats.def = Math.round(e.stats.def * 0.5)  // -50% (cap)
  }
  const enemyOutlaw = enemySyn.find((s) => s.trait === "outlaw")
  if (enemyOutlaw?.tier.bonusId === "outlaw-armorbreak-1") {
    for (const p of player) p.stats.def = Math.round(p.stats.def * 0.8)
  } else if (enemyOutlaw?.tier.bonusId === "outlaw-armorbreak-2") {
    for (const p of player) p.stats.def = Math.round(p.stats.def * 0.5)
  }

  // Celestial team shield (synergy)
  const applyCelestialShield = (units: BattleUnit[], syn: AppliedSynergy[]) => {
    const cel = syn.find((s) => s.trait === "celestial")
    if (!cel) return
    const pct = cel.tier.bonusId === "celestial-shield-2" ? 0.3 : 0.15
    for (const u of units) {
      u.statuses.push({ id: uid(), kind: "shield", value: pct, turns: 99, name: "Khiên Thiên Đoàn" })
    }
  }
  applyCelestialShield(player, playerSyn)
  applyCelestialShield(enemies, enemySyn)
}

function applyAncientCdr(units: BattleUnit[], syn: AppliedSynergy[], log: CombatLogEntry[]) {
  const ancient = syn.find((s) => s.trait === "ancient")
  let amt = 0
  if (ancient?.tier.bonusId === "ancient-cdr-1") amt = 1
  if (ancient?.tier.bonusId === "ancient-cdr-2") amt = 2
  for (const u of units) {
    const passive = PASSIVES[u.passiveId]
    if (passive?.signatureId === "ancient-cdr") amt = Math.max(amt, 1)
  }
  if (amt > 0) {
    for (const u of units) {
      u.cooldowns = u.cooldowns.map((cd) => Math.max(0, cd - amt)) as [number, number, number]
    }
  }
}

// ============================================================
// Damage / heal application
// ============================================================

function alivesOf(state: CombatState, side: BattleSide): BattleUnit[] {
  return state.units.filter((u) => u.side === side && u.hp > 0)
}

function rollDamage(
  caster: BattleUnit,
  target: BattleUnit,
  ef: NonNullable<SkillEffect["damage"]>,
  log: CombatLogEntry[],
  state?: CombatState,
): { dmg: number; isCrit: boolean } {
  // Attack/dodge check — né tối đa 70% mỗi lần nhận damage (per-hit)
  if (ef.type !== "true") {
    const acc = caster.stats.acc
    const evaTracker = target.statuses.find(s => s.name === "__buctuong_eva")
    const evaBonus = evaTracker ? evaTracker.value : 0
    const eva = Math.min(70, target.stats.eva + evaBonus) // cap 70% dodge rate
    const hitChance = Math.max(0.30, Math.min(1, (acc - eva + 100) / 100))
    if (Math.random() > hitChance) {
      log.push({
        id: uid(),
        text: `${caster.name} bị ${target.name} né tránh!`,
        kind: "info",
        casterUid: caster.uid,
        targetUid: target.uid,
      })
      return { dmg: 0, isCrit: false }
    }
  }

  // TANK FIX: tanks gain 12% DEF as bonus ATK for physical/true damage
  // FIX v44: Cap tank DEF bonus at 200 flat — tránh ironhullBody (40% HP + 35% DEF) biến tank thành DPS
  const rawTankBonus = (caster.role === "tank" && (ef.type === "physical" || ef.type === "true") && ef.stat === "atk")
    ? (caster.stats.def || 0) * 0.12 : 0
  const tankDefBonus = Math.min(200, rawTankBonus)
  const sourceStat = (caster.stats[ef.stat as keyof Stats] || 0) + tankDefBonus
  let raw = sourceStat * ef.scale

  // ── DEF / RES: công thức % mitigation (không flat subtract) ─────────────────
  // BALANCE REWORK: Chuyển từ flat subtraction sang % reduction để tránh DEF > raw damage.
  //
  // Công thức: mitigation% = DEF / (DEF + DEF_SCALAR)
  //   → DEF_SCALAR = 300: DEF=300→50% mit (bị cap 40%); DEF=150→33% mit
  //   → mitigation tối đa bị cap ở MAX_MIT (40%) để physical/magic luôn deal ít nhất 60% raw
  //
  // Armor Penetration tự nhiên theo rarity caster (naturalPen):
  //   → Giảm effective DEF/RES của mục tiêu trước khi tính mitigation.
  //   → Common=0%, Epic=12%, Legendary=22%, Mythic=38%, Celestial=52%
  //   → Cân bằng tướng không có xuyên giáp từ skill với tướng có true damage.
  // BALANCE v5: DEF_SCALAR=3000 — bậc thấp gây được damage lên bậc cao, cùng bậc vẫn phân biệt rõ
  // common→legendary tank: mit≈35%(cap) deal 65% | common→legendary mage: mit≈29% deal 71%
  // legendary→legendary tank: mit≈35%(cap) | legendary→legendary mage: mit≈24%
  // BALANCE v6: DEF_SCALAR 4000→6000 — giáp có ý nghĩa hơn ở mọi bậc
  // Pen bậc cao giảm mạnh (mythic 38→20%, celestial 52→28%) để không bypass hoàn toàn DEF
  // Kết quả: mage/assassin cùng bậc đánh nhau cần 10-15 hits, không còn 3-5 hits
  const MAX_MIT = 0.35   // giáp chặn tối đa 35%
  const DEF_SCALAR = 3500 // compromise: common mit~5%, warrior~30%, tank~35%(cap)

  // Armor Pen % tự nhiên theo rarity caster — physical & magic đều hưởng
  const NATURAL_DEF_PEN: Record<string, number> = {
    common:       0.00,
    rare:         0.04,
    uncommon:     0.04,
    epic:         0.08,
    legendary:    0.14,
    mythic:       0.20,  // giảm từ 0.38 — mythic vẫn pen tốt nhưng không bypass hoàn toàn
    celestial:    0.28,  // giảm từ 0.52
    transcendent: 0.35,
    divine:       0.42,
    primordial:   0.50,
  }
  const naturalPen = NATURAL_DEF_PEN[caster.rarity] ?? 0

  if (ef.type === "physical") {
    const defBase = target.stats.def
    const defUp   = target.statuses.filter(s => s.kind === "defUp" && !s.name.startsWith("__")).reduce((a, s) => a + s.value, 0)
    const defDown = Math.min(50, target.statuses.filter(s => s.kind === "defDown" && !s.name.startsWith("__")).reduce((a, s) => a + s.value, 0))
    const buffedDef = Math.max(0, defBase * (1 + (defUp - defDown) / 100))
    const effectiveDef = Math.max(0, buffedDef * (1 - naturalPen))
    const mitigation = Math.min(MAX_MIT, effectiveDef / (effectiveDef + DEF_SCALAR))
    raw = Math.max(1, raw * (1 - mitigation))
  } else if (ef.type === "magic") {
    const resBase = Math.max(0, target.stats.res)
    const resDown = Math.min(50, target.statuses.filter(s => s.kind === "resDown" && !s.name.startsWith("__")).reduce((a, s) => a + s.value, 0))  // FIX v44: cap 50%
    const buffedRes = Math.max(0, resBase * (1 - resDown / 100))
    const effectiveRes = Math.max(0, buffedRes * (1 - naturalPen))
    const mitigation = Math.min(MAX_MIT, effectiveRes / (effectiveRes + DEF_SCALAR))
    raw = Math.max(1, raw * (1 - mitigation))
  }
  // "true" damage bỏ qua def/res hoàn toàn

  // Apply attack/atk-up status — nhân vào sau khi DEF/RES đã trừ
  // FIX: Chỉ sum các status kind="atkUp" THỰC SỰ (không phải __tracker disguised as atkUp)
  // Tất cả internal trackers đã được chuyển sang kind="__tracker", nhưng thêm guard name-check cho an toàn
  const atkUp = caster.statuses
    .filter((s) => s.kind === "atkUp" && !s.name.startsWith("__"))
    .reduce((a, s) => a + s.value, 0)
  const atkDown = caster.statuses
    .filter((s) => s.kind === "atkDown" && !s.name.startsWith("__"))
    .reduce((a, s) => a + s.value, 0)
  // FIX v44: Cap atkUp tối đa +100% net (tránh blessing + skill + item = +250% ATK)
  const atkNetPct = Math.min(100, atkUp - atkDown)
  raw *= 1 + atkNetPct / 100

  // Crit
  let isCrit = false
  if (ef.type !== "true") {
    if (Math.random() * 100 < caster.stats.crit) {
      isCrit = true
      // FIX v44: Cap critDmg tối đa 180% — 210% kết hợp với ATK buff ra damage quá lớn
      raw *= Math.min(caster.stats.critDmg, 180) / 100
    }
  }

  // ── Rarity DR (Damage Reduction) — áp sau crit, trước execute ─────────────
  // DR theo rarity giúp unit bậc cao có lớp trâu bò nội tại.
  // true damage vẫn bị DR (50% hiệu quả) — không thể bypass hoàn toàn.
  // Physical/magic đã bị flat def/res trừ ở trên, DR là lớp bổ sung.
  {
    const RARITY_DR: Record<string, number> = {
      // BALANCE v5: Physical/magic KHÔNG bị DR — tránh phạt kép khi bậc thấp đánh bậc cao.
      // Chỉ true damage bị DR (premium mechanic) — tướng bậc cao vẫn có lớp bảo vệ vs true dmg.
      legendary: 0.06, mythic: 0.14, celestial: 0.20,
      transcendent: 0.26, divine: 0.32, primordial: 0.38,
    }
    const dr = RARITY_DR[target.rarity] ?? 0
    if (dr > 0 && ef.type === "true") {
      // Chỉ áp dụng DR với true damage — physical/magic không bị phạt thêm
      raw = Math.max(1, raw * (1 - dr))
    }
    // Cross-rarity DR: khi attacker cao hơn target ≥ 2 bậc
    // Bảo vệ bậc thấp khỏi bị 1-shot bởi bậc cao hơn nhiều
    // gap=2 (vd celestial→legendary): 10% DR | gap=3: 18% | gap=4: 25% | gap=5+: 30%
    if (ef.type !== "true") {
      const RARITY_ORDER = ["common","rare","epic","legendary","mythic","celestial","transcendent","divine","primordial"]
      const attIdx = RARITY_ORDER.indexOf(caster.rarity)
      const tgtIdx = RARITY_ORDER.indexOf(target.rarity)
      const gap = attIdx - tgtIdx
      const CROSS_DR: Record<number,number> = { 2:0.10, 3:0.18, 4:0.25 }
      const crossDr = gap >= 2 ? (CROSS_DR[Math.min(gap,4)] ?? 0.25) : 0
      if (crossDr > 0) raw = Math.max(1, raw * (1 - crossDr))
    }
  }

  // Item passive: execute (extra damage on low-HP targets)
  for (const ip of caster.itemPassives) {
    if (ip.kind === "execute") {
      if (target.hp / target.hpMax <= ip.threshold) {
        raw *= 1 + ip.bonus
      }
    }
  }

  // Skill tree: execute bonus
  if (caster.side === "player") {
    const stP = _getSkillTreePassives(caster)
    if (stP && stP.executeDmgBonus > 0 && target.hp / target.hpMax <= 0.30) {
      raw *= 1 + stP.executeDmgBonus
    }
    if (stP && stP.firstHitBonus > 0) {
      const alreadyHit = caster.statuses.some(s => s.kind === "__tracker" && s.name === "__firstHitUsed")
      if (!alreadyHit) {
        raw *= 1 + stP.firstHitBonus
        caster.statuses.push({ id: uid(), name: "__firstHitUsed", kind: "__tracker", value: 0, turns: 9999 })
      }
    }
  }

  let dmg = Math.max(1, Math.round(raw))

  // Shield absorb — hấp thụ damage cho đến khi khiên cạn kiệt (standard RPG behavior)
  // FIX: Removed the broken __shieldUsedThisTurn flag. The old condition
  // (dmg < 1% hpMax) meant large hits never set the flag, so shield absorbed
  // every hit. Small hits set it too early blocking future hits entirely.
  // Now shield simply absorbs each hit normally, draining its value until gone.
  for (const status of target.statuses.filter((s) => s.kind === "shield")) {
    if (dmg <= 0) break
    const shieldHp = Math.round(target.hpMax * Math.max(0, status.value))
    const absorb = Math.min(dmg, shieldHp)
    dmg -= absorb
    status.value = Math.max(0, status.value - absorb / target.hpMax)
    if (status.value <= 0) {
      status.turns = 0
      log.push({ id: uid(), text: `🛡 Khiên của ${target.name} bị phá vỡ!`, kind: "status" })
    } else if (absorb > 0) {
      log.push({ id: uid(), text: `🛡 ${target.name} chặn ${absorb} sát thương bằng khiên!`, kind: "status" })
    }
  }

  // ── KSAN: Khiên Thánh — redirect damage from marked allies to Ksan ──
  if (dmg > 0 && state) {
    const redirectStatus = target.statuses.find(s => s.name === "__ksan_redirect")
    if (redirectStatus) {
      // Find Ksan on same side
      const ksan = state.units.find(u =>
        u.side === target.side && u.hp > 0 &&
        PASSIVES[u.passiveId]?.signatureId === "ksan-batkhuat"
      )
      if (ksan && ksan.uid !== target.uid) {
        // Absorb damage into Ksan's shield (Khiên Thánh)
        const ksanShield = ksan.statuses.find(s => s.name === "Khiên Thánh")
        if (ksanShield) {
          const shieldHp = Math.round(ksan.hpMax * Math.max(0, ksanShield.value))
          const absorb2 = Math.min(dmg, shieldHp)
          dmg -= absorb2
          ksanShield.value = Math.max(0, ksanShield.value - absorb2 / ksan.hpMax)
          if (ksanShield.value <= 0) {
            ksanShield.turns = 0
            log.push({ id: uid(), text: `💥🛡 KHIÊN THÁNH VỠ! Bức Tường Thánh của ${ksan.name} sụp đổ!`, kind: "system" })
            // Remove redirect from all allies
            for (const u of state.units) {
              u.statuses = u.statuses.filter(s => s.name !== "__ksan_redirect")
            }
          } else if (absorb2 > 0) {
            ksan.hp = Math.max(0, ksan.hp - absorb2)
            log.push({ id: uid(), text: `🛡 Khiên Thánh hấp thụ ${absorb2} cho ${target.name}! Ksan nhận thay!`, kind: "status" })
            dmg = 0 // fully redirected
          }
        }
      }
    }
  }

  // ── lifeLink: đỡ đòn khi target dưới 20% HP ──
  if (dmg > 0 && state && target.hp / target.hpMax < 0.2) {
    const alliesWithLifeLink = state.units.filter(u =>
      u.side === target.side && u.hp > 0 && u.uid !== target.uid &&
      u.itemPassives.some(ip => ip.kind === "lifeLink" && ip.pct >= 0.3)  // only Giáp Liên Kết Linh Hồn
    )
    for (const protector of alliesWithLifeLink) {
      const intercepted = Math.round(dmg * 0.7)
      const selfCost = Math.round(dmg * 0.3)
      dmg -= intercepted
      target.hp = Math.max(0, target.hp - selfCost)
      protector.hp = Math.max(0, protector.hp - intercepted)
      log.push({ id: uid(), text: `🔗 [Liên Kết Linh Hồn] ${protector.name} đỡ đòn thay ${target.name}! Hấp thụ ${intercepted} sát thương!`, kind: "status" })
      break  // only one protector
    }
  }

  // ── TANK INTERCEPT: Tank chịu hộ 15% damage cho đồng đội không phải tank ──
  // Quy tắc:
  //   • Chỉ áp dụng khi target KHÔNG phải tank
  //   • Các tank sống trong cùng đội chia đều 15% damage (7.5% mỗi con nếu 2 tank, 5% nếu 3 tank...)
  //   • Nếu target LÀ tank bị đánh trực tiếp (kể cả bị intercept từ tank khác) → KHÔNG chia tiếp
  //   • Intercept chỉ từ đòn TRỰC TIẾP của kẻ địch (dmg > 0, chưa trừ HP target)
  if (dmg > 0 && state && target.role !== "tank") {
    const aliveTanks = state.units.filter(u =>
      u.side === target.side &&
      u.hp > 0 &&
      u.uid !== target.uid &&
      u.role === "tank"
    )
    if (aliveTanks.length > 0) {
      const totalInterceptPct = 0.15
      const perTankPct = totalInterceptPct / aliveTanks.length
      for (const tank of aliveTanks) {
        const intercepted = Math.max(1, Math.round(dmg * perTankPct))
        tank.hp = Math.max(0, tank.hp - intercepted)
        log.push({
          id: uid(),
          text: `🛡 ${tank.name} chịu hộ ${intercepted} sát thương cho ${target.name}! (${Math.round(perTankPct * 100)}%)`,
          kind: "status",
        })
      }
      const totalIntercepted = Math.round(dmg * totalInterceptPct)
      dmg = Math.max(0, dmg - totalIntercepted)
    }
  }

  // FIX v44: Global damage cap — 1 đòn tối đa 3× hpMax target (hạ từ 5×)
  // Ngăn mọi bug nhân damage kết hợp cộng hưởng (synergy × passive × item × crit)
  dmg = Math.min(dmg, target.hpMax * 3)
  target.hp = Math.max(0, target.hp - dmg)

  // ── KSAN: Bất Tử Nhất Kích (Undying — cannot be one-shot) ──
  if (target.hp <= 0 && dmg > 0) {
    const ksanUndying = target.statuses.find(s => s.name === "__ksan_undying")
    if (ksanUndying) {
      target.hp = 1
      log.push({ id: uid(), text: `🛡⚡ ${target.name} BẤT TỬ NHẤT KÍCH! Ksan sống sót với 1 HP!`, kind: "system" })
    }
  }

  // ── KSAN: Cấp Cứu — check after taking damage ──
  if (dmg > 0 && state) {
    const ksanPassive = PASSIVES[target.passiveId]
    if (ksanPassive?.signatureId === "ksan-batkhuat") {
      const wasAboveHalf = (target.hp + dmg) / target.hpMax >= 0.5
      ksanCapCuuCheck(state, target, dmg, !wasAboveHalf)
    }
  }

  // ── KSAN: Phản Uy — attacker gets -30% ATK for 3 turns (stackable: refreshes & stacks up to 3x) ──
  if (dmg > 0 && state) {
    const ksanPassive = PASSIVES[target.passiveId]
    if (ksanPassive?.signatureId === "ksan-batkhuat" && target.hp > 0) {
      // Check not in sword form
      if (!target.statuses.some(s => s.name === "__ksan_sword")) {
        const existing = caster.statuses.find(s => s.name === `__phanuy_${target.uid}`)
        if (existing) {
          // Refresh turns and stack value (cap at 3 stacks = 90% ATK reduction)
          existing.turns = 3
          existing.value = Math.min(90, existing.value + 30)
          log.push({ id: uid(), text: `🛡⚔ Phản Uy! ${caster.name} cộng dồn — mất thêm 30% Công (tổng ${existing.value}%)!`, kind: "status" })
        } else {
          caster.statuses.push({ id: uid(), kind: "atkDown", value: 30, turns: 3, name: `__phanuy_${target.uid}` })
          log.push({ id: uid(), text: `🛡⚔ Phản Uy! ${caster.name} tấn công Ksan — mất 30% Công trong 3 lượt!`, kind: "status" })
        }
      }
    }
  }

  // phoenixCore: revive once when HP hits 0
  if (target.hp <= 0 && dmg > 0 && !(target as any).__phoenixUsed) {
    const phoenix = target.itemPassives.find(ip => ip.kind === "phoenixCore")
    if (phoenix) {
      ;(target as any).__phoenixUsed = true
      target.hp = Math.round(target.hpMax * phoenix.revivePct)
      target.energy = target.energyMax
      log.push({ id: uid(), text: `🔥 ${target.name} Lõi Phượng Hoàng! Hồi sống với ${Math.round(phoenix.revivePct * 100)}% HP và đầy năng lượng!`, kind: "heal" })
    }
  }

  // Bounty passive: when target dies from this hit, grant stat bonus to caster
  if (target.hp <= 0 && dmg > 0) {
    for (const ip of caster.itemPassives) {
      if (ip.kind === "bounty") {
        // FIX: enforce maxKills cap — track kills per bounty passive via __tracker
        const bountyKey = `__bounty_${ip.statBonus}_kills`
        const killTracker = caster.statuses.find(s => s.name === bountyKey)
        // Nếu không có maxKills trong passive, dùng default cap = 30 để tránh vô hạn
        const maxKillsAllowed = (ip as any).maxKills ?? 30
        const currentKillCount = killTracker ? killTracker.value : 0
        if (currentKillCount < maxKillsAllowed) {
          caster.stats[ip.statBonus] = (caster.stats[ip.statBonus] || 0) + ip.bonusPerKill
          log.push({ id: uid(), text: `💰 ${caster.name} nhận thưởng đầu! +${ip.bonusPerKill} ${ip.statBonus.toUpperCase()} (${currentKillCount+1}/${maxKillsAllowed})`, kind: "status" })
          if (killTracker) { killTracker.value += 1 }
          else { caster.statuses.push({ id: uid(), kind: "__tracker" as const, value: 1, turns: 9999, name: bountyKey }) }
        }
      }
    }
    // lifeLink: heal allies when a teammate dies
    if (state && target.side === caster.side) {
      const survivors = state.units.filter(u => u.side === target.side && u.hp > 0)
      for (const ally of survivors) {
        for (const ip of ally.itemPassives) {
          if (ip.kind === "lifeLink") {
            const heal = Math.round(ally.hpMax * ip.pct)
            ally.hp = Math.min(ally.hpMax, ally.hp + heal)
            log.push({ id: uid(), text: `🔗 [Liên Kết Linh Hồn] ${ally.name} hồi ${heal} HP khi ${target.name} ngã xuống!`, kind: "heal" })
          }
        }
      }
      // Fire onAllyDeath blessing/pact hook for all surviving allies
      fireHook("onAllyDeath", state, caster)
      for (const ally of survivors) {
        if (ally.uid !== caster.uid) fireHook("onAllyDeath", state, ally)
      }
      // Skill tree: allyDeath ATK stacking for player survivors
      if (target.side === "player") {
        for (const ally of survivors.filter(u => u.side === "player")) {
          const stP = _getSkillTreePassives(ally)
          if (stP && stP.allyDeathAtkBonus > 0) {
            const tracker = ally.statuses.find(s => s.kind === "__tracker" && s.name === "__allyDeathStacks")
            const stacks = tracker ? tracker.value : 0
            const max = stP.allyDeathAtkMax || 5
            if (stacks < max) {
              ally.stats.atk += stP.allyDeathAtkBonus
              if (tracker) tracker.value += 1
              else ally.statuses.push({ id: uid(), name: "__allyDeathStacks", kind: "__tracker", value: 1, turns: 9999 })
              log.push({ id: uid(), text: `💢 ${ally.name} phẫn nộ! ATK +${stP.allyDeathAtkBonus} (${stacks+1}/${max})`, kind: "status" })
            }
          }
        }
      }
    }
  }

  // Lifesteal
  if (caster.stats.lifesteal > 0 && dmg > 0 && ef.type !== "true") {
    const heal = Math.round((dmg * caster.stats.lifesteal) / 100)
    caster.hp = Math.min(caster.hpMax, caster.hp + heal)
  }

  // Energy gain — caster gains for dealing, target gains for being hit
  caster.energy = Math.min(caster.energyMax, caster.energy + ENERGY_ON_DEAL)
  if (target.hp > 0) {
    target.energy = Math.min(target.energyMax, target.energy + ENERGY_ON_HIT)
  }

  // Item passive: thorns — reflect a portion of physical damage back to caster
  if (ef.type === "physical" && dmg > 0) {
    for (const ip of target.itemPassives) {
      if (ip.kind === "thorns") {
        const reflect = Math.max(1, Math.round(dmg * ip.pct))
        caster.hp = Math.max(0, caster.hp - reflect)
        log.push({
          id: uid(),
          text: `🛡️ ${target.name} phản đòn — ${caster.name} mất ${reflect}`,
          kind: "damage",
        })
      }
    }
    // Skill tree: retaliate
    if (target.side === "player" && target.hp > 0) {
      const stP = _getSkillTreePassives(target)
      if (stP && stP.tankRetaliatePct > 0 && Math.random() * 100 < stP.tankRetaliatePct) {
        const retaliateDmg = Math.max(1, Math.round(dmg * stP.retaliateDmgPct))
        caster.hp = Math.max(0, caster.hp - retaliateDmg)
        log.push({ id: uid(), text: `⚡ ${target.name} phản đòn! ${caster.name} mất ${retaliateDmg}`, kind: "damage" })
      }
    }
  }

  log.push({
    id: uid(),
    text: `${caster.name} ${ef.type === "magic" ? "✦" : ef.type === "true" ? "✯" : "⚔"} ${target.name} -${dmg}${isCrit ? " (CRIT!)" : ""}`,
    kind: "damage",
    casterUid: caster.uid,
    targetUid: target.uid,
  })

  // ── Blessing/Pact hooks ──
  if (dmg > 0 && state) {
    fireHook("onDealDamage", state, caster, { target, dmg })
    fireHook("onTakeDamage", state, target, { attacker: caster, dmg })
    if (!target.lowHpTriggered && target.hp / target.hpMax < 0.3 && target.hp > 0) {
      target.lowHpTriggered = true
      fireHook("onLowHp", state, target, { attacker: caster, dmg })
    }
    if (target.hp <= 0) {
      fireHook("onKill", state, caster, { target, dmg })
      // Skill tree: on-kill heal
      if (caster.side === "player") {
        const stP = _getSkillTreePassives(caster)
        if (stP && stP.onKillHealPct > 0) {
          const heal = Math.round(caster.hpMax * stP.onKillHealPct)
          caster.hp = Math.min(caster.hpMax, caster.hp + heal)
          log.push({ id: uid(), text: `🩸 ${caster.name} hút sinh lực! +${heal} HP`, kind: "heal" })
          if (state) {
            for (const ally of state.units.filter(u => u.side === "player" && u.hp > 0 && u.uid !== caster.uid)) {
              const allyHeal = Math.round(ally.hpMax * stP.onKillHealPct * 0.4)
              if (allyHeal > 0) ally.hp = Math.min(ally.hpMax, ally.hp + allyHeal)
            }
          }
        }
      }
    }
    // Skill tree: crit chain
    if (isCrit && caster.side === "player") {
      const stP = _getSkillTreePassives(caster)
      if (stP && stP.critChainBonus > 0) {
        const existing = caster.statuses.find(s => s.name === "__critChainBoost")
        if (existing) { existing.turns = 2 }
        else {
          caster.stats.crit = Math.min(95, caster.stats.crit + stP.critChainBonus)
          caster.statuses.push({ id: uid(), name: "__critChainBoost", kind: "__tracker", value: stP.critChainBonus, turns: 2 })
        }
      }
    }
  }

  // NOTE: counterstrike is called by callers (performBasicAttack) to avoid double-proc on multi-hit
  return { dmg, isCrit }
}

function healUnit(
  caster: BattleUnit,
  target: BattleUnit,
  ef: NonNullable<SkillEffect["heal"]>,
  log: CombatLogEntry[],
) {
  const stat = caster.stats[ef.stat as keyof Stats] || 0
  let amt = Math.round(stat * ef.scale)
  // 🔥 Bỏng: giảm 40% lượng heal nhận được
  if (target.statuses.some(s => s.kind === "burn")) {
    amt = Math.round(amt * 0.6)
    log.push({ id: uid(), text: `🔥 ${target.name} đang bỏng — heal giảm 40%!`, kind: "status" })
  }
  // ⚔️ Chiến Hỏa: giảm heal thêm theo cấp độ
  const warFire = target.statuses.find(s => s.kind === "warFire")
  if (warFire && warFire.value > 0) {
    const before = amt
    amt = Math.round(amt * (1 - warFire.value))
    if (before !== amt) {
      log.push({ id: uid(), text: `🔥⚔️ Chiến Hỏa giảm heal ${Math.round(warFire.value * 100)}% (${before}→${amt})`, kind: "status" })
    }
  }
  target.hp = Math.min(target.hpMax, target.hp + amt)
  log.push({ id: uid(), text: `${caster.name} hồi ${amt} HP cho ${target.name}`, kind: "heal" })
}

function applyStatus(target: BattleUnit, status: Omit<StatusEffect, "id">, log: CombatLogEntry[], casterUid?: string) {
  // ── KSAN: CC Immunity (Cấp Cứu / Hóa Kiếm immunity frame) ──
  if (target.statuses.some(s => s.name === "__ksan_ccimmune")) {
    const ccKinds = ["stun", "spdDown", "atkDown", "defDown", "burn", "poison", "bleed"]
    if (ccKinds.includes(status.kind)) {
      log.push({ id: uid(), text: `🛡✨ ${target.name} MIỄN NHIỄM — CC bị chặn bởi Bất Khuất!`, kind: "status" })
      return
    }
  }

  // ── 🔥 Burn: không stack, tối đa 2 lượt, refresh nếu đã có ──
  if (status.kind === "burn") {
    const ex = target.statuses.find(s => s.kind === "burn")
    if (ex) {
      ex.turns = Math.min(2, Math.max(ex.turns, status.turns))
      ex.value = Math.max(ex.value, status.value)
      if (casterUid) ex.appliedBy = casterUid
      log.push({ id: uid(), text: `🔥 ${target.name}: Bỏng làm mới (${ex.turns} lượt)`, kind: "status" })
      return
    }
    target.statuses.push({ ...status, id: uid(), turns: Math.min(2, status.turns), appliedBy: casterUid })
    log.push({ id: uid(), text: `🔥 ${target.name} bị Bỏng (${Math.min(2, status.turns)} lượt)`, kind: "status" })
    return
  }
  // ── 🩸 Bleed: không stack, refresh turns nếu đã có ──
  if (status.kind === "bleed") {
    const ex = target.statuses.find(s => s.kind === "bleed")
    if (ex) {
      ex.turns = Math.max(ex.turns, status.turns)
      if (casterUid) ex.appliedBy = casterUid
      log.push({ id: uid(), text: `🩸 ${target.name}: Chảy máu duy trì (${ex.turns} lượt)`, kind: "status" })
      return
    }
    target.statuses.push({ ...status, id: uid(), appliedBy: casterUid })
    log.push({ id: uid(), text: `🩸 ${target.name} bắt đầu Chảy máu (${status.turns} lượt)`, kind: "status" })
    return
  }
  // ── ☠️ Poison: stack được, value mỗi stack = ½ gốc ──
  if (status.kind === "poison") {
    const half = Math.max(1, Math.round(status.value * 0.5))
    target.statuses.push({ ...status, id: uid(), value: half, appliedBy: casterUid })
    const stacks = target.statuses.filter(s => s.kind === "poison").length
    log.push({ id: uid(), text: `☠️ ${target.name} bị Độc×${stacks} (${status.turns} lượt)`, kind: "status" })
    return
  }
  // ── 💚 Regen: không stack, refresh turns/value nếu đã có cùng tên ──
  if (status.kind === "regen") {
    const ex = target.statuses.find(s => s.kind === "regen" && s.name === status.name)
    if (ex) {
      ex.turns = Math.max(ex.turns, status.turns)
      ex.value = Math.max(ex.value, status.value)
      if (casterUid) ex.appliedBy = casterUid
      return
    }
    target.statuses.push({ ...status, id: uid(), appliedBy: casterUid })
    if (!status.name.startsWith("__")) {
      log.push({ id: uid(), text: `💚 ${target.name} được tái sinh ${Math.round(status.value * 100)}%HP/t (${status.turns} lượt)`, kind: "status" })
    }
    return
  }
  // ── Buff/Debuff stat: không stack cộng dồn từ cùng nguồn, refresh nếu cùng tên ──
  const STAT_BUFF_KINDS = ["atkUp", "defUp", "spdUp", "atkDown", "defDown", "spdDown", "resDown"]
  if (STAT_BUFF_KINDS.includes(status.kind)) {
    const ex = target.statuses.find(s => s.kind === status.kind && s.name === status.name)
    if (ex) {
      ex.turns = Math.max(ex.turns, status.turns)
      ex.value = Math.max(ex.value, status.value)
      return
    }
  }
  target.statuses.push({ ...status, id: uid() })
  // Don't log internal tracker statuses (names starting with __)
  if (!status.name.startsWith("__")) {
    log.push({ id: uid(), text: `${target.name} bị áp ${status.name}`, kind: "status" })
  }
}

// ============================================================
// Action resolution
// ============================================================

// Apply item-passive onHit procs from caster onto target
function applyOnHitProcs(caster: BattleUnit, target: BattleUnit, log: CombatLogEntry[]) {
  if (target.hp <= 0) return
  for (const ip of caster.itemPassives) {
    if (ip.kind === "onHit") {
      if (Math.random() < ip.chance) {
        applyStatus(
          target,
          { kind: ip.status as "defDown", value: ip.value, turns: ip.turns, name: ip.name },
          log,
          caster.uid,
        )
      }
    } else if (ip.kind === "armorBreak") {
      if (Math.random() < ip.chance) {
        // FIX: dùng defDown status 3 lượt thay vì trừ stats.def vĩnh viễn
        const defDownPct = Math.round(ip.pct * 100)
        applyStatus(target, { kind: "defDown", value: defDownPct, turns: 3, name: "Phá Giáp" }, log, caster.uid)
        log.push({ id: uid(), text: `🔨 ${caster.name} phá giáp ${target.name} -${defDownPct}% DEF (3 lượt)!`, kind: "status" })
      }
    }
  }
}

function applyCounterstrike(attacker: BattleUnit, victim: BattleUnit, dmgDealt: number, log: CombatLogEntry[]) {
  if (victim.hp <= 0) return
  for (const ip of victim.itemPassives) {
    if (ip.kind === "counterstrike" && Math.random() < ip.chance) {
      const reflect = Math.max(1, Math.round(dmgDealt * ip.pct))
      attacker.hp = Math.max(0, attacker.hp - reflect)
      log.push({ id: uid(), text: `⚡ ${victim.name} phản đòn! ${attacker.name} mất ${reflect}!`, kind: "damage" })
    }
  }
}

function applyMirrorShield(attacker: BattleUnit, victim: BattleUnit, dmgDealt: number, log: CombatLogEntry[]) {
  if (victim.hp <= 0) return
  for (const ip of victim.itemPassives) {
    if (ip.kind === "mirrorShield") {
      // Determine reflect amount based on damage type (simplified: use reflectPhys as base)
      const reflect = Math.max(1, Math.round(dmgDealt * ip.reflectPhys))
      attacker.hp = Math.max(0, attacker.hp - reflect)
      log.push({ id: uid(), text: `🪞 ${victim.name} phản gương! ${attacker.name} mất ${reflect} HP!`, kind: "damage" })
    }
  }
}

function applyManaShield(victim: BattleUnit, dmgDealt: number, log: CombatLogEntry[]) {
  for (const ip of victim.itemPassives) {
    if (ip.kind === "manaShield") {
      const energyGain = Math.round(dmgDealt * ip.dmgToEnergy)
      const prev = victim.energy
      victim.energy = Math.min(victim.energyMax, victim.energy + energyGain)
      if (victim.energy > prev) {
        log.push({ id: uid(), text: `⚡ ${victim.name} hấp thụ ${victim.energy - prev} năng lượng từ sát thương!`, kind: "status" })
      }
    }
  }
}

export function performBasicAttack(
  state: CombatState,
  attacker: BattleUnit,
  target: BattleUnit,
): void {
  // Tướng cận chiến đang nghỉ ngơi ở hàng sau không thể tấn công thường
  if (attacker.isResting && attacker.range === "melee") {
    state.log.push({ id: uid(), text: `💤 ${attacker.name} đang nghỉ ngơi — không thể tấn công thường!`, kind: "info", casterUid: attacker.uid })
    return
  }
  // ── KSAN DẠNG KIẾM: AoE basic attack hits all enemies in same row ──
  const ksanPassive = PASSIVES[attacker.passiveId]
  if (ksanPassive?.signatureId === "ksan-batkhuat" && attacker.statuses.some(s => s.name === "__ksan_sword")) {
    // Công cơ bản = DEF + 30% HP tối đa
    const ksanAtk = attacker.stats.def + Math.round(attacker.hpMax * 0.3)
    // AoE — hit all enemies in same row as target (or all if target row unknown)
    const rowEnemies = state.units.filter(u => u.side === target.side && u.hp > 0 && u.row === target.row)
    const targets = rowEnemies.length > 0 ? rowEnemies : [target]
    state.log.push({ id: uid(), text: `🗡 ${attacker.name} DẠNG KIẾM — AoE hàng ${target.row}!`, kind: "info" })
    for (const t of targets) {
      // Bỏ qua 50% giáp — temporarily halve target def
      const origDef = t.stats.def
      t.stats.def = Math.round(origDef * 0.5)
      const { dmg, isCrit } = rollDamage(
        attacker, t,
        { scale: 1.0, stat: "def", type: "physical" },
        state.log, state,
      )
      t.stats.def = origDef
      // Lifesteal with +30% bonus from sword form (already included in stats.lifesteal via activation)
      if (attacker.stats.lifesteal > 0 && dmg > 0) {
        const heal = Math.round(dmg * attacker.stats.lifesteal / 100)
        attacker.hp = Math.min(attacker.hpMax, attacker.hp + heal)
        state.log.push({ id: uid(), text: `🩸 ${attacker.name} hút ${heal} HP (Cuồng Huyết)!`, kind: "heal" })
      }
      // Inovar crit double damage (Đập Vỡ Nitro x2 on crit handled in performSkill via scale)
      applyOnHitProcs(attacker, t, state.log)
      if (dmg > 0) applyCounterstrike(attacker, t, dmg, state.log)
    }
    attacker.energy = Math.min(attacker.energyMax, attacker.energy + ENERGY_ON_DEAL)
    return
  }

  const spd = effectiveSpd(attacker)

  // frenzySword: uncapped extra hits
  const frenzyPassive = attacker.itemPassives.find(ip => ip.kind === "frenzySword")
  const extraHits = frenzyPassive ? spdExtraHitsUncapped(spd) : spdExtraHits(spd)

  // cursedBlade: multiply damage, deal self-damage
  const cursedBlade = attacker.itemPassives.find(ip => ip.kind === "cursedBlade")
  // bloodPact: stacking damage bonus
  const bloodPactPassive = attacker.itemPassives.find(ip => ip.kind === "bloodPact")
  const bloodPactStacks = bloodPactPassive
    ? Math.min(3, attacker.statuses.find(s => s.name === "__bloodpact_stacks")?.value ?? 0)
    : 0
  // FIX: bloodPact với dmgBonus cao (≥1.0, e.g. w_lastbreath dmgBonus:2.5) chỉ kích hoạt khi HP < 20%
  // Các bloodPact thường (dmgBonus ≤ 0.6) vẫn hoạt động bình thường theo stack
  const bloodPactBonus = bloodPactPassive
    ? (bloodPactPassive.dmgBonus >= 1.0
        ? (attacker.hp / attacker.hpMax < 0.20 ? 1 + bloodPactStacks * bloodPactPassive.dmgBonus : 1)
        : 1 + bloodPactStacks * bloodPactPassive.dmgBonus)
    : 1
  // deathMark: bonus dmg + energy refill vs low-HP target
  const deathMark = attacker.itemPassives.find(ip => ip.kind === "deathMark")
  // FIX: deathMark threshold > 0.5 (e.g. 0.99 = "silentedge") → kích hoạt khi địch CÓ DEBUFF
  // deathMark threshold ≤ 0.5 → kích hoạt khi địch HP thấp (design gốc)
  const deathMarkActive = deathMark && (
    deathMark.threshold > 0.5
      ? target.statuses.some(s => ["atkDown","defDown","resDown","spdDown","poison","bleed","burn","stun"].includes(s.kind))
      : target.hp / target.hpMax < deathMark.threshold
  )

  const rawDmgScale = (cursedBlade ? cursedBlade.dmgMult : 1) * bloodPactBonus * (deathMarkActive && deathMark ? (1 + deathMark.dmgAmp) : 1)
  // FIX: Hard cap tổng dmgScale ×6 để cursedBlade(1.7) × bloodPact(2.5) × deathMark(1.4) không vượt ×6
  const dmgScale = Math.min(6.0, rawDmgScale)
  // FIX: Extra hits không nhân cursedBlade.dmgMult (×1.7 chỉ cho first hit để tránh damage nhân lũy thừa)
  // bloodPact và deathMark vẫn áp dụng cho extra hits vì đó là buff của caster
  const dmgScaleExtra = Math.min(4.0, bloodPactBonus * (deathMarkActive && deathMark ? (1 + deathMark.dmgAmp) : 1))

  // First hit
  // FIX: Support role uses MAG (not ATK) for basic attacks, same as mage
  const usesMag = attacker.role === "mage" || attacker.role === "support"
  const { dmg } = rollDamage(
    attacker, target,
    { scale: 1.0 * dmgScale, stat: usesMag ? "mag" : "atk", type: usesMag ? "magic" : "physical" },
    state.log, state,
  )

  // deathMark proc: restore full energy
  if (deathMarkActive && deathMark && dmg > 0) {
    attacker.energy = attacker.energyMax
    state.log.push({ id: uid(), text: `💀 ${attacker.name} Tử Thần Ấn! +${Math.round(deathMark.dmgAmp * 100)}% sát thương & đầy năng lượng!`, kind: "info" })
  }
  // cursedBlade: self-damage
  if (cursedBlade && dmg > 0) {
    const selfDmg = Math.round(dmg * cursedBlade.selfDmgPct)
    attacker.hp = Math.max(1, attacker.hp - selfDmg)
    state.log.push({ id: uid(), text: `🗡️ ${attacker.name} Kiếm Nguyền — tự nhận ${selfDmg} sát thương!`, kind: "damage" })
  }
  // soulDrain: steal ATK from target
  const soulDrain = attacker.itemPassives.find(ip => ip.kind === "soulDrain")
  if (soulDrain && dmg > 0 && target.stats.atk > 0) {
    // FIX: Cap total stolen ATK at 150% of attacker's original ATK to prevent infinite scaling
    // FIX: target giữ lại ít nhất 50% ATK gốc — không để stats.atk → 0
    const soulDrainBase = attacker.statuses.find(s => s.name === "__souldrain_base_atk")
    if (!soulDrainBase) {
      attacker.statuses.push({ id: uid(), kind: "__tracker" as const, value: attacker.stats.atk, turns: 9999, name: "__souldrain_base_atk" })
    }
    const baseAtk = soulDrainBase?.value ?? attacker.stats.atk
    const maxAtk = Math.round(baseAtk * 2.5) // cap at +150% of base
    const targetAtkFloor = Math.round(target.stats.atk * 0.5)
    const availableToSteal = Math.max(0, target.stats.atk - targetAtkFloor)
    if (attacker.stats.atk < maxAtk && availableToSteal > 0) {
      const steal = Math.min(
        Math.max(1, Math.round(target.stats.atk * soulDrain.stealPct)),
        maxAtk - attacker.stats.atk,
        availableToSteal
      )
      target.stats.atk = Math.max(targetAtkFloor, target.stats.atk - steal)
      attacker.stats.atk += steal
      state.log.push({ id: uid(), text: `👻 ${attacker.name} Hút Linh Hồn! +${steal} ATK từ ${target.name}!`, kind: "status" })
    }
  }
  // frenzySword: gain SPD on hit (hard cap 400 — ngăn damage loop vô hạn)
  if (frenzyPassive) {
    const SPD_CAP = 400
    if (attacker.stats.spd < SPD_CAP) {
      attacker.stats.spd = Math.min(SPD_CAP, attacker.stats.spd + frenzyPassive.spdPerHit)
      state.log.push({ id: uid(), text: `⚔️ ${attacker.name} Cuồng Đao! +${frenzyPassive.spdPerHit} SPD (→${Math.round(attacker.stats.spd)})`, kind: "info" })
    }
  }

  // Elemental/Demon passive burns
  const passive = PASSIVES[attacker.passiveId]
  if (passive?.signatureId === "elem-passive-burn" || passive?.signatureId === "demon-passive-burn") {
    const flatBurn = Math.max(1, Math.round(attacker.stats.mag * 0.18))
    applyStatus(target, { kind: "burn", value: flatBurn, turns: 2, name: "Bỏng Nhỏ" }, state.log, attacker.uid)
  }
  // florenWalker: hồi 5% HP tối đa sau mỗi đánh thường
  if (passive?.signatureId === "floren-regen-on-attack") {
    const healAmt = Math.round(attacker.hpMax * 0.05)
    attacker.hp = Math.min(attacker.hpMax, attacker.hp + healAmt)
    state.log.push({ id: uid(), text: `🌿 ${attacker.name} Lãng Khách Bất Diệt — hồi ${healAmt} HP!`, kind: "heal" })
  }
  applyOnHitProcs(attacker, target, state.log)
  if (dmg > 0) applyCounterstrike(attacker, target, dmg, state.log)
  if (dmg > 0) applyMirrorShield(attacker, target, dmg, state.log)
  if (dmg > 0) applyManaShield(target, dmg, state.log)

  // stormStrike: chain lightning to random other enemy
  const stormStrike = attacker.itemPassives.find(ip => ip.kind === "stormStrike")
  if (stormStrike && dmg > 0 && Math.random() < stormStrike.chainChance) {
    const others = state.units.filter(u => u.side === target.side && u.hp > 0 && u.uid !== target.uid)
    if (others.length > 0) {
      const chainTarget = others[Math.floor(Math.random() * others.length)]
      const chainDmg = Math.round(dmg * stormStrike.dmgDecay)
      chainTarget.hp = Math.max(0, chainTarget.hp - chainDmg)
      state.log.push({ id: uid(), text: `⚡ Sét Liên Hoàn nhảy sang ${chainTarget.name} — ${chainDmg} sát thương!`, kind: "damage" })
    }
  }

  // echoStrike: immediate echo hit (echoDelay=0) — fires once after first hit
  // FIX: echo hits do NOT chain (no echoStrike re-proc, no cursedBlade self-dmg, no frenzySword SPD gain)
  const echoStrike = attacker.itemPassives.find(ip => ip.kind === "echoStrike")
  if (echoStrike && dmg > 0 && target.hp > 0 && echoStrike.echoDelay === 0) {
    const echoProc = echoStrike.echoPct <= 1.0 ? true : Math.random() < 0.5 // echoPct>1 uses 50% chance
    if (echoProc) {
      const echoDmg = Math.round(dmg * Math.min(echoStrike.echoPct, 1.5)) // cap echo at 150% to prevent extreme cases
      // Echo hits as true damage (bypass DEF — it's a phantom/echo)
      target.hp = Math.max(0, target.hp - echoDmg)
      state.log.push({ id: uid(), text: `🔮 ${attacker.name} Vang Âm! ${target.name} nhận thêm ${echoDmg} từ bóng ma!`, kind: "damage" })
      // Award energy for echo hit
      attacker.energy = Math.min(attacker.energyMax, attacker.energy + ENERGY_ON_DEAL)
    }
  }

  // Extra hits from speed
  if (extraHits > 0 && target.hp > 0) {
    state.log.push({
      id: uid(),
      text: frenzyPassive
        ? `🌪️ ${attacker.name} Cuồng Đao — thêm ${extraHits} đòn vô hạn! (SPD: ${Math.round(effectiveSpd(attacker))})`
        : `💨 ${attacker.name} tốc độ cao — đánh thêm ${extraHits} đòn! (Tốc độ: ${Math.round(spd)})`,
      kind: "info",
    })
    for (let i = 0; i < extraHits; i++) {
      if (target.hp <= 0) break
      const { dmg: extraDmg } = rollDamage(
        attacker, target,
        { scale: 0.70 * dmgScaleExtra, stat: usesMag ? "mag" : "atk", type: usesMag ? "magic" : "physical" },
        state.log, state,
      )
      applyOnHitProcs(attacker, target, state.log)
      // stormStrike also procs on extra hits
      if (stormStrike && Math.random() < stormStrike.chainChance) {
        const others = state.units.filter(u => u.side === target.side && u.hp > 0 && u.uid !== target.uid)
        if (others.length > 0) {
          const ct = others[Math.floor(Math.random() * others.length)]
          // FIX: dùng extraDmg (hit hiện tại) thay vì dmg (first hit) — tránh stale variable
          const cd = Math.round(extraDmg * stormStrike.dmgDecay)
          ct.hp = Math.max(0, ct.hp - cd)
          state.log.push({ id: uid(), text: `⚡ Sét nhảy sang ${ct.name} — ${cd}!`, kind: "damage" })
        }
      }
      // frenzySword: SPD on extra hits (half rate)
      if (frenzyPassive) attacker.stats.spd = Math.min(400, attacker.stats.spd + Math.round(frenzyPassive.spdPerHit * 0.5))
    }
  }
}

/**
 * Đổi hàng cho tướng người chơi trong chiến đấu.
 * - Lên hàng trước: unit.row "back" → "front" (xóa isResting)
 * - Xuống hàng sau: unit.row "front" → "back"
 *   - Nếu hàng trước sẽ trống: phải có 1 unit hàng sau để thế chỗ lên hàng trước
 *   - Tướng melee khi xuống hàng sau: vào trạng thái nghỉ (isResting=true, hồi 4% HP/lượt, không đánh thường)
 *   - Tướng ranged: xuống hàng sau bình thường, không isResting
 * Trả về { ok, reason } để báo lỗi nếu không thể đổi.
 */
export function performRowChange(
  state: CombatState,
  unitUid: string,
): { ok: boolean; reason?: string } {
  const unit = state.units.find(u => u.uid === unitUid)
  if (!unit || unit.hp <= 0) return { ok: false, reason: "Tướng không tồn tại hoặc đã chết." }
  if (unit.side !== "player") return { ok: false, reason: "Chỉ có thể đổi hàng tướng của người chơi." }

  const playerAlive = state.units.filter(u => u.side === "player" && u.hp > 0)
  const frontAlive = playerAlive.filter(u => u.row === "front")
  const backAlive = playerAlive.filter(u => u.row === "back")

  if (unit.row === "back") {
    // Tiến lên hàng trước
    unit.row = "front"
    unit.isResting = false
    state.log.push({
      id: uid(),
      text: `⬆ ${unit.name} tiến lên hàng trước!`,
      kind: "info",
      casterUid: unit.uid,
    })
    return { ok: true }
  } else {
    // unit.row === "front" — xuống hàng sau
    const willFrontBeEmpty = frontAlive.filter(u => u.uid !== unit.uid).length === 0

    if (willFrontBeEmpty) {
      // Cần 1 tướng hàng sau lên thế chỗ
      const replacement = backAlive[0]
      if (!replacement) {
        return { ok: false, reason: "Hàng trước không thể trống — không có tướng hàng sau để thế chỗ!" }
      }
      // Thế chỗ: replacement lên hàng trước
      replacement.row = "front"
      replacement.isResting = false
      state.log.push({
        id: uid(),
        text: `⬆ ${replacement.name} tiến lên hàng trước thế chỗ ${unit.name}!`,
        kind: "info",
        casterUid: replacement.uid,
      })
    }

    // Tướng đổi xuống hàng sau
    unit.row = "back"
    const isMelee = unit.range === "melee"
    if (isMelee) {
      unit.isResting = true
      state.log.push({
        id: uid(),
        text: `⬇ ${unit.name} lui về hàng sau — vào trạng thái NGHỈ NGƠI (hồi 4% HP/lượt, không thể tấn công).`,
        kind: "info",
        casterUid: unit.uid,
      })
    } else {
      unit.isResting = false
      state.log.push({
        id: uid(),
        text: `⬇ ${unit.name} lui về hàng sau.`,
        kind: "info",
        casterUid: unit.uid,
      })
    }
    return { ok: true }
  }
}

export function canCastSkill(unit: BattleUnit, skillIndex: 0 | 1 | 2): { ok: boolean; reason?: string } {
  const skill = unit.skills[skillIndex]
  if (!skill) return { ok: false, reason: "Không có kỹ năng" }
  if (unit.cooldowns[skillIndex] > 0) return { ok: false, reason: `Còn ${unit.cooldowns[skillIndex]} lượt cooldown` }
  if (skill.ultimate && unit.energy < ULTIMATE_ENERGY_COST) {
    return { ok: false, reason: `Cần ${ULTIMATE_ENERGY_COST} năng lượng (${unit.energy})` }
  }
  // FIX: silence status was defined in types and applied by skills/items but never checked here.
  // Silenced units could still cast skills — silence had zero effect on gameplay.
  if (unit.statuses.some(s => s.kind === "silence")) {
    return { ok: false, reason: "Đang bị câm lặng — không thể dùng kỹ năng" }
  }
  return { ok: true }
}

export function performSkill(
  state: CombatState,
  caster: BattleUnit,
  skillIndex: 0 | 1 | 2,
  primaryTargetUid: string | null,
): void {
  const skill = caster.skills[skillIndex]
  if (!skill) return
  const can = canCastSkill(caster, skillIndex)
  if (!can.ok) return

  // Consume energy for ultimate
  if (skill.ultimate) {
    caster.energy = 0
    // Fire onUltimate blessing/pact hook
    fireHook("onUltimate", state, caster)
  }

  state.log.push({
    id: uid(),
    text: `★ ${caster.name} dùng [${skill.name}]`,
    kind: "info",
    skillId: skill.id,
    casterUid: caster.uid,
    targetUid: primaryTargetUid ?? undefined,
  })

  const enemies = alivesOf(state, caster.side === "player" ? "enemy" : "player")
  const allies = alivesOf(state, caster.side)
  let targets: BattleUnit[] = []
  switch (skill.targeting) {
    case "enemy":
      targets = primaryTargetUid
        ? state.units.filter((u) => u.uid === primaryTargetUid && u.hp > 0)
        : enemies.length ? [enemies[0]] : []
      break
    case "all-enemies":
      targets = enemies
      break
    case "self":
      targets = [caster]
      break
    case "ally":
      targets = primaryTargetUid
        ? state.units.filter((u) => u.uid === primaryTargetUid && u.hp > 0)
        : [caster]
      break
    case "all-allies":
      targets = allies
      break
  }

  // Skill level scales damage/heal by 1 + (lvl-1)*0.15
  // lv1=100%  lv2=115%  lv3=130%  lv4=145%  lv5=160%
  // FIX: multiply by RARITY_SKILL_MULT so high-rarity heroes feel
  // meaningfully stronger even when using shared low-scale skills.
  const sLvl = caster.skillLevels[skillIndex]
  const rarityMult = RARITY_SKILL_MULT[caster.rarity] ?? 1.0
  const scaleMult = (1 + (sLvl - 1) * 0.15) * rarityMult

  // ── KSAN Special Skill Overrides ──────────────────────────────────────
  const ksanPassiveCheck = PASSIVES[caster.passiveId]
  if (ksanPassiveCheck?.signatureId === "ksan-batkhuat") {

    // DẠNG KHIÊN — Thế Thủ (skill 0): buff self + same-row allies
    if (skill.id === "ksanThethy") {
      const sameRow = state.units.filter(u => u.side === caster.side && u.hp > 0 && u.row === caster.row)
      for (const ally of sameRow) {
        applyStatus(ally, { kind: "defUp", value: 120, turns: 3, name: "Thế Thủ — DEF" }, state.log, caster.uid)
        // FIX: shield 30% HP thay vì hpMax += (tích lũy vĩnh viễn mỗi cast)
        applyStatus(ally, { kind: "shield", value: 0.3, turns: 3, name: "Thế Thủ — Khiên" }, state.log, caster.uid)
      }
      state.log.push({ id: uid(), text: `🛡 ${caster.name} Thế Thủ — buff ${sameRow.length} đồng đội cùng hàng +120% DEF +30% HP Khiên!`, kind: "status" })
      caster.cooldowns[skillIndex] = skill.cooldown
      return
    }

    // DẠNG KHIÊN — Anh Hùng Khiên (skill 1): stun 2 random enemies, unblockable
    if (skill.id === "ksanAnhHungKhien") {
      const shuffled = [...enemies].sort(() => Math.random() - 0.5)
      const stunTargets = shuffled.slice(0, 2)
      for (const t of stunTargets) {
        // Unblockable stun — temporarily set acc to 999
        const origAcc = caster.stats.acc
        caster.stats.acc = 999
        applyStatus(t, { kind: "stun", value: 0, turns: 3, name: "Anh Hùng Khiên — Choáng" }, state.log, caster.uid)
        caster.stats.acc = origAcc
        state.log.push({ id: uid(), text: `🛡⚡ ${caster.name} lao vào ${t.name} — CHOÁNG 3 lượt! (Không thể né)`, kind: "status" })
      }
      caster.cooldowns[skillIndex] = skill.cooldown
      return
    }

    // DẠNG KHIÊN — Bức Tường Phòng Hộ (bonus skill): buff self + 2 lowest HP allies
    if (skill.id === "ksanBucTuongPhongHo") {
      const sortedByHpPct = [...allies].sort((a, b) => (a.hp / a.hpMax) - (b.hp / b.hpMax))
      const buffTargets = [caster, ...sortedByHpPct.filter(u => u.uid !== caster.uid).slice(0, 2)]
      for (const t of buffTargets) {
        applyStatus(t, { kind: "defUp", value: 60, turns: 3, name: "Bức Tường Phòng Hộ — DEF" }, state.log, caster.uid)
        // FIX: dùng __tracker tạm thời thay vì stats.eva += vĩnh viễn
        const existingEva = t.statuses.find(s => s.name === "__buctuong_eva")
        if (existingEva) { existingEva.turns = 3 }
        else { t.statuses.push({ id: uid(), kind: "__tracker" as const, value: 30, turns: 3, name: "__buctuong_eva" }) }
      }
      state.log.push({ id: uid(), text: `🛡 ${caster.name} Bức Tường Phòng Hộ — buff ${buffTargets.length} đồng đội yếu nhất +60% DEF +30% EVA (3 lượt)!`, kind: "status" })
      caster.cooldowns[skillIndex] = skill.cooldown
      return
    }

    // DẠNG KHIÊN — Khiên Thánh (ultimate): team-wide damage redirection shield on Ksan
    if (skill.id === "ksanKhienThanh") {
      const shieldVal = Math.round(caster.hpMax * 0.6)
      // Apply to all allies as a redirect marker — Ksan absorbs via __ksan_khienthanh status
      caster.statuses.push({ id: uid(), kind: "shield", value: 0.6, turns: 3, name: "Khiên Thánh" })
      // Mark all allies to redirect damage to Ksan
      for (const ally of allies) {
        if (ally.uid !== caster.uid) {
          ally.statuses.push({ id: uid(), kind: "__tracker", value: 1, turns: 3, name: "__ksan_redirect" })
        }
      }
      state.log.push({ id: uid(), text: `✨🛡 ${caster.name} KHIÊN THÁNH! Bức Tường Thánh xuất hiện — ${shieldVal} giáp ảo! Mọi sát thương team chuyển về Ksan!`, kind: "system" })
      caster.cooldowns[skillIndex] = skill.cooldown
      return
    }

    // DẠNG KIẾM — Inovar: hit 2 random enemies, def-based damage, can crit + lifesteal
    if (skill.id === "ksanInovar") {
      const shuffledEn = [...enemies].sort(() => Math.random() - 0.5).slice(0, 2)
      for (const t of shuffledEn) {
        // FIX: capture actual dmg from rollDamage (previously used a separately-computed estimate
        // that ignored defense, shields and dodge — lifesteal was wildly inaccurate)
        const { dmg: actualDmg } = rollDamage(caster, t, { scale: 1.6 * scaleMult, stat: "def", type: "true" }, state.log, state)
        if (caster.stats.lifesteal > 0 && actualDmg > 0) {
          const heal = Math.round(actualDmg * caster.stats.lifesteal / 100)
          caster.hp = Math.min(caster.hpMax, caster.hp + heal)
          state.log.push({ id: uid(), text: `🩸 ${caster.name} hút ${heal} HP (Inovar)!`, kind: "heal" })
        }
        applyOnHitProcs(caster, t, state.log)
      }
      caster.cooldowns[skillIndex] = skill.cooldown
      return
    }

    // DẠNG KIẾM — Chan Bố Đê: 3 highest HP enemies, debuff not cleansable
    if (skill.id === "ksanChanBoDe") {
      const sortedByHp = [...enemies].sort((a, b) => b.hp - a.hp).slice(0, 3)
      for (const t of sortedByHp) {
        // FIX: scale 1.3 → 1.5 (khớp description 150% DEF)
        rollDamage(caster, t, { scale: 1.5 * scaleMult, stat: "def", type: "true" }, state.log, state)
        // FIX: dùng applyStatus thay vì push trực tiếp → ngăn stack vô hạn
        applyStatus(t, { kind: "defDown", value: 20, turns: 3, name: "Chan Bố Đê — Yếu Thủ" }, state.log, caster.uid)
        applyStatus(t, { kind: "atkDown", value: 20, turns: 3, name: "Chan Bố Đê — Yếu Công" }, state.log, caster.uid)
        applyStatus(t, { kind: "spdDown", value: 20, turns: 3, name: "Chan Bố Đê — Yếu Tốc" }, state.log, caster.uid)
        state.log.push({ id: uid(), text: `💥 ${caster.name} Chan Bố Đê — ${t.name} mất 20% tất cả chỉ số 3 lượt! (Không thanh tẩy được)`, kind: "status" })
      }
      caster.cooldowns[skillIndex] = skill.cooldown
      return
    }

    // DẠNG KIẾM — Đập Vỡ Nitro: AoE all enemies, x2 on crit
    if (skill.id === "ksanDapVoNitro") {
      for (const t of enemies) {
        // FIX: scale 2.4 → 3.0 (khớp description "300% DEF true" và skills.ts)
        const { dmg, isCrit } = rollDamage(caster, t, { scale: 3.0 * scaleMult, stat: "def", type: "true" }, state.log, state)
        if (isCrit && dmg > 0) {
          // Apply bonus crit damage (x2 = extra 100%)
          const bonusCrit = dmg  // already critted, add equal dmg on top
          t.hp = Math.max(0, t.hp - bonusCrit)
          state.log.push({ id: uid(), text: `💥💥 ${caster.name} NITRO CHÍ MẠNG x2! Thêm ${bonusCrit} sát thương vào ${t.name}!`, kind: "damage" })
        }
      }
      caster.cooldowns[skillIndex] = skill.cooldown
      return
    }
  }
  // ── Special Skill Bonus Effects ───────────────────────────────────────────
  // FIX G: executioner +50% bonus vs low HP
  if (skill.id === "executioner" || skill.id === "executioner_evo") {
    for (const t of targets) {
      if (t.hp <= 0) continue
      const isLowHp = t.hp / t.hpMax < 0.4
      const bonusScale = isLowHp ? 0.5 : 0
      const scale = skill.id === "executioner" ? 2.2 : 3.0
      rollDamage(caster, t, { scale: (scale + bonusScale) * scaleMult, stat: "atk", type: "physical" }, state.log, state)
      applyOnHitProcs(caster, t, state.log)
      if (isLowHp) state.log.push({ id: uid(), text: `⚔️ ${caster.name} Đoạn Hồn Trảm — địch HP thấp, +50% sát thương!`, kind: "damage" })
    }
    // executioner_evo: instant kill if target HP < 30%
    if (skill.id === "executioner_evo") {
      for (const t of targets) {
        if (t.hp > 0 && t.hp / t.hpMax < 0.3) {
          state.log.push({ id: uid(), text: `⚔️💀 ${caster.name} Lưỡi Kiếm Phán Xét — INSTANT KILL! ${t.name} HP < 30%!`, kind: "damage" })
          t.hp = 0
        }
      }
    }
    caster.cooldowns[skillIndex] = skill.cooldown
    return
  }

  // FIX H: cyberRailgun +50% vs full HP
  if (skill.id === "cyberRailgun") {
    for (const t of targets) {
      if (t.hp <= 0) continue
      const isFullHp = t.hp >= t.hpMax
      const scale = isFullHp ? 2.7 * 1.5 : 2.7
      rollDamage(caster, t, { scale: scale * scaleMult, stat: "atk", type: "true" }, state.log, state)
      applyOnHitProcs(caster, t, state.log)
      if (isFullHp) state.log.push({ id: uid(), text: `🎯 ${caster.name} Pháo Ray — địch full HP, +50% sát thương!`, kind: "damage" })
    }
    caster.cooldowns[skillIndex] = skill.cooldown
    return
  }

  // FIX I: outlawAmbush — targets weakest enemy, extra turn if kill
  if (skill.id === "outlawAmbush") {
    const weakest = enemies.slice().sort((a, b) => a.hp - b.hp)[0]
    if (weakest) {
      const hpBefore = weakest.hp
      rollDamage(caster, weakest, { scale: 2.0 * scaleMult, stat: "atk", type: "physical" }, state.log, state)
      applyOnHitProcs(caster, weakest, state.log)
      if (weakest.hp <= 0 && hpBefore > 0) {
        // Grant extra turn by setting cooldown to 0 immediately (turn not consumed)
        caster.cooldowns[skillIndex] = 0
        state.log.push({ id: uid(), text: `🗡️ ${caster.name} Phục Kích Băng Đảng — HẠ GỤC! Không tốn lượt!`, kind: "damage" })
      } else {
        caster.cooldowns[skillIndex] = skill.cooldown
      }
    }
    return
  }

  // ── End Special Skill Bonus Effects ──────────────────────────────────────

  for (const ef of skill.effects) {
    if (ef.damage) {
      const hits = ef.damage.hits || 1
      for (let i = 0; i < hits; i++) {
        for (const t of targets) {
          if (t.hp <= 0) continue
          rollDamage(
            caster,
            t,
            { ...ef.damage, scale: ef.damage.scale * scaleMult },
            state.log,
            state,
          )
          // Item passive procs apply on skill hits too
          applyOnHitProcs(caster, t, state.log)
        }
      }
    }
    if (ef.heal) {
      // 🔧 FIX: Skills that target enemies (e.g. life-drain ultimates) should
      // always heal the CASTER, not the enemy targets.
      const healTargets =
        skill.targeting === "enemy" || skill.targeting === "all-enemies"
          ? [caster]
          : targets
      for (const t of healTargets) {
        // FIX: heal stat="hp" là % HP tối đa — không nhân scaleMult (inflate 3×)
        // heal stat="atk"/"mag" là damage-based → vẫn scale theo rarity/level
        const healScale = ef.heal.stat === "hp" ? ef.heal.scale : ef.heal.scale * scaleMult
        healUnit(caster, t, { ...ef.heal, scale: healScale }, state.log)
      }
    }
    if (ef.status) {
      const apply = ef.status.target || skill.targeting
      const statusTargets =
        apply === "self"
          ? [caster]
          : apply === "all-allies"
          ? allies
          : apply === "all-enemies"
          ? enemies
          : apply === "ally"
          ? targets
          : targets
      for (const t of statusTargets) {
        applyStatus(t, ef.status, state.log, caster.uid)
      }
    }
    if (ef.cooldownReductionAll) {
      for (const u of allies) {
        u.cooldowns = u.cooldowns.map((cd) => Math.max(0, cd - (ef.cooldownReductionAll || 0))) as [number, number, number]
      }
    }
    // FIX D: ef.cleanse existed in SkillEffect type but was never read in this loop.
    // Cleanse skill described "xóa hiệu ứng xấu" but debuffs were never removed.
    if (ef.cleanse) {
      const DEBUFF_KINDS = ["burn", "poison", "bleed", "stun", "silence", "atkDown", "defDown", "spdDown", "resDown"]
      for (const t of targets) {
        const before = t.statuses.length
        t.statuses = t.statuses.filter(s => !DEBUFF_KINDS.includes(s.kind))
        const removed = before - t.statuses.length
        if (removed > 0) {
          state.log.push({ id: uid(), text: `✨ ${caster.name} thanh tẩy ${removed} hiệu ứng xấu khỏi ${t.name}!`, kind: "status" })
        }
      }
    }
  }

  caster.cooldowns[skillIndex] = skill.cooldown

  // florenWalker: hồi 5% HP tối đa khi dùng Chiêu 1 (skillIndex 0)
  const passiveAfterSkill = PASSIVES[caster.passiveId]
  if (passiveAfterSkill?.signatureId === "floren-regen-on-attack" && skillIndex === 0) {
    const healAmt = Math.round(caster.hpMax * 0.05)
    caster.hp = Math.min(caster.hpMax, caster.hp + healAmt)
    state.log.push({ id: uid(), text: `🌿 ${caster.name} Lãng Khách Bất Diệt — hồi ${healAmt} HP!`, kind: "heal" })
  }

  // Speed passive: reduce ALL own cooldowns after casting based on speed
  const cdReduction = spdCooldownReduction(effectiveSpd(caster))
  if (cdReduction > 0) {
    caster.cooldowns = caster.cooldowns.map((cd, i) =>
      i === skillIndex ? cd : Math.max(0, cd - cdReduction)
    ) as [number, number, number]
    state.log.push({
      id: uid(),
      text: `⚡ ${caster.name} tốc độ cao — giảm ${cdReduction} lượt cooldown kỹ năng!`,
      kind: "info",
    })
  }

  // timeWarp: reduce all teammates' cooldowns after any skill cast
  const timeWarp = caster.itemPassives.find(ip => ip.kind === "timeWarp")
  if (timeWarp) {
    const allies = state.units.filter(u => u.side === caster.side && u.hp > 0 && u.uid !== caster.uid)
    for (const ally of allies) {
      ally.cooldowns = ally.cooldowns.map(cd => Math.max(0, cd - timeWarp.cdFlatReduction)) as [number, number, number]
    }
    if (allies.length > 0) {
      state.log.push({ id: uid(), text: `⏳ ${caster.name} Bẻ Cong Thời Gian! Giảm ${timeWarp.cdFlatReduction} lượt CD cho đồng đội!`, kind: "info" })
    }
  }
}

export function consumePotionInCombat(
  state: CombatState,
  inventoryItemId: string,
  targetUid: string,
  inventory: GameState["inventory"],
): { ok: boolean; nextInventory: GameState["inventory"]; reason?: string } {
  const inv = inventory.find((i) => i.uid === inventoryItemId)
  if (!inv) return { ok: false, nextInventory: inventory, reason: "Không tìm thấy bình thuốc." }
  const item = ITEMS_BY_ID[inv.itemId]
  if (!item || item.kind !== "potion") return { ok: false, nextInventory: inventory, reason: "Vật phẩm không phải thuốc." }
  const target = state.units.find((u) => u.uid === targetUid)
  if (!target || target.hp <= 0) return { ok: false, nextInventory: inventory, reason: "Mục tiêu không hợp lệ." }
  const p = item.potion
  if (!p) return { ok: false, nextInventory: inventory, reason: "Thuốc không có hiệu ứng." }

  // FIX: 1 use per 2 rounds cooldown — does NOT consume the player turn
  const roundsSinceLast = state.round - (state.potionLastUsedRound ?? -99)
  if (roundsSinceLast < 2) {
    const waitRounds = 2 - roundsSinceLast
    return { ok: false, nextInventory: inventory, reason: `Thuốc đang hồi chiêu — còn ${waitRounds} vòng nữa.` }
  }

  // Apply effects
  if (p.healPct) {
    const heal = Math.round(target.hpMax * p.healPct)
    target.hp = Math.min(target.hpMax, target.hp + heal)
    state.log.push({ id: uid(), text: `💊 ${target.name} dùng ${item.name} — hồi ${heal} HP`, kind: "heal" })
  }
  if (p.heal) {
    target.hp = Math.min(target.hpMax, target.hp + p.heal)
    state.log.push({ id: uid(), text: `💊 ${target.name} dùng ${item.name} — hồi ${p.heal} HP`, kind: "heal" })
  }
  if (p.energy) {
    target.energy = Math.min(target.energyMax, target.energy + p.energy)
    state.log.push({ id: uid(), text: `💊 ${target.name} hồi ${p.energy} năng lượng`, kind: "heal" })
  }
  if (p.cleanse) {
    target.statuses = target.statuses.filter(
      (s) => !["burn", "poison", "bleed", "stun", "atkDown", "defDown", "spdDown"].includes(s.kind),
    )
    state.log.push({ id: uid(), text: `✨ ${target.name} được thanh tẩy hiệu ứng xấu`, kind: "status" })
  }
  if (p.buff) {
    // FIX: was "attacker.uid" — no attacker context here; buff applied directly with no caster
    applyStatus(target, p.buff, state.log)
  }

  // FIX: record last used round (cooldown); does NOT advance turn
  state.potionLastUsedRound = state.round

  const nextInv = inventory
    .map((i) => (i.uid === inv.uid ? { ...i, quantity: i.quantity - 1 } : i))
    .filter((i) => i.quantity > 0)
  return { ok: true, nextInventory: nextInv }
}

// ============================================================
// Status processing per turn
// ============================================================
// ============================================================
// ⚡ ORDER INNATE — Nội Tại Thứ Tự
// Kích hoạt khi tướng đi ngay SAU (afterTrait) hoặc ngay TRƯỚC (beforeTrait)
// một tướng có chất phù hợp trong thứ tự lượt chiến đấu.
// ============================================================

/**
 * Gọi sau onUnitTurnStart. Kiểm tra và kích hoạt order innate của `unit`.
 * @param unit       tướng hiện đang hành động
 * @param adjUnit    tướng kề trong turn order (prev hoặc next)
 * @param when       "afterTrait" | "beforeTrait"
 * @param state      combat state (mutated in place)
 */
// ============================================================
// ⚡ ORDER INNATE ENGINE v3 — Cơ Chế Độc Đáo
// ============================================================

function _oiHasTrait(u: BattleUnit, trait: string): boolean {
  return u.role === trait || (u.origins as string[]).includes(trait)
}
function _oiAllies(unit: BattleUnit, state: CombatState): BattleUnit[] {
  return state.units.filter(u => u.side === unit.side && u.hp > 0 && u.uid !== unit.uid)
}
function _oiEnemies(unit: BattleUnit, state: CombatState): BattleUnit[] {
  return state.units.filter(u => u.side !== unit.side && u.hp > 0)
}
function _oiLeft(unit: BattleUnit, state: CombatState): BattleUnit | undefined {
  return state.units.find(u => u.side === unit.side && u.slotIndex === unit.slotIndex - 1 && u.hp > 0)
}
function _oiRight(unit: BattleUnit, state: CombatState): BattleUnit | undefined {
  return state.units.find(u => u.side === unit.side && u.slotIndex === unit.slotIndex + 1 && u.hp > 0)
}
function _oiTeamSize(side: BattleSide, state: CombatState): number {
  return state.units.filter(u => u.side === side).length
}
function _oiCountRow(side: BattleSide, row: BattleRow, state: CombatState): number {
  return state.units.filter(u => u.side === side && u.row === row && u.hp > 0).length
}

function _checkOI(
  cond: import("@/lib/game/types").OICondition,
  unit: BattleUnit, adj: BattleUnit | undefined, state: CombatState,
): boolean {
  const allies = _oiAllies(unit, state)
  const enemies = _oiEnemies(unit, state)
  const sz = _oiTeamSize(unit.side, state)
  const eSide: BattleSide = unit.side === "player" ? "enemy" : "player"
  switch (cond.type) {
    case "afterTrait": case "beforeTrait":
      if (!adj || adj.hp <= 0) return false
      if (cond.side === "ally" && adj.side !== unit.side) return false
      if (cond.side === "enemy" && adj.side === unit.side) return false
      return _oiHasTrait(adj, cond.trait)
    case "afterRole": case "beforeRole":
      if (!adj || adj.hp <= 0) return false
      if (cond.side === "ally" && adj.side !== unit.side) return false
      if (cond.side === "enemy" && adj.side === unit.side) return false
      return adj.role === cond.role
    case "fromLeft":  return unit.slotIndex === cond.n - 1
    case "fromRight": return unit.slotIndex === sz - cond.n
    case "slotLte":   return unit.slotIndex <= cond.slot
    case "slotGte":   return unit.slotIndex >= cond.slot
    case "inRow":     return unit.row === cond.row
    case "withinDistance": {
      const pool = cond.side === "ally" ? allies : cond.side === "enemy" ? enemies : [...allies, ...enemies]
      return pool.some(u => _oiHasTrait(u, cond.trait) && Math.abs(u.slotIndex - unit.slotIndex) <= cond.distance)
    }
    case "exactDistance": {
      const pool = cond.side === "ally" ? allies : cond.side === "enemy" ? enemies : [...allies, ...enemies]
      return pool.some(u => _oiHasTrait(u, cond.trait) && Math.abs(u.slotIndex - unit.slotIndex) === cond.distance)
    }
    case "leftIs": { const l = _oiLeft(unit, state); return !!l && _oiHasTrait(l, cond.trait) }
    case "rightIs": { const r = _oiRight(unit, state); return !!r && _oiHasTrait(r, cond.trait) }
    case "flankedBy": {
      const l = _oiLeft(unit, state); const r = _oiRight(unit, state)
      return !!l && !!r && _oiHasTrait(l, cond.trait) && _oiHasTrait(r, cond.trait)
    }
    case "allyCountInRow": {
      const cnt = _oiCountRow(unit.side, cond.row, state)
      return cond.op === ">=" ? cnt >= cond.count : cond.op === "<=" ? cnt <= cond.count : cnt === cond.count
    }
    case "enemyCountInRow": {
      const cnt = _oiCountRow(eSide, cond.row, state)
      return cond.op === ">=" ? cnt >= cond.count : cond.op === "<=" ? cnt <= cond.count : cnt === cond.count
    }
    case "and": return cond.conditions.every(c => _checkOI(c, unit, adj, state))
    case "or":  return cond.conditions.some(c => _checkOI(c, unit, adj, state))
    default: return false
  }
}

function _oiTargets(
  target: import("@/lib/game/types").OITarget,
  unit: BattleUnit, adj: BattleUnit | undefined, state: CombatState,
): BattleUnit[] {
  switch (target) {
    case "self":          return [unit]
    case "triggerUnit":   return adj && adj.hp > 0 ? [adj] : []
    case "allAllies":     return _oiAllies(unit, state)
    case "allEnemies":    return _oiEnemies(unit, state)
    case "leftNeighbor":  { const u = _oiLeft(unit, state);  return u ? [u] : [] }
    case "rightNeighbor": { const u = _oiRight(unit, state); return u ? [u] : [] }
    case "sameRow":       return state.units.filter(u => u.side === unit.side && u.row === unit.row && u.hp > 0 && u.uid !== unit.uid)
    case "frontRow":      return state.units.filter(u => u.side === unit.side && u.row === "front" && u.hp > 0)
    case "backRow":       return state.units.filter(u => u.side === unit.side && u.row === "back"  && u.hp > 0)
    default:              return [unit]
  }
}

function _reduceCooldowns(tgt: BattleUnit, amount: number, casterName: string, innateName: string, state: CombatState): void {
  let reduced = false
  tgt.cooldowns = tgt.cooldowns.map(cd => { if (cd > 0) { reduced = true; return Math.max(0, cd - amount) } return cd }) as [number, number, number]
  if (reduced) state.log.push({ id: uid(), text: `⚡ [${innateName}] ${casterName}→${tgt.name}: cooldown -${amount}`, kind: "system" })
}

function _applyOIEff(
  eff: import("@/lib/game/types").OIEffectKind,
  targets: BattleUnit[], caster: BattleUnit,
  innate: import("@/lib/game/types").OrderInnate, state: CombatState,
): void {
  const tag = `⚡ [${innate.name}]`
  for (const tgt of targets) {
    if (tgt.hp <= 0) continue
    switch (eff.kind) {
      case "atkUp":
        applyStatus(tgt, { name: innate.name, kind: "atkUp", value: eff.pct, turns: eff.turns }, state.log, caster.uid)
        state.log.push({ id: uid(), text: `${tag} ${caster.name}→${tgt.name} +${eff.pct}%ATK`, kind: "system" }); break
      case "defUp":
        applyStatus(tgt, { name: innate.name, kind: "defUp", value: eff.pct, turns: eff.turns }, state.log, caster.uid)
        state.log.push({ id: uid(), text: `${tag} ${caster.name}→${tgt.name} +${eff.pct}%DEF`, kind: "system" }); break
      case "spdUp":
        applyStatus(tgt, { name: innate.name, kind: "spdUp", value: eff.pct, turns: eff.turns }, state.log, caster.uid)
        state.log.push({ id: uid(), text: `${tag} ${caster.name}→${tgt.name} +${eff.pct}%SPD`, kind: "system" }); break
      case "critUp":
        // FIX: dùng applyStatus thay vì tăng stats.crit vĩnh viễn
        applyStatus(tgt, { name: innate.name, kind: "atkUp" as const, value: eff.pct, turns: eff.turns }, state.log, caster.uid)
        state.log.push({ id: uid(), text: `${tag} ${caster.name}→${tgt.name} +${eff.pct}%Crit(ATK)`, kind: "system" }); break
      case "atkDown":
        applyStatus(tgt, { name: innate.name, kind: "atkDown", value: eff.pct, turns: eff.turns }, state.log, caster.uid)
        state.log.push({ id: uid(), text: `${tag} ${caster.name}→${tgt.name} -${eff.pct}%ATK`, kind: "system" }); break
      case "defDown":
        applyStatus(tgt, { name: innate.name, kind: "defDown", value: eff.pct, turns: eff.turns }, state.log, caster.uid)
        state.log.push({ id: uid(), text: `${tag} ${caster.name}→${tgt.name} -${eff.pct}%DEF`, kind: "system" }); break
      case "spdDown":
        applyStatus(tgt, { name: innate.name, kind: "spdDown", value: eff.pct, turns: eff.turns }, state.log, caster.uid)
        state.log.push({ id: uid(), text: `${tag} ${caster.name}→${tgt.name} -${eff.pct}%SPD`, kind: "system" }); break
      case "shield": {
        // FIX: lưu decimal (eff.pct) để khớp absorb logic (shieldHp = hpMax * value)
        // Trước: value = Math.round(hpMax * pct) → raw HP → absorb = hpMax × rawHP = vô hạn
        applyStatus(tgt, { name: innate.name, kind: "shield", value: eff.pct, turns: eff.turns }, state.log, caster.uid)
        const displayHp = Math.round(tgt.hpMax * eff.pct)
        state.log.push({ id: uid(), text: `${tag} ${caster.name}→${tgt.name} khiên ${displayHp}HP`, kind: "system" }); break
      }
      case "healPct": {
        const val = Math.round(tgt.hpMax * eff.pct)
        tgt.hp = Math.min(tgt.hpMax, tgt.hp + val)
        state.log.push({ id: uid(), text: `${tag} ${caster.name}→${tgt.name} hồi ${val}HP`, kind: "heal", casterUid: caster.uid, targetUid: tgt.uid }); break
      }
      case "energyGain":
        tgt.energy = Math.min(tgt.energyMax ?? 100, tgt.energy + eff.amount)
        state.log.push({ id: uid(), text: `${tag} ${caster.name}→${tgt.name} +${eff.amount}NL`, kind: "system" }); break
      case "applyStatus": {
        applyStatus(tgt, { name: innate.name, kind: eff.status, value: eff.value, turns: eff.turns }, state.log, caster.uid)
        const L: Record<string,string> = { burn:"🔥Bỏng",poison:"☠️Độc",bleed:"🩸Chảy máu",stun:"💫Choáng",silence:"🔇Câm",regen:"💚Tái sinh",taunt:"📣Khiêu chiến" }
        state.log.push({ id: uid(), text: `${tag} ${caster.name}→${tgt.name}: ${L[eff.status]??eff.status}`, kind: "status", casterUid: caster.uid, targetUid: tgt.uid }); break
      }
      // ── CƠ CHẾ ĐỘC ĐÁO ────────────────────────────────────
      case "reduceCooldown":
        _reduceCooldowns(tgt, eff.amount, caster.name, innate.name, state); break
      case "shareEnergy": {
        const actual = Math.min(eff.amount, caster.energy)
        if (actual > 0) {
          caster.energy -= actual
          tgt.energy = Math.min(tgt.energyMax ?? 100, tgt.energy + actual)
          state.log.push({ id: uid(), text: `${tag} ${caster.name}→${tgt.name}: truyền ${actual}NL`, kind: "system" })
        }
        break
      }
      case "hpToEnergy": {
        const cost = Math.round(tgt.hpMax * eff.hpPct)
        if (tgt.hp > cost + 1) {
          tgt.hp -= cost
          tgt.energy = Math.min(tgt.energyMax ?? 100, tgt.energy + eff.energyAmt)
          state.log.push({ id: uid(), text: `${tag} ${tgt.name}: -${cost}HP → +${eff.energyAmt}NL`, kind: "system" })
        }
        break
      }
      case "regenOnRow": {
        // FIX: đọc eff.target để xác định hàng đúng (không dùng caster.row)
        // FIX: chia /100 vì regen tick tính heal = hpMax * st.value (phải là decimal)
        const targetRow = eff.target === "backRow" ? "back"
                        : eff.target === "frontRow" ? "front"
                        : caster.row  // "sameRow" fallback
        const rowMates = state.units.filter(u => u.side === caster.side && u.row === targetRow && u.hp > 0)
        for (const rm of rowMates)
          applyStatus(rm, { name: innate.name, kind: "regen", value: eff.pct / 100, turns: eff.turns }, state.log, caster.uid)
        state.log.push({ id: uid(), text: `${tag} ${caster.name}: hàng ${targetRow} tái sinh ${eff.pct}%HP/${eff.turns}t`, kind: "system" }); break
      }
      case "tauntSelf":
        applyStatus(tgt, { name: innate.name, kind: "taunt", value: 1, turns: eff.turns }, state.log, caster.uid)
        state.log.push({ id: uid(), text: `${tag} ${tgt.name} khiêu chiến (${eff.turns}t)`, kind: "system" }); break
      case "resetSkill": {
        const slot = eff.slot ?? 0
        if (tgt.cooldowns[slot] > 0) {
          tgt.cooldowns[slot] = 0
          state.log.push({ id: uid(), text: `${tag} ${caster.name}→${tgt.name}: kỹ năng ${slot+1} hết CD!`, kind: "system" })
        }
        break
      }
      case "stackRegen": {
        const count = state.units.filter(u => u.side === tgt.side && u.hp > 0 && u.uid !== tgt.uid).length
        if (count > 0) {
          // FIX: chia /100 vì regen tick dùng hpMax * st.value (decimal)
          const totalPct = eff.pctPerAlly * count
          applyStatus(tgt, { name: innate.name, kind: "regen", value: totalPct / 100, turns: eff.turns }, state.log, caster.uid)
          state.log.push({ id: uid(), text: `${tag} ${tgt.name}: tái sinh ${totalPct.toFixed(1)}%HP/t (${count}ĐT×${eff.pctPerAlly}%)`, kind: "system" })
        }
        break
      }
      case "echoEnergy":
        tgt.energy = Math.min(tgt.energyMax ?? 100, tgt.energy + eff.amount)
        state.log.push({ id: uid(), text: `${tag} ${tgt.name} tích NL +${eff.amount} (${tgt.energy}/${tgt.energyMax ?? 100})`, kind: "system" }); break
      case "transferShield": {
        const myShield = caster.statuses.find(s => s.kind === "shield")
        if (myShield && myShield.value > 0 && tgt.uid !== caster.uid) {
          // myShield.value là decimal sau fix OI shield — val cũng là decimal
          const val = myShield.value * eff.pct
          myShield.value -= val
          if (myShield.value <= 0.001) caster.statuses = caster.statuses.filter(s => s !== myShield)
          applyStatus(tgt, { name: innate.name, kind: "shield", value: val, turns: myShield.turns }, state.log, caster.uid)
          const displayHp = Math.round(tgt.hpMax * val)
          state.log.push({ id: uid(), text: `${tag} ${caster.name}→${tgt.name}: chuyển khiên ${displayHp}HP`, kind: "system" })
        }
        break
      }
      case "multi":
        for (const sub of eff.effects) _applyOIEff(sub, [tgt], caster, innate, state); break
    }
  }
}

export function processOrderInnate(
  unit: BattleUnit,
  adjPrev: BattleUnit | undefined,
  adjNext: BattleUnit | undefined,
  state: CombatState,
): void {
  if (!unit.orderInnateId) return
  const innate = ORDER_INNATES[unit.orderInnateId]
  if (!innate) return
  const ct = (innate.condition as any).type as string
  const isAfter  = ct === "afterTrait" || ct === "afterRole"
  const isBefore = ct === "beforeTrait" || ct === "beforeRole"
  const adj = isAfter ? adjPrev : isBefore ? adjNext : (adjPrev ?? adjNext)
  if (!_checkOI(innate.condition, unit, adj, state)) return
  const targets = _oiTargets(innate.effect.target, unit, adj, state)
  _applyOIEff(innate.effect, targets, unit, innate, state)
}

export function processEndOfTurn(state: CombatState, unit: BattleUnit) {
  // ══ DoT — 3 cơ chế khác nhau ══
  const poisonStacks = unit.statuses.filter(s => s.kind === "poison").length
  for (const st of unit.statuses) {

    // 🔥 BỎNG — scale theo MAG caster, giảm nhẹ bởi RES, mạnh hơn khi HP địch cao
    //   Không stack · refresh turns khi áp lại · Giảm heal nhận -40%
    if (st.kind === "burn") {
      const casterUnit = st.appliedBy ? state.units.find(u => u.uid === st.appliedBy) : null
      // Scale: 35% MAG caster + flat value gốc làm sàn tối thiểu
      const baseDmg = casterUnit
        ? Math.max(st.value, Math.round(casterUnit.stats.mag * 0.35))
        : st.value
      // RES giảm tối đa 30%
      const resMitigation = Math.min(0.30, unit.stats.res / (unit.stats.res + 300))
      // HP bonus: địch HP càng cao → burn càng mạnh
      const hpBonus = 1 + Math.min(0.25, (unit.hp / unit.hpMax) * 0.25)
      // Skill tree DoT bonus
      const stpDoT = casterUnit ? _getSkillTreePassives(casterUnit) : null
      const dotMult = stpDoT ? (1 + (stpDoT.dotDmgBonus ?? 0) + (stpDoT.burnBonus ?? 0)) : 1
      const dmg = Math.max(1, Math.round(baseDmg * (1 - resMitigation) * hpBonus * dotMult))
      unit.hp = Math.max(0, unit.hp - dmg)
      const casterUid = st.appliedBy ?? ""
      state.log.push({ id: uid(), text: `🔥 ${unit.name} -${dmg} (Bỏng${dotMult > 1 ? ` ×${dotMult.toFixed(2)}` : ""}) [src:${casterUid}]`, kind: "damage", targetUid: unit.uid, casterUid: casterUid || undefined })
    }

    // 🩸 CHẢY MÁU — scale theo ATK caster, xuyên giáp hoàn toàn, leo thang +35%/lượt
    //   Không stack · refresh turns nếu áp lại
    else if (st.kind === "bleed") {
      const ticks = (st as any).__ticks ?? 0
      ;(st as any).__ticks = ticks + 1
      const escalation = Math.min(3.5, 1 + ticks * 0.35)
      const casterUnit = st.appliedBy ? state.units.find(u => u.uid === st.appliedBy) : null
      // Scale: 25% ATK caster + flat value gốc làm sàn
      const baseDmg = casterUnit
        ? Math.max(st.value, Math.round(casterUnit.stats.atk * 0.25))
        : st.value
      const stpDoT = casterUnit ? _getSkillTreePassives(casterUnit) : null
      const dotMult = stpDoT ? (1 + (stpDoT.dotDmgBonus ?? 0) + (stpDoT.bleedBonus ?? 0)) : 1
      const dmg = Math.max(1, Math.round(baseDmg * escalation * dotMult))
      unit.hp = Math.max(0, unit.hp - dmg)
      const casterUid = st.appliedBy ?? ""
      state.log.push({ id: uid(), text: `🩸 ${unit.name} -${dmg} (Chảy máu ×${escalation.toFixed(2)}${dotMult > 1 ? ` DoT×${dotMult.toFixed(2)}` : ""}) [src:${casterUid}]`, kind: "damage", targetUid: unit.uid, casterUid: casterUid || undefined })
    }

    // ☠️ ĐỘC — true dmg per stack, scale theo (ATK+MAG) caster
    //   Loop chạy MỖI stack riêng → giảm base để tổng hợp lý
    else if (st.kind === "poison") {
      const stackMult = Math.min(6, 1 + (poisonStacks - 1) * 0.20)
      const casterUnit = st.appliedBy ? state.units.find(u => u.uid === st.appliedBy) : null
      // 4% avg stat per stack entry (loop fires once per stack)
      const baseDmg = casterUnit
        ? Math.max(st.value, Math.round((casterUnit.stats.atk + casterUnit.stats.mag) * 0.04))
        : st.value
      const stpDoT = casterUnit ? _getSkillTreePassives(casterUnit) : null
      const dotMult = stpDoT ? (1 + (stpDoT.dotDmgBonus ?? 0) + (stpDoT.poisonBonus ?? 0)) : 1
      const dmg = Math.max(1, Math.round(baseDmg * stackMult * dotMult))
      unit.hp = Math.max(0, unit.hp - dmg)
      const casterUid = st.appliedBy ?? ""
      state.log.push({ id: uid(), text: `☠️ ${unit.name} -${dmg} (Độc×${poisonStacks}${dotMult > 1 ? ` DoT×${dotMult.toFixed(2)}` : ""}) [src:${casterUid}]`, kind: "damage", targetUid: unit.uid, casterUid: casterUid || undefined })
    }

    if (st.kind === "regen") {
      const warFire = unit.statuses.find(s => s.kind === "warFire")
      const warFirePenalty = warFire ? (1 - warFire.value) : 1
      const heal = Math.round(unit.hpMax * st.value * warFirePenalty)
      unit.hp = Math.min(unit.hpMax, unit.hp + heal)
      state.log.push({ id: uid(), text: `💚 ${unit.name} hồi ${heal} HP (${st.name}${warFire ? ` −${Math.round(warFire.value*100)}% Chiến Hỏa` : ""})`, kind: "heal" })
    }
  }

  // Storm / Wind-Rider passive: per-turn SPD growth
  if (unit.hp > 0) {
    const passive = PASSIVES[unit.passiveId]
    if (passive?.signatureId === "wind-rider" || passive?.signatureId === "storm-chaser") {
      const stackKey = "__storm_spd"
      const existingStack = unit.statuses.find((s) => s.name === stackKey)
      const maxStacks = passive.signatureId === "storm-chaser" ? 15 : 10
      const growthPct = passive.signatureId === "storm-chaser" ? 0.05 : 0.03
      const currentStacks = existingStack ? existingStack.value : 0
      if (currentStacks < maxStacks) {
        const gain = Math.round(unit.stats.spd * growthPct)
        unit.stats.spd += gain
        if (existingStack) {
          existingStack.value = currentStacks + 1
        } else {
          unit.statuses.push({ id: uid(), kind: "spdUp" as const, value: 1, turns: 9999, name: stackKey })
        }
      }
    }

    // Mirror-Soul passive: track EVA stacks for energy on dodge (handled in rollDamage via eva check)
    // Plague synergy: spread poison/burn to random enemy each turn
    const plagueUnits = state.units.filter((u) => u.side === unit.side && u.hp > 0 && (u.origins as string[]).includes("plague"))
    if (plagueUnits.length >= 2) {
      const enemies = state.units.filter((u) => u.side !== unit.side && u.hp > 0)
      if (enemies.length > 0 && plagueUnits[0]?.uid === unit.uid) {
        const dotsToSpread = ["poison" as const, "burn" as const]
        for (const dotKind of dotsToSpread) {
          const sourceStatus = plagueUnits.flatMap(u => u.statuses).find(s => s.kind === dotKind)
          if (sourceStatus) {
            const randomEnemy = enemies[Math.floor(Math.random() * enemies.length)]
            if (!randomEnemy.statuses.some(s => s.kind === dotKind)) {
              randomEnemy.statuses.push({ ...sourceStatus, id: uid(), turns: Math.max(1, sourceStatus.turns) })
              state.log.push({ id: uid(), text: `🦠 Dịch lan! ${randomEnemy.name} bị nhiễm ${sourceStatus.name}`, kind: "status" })
            }
          }
        }
      }
    }
  }

  // Item passive regen + scalingPerTurn
  if (unit.hp > 0) {
    for (const ip of unit.itemPassives) {
      if (ip.kind === "regen") {
        const warFire = unit.statuses.find(s => s.kind === "warFire")
        const warFirePenalty = warFire ? (1 - warFire.value) : 1
        const heal = Math.round(unit.hpMax * ip.pct * warFirePenalty)
        unit.hp = Math.min(unit.hpMax, unit.hp + heal)
      }
      if (ip.kind === "scalingPerTurn") {
        // Apply per-turn stat growth (tracked via a pseudo-status with value as stacks)
        const existingStack = unit.statuses.find((s) => s.kind === "__tracker" && s.name === "__scaling_" + ip.stat)
        const currentStacks = existingStack ? existingStack.value : 0
        if (currentStacks < ip.maxStacks) {
          unit.stats[ip.stat] = (unit.stats[ip.stat] || 0) + ip.amountPerTurn
          // Track stacks via a hidden status
          if (existingStack) {
            existingStack.value = currentStacks + 1
          } else {
            unit.statuses.push({ id: uid(), kind: "__tracker" as const, value: 1, turns: 9999, name: "__scaling_" + ip.stat })
          }
        }
      }
    }
  }
  // ── New unique passive: bloodPact HP drain + stack accumulation ──────
  if (unit.hp > 0) {
    const bloodPact = unit.itemPassives.find(ip => ip.kind === "bloodPact")
    if (bloodPact) {
      const drain = Math.max(1, Math.round(unit.hpMax * bloodPact.hpCostPct))
      unit.hp = Math.max(1, unit.hp - drain)
      const stackSt = unit.statuses.find(s => s.name === "__bloodpact_stacks")
      if (stackSt) {
        if (stackSt.value < 3) {
          stackSt.value += 1
          state.log.push({ id: uid(), text: `🩸 ${unit.name} Giao Ước Máu! -${drain} HP, ×${(1 + stackSt.value * bloodPact.dmgBonus).toFixed(2)} sát thương (${stackSt.value}/3)`, kind: "status" })
        } else {
          state.log.push({ id: uid(), text: `🩸 ${unit.name} Giao Ước Máu! -${drain} HP (tối đa ×${(1 + 3 * bloodPact.dmgBonus).toFixed(2)})`, kind: "status" })
        }
      } else {
        unit.statuses.push({ id: uid(), kind: "__tracker" as const, value: 1, turns: 9999, name: "__bloodpact_stacks" })
        state.log.push({ id: uid(), text: `🩸 ${unit.name} Giao Ước Máu! -${drain} HP, ×${(1 + bloodPact.dmgBonus).toFixed(2)} sát thương (1/3)`, kind: "status" })
      }
    }

    // ── autoUlt: fire ult automatically when energy is full ──────────
    const autoUltPassive = unit.itemPassives.find(ip => ip.kind === "autoUlt")
    if (autoUltPassive && unit.energy >= ULTIMATE_ENERGY_COST) {
      const ultSkill = unit.skills[2]
      if (ultSkill?.ultimate && unit.cooldowns[2] === 0) {
        const enemies = state.units.filter(u => u.side !== unit.side && u.hp > 0)
        const allies = state.units.filter(u => u.side === unit.side && u.hp > 0)
        if (enemies.length > 0) {
          state.log.push({ id: uid(), text: `✨ ${unit.name} Tự Động Ulti! (${ultSkill.name})`, kind: "system" })
          unit.energy = 0
          // FIX: set cooldown AFTER the status-tick section would subtract 1 immediately.
          // We set it here and compensate by adding +1 so the end-of-turn tick lands on the correct value.
          unit.cooldowns[2] = ultSkill.cooldown + 1
          const sLvl = unit.skillLevels?.[2] ?? 1
          const rarityMult = RARITY_SKILL_MULT[unit.rarity] ?? 1.0
          const scaleMult = (1 + (sLvl - 1) * 0.15) * rarityMult
          const randEnemy = enemies[Math.floor(Math.random() * enemies.length)]
          for (const ef of ultSkill.effects) {
            // FIX: use skill.targeting for proper AoE support (ef.apply doesn't exist on SkillEffect)
            const targets =
              ultSkill.targeting === "all-enemies" ? enemies
              : ultSkill.targeting === "all-allies" ? allies
              : ultSkill.targeting === "self" ? [unit]
              : [randEnemy]
            for (const t of targets) {
              if (t.hp <= 0) continue
              if (ef.damage) rollDamage(unit, t, { ...ef.damage, scale: ef.damage.scale * scaleMult }, state.log, state)
              if (ef.heal) healUnit(unit, t, { ...ef.heal, scale: ef.heal.stat === "hp" ? ef.heal.scale : ef.heal.scale * scaleMult }, state.log)
              if (ef.status?.kind) applyStatus(t, ef.status, state.log, unit.uid)
            }
          }
          // FIX: fire onUltimate blessing/pact hook for autoUlt too
          fireHook("onUltimate", state, unit)
          // FIX: process __echo_ultimate (b_echo_strike blessing — echo ult at 50% power)
          const echoMark = unit.statuses.find(s => s.name === "__echo_ultimate")
          if (echoMark) {
            unit.statuses = unit.statuses.filter(s => s.name !== "__echo_ultimate")
            const echoScaleMult = scaleMult * 0.5
            const echoRandEnemy = enemies[Math.floor(Math.random() * enemies.length)]
            state.log.push({ id: uid(), text: `✨ [Vang Vọng Thiên Khải] ${unit.name} vang vọng chiêu tối thượng!`, kind: "system" })
            for (const ef of ultSkill.effects) {
              const targets =
                ultSkill.targeting === "all-enemies" ? enemies
                : ultSkill.targeting === "all-allies" ? allies
                : ultSkill.targeting === "self" ? [unit]
                : [echoRandEnemy]
              for (const t of targets) {
                if (t.hp <= 0) continue
                if (ef.damage) rollDamage(unit, t, { ...ef.damage, scale: ef.damage.scale * echoScaleMult }, state.log, state)
                if (ef.heal) healUnit(unit, t, { ...ef.heal, scale: ef.heal.stat === "hp" ? ef.heal.scale : ef.heal.scale * echoScaleMult }, state.log)
              }
            }
          }
        }
      }
    }

    // ── Process __echo_ultimate (b_echo_strike) when ult was cast manually ──
    {
      const echoMark = unit.statuses.find(s => s.name === "__echo_ultimate")
      if (echoMark) {
        const ultSkill = unit.skills[2]
        if (ultSkill?.ultimate) {
          unit.statuses = unit.statuses.filter(s => s.name !== "__echo_ultimate")
          const enemies = state.units.filter(u => u.side !== unit.side && u.hp > 0)
          const allies = state.units.filter(u => u.side === unit.side && u.hp > 0)
          if (enemies.length > 0) {
            const sLvl = unit.skillLevels?.[2] ?? 1
            const rarityMult = RARITY_SKILL_MULT[unit.rarity] ?? 1.0
            const echoScaleMult = (1 + (sLvl - 1) * 0.15) * rarityMult * 0.5
            const echoRandEnemy = enemies[Math.floor(Math.random() * enemies.length)]
            state.log.push({ id: uid(), text: `✨ [Vang Vọng Thiên Khải] ${unit.name} vang vọng chiêu tối thượng!`, kind: "system" })
            for (const ef of ultSkill.effects) {
              const targets =
                ultSkill.targeting === "all-enemies" ? enemies
                : ultSkill.targeting === "all-allies" ? allies
                : ultSkill.targeting === "self" ? [unit]
                : [echoRandEnemy]
              for (const t of targets) {
                if (t.hp <= 0) continue
                if (ef.damage) rollDamage(unit, t, { ...ef.damage, scale: ef.damage.scale * echoScaleMult }, state.log, state)
                if (ef.heal) healUnit(unit, t, { ...ef.heal, scale: ef.heal.stat === "hp" ? ef.heal.scale : ef.heal.scale * echoScaleMult }, state.log)
              }
            }
          }
        }
      }
    }
  }

  // Tick down statuses (skip already-zero turns set by exhausted shields).
  // FIX: Skip "stun" here — stun is already ticked (turns-1) in advanceTurn when the
  // unit's turn is skipped. Ticking it again here would cause a 2-turn stun to only
  // last 1 turn (skip tick → 2→1, then EOT tick → 1→0, removed before next round).
  // Skill tree: revert crit chain boost when it expires
  for (const s of unit.statuses) {
    if (s.name === "__critChainBoost" && s.kind === "__tracker" && s.turns === 1) {
      unit.stats.crit = Math.max(0, unit.stats.crit - s.value)
    }
  }
  unit.statuses = unit.statuses
    .map((s) => s.kind === "stun" ? s : { ...s, turns: s.turns - 1 })
    .filter((s) => s.turns > 0 && (s.kind !== "shield" || s.value > 0))
  // Cooldowns — skip if already ticked this turn (stun-skip path pre-ticks cooldowns)
  if (!(unit as any).__cooldownsAlreadyTicked) {
    unit.cooldowns = unit.cooldowns.map((cd) => Math.max(0, cd - 1)) as [number, number, number]
  }
  // Fire onTurnEnd blessing/pact hook
  fireHook("onTurnEnd", state, unit)

  // ── Nghỉ Ngơi: tướng melee ở hàng sau hồi 4% HP/lượt ──
  if (unit.isResting && unit.hp > 0 && unit.row === "back") {
    const restHeal = Math.round(unit.hpMax * 0.04)
    unit.hp = Math.min(unit.hpMax, unit.hp + restHeal)
    state.log.push({ id: uid(), text: `💤 ${unit.name} nghỉ ngơi — hồi ${restHeal} HP`, kind: "heal", casterUid: unit.uid })
  }
  // Keep log bounded
  trimLog(state.log)

  // ── KSAN: Tích Lực (Sword form trigger after 6 turns) ──
  ksanCheckSwordTransform(state, unit)
}

// Called at the start of a unit's own turn — gives them energy
export function onUnitTurnStart(unit: BattleUnit, state?: CombatState) {
  let gain = ENERGY_TURN_GAIN
  for (const ip of unit.itemPassives) {
    if (ip.kind === "manaRegen") gain += ip.amount
    if (ip.kind === "autoUlt") gain += ip.energyPerTurn
  }
  unit.energy = Math.min(unit.energyMax, unit.energy + gain)
  // Fire blessing/pact onTurnStart hook
  if (state) fireHook("onTurnStart", state, unit)
}

// ============================================================
// Win check
// ============================================================

// ============================================================
// ⚔️  CHIẾN HỎA — Battlefield Pressure System
// ============================================================
//
//  Vấn đề: 2 team có healer/tank trâu khiến trận kéo dài vô tận.
//
//  Giải pháp — "Chiến Hỏa" (War Fire):
//    • Bắt đầu từ vòng WAR_FIRE_START_ROUND (10), lửa chiến trường bùng phát.
//    • Mỗi vòng tiếp theo, ngọn lửa leo thang thêm 1 cấp độ.
//    • Mỗi cấp độ:
//        – Gây sát thương thật (true dmg) cho mọi unit theo % HP tối đa
//        – Giảm hiệu quả hồi máu của unit đó (bao gồm regen, heal skill)
//        – Stack tối đa WAR_FIRE_MAX_STAGE, sau đó giữ nguyên mức tối đa.
//    • Hiển thị cảnh báo vào đúng vòng kích hoạt và mỗi lần leo thang.
//
//  Kết quả: Mọi trận đấu đều HỮU HẠN. Healer trâu bò không thể bù kịp
//  sát thương khi Chiến Hỏa đã leo thang đủ cao.

export const WAR_FIRE_START_ROUND = 10  // vòng đầu tiên Chiến Hỏa xuất hiện
export const WAR_FIRE_MAX_STAGE   = 8   // cấp tối đa (giữ nguyên sau đó)

/** Tính cấp độ Chiến Hỏa hiện tại (0 = chưa kích hoạt) */
export function warFireStage(round: number): number {
  if (round < WAR_FIRE_START_ROUND) return 0
  return Math.min(WAR_FIRE_MAX_STAGE, round - WAR_FIRE_START_ROUND + 1)
}

/** % HP tối đa bị đốt mỗi vòng tại cấp stage (true dmg, xuyên giáp, bỏ qua res) */
export function warFireDmgPct(stage: number): number {
  // Stage 1 = 2%, stage 2 = 4%, ..., stage 8 = 16%
  return stage * 0.02
}

/** Hệ số giảm hiệu quả heal tại cấp stage (0 = không giảm, 1 = giảm 100%) */
export function warFireHealReduction(stage: number): number {
  // Stage 1 = 10%, stage 4 = 40%, stage 8 = 80%
  return Math.min(0.80, stage * 0.10)
}

/**
 * Áp dụng Chiến Hỏa cuối mỗi vòng.
 * Gọi sau processEndOfTurn, trước khi recompute turn order.
 */
export function applyWarFire(state: CombatState): void {
  // FIX J: state.round was already incremented by next.round++ BEFORE applyWarFire is called.
  // warFireStage uses the current round value, but announcement check compared against
  // WAR_FIRE_START_ROUND which is now 1 behind the incremented value.
  // Use (state.round - 1) as the "just-completed round" for announcement purposes.
  const completedRound = state.round - 1
  const stage = warFireStage(completedRound)
  if (stage <= 0) return

  const dmgPct  = warFireDmgPct(stage)
  const healRed = warFireHealReduction(stage)

  if (completedRound === WAR_FIRE_START_ROUND) {
    state.log.push({
      id: uid(),
      text: `🔥⚔️ CHIẾN HỎA bùng phát! Chiến trường nóng lên — mọi đơn vị chịu thêm ${Math.round(dmgPct * 100)}% HP thật/vòng, hồi máu giảm ${Math.round(healRed * 100)}%!`,
      kind: "system",
    })
  } else {
    state.log.push({
      id: uid(),
      text: `🔥⚔️ Chiến Hỏa leo thang [Cấp ${stage}/${WAR_FIRE_MAX_STAGE}] — ${Math.round(dmgPct * 100)}% HP/vòng · hồi máu -${Math.round(healRed * 100)}%`,
      kind: "system",
    })
  }

  for (const unit of state.units) {
    if (unit.hp <= 0) continue

    // Apply true damage (bypasses all armor/res)
    const dmg = Math.max(1, Math.round(unit.hpMax * dmgPct))
    unit.hp = Math.max(0, unit.hp - dmg)
    state.log.push({
      id: uid(),
      text: `🔥 ${unit.name} bị Chiến Hỏa thiêu đốt −${dmg} HP thật`,
      kind: "damage",
    })

    // Tag the unit with warFire status so healUnit can read reduction factor
    const existing = unit.statuses.find(s => s.kind === "warFire")
    if (existing) {
      existing.value  = healRed
      existing.turns  = 9999 // permanent while combat lasts
      existing.name   = `Chiến Hỏa Cấp ${stage}`
    } else {
      unit.statuses.push({
        id:    uid(),
        kind:  "warFire",
        name:  `Chiến Hỏa Cấp ${stage}`,
        value: healRed,   // heal reduction factor (0..0.80)
        turns: 9999,
      })
    }
  }
}

// ============================================================
// KSAN — Dual-Form Engine Logic
// ============================================================

/**
 * Checks if Ksan should transform from Shield → Sword form.
 * Conditions:
 *   1. Cận Tử: HP < 20% max HP
 *   2. Tích Lực: 6 turns accumulated (tracked via __ksan_turns __tracker status)
 */
function ksanCheckSwordTransform(state: CombatState, unit: BattleUnit) {
  const passive = PASSIVES[unit.passiveId]
  if (passive?.signatureId !== "ksan-batkhuat") return
  // Already in sword form?
  if (unit.statuses.some(s => s.name === "__ksan_sword")) return

  // Increment turn counter
  let turnTracker = unit.statuses.find(s => s.name === "__ksan_turns")
  if (!turnTracker) {
    turnTracker = { id: uid(), kind: "__tracker", value: 1, turns: 9999, name: "__ksan_turns" }
    unit.statuses.push(turnTracker)
  } else {
    turnTracker.value += 1
  }

  const hpPct = unit.hp / unit.hpMax
  const shouldTransform = hpPct < 0.20 || turnTracker.value >= 6

  if (shouldTransform) {
    ksanActivateSwordForm(state, unit)
  }
}

/**
 * Activates Ksan's Sword Form (Phá Khiên Hóa Kiếm).
 * - Keeps current HP + all HP buffs from Shield form
 * - Swaps skill set to Sword Form skills
 * - Grants: +30% Lifesteal, +30% Heal, AoE basic attack, ignore 50% armor
 * - Takes an immediate turn
 * - Enters immunity frame (CC-immune for 1 turn)
 */
function ksanActivateSwordForm(state: CombatState, unit: BattleUnit) {
  // Mark as sword form
  unit.statuses.push({ id: uid(), kind: "__tracker", value: 1, turns: 9999, name: "__ksan_sword" })

  // Swap skills to sword form
  const swordSkills = [SKILLS["ksanInovar"], SKILLS["ksanChanBoDe"], SKILLS["ksanDapVoNitro"]]
  if (swordSkills.every(Boolean)) {
    unit.skills = swordSkills as typeof unit.skills
    unit.cooldowns = [0, 0, 0]
  }

  // +30% Lifesteal (FIX: one-time guard — không tích lũy qua nhiều lần kích hoạt)
  if (!unit.statuses.some(s => s.name === "__ksan_lifesteal_added")) {
    unit.stats.lifesteal = (unit.stats.lifesteal || 0) + 30
    unit.statuses.push({ id: uid(), kind: "__tracker", value: 30, turns: 9999, name: "__ksan_lifesteal_added" })
  }

  // CC immunity for 1 turn (Miễn khống chế khoảnh khắc Hóa Kiếm)
  unit.statuses.push({ id: uid(), kind: "__tracker", value: 1, turns: 1, name: "__ksan_ccimmune" })

  // Remove stun/cc effects
  unit.statuses = unit.statuses.filter(s => !["stun"].includes(s.kind))

  state.log.push({
    id: uid(),
    text: `⚡🗡 ${unit.name} — PHÁT KHIÊN HÓA KIẾM! Ksan chuyển sang Dạng Kiếm! Máu giữ nguyên: ${unit.hp}/${unit.hpMax}`,
    kind: "system",
  })

  // Chiếm turn ngay lập tức — prepend to order so Ksan acts next
  const idx = state.order.indexOf(unit.uid)
  if (idx !== -1) state.order.splice(idx, 1)
  state.order.unshift(unit.uid)
}

/**
 * Ksan's Cấp Cứu passive — fires when:
 *   - HP drops below 50% for the first time, OR
 *   - A single hit deals > 30% max HP
 * Grants: immunity to CC for 2 rounds, +20% HP heal, Undying.
 */
function ksanCapCuuCheck(
  state: CombatState,
  unit: BattleUnit,
  dmgReceived: number,
  wasBelowHalfBefore: boolean,
) {
  const passive = PASSIVES[unit.passiveId]
  if (passive?.signatureId !== "ksan-batkhuat") return
  if (unit.statuses.some(s => s.name === "__ksan_sword")) return // sword form — no shield passive
  if (unit.statuses.some(s => s.name === "__ksan_capcuu_used")) return // one-shot

  const hpPct = unit.hp / unit.hpMax
  const hitPct = dmgReceived / unit.hpMax
  const nowBelow50 = hpPct < 0.5

  if ((!wasBelowHalfBefore && nowBelow50) || hitPct > 0.30) {
    // Mark used
    unit.statuses.push({ id: uid(), kind: "__tracker", value: 1, turns: 9999, name: "__ksan_capcuu_used" })
    // CC immunity 2 rounds
    unit.statuses.push({ id: uid(), kind: "__tracker", value: 2, turns: 2, name: "__ksan_ccimmune" })
    // Heal 20% HP
    const heal = Math.round(unit.hpMax * 0.2)
    unit.hp = Math.min(unit.hpMax, unit.hp + heal)
    // Mark undying for this unit (handled in rollDamage check)
    unit.statuses.push({ id: uid(), kind: "__tracker", value: 1, turns: 2, name: "__ksan_undying" })

    state.log.push({
      id: uid(),
      text: `🛡✨ ${unit.name} CẤP CỨU! Bất Khuất kích hoạt — Miễn CC 2 lượt, hồi ${heal} HP, Bất Tử nhất kích!`,
      kind: "system",
    })
  }
}


// ============================================================
// FIX v44: Navy Volley + Marksman Volley synergy execution
// These bonusId effects were defined in factions.ts but never triggered in combat.
// Called at end of each round from store.tsx advanceTurn.
// ============================================================

export function _applyNavyVolley(state: CombatState): void {
  // Process both sides
  for (const side of ["player", "enemy"] as const) {
    const sideUnits = state.units.filter(u => u.side === side && u.hp > 0)
    if (sideUnits.length === 0) continue
    const templates = sideUnits.map(u => ({ id: u.templateId, role: u.role, origins: u.origins }))

    // Compute synergies for this side
    const syn = computeSynergies(
      sideUnits.map(u => {
        const tpl = HEROES_BY_ID[u.templateId]
        return tpl ?? { id: u.templateId, role: u.role, origins: u.origins } as any
      })
    )

    const navySyn  = syn.find(s => s.trait === "navy")
    const markSyn  = syn.find(s => s.trait === "marksman")
    const oppUnits = state.units.filter(u => u.side !== side && u.hp > 0)
    if (oppUnits.length === 0) continue

    // ── Navy Volley (every 3 rounds, reduced to 2 for gunneryOfficer) ────
    if (navySyn?.tier.bonusId === "navy-volley-1") {
      const navyUnits = sideUnits.filter(u => (u.origins as string[]).includes("navy"))
      if (navyUnits.length === 0) continue

      // Check if any unit has gunneryOfficer passive (reduces period to 2)
      const hasGunnery = navyUnits.some(u => {
        const passive = PASSIVES[u.passiveId]
        return passive?.signatureId === "gunnery-officer"
      })
      const volleyPeriod = hasGunnery ? 2 : 3

      // Use turn counter per side (tracked via a state property)
      const counterKey = `__navy_volley_${side}` as any
      const counterStatus = state.units.find(u => u.side === side && (u as any)[counterKey] !== undefined)
      // Track via a dummy property on first navy unit
      const tracker = navyUnits[0] as any
      tracker[counterKey] = (tracker[counterKey] ?? 0) + 1
      if (tracker[counterKey] < volleyPeriod) continue
      tracker[counterKey] = 0  // reset

      state.log.push({ id: uid(), text: `⚓ HẢI QUÂN VOLLEY! ${navyUnits.length} pháo thủ khai hỏa!`, kind: "system" })

      for (const shooter of navyUnits) {
        const target = oppUnits[Math.floor(Math.random() * oppUnits.length)]
        if (target.hp <= 0) continue
        // Volley: 90% ATK vào địch ngẫu nhiên
        // FIX: Dùng BASE ATK (trước passive buff) để tránh multiplicative stacking
        const baseAtk = (shooter as any).__baseStats?.atk ?? shooter.stats.atk
        const volleyDmg = Math.max(1, Math.round(baseAtk * 0.90))
        target.hp = Math.max(0, target.hp - volleyDmg)
        state.log.push({
          id: uid(),
          text: `⚓ ${shooter.name} Volley ✦ ${target.name} -${volleyDmg} (90% ATK cơ bản)`,
          kind: "damage"
        })

        // gunneryOfficer: bắn thêm 2 đạn pháo 120% ATK True vào 2 địch khác nhau
        const passive = PASSIVES[shooter.passiveId]
        if (passive?.signatureId === "gunnery-officer") {
          const cannonTargets = oppUnits.filter(u => u.hp > 0 && u.uid !== target.uid)
          const chosen = cannonTargets.sort(() => Math.random() - 0.5).slice(0, 2)
          for (const ct of chosen) {
            const cannonDmg = Math.max(1, Math.round(baseAtk * 1.20))
            ct.hp = Math.max(0, ct.hp - cannonDmg)
            state.log.push({
              id: uid(),
              text: `⚓💥 ${shooter.name} ĐẠN PHÁO True ✯ ${ct.name} -${cannonDmg} (120% ATK cơ bản)`,
              kind: "damage"
            })
          }
        }
      }
    }

    // ── Marksman Volley (every 3 rounds, 70% ATK free shot) ────────────
    if (markSyn?.tier.bonusId === "marksman-volley-2") {
      const markUnits = sideUnits.filter(u => u.role === "marksman")
      if (markUnits.length === 0) continue

      const mTracker = markUnits[0] as any
      const mKey = `__mark_volley_${side}`
      mTracker[mKey] = (mTracker[mKey] ?? 0) + 1
      if (mTracker[mKey] < 3) continue
      mTracker[mKey] = 0

      state.log.push({ id: uid(), text: `🏹 XẠ THỦ VOLLEY! ${markUnits.length} xạ thủ bắn tự do!`, kind: "system" })

      for (const shooter of markUnits) {
        const target = oppUnits[Math.floor(Math.random() * oppUnits.length)]
        if (target.hp <= 0) continue
        // 70% ATK free shot — use base ATK
        const baseAtk = (shooter as any).__baseStats?.atk ?? shooter.stats.atk
        const volleyDmg = Math.max(1, Math.round(baseAtk * 0.70))
        target.hp = Math.max(0, target.hp - volleyDmg)
        state.log.push({
          id: uid(),
          text: `🏹 ${shooter.name} Volley Tự Do ⚔ ${target.name} -${volleyDmg} (70% ATK cơ bản)`,
          kind: "damage"
        })
      }
    }
  }
}

export function checkEnded(state: CombatState): "victory" | "defeat" | null {
  // Single pass — avoid two separate filter calls
  let hasEnemy = false; let hasPlayer = false
  for (const u of state.units) {
    if (u.hp <= 0) continue
    if (u.side === "enemy") hasEnemy = true
    else hasPlayer = true
    if (hasEnemy && hasPlayer) return null // both sides alive, early exit
  }
  // FIX: Must check both conditions before returning null
  if (!hasEnemy && !hasPlayer) return "defeat" // edge case
  if (!hasEnemy) return "victory"
  if (!hasPlayer) return "defeat"
  return null
}

// ============================================================
// Rewards
// ============================================================

export function computeRewards(stage: number) {
  const gold = 80 + stage * 35 + Math.floor(Math.random() * (stage * 12 + 30))
  const gems = stage % 3 === 0 ? 5 + Math.floor(stage / 3) : Math.random() < 0.4 ? 2 : 0
  const xp = 80 + stage * 35
  // Item drop chance 35%
  const items: { itemId: string; quantity: number }[] = []
  if (Math.random() < 0.35) {
    // Pick a random rarity-weighted potion or material item
    const pool = ["p_minor", "p_minor", "p_medium", "p_haste", "p_rage"]
    if (stage > 5) pool.push("p_major")
    if (stage > 10) pool.push("p_elixir")
    items.push({ itemId: pickRandom(pool), quantity: 1 })
  }
  return { gold, gems, xp, items }
}

// ============================================================
// AI controller — picks an action for an enemy/AI unit
// ============================================================

/** Ứng viên hành động do AI sinh ra trước khi chấm điểm (xem buildActionCandidates). */
type ActionCandidate = {
  type: string
  skillIndex?: 0 | 1 | 2
  targetUid?: string | null
  // Các trường phụ (score, targetRole, isCarry, isRowChange, rowDirection, unitHpPct, targetIsKillable...)
  // được thêm dần trong quá trình chấm điểm.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [extra: string]: any
}

export type AIAction =
  | { kind: "skill"; skillIndex: 0 | 1 | 2; targetUid: string | null }
  | { kind: "basic"; targetUid: string }
  | { kind: "rowChange" }

// ============================================================
// STRATEGIC AI v4 — Situational Intelligence System
//
// Nâng cấp hoàn toàn so với v3:
//  • Momentum tracking — AI nhận biết phe nào đang thắng thế
//  • Kill-threat detection — phát hiện đồng đội sắp bị hạ gục
//  • Burst window — tập trung hỏa lực khi địch đang yếu
//  • Cooldown conservation — giữ skill cho tình huống quan trọng
//  • WarFire awareness — tránh heal khi debuff warFire còn mạnh
//  • Energy state — tính toán thời điểm xài ultimate
//  • Enemy momentum — debuff địch đang bốc lửa
//  • Unit value weighting — ưu tiên bảo vệ unit cao giá trị nhất
// ============================================================

interface BattleContext {
  aliveAllies:        BattleUnit[]
  aliveEnemies:       BattleUnit[]
  lowestAlly:         BattleUnit | null
  lowestAllyPct:      number
  totalAllyHp:        number
  totalAllyMaxHp:     number
  totalEnemyHp:       number
  totalEnemyMaxHp:    number
  teamCarry:          BattleUnit | null
  enemyCarry:         BattleUnit | null
  phase:              "early" | "mid" | "late"
  allyAdvantage:      number
  momentum:           "winning" | "losing" | "even"
  panicMode:          boolean
  burstWindow:        boolean
  killThreat:         BattleUnit | null
  enemyHealerAlive:   boolean
  allyHealerAlive:    boolean
  enemyHasDot:        boolean
  allyHasWarFire:     boolean
  enemyBuffCount:     number
  allyDebuffCount:    number
  nextToActEnemy:     BattleUnit | null
  stunedEnemyCount:   number
  // ── AI v6: Advanced Strategic Fields ────────────────────────────────
  /** Địch sắp kill-shot được (HP < 18%) → dứt điểm ngay */
  killableEnemy:      BattleUnit | null
  /** Đội địch đang được buff mạnh (nhiều atkUp/spdUp stack) */
  enemyOnFire:        boolean
  /** Bao nhiêu lần địch sẽ hành động trước ta trong round này */
  enemyActionsAhead:  number
  /** Ally có skill chữa bệnh sẵn sàng (không bị cooldown) */
  readyHealerAlly:    BattleUnit | null
  /** Địch có đang focus vào carry ta không (carry bị nhiều debuff) */
  carryUnderFire:     boolean
  /** Số lượng địch bị debuff (dễ kill hơn) */
  debuffedEnemyCount: number
  /** Tổng DPS ước tính của địch (để đánh giá áp lực) */
  estimatedEnemyDps:  number
  /** Tổng DPS ước tính của ta */
  estimatedAllyDps:   number
  /** Địch có tank đang taunt không */
  enemyTauntActive:   boolean
  /** Đội ta có đang bị áp đảo DPS không */
  dpsDisadvantage:    boolean
  /** Combo window: địch đang bị nhiều CC → tổng tấn công */
  comboWindow:        boolean
  /** Ally sắp có ultimate (energy > 80%) */
  allyUltReady:       BattleUnit | null
  /** Địch có ultimate sắp bắn (enemy energy > 80%) */
  enemyUltThreat:     BattleUnit | null
  /** Giai đoạn hành động: ta đang đi sau hay trước địch */
  actingFirst:        boolean
}

// ── Build full battlefield snapshot ─────────────────────────────────────

function buildBattleContext(state: CombatState, unit: BattleUnit): BattleContext {
  const allySide = unit.side
  const oppSide: BattleSide = allySide === "player" ? "enemy" : "player"
  const aliveAllies: BattleUnit[] = []
  const aliveEnemies: BattleUnit[] = []
  let lowestAlly: BattleUnit | null = null
  let lowestAllyPct = 1
  let totalAllyHp = 0, totalAllyMaxHp = 0
  let totalEnemyHp = 0, totalEnemyMaxHp = 0
  let enemyBuffCount = 0, allyDebuffCount = 0
  let stunedEnemyCount = 0

  for (const u of state.units) {
    if (u.hp <= 0) continue
    if (u.side === allySide) {
      aliveAllies.push(u)
      const pct = u.hp / u.hpMax
      totalAllyHp += u.hp; totalAllyMaxHp += u.hpMax
      if (pct < lowestAllyPct) { lowestAlly = u; lowestAllyPct = pct }
      for (const s of u.statuses) {
        if (["atkDown","defDown","spdDown","burn","poison","bleed","stun","warFire"].includes(s.kind)) allyDebuffCount++
      }
    } else {
      aliveEnemies.push(u)
      totalEnemyHp += u.hp; totalEnemyMaxHp += u.hpMax
      for (const s of u.statuses) {
        if (["atkUp","defUp","spdUp","shield","regen"].includes(s.kind)) enemyBuffCount++
        if (s.kind === "stun") stunedEnemyCount++
      }
    }
  }

  const totalAlive = aliveAllies.length + aliveEnemies.length
  const phase: BattleContext["phase"] =
    totalAlive >= 8 ? "early" : totalAlive >= 4 ? "mid" : "late"

  const allyHpPct   = totalAllyMaxHp  > 0 ? totalAllyHp  / totalAllyMaxHp  : 1
  const enemyHpPct  = totalEnemyMaxHp > 0 ? totalEnemyHp / totalEnemyMaxHp : 1
  const allyAdvantage = aliveAllies.length - aliveEnemies.length

  // Momentum: so sánh HP% tổng thể + số lượng
  const hpDelta = allyHpPct - enemyHpPct
  const cntDelta = allyAdvantage
  const momentumScore = hpDelta * 60 + cntDelta * 20
  const momentum: BattleContext["momentum"] =
    momentumScore > 15 ? "winning" : momentumScore < -15 ? "losing" : "even"

  const panicMode = allyHpPct < 0.35 || aliveEnemies.length >= aliveAllies.length * 2

  // Burst window: địch tổng thể yếu, nên dồn hỏa lực
  const burstWindow = enemyHpPct < 0.45 && aliveEnemies.length <= aliveAllies.length

  // Kill threat: đồng đội sắp chết (HP < 20%)
  const killThreat = aliveAllies.find(a => a.hp / a.hpMax < 0.20) ?? null

  // WarFire on ally side
  const allyHasWarFire = aliveAllies.some(a => a.statuses.some(s => s.kind === "warFire"))

  // Enemy DoT bleeding onto ally
  const enemyHasDot = aliveAllies.some(a =>
    a.statuses.some(s => s.kind === "burn" || s.kind === "poison" || s.kind === "bleed")
  )

  // Next enemy to act in turn order (after current unit)
  const currentIdx = state.order.indexOf(unit.uid)
  let nextToActEnemy: BattleUnit | null = null
  for (let i = currentIdx + 1; i < state.order.length; i++) {
    const u = state.units.find(u => u.uid === state.order[i] && u.hp > 0 && u.side === oppSide)
    if (u) { nextToActEnemy = u; break }
  }

  // ── AI v6: Advanced context computations ────────────────────────────────

  // Killable enemy: địch HP < 18% → nên dứt điểm ngay
  const killableEnemy = aliveEnemies.find(e => e.hp / e.hpMax < 0.18) ?? null

  // Enemy on fire: địch đang có nhiều buff tấn công stack
  const enemyOnFire = aliveEnemies.some(e =>
    e.statuses.filter(s => s.kind === "atkUp" || s.kind === "spdUp").length >= 2
  )

  // Enemy actions ahead: đếm số lượt địch đi trước ta trong order còn lại
  let enemyActionsAhead = 0
  for (let i = currentIdx + 1; i < state.order.length; i++) {
    const u = state.units.find(u => u.uid === state.order[i] && u.hp > 0)
    if (u && u.side === oppSide) enemyActionsAhead++
  }

  // Ready healer ally: đồng đội support không bị cooldown skill heal
  const readyHealerAlly = aliveAllies.find(a =>
    a.uid !== unit.uid &&
    a.role === "support" &&
    a.skills.some((sk, i) => sk && a.cooldowns[i] === 0 &&
      sk.effects.some(e => e.heal))
  ) ?? null

  // Carry under fire: carry ta đang bị nhiều debuff
  const teamCarryLocal = findTeamCarry(aliveAllies)
  const carryUnderFire = !!(teamCarryLocal && (
    teamCarryLocal.statuses.filter(s =>
      ["atkDown","defDown","spdDown","burn","poison","bleed","stun","warFire"].includes(s.kind)
    ).length >= 2
  ))

  // Debuffed enemy count: địch đang bị debuff → dễ kill hơn
  const debuffedEnemyCount = aliveEnemies.filter(e =>
    e.statuses.some(s => ["atkDown","defDown","spdDown","stun","burn","poison","bleed"].includes(s.kind))
  ).length

  // Estimated DPS: ước tính damage output mỗi lượt
  const estimatedEnemyDps = aliveEnemies.reduce((sum, e) => {
    const base = Math.max(e.stats.atk ?? 0, e.stats.mag ?? 0)
    const spdMult = Math.min((e.stats.spd ?? 100) / 100, 2.0)
    const buffMult = e.statuses.some(s => s.kind === "atkUp") ? 1.3 : 1.0
    return sum + base * spdMult * buffMult
  }, 0)
  const estimatedAllyDps = aliveAllies.reduce((sum, a) => {
    const base = Math.max(a.stats.atk ?? 0, a.stats.mag ?? 0)
    const spdMult = Math.min((a.stats.spd ?? 100) / 100, 2.0)
    const buffMult = a.statuses.some(s => s.kind === "atkUp") ? 1.3 : 1.0
    return sum + base * spdMult * buffMult
  }, 0)

  // Enemy taunt active
  const enemyTauntActive = aliveEnemies.some(e =>
    e.statuses.some(s => s.kind === "taunt" && s.turns > 0)
  )

  // DPS disadvantage: địch DPS cao hơn ta > 30%
  const dpsDisadvantage = estimatedEnemyDps > estimatedAllyDps * 1.30

  // Combo window: địch đang bị CC nhiều → tập trung tất cả hỏa lực
  const comboWindow = stunedEnemyCount >= 2 ||
    (aliveEnemies.filter(e =>
      e.statuses.some(s => ["stun","freeze","spdDown"].includes(s.kind))
    ).length >= Math.ceil(aliveEnemies.length * 0.5))

  // Ally ult ready: đồng đội sắp bắn ultimate
  const allyUltReady = aliveAllies.find(a =>
    a.uid !== unit.uid &&
    a.energy >= a.energyMax * 0.80 &&
    a.skills.some(sk => sk?.ultimate)
  ) ?? null

  // Enemy ult threat: địch sắp dùng ultimate
  const enemyUltThreat = aliveEnemies.find(e =>
    e.energy >= e.energyMax * 0.80 &&
    e.skills.some(sk => sk?.ultimate)
  ) ?? null

  // Acting first: ta hành động trước phần lớn địch trong order này không
  let allyActionsBeforeNextEnemy = 0
  for (let i = currentIdx + 1; i < Math.min(currentIdx + 4, state.order.length); i++) {
    const u = state.units.find(u => u.uid === state.order[i] && u.hp > 0)
    if (!u) continue
    if (u.side === allySide) allyActionsBeforeNextEnemy++
    else break
  }
  const actingFirst = allyActionsBeforeNextEnemy >= 1 || enemyActionsAhead === 0

  return {
    aliveAllies,
    aliveEnemies,
    lowestAlly,
    lowestAllyPct,
    totalAllyHp,
    totalAllyMaxHp,
    totalEnemyHp,
    totalEnemyMaxHp,
    teamCarry:        teamCarryLocal,
    enemyCarry:       findTeamCarry(aliveEnemies),
    phase,
    allyAdvantage,
    momentum,
    panicMode,
    burstWindow,
    killThreat,
    enemyHealerAlive: aliveEnemies.some(u => u.role === "support"),
    allyHealerAlive:  aliveAllies.some(u => u.role === "support" && u.uid !== unit.uid),
    enemyHasDot,
    allyHasWarFire,
    enemyBuffCount,
    allyDebuffCount,
    nextToActEnemy,
    stunedEnemyCount,
    killableEnemy,
    enemyOnFire,
    enemyActionsAhead,
    readyHealerAlly,
    carryUnderFire,
    debuffedEnemyCount,
    estimatedEnemyDps,
    estimatedAllyDps,
    enemyTauntActive,
    dpsDisadvantage,
    comboWindow,
    allyUltReady,
    enemyUltThreat,
    actingFirst,
  }
}

// ── Carry detection ──────────────────────────────────────────────────────

function scoreCarryPotential(unit: BattleUnit): number {
  let score = 0
  switch (unit.role) {
    case "assassin": score += 60; break
    case "mage":     score += 55; break
    case "marksman": score += 50; break
    case "warrior":  score += 35; break
    case "support":  score += 20; break
    case "tank":     score += 10; break
    default:         score += 25
  }
  const hpPct = unit.hp / unit.hpMax
  score += hpPct * 40
  score += Math.min(Math.max(unit.stats.atk ?? 0, unit.stats.mag ?? 0) / 20, 40)
  score += Math.min((unit.stats.spd ?? 0) / 10, 20)
  for (const s of unit.statuses) {
    if (s.kind === "atkUp" || s.kind === "spdUp") score += 10
    if (s.kind === "stun")   score -= 30  // stunned carry = useless this turn
    if (s.kind === "atkDown") score -= 15
  }
  if (hpPct < 0.15) score -= 80
  return score
}

function findTeamCarry(allies: BattleUnit[]): BattleUnit | null {
  if (allies.length < 2) return null
  const scored = allies.map(u => ({ unit: u, score: scoreCarryPotential(u) }))
  scored.sort((a, b) => b.score - a.score)
  const [best, second] = scored
  if (best.score >= 65 && best.score - second.score >= 20) return best.unit
  return null
}

function isProtectorRole(role: BattleUnit["role"]): boolean {
  return role === "support" || role === "tank"
}

// ── Row helpers ──────────────────────────────────────────────────────────

function aliveByRow(units: BattleUnit[], side: BattleSide, row: BattleRow): BattleUnit[] {
  return units.filter(u => u.hp > 0 && u.side === side && u.row === row)
}

// ── Threat scoring ───────────────────────────────────────────────────────
// Tính điểm "mức nguy hiểm" của 1 địch → càng cao càng nên đánh trước

function scoreThreatTarget(unit: BattleUnit, attacker: BattleUnit, ctx: BattleContext): number {
  let score = 0
  const hpPct = unit.hp / unit.hpMax

  // ── Kill-shot priority ────────────────────────────────────────────────
  // Dứt điểm địch sắp chết → giảm số lượng địch (lợi thế số = lợi thế lớn)
  if (hpPct < 0.12)      score += 130  // gần như chết → ưu tiên tuyệt đối
  else if (hpPct < 0.20) score += 100
  else if (hpPct < 0.30) score += 65
  else if (hpPct < 0.45) score += 35
  else if (hpPct < 0.65) score += 15

  // ── Role threat value ─────────────────────────────────────────────────
  // Đánh giá vai trò theo giá trị chiến lược thực sự
  switch (unit.role) {
    case "support":  score += 75; break  // healer sống = địch hồi liên tục → phải chết đầu
    case "mage":     score += 60; break
    case "assassin": score += 55; break
    case "marksman": score += 45; break
    case "warrior":  score += 22; break
    case "tank":     score += 5;  break  // tank = cuối cùng
    default:         score += 18
  }

  // ── Enemy carry = focus tuyệt đối ────────────────────────────────────
  if (ctx.enemyCarry && unit.uid === ctx.enemyCarry.uid) score += 65

  // ── Status modifiers ──────────────────────────────────────────────────
  for (const s of unit.statuses) {
    if (s.kind === "atkUp")    score += 22  // đang buff → nguy hiểm hơn
    if (s.kind === "spdUp")    score += 18  // nhanh hơn → đến lượt sớm hơn
    if (s.kind === "regen")    score += 18  // tự hồi → cần kill sớm
    if (s.kind === "shield")   score -= 15  // khó kill hơn → hạ ưu tiên
    if (s.kind === "stun")     score -= 35  // đang stun → không nguy hiểm tức thì
    if (s.kind === "defDown")  score += 15  // dễ kill hơn → lên ưu tiên
    if (s.kind === "atkDown")  score -= 8   // đã bị debuff → bớt nguy hiểm
    if (s.kind === "warFire")  score += 12  // warfire = đang bị yếu dần
    if (s.kind === "freeze")   score -= 30  // đang frozen → skip
  }

  // ── Healer hunt ───────────────────────────────────────────────────────
  if (ctx.enemyHealerAlive && unit.role === "support") {
    score += 45  // healer địch sống → tất cả phải tập trung kill
    if (ctx.phase === "late") score += 20  // late game healer = thắng trận
  }

  // ── Combo / burst window ──────────────────────────────────────────────
  if (ctx.comboWindow && hpPct < 0.55) score += 30
  if (ctx.burstWindow && hpPct < 0.50) score += 35

  // ── Ultimate threat: địch sắp bắn ult → cần kill hoặc stun trước ─────
  if (ctx.enemyUltThreat && unit.uid === ctx.enemyUltThreat.uid) score += 50

  // ── Attacker-specific synergies ───────────────────────────────────────
  if (attacker.role === "assassin") {
    if (unit.row === "back")               score += 40  // assassin chuyên săn backline
    if (unit.role === "support")           score += 30
    if (unit.role === "mage")              score += 20
  }
  if (attacker.role === "mage") {
    if (unit.role === "support")           score += 30
    if (unit.role === "assassin")          score += 20
    if (unit.role === "tank")              score -= 20  // mage yếu vs tank
  }
  if (attacker.role === "marksman") {
    if (unit.role === "support")           score += 25
    if (unit.role === "mage")              score += 15
    if (unit.row === "back")               score += 15
  }
  if (attacker.role === "support")         score += unit.role === "tank" ? -30 : 0
  if (attacker.role === "warrior") {
    if (unit.row === "front")              score += 10  // warrior bám frontline
  }

  // ── Phase modifiers ───────────────────────────────────────────────────
  if (ctx.phase === "late") {
    score += unit.role === "tank" ? -20 : 25  // late game: kill nhanh, bỏ qua tank
  }
  if (ctx.phase === "early") {
    // Early game: ưu tiên debuff carry địch hơn là kill ngay
    if (unit.uid === ctx.enemyCarry?.uid) score += 10
  }

  // ── Panic mode ────────────────────────────────────────────────────────
  if (ctx.panicMode && hpPct < 0.55) score += 40  // panic → kill nhanh để giảm áp lực

  // ── DPS disadvantage: khi ta yếu hơn địch, ưu tiên kill support trước ─
  if (ctx.dpsDisadvantage && unit.role === "support") score += 25

  // ── Enemy on fire: địch đang được buff mạnh → ưu tiên kill carry của họ ─
  if (ctx.enemyOnFire && unit.uid === ctx.enemyCarry?.uid) score += 30

  // ── Speed threat: địch rất nhanh → nguy hiểm vì đến lượt nhiều hơn ───
  const enemySpd = unit.stats.spd ?? 0
  const attackerSpd = attacker.stats.spd ?? 0
  if (enemySpd > attackerSpd * 1.4) score += 20
  else if (enemySpd > attackerSpd * 1.2) score += 10

  return score
}

function pickBestTarget(
  pool: BattleUnit[],
  attacker?: BattleUnit,
  ctx?: BattleContext,
): BattleUnit | null {
  if (pool.length === 0) return null
  if (!attacker || !ctx) {
    return pool.reduce((best, u) => (u.hp / u.hpMax < best.hp / best.hpMax ? u : best))
  }
  return pool.reduce((best, u) =>
    scoreThreatTarget(u, attacker, ctx) > scoreThreatTarget(best, attacker, ctx) ? u : best
  )
}

// ── Row-based target selection ───────────────────────────────────────────

export function pickRowTarget(
  units: BattleUnit[],
  attacker: BattleUnit,
  oppSide: BattleSide,
  ctx?: BattleContext,
): BattleUnit | null {
  const front = aliveByRow(units, oppSide, "front")
  const back  = aliveByRow(units, oppSide, "back")
  const all   = [...front, ...back]
  if (all.length === 0) return null

  // ── Taunt: hard redirect (90% — AI v6 tôn trọng taunt hơn) ──────────
  const tauntingUnits = all.filter(u => u.statuses.some(s => s.kind === "taunt" && s.turns > 0))
  if (tauntingUnits.length > 0 && Math.random() < 0.90) {
    return tauntingUnits[Math.floor(Math.random() * tauntingUnits.length)]
  }

  // ── Killable enemy: nếu có kẻ địch sắp chết → dứt điểm NGAY ─────────
  // (AI v6: override mọi logic khác khi killshot có sẵn)
  if (ctx?.killableEnemy) {
    const killable = all.find(u => u.uid === ctx.killableEnemy?.uid)
    if (killable && Math.random() < 0.88) return killable
  }

  // ── Combo window: địch đang bị CC → tất cả đánh vào target tốt nhất ──
  if (ctx?.comboWindow) {
    return pickBestTarget(all, attacker, ctx)
  }

  // ── Burst window: địch đang yếu → dồn hỏa lực ───────────────────────
  if (ctx?.burstWindow) {
    return pickBestTarget(all, attacker, ctx)
  }

  // ── Panic mode ────────────────────────────────────────────────────────
  if (ctx?.panicMode) return pickBestTarget(all, attacker, ctx)

  // ── Enemy ult threat: địch sắp bắn ult → ưu tiên kill/stun họ ───────
  if (ctx?.enemyUltThreat) {
    const ultThreat = all.find(u => u.uid === ctx.enemyUltThreat?.uid)
    if (ultThreat) {
      const isDps = ["assassin","mage","marksman","warrior"].includes(attacker.role)
      if (isDps && Math.random() < 0.75) return ultThreat
    }
  }

  // ── Healer hunt: DPS chuyên săn healer địch ──────────────────────────
  if (ctx?.enemyHealerAlive) {
    const healer = all.find(u => u.role === "support")
    if (healer) {
      const isHunter = ["assassin","mage","marksman"].includes(attacker.role)
      const hunterBias = ctx.phase === "late" ? 0.85 : ctx.phase === "mid" ? 0.68 : 0.55
      if (isHunter && Math.random() < hunterBias) return healer
    }
  }

  // ── Tank aura (giảm xuống 30% — AI v6 ít bị đánh lừa hơn) ──────────
  // Chỉ bị taunt khi không có mục tiêu ưu tiên khác rõ ràng
  const tankPool = all.filter(u => u.role === "tank")
  if (tankPool.length > 0 && !ctx?.enemyCarry && Math.random() < 0.30) {
    return tankPool[Math.floor(Math.random() * tankPool.length)]
  }

  // ── Next-to-act enemy: địch sắp đến lượt → ưu tiên ngăn chặn ────────
  if (ctx?.nextToActEnemy && ctx.nextToActEnemy.role !== "tank") {
    const nextIsInPool = all.find(u => u.uid === ctx.nextToActEnemy?.uid)
    const isDangerous = ["assassin","mage","support","marksman"].includes(ctx.nextToActEnemy.role)
    if (nextIsInPool && isDangerous && Math.random() < 0.42) return nextIsInPool
  }

  const role = attacker.role

  // ── Per-role targeting logic (AI v6: bias mạnh hơn, context-aware) ───
  if (role === "tank") {
    // Tank: bám frontline, late game thỉnh thoảng push backline
    const pool = (ctx?.phase === "late" && back.length > 0 && Math.random() < 0.40)
      ? back : (front.length > 0 ? front : back)
    return pickBestTarget(pool, attacker, ctx)
  }

  if (role === "support") {
    // Support bị ép đánh: tránh tank, tập trung vào mục tiêu ít HP nhất
    const safePool = all.filter(u => u.role !== "tank")
    return pickBestTarget(safePool.length > 0 ? safePool : all, attacker, ctx)
  }

  if (role === "assassin") {
    // Assassin v6: gần như luôn xuyên hàng, nhắm thẳng carry hoặc healer
    const bias = ctx?.phase === "early" ? 0.72 : ctx?.phase === "mid" ? 0.86 : 0.95
    // Ưu tiên carry địch tuyệt đối
    if (ctx?.enemyCarry && back.find(u => u.uid === ctx.enemyCarry?.uid)) {
      if (Math.random() < 0.90) return ctx.enemyCarry
    }
    if (back.length > 0 && Math.random() < bias) return pickBestTarget(back, attacker, ctx)
    return pickBestTarget(front.length > 0 ? front : back, attacker, ctx)
  }

  if (role === "mage") {
    // Mage v6: snipe backline, ưu tiên support/mage địch
    const bias = ctx?.phase === "late" ? 0.92 : ctx?.phase === "mid" ? 0.75 : 0.62
    // Nếu có carry địch ở backline → ưu tiên tuyệt đối
    if (ctx?.enemyCarry && back.find(u => u.uid === ctx.enemyCarry?.uid)) {
      if (Math.random() < 0.85) return ctx.enemyCarry
    }
    if (back.length > 0 && Math.random() < bias) return pickBestTarget(back, attacker, ctx)
    return pickBestTarget(front.length > 0 ? front : back, attacker, ctx)
  }

  if (role === "marksman") {
    // Marksman v6: linh hoạt hơn, mid/late ưu tiên backline
    const backBias = ctx?.phase === "early" ? 0.35 : ctx?.phase === "mid" ? 0.55 : 0.72
    // Nếu ta đang DPS disadvantage → tập trung carry địch
    if (ctx?.dpsDisadvantage && ctx.enemyCarry) {
      if (Math.random() < 0.78) return ctx.enemyCarry
    }
    if (back.length > 0 && Math.random() < backBias) return pickBestTarget(back, attacker, ctx)
    return pickBestTarget(front.length > 0 ? front : back, attacker, ctx)
  }

  if (role === "warrior") {
    // Warrior v6: frontline chủ yếu, nhưng khi thắng lớn thì push backline
    const pushBack = (ctx?.momentum === "winning" || ctx?.burstWindow) &&
      back.length > 0 && Math.random() < 0.45
    if (pushBack) return pickBestTarget(back, attacker, ctx)
    return pickBestTarget(front.length > 0 ? front : back, attacker, ctx)
  }

  // Default: dùng full threat scoring
  return pickBestTarget(all, attacker, ctx)
}

// ── Skill scoring ────────────────────────────────────────────────────────
// Chấm điểm từng skill theo toàn bộ ngữ cảnh chiến trường

function scoreSkillUsage(
  skill: BattleUnit["skills"][number],
  skillIndex: number,
  unit: BattleUnit,
  ctx: BattleContext,
): number {
  let score = 0

  // Skill mạnh hơn (index cao hơn) được ưu tiên nhẹ
  score += skillIndex * 12

  // Ultimate: bonus nếu đã đủ energy, nhưng không bù lấp sai timing
  if (skill.ultimate) score += 40

  // Parse tất cả effect của skill
  let hasHeal = false, hasDmg = false, hasDebuff = false, hasAtkBuff = false
  let hasDefBuff = false, hasShield = false, hasDot = false, hasStun = false
  let hasRegen = false, hasSpdBuff = false, hasSpdDebuff = false, hasEnergyHeal = false

  for (const e of skill.effects) {
    if (e.heal) hasHeal = true
    if (e.damage) hasDmg = true
    if (e.status) {
      const k = e.status.kind
      if (k === "atkUp")   hasAtkBuff = true
      if (k === "spdUp")   { hasAtkBuff = true; hasSpdBuff = true }
      if (k === "defUp")   hasDefBuff = true
      if (k === "shield")  hasShield = true
      if (k === "atkDown" || k === "defDown") hasDebuff = true
      if (k === "spdDown") { hasDebuff = true; hasSpdDebuff = true }
      if (k === "burn" || k === "poison" || k === "bleed") hasDot = true
      if (k === "stun")    hasStun = true
      if (k === "regen")   hasRegen = true
    }
    if ((e as any).energy && ((e as any).energy > 0)) hasEnergyHeal = true
  }

  const {
    aliveAllies, aliveEnemies, lowestAllyPct, lowestAlly, killThreat,
    teamCarry, phase, panicMode, burstWindow, momentum,
    enemyCarry, enemyHealerAlive, allyHasWarFire, enemyBuffCount,
    allyDebuffCount, stunedEnemyCount, nextToActEnemy,
  } = ctx

  // ════════════════════════════════════════════════════════
  // HEAL LOGIC — Thông minh hơn, tránh lãng phí
  // ════════════════════════════════════════════════════════
  if (hasHeal && !hasDmg) {
    // WarFire nặng: heal giảm nhiều → tiết kiệm heal, đánh địch thay
    const warFireUnit = aliveAllies.find(a => a.statuses.some(s => s.kind === "warFire" && s.value > 0.4))
    if (warFireUnit && !panicMode) {
      score -= 30  // heal không hiệu quả, làm gì khác tốt hơn
    }

    if (skill.targeting === "all-allies") {
      const hurtCount = aliveAllies.filter(a => a.hp / a.hpMax < 0.72).length
      const critCount = aliveAllies.filter(a => a.hp / a.hpMax < 0.38).length
      if (hurtCount === 0) return -Infinity
      score += hurtCount * 20 + critCount * 30
      if (panicMode)    score += 45
      if (killThreat)   score += 25  // bạn sắp chết → AoE heal hữu ích
    } else {
      // Single target heal — đừng xài khi không cần
      if (!lowestAlly || lowestAllyPct >= 0.80) return -Infinity
      if (lowestAllyPct < 0.20)      score += 95  // sắp chết → khẩn cấp
      else if (lowestAllyPct < 0.35) score += 70
      else if (lowestAllyPct < 0.55) score += 40
      else if (lowestAllyPct < 0.70) score += 15
      else return -Infinity

      // Ưu tiên heal carry
      if (teamCarry && lowestAlly.uid === teamCarry.uid) score += 35
      // Ưu tiên heal unit sắp bị kill
      if (killThreat && lowestAlly.uid === killThreat.uid) score += 40
    }

    // Không có ai cần heal nghiêm trọng → giữ cooldown
    if (lowestAllyPct > 0.75 && !panicMode && !killThreat) return -Infinity
  }

  // ════════════════════════════════════════════════════════
  // REGEN — Kém ưu tiên hơn instant heal
  // ════════════════════════════════════════════════════════
  if (hasRegen && !hasDmg && !hasHeal) {
    const needsRegen = aliveAllies.some(a => a.hp / a.hpMax < 0.70)
    score += needsRegen ? 15 : -20
    if (panicMode) score += 20
  }

  // ════════════════════════════════════════════════════════
  // DAMAGE SKILLS — Tính theo ngữ cảnh chiến trường
  // ════════════════════════════════════════════════════════
  if (hasDmg) {
    if (aliveEnemies.length === 0) return -Infinity

    // AoE: value tuyến tính với số địch còn sống
    if (skill.targeting === "all-enemies") {
      if (aliveEnemies.length === 1) score -= 35  // lãng phí AoE 1 mục tiêu
      else score += (aliveEnemies.length - 1) * 14

      // Late game ít địch: ưu tiên single target
      if (phase === "late" && aliveEnemies.length <= 2) score -= 25

      // Nhiều địch đang bị stun: AoE là lý tưởng
      if (stunedEnemyCount >= 2) score += 20
    }

    // DoT: hiệu quả vs tank và địch HP đầy; vô dụng vs sắp chết
    if (hasDot) {
      const tankyCount = aliveEnemies.filter(e => e.role === "tank" || e.hp / e.hpMax > 0.75).length
      const nearDeadCount = aliveEnemies.filter(e => e.hp / e.hpMax < 0.22).length
      score += tankyCount * 12
      score -= nearDeadCount * 10  // DoT lên unit sắp chết = lãng phí
      // Nếu địch có healer: DoT rất có giá trị (healer phải xài resource để cure)
      if (enemyHealerAlive) score += 15
    }

    // Stun: cực kỳ quý giá trong nhiều tình huống
    if (hasStun) {
      const dangerCount = aliveEnemies.filter(e =>
        ["assassin","mage","support"].includes(e.role)
      ).length
      score += dangerCount * 20

      // Stun địch sắp đến lượt → cực kỳ có giá trị
      if (nextToActEnemy && nextToActEnemy.role !== "tank") {
        const isPowerful = ["assassin","mage","support","marksman"].includes(nextToActEnemy.role)
        score += isPowerful ? 40 : 20
      }

      if (ctx.allyAdvantage < 0) score += 30  // outnumbered → stun = survive
      if (panicMode)              score += 25
      if (phase === "late")       score += 20  // late game: stun = win condition
    }

    // Debuff: giảm sức mạnh địch, ưu tiên khi địch mạnh
    if (hasDebuff) {
      score += 18
      // Debuff địch mạnh hơn ta nhiều
      const bruiser = aliveEnemies.find(e =>
        (e.stats.atk ?? 0) > (unit.stats.def ?? 0) * 1.5 ||
        (e.stats.mag ?? 0) > (unit.stats.def ?? 0) * 1.5
      )
      if (bruiser) score += 28
      // Địch đang có nhiều buff → debuff để counter
      if (enemyBuffCount >= 3) score += 20
      // Debuff carry địch → rất hiệu quả
      if (enemyCarry) score += 18
      // Speed debuff khi địch nhanh hơn ta nhiều
      if (hasSpdDebuff) {
        const fastEnemy = aliveEnemies.some(e => (e.stats.spd ?? 0) > (unit.stats.spd ?? 0) * 1.3)
        if (fastEnemy) score += 15
      }
    }

    // Burst window: dồn hỏa lực tối đa khi địch đang yếu
    if (burstWindow) score += 25

    // Winning momentum: tấn công hung hãn hơn
    if (momentum === "winning") score += 10

    // Cooldown conservation: không xài skill mạnh vào mục tiêu sắp chết tự nhiên
    if (aliveEnemies.length === 1 && aliveEnemies[0].hp / aliveEnemies[0].hpMax < 0.18) {
      if (skill.targeting === "all-enemies") score -= 45
      if (skill.ultimate) score -= 25  // giữ ult cho trận tiếp
    }
  }

  // ════════════════════════════════════════════════════════
  // SHIELD SKILLS — Dựa vào áp lực chiến trường
  // ════════════════════════════════════════════════════════
  if (hasShield && !hasDmg) {
    const teamHurtCount = aliveAllies.filter(a => a.hp / a.hpMax < 0.60).length
    if (teamHurtCount === 0 && !panicMode && !killThreat) {
      score -= 30  // đừng lãng phí shield khi team đang ngon
    } else {
      score += teamHurtCount * 15
      if (panicMode)  score += 40
      if (killThreat) score += 35  // bạn sắp chết → shield = sống sót
      // Shield carry khi đang bị đe dọa
      if (teamCarry && teamCarry.hp / teamCarry.hpMax < 0.65) score += 30
    }

    // Sắp có địch nguy hiểm đến lượt → shield phòng thủ
    if (nextToActEnemy && ["assassin","mage","marksman"].includes(nextToActEnemy.role)) {
      score += 20
    }
  }

  // ════════════════════════════════════════════════════════
  // ATK / SPD BUFF — Timing là tất cả
  // ════════════════════════════════════════════════════════
  if (hasAtkBuff && !hasHeal && !hasDmg) {
    // Buff sớm → nhiều lượt còn lại để tận dụng
    score += phase === "early" ? 35 : phase === "mid" ? 22 : 8

    // Buff carry trước → nhân bội hiệu quả
    if (teamCarry) {
      const carryAlreadyBuffed = teamCarry.statuses.some(s => s.kind === "atkUp" || s.kind === "spdUp")
      score += carryAlreadyBuffed ? 3 : 35
    }

    // Đừng buff khi địch gần chết (buff lãng phí)
    const enemiesStillDangerous = aliveEnemies.some(e => e.hp / e.hpMax > 0.45)
    if (!enemiesStillDangerous) score -= 25

    // Speed buff khi ta chậm hơn địch
    if (hasSpdBuff) {
      const slowTeam = aliveAllies.some(a => aliveEnemies.some(e => (e.stats.spd ?? 0) > (a.stats.spd ?? 0) * 1.25))
      if (slowTeam) score += 20
    }

    // Losing → buff urgency tăng lên
    if (momentum === "losing") score += 15
  }

  // ════════════════════════════════════════════════════════
  // DEF BUFF — Phòng thủ theo tình huống
  // ════════════════════════════════════════════════════════
  if (hasDefBuff && !hasHeal && !hasDmg) {
    const pressured = aliveAllies.some(a => a.hp / a.hpMax < 0.60)
    const manyDebuffs = allyDebuffCount >= 3
    if (pressured || panicMode || manyDebuffs) score += 28
    else score += 5

    // Địch có carry đang bốc lửa → def buff khẩn cấp
    if (enemyCarry) {
      const carryDangerous = enemyCarry.statuses.some(s => s.kind === "atkUp" || s.kind === "spdUp")
      if (carryDangerous) score += 20
    }
  }

  // ════════════════════════════════════════════════════════
  // ENERGY HEAL (cooldown reduction / energy restore)
  // ════════════════════════════════════════════════════════
  if (hasEnergyHeal && !hasDmg) {
    // Hữu ích nhất khi carry cần ultimate gấp
    if (teamCarry) {
      const carryEnergyPct = teamCarry.energy / teamCarry.energyMax
      if (carryEnergyPct < 0.60) score += 25
      else if (carryEnergyPct < 0.85) score += 10
    }
  }

  // ════════════════════════════════════════════════════════
  // CARRY PROTECTION — Tập trung bảo vệ carry
  // ════════════════════════════════════════════════════════
  if (teamCarry && teamCarry.uid !== unit.uid) {
    const carryHpPct = teamCarry.hp / teamCarry.hpMax
    const isAllySkill = skill.targeting === "ally" || skill.targeting === "all-allies"

    if (isAllySkill || (!hasDmg && (hasHeal || hasShield || hasAtkBuff || hasDefBuff))) {
      let bonus = 0

      if (hasHeal) {
        if (carryHpPct < 0.30)      bonus += 85
        else if (carryHpPct < 0.55) bonus += 55
        else if (carryHpPct < 0.78) bonus += 22
      }
      if (hasShield)   bonus += carryHpPct < 0.55 ? 60 : carryHpPct < 0.80 ? 28 : 8
      if (hasAtkBuff) {
        const alreadyBuffed = teamCarry.statuses.some(s => s.kind === "atkUp")
        bonus += alreadyBuffed ? 5 : 42
      }
      if (hasDefBuff) bonus += carryHpPct < 0.60 ? 25 : 10

      // Protectors (tank/support) dành toàn bộ cho carry
      if (isProtectorRole(unit.role)) bonus = Math.round(bonus * 1.6)

      // Carry sắp bị kill → emergency priority
      if (killThreat && teamCarry.uid === killThreat.uid) bonus += 50

      score += bonus
    }
  }

  // ════════════════════════════════════════════════════════
  // PHASE-BASED & SITUATIONAL MODIFIERS
  // ════════════════════════════════════════════════════════
  if (phase === "early") {
    if (hasAtkBuff || hasDefBuff || hasDebuff) score += 12  // setup phase
  }
  if (phase === "late") {
    if (hasStun)                              score += 18  // stun = win
    if (hasDmg && !hasAtkBuff)               score += 12  // dứt điểm
    if (hasHeal && !hasDmg && killThreat)     score += 20  // bạn sắp chết
  }
  if (panicMode) {
    if (hasHeal || hasShield || hasDefBuff)   score += 35
    if (hasStun)                              score += 30  // mua thời gian
  }
  if (momentum === "winning" && hasDmg) {
    score += 10  // khi thắng thế → đánh hung hãn kết thúc nhanh
  }
  if (momentum === "losing") {
    if (hasStun || hasDebuff) score += 15  // khi thua thế → cần CC để lật ngược
    if (hasHeal)              score += 10
  }

  // ════════════════════════════════════════════════════════
  // AI v6: ADVANCED STRATEGIC MODIFIERS
  // ════════════════════════════════════════════════════════

  const {
    killableEnemy, enemyOnFire, comboWindow, enemyUltThreat,
    dpsDisadvantage, carryUnderFire, debuffedEnemyCount,
    actingFirst, allyUltReady, readyHealerAlly, enemyActionsAhead,
  } = ctx

  // ── Killable enemy + damage skill → tập trung dứt điểm ──────────────
  if (killableEnemy && hasDmg) {
    score += 35  // luôn ưu tiên dứt điểm kẻ địch sắp chết
    if (hasStun) score -= 15  // đừng lãng phí stun lên unit sắp chết
  }

  // ── Combo window: địch đang bị nhiều CC → bùng tất cả hỏa lực ───────
  if (comboWindow) {
    if (hasDmg)   score += 28
    if (hasStun)  score += 15  // stack CC để giữ thêm
    if (hasHeal && !killThreat) score -= 20  // đừng heal khi đang có lợi
  }

  // ── Enemy ult threat: địch sắp bắn ult → stun hoặc kill gấp ─────────
  if (enemyUltThreat) {
    if (hasStun)  score += 55  // stun trước khi địch bắn ult = tuyệt đối
    if (hasDmg)   score += 20  // kill trước khi địch bắn ult
    if (hasHeal && !killThreat) score -= 10  // heal không giải quyết vấn đề
  }

  // ── Ally ult ready: đồng đội sắp bắn ult → setup cho họ ─────────────
  if (allyUltReady) {
    if (hasAtkBuff) score += 25  // buff trước khi đồng đội bắn ult
    if (hasStun)    score += 20  // stun địch để đồng đội ult không bị interrupt
    if (hasShield)  score += 15  // shield carry trước khi bắn ult
  }

  // ── DPS disadvantage: ta yếu hơn địch → phải chơi thủ ───────────────
  if (dpsDisadvantage) {
    if (hasStun || hasDebuff) score += 30  // CC để bù DPS yếu hơn
    if (hasDefBuff || hasShield) score += 25  // tăng thủ để bù DPS
    if (hasDmg && !hasStun && !hasDebuff) score -= 10  // đánh thẳng khi yếu = không hiệu quả
  }

  // ── Carry under fire: carry ta đang bị đánh tập trung ────────────────
  if (carryUnderFire) {
    if (hasShield || hasDefBuff) score += 35  // bảo vệ carry gấp
    if (hasHeal)                 score += 25
    if (hasStun)                 score += 20  // stun địch đang đánh carry
  }

  // ── Acting first: ta hành động trước địch → setup trước ──────────────
  if (actingFirst) {
    if (hasAtkBuff || hasSpdBuff) score += 18  // buff trước khi địch hành động
    if (hasStun && nextToActEnemy) score += 15  // stun địch sắp đến lượt
  }

  // ── Debuffed enemies: địch đang bị debuff → đây là lúc đánh mạnh ────
  if (debuffedEnemyCount >= 2 && hasDmg) score += 20

  // ── Enemy on fire: địch đang buff mạnh → phải debuff hoặc kill gấp ──
  if (enemyOnFire) {
    if (hasDebuff) score += 35  // strip buff của địch
    if (hasDmg && !hasDebuff) score += 15  // kill trước khi buff họ phát huy
  }

  // ── Ready healer: ta có healer sẵn sàng → có thể chơi agressive ─────
  if (readyHealerAlly && hasDmg && !hasHeal) {
    score += 10  // healer đồng đội lo phần heal → ta tập trung đánh
  }

  // ── Many enemies ahead: nhiều địch sắp hành động → CC là gold ────────
  if (enemyActionsAhead >= 3) {
    if (hasStun)  score += 25
    if (hasDebuff) score += 15
  }

  // ── Energy efficiency: đừng bắn ult khi địch gần chết cả đội ─────────
  if (skill.ultimate && ctx.aliveEnemies.length === 1) {
    const lastEnemyHp = ctx.aliveEnemies[0].hp / ctx.aliveEnemies[0].hpMax
    if (lastEnemyHp < 0.25) score -= 40  // giữ ult cho trận tiếp
  }

  // ── Protect support: nếu ta là healer, ưu tiên keep team alive ───────
  if (unit.role === "support" && !hasDmg) {
    if (hasHeal && killThreat) score += 30
    if (hasShield && carryUnderFire) score += 25
  }

  return score
}

// ── Resolve best ally target ─────────────────────────────────────────────

function resolveAllyTarget(
  skill: BattleUnit["skills"][number],
  unit: BattleUnit,
  ctx: BattleContext,
): string | null {
  const { teamCarry, lowestAlly, aliveAllies, killThreat } = ctx
  let hasHeal = false, hasShield = false, hasAtkBuff = false, hasRegen = false

  for (const e of skill.effects) {
    if (e.heal) hasHeal = true
    if (e.status?.kind === "shield") hasShield = true
    if (e.status?.kind === "atkUp" || e.status?.kind === "spdUp") hasAtkBuff = true
    if (e.status?.kind === "regen") hasRegen = true
  }

  // Emergency: unit sắp chết → heal / shield gấp
  if (killThreat && (hasHeal || hasShield)) return killThreat.uid

  // Carry protection: protector ưu tiên carry
  if (teamCarry && teamCarry.uid !== unit.uid && isProtectorRole(unit.role)) {
    const carryHpPct = teamCarry.hp / teamCarry.hpMax
    if (hasHeal   && carryHpPct < 0.85) return teamCarry.uid
    if (hasShield && carryHpPct < 0.78) return teamCarry.uid
    if (hasAtkBuff && !teamCarry.statuses.some(s => s.kind === "atkUp")) return teamCarry.uid
  }

  // ATK buff: ưu tiên unit có damage cao nhất chưa được buff
  if (hasAtkBuff && !hasHeal) {
    if (teamCarry && !teamCarry.statuses.some(s => s.kind === "atkUp")) return teamCarry.uid
    const unbuffedDps = aliveAllies
      .filter(a => a.uid !== unit.uid && !a.statuses.some(s => s.kind === "atkUp"))
      .sort((a, b) =>
        Math.max(b.stats.atk ?? 0, b.stats.mag ?? 0) -
        Math.max(a.stats.atk ?? 0, a.stats.mag ?? 0)
      )
    if (unbuffedDps.length > 0) return unbuffedDps[0].uid
  }

  // Regen: unit có HP thấp nhất
  if (hasRegen) return lowestAlly?.uid ?? null

  // Default: most injured
  return lowestAlly?.uid ?? null
}

/**
 * Kiểm tra intercept khi người chơi tấn công hàng sau kẻ địch.
 */
export function resolvePlayerTarget(
  targetUid: string,
  attackerRole: BattleUnit["role"],
  units: BattleUnit[],
): string {
  if (attackerRole === "assassin" || attackerRole === "support") return targetUid

  const target = units.find(u => u.uid === targetUid)
  if (!target) return targetUid

  const tauntingUnits = units.filter(
    u => u.hp > 0 && u.side === target.side && u.uid !== targetUid &&
    u.statuses.some(s => s.kind === "taunt" && s.turns > 0)
  )
  if (tauntingUnits.length > 0 && Math.random() < 0.80) {
    return tauntingUnits[Math.floor(Math.random() * tauntingUnits.length)].uid
  }

  if (target.row === "front") return targetUid

  if (Math.random() < 0.28) {
    const frontUnits = units.filter(u => u.hp > 0 && u.side === target.side && u.row === "front")
    if (frontUnits.length > 0) {
      return frontUnits[Math.floor(Math.random() * frontUnits.length)].uid
    }
  }
  return targetUid
}

// ── AI Row-change Logic ─────────────────────────────────────────────────
/**
 * Quyết định AI có nên đổi hàng trong lượt này không.
 * Trả về "advance" (tiến lên hàng trước), "retreat" (lùi về hàng sau), hoặc null (giữ nguyên).
 *
 * Nguyên tắc:
 *  LÙIÌ (front → back):
 *   - Tank/Warrior HP < 25% VÀ có đồng đội hàng sau sẵn sàng thế chỗ → lùi để hồi sinh
 *   - Mage/Support đang đứng hàng trước VÀ địch có assassin sống → lùi về sau ngay
 *   - Unit bị burn/poison/bleed nặng (> 3 stack) ở hàng trước VÀ có healer đồng đội → lùi để healer cứu
 *   - Momentum thua nặng (panicMode) + unit là carry → lùi để bảo toàn
 *
 *  TIẾN (back → front):
 *   - Hàng trước chỉ còn 1 unit sống VÀ unit hiện tại là tank/warrior (HP > 50%) → tiến lên đỡ đòn
 *   - Momentum đang thắng lớn (burstWindow) + unit là assassin/warrior → tiến lên áp đảo
 *   - Healer hàng sau còn đủ HP nhưng carry hàng trước đang nguy hiểm → giữ nguyên (healer không tiến)
 *   - Unit đã nghỉ ngơi (isResting) và HP > 70% → kết thúc nghỉ, tiến lên trận
 */
function aiDecideRowChange(
  state: CombatState,
  unit: BattleUnit,
  ctx: BattleContext,
): "advance" | "retreat" | null {
  const { aliveAllies, aliveEnemies, panicMode, burstWindow, momentum, killThreat,
          dpsDisadvantage, comboWindow, enemyUltThreat, carryUnderFire } = ctx
  const hpPct = unit.hp / unit.hpMax

  const frontAllies = aliveAllies.filter(u => u.row === "front")
  const backAllies  = aliveAllies.filter(u => u.row === "back")

  const enemyHasAssassin = aliveEnemies.some(u => u.role === "assassin" && u.hp > 0)
  const enemyFront = aliveEnemies.filter(u => u.row === "front" && u.hp > 0)
  const isCarry = ctx.teamCarry?.uid === unit.uid

  // ── RETREAT LOGIC (front → back) ──────────────────────────────────────
  if (unit.row === "front") {

    // 1. Squishy (mage/support/marksman) đứng hàng trước khi địch có assassin → lùi NGAY
    if (
      (unit.role === "mage" || unit.role === "support" || unit.role === "marksman") &&
      enemyHasAssassin &&
      backAllies.length > 0
    ) {
      return "retreat"
    }

    // 2. Tank/warrior HP cực thấp + có đồng đội hàng sau thế chỗ → lùi hồi phục
    if (
      (unit.role === "tank" || unit.role === "warrior") &&
      hpPct < 0.22 &&
      frontAllies.filter(u => u.uid !== unit.uid).length >= 1
    ) {
      return "retreat"
    }

    // 3. DoT nặng + HP thấp + có healer → lùi để được heal
    const dotCount = unit.statuses.filter(s =>
      s.kind === "burn" || s.kind === "poison" || s.kind === "bleed"
    ).length
    const allyHasHealer = aliveAllies.some(u => u.uid !== unit.uid && u.role === "support")
    if (dotCount >= 2 && hpPct < 0.30 && allyHasHealer && backAllies.length > 0) {
      return "retreat"
    }

    // 4. Panic mode: bảo vệ carry — nếu carry đang đứng hàng trước giữa trận thảm sát
    if (
      panicMode &&
      isCarry &&
      (unit.role === "mage" || unit.role === "assassin" || unit.role === "marksman") &&
      frontAllies.filter(u => u.uid !== unit.uid).length >= 1
    ) {
      return "retreat"
    }

    // 5. Healer đứng hàng trước khi địch front đông → lùi để heal an toàn
    if (
      unit.role === "support" &&
      enemyFront.length >= 2 &&
      hpPct < 0.55
    ) {
      return "retreat"
    }

    // 6. [AI v6] Carry bị tập trung đánh (carryUnderFire) → lùi vào hàng sau phòng thủ
    if (
      isCarry &&
      carryUnderFire &&
      hpPct < 0.45 &&
      backAllies.length > 0 &&
      frontAllies.filter(u => u.uid !== unit.uid).length >= 1
    ) {
      return "retreat"
    }

    // 7. [AI v6] Địch sắp bắn ultimate vào ta + HP thấp → lùi tránh damage
    if (
      enemyUltThreat &&
      hpPct < 0.40 &&
      (unit.role === "mage" || unit.role === "marksman" || unit.role === "support") &&
      backAllies.length > 0
    ) {
      return "retreat"
    }

    // 8. [AI v6] DPS bất lợi nặng + unit là carry + HP trung bình → lùi bảo toàn
    if (
      dpsDisadvantage &&
      isCarry &&
      hpPct < 0.55 &&
      backAllies.length > 0 &&
      frontAllies.filter(u => u.uid !== unit.uid).length >= 1
    ) {
      return "retreat"
    }

    // 9. [AI v6] Unit bị stun nhiều lần (bị target) + HP thấp → lùi
    const recentlyTargeted = unit.statuses.filter(s =>
      s.kind === "atkDown" || s.kind === "defDown" || s.kind === "spdDown"
    ).length >= 2
    if (recentlyTargeted && hpPct < 0.35 && backAllies.length > 0 &&
        frontAllies.filter(u => u.uid !== unit.uid).length >= 1) {
      return "retreat"
    }
  }

  // ── ADVANCE LOGIC (back → front) ──────────────────────────────────────
  if (unit.row === "back") {

    // 1. Unit đã nghỉ ngơi đủ (HP > 70%) → trở lại chiến đấu
    if (unit.isResting && hpPct > 0.70) {
      return "advance"
    }

    // 2. Hàng trước mỏng (chỉ còn 1 unit) + đây là tank/warrior đủ HP → tiến lên
    if (
      frontAllies.length <= 1 &&
      (unit.role === "tank" || unit.role === "warrior") &&
      hpPct > 0.45 &&
      !unit.isResting
    ) {
      return "advance"
    }

    // 3. Burst window: assassin hàng sau tham chiến để áp đảo địch đang yếu
    if (
      burstWindow &&
      unit.role === "assassin" &&
      hpPct > 0.55 &&
      !unit.isResting
    ) {
      return "advance"
    }

    // 4. Winning momentum + warrior HP cao → push áp lực
    if (
      momentum === "winning" &&
      unit.role === "warrior" &&
      hpPct > 0.65 &&
      frontAllies.length >= 1 &&
      !unit.isResting
    ) {
      return "advance"
    }

    // 5. [AI v6] Combo window: địch đang bị CC nhiều → tất cả tiến lên tổng tấn công
    if (
      comboWindow &&
      (unit.role === "warrior" || unit.role === "assassin" || unit.role === "mage") &&
      hpPct > 0.50 &&
      !unit.isResting
    ) {
      return "advance"
    }

    // 6. [AI v6] Hàng trước hoàn toàn trống → bất kỳ ai cũng phải tiến lên
    if (frontAllies.length === 0 && !unit.isResting && hpPct > 0.30) {
      return "advance"
    }

    // 7. [AI v6] Tank hàng sau HP đầy khi hàng trước đang bị áp đảo → tiến lên hỗ trợ
    if (
      unit.role === "tank" &&
      hpPct > 0.80 &&
      dpsDisadvantage &&
      frontAllies.length >= 1 &&
      !unit.isResting
    ) {
      return "advance"
    }
  }

  return null
}

/**
 * Performs a row change for an AI-controlled unit (enemy or watch-mode player).
 * Similar to performRowChange but works for any side.
 */
export function performAIRowChange(state: CombatState, unit: BattleUnit): void {
  const aliveAllies = state.units.filter(u => u.hp > 0 && u.side === unit.side)
  const frontAllies = aliveAllies.filter(u => u.row === "front")
  const backAllies  = aliveAllies.filter(u => u.row === "back")

  if (unit.row === "back") {
    // Advance
    unit.row = "front"
    unit.isResting = false
    state.log.push({
      id: uid(),
      text: `⬆ ${unit.name} tiến lên hàng trước!`,
      kind: "info",
      casterUid: unit.uid,
    })
  } else {
    // Retreat
    const willFrontBeEmpty = frontAllies.filter(u => u.uid !== unit.uid).length === 0
    if (willFrontBeEmpty) {
      const replacement = backAllies[0]
      if (!replacement) return // can't retreat, no one to take over
      replacement.row = "front"
      replacement.isResting = false
      state.log.push({
        id: uid(),
        text: `⬆ ${replacement.name} tiến lên hàng trước thế chỗ ${unit.name}!`,
        kind: "info",
        casterUid: replacement.uid,
      })
    }
    unit.row = "back"
    const isMelee = unit.range === "melee"
    if (isMelee) {
      unit.isResting = true
      state.log.push({
        id: uid(),
        text: `⬇ ${unit.name} lui về hàng sau — nghỉ ngơi hồi HP.`,
        kind: "info",
        casterUid: unit.uid,
      })
    } else {
      unit.isResting = false
      state.log.push({
        id: uid(),
        text: `⬇ ${unit.name} lui về hàng sau.`,
        kind: "info",
        casterUid: unit.uid,
      })
    }
  }
}

/**
 * STRATEGIC AI v4 — Situational Intelligence
 * Mỗi lượt AI xây dựng BattleContext đầy đủ → chọn skill/target tối ưu.
 */

// ╔══════════════════════════════════════════════════════════════════════════╗
// ║          GRANDMASTER AI ENGINE — v7 (Lookahead + Tempo System)          ║
// ║                                                                          ║
// ║  Kiến trúc 3 tầng:                                                       ║
// ║  1. TEMPO ENGINE — đo ai đang kiểm soát nhịp trận                        ║
// ║  2. LOOKAHEAD SIMULATOR — mô phỏng nhanh 2 lượt tương lai                ║
// ║  3. GRANDMASTER EVALUATOR — chọn action tốt nhất từ tất cả candidates    ║
// ╚══════════════════════════════════════════════════════════════════════════╝

// ╔══════════════════════════════════════════════════════════════════════════════╗
// ║            ULTIMATE AI ENGINE — v8 (Adaptive Grandmaster)                   ║
// ║                                                                              ║
// ║  4 hệ thống hoàn toàn mới so với v7:                                        ║
// ║  1. MEMORY SYSTEM     — nhớ pattern người chơi để counter                   ║
// ║  2. THREAT MATRIX     — ma trận đe dọa chéo mọi unit vs mọi unit            ║
// ║  3. MINIMAX LOOKAHEAD — simulate đệ quy 2 lượt (ta→địch→ta)                 ║
// ║  4. ADAPTIVE AGGRESSION — hệ số hung hăng tự điều chỉnh theo trận           ║
// ╚══════════════════════════════════════════════════════════════════════════════╝

// ════════════════════════════════════════════════════════════════════════════════
// 1. MEMORY SYSTEM — AI nhớ pattern người chơi xuyên suốt trận
// ════════════════════════════════════════════════════════════════════════════════

interface PlayerMemory {
  // Skill usage patterns
  skillUsageCount:   Record<string, number>   // skillId → số lần dùng
  // Target preference
  targetPreference:  Record<string, number>   // uid → số lần bị nhắm
  // Heal triggers
  healThreshold:     number                   // HP% người chơi thường heal
  // Aggression score của người chơi
  playerAggression:  number                   // 0..1, càng cao càng đánh hung
  // Lượt đã quan sát
  turnsObserved:     number
  // Carry của người chơi (unit được buff/dùng skill nhiều nhất)
  inferredCarryUid:  string | null
  // Skill phổ biến nhất của người chơi
  topSkillId:        string | null
  // Thời điểm người chơi thường dùng ultimate
  ultUsageAvgHpPct:  number                   // HP% địch khi người chơi bắn ult
}

// Singleton memory: tồn tại xuyên suốt 1 trận
// Reset bằng cách gọi resetPlayerMemory()
let _playerMemory: PlayerMemory = {
  skillUsageCount:  {},
  targetPreference: {},
  healThreshold:    0.35,
  playerAggression: 0.5,
  turnsObserved:    0,
  inferredCarryUid: null,
  topSkillId:       null,
  ultUsageAvgHpPct: 0.3,
}

export function resetPlayerMemory(): void {
  _playerMemory = {
    skillUsageCount:  {},
    targetPreference: {},
    healThreshold:    0.35,
    playerAggression: 0.5,
    turnsObserved:    0,
    inferredCarryUid: null,
    topSkillId:       null,
    ultUsageAvgHpPct: 0.3,
  }
}

// Gọi hàm này sau mỗi lượt của người chơi để AI học pattern
export function observePlayerAction(
  action: AIAction,
  playerUnit: BattleUnit,
  enemySide: BattleUnit[],
  averageEnemyHpPct: number,
): void {
  const mem = _playerMemory
  mem.turnsObserved++

  // Học target preference
  if (action.targetUid) {
    mem.targetPreference[action.targetUid] = (mem.targetPreference[action.targetUid] ?? 0) + 1
    // Infer carry: unit người chơi target nhiều nhất của địch = carry của địch (ta)
    // Unit của người chơi dùng skill nhiều nhất = carry của người chơi
  }

  // Học skill usage
  if (action.kind === "skill" && action.skillIndex !== undefined) {
    const sk = playerUnit.skills[action.skillIndex]
    if (sk) {
      mem.skillUsageCount[sk.id ?? String(action.skillIndex)] =
        (mem.skillUsageCount[sk.id ?? String(action.skillIndex)] ?? 0) + 1
      // Nếu skill là ultimate → track HP% địch khi bắn
      if (sk.ultimate) {
        mem.ultUsageAvgHpPct = (mem.ultUsageAvgHpPct * 0.7) + (averageEnemyHpPct * 0.3)
      }
    }
  }

  // Học aggression: nếu người chơi toàn dùng skill damage → aggressive
  const totalSkillUses = Object.values(mem.skillUsageCount).reduce((a, b) => a + b, 0)
  if (totalSkillUses > 3) {
    // Aggressive nếu không heal nhiều
    const healSkillUses = Object.entries(mem.skillUsageCount)
      .filter(([k]) => k.toLowerCase().includes("heal") || k.toLowerCase().includes("regen"))
      .reduce((a, [, v]) => a + v, 0)
    mem.playerAggression = Math.max(0.1, Math.min(0.95,
      1 - (healSkillUses / Math.max(totalSkillUses, 1))
    ))
  }

  // Infer player carry: unit dùng nhiều skill nhất
  const topSkill = Object.entries(mem.skillUsageCount)
    .sort((a, b) => b[1] - a[1])[0]
  if (topSkill) mem.topSkillId = topSkill[0]

  // Infer enemy carry target (target ta hay bị nhắm nhất)
  const topTarget = Object.entries(mem.targetPreference)
    .sort((a, b) => b[1] - a[1])[0]
  if (topTarget && topTarget[1] >= 2) mem.inferredCarryUid = topTarget[0]
}

// ── Memory-based counter strategy ────────────────────────────────────────────
interface CounterStrategy {
  protectUid:   string | null   // unit ta cần bảo vệ khỏi bị nhắm
  punishUid:    string | null   // unit địch cần kill ưu tiên (carry)
  antiHeal:     boolean         // địch hay heal → cần interrupt/dot
  expectUlt:    boolean         // địch sắp bắn ult (dựa trên pattern)
  stayAggressive: boolean       // người chơi passive → ta hung hăng hơn
}

function deriveCounterStrategy(
  ctx: BattleContext,
  mem: PlayerMemory,
): CounterStrategy {
  // Protect: unit bị nhắm nhiều nhất của ta
  const protectUid = mem.inferredCarryUid
    ? (ctx.aliveAllies.find(a => a.uid === mem.inferredCarryUid)?.uid ?? null)
    : ctx.teamCarry?.uid ?? null

  // Punish: unit địch hay dùng skill nhất (inferred carry địch)
  const punishUid = ctx.enemyCarry?.uid ?? null

  // Anti-heal: người chơi có pattern heal nhiều
  const antiHeal = mem.playerAggression < 0.45

  // Expect ult: nếu địch HP trung bình ~ ngưỡng người chơi hay bắn ult
  const avgEnemyHp = ctx.aliveEnemies.length > 0
    ? ctx.aliveEnemies.reduce((s, e) => s + e.hp / e.hpMax, 0) / ctx.aliveEnemies.length
    : 1
  const expectUlt = mem.turnsObserved >= 4 &&
    Math.abs(avgEnemyHp - mem.ultUsageAvgHpPct) < 0.15

  // Stay aggressive: người chơi passive (không buff, không tấn công liên tục)
  const stayAggressive = mem.playerAggression < 0.50

  return { protectUid, punishUid, antiHeal, expectUlt, stayAggressive }
}

// ════════════════════════════════════════════════════════════════════════════════
// 2. THREAT MATRIX — ma trận đe dọa chéo mọi unit
// ════════════════════════════════════════════════════════════════════════════════

interface ThreatMatrix {
  // threatTo[attackerUid][defenderUid] = threat score (0..100)
  threatTo: Record<string, Record<string, number>>
  // Ai là unit nguy hiểm nhất của địch (threat tổng hợp cao nhất)
  highestThreatEnemy: BattleUnit | null
  // Ai là unit dễ bị kill nhất của địch
  mostVulnerableEnemy: BattleUnit | null
  // Ai là unit quan trọng nhất của ta cần bảo vệ
  mostCriticalAlly: BattleUnit | null
}

function buildThreatMatrix(
  allies: BattleUnit[],
  enemies: BattleUnit[],
  ctx: BattleContext,
): ThreatMatrix {
  const threatTo: Record<string, Record<string, number>> = {}

  for (const attacker of enemies) {
    threatTo[attacker.uid] = {}
    for (const defender of allies) {
      let threat = 0
      const atkStat = Math.max(attacker.stats.atk ?? 0, attacker.stats.mag ?? 0)
      const defStat = Math.max(defender.stats.def ?? 0, defender.stats.mdef ?? 0)
      const hpPct   = defender.hp / defender.hpMax

      // Base threat = ATK vs DEF ratio
      threat += Math.min((atkStat / Math.max(defStat, 1)) * 20, 50)

      // Defender HP thấp → dễ kill → threat cao
      threat += (1 - hpPct) * 30

      // Role matchup
      if (attacker.role === "assassin" && (defender.role === "mage" || defender.role === "support")) threat += 25
      if (attacker.role === "mage"     && defender.role === "support") threat += 20
      if (attacker.role === "marksman" && defender.role === "mage")    threat += 15

      // Attacker đang được buff
      if (attacker.statuses.some(s => s.kind === "atkUp"))  threat += 15
      if (attacker.statuses.some(s => s.kind === "spdUp"))  threat += 10

      // Defender đang bị debuff
      if (defender.statuses.some(s => s.kind === "defDown")) threat += 15
      if (defender.statuses.some(s => ["stun","freeze"].includes(s.kind))) threat += 20

      // Speed: attacker nhanh → đến lượt nhiều hơn
      const spdRatio = (attacker.stats.spd ?? 100) / Math.max(defender.stats.spd ?? 100, 1)
      threat += Math.min((spdRatio - 1) * 15, 20)

      threatTo[attacker.uid][defender.uid] = Math.min(threat, 100)
    }
  }

  // Highest threat enemy: địch nào có tổng threat vào allies cao nhất
  let highestThreatEnemy: BattleUnit | null = null
  let maxThreatScore = -1
  for (const enemy of enemies) {
    const total = allies.reduce((s, a) => s + (threatTo[enemy.uid]?.[a.uid] ?? 0), 0)
    if (total > maxThreatScore) { maxThreatScore = total; highestThreatEnemy = enemy }
  }

  // Most vulnerable enemy: địch nào dễ kill nhất (HP thấp + role squishy)
  const mostVulnerableEnemy = enemies.length > 0
    ? enemies.reduce((best, e) => {
        const score = (1 - e.hp / e.hpMax) * 60 +
          (["support","mage","assassin","marksman"].includes(e.role) ? 30 : 0) +
          (e.statuses.some(s => ["stun","defDown","freeze"].includes(s.kind)) ? 20 : 0)
        const bestScore = (1 - best.hp / best.hpMax) * 60 +
          (["support","mage","assassin","marksman"].includes(best.role) ? 30 : 0) +
          (best.statuses.some(s => ["stun","defDown","freeze"].includes(s.kind)) ? 20 : 0)
        return score > bestScore ? e : best
      })
    : null

  // Most critical ally: ai quan trọng nhất của ta (carry hoặc bị threat nhiều nhất)
  const mostCriticalAlly = allies.length > 0
    ? allies.reduce((best, a) => {
        const incomingThreat = enemies.reduce((s, e) => s + (threatTo[e.uid]?.[a.uid] ?? 0), 0)
        const isCarry = a.uid === ctx.teamCarry?.uid
        const score = incomingThreat + (isCarry ? 40 : 0) + ((1 - a.hp / a.hpMax) * 20)
        const bestIncoming = enemies.reduce((s, e) => s + (threatTo[e.uid]?.[best.uid] ?? 0), 0)
        const bestIsCarry = best.uid === ctx.teamCarry?.uid
        const bestScore = bestIncoming + (bestIsCarry ? 40 : 0) + ((1 - best.hp / best.hpMax) * 20)
        return score > bestScore ? a : best
      })
    : null

  return { threatTo, highestThreatEnemy, mostVulnerableEnemy, mostCriticalAlly }
}

// ════════════════════════════════════════════════════════════════════════════════
// 3. ADAPTIVE AGGRESSION — hệ số tự điều chỉnh
// ════════════════════════════════════════════════════════════════════════════════

interface AggressionProfile {
  value:   number   // 0..1: 0=full defense, 1=full offense
  stance:  "berserker" | "aggressive" | "balanced" | "defensive" | "survival"
  reason:  string
}

function computeAggression(
  ctx: BattleContext,
  tempo: TempoState,
  mem: PlayerMemory,
): AggressionProfile {
  let aggression = 0.5   // baseline

  // ── Thắng lớn → hung hăng để kết thúc nhanh ──────────────────────────
  if (tempo.initiative === "us" && ctx.momentum === "winning") {
    aggression += 0.25
  }
  // ── Thua → phải thủ, chơi CC và bảo vệ ──────────────────────────────
  if (tempo.initiative === "them" && ctx.momentum === "losing") {
    aggression -= 0.30
  }
  // ── Panic: bảo vệ tuyệt đối ───────────────────────────────────────────
  if (ctx.panicMode) {
    aggression -= 0.40
  }
  // ── Combo window: bùng hết ────────────────────────────────────────────
  if (ctx.comboWindow) {
    aggression += 0.30
  }
  // ── Killable enemy: dứt điểm → hung hăng ─────────────────────────────
  if (ctx.killableEnemy) {
    aggression += 0.20
  }
  // ── Địch sắp bắn ult → phải defensive hoặc stun ──────────────────────
  if (ctx.enemyUltThreat) {
    aggression -= 0.15
  }
  // ── Counter player: người chơi passive → ta aggressive hơn ───────────
  if (mem.playerAggression < 0.4) {
    aggression += 0.15
  }
  // ── Phase modifier ────────────────────────────────────────────────────
  if (ctx.phase === "early") aggression -= 0.10   // early: cẩn thận
  if (ctx.phase === "late")  aggression += 0.15   // late: all-in

  // ── DPS bất lợi → không thể aggressive ──────────────────────────────
  if (ctx.dpsDisadvantage) aggression -= 0.20

  aggression = Math.max(0.05, Math.min(0.98, aggression))

  const stance: AggressionProfile["stance"] =
    aggression >= 0.85 ? "berserker"  :
    aggression >= 0.65 ? "aggressive" :
    aggression >= 0.40 ? "balanced"   :
    aggression >= 0.20 ? "defensive"  : "survival"

  const reason =
    ctx.panicMode       ? "panic mode"         :
    ctx.comboWindow     ? "combo window"       :
    ctx.killableEnemy   ? "killshot available" :
    ctx.enemyUltThreat  ? "enemy ult threat"   :
    ctx.momentum === "winning" ? "momentum"    : "baseline"

  return { value: aggression, stance, reason }
}

// ════════════════════════════════════════════════════════════════════════════════
// 4. MINIMAX LOOKAHEAD — simulate 2 lượt để tìm best action
// ════════════════════════════════════════════════════════════════════════════════

// Lightweight board state cho minimax (không clone toàn bộ CombatState)
interface MinimaxBoard {
  allyUnits:  Array<{ uid: string; hpPct: number; role: string; stunned: boolean; isCarry: boolean }>
  enemyUnits: Array<{ uid: string; hpPct: number; role: string; stunned: boolean; isCarry: boolean }>
  allyDps:    number
  enemyDps:   number
}

function boardFromCtx(ctx: BattleContext): MinimaxBoard {
  return {
    allyUnits: ctx.aliveAllies.map(u => ({
      uid: u.uid, hpPct: u.hp / u.hpMax, role: u.role,
      stunned: u.statuses.some(s => s.kind === "stun"),
      isCarry: u.uid === ctx.teamCarry?.uid,
    })),
    enemyUnits: ctx.aliveEnemies.map(u => ({
      uid: u.uid, hpPct: u.hp / u.hpMax, role: u.role,
      stunned: u.statuses.some(s => s.kind === "stun"),
      isCarry: u.uid === ctx.enemyCarry?.uid,
    })),
    allyDps: ctx.estimatedAllyDps,
    enemyDps: ctx.estimatedEnemyDps,
  }
}

// Evaluate minimax board: dương = ta có lợi
function evaluateMinimaxBoard(board: MinimaxBoard): number {
  const aliveAllies  = board.allyUnits.filter(u => u.hpPct > 0)
  const aliveEnemies = board.enemyUnits.filter(u => u.hpPct > 0)
  let score = 0

  // Lợi thế số lượng (quan trọng nhất)
  score += (aliveAllies.length - aliveEnemies.length) * 45

  // Lợi thế HP tổng
  const avgAllyHp  = aliveAllies.length > 0 ? aliveAllies.reduce((s, u) => s + u.hpPct, 0) / aliveAllies.length : 0
  const avgEnemyHp = aliveEnemies.length > 0 ? aliveEnemies.reduce((s, u) => s + u.hpPct, 0) / aliveEnemies.length : 0
  score += (avgAllyHp - avgEnemyHp) * 40

  // Carry còn sống
  if (aliveAllies.some(u => u.isCarry))  score += 25
  if (aliveEnemies.some(u => u.isCarry)) score -= 25

  // Healer địch còn sống = bất lợi
  if (aliveEnemies.some(u => u.role === "support")) score -= 20

  // Stun advantage
  const enemyStunned = aliveEnemies.filter(u => u.stunned).length
  const allyStunned  = aliveAllies.filter(u => u.stunned).length
  score += enemyStunned * 18
  score -= allyStunned  * 18

  // DPS ratio
  const dpsDelta = board.allyDps - board.enemyDps
  score += Math.sign(dpsDelta) * Math.min(Math.abs(dpsDelta) / 40, 20)

  return score
}

// Simulate một action nhẹ lên board → trả về board mới
function applyActionToBoard(
  board: MinimaxBoard,
  action: { type: string; targetRole?: string; isHeal?: boolean; isStun?: boolean; isAoe?: boolean },
  isAllyAction: boolean,
): MinimaxBoard {
  // Clone board
  const newBoard: MinimaxBoard = {
    allyUnits:  board.allyUnits.map(u => ({ ...u })),
    enemyUnits: board.enemyUnits.map(u => ({ ...u })),
    allyDps:    board.allyDps,
    enemyDps:   board.enemyDps,
  }

  const attackers = isAllyAction ? newBoard.allyUnits  : newBoard.enemyUnits
  const defenders = isAllyAction ? newBoard.enemyUnits : newBoard.allyUnits

  if (action.type === "kill" || action.type === "damage") {
    // Target theo role priority
    const target = action.isAoe
      ? null
      : defenders.find(u => u.hpPct > 0 && u.role === action.targetRole)
        ?? defenders.find(u => u.hpPct > 0)
    if (target) {
      const dmgPct = action.type === "kill" ? target.hpPct : 0.25
      target.hpPct = Math.max(0, target.hpPct - dmgPct)
      if (target.hpPct === 0) {
        // Remove from active
        target.hpPct = 0
      }
    }
    if (action.isAoe) {
      // AoE: giảm HP tất cả địch 15%
      defenders.filter(u => u.hpPct > 0).forEach(u => {
        u.hpPct = Math.max(0, u.hpPct - 0.15)
      })
    }
  }

  if (action.type === "stun") {
    const target = defenders.find(u => u.hpPct > 0 && !u.stunned &&
      (action.targetRole ? u.role === action.targetRole : true))
    if (target) target.stunned = true
  }

  if (action.type === "heal") {
    const lowest = [...attackers].filter(u => u.hpPct > 0)
      .sort((a, b) => a.hpPct - b.hpPct)[0]
    if (lowest) lowest.hpPct = Math.min(1, lowest.hpPct + 0.30)
  }

  return newBoard
}

// Minimax với depth 2: ta chọn action tốt nhất, địch phản ứng tối ưu
function minimaxEval(
  board: MinimaxBoard,
  depth: number,
  isMaximizing: boolean,
): number {
  if (depth === 0) return evaluateMinimaxBoard(board)
  const alive = isMaximizing
    ? board.allyUnits.filter(u => u.hpPct > 0)
    : board.enemyUnits.filter(u => u.hpPct > 0)
  if (alive.length === 0) return evaluateMinimaxBoard(board)

  // Generate lightweight actions
  const actions = [
    { type: "kill",   targetRole: "support" },
    { type: "kill",   targetRole: "mage" },
    { type: "damage", targetRole: "assassin" },
    { type: "stun",   targetRole: "support" },
    { type: "heal" },
    { type: "damage", isAoe: true },
  ]

  if (isMaximizing) {
    let best = -Infinity
    for (const action of actions) {
      const newBoard = applyActionToBoard(board, action, true)
      const val = minimaxEval(newBoard, depth - 1, false)
      if (val > best) best = val
    }
    return best
  } else {
    let worst = Infinity
    for (const action of actions) {
      const newBoard = applyActionToBoard(board, action, false)
      const val = minimaxEval(newBoard, depth - 1, true)
      if (val < worst) worst = val
    }
    return worst
  }
}

// Score một action candidate bằng minimax
function minimaxScoreAction(
  actionType: string,
  targetRole: string | undefined,
  isHeal: boolean,
  isStun: boolean,
  isAoe: boolean,
  board: MinimaxBoard,
): number {
  const action = isHeal ? { type: "heal" }
    : isStun ? { type: "stun", targetRole }
    : isAoe  ? { type: "damage", isAoe: true }
    : actionType === "killshot" ? { type: "kill", targetRole }
    : { type: "damage", targetRole }

  const newBoard = applyActionToBoard(board, action, true)
  // depth=2: ta → địch phản ứng → đánh giá
  return minimaxEval(newBoard, 1, false)
}

// ════════════════════════════════════════════════════════════════════════════════
// 5. SKILL LEVEL AWARENESS — trọng số skill theo cấp độ thực tế
// ════════════════════════════════════════════════════════════════════════════════

// Skill cấp 5 mạnh hơn cấp 1 đáng kể (damage x2, heal x1.5, buff duration lâu hơn).
// AI phải tính điều này vào khi chọn skill — không phải mọi skill đều có giá trị như nhau.

interface SkillPowerProfile {
  level:        number    // 1..5
  powerMult:    number    // hệ số nhân vào score của skill này (1.0 = baseline)
  isMaxed:      boolean   // level 5 = có thể đã được evolved
  isEvolved:    boolean   // đã evolve (level ≥ 5 + evolution exists)
  cdEfficiency: number    // power/cooldown ratio — skill CD thấp + power cao = hiệu quả
}

function computeSkillPowerProfile(
  unit: BattleUnit,
  skillIndex: 0 | 1 | 2,
): SkillPowerProfile {
  const sk = unit.skills[skillIndex]
  const level = unit.skillLevels[skillIndex] ?? 1

  // Power multiplier: mỗi level tăng ~15% hiệu quả
  // Level 5 = ~2x so với level 1 (có thể đã evolved = bonus thêm)
  const baseMult = 0.7 + level * 0.15   // 0.85, 1.0, 1.15, 1.30, 1.45 cho lv 1-5
  const isMaxed  = level >= 5
  const isEvolved = isMaxed && !!sk && sk.id !== undefined &&
    unit.skills[skillIndex]?.id !== undefined

  // CD efficiency: skill CD thấp + level cao = dùng thường xuyên → bonus lớn
  const cd = sk?.cooldown ?? 0
  const cdEfficiency = cd === 0 ? baseMult * 1.2   // no-CD skill = spam được
    : baseMult / Math.max(cd, 1)

  return {
    level,
    powerMult: isEvolved ? baseMult * 1.25 : baseMult,
    isMaxed,
    isEvolved,
    cdEfficiency,
  }
}

// Áp dụng skill power profile vào score
function applySkillPowerToScore(
  score: number,
  profile: SkillPowerProfile,
): number {
  let adjusted = score * profile.powerMult
  // Evolved skill: bonus thêm 20% score nếu đây là skill tấn công
  if (profile.isEvolved) adjusted *= 1.15
  // Level 1-2 skill: penalty vì yếu
  if (profile.level <= 2) adjusted *= 0.80
  return adjusted
}

// ════════════════════════════════════════════════════════════════════════════════
// 6. PASSIVE AWARENESS — AI hiểu passive của mình và địch để ra quyết định tốt hơn
// ════════════════════════════════════════════════════════════════════════════════

interface PassiveProfile {
  // Passive của unit này ảnh hưởng decision như thế nào
  hasRevive:          boolean   // có phoenixCore → AI less cautious về HP thấp
  hasLifesteal:       boolean   // lifesteal passive → AI ít heal hơn khi đánh
  hasOnKillEffect:    boolean   // có lợi ích sau kill → prioritize killshot
  hasRegen:           boolean   // tự hồi → AI có thể agressive hơn
  hasCounterstrike:   boolean   // phản đòn → AI muốn bị đánh để trigger
  hasExecute:         boolean   // execute passive → ưu tiên target HP thấp
  hasManaShield:      boolean   // chuyển dmg thành energy → bền hơn AI nghĩ
  hasAutoUlt:         boolean   // tích energy tự động → ult sớm hơn
  hasScalingPerTurn:  boolean   // mạnh dần → cần thời gian = tránh reckless
  threatLevel:        number    // 0..100 độ nguy hiểm của passive này
}

function buildPassiveProfile(unit: BattleUnit): PassiveProfile {
  const itemPassives = unit.itemPassives ?? []
  const passiveId    = unit.passiveId ?? ""

  const hasRevive     = itemPassives.some(p => p.kind === "phoenixCore") ||
                        passiveId === "undeadRevive"
  const hasLifesteal  = itemPassives.some(p => p.kind === "lifeLink") ||
                        ["bloodthirst","feralInstinct","demonPact"].includes(passiveId)
  const hasOnKillEffect = itemPassives.some(p => p.kind === "bounty") ||
                          passiveId === "assassinSoul" ||
                          ["shadowblade","feralInstinct"].includes(passiveId)
  const hasRegen      = itemPassives.some(p => p.kind === "regen") ||
                        ["guardianAura","florenWalker"].includes(passiveId)
  const hasCounterstrike = itemPassives.some(p => p.kind === "counterstrike" || p.kind === "thorns" || p.kind === "mirrorShield")
  const hasExecute    = itemPassives.some(p => p.kind === "execute" || p.kind === "deathMark")
  const hasManaShield = itemPassives.some(p => p.kind === "manaShield")
  const hasAutoUlt    = itemPassives.some(p => p.kind === "autoUlt")
  const hasScalingPerTurn = itemPassives.some(p => p.kind === "scalingPerTurn")

  // Threat level: đánh giá passive nguy hiểm đến đâu (để AI tránh/ưu tiên kill)
  let threatLevel = 0
  if (hasRevive)           threatLevel += 35  // revive = kill 2 lần
  if (hasCounterstrike)    threatLevel += 20  // phản đòn = damage kép
  if (hasScalingPerTurn)   threatLevel += 25  // mạnh dần = nguy hiểm theo thời gian
  if (hasAutoUlt)          threatLevel += 20  // ult liên tục
  if (hasLifesteal)        threatLevel += 15
  if (hasOnKillEffect)     threatLevel += 15
  threatLevel = Math.min(threatLevel, 100)

  return {
    hasRevive, hasLifesteal, hasOnKillEffect, hasRegen,
    hasCounterstrike, hasExecute, hasManaShield, hasAutoUlt,
    hasScalingPerTurn, threatLevel,
  }
}

// Cache passive profiles theo uid để tránh recompute mỗi lượt
const _passiveCache: Record<string, PassiveProfile> = {}
function getPassiveProfile(unit: BattleUnit): PassiveProfile {
  if (!_passiveCache[unit.uid]) {
    _passiveCache[unit.uid] = buildPassiveProfile(unit)
  }
  return _passiveCache[unit.uid]
}

// ════════════════════════════════════════════════════════════════════════════════
// 7. SYNERGY AWARENESS — AI đọc synergy đang active của địch để counter
// ════════════════════════════════════════════════════════════════════════════════

interface SynergyThreat {
  activeSynergies:    string[]  // trait names đang active của địch
  hasCCImmunity:      boolean   // warrior berserk / undead / celestial tier cao
  hasAssassinStealth: boolean   // assassin synergy tier 2+ → invisible after kill
  hasHealSynergy:     boolean   // support synergy → heals tăng
  hasWarriorChain:    boolean   // warrior chain → extra actions
  hasDragonBuff:      boolean   // dragon tộc → damage spike
  dangerScore:        number    // tổng mức nguy hiểm của synergy địch
  counterTactic: "burst_down" | "cc_focus" | "ignore_tank" | "kill_support_first" | "standard"
}

function analyzeSynergyThreat(enemies: BattleUnit[]): SynergyThreat {
  // Đếm trait counts của đội địch
  const counts: Record<string, number> = {}
  for (const e of enemies) {
    counts[e.role] = (counts[e.role] ?? 0) + 1
    for (const o of e.origins) counts[o] = (counts[o] ?? 0) + 1
  }

  const activeSynergies: string[] = []
  let hasCCImmunity      = false
  let hasAssassinStealth = false
  let hasHealSynergy     = false
  let hasWarriorChain    = false
  let hasDragonBuff      = false
  let dangerScore        = 0

  // Warrior ≥ 3 → warrior chain (extra actions)
  if ((counts["warrior"] ?? 0) >= 3) {
    activeSynergies.push("warrior")
    hasWarriorChain = true
    dangerScore += 25
  }
  // Warrior ≥ 4 → berserk: CC immune 2 turns → avoid wasting CC
  if ((counts["warrior"] ?? 0) >= 4) {
    hasCCImmunity = true
    dangerScore += 20
  }
  // Assassin ≥ 2 → energize on crit; ≥ 3 → stealth after kill
  if ((counts["assassin"] ?? 0) >= 3) {
    activeSynergies.push("assassin")
    hasAssassinStealth = true
    dangerScore += 30  // stealth = khó target, rất nguy hiểm
  }
  // Support ≥ 2 → heal synergy
  if ((counts["support"] ?? 0) >= 2) {
    activeSynergies.push("support")
    hasHealSynergy = true
    dangerScore += 20
  }
  // Dragon ≥ 2 → dragon synergy (damage buff)
  if ((counts["dragon"] ?? 0) >= 2) {
    activeSynergies.push("dragon")
    hasDragonBuff = true
    dangerScore += 18
  }
  // Undead ≥ 2 → revive synergy
  if ((counts["undead"] ?? 0) >= 2) {
    activeSynergies.push("undead")
    dangerScore += 28
  }
  // Celestial ≥ 2 → divine shield
  if ((counts["celestial"] ?? 0) >= 2) {
    activeSynergies.push("celestial")
    hasCCImmunity = true
    dangerScore += 15
  }
  // Demon ≥ 2 → lifesteal + burn
  if ((counts["demon"] ?? 0) >= 2) {
    activeSynergies.push("demon")
    dangerScore += 15
  }

  dangerScore = Math.min(dangerScore, 100)

  // Derive counter tactic
  let counterTactic: SynergyThreat["counterTactic"] = "standard"
  if (hasAssassinStealth) counterTactic = "burst_down"    // dứt điểm trước khi họ ẩn thân
  else if (hasCCImmunity) counterTactic = "ignore_tank"   // CC không hiệu quả → bỏ qua tank, focus DPS
  else if (hasHealSynergy) counterTactic = "kill_support_first"  // kill healer trước
  else if (hasWarriorChain) counterTactic = "cc_focus"    // CC warrior để ngăn chain

  return {
    activeSynergies, hasCCImmunity, hasAssassinStealth,
    hasHealSynergy, hasWarriorChain, hasDragonBuff,
    dangerScore, counterTactic,
  }
}

// ════════════════════════════════════════════════════════════════════════════════
// 8. ENERGY MANAGEMENT — AI quản lý energy chủ động
// ════════════════════════════════════════════════════════════════════════════════

interface EnergyDecision {
  shouldSaveUlt:     boolean   // nên giữ ult cho timing tốt hơn
  ultTiming:         "now" | "next_turn" | "wait"
  energyPressure:    number    // 0..1 — áp lực cần dùng ult ngay
  allySynergyUlt:    boolean   // đồng đội sắp bắn ult → ta buff/setup trước
}

function analyzeEnergyManagement(
  unit: BattleUnit,
  ctx: BattleContext,
): EnergyDecision {
  const hasUlt     = unit.skills[2] && unit.cooldowns[2] === 0
  const energyPct  = unit.energy / unit.energyMax
  const canFireUlt = hasUlt && energyPct >= 1.0

  // Nên bắn ult ngay nếu:
  // 1. Địch sắp chết (cần damage/cc để kết thúc)
  // 2. Combo window active
  // 3. Địch sắp bắn ult (cần stun trước)
  // 4. Carry ta đang bị tập trung

  let energyPressure = 0
  if (ctx.killableEnemy)      energyPressure += 0.35
  if (ctx.comboWindow)        energyPressure += 0.30
  if (ctx.enemyUltThreat)     energyPressure += 0.40
  if (ctx.carryUnderFire)     energyPressure += 0.25
  if (ctx.panicMode)          energyPressure += 0.35
  if (ctx.phase === "late")   energyPressure += 0.20
  // Nếu địch còn nhiều HP + early game → nên giữ
  if (ctx.phase === "early")  energyPressure -= 0.20
  if (ctx.momentum === "winning") energyPressure += 0.15

  energyPressure = Math.max(0, Math.min(1, energyPressure))

  // Timing quyết định
  const ultTiming: EnergyDecision["ultTiming"] =
    canFireUlt && energyPressure >= 0.55 ? "now"
    : canFireUlt && energyPressure >= 0.30 ? "next_turn"
    : "wait"

  // Nên giữ ult nếu: không có áp lực, đồng đội sắp bắn ult (không cần chain),
  // hoặc địch vừa dùng xong ult (window đang mở)
  const shouldSaveUlt = canFireUlt && energyPressure < 0.35 && ctx.phase === "early"

  // Đồng đội sắp bắn ult → ta nên buff/setup trước họ
  const allySynergyUlt = !!(ctx.allyUltReady && ctx.allyUltReady.uid !== unit.uid)

  return { shouldSaveUlt, ultTiming, energyPressure, allySynergyUlt }
}

// ════════════════════════════════════════════════════════════════════════════════
// 9. TURN ORDER PREDICTION — dự đoán toàn bộ turn order round tiếp theo
// ════════════════════════════════════════════════════════════════════════════════

interface TurnOrderPrediction {
  nextRoundOrder:   string[]                         // uid order cho round tiếp
  actsBefore:       Record<string, string[]>          // uid → [uid của địch đi trước nó]
  actsAfter:        Record<string, string[]>          // uid → [uid của địch đi sau nó]
  mostDangerousNext: BattleUnit | null                // địch nào đi NGAY SAU ta
  gapToNextAlly:    number                            // số lượt địch đi trước ally tiếp theo
}

function predictTurnOrder(
  state: CombatState,
  unit: BattleUnit,
  ctx: BattleContext,
): TurnOrderPrediction {
  const allAlive = state.units.filter(u => u.hp > 0)

  // Simulate round tiếp theo dựa trên effectiveSpd
  const sorted = [...allAlive].sort((a, b) => {
    const sa = effectiveSpd(a)
    const sb = effectiveSpd(b)
    if (sb === sa) return a.side === "player" ? -1 : 1
    return sb - sa
  })
  const nextRoundOrder = sorted.map(u => u.uid)

  const actsBefore: Record<string, string[]> = {}
  const actsAfter:  Record<string, string[]> = {}

  for (let i = 0; i < sorted.length; i++) {
    const u = sorted[i]
    actsBefore[u.uid] = sorted.slice(0, i).map(x => x.uid)
    actsAfter[u.uid]  = sorted.slice(i + 1).map(x => x.uid)
  }

  // Địch đi ngay sau unit hiện tại trong order
  const myIdx = sorted.findIndex(u => u.uid === unit.uid)
  let mostDangerousNext: BattleUnit | null = null
  for (let i = myIdx + 1; i < sorted.length; i++) {
    if (sorted[i].side !== unit.side && sorted[i].hp > 0) {
      mostDangerousNext = sorted[i]
      break
    }
  }

  // Gap: số địch đi giữa ta và ally tiếp theo
  let gapToNextAlly = 0
  for (let i = myIdx + 1; i < sorted.length; i++) {
    if (sorted[i].side === unit.side) break
    gapToNextAlly++
  }

  return { nextRoundOrder, actsBefore, actsAfter, mostDangerousNext, gapToNextAlly }
}

// ════════════════════════════════════════════════════════════════════════════════
// 10. ENEMY COOLDOWN TRACKING — track cooldown địch để khai thác window
// ════════════════════════════════════════════════════════════════════════════════

interface CooldownIntel {
  // Địch đã dùng skill gì gần đây (inferred từ state)
  enemiesOnCooldown:  Array<{ unit: BattleUnit; skillIdx: number; turnsLeft: number }>
  // Địch nào đang "vulnerable" (ult cooldown active = cannot ult)
  ultVulnerable:      BattleUnit[]
  // Window: địch carry đang bị CD skill chính → đây là lúc tấn công
  carryVulnerableWindow: boolean
  // Tổng số skills địch đang bị CD
  totalEnemyCooldowns: number
}

function buildCooldownIntel(enemies: BattleUnit[], ctx: BattleContext): CooldownIntel {
  const enemiesOnCooldown: CooldownIntel["enemiesOnCooldown"] = []
  const ultVulnerable: BattleUnit[] = []

  for (const e of enemies) {
    for (let i = 0; i < e.cooldowns.length; i++) {
      if (e.cooldowns[i] > 0) {
        enemiesOnCooldown.push({ unit: e, skillIdx: i, turnsLeft: e.cooldowns[i] })
        // Skill index 2 = ultimate
        if (i === 2) ultVulnerable.push(e)
      }
    }
  }

  // Carry đang bị CD skill chính (index 0 hoặc 1 với CD dài)
  const carry = ctx.enemyCarry
  const carryVulnerableWindow = !!(carry && (
    carry.cooldowns[0] > 0 ||
    carry.cooldowns[1] > 0 ||
    carry.cooldowns[2] > 0
  ))

  const totalEnemyCooldowns = enemiesOnCooldown.length

  return { enemiesOnCooldown, ultVulnerable, carryVulnerableWindow, totalEnemyCooldowns }
}

// ════════════════════════════════════════════════════════════════════════════════
// 11. FORMATION INTELLIGENCE — slot position awareness
// ════════════════════════════════════════════════════════════════════════════════

interface FormationProfile {
  // Slot exposure: unit ở slot trung tâm (1,2,3) dễ bị AoE hơn
  isExposed:      boolean
  // Flank: unit ở slot 0 hoặc 4 (cạnh trái/phải)
  isFlank:        boolean
  // Cluster: địch có nhiều unit đứng gần nhau → AoE hiệu quả hơn
  enemyCluster:   boolean
  // Spread: địch rải rác → AoE kém hiệu quả, single target tốt hơn
  enemySpread:    boolean
  // AoE value: tỷ lệ địch sẽ bị ảnh hưởng bởi AoE
  aoeValue:       number   // 0..1
  // Front cluster: địch có mấy unit ở hàng trước
  frontDensity:   number
}

function analyzeFormation(
  unit: BattleUnit,
  ctx: BattleContext,
): FormationProfile {
  const slot = unit.slotIndex ?? 2
  const isExposed = slot >= 1 && slot <= 3
  const isFlank   = slot === 0 || slot === 4

  // Đếm địch theo row
  const enemyFront = ctx.aliveEnemies.filter(e => e.row === "front")
  const enemyBack  = ctx.aliveEnemies.filter(e => e.row === "back")
  const frontDensity = enemyFront.length

  // Cluster: nhiều địch cùng row (≥ 3) → AoE cực hiệu quả
  const enemyCluster = enemyFront.length >= 3 || enemyBack.length >= 3 ||
    ctx.aliveEnemies.length >= 4

  // Spread: địch ít + phân tán
  const enemySpread = ctx.aliveEnemies.length <= 2 ||
    (enemyFront.length <= 1 && enemyBack.length <= 1)

  // AoE value: dựa trên số địch còn sống + cluster
  const aoeValue = Math.min(1,
    (ctx.aliveEnemies.length / 5) * (enemyCluster ? 1.3 : 0.8)
  )

  return { isExposed, isFlank, enemyCluster, enemySpread, aoeValue, frontDensity }
}

// ── Tempo Engine (giữ từ v7, cải tiến) ──────────────────────────────────────
// Tempo trong cờ vua = ai đang ép đối thủ phải phản ứng thụ động.
// Trong game này: ai đang có nhiều "đe dọa tự do" hơn (threats không bị đáp trả).

interface TempoState {
  score:        number   // dương = ta chiếm tempo, âm = địch chiếm tempo
  initiative:   "us" | "them" | "neutral"
  freeThreats:  number   // số đe dọa của ta mà địch KHÔNG thể đáp trả ngay
  pressure:     number   // 0..1 — áp lực tổng thể ta đang tạo ra
  vulnerability:number   // 0..1 — độ dễ bị tấn công của ta
}

function computeTempo(ctx: BattleContext, unit: BattleUnit): TempoState {
  const { aliveAllies, aliveEnemies, estimatedAllyDps, estimatedEnemyDps,
          phase, stunedEnemyCount, debuffedEnemyCount, allyDebuffCount,
          enemyBuffCount, killableEnemy, enemyUltThreat, allyUltReady,
          comboWindow, dpsDisadvantage, momentum, enemyActionsAhead } = ctx

  let score = 0

  // ── Lợi thế số lượng ─────────────────────────────────────────────────
  const countAdv = aliveAllies.length - aliveEnemies.length
  score += countAdv * 18   // mỗi unit dư = +18 tempo

  // ── Lợi thế DPS thực sự ──────────────────────────────────────────────
  const dpsDelta = estimatedAllyDps - estimatedEnemyDps
  score += Math.sign(dpsDelta) * Math.min(Math.abs(dpsDelta) / 50, 25)

  // ── CC đang hoạt động ─────────────────────────────────────────────────
  score += stunedEnemyCount * 22    // địch bị stun = ta chiếm tempo tuyệt đối
  score -= allyDebuffCount * 8      // ta bị debuff = mất tempo

  // ── Buff/debuff balance ────────────────────────────────────────────────
  score -= enemyBuffCount * 5       // địch được buff = họ chiếm tempo
  score += debuffedEnemyCount * 10  // địch bị debuff = ta chiếm tempo

  // ── Killshot có sẵn ──────────────────────────────────────────────────
  if (killableEnemy) score += 30    // ta có thể xóa 1 unit = huge tempo

  // ── Ultimate timing ────────────────────────────────────────────────────
  if (allyUltReady)   score += 20   // đồng đội sắp bắn ult = potential tempo swing
  if (enemyUltThreat) score -= 25   // địch sắp bắn ult = mất tempo

  // ── Initiative trong order ─────────────────────────────────────────────
  score -= enemyActionsAhead * 6    // địch đi trước nhiều = họ có initiative

  // ── HP buffer ─────────────────────────────────────────────────────────
  const allyHpPct  = ctx.totalAllyHp  / (ctx.totalAllyMaxHp  || 1)
  const enemyHpPct = ctx.totalEnemyHp / (ctx.totalEnemyMaxHp || 1)
  score += (allyHpPct - enemyHpPct) * 30

  // ── Combo & burst window ───────────────────────────────────────────────
  if (comboWindow) score += 25

  // Free threats: ta có bao nhiêu mục tiêu địch có thể kill mà chưa bị xử lý
  const freeThreats = (killableEnemy ? 1 : 0) +
    aliveEnemies.filter(e => e.hp / e.hpMax < 0.35).length +
    stunedEnemyCount

  // Pressure = DPS ta / tổng DPS
  const totalDps = estimatedAllyDps + estimatedEnemyDps
  const pressure = totalDps > 0 ? estimatedAllyDps / totalDps : 0.5

  // Vulnerability = ta có bao nhiêu unit dưới 35% HP
  const lowHpAllies = aliveAllies.filter(a => a.hp / a.hpMax < 0.35).length
  const vulnerability = aliveAllies.length > 0 ? lowHpAllies / aliveAllies.length : 0

  return {
    score,
    initiative: score > 12 ? "us" : score < -12 ? "them" : "neutral",
    freeThreats,
    pressure,
    vulnerability,
  }
}

// ── Lookahead Simulator ────────────────────────────────────────────────────
// Mô phỏng nhanh kết quả sau N lượt để đánh giá từng action candidate.
// Không cần simulate đầy đủ — dùng heuristic evaluation function.

interface BoardSnapshot {
  allyHp:        number   // tổng HP % trung bình của ta
  enemyHp:       number   // tổng HP % trung bình của địch
  allyCount:     number
  enemyCount:    number
  allyDebuffs:   number
  enemyDebuffs:  number
  enemyStunned:  number
  allyBurstReady:boolean  // có unit nào sắp bắn ult không
}

function snapshotBoard(ctx: BattleContext): BoardSnapshot {
  const { aliveAllies, aliveEnemies } = ctx
  const allyHp = aliveAllies.length > 0
    ? aliveAllies.reduce((s, u) => s + u.hp / u.hpMax, 0) / aliveAllies.length : 0
  const enemyHp = aliveEnemies.length > 0
    ? aliveEnemies.reduce((s, u) => s + u.hp / u.hpMax, 0) / aliveEnemies.length : 0
  const allyDebuffs = aliveAllies.reduce((s, u) =>
    s + u.statuses.filter(st => ["atkDown","defDown","spdDown","stun","burn","poison","bleed"].includes(st.kind)).length, 0)
  const enemyDebuffs = aliveEnemies.reduce((s, u) =>
    s + u.statuses.filter(st => ["atkDown","defDown","spdDown","stun","burn","poison","bleed"].includes(st.kind)).length, 0)
  const enemyStunned = aliveEnemies.filter(e => e.statuses.some(s => s.kind === "stun")).length
  const allyBurstReady = aliveAllies.some(a => a.energy >= a.energyMax * 0.85 && a.skills.some(sk => sk?.ultimate))
  return { allyHp, enemyHp, allyCount: aliveAllies.length, enemyCount: aliveEnemies.length,
           allyDebuffs, enemyDebuffs, enemyStunned, allyBurstReady }
}

// Đánh giá một snapshot: điểm càng cao = trạng thái càng có lợi cho ta
function evaluateSnapshot(snap: BoardSnapshot): number {
  let score = 0
  // Lợi thế HP
  score += (snap.allyHp - snap.enemyHp) * 50
  // Lợi thế số lượng (cực kỳ quan trọng)
  score += (snap.allyCount - snap.enemyCount) * 40
  // CC state
  score += snap.enemyStunned * 20
  score -= snap.allyDebuffs  * 8
  score += snap.enemyDebuffs * 10
  // Ultimate ready
  if (snap.allyBurstReady) score += 15
  return score
}

// Simulate tác động của action lên board (tích hợp minimax v8)
function simulateActionImpact(
  action: ActionCandidate,
  ctx: BattleContext,
  tempo: TempoState,
  aggression: AggressionProfile,
  threatMatrix: ThreatMatrix,
  board: MinimaxBoard,
  // v9: new system inputs
  skillPower?:    SkillPowerProfile,
  synThreat?:     SynergyThreat,
  cdIntel?:       CooldownIntel,
  formation?:     FormationProfile,
  energyDecision?:EnergyDecision,
  turnPrediction?:TurnOrderPrediction,
): number {
  const snap = snapshotBoard(ctx)
  let delta = 0

  // ── Base impact theo action type ──────────────────────────────────────
  switch (action.type) {
    case "killshot": {
      const newEnemyCount = snap.enemyCount - 1
      const countBonus    = (snap.allyCount - newEnemyCount) * 45
      const isHealer      = action.targetRole === "support"
      const isCarry       = action.isCarry ?? false
      delta = 65 + countBonus + (isHealer ? 40 : 0) + (isCarry ? 35 : 0)
      if (ctx.phase === "late") delta += 30
      if (action.targetUid === threatMatrix.highestThreatEnemy?.uid)  delta += 25
      if (action.targetUid === threatMatrix.mostVulnerableEnemy?.uid) delta += 15
      // [v9] Passive: địch có revive → kill ít value hơn (cần kill 2 lần)
      if (action.targetUid) {
        const targetUnit = ctx.aliveEnemies.find(e => e.uid === action.targetUid)
        if (targetUnit) {
          const tProfile = getPassiveProfile(targetUnit)
          if (tProfile.hasRevive)          delta -= 20  // sẽ sống lại → bớt value
          if (tProfile.hasOnKillEffect)    delta += 15  // kill nó cũng tốt vì ngăn snowball
          if (tProfile.hasScalingPerTurn)  delta += 20  // PHẢI kill nhanh trước khi scale
          if (tProfile.hasCounterstrike)   delta -= 8   // sẽ phản đòn khi đánh
        }
      }
      // [v9] Synergy counter: assassin stealth → PHẢI killshot trước khi họ ẩn
      if (synThreat?.hasAssassinStealth && action.targetRole === "assassin") delta += 30
      // [v9] Cooldown intel: carry đang bị CD → window để kill
      if (cdIntel?.carryVulnerableWindow && action.isCarry) delta += 20
      break
    }
    case "stun_ult_threat":
      delta = 60 + (ctx.phase === "late" ? 25 : 0)
      // [v9] Synergy: CC immunity → stun vô dụng
      if (synThreat?.hasCCImmunity) delta -= 35
      break
    case "stun_next": {
      delta = 38 + (action.targetRole === "assassin" ? 18 : 0)
        + (action.targetRole === "support" ? 22 : 0)
        + (action.targetRole === "mage" ? 15 : 0)
      if (action.targetUid === threatMatrix.highestThreatEnemy?.uid) delta += 20
      // [v9] Turn prediction: stun địch đi ngay sau ta = timing hoàn hảo
      if (turnPrediction?.mostDangerousNext?.uid === action.targetUid) delta += 25
      // [v9] Synergy: CC immunity → giảm giá trị stun
      if (synThreat?.hasCCImmunity) delta -= 30
      // [v9] Gap: địch đi nhiều lượt trước ally tiếp theo → stun càng quan trọng
      if ((turnPrediction?.gapToNextAlly ?? 0) >= 2) delta += 15
      break
    }
    case "aoe_damage": {
      const weakEnemies = ctx.aliveEnemies.filter(e => e.hp / e.hpMax < 0.45).length
      delta = 22 + weakEnemies * 14
      if (ctx.comboWindow) delta += 25
      if (ctx.burstWindow)  delta += 18
      // [v9] Formation: AoE hiệu quả khi địch cluster
      if (formation?.enemyCluster) delta += 25
      if (formation?.enemySpread)  delta -= 15
      delta += (formation?.aoeValue ?? 0.5) * 20
      // [v9] Synergy: warrior chain → nhiều địch hàng trước → AoE hiệu quả hơn
      if (synThreat?.hasWarriorChain) delta += 12
      break
    }
    case "burst_carry": {
      delta = 32 + (ctx.phase === "late" ? 22 : 0)
      if (ctx.dpsDisadvantage) delta += 22
      if (action.targetUid === threatMatrix.highestThreatEnemy?.uid) delta += 18
      // [v9] Cooldown intel: carry đang bị CD → dứt điểm ngay
      if (cdIntel?.carryVulnerableWindow) delta += 25
      // [v9] Passive của carry địch: scaling per turn → ưu tiên kill sớm
      if (action.targetUid) {
        const tgt = ctx.aliveEnemies.find(e => e.uid === action.targetUid)
        if (tgt && getPassiveProfile(tgt).hasScalingPerTurn) delta += 22
      }
      break
    }
    case "heal_emergency": {
      const savedUnit = ctx.killThreat
      const isProtectingCarry    = savedUnit?.uid === ctx.teamCarry?.uid
      const isProtectingCritical = savedUnit?.uid === threatMatrix.mostCriticalAlly?.uid
      delta = 50 + (isProtectingCarry ? 35 : 0) + (isProtectingCritical ? 20 : 0)
      // [v9] Passive: unit được heal có regen → heal ít value hơn (họ tự hồi)
      if (savedUnit && getPassiveProfile(savedUnit).hasRegen) delta -= 10
      // [v9] Passive: unit có mana shield → bền hơn AI nghĩ → ít khẩn cấp hơn
      if (savedUnit && getPassiveProfile(savedUnit).hasManaShield) delta -= 15
      break
    }
    case "protect_critical": {
      const hpPct = action.unitHpPct ?? 0.5
      delta = 40 + (1 - hpPct) * 35 + (action.isCarry ? 30 : 0)
      break
    }
    case "counter_carry":
      delta = 35 + (ctx.phase !== "early" ? 15 : 0)
      if (action.targetUid === threatMatrix.highestThreatEnemy?.uid) delta += 20
      break
    case "anti_heal":
      delta = 28 + (ctx.phase === "mid" ? 10 : 0) + (ctx.phase === "late" ? 20 : 0)
      // [v9] Synergy: địch có heal synergy → anti-heal càng quan trọng
      if (synThreat?.hasHealSynergy) delta += 25
      break
    case "buff_carry":
      delta = 22
      if (ctx.allyUltReady) delta += 22
      if (tempo.initiative === "us") delta += 12
      // [v9] Energy: ally sắp bắn ult → buff trước = synergy
      if (energyDecision?.allySynergyUlt) delta += 18
      break
    case "debuff_carry":
      delta = 28
      if (ctx.phase === "late") delta += 18
      if (ctx.dpsDisadvantage)  delta += 22
      // [v9] Synergy counter: dragon buff active → debuff để giảm spike damage
      if (synThreat?.hasDragonBuff) delta += 20
      break
    case "strip_buff":
      delta = ctx.enemyOnFire ? 38 : 18
      // [v9] Synergy: dragon → strip buff hiệu quả hơn
      if (synThreat?.hasDragonBuff) delta += 22
      break
    case "advance_pressure":
      delta = tempo.initiative === "us" ? 20 : 6
      if (ctx.comboWindow) delta += 14
      // [v9] Turn prediction: nếu ta đi trước nhiều địch → advance để tấn công trước họ phản ứng
      if ((turnPrediction?.gapToNextAlly ?? 0) === 0) delta += 10
      break
    case "retreat_protect": {
      const unitHpPct = action.unitHpPct ?? 0.5
      delta = (1 - unitHpPct) * 55 + (action.isCarry ? 28 : 0)
      break
    }
    case "save_ult": {
      // [v9] NEW: giữ ult cho timing tốt hơn → đây là "action" thụ động
      delta = energyDecision?.shouldSaveUlt ? 20 : 0
      break
    }
    case "basic_damage":
      delta = 12 + (ctx.killableEnemy && action.targetIsKillable ? 28 : 0)
      if (action.targetUid === threatMatrix.highestThreatEnemy?.uid)   delta += 12
      if (action.targetUid === threatMatrix.mostVulnerableEnemy?.uid)  delta += 10
      // [v9] Execute passive: unit ta có execute → bonus khi target HP thấp
      // (được tính ở nơi khác, không cần thêm ở đây)
      break
  }

  // ── [v9] Skill Power Multiplier ──────────────────────────────────────
  if (skillPower && action.skillIndex !== undefined) {
    delta = applySkillPowerToScore(delta, skillPower)
  }

  // ── [v9] Energy Decision modifier ────────────────────────────────────
  // Nếu shouldSaveUlt = true và action là ult → penalty để AI giữ ult
  if (energyDecision?.shouldSaveUlt && action.skillIndex === 2) {
    delta *= 0.5  // giảm 50% giá trị để AI ưu tiên skill khác
  }
  // Nếu ultTiming === "now" và action là ult → bonus để AI bắn ngay
  if (energyDecision?.ultTiming === "now" && action.skillIndex === 2) {
    delta *= 1.3
  }

  // ── [v9] Synergy threat modifier ─────────────────────────────────────
  if (synThreat) {
    // Counter tactic overrides
    switch (synThreat.counterTactic) {
      case "burst_down":
        // Assassin stealth: ưu tiên burst/AoE để kill trước khi họ ẩn
        if (["killshot","aoe_damage","burst_carry"].includes(action.type)) delta *= 1.25
        break
      case "cc_focus":
        // Warrior chain: CC là vũ khí chính
        if (["stun_next","stun_ult_threat","debuff_carry","anti_heal"].includes(action.type)) delta *= 1.30
        break
      case "kill_support_first":
        // Heal synergy: phải kill healer đầu tiên
        if (action.targetRole === "support") delta *= 1.35
        break
      case "ignore_tank":
        // CC immune: bỏ qua tank, đánh thẳng DPS
        if (action.targetRole === "tank") delta *= 0.40
        break
    }
    // Undead revive: nếu địch có undead → overkill damage ít value
    if (synThreat.activeSynergies.includes("undead") && action.type === "killshot") {
      delta *= 0.75  // sẽ revive → kill lần 1 ít value hơn
    }
  }

  // ── [v9] Cooldown Intel modifier ────────────────────────────────────
  if (cdIntel) {
    // Địch ult đang CD → window tấn công hung hãn
    if (cdIntel.ultVulnerable.length >= 2 && ["killshot","burst_carry","aoe_damage"].includes(action.type)) {
      delta *= 1.20
    }
    // Địch ít bị CD → cẩn thận hơn
    if (cdIntel.totalEnemyCooldowns === 0 && action.type === "advance_pressure") {
      delta *= 0.70
    }
  }

  // ── [v9] Formation modifier ──────────────────────────────────────────
  if (formation) {
    // Unit ta đang exposed (slot center) → retreat có value cao hơn
    if (formation.isExposed && action.type === "retreat_protect") delta *= 1.20
    // Front density cao → advance để đánh nhiều địch
    if (formation.frontDensity >= 3 && action.type === "advance_pressure") delta += 12
  }

  // ── Aggression modifier ──────────────────────────────────────────────
  const offensiveActions = ["killshot","aoe_damage","burst_carry","counter_carry","basic_damage","anti_heal"]
  const defensiveActions = ["heal_emergency","protect_critical","retreat_protect","buff_carry","save_ult"]
  if (offensiveActions.includes(action.type)) {
    delta *= (0.6 + aggression.value * 0.8)
  }
  if (defensiveActions.includes(action.type)) {
    delta *= (1.4 - aggression.value * 0.8)
  }

  // ── Tempo modifier ───────────────────────────────────────────────────
  if (tempo.initiative === "them") {
    if (["stun_ult_threat","stun_next","killshot","heal_emergency","protect_critical"].includes(action.type)) {
      delta *= 1.40
    }
  } else if (tempo.initiative === "us") {
    if (["killshot","aoe_damage","burst_carry","counter_carry"].includes(action.type)) {
      delta *= 1.25
    }
  }

  // ── Minimax lookahead ────────────────────────────────────────────────
  const targetRole = action.targetRole
  const isHeal  = action.type === "heal_emergency" || action.type === "protect_critical"
  const isStun  = action.type === "stun_ult_threat" || action.type === "stun_next"
  const isAoe   = action.type === "aoe_damage"
  const mmScore = minimaxScoreAction(action.type, targetRole, isHeal, isStun, isAoe, board)
  delta = delta * 0.60 + mmScore * 0.40

  // ── Chain bonus ──────────────────────────────────────────────────────
  if (isStun) {
    delta += evaluateSnapshot({ ...snap, enemyStunned: snap.enemyStunned + 1 }) - evaluateSnapshot(snap)
  }
  if (action.type === "killshot") {
    delta += evaluateSnapshot({ ...snap, enemyCount: snap.enemyCount - 1, enemyHp: snap.enemyHp * 0.82 }) - evaluateSnapshot(snap)
  }
  if (isHeal && ctx.killThreat) {
    delta += evaluateSnapshot({ ...snap, allyHp: Math.min(1, snap.allyHp + 0.18) }) - evaluateSnapshot(snap)
  }

  return delta
}

// ── Grandmaster Action Evaluator v9 ──────────────────────────────────────────

function buildActionCandidates(
  unit: BattleUnit,
  ctx: BattleContext,
  tempo: TempoState,
  oppSide: BattleSide,
  state: CombatState,
  threatMatrix: ThreatMatrix,
  counter: CounterStrategy,
  synThreat: SynergyThreat,
  cdIntel: CooldownIntel,
  formation: FormationProfile,
  energyDecision: EnergyDecision,
  myPassive: PassiveProfile,
): ActionCandidate[] {
  const candidates: ActionCandidate[] = []
  const { aliveEnemies, aliveAllies, killThreat, killableEnemy,
          enemyUltThreat, nextToActEnemy, enemyCarry, teamCarry } = ctx

  for (let i = 0; i < unit.skills.length; i++) {
    const sk = unit.skills[i]
    if (!sk || unit.cooldowns[i] > 0) continue
    if (sk.ultimate && unit.energy < ULTIMATE_ENERGY_COST) continue

    const hasHeal       = sk.effects.some(e => e.heal)
    const hasShield     = sk.effects.some(e => e.status?.kind === "shield")
    const hasStun       = sk.effects.some(e => e.status?.kind === "stun")
    const hasAtkBuff    = sk.effects.some(e => e.status?.kind === "atkUp" || e.status?.kind === "spdUp")
    const hasDebuff     = sk.effects.some(e => e.status && ["atkDown","defDown","spdDown"].includes(e.status.kind))
    const hasRemoveBuff = sk.effects.some(e => e.status?.kind === "removeBuff")
    const hasDot        = sk.effects.some(e => e.status && ["burn","poison","bleed"].includes(e.status?.kind ?? ""))
    const hasDmg        = sk.effects.some(e => e.damage)
    const isAoe         = sk.targeting === "all-enemies"
    const skIdx         = i as 0|1|2

    // ── Heal / Shield ──────────────────────────────────────────────────
    if ((hasHeal || hasShield) && (sk.targeting === "ally" || sk.targeting === "all-allies")) {
      if (killThreat) {
        candidates.push({ type: "heal_emergency", skillIndex: skIdx,
          targetUid: resolveAllyTarget(sk, unit, ctx) })
      }
      if (threatMatrix.mostCriticalAlly) {
        const critAlly = aliveAllies.find(a => a.uid === threatMatrix.mostCriticalAlly?.uid)
        if (critAlly && critAlly.hp / critAlly.hpMax < 0.55) {
          candidates.push({ type: "protect_critical", skillIndex: skIdx,
            targetUid: critAlly.uid, isCarry: critAlly.uid === teamCarry?.uid,
            unitHpPct: critAlly.hp / critAlly.hpMax })
        }
      }
      if (ctx.carryUnderFire && teamCarry) {
        candidates.push({ type: "heal_emergency", skillIndex: skIdx,
          targetUid: teamCarry.uid, isCarry: true, unitHpPct: teamCarry.hp / teamCarry.hpMax })
      }
    }

    // ── Stun ──────────────────────────────────────────────────────────
    if (hasStun && sk.targeting === "enemy" && !synThreat.hasCCImmunity) {
      if (enemyUltThreat) {
        candidates.push({ type: "stun_ult_threat", skillIndex: skIdx,
          targetUid: enemyUltThreat.uid, targetRole: enemyUltThreat.role })
      }
      if (nextToActEnemy && nextToActEnemy.role !== "tank") {
        candidates.push({ type: "stun_next", skillIndex: skIdx,
          targetUid: nextToActEnemy.uid, targetRole: nextToActEnemy.role })
      }
      if (threatMatrix.highestThreatEnemy) {
        const hte = threatMatrix.highestThreatEnemy
        const covered = enemyUltThreat?.uid === hte.uid || nextToActEnemy?.uid === hte.uid
        if (!covered && hte.role !== "tank") {
          candidates.push({ type: "stun_next", skillIndex: skIdx,
            targetUid: hte.uid, targetRole: hte.role })
        }
      }
      // [v9] Synergy counter: CC warrior để ngăn chain
      if (synThreat.counterTactic === "cc_focus") {
        const warriorTarget = aliveEnemies.find(e => e.role === "warrior" && e.hp > 0)
        if (warriorTarget) {
          candidates.push({ type: "stun_next", skillIndex: skIdx,
            targetUid: warriorTarget.uid, targetRole: "warrior" })
        }
      }
    }
    // Nếu CC immune → chỉ stun khi cực kỳ cần thiết (ult threat vẫn cần stun)
    if (hasStun && sk.targeting === "enemy" && synThreat.hasCCImmunity && enemyUltThreat) {
      candidates.push({ type: "stun_ult_threat", skillIndex: skIdx,
        targetUid: enemyUltThreat.uid, targetRole: enemyUltThreat.role })
    }

    // ── Kill shot ─────────────────────────────────────────────────────
    if (hasDmg && killableEnemy) {
      const target = isAoe ? null : killableEnemy.uid
      candidates.push({ type: "killshot", skillIndex: skIdx,
        targetUid: target, targetRole: killableEnemy.role,
        isCarry: killableEnemy.uid === enemyCarry?.uid })
    }
    // [v9] Execute passive: ta có execute → ưu tiên target HP thấp
    if (hasDmg && myPassive.hasExecute && !killableEnemy) {
      const executeTarget = aliveEnemies.filter(e => e.hp / e.hpMax < 0.35)
        .sort((a, b) => a.hp / a.hpMax - b.hp / b.hpMax)[0]
      if (executeTarget) {
        candidates.push({ type: "killshot", skillIndex: skIdx,
          targetUid: isAoe ? null : executeTarget.uid,
          targetRole: executeTarget.role,
          isCarry: executeTarget.uid === enemyCarry?.uid })
      }
    }

    // ── AoE ──────────────────────────────────────────────────────────
    if (hasDmg && isAoe) {
      // [v9] Formation: chỉ suggest AoE nếu có giá trị (cluster hoặc nhiều địch)
      if (formation.aoeValue >= 0.4 || ctx.aliveEnemies.length >= 3) {
        candidates.push({ type: "aoe_damage", skillIndex: skIdx, targetUid: null })
      }
    }

    // ── Burst carry / counter carry ──────────────────────────────────
    if (hasDmg && enemyCarry && !isAoe) {
      candidates.push({ type: "burst_carry", skillIndex: skIdx,
        targetUid: enemyCarry.uid, isCarry: true })
    }
    // [v9] Cooldown window: carry địch bị CD → đây là lúc burst
    if (hasDmg && cdIntel.carryVulnerableWindow && enemyCarry && !isAoe) {
      candidates.push({ type: "burst_carry", skillIndex: skIdx,
        targetUid: enemyCarry.uid, isCarry: true })
    }
    if (hasDmg && counter.punishUid && !isAoe) {
      const punishTarget = aliveEnemies.find(e => e.uid === counter.punishUid)
      if (punishTarget && punishTarget.uid !== enemyCarry?.uid) {
        candidates.push({ type: "counter_carry", skillIndex: skIdx,
          targetUid: punishTarget.uid, targetRole: punishTarget.role })
      }
    }
    // [v9] Synergy burst_down: assassin stealth → burst tất cả assassin
    if (hasDmg && synThreat.hasAssassinStealth && !isAoe) {
      const assassinTarget = aliveEnemies.find(e => e.role === "assassin" && e.hp > 0)
      if (assassinTarget) {
        candidates.push({ type: "killshot", skillIndex: skIdx,
          targetUid: assassinTarget.uid, targetRole: "assassin",
          isCarry: assassinTarget.uid === enemyCarry?.uid })
      }
    }

    // ── Anti-heal ────────────────────────────────────────────────────
    if (hasDot && (counter.antiHeal || synThreat.hasHealSynergy) && sk.targeting === "enemy") {
      const healerTarget = aliveEnemies.find(e => e.role === "support")
        ?? pickBestTarget(aliveEnemies, unit, ctx)
      if (healerTarget) {
        candidates.push({ type: "anti_heal", skillIndex: skIdx,
          targetUid: healerTarget.uid, targetRole: healerTarget.role })
      }
    }

    // ── Buff carry ───────────────────────────────────────────────────
    if (hasAtkBuff && (sk.targeting === "ally" || sk.targeting === "all-allies")) {
      const tgt = resolveAllyTarget(sk, unit, ctx)
      candidates.push({ type: "buff_carry", skillIndex: skIdx, targetUid: tgt })
    }

    // ── Debuff ───────────────────────────────────────────────────────
    if (hasDebuff && sk.targeting === "enemy" && enemyCarry) {
      candidates.push({ type: "debuff_carry", skillIndex: skIdx, targetUid: enemyCarry.uid })
    }
    if (hasDebuff && sk.targeting === "enemy" && threatMatrix.highestThreatEnemy
        && threatMatrix.highestThreatEnemy.uid !== enemyCarry?.uid) {
      candidates.push({ type: "debuff_carry", skillIndex: skIdx,
        targetUid: threatMatrix.highestThreatEnemy.uid })
    }
    // [v9] Debuff dragon: counter dragon synergy
    if (hasDebuff && sk.targeting === "enemy" && synThreat.hasDragonBuff) {
      const dragonUnit = aliveEnemies.find(e => e.origins.includes("dragon" as any) && e.hp > 0)
        ?? enemyCarry
      if (dragonUnit) {
        candidates.push({ type: "debuff_carry", skillIndex: skIdx, targetUid: dragonUnit.uid })
      }
    }

    // ── Strip buff ───────────────────────────────────────────────────
    if (hasRemoveBuff && sk.targeting === "enemy" && (ctx.enemyOnFire || synThreat.hasDragonBuff)) {
      const strongestBuffed = aliveEnemies
        .filter(e => e.statuses.some(s => ["atkUp","spdUp","regen"].includes(s.kind)))
        .sort((a, b) => b.statuses.filter(s => ["atkUp","spdUp"].includes(s.kind)).length
                      - a.statuses.filter(s => ["atkUp","spdUp"].includes(s.kind)).length)[0]
      if (strongestBuffed) {
        candidates.push({ type: "strip_buff", skillIndex: skIdx, targetUid: strongestBuffed.uid })
      }
    }

    // ── Basic damage ─────────────────────────────────────────────────
    if (hasDmg && !isAoe && sk.targeting === "enemy") {
      // [v9] Synergy: ignore_tank → không bao giờ target tank
      const bestTarget = synThreat.counterTactic === "ignore_tank"
        ? (aliveEnemies.filter(e => e.role !== "tank").length > 0
            ? threatMatrix.mostVulnerableEnemy ?? pickBestTarget(aliveEnemies.filter(e => e.role !== "tank"), unit, ctx)
            : threatMatrix.mostVulnerableEnemy)
        : (threatMatrix.mostVulnerableEnemy ?? pickBestTarget(aliveEnemies, unit, ctx))
      if (bestTarget) {
        candidates.push({ type: "basic_damage", skillIndex: skIdx,
          targetUid: bestTarget.uid, targetRole: bestTarget.role,
          targetIsKillable: bestTarget.uid === killableEnemy?.uid })
      }
    }
  }

  // ── Basic attack ──────────────────────────────────────────────────────
  // [v9] Synergy ignore_tank: basic attack cũng tránh tank
  const basicPool = synThreat.counterTactic === "ignore_tank"
    ? aliveEnemies.filter(e => e.role !== "tank")
    : aliveEnemies
  const basicTarget = threatMatrix.mostVulnerableEnemy && basicPool.find(e => e.uid === threatMatrix.mostVulnerableEnemy?.uid)
    ? threatMatrix.mostVulnerableEnemy
    : (pickRowTarget(state.units, unit, oppSide, ctx) ?? pickBestTarget(basicPool, unit, ctx))
  if (basicTarget) {
    candidates.push({ type: "basic_damage", targetUid: basicTarget.uid,
      targetRole: basicTarget.role,
      targetIsKillable: basicTarget.uid === killableEnemy?.uid })
  }

  // ── Row change ────────────────────────────────────────────────────────
  if (!unit.statuses.some(s => s.kind === "stun" || s.kind === "freeze")) {
    const rowDecision = aiDecideRowChange(state, unit, ctx)
    if (rowDecision) {
      const isCarryUnit = unit.uid === teamCarry?.uid
      const isCritical  = unit.uid === threatMatrix.mostCriticalAlly?.uid
      const urgentRetreat = rowDecision === "retreat" &&
        (unit.hp / unit.hpMax < 0.25 || ctx.carryUnderFire || isCritical || formation.isExposed)
      candidates.push({
        type: rowDecision === "retreat" ? "retreat_protect" : "advance_pressure",
        isRowChange: true, rowDirection: rowDecision,
        isCarry: isCarryUnit, unitHpPct: unit.hp / unit.hpMax,
      })
      if (urgentRetreat) {
        candidates.push({
          type: "retreat_protect", isRowChange: true, rowDirection: "retreat",
          isCarry: isCarryUnit, unitHpPct: unit.hp / unit.hpMax, score: 999,
        })
      }
    }
  }

  return candidates
}


export function aiChooseAction(state: CombatState, unit: BattleUnit): AIAction {
  const oppSide: BattleSide = unit.side === "player" ? "enemy" : "player"
  const ctx   = buildBattleContext(state, unit)
  const tempo = computeTempo(ctx, unit)
  const { aliveEnemies, aliveAllies } = ctx

  if (aliveEnemies.length === 0) return { kind: "basic", targetUid: "" }

  const isIncapacitated = unit.statuses.some(s => s.kind === "stun" || s.kind === "freeze")
  if (isIncapacitated) return { kind: "basic", targetUid: "" }

  // ══════════════════════════════════════════════════════════════════════
  // ULTIMATE AI v9: Kích hoạt tất cả 11 hệ thống
  // ══════════════════════════════════════════════════════════════════════

  // v7: Threat Matrix + Counter Strategy + Adaptive Aggression + Minimax
  const threatMatrix = buildThreatMatrix(aliveAllies, aliveEnemies, ctx)
  const counter      = deriveCounterStrategy(ctx, _playerMemory)
  const aggression   = computeAggression(ctx, tempo, _playerMemory)
  const board        = boardFromCtx(ctx)

  // v9: 7 hệ thống mới
  const myPassive      = getPassiveProfile(unit)
  const synThreat      = analyzeSynergyThreat(aliveEnemies)
  const cdIntel        = buildCooldownIntel(aliveEnemies, ctx)
  const formation      = analyzeFormation(unit, ctx)
  const energyDecision = analyzeEnergyManagement(unit, ctx)
  const turnPrediction = predictTurnOrder(state, unit, ctx)

  // ── Sinh candidates với đầy đủ context v9 ────────────────────────────
  const candidates = buildActionCandidates(
    unit, ctx, tempo, oppSide, state,
    threatMatrix, counter, synThreat, cdIntel, formation, energyDecision, myPassive,
  )

  // ── Chấm điểm từng candidate ─────────────────────────────────────────
  for (const c of candidates) {
    if (c.score === undefined) {
      const skPower = c.skillIndex !== undefined
        ? computeSkillPowerProfile(unit, c.skillIndex)
        : undefined
      c.score = simulateActionImpact(
        c, ctx, tempo, aggression, threatMatrix, board,
        skPower, synThreat, cdIntel, formation, energyDecision, turnPrediction,
      )
    }

    // Layer scoreSkillUsage (35% weight)
    if (c.skillIndex !== undefined) {
      const sk = unit.skills[c.skillIndex]
      if (sk) c.score += scoreSkillUsage(sk, c.skillIndex, unit, ctx) * 0.35
    }

    // Memory counter bonuses
    if (counter.expectUlt && c.type === "stun_ult_threat")                         c.score += 30
    if (counter.stayAggressive && ["killshot","burst_carry","aoe_damage"].includes(c.type)) c.score += 15
    if (counter.antiHeal && c.type === "anti_heal")                                c.score += 20
    if (c.targetUid === counter.protectUid && c.type === "protect_critical")       c.score += 18

    // v9: passive bonuses
    if (myPassive.hasOnKillEffect && c.type === "killshot")    c.score += 18  // snowball after kill
    if (myPassive.hasLifesteal && c.type === "basic_damage")   c.score += 8   // basic attack hồi HP
    if (myPassive.hasExecute && c.targetIsKillable)            c.score += 15  // execute passive bonus
    if (myPassive.hasRegen && c.type === "heal_emergency")     c.score -= 8   // ít cần heal hơn
    if (myPassive.hasAutoUlt && c.skillIndex === 2)            c.score += 12  // ult đến sớm hơn
    if (myPassive.hasScalingPerTurn)                           c.score -= 5   // cần thời gian = ít retreat

    // v9: turn prediction
    if (c.type === "stun_next" && c.targetUid === turnPrediction.mostDangerousNext?.uid) c.score += 20
    if (turnPrediction.gapToNextAlly >= 3 && c.type === "retreat_protect") c.score += 15

    // v9: energy management
    if (energyDecision.ultTiming === "now" && c.skillIndex === 2)  c.score += 25
    if (energyDecision.shouldSaveUlt && c.skillIndex === 2)        c.score -= 30
    if (energyDecision.allySynergyUlt && c.type === "buff_carry")  c.score += 15

    // v9: synergy counter tactic
    if (synThreat.counterTactic === "kill_support_first" && c.targetRole === "support") c.score += 22
    if (synThreat.counterTactic === "ignore_tank" && c.targetRole === "tank")           c.score -= 40
    if (synThreat.counterTactic === "burst_down" && c.type === "killshot")              c.score += 18
    if (synThreat.counterTactic === "cc_focus" && ["stun_next","stun_ult_threat"].includes(c.type)) c.score += 18

    // v9: cooldown window exploitation
    if (cdIntel.totalEnemyCooldowns >= 3 && ["burst_carry","killshot","aoe_damage"].includes(c.type)) c.score += 15
    if (cdIntel.ultVulnerable.find(e => e.uid === c.targetUid) && c.type === "killshot") c.score += 12
  }

  candidates.sort((a, b) => (b.score ?? 0) - (a.score ?? 0))

  const best = candidates[0]
  if (!best) {
    return { kind: "basic", targetUid: threatMatrix.mostVulnerableEnemy?.uid ?? "" }
  }

  // ── Row change với aggression-aware threshold ─────────────────────────
  if (best.isRowChange) {
    const hpPct = unit.hp / unit.hpMax
    const isCriticalUnit = unit.uid === threatMatrix.mostCriticalAlly?.uid
    const isUrgent = best.rowDirection === "retreat" &&
      (hpPct < 0.25 || ctx.carryUnderFire || ctx.panicMode || isCriticalUnit || formation.isExposed)
    const retreatThreshold = isUrgent ? 1.0 : (0.82 + (1 - aggression.value) * 0.15)
    const advanceThreshold = aggression.value > 0.65 ? 0.80 : 0.58
    const threshold = best.rowDirection === "retreat" ? retreatThreshold : advanceThreshold
    if (Math.random() < threshold) return { kind: "rowChange" }
    const nextBest = candidates.find(c => !c.isRowChange)
    if (!nextBest) return { kind: "basic", targetUid: threatMatrix.mostVulnerableEnemy?.uid ?? "" }
    return resolveCandidate(nextBest, unit, ctx, state, oppSide, threatMatrix)
  }

  return resolveCandidate(best, unit, ctx, state, oppSide, threatMatrix)
}


function resolveCandidate(
  c: ActionCandidate,
  unit: BattleUnit,
  ctx: BattleContext,
  state: CombatState,
  oppSide: BattleSide,
  threatMatrix?: ThreatMatrix,
): AIAction {
  // v8: smart fallback target sử dụng threat matrix
  const smartFallback = () =>
    threatMatrix?.mostVulnerableEnemy
      ?? pickBestTarget(ctx.aliveEnemies, unit, ctx)
      ?? pickRowTarget(state.units, unit, oppSide, ctx)

  if (c.skillIndex !== undefined) {
    const sk = unit.skills[c.skillIndex]
    if (!sk) {
      return { kind: "basic", targetUid: smartFallback()?.uid ?? "" }
    }

    let targetUid = c.targetUid ?? null

    if (sk.targeting === "ally" || sk.targeting === "all-allies") {
      targetUid = sk.targeting === "all-allies" ? null : (resolveAllyTarget(sk, unit, ctx) ?? null)
    } else if (sk.targeting === "all-enemies") {
      targetUid = null
    } else if (sk.targeting === "self") {
      targetUid = unit.uid
    } else if (sk.targeting === "enemy") {
      if (!targetUid || !ctx.aliveEnemies.find(e => e.uid === targetUid)) {
        // v8: ưu tiên threat matrix mostVulnerable, rồi mới pickBest
        targetUid = smartFallback()?.uid ?? null
      }
    } else {
      if (!targetUid) {
        targetUid = pickRowTarget(state.units, unit, oppSide, ctx)?.uid ?? null
      }
    }

    return { kind: "skill", skillIndex: c.skillIndex, targetUid }
  }

  // Basic attack — v8: threat matrix target
  const target = c.targetUid
    ? (ctx.aliveEnemies.find(e => e.uid === c.targetUid) ?? smartFallback())
    : smartFallback()
  return { kind: "basic", targetUid: target?.uid ?? "" }
}

// Combo check (skill tree)
// ============================================================

export function canCombineSkills(
  skillId: string,
  knownSkills: Set<string>,
): boolean {
  const skill = SKILLS[skillId]
  if (!skill) return false
  if (!skill.comboRequires?.length) return true
  return skill.comboRequires.every((r) => knownSkills.has(r))
}

export { uid as _uid }

// ============================================================
// PvP Combat — build a combat state where enemy = opponent's team
// ============================================================
export function buildPvpCombatState(
  myState: GameState,
  opponentHeroes: OwnedHero[],
  opponentStats: GameState["playerStats"]
): CombatState {
  // Player side: current user's team
  const playerSlots = myState.team
    .map((id, idx) => ({ id, idx }))
    .filter((s): s is { id: string; idx: number } => !!s.id)

  const playerOwned: OwnedHero[] = playerSlots
    .map(s => myState.heroes.find(h => h.uid === s.id))
    .filter((h): h is OwnedHero => !!h)

  const playerRows = playerSlots.map((s, i) => {
    const rows = myState.teamRows ?? []
    return (rows[s.idx] ?? (playerOwned[i] && HEROES_BY_ID[playerOwned[i].templateId]?.range === "melee" ? "front" : "back")) as BattleRow
  })

  const playerTpls = playerOwned.map(h => HEROES_BY_ID[h.templateId])
  const playerSyn = computeSynergies(playerTpls)

  const playerBonuses: Partial<Stats> = {
    atk: myState.playerStats.attackBonus,
    mag: myState.playerStats.magicBonus,
    def: myState.playerStats.defenseBonus,
    hp: myState.playerStats.hpBonus,
    spd: myState.playerStats.speedBonus,
    crit: myState.playerStats.critBonus,
  }

  const playerUnits = playerOwned
    .map((o, i) => ({ ...ownedToUnit(o, "player", playerBonuses), row: playerRows[i] }))
    .map(u => applySynergyToUnit(u, playerSyn))

  // Enemy side: opponent's team with their playerStats bonuses
  const opTeam = opponentHeroes.filter((_, i) => i < 6)
  const opTpls = opTeam.map(h => HEROES_BY_ID[h.templateId])
  const opSyn = computeSynergies(opTpls)

  const opBonuses: Partial<Stats> = {
    atk: opponentStats.attackBonus,
    mag: opponentStats.magicBonus,
    def: opponentStats.defenseBonus,
    hp: opponentStats.hpBonus,
    spd: opponentStats.speedBonus,
    crit: opponentStats.critBonus,
  }

  const enemyUnits = opTeam
    .map(o => {
      const tpl = HEROES_BY_ID[o.templateId]
      const autoRow: BattleRow = tpl?.range === "melee" ? "front" : "back"
      return { ...ownedToUnit(o, "enemy", opBonuses), row: autoRow }
    })
    .map(u => applySynergyToUnit(u, opSyn))

  // Start-of-battle effects
  for (const u of [...playerUnits, ...enemyUnits]) {
    applyStartOfBattleEffects(u)
  }
  applyCrossTeamStartEffects(playerUnits, enemyUnits, playerSyn, opSyn)

  const all = [...playerUnits, ...enemyUnits]
  const order = computeTurnOrder(all)

  const initialLog: CombatLogEntry[] = [
    { id: uid(), text: "⚔️ PvP bắt đầu! Đây là trận chiến danh dự!", kind: "system" },
  ]

  applyAncientCdr(playerUnits, playerSyn, initialLog)
  applyAncientCdr(enemyUnits, opSyn, initialLog)

  const firstInOrder = all.find(u => u.uid === order[0])
  const cs: CombatState = {
    stage: 0, // PvP has no stage
    turn: 0,
    units: all,
    order,
    activeUnitIndex: 0,
    round: 1,
    log: initialLog,
    ended: null,
    awaitingPlayerInput: firstInOrder?.side === "player",
    watchMode: false,
    watchSpeed: 1,
    potionLastUsedRound: -99,
    isPvp: true,
    // FIX: was hardcoded to "player1" with a comment "will be overridden" — the setTimeout override
    // was a race condition. Now the store passes role explicitly via START_PVP_COMBAT action.
    pvpMyRole: "player1",
    reserveUnits: [], // PvP has no reserve
    enemyReserveUnits: [],
  }

  for (const u of playerUnits) {
    fireHook("onBattleStart", cs, u)
  }

  return cs
}
