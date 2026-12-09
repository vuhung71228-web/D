# Game v45 — Báo Cáo Sửa Lỗi Triệt Để

## Tóm Tắt
Phân tích toàn bộ 6493 dòng combat.ts + 3180 dòng skills.ts + 655 dòng items.ts + 672 dòng factions.ts + 3402 dòng store.tsx.

---

## BUG NGUỒN GỐC: Damage Bùng Nổ

### Bug #1 — CRITICAL: Synergy Stacking Multiplicative
**File:** `combat.ts` → `applySynergyToUnit()`  
**Vấn đề:** Passive modifier (+25% ATK từ gunneryOfficer) apply trong `computeHeroStats`, sau đó synergy Hải Quân (+10% ATK) nhân TIẾP lên ATK đã boost → stacking multiplicative.  
**Ví dụ:** 567 ATK → passive ×1.25 = 708 → synergy ×1.10 = 779 (đúng ra phải là 567 × 1.35 = 765)  
**Fix:** `applySynergyToUnit` giờ tính bonus từ `__baseStats` và CỘNGvào stats thay vì nhân, đảm bảo additive với passive.

### Bug #2 — CRITICAL: RARITY_SKILL_MULT Quá Cao
**File:** `combat.ts`  
**Vấn đề:** legendary 1.38 × lv5 scaleMult 1.60 = ×2.21 — damage gấp đôi so với thiết kế.  
**Fix:** Giảm xuống: common=1.0, rare=1.04, epic=1.07, legendary=1.12, mythic=1.18, celestial=1.25.

### Bug #3 — HIGH: critDmg Cap Quá Cao
**File:** `combat.ts` → `rollDamage()`  
**Fix:** Cap từ 210% xuống 180%.

### Bug #4 — HIGH: Global Damage Cap Quá Cao  
**File:** `combat.ts`  
**Fix:** Cap từ 5× hpMax xuống 3× hpMax.

### Bug #5 — HIGH: atkUp Status Không Có Cap
**File:** `combat.ts` → `rollDamage()`  
**Vấn đề:** blessing + synergy + skill + item = +200% ATK không kiểm soát.  
**Fix:** Cap tổng atkUp net tối đa +100%.

### Bug #6 — MEDIUM: Tank DEF→ATK Conversion Không Có Cap
**File:** `combat.ts`  
**Fix:** Cap tankDefBonus tối đa 200 flat để ironhullBody không biến tank thành DPS.

### Bug #7 — CRITICAL: Navy Volley Không Được Implement
**File:** `combat.ts`, `store.tsx`  
**Vấn đề:** `bonusId "navy-volley-1"` định nghĩa trong factions.ts nhưng không có code thực thi → passive gunneryOfficer không kích hoạt đúng.  
**Fix:** Thêm `_applyNavyVolley()` gọi sau mỗi vòng trong `store.tsx`, thực hiện đúng cơ chế Volley 3 lượt (2 lượt khi có gunneryOfficer) và đạn pháo 120% ATK True.

### Bug #8 — HIGH: Marksman Volley Không Được Implement
**File:** `combat.ts`, `store.tsx`  
**Fix:** Implement cùng trong `_applyNavyVolley()`.

---

## Sửa Skills Overpowered

| Skill | Vấn đề | Fix |
|-------|---------|-----|
| `bloodFrenzy` | atkUp 80% | → 50% |
| `overclock` | atkUp 60% | → 40% |
| `admiralCommand` | atkUp 60%, spdUp 70% | → 40%, 40% |
| `cyberGhost` | atkDown/Up 50% swing 100% | → 30% |
| `pirateKingDive` | atkUp turns=99 vĩnh viễn | → turns=5 |
| `infiniteBlade` | atkUp turns=99 vĩnh viễn | → turns=5 |
| `siegeBombardment` | defDown/atkUp turns=99 | → turns=5 |

## Sửa Passive Modifiers

| Passive | Vấn đề | Fix |
|---------|---------|-----|
| `admiralPresence` | +20% tất cả chỉ số (90% tổng) | → chỉ +15% ATK+HP |
| `demonTeleport` | +35% ATK +30% Crit | → +25% ATK +20% Crit |
| `eternalDarkness` | +40% ATK +25% LS | → +30% ATK +20% LS |

## Sửa Items

| Item | Vấn đề | Fix |
|------|---------|-----|
| `w_heartseeker` | execute threshold=0.7 +250% | → 0.35 +150% |
| `w_deathrune_divine` | threshold=0.5 +120% | → 0.4 +80% |
| `w_primordialoath` | bloodPact 0.60×3=+180% | → 0.45×3=+135% |
| `w_spelleater` | soulDrain stealPct=0.15 | → 0.08 |

---

## Tác Động Ước Tính

**Cross Pháo Thủ lv6 tại Tầng 5 (trước → sau fix):**
- ATK effective: 942 → 765 (−19%)
- fullBroadside damage CRIT: ~12,614 → ~3,200–4,100 ✅
- Đạn pháo True gunneryOfficer: giờ dùng base ATK 567×1.35=765 → 765×1.2×1.7=1,561/đạn ×2=3,122 ✅
- Navy Volley: giờ thực sự kích hoạt đúng period

