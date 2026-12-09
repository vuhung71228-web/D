import test from "node:test"
import assert from "node:assert/strict"
import {
  parseCombatLogLine,
  resolveSkillAnimation,
  resolveBasicAttackAnimation,
} from "./skill-vfx-map"

test("parseCombatLogLine matches burn, bleed, and poison DoT engine log formats", () => {
  const burn = parseCombatLogLine("🔥 Hắc Long -245 (Bỏng ×1.15) [src:u1]")
  assert.deepEqual(burn.dot, {
    target: "Hắc Long",
    amount: 245,
    srcUid: "u1",
    kind: "burn",
  })

  const bleed = parseCombatLogLine("🩸 Kỵ Sĩ -880 (Chảy máu ×1.70 DoT×1.10) [src:u2]")
  assert.deepEqual(bleed.dot, {
    target: "Kỵ Sĩ",
    amount: 880,
    srcUid: "u2",
    kind: "bleed",
  })

  const poison = parseCombatLogLine("☠️ Boss Rừng -410 (Độc×3) [src:u3]")
  assert.deepEqual(poison.dot, {
    target: "Boss Rừng",
    amount: 410,
    srcUid: "u3",
    kind: "poison",
  })

  // Also preserves legacy "mất" phrasing
  const legacyPoison = parseCombatLogLine("☠️ Slime mất 75 (Độc) [src:u9]")
  assert.deepEqual(legacyPoison.dot, {
    target: "Slime",
    amount: 75,
    srcUid: "u9",
    kind: "poison",
  })
})

test("parseCombatLogLine parses damage, crit, miss, heal, and skill lines cleanly", () => {
  assert.deepEqual(parseCombatLogLine("Garen ⚔ Darius -1200 (CRIT!)").dmg, {
    attacker: "Garen",
    target: "Darius",
    amount: 1200,
    isCrit: true,
  })
  assert.deepEqual(parseCombatLogLine("Cung Thủ bị Sát Thủ né tránh!").miss, {
    attacker: "Cung Thủ",
    target: "Sát Thủ",
  })
  assert.deepEqual(parseCombatLogLine("★ Lyra dùng [Mưa Tên]").skill, {
    caster: "Lyra",
    skillName: "Mưa Tên",
  })
  assert.deepEqual(parseCombatLogLine("Seraphina hồi 420 HP cho Arthur").heal, {
    caster: "Seraphina",
    target: "Arthur",
    amount: 420,
    self: false,
  })
  assert.deepEqual(parseCombatLogLine("💚 Arthur hồi 180 HP (Hồi Sinh)").heal, {
    target: "Arthur",
    amount: 180,
    self: true,
  })
  assert.deepEqual(parseCombatLogLine("★L2 Seraphina→Arthur hồi 550HP").heal, {
    caster: "Seraphina",
    target: "Arthur",
    amount: 550,
    self: false,
  })
})

test("resolveSkillAnimation maps beastkin, marksman, pirate, plague, and boss skills to distinct VFX & SFX", () => {
  const feral = resolveSkillAnimation("feralLeap")
  assert.equal(feral.vfx, "bite_fangs")
  assert.equal(feral.sfx, "bite")

  const bleedRake = resolveSkillAnimation("b_bleed_rake")
  assert.equal(bleedRake.vfx, "claw_rake")
  assert.equal(bleedRake.sfx, "claw")
  assert.equal(bleedRake.isBossOrUlt, true)

  const arrow = resolveSkillAnimation("pierceShot")
  assert.equal(arrow.vfx, "arrow_shot")
  assert.equal(arrow.projectile, "arrow")
  assert.equal(arrow.sfx, "bow")

  const cannon = resolveSkillAnimation("broadsideCannon")
  assert.equal(cannon.vfx, "cannon_blast")
  assert.equal(cannon.projectile, "cannon")
  assert.equal(cannon.sfx, "cannon")

  const plague = resolveSkillAnimation("plagueNova_evo")
  assert.equal(plague.vfx, "poison_cloud")
  assert.equal(plague.projectile, "venom")
  assert.equal(plague.isBossOrUlt, true)

  const bossMeteor = resolveSkillAnimation("b_meteor")
  assert.equal(bossMeteor.vfx, "boss_inferno")
  assert.equal(bossMeteor.sfx, "boss_skill")
  assert.equal(bossMeteor.isBossOrUlt, true)
})

test("resolveBasicAttackAnimation differentiates beastkin, marksman, mage, pirate, and melee basic attacks", () => {
  const beast = resolveBasicAttackAnimation({ origins: ["beastkin"], role: "warrior", range: "melee", isBoss: false })
  assert.equal(beast.vfx, "bite_fangs")
  assert.equal(beast.sfx, "bite")

  const ranger = resolveBasicAttackAnimation({ origins: ["forest"], role: "marksman", range: "ranged", isBoss: false })
  assert.equal(ranger.projectile, "arrow")
  assert.equal(ranger.sfx, "bow")

  const pirate = resolveBasicAttackAnimation({ origins: ["pirate"], role: "marksman", range: "ranged", isBoss: false })
  assert.equal(pirate.projectile, "cannon")
  assert.equal(pirate.sfx, "cannon")

  const knight = resolveBasicAttackAnimation({ origins: ["imperial"], role: "warrior", range: "melee", isBoss: false })
  assert.equal(knight.vfx, "attack")
  assert.equal(knight.sfx, "slash")
})
