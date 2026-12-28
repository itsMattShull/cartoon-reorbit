import test from 'node:test'
import assert from 'node:assert/strict'
import {
  resolveRaidRound, checkRaidBossAvailability, nextRaidBossSlotAt,
  JOIN_WINDOW_SECONDS, ROUND_TIMEOUT_SECONDS, MAX_PARTY_SIZE, LAST_JOINER_GRACE_SECONDS,
  effectiveHitStreakThreshold, applyRaidSpecialAttack,
  detectPhaseBreakpointsCrossed, applyPhaseEscalation, countLandedPartyHits,
  shouldEnrageTrigger, applyEnrageEscalation, isUltimateFireRound, isUltimateTelegraphRound,
  shouldTeamComboTrigger, detectMilestonesCrossed,
  computeRaidSizeScalePercent, filterAndScaleRaidRewardRows, resolveRaidDifficultyPercent,
} from '../server/utils/cmoonEnemyRaid.js'
import { SPECIAL_ACTION, PARALYZED_ACTION, HIT_STREAK_THRESHOLD, PLAYER_MAX_HP, NORMAL_HIT_DAMAGE, CRITICAL_HIT_DAMAGE, HEAL_ON_SUCCESSFUL_BLOCK } from '../server/utils/cmoonEnemyBattle.js'

const baseEnemyMember = { critChanceAgainstPercent: 0, critChanceFromPercent: 0, maxHp: 20 }

test('constants: sane defaults for the join window, round timeout, and party size', () => {
  assert.equal(JOIN_WINDOW_SECONDS, 60)
  assert.equal(ROUND_TIMEOUT_SECONDS > 0, true)
  assert.equal(MAX_PARTY_SIZE, 4)
  assert.equal(LAST_JOINER_GRACE_SECONDS, 5)
})

test('resolveRaidRound: every participant resolves against the SAME enemyAction', () => {
  const participants = [
    { userId: 'a', action: 'ATTACK_HIGH', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
    { userId: 'b', action: 'BLOCK_HIGH', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
    { userId: 'c', action: 'ATTACK_LOW', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
  ]
  const result = resolveRaidRound({ enemyAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember, participants })
  assert.equal(result.perParticipant.length, 3)
  for (const p of result.perParticipant) {
    assert.equal(p.enemyAction, 'ATTACK_HIGH')
  }
  // b blocked the exact lane the enemy attacked — a genuinely successful block, so they heal
  // rather than take damage (already at PLAYER_MAX_HP, so it just stays capped).
  const b = result.perParticipant.find(p => p.userId === 'b')
  assert.equal(b.playerBlocked, true)
  assert.equal(b.playerHit, false)
  assert.equal(b.hpRemaining, PLAYER_MAX_HP)
})

test('resolveRaidRound: enemyDamageDealt is the SUM of every participant landing a hit, not just one', () => {
  // Force every participant's attack to land: the enemy's action is ATTACK_LOW (an attack, not a
  // block), so attackLands(playerAction=ATTACK_HIGH, enemyAction=ATTACK_LOW) is always true
  // regardless of lane, since the enemy never blocks anything this round.
  const participants = [
    { userId: 'a', action: 'ATTACK_HIGH', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
    { userId: 'b', action: 'ATTACK_LOW', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
    { userId: 'c', action: 'ATTACK_HIGH', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
    { userId: 'd', action: 'ATTACK_LOW', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
  ]
  const result = resolveRaidRound({ enemyAction: 'ATTACK_LOW', enemyMember: baseEnemyMember, participants })
  assert.equal(result.perParticipant.every(p => p.enemyHit), true)
  assert.equal(result.enemyDamageDealt, 4 * NORMAL_HIT_DAMAGE)
})

test('resolveRaidRound: a 100% crit-against enemy makes every landed player hit deal CRITICAL_HIT_DAMAGE', () => {
  const critEnemy = { ...baseEnemyMember, critChanceAgainstPercent: 100 }
  const participants = [
    { userId: 'a', action: 'ATTACK_HIGH', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
    { userId: 'b', action: 'ATTACK_LOW', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
  ]
  const result = resolveRaidRound({ enemyAction: 'ATTACK_LOW', enemyMember: critEnemy, participants })
  assert.equal(result.enemyDamageDealt, 2 * CRITICAL_HIT_DAMAGE)
  for (const p of result.perParticipant) assert.equal(p.enemyCrit, true)
})

test('resolveRaidRound: a 100% crit-from enemy deals CRITICAL_HIT_DAMAGE to every hit participant independently', () => {
  const critEnemy = { ...baseEnemyMember, critChanceFromPercent: 100 }
  const participants = [
    { userId: 'a', action: 'BLOCK_HIGH', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
    { userId: 'b', action: 'BLOCK_HIGH', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
  ]
  // The enemy attacks LOW, so BLOCK_HIGH does not cancel it — both participants take the hit.
  const result = resolveRaidRound({ enemyAction: 'ATTACK_LOW', enemyMember: critEnemy, participants })
  for (const p of result.perParticipant) {
    assert.equal(p.playerHit, true)
    assert.equal(PLAYER_MAX_HP - p.hpRemaining, CRITICAL_HIT_DAMAGE)
  }
})

test('resolveRaidRound: a custom enemyMember.baseDamage sets the enemy\'s landed-hit damage against every participant (crit deals double it), never affecting a participant\'s own damage against the enemy', () => {
  const heavyEnemy = { ...baseEnemyMember, baseDamage: 40, critChanceFromPercent: 100 }
  const bigHp = 1000
  const participants = [
    { userId: 'a', action: 'BLOCK_HIGH', hpRemaining: bigHp, maxHp: bigHp },
    { userId: 'b', action: 'ATTACK_HIGH', hpRemaining: bigHp, maxHp: bigHp },
  ]
  // The enemy attacks LOW, so BLOCK_HIGH does not cancel it — both participants take the hit.
  const result = resolveRaidRound({ enemyAction: 'ATTACK_LOW', enemyMember: heavyEnemy, participants })
  for (const p of result.perParticipant) {
    assert.equal(p.playerHit, true)
    assert.equal(bigHp - p.hpRemaining, 80) // crit: 40 * 2
  }
  // Participant 'b' attacked HIGH against an enemy attacking LOW — their own attack lands on the
  // enemy, and that damage is unaffected by the enemy's own baseDamage.
  const b = result.perParticipant.find(p => p.userId === 'b')
  assert.equal(b.enemyHit, true)
  assert.equal(b.enemyDamage, NORMAL_HIT_DAMAGE)
})

test('resolveRaidRound: a knocked-out participant this round is flagged and floored at 0 HP', () => {
  const critEnemy = { ...baseEnemyMember, critChanceFromPercent: 100 }
  const participants = [{ userId: 'a', action: 'BLOCK_HIGH', hpRemaining: 1, maxHp: PLAYER_MAX_HP }]
  const result = resolveRaidRound({ enemyAction: 'ATTACK_LOW', enemyMember: critEnemy, participants })
  const [p] = result.perParticipant
  assert.equal(p.hpRemaining, 0)
  assert.equal(p.knockedOut, true)
})

test('resolveRaidRound: a successful block heals 1 HP capped at PLAYER_MAX_HP, independent per participant', () => {
  const participants = [{ userId: 'a', action: 'BLOCK_HIGH', hpRemaining: PLAYER_MAX_HP - 1, maxHp: PLAYER_MAX_HP }]
  const result = resolveRaidRound({ enemyAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember, participants })
  const [p] = result.perParticipant
  assert.equal(p.playerBlocked, true)
  assert.equal(p.hpRemaining, PLAYER_MAX_HP)
  assert.equal(p.hpRemaining - (PLAYER_MAX_HP - 1), HEAL_ON_SUCCESSFUL_BLOCK)
})

test('resolveRaidRound: the heal-on-block cap follows each participant\'s OWN maxHp, not a shared constant', () => {
  // A raid party can genuinely have different max HPs per member (different cMoon ranks — see
  // getPlayerCombatMaxHp() in server/utils/cmoon.js), so this must never fall back to a single
  // shared PLAYER_MAX_HP for everyone.
  const boostedMaxHp = PLAYER_MAX_HP + 4
  const participants = [
    { userId: 'a', action: 'BLOCK_HIGH', hpRemaining: PLAYER_MAX_HP - 1, maxHp: PLAYER_MAX_HP },
    { userId: 'b', action: 'BLOCK_HIGH', hpRemaining: boostedMaxHp - 1, maxHp: boostedMaxHp },
  ]
  const result = resolveRaidRound({ enemyAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember, participants })
  const a = result.perParticipant.find(p => p.userId === 'a')
  const b = result.perParticipant.find(p => p.userId === 'b')
  assert.equal(a.hpRemaining, PLAYER_MAX_HP)
  assert.equal(b.hpRemaining, boostedMaxHp)
})

test('resolveRaidRound: rejects an invalid enemy action', () => {
  assert.throws(() => resolveRaidRound({ enemyAction: 'NOT_REAL', enemyMember: baseEnemyMember, participants: [] }))
})

test('resolveRaidRound: rejects an invalid participant action', () => {
  assert.throws(() => resolveRaidRound({
    enemyAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember,
    participants: [{ userId: 'a', action: 'NOT_REAL', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP }],
  }))
})

test('resolveRaidRound: an empty participant list resolves with zero damage and an empty result', () => {
  const result = resolveRaidRound({ enemyAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember, participants: [] })
  assert.deepEqual(result.perParticipant, [])
  assert.equal(result.enemyDamageDealt, 0)
})

test('checkRaidBossAvailability: never defeated -> always available regardless of settings', () => {
  const result = checkRaidBossAvailability({ raidOneTime: true, raidCooldownMinutes: 999, raidDefeatedAt: null })
  assert.equal(result.available, true)
})

test('checkRaidBossAvailability: one-time boss stays unavailable forever after a defeat', () => {
  const result = checkRaidBossAvailability(
    { raidOneTime: true, raidCooldownMinutes: 0, raidDefeatedAt: new Date(0) },
    Date.now() + 1000 * 60 * 60 * 24 * 365, // a year later — still blocked, no auto-expiry
  )
  assert.equal(result.available, false)
  assert.match(result.message, /revived by an admin/i)
})

test('checkRaidBossAvailability: cooldown blocks until it elapses, then auto-clears with no admin action', () => {
  const defeatedAt = new Date('2026-01-01T00:00:00Z')
  const stillCoolingDown = checkRaidBossAvailability(
    { raidOneTime: false, raidCooldownMinutes: 60, raidDefeatedAt: defeatedAt },
    new Date('2026-01-01T00:30:00Z').getTime(),
  )
  assert.equal(stillCoolingDown.available, false)
  assert.equal(stillCoolingDown.availableAt.getTime(), new Date('2026-01-01T01:00:00Z').getTime())

  const afterCooldown = checkRaidBossAvailability(
    { raidOneTime: false, raidCooldownMinutes: 60, raidDefeatedAt: defeatedAt },
    new Date('2026-01-01T01:00:00Z').getTime(),
  )
  assert.equal(afterCooldown.available, true)
})

test('checkRaidBossAvailability: raidOneTime false and cooldown 0 ignores a leftover raidDefeatedAt entirely', () => {
  // An admin who previously set raidOneTime (or a cooldown) and later turned both back off must
  // not have the member stay stuck unavailable just because raidDefeatedAt is still set from
  // before — see raidOneTime's own schema comment.
  const result = checkRaidBossAvailability({ raidOneTime: false, raidCooldownMinutes: 0, raidDefeatedAt: new Date() })
  assert.equal(result.available, true)
})

test('checkRaidBossAvailability: raidOneTime takes precedence over a configured cooldown', () => {
  const result = checkRaidBossAvailability({ raidOneTime: true, raidCooldownMinutes: 5, raidDefeatedAt: new Date() })
  assert.equal(result.available, false)
  assert.match(result.message, /revived by an admin/i)
})

test('checkRaidBossAvailability: riddleGateSolved omitted (no gate) behaves exactly as before', () => {
  const result = checkRaidBossAvailability({ raidOneTime: false, raidCooldownMinutes: 0, raidDefeatedAt: null })
  assert.equal(result.available, true)
})

test('checkRaidBossAvailability: an unsolved riddle gate blocks even a never-defeated boss', () => {
  const result = checkRaidBossAvailability({ raidOneTime: false, raidCooldownMinutes: 0, raidDefeatedAt: null, riddleGateSolved: false })
  assert.equal(result.available, false)
  assert.match(result.message, /riddle/i)
})

test('checkRaidBossAvailability: a solved riddle gate falls through to the normal one-time/cooldown checks', () => {
  const result = checkRaidBossAvailability({ raidOneTime: true, raidCooldownMinutes: 0, raidDefeatedAt: new Date(), riddleGateSolved: true })
  assert.equal(result.available, false)
  assert.match(result.message, /revived by an admin/i)
})

// ── nextRaidBossSlotAt (the /api/onboarding/events.get.js raid-boss countdown's own combining
// logic — never calls checkRaidBossAvailability's real-time Date.now() default so every case here
// is deterministic) ──────────────────────────────────────────────────────────────────────────
test('nextRaidBossSlotAt: no raid bosses at all -> noneAvailable', () => {
  const result = nextRaidBossSlotAt({ bosses: [], personalSoloWinCount: 0 }, Date.now())
  assert.deepEqual(result, { noneAvailable: true, availableNow: false, nextAvailableAt: null })
})

test('nextRaidBossSlotAt: a never-defeated boss and no popup cooldown -> available now', () => {
  const bosses = [{ id: 'a', minPriorDefeats: 0, raidOneTime: false, raidCooldownMinutes: 60, raidDefeatedAt: null }]
  const result = nextRaidBossSlotAt({ bosses, personalSoloWinCount: 0 }, Date.now())
  assert.equal(result.availableNow, true)
  assert.equal(result.nextAvailableAt, null)
})

test('nextRaidBossSlotAt: boss off cooldown but the shared popup cooldown is still active -> waits on the popup cooldown', () => {
  const bosses = [{ id: 'a', minPriorDefeats: 0, raidOneTime: false, raidCooldownMinutes: 60, raidDefeatedAt: null }]
  const popupNextAvailableAt = new Date('2026-01-01T02:00:00Z')
  const result = nextRaidBossSlotAt({ bosses, personalSoloWinCount: 0, popupNextAvailableAt }, new Date('2026-01-01T00:00:00Z').getTime())
  assert.equal(result.availableNow, false)
  assert.equal(result.nextAvailableAt.getTime(), popupNextAvailableAt.getTime())
})

test('nextRaidBossSlotAt: boss still on its own cooldown with no popup cooldown -> waits on the boss', () => {
  const defeatedAt = new Date('2026-01-01T00:00:00Z')
  const bosses = [{ id: 'a', minPriorDefeats: 0, raidOneTime: false, raidCooldownMinutes: 60, raidDefeatedAt: defeatedAt }]
  const result = nextRaidBossSlotAt({ bosses, personalSoloWinCount: 0 }, new Date('2026-01-01T00:30:00Z').getTime())
  assert.equal(result.availableNow, false)
  assert.equal(result.nextAvailableAt.getTime(), new Date('2026-01-01T01:00:00Z').getTime())
})

test('nextRaidBossSlotAt: both gates active -> the LATER of the two wins, whichever that is', () => {
  const defeatedAt = new Date('2026-01-01T00:00:00Z')
  const bosses = [{ id: 'a', minPriorDefeats: 0, raidOneTime: false, raidCooldownMinutes: 60, raidDefeatedAt: defeatedAt }]
  const now = new Date('2026-01-01T00:30:00Z').getTime()
  // Boss clears at 01:00; popup clears at 00:45 — boss is later, so boss wins.
  const bossLater = nextRaidBossSlotAt({ bosses, personalSoloWinCount: 0, popupNextAvailableAt: new Date('2026-01-01T00:45:00Z') }, now)
  assert.equal(bossLater.nextAvailableAt.getTime(), new Date('2026-01-01T01:00:00Z').getTime())
  // Boss clears at 01:00; popup clears at 02:00 — popup is later, so popup wins.
  const popupLater = nextRaidBossSlotAt({ bosses, personalSoloWinCount: 0, popupNextAvailableAt: new Date('2026-01-01T02:00:00Z') }, now)
  assert.equal(popupLater.nextAvailableAt.getTime(), new Date('2026-01-01T02:00:00Z').getTime())
})

test('nextRaidBossSlotAt: a candidate whose minPriorDefeats this player has not met is never counted', () => {
  const bosses = [{ id: 'a', minPriorDefeats: 10, raidOneTime: false, raidCooldownMinutes: 0, raidDefeatedAt: null }]
  const result = nextRaidBossSlotAt({ bosses, personalSoloWinCount: 0 }, Date.now())
  assert.deepEqual(result, { noneAvailable: true, availableNow: false, nextAvailableAt: null })
})

test('nextRaidBossSlotAt: a one-time boss already defeated contributes nothing (permanently locked, not a future slot)', () => {
  const bosses = [{ id: 'a', minPriorDefeats: 0, raidOneTime: true, raidCooldownMinutes: 0, raidDefeatedAt: new Date() }]
  const result = nextRaidBossSlotAt({ bosses, personalSoloWinCount: 0 }, Date.now())
  assert.deepEqual(result, { noneAvailable: true, availableNow: false, nextAvailableAt: null })
})

test('nextRaidBossSlotAt: a riddle-locked boss contributes nothing until solved', () => {
  const bosses = [{ id: 'a', minPriorDefeats: 0, raidOneTime: false, raidCooldownMinutes: 0, raidDefeatedAt: null }]
  const locked = nextRaidBossSlotAt({ bosses, personalSoloWinCount: 0, riddleSolvedByEnemyId: new Map([['a', false]]) }, Date.now())
  assert.deepEqual(locked, { noneAvailable: true, availableNow: false, nextAvailableAt: null })
  // A boss missing from the map defaults to solved/unlocked, same as consider.post.js's `?? true`.
  const unmapped = nextRaidBossSlotAt({ bosses, personalSoloWinCount: 0, riddleSolvedByEnemyId: new Map() }, Date.now())
  assert.equal(unmapped.availableNow, true)
})

test('nextRaidBossSlotAt: one permanently-locked boss plus one still-cooling-down boss -> the cooling-down one is the real answer, not noneAvailable', () => {
  const bosses = [
    { id: 'locked', minPriorDefeats: 0, raidOneTime: true, raidCooldownMinutes: 0, raidDefeatedAt: new Date('2020-01-01T00:00:00Z') },
    { id: 'cooling', minPriorDefeats: 0, raidOneTime: false, raidCooldownMinutes: 60, raidDefeatedAt: new Date('2026-01-01T00:00:00Z') },
  ]
  const result = nextRaidBossSlotAt({ bosses, personalSoloWinCount: 0 }, new Date('2026-01-01T00:30:00Z').getTime())
  assert.equal(result.noneAvailable, false)
  assert.equal(result.nextAvailableAt.getTime(), new Date('2026-01-01T01:00:00Z').getTime())
})

test('nextRaidBossSlotAt: any eligible candidate already available short-circuits the earliest-cooldown search', () => {
  const bosses = [
    { id: 'cooling', minPriorDefeats: 0, raidOneTime: false, raidCooldownMinutes: 60, raidDefeatedAt: new Date() },
    { id: 'free', minPriorDefeats: 0, raidOneTime: false, raidCooldownMinutes: 0, raidDefeatedAt: null },
  ]
  const result = nextRaidBossSlotAt({ bosses, personalSoloWinCount: 0 }, Date.now())
  assert.equal(result.availableNow, true)
  assert.equal(result.nextAvailableAt, null)
})

// ── Special attacks in a raid (see cmoonEnemyRaid.js's own header comment) ─────────────────────
test('re-exports the solo battle\'s special-attack constants unchanged', () => {
  assert.equal(SPECIAL_ACTION, 'SPECIAL_ATTACK')
  assert.equal(PARALYZED_ACTION, 'PARALYZED')
  assert.equal(HIT_STREAK_THRESHOLD, 3)
})

// ── Captain boost effect (GlobalGameConfig.cMoonCaptainBoostEnabled) ────────────────────────────
// Signature is now (baseThreshold, captainBoostEnabled, anyCaptainPresent) — baseThreshold is each
// attack's own requiredHitStreak (1-10, default 3) rather than a single hardcoded constant, so a
// captain's presence lowers WHATEVER threshold was passed in by 1 (floored at 1), not to a fixed 2.
test('effectiveHitStreakThreshold: only lowers the threshold when BOTH the toggle is on AND a captain is present', () => {
  assert.equal(effectiveHitStreakThreshold(HIT_STREAK_THRESHOLD, false, false), HIT_STREAK_THRESHOLD)
  assert.equal(effectiveHitStreakThreshold(HIT_STREAK_THRESHOLD, false, true), HIT_STREAK_THRESHOLD)
  assert.equal(effectiveHitStreakThreshold(HIT_STREAK_THRESHOLD, true, false), HIT_STREAK_THRESHOLD)
  assert.equal(effectiveHitStreakThreshold(HIT_STREAK_THRESHOLD, true, true), HIT_STREAK_THRESHOLD - 1)
})

test('effectiveHitStreakThreshold: applies to any attack-specific base, floored at 1', () => {
  assert.equal(effectiveHitStreakThreshold(4, true, true), 3)
  assert.equal(effectiveHitStreakThreshold(1, true, true), 1) // floored, never 0
  assert.equal(effectiveHitStreakThreshold(1, false, false), 1)
  // Missing/invalid base falls back to the plain HIT_STREAK_THRESHOLD constant.
  assert.equal(effectiveHitStreakThreshold(undefined, false, false), HIT_STREAK_THRESHOLD)
})

// ── Map effect: CMoonEnemyMap.specialThresholdReduction (4th param, additive with captain) ─────
test('effectiveHitStreakThreshold: a map reduction applies even with no captain boost at all', () => {
  assert.equal(effectiveHitStreakThreshold(4, false, false, 1), 3)
  assert.equal(effectiveHitStreakThreshold(4, false, false, 0), 4)
})

test('effectiveHitStreakThreshold: a map reduction stacks additively with an active captain boost', () => {
  assert.equal(effectiveHitStreakThreshold(5, true, true, 1), 3) // -1 captain, -1 map
  assert.equal(effectiveHitStreakThreshold(5, true, false, 1), 4) // captain inactive this round, -1 map only
})

test('effectiveHitStreakThreshold: the combined reduction is still floored at 1, never 0 or negative', () => {
  assert.equal(effectiveHitStreakThreshold(2, true, true, 5), 1)
  assert.equal(effectiveHitStreakThreshold(1, false, false, 10), 1)
})

test('effectiveHitStreakThreshold: an omitted map reduction defaults to 0 (no behavior change)', () => {
  assert.equal(effectiveHitStreakThreshold(4, true, true), effectiveHitStreakThreshold(4, true, true, 0))
})

// ── Raid special-attack charge banking (closeRound in cmoonRaidSocket.js) ──────────────────────
// Regression test for a real "infinite special attacks" bug: closeRound's own banking math
// (`p.hitStreak = Math.max(0, p.hitStreak - hitStreakThreshold)`, done once per round, in the
// branch for whoever just fired) only ever discharges ONE threshold's worth per fire. Before this
// fix, the accumulate branch (`p.hitStreak = result.enemyHit ? p.hitStreak + 1 : 0`) never capped
// how high hitStreak could climb while a player simply held off firing — so an unbroken hit
// streak could bank arbitrarily many charges (hitStreak=30 at threshold=3 discharges to 27, still
// >= 3, so specialCharged stays true and the SAME charge can fire again next round, and again,
// ~9 more times from one streak). The fix caps accumulation at (2 * threshold - 1), so firing
// once always leaves a leftover strictly below threshold -- banking at most a partial head start
// toward the NEXT charge, never a second charge outright. These tests replicate closeRound's own
// two-branch formula exactly (mirroring this session's established pattern for testing logic
// embedded in that function, which isn't itself exported/unit-testable directly).
function replicateBankingRound({ hitStreak, specialCharged, threshold, fired, enemyHit }) {
  if (fired) {
    const newStreak = Math.max(0, hitStreak - threshold)
    return { hitStreak: newStreak, specialCharged: newStreak >= threshold }
  }
  const maxBankedStreak = threshold * 2 - 1
  const newStreak = enemyHit ? Math.min(hitStreak + 1, maxBankedStreak) : 0
  return { hitStreak: newStreak, specialCharged: specialCharged || newStreak >= threshold }
}

test('special-attack banking: firing at exactly the threshold discharges fully (3/3 -> 0/3, not charged)', () => {
  const result = replicateBankingRound({ hitStreak: 3, specialCharged: true, threshold: 3, fired: true })
  assert.deepEqual(result, { hitStreak: 0, specialCharged: false })
})

test('special-attack banking: firing with one extra landed hit banks that one hit, per the original "5/3 -> 2/3" design', () => {
  const result = replicateBankingRound({ hitStreak: 5, specialCharged: true, threshold: 3, fired: true })
  assert.deepEqual(result, { hitStreak: 2, specialCharged: false }) // 2 < 3 -- NOT immediately re-charged
})

test('special-attack banking: an unbroken hit streak is capped, never climbing past one hit short of a second charge', () => {
  let state = { hitStreak: 0, specialCharged: false }
  // 20 consecutive landed hits with no firing in between -- would reach hitStreak=20 uncapped.
  for (let i = 0; i < 20; i++) {
    state = replicateBankingRound({ ...state, threshold: 3, fired: false, enemyHit: true })
  }
  assert.equal(state.hitStreak, 5) // capped at 2*3 - 1 = 5, never 20
  assert.equal(state.specialCharged, true)
})

test('special-attack banking: firing from the capped streak always ends charged=false -- no free second fire', () => {
  // The exploit this regression guards against: before the fix, discharging from a long banked
  // streak could land ABOVE threshold again, letting the SAME banked streak fire for free on
  // several consecutive rounds with zero new hits landed in between.
  const state = replicateBankingRound({ hitStreak: 5, specialCharged: true, threshold: 3, fired: true }) // 5 = the cap
  assert.equal(state.specialCharged, false) // immediately dischargeable to false, not stuck >= threshold
  assert.equal(state.hitStreak < 3, true)
})

test('special-attack banking: the cap scales with a lowered captain-boost threshold too (2 -> max banked 3)', () => {
  let state = { hitStreak: 0, specialCharged: false }
  for (let i = 0; i < 10; i++) {
    state = replicateBankingRound({ ...state, threshold: 2, fired: false, enemyHit: true })
  }
  assert.equal(state.hitStreak, 3) // capped at 2*2 - 1 = 3, never 10
  state = replicateBankingRound({ ...state, threshold: 2, fired: true })
  assert.deepEqual(state, { hitStreak: 1, specialCharged: false }) // 1 < 2, not re-charged
})

test('resolveRaidRound: partyAtkBonus increases every participant\'s own landed-hit damage on the enemy', () => {
  let sawAHit = false
  for (let i = 0; i < 200; i++) {
    const participants = [{ userId: 'a', action: 'ATTACK_HIGH', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP }]
    const result = resolveRaidRound({ enemyAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember, participants, partyAtkBonus: 6 })
    const [p] = result.perParticipant
    if (p.enemyHit) { sawAHit = true; assert.equal(result.enemyDamageDealt, NORMAL_HIT_DAMAGE + 6) }
  }
  assert.equal(sawAHit, true)
})

test('resolveRaidRound: enemyAtkBonus increases the damage the boss deals to every participant it hits, floored at 0', () => {
  // enemyAction is a fixed parameter here (never rolled internally, unlike the solo battle's own
  // resolveRound) — ATTACK_LOW against a BLOCK_HIGH (wrong-lane) participant always lands, no
  // trial loop needed to eventually see a hit. hpRemaining/maxHp are deliberately well above the
  // damage dealt so the floor-at-0 clamp in resolveRaidRound itself never masks the real number.
  const bigHp = PLAYER_MAX_HP + 100
  const participants = [{ userId: 'a', action: 'BLOCK_HIGH', hpRemaining: bigHp, maxHp: bigHp }]
  const result = resolveRaidRound({ enemyAction: 'ATTACK_LOW', enemyMember: baseEnemyMember, participants, enemyAtkBonus: 5 })
  const [p] = result.perParticipant
  assert.equal(p.playerHit, true)
  assert.equal(bigHp - p.hpRemaining, NORMAL_HIT_DAMAGE + 5)

  // A heavy enough penalty floors the boss's dealt damage at 0 for every participant.
  const flooredResult = resolveRaidRound({ enemyAction: 'ATTACK_LOW', enemyMember: baseEnemyMember, participants, enemyAtkBonus: -999 })
  assert.equal(flooredResult.perParticipant[0].hpRemaining, bigHp)
})

test('resolveRaidRound: PARALYZED_ACTION as the enemyAction means the boss lands on nobody this round', () => {
  const participants = [
    { userId: 'a', action: 'ATTACK_HIGH', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
    { userId: 'b', action: 'BLOCK_LOW', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
  ]
  const result = resolveRaidRound({ enemyAction: PARALYZED_ACTION, enemyMember: baseEnemyMember, participants })
  for (const p of result.perParticipant) assert.equal(p.playerHit, false)
})

test('resolveRaidRound: PARALYZED_ACTION as a participant\'s own action means they can never land a hit', () => {
  const participants = [{ userId: 'a', action: PARALYZED_ACTION, hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP }]
  for (let i = 0; i < 100; i++) {
    const result = resolveRaidRound({ enemyAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember, participants })
    assert.equal(result.perParticipant[0].enemyHit, false)
  }
})

test('resolveRaidRound: SPECIAL_ACTION as a participant\'s own action never lands a lane hit on the enemy', () => {
  const participants = [{ userId: 'a', action: SPECIAL_ACTION, hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP }]
  for (let i = 0; i < 100; i++) {
    const result = resolveRaidRound({ enemyAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember, participants })
    assert.equal(result.perParticipant[0].enemyHit, false)
    assert.equal(result.enemyDamageDealt, 0)
  }
})

test('resolveRaidRound: rejects an invalid participant action even with the new sentinels allowed', () => {
  assert.throws(() => resolveRaidRound({
    enemyAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember,
    participants: [{ userId: 'a', action: 'NOT_REAL', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP }],
  }))
})

// ── SHIELD_PARTY (resolveRaidRound's own partyShielded param) ──────────────────────────────────
test('resolveRaidRound: partyShielded negates incoming HP loss even when the boss lands a hit', () => {
  const participants = [{ userId: 'a', action: 'BLOCK_LOW', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP }]
  let sawAHit = false
  for (let i = 0; i < 50; i++) {
    const result = resolveRaidRound({ enemyAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember, participants, partyShielded: true })
    const [p] = result.perParticipant
    if (p.playerHit) { sawAHit = true; assert.equal(p.hpRemaining, PLAYER_MAX_HP) }
  }
  assert.equal(sawAHit, true)
})

// ── TAUNT (resolveRaidRound's own tauntedUserId param) ──────────────────────────────────────────
test('resolveRaidRound: tauntedUserId protects every OTHER participant, never the taunter themselves', () => {
  const participants = [
    { userId: 'tank', action: 'BLOCK_LOW', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
    { userId: 'b', action: 'BLOCK_LOW', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
    { userId: 'c', action: 'BLOCK_LOW', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
  ]
  let sawTankTakeDamage = false
  for (let i = 0; i < 50; i++) {
    const result = resolveRaidRound({ enemyAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember, participants, tauntedUserId: 'tank' })
    for (const p of result.perParticipant) {
      if (p.userId === 'tank') {
        if (p.playerHit) { sawTankTakeDamage = true; assert.ok(p.hpRemaining < PLAYER_MAX_HP) }
      } else if (p.playerHit) {
        assert.equal(p.hpRemaining, PLAYER_MAX_HP, `${p.userId} must take zero damage while tank is taunting`)
      }
    }
  }
  assert.equal(sawTankTakeDamage, true, 'the taunter must still be able to take damage like anyone else — the redirect is not also a shield for them')
})

test('resolveRaidRound: tauntedUserId defaults to null — nobody is protected unless it is set', () => {
  const participants = [{ userId: 'a', action: 'BLOCK_LOW', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP }]
  let sawAHit = false
  for (let i = 0; i < 50; i++) {
    const result = resolveRaidRound({ enemyAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember, participants })
    const [p] = result.perParticipant
    if (p.playerHit) { sawAHit = true; assert.ok(p.hpRemaining < PLAYER_MAX_HP) }
  }
  assert.equal(sawAHit, true)
})

test('resolveRaidRound: partyShielded still protects everyone, including a non-taunted participant, when both are set', () => {
  const participants = [
    { userId: 'tank', action: 'BLOCK_LOW', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
    { userId: 'b', action: 'BLOCK_LOW', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
  ]
  for (let i = 0; i < 50; i++) {
    const result = resolveRaidRound({ enemyAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember, participants, partyShielded: true, tauntedUserId: 'tank' })
    for (const p of result.perParticipant) {
      if (p.playerHit) assert.equal(p.hpRemaining, PLAYER_MAX_HP, 'SHIELD_PARTY protects the taunter too, not just everyone else')
    }
  }
})

// ── Per-participant elemental multipliers ───────────────────────────────────────────────────────
test('resolveRaidRound: enemyToPlayerElementalPercent/playerToEnemyElementalPercent are resolved INDEPENDENTLY per participant', () => {
  const heavyEnemy = { ...baseEnemyMember, baseDamage: 10, critChanceFromPercent: 0 }
  const bigHp = 1000
  const participants = [
    { userId: 'boosted', action: 'BLOCK_LOW', hpRemaining: bigHp, maxHp: bigHp, enemyToPlayerElementalPercent: 200 },
    { userId: 'plain', action: 'BLOCK_LOW', hpRemaining: bigHp, maxHp: bigHp },
  ]
  let sawBoostedHit = false
  let sawPlainHit = false
  for (let i = 0; i < 100; i++) {
    const result = resolveRaidRound({ enemyAction: 'ATTACK_HIGH', enemyMember: heavyEnemy, participants })
    for (const p of result.perParticipant) {
      if (!p.playerHit) continue
      if (p.userId === 'boosted') { sawBoostedHit = true; assert.equal(p.playerDamage, 20) }
      else { sawPlainHit = true; assert.equal(p.playerDamage, 10) }
    }
  }
  assert.equal(sawBoostedHit, true)
  assert.equal(sawPlainHit, true)
})

test('resolveRaidRound: playerToEnemyElementalPercent scales a participant\'s own damage dealt to the boss', () => {
  const participants = [{ userId: 'a', action: 'ATTACK_HIGH', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP, playerToEnemyElementalPercent: 300 }]
  let sawAHit = false
  for (let i = 0; i < 100; i++) {
    const result = resolveRaidRound({ enemyAction: 'ATTACK_LOW', enemyMember: baseEnemyMember, participants })
    const [p] = result.perParticipant
    if (p.enemyHit) { sawAHit = true; assert.equal(p.enemyDamage, NORMAL_HIT_DAMAGE * 3) }
  }
  assert.equal(sawAHit, true)
})

test('resolveRaidRound: omitting elemental percents on a participant defaults to 100 (no change)', () => {
  const participants = [{ userId: 'a', action: 'ATTACK_HIGH', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP }]
  let sawAHit = false
  for (let i = 0; i < 50; i++) {
    const result = resolveRaidRound({ enemyAction: 'ATTACK_LOW', enemyMember: baseEnemyMember, participants })
    const [p] = result.perParticipant
    if (p.enemyHit) { sawAHit = true; assert.equal(p.enemyDamage, NORMAL_HIT_DAMAGE) }
  }
  assert.equal(sawAHit, true)
})

// ── enemyMember.attackAccuracyPercent (see that column's own schema comment) ───────────────────
test('resolveRaidRound: attackAccuracyPercent 0 means the boss\'s attack always misses a participant it would otherwise hit', () => {
  const participants = [{ userId: 'a', action: 'BLOCK_LOW', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP }] // wrong lane -- would land
  for (let i = 0; i < 20; i++) {
    const result = resolveRaidRound({
      enemyAction: 'ATTACK_HIGH', enemyMember: { ...baseEnemyMember, attackAccuracyPercent: 0 }, participants,
    })
    const [p] = result.perParticipant
    assert.equal(p.playerHit, false)
    assert.equal(p.enemyMissed, true)
    assert.equal(p.hpRemaining, PLAYER_MAX_HP)
  }
})

test('resolveRaidRound: attackAccuracyPercent is rolled INDEPENDENTLY per participant (not one shared outcome for the round)', () => {
  const participants = [
    { userId: 'a', action: 'BLOCK_LOW', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
    { userId: 'b', action: 'BLOCK_LOW', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
    { userId: 'c', action: 'BLOCK_LOW', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP },
  ]
  let sawMixedOutcomeInOneRound = false
  for (let i = 0; i < 200 && !sawMixedOutcomeInOneRound; i++) {
    const result = resolveRaidRound({
      enemyAction: 'ATTACK_HIGH', enemyMember: { ...baseEnemyMember, attackAccuracyPercent: 50 }, participants,
    })
    const missedCount = result.perParticipant.filter(p => p.enemyMissed).length
    if (missedCount > 0 && missedCount < result.perParticipant.length) sawMixedOutcomeInOneRound = true
  }
  assert.equal(sawMixedOutcomeInOneRound, true)
})

test('resolveRaidRound: a participant\'s own correct block still stops the attack regardless of accuracy', () => {
  const participants = [{ userId: 'a', action: 'BLOCK_HIGH', hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP }]
  for (let i = 0; i < 20; i++) {
    const result = resolveRaidRound({
      enemyAction: 'ATTACK_HIGH', enemyMember: { ...baseEnemyMember, attackAccuracyPercent: 0 }, participants,
    })
    const [p] = result.perParticipant
    assert.equal(p.playerBlocked, true)
    assert.equal(p.enemyMissed, false)
  }
})

// ── New raid-only tactical effects (applyRaidSpecialAttack in cmoonEnemyRaid.js) ────────────────
// Minimal raid/alive fixtures — only the fields each effect branch actually touches.
function makeRaid(overrides = {}) {
  return {
    enemyHpRemaining: 50, enemyStats: { maxHp: 50 },
    enemyParalyzedTurns: 0, partyParalyzedTurns: 0,
    enemyPoisonAmount: 0, enemyPoisonTurnsRemaining: 0,
    participants: new Map(),
    ...overrides,
  }
}
function makeParticipant(userId, overrides = {}) {
  return { userId, hpRemaining: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP, knockedOutAt: null, poisonAmount: 0, poisonTurnsRemaining: 0, ...overrides }
}
const baseAttack = { name: 'Test Attack', amount: 10, accuracyPercent: 100, soundPath: null }

test('applyRaidSpecialAttack: accuracyPercent 0 always misses and changes no state', () => {
  const raid = makeRaid()
  const events = []
  applyRaidSpecialAttack(raid, [], { ...baseAttack, effectType: 'DAMAGE_OPPONENT', accuracyPercent: 0 }, { side: 'PLAYER', userId: 'a' }, events, {})
  assert.equal(events.length, 1)
  assert.equal(events[0].missed, true)
  assert.equal(raid.enemyHpRemaining, 50) // untouched
})

test('applyRaidSpecialAttack: accuracyPercent 100 always lands', () => {
  for (let i = 0; i < 20; i++) {
    const raid = makeRaid()
    const events = []
    applyRaidSpecialAttack(raid, [], { ...baseAttack, effectType: 'DAMAGE_OPPONENT' }, { side: 'PLAYER', userId: 'a' }, events, {})
    assert.equal(events[0].missed, undefined)
    assert.equal(raid.enemyHpRemaining, 40)
  }
})

test('applyRaidSpecialAttack: POISON_OPPONENT player-cast sets the boss\'s shared poison state, refreshing (not stacking) on re-cast', () => {
  const raid = makeRaid()
  const attack = { ...baseAttack, effectType: 'POISON_OPPONENT', amount: 7, poisonDurationRounds: 3 }
  applyRaidSpecialAttack(raid, [], attack, { side: 'PLAYER', userId: 'a' }, [], {})
  assert.deepEqual([raid.enemyPoisonAmount, raid.enemyPoisonTurnsRemaining], [7, 3])
  // Re-cast with different numbers replaces, never adds.
  applyRaidSpecialAttack(raid, [], { ...attack, amount: 2, poisonDurationRounds: 1 }, { side: 'PLAYER', userId: 'a' }, [], {})
  assert.deepEqual([raid.enemyPoisonAmount, raid.enemyPoisonTurnsRemaining], [2, 1])
})

test('applyRaidSpecialAttack: POISON_OPPONENT boss-cast afflicts every alive participant individually', () => {
  const raid = makeRaid()
  const a = makeParticipant('a'); const b = makeParticipant('b')
  raid.participants.set('a', a); raid.participants.set('b', b)
  const attack = { ...baseAttack, effectType: 'POISON_OPPONENT', amount: 5, poisonDurationRounds: 4 }
  applyRaidSpecialAttack(raid, [a, b], attack, { side: 'ENEMY' }, [], {})
  assert.deepEqual([a.poisonAmount, a.poisonTurnsRemaining], [5, 4])
  assert.deepEqual([b.poisonAmount, b.poisonTurnsRemaining], [5, 4])
})

test('applyRaidSpecialAttack: POISON_OPPONENT boss-cast is fully negated (never applied) by partyShielded', () => {
  const raid = makeRaid()
  const a = makeParticipant('a')
  raid.participants.set('a', a)
  const attack = { ...baseAttack, effectType: 'POISON_OPPONENT', amount: 5, poisonDurationRounds: 4 }
  const events = []
  applyRaidSpecialAttack(raid, [a], attack, { side: 'ENEMY' }, events, { partyShielded: true })
  assert.deepEqual([a.poisonAmount, a.poisonTurnsRemaining], [0, 0])
  assert.equal(events[0].fizzled, true)
})

test('applyRaidSpecialAttack: SHIELD_PARTY player-cast only announces — no raid/participant state change', () => {
  const raid = makeRaid()
  const before = JSON.stringify(raid, (k, v) => (v instanceof Map ? Array.from(v.entries()) : v))
  const events = []
  applyRaidSpecialAttack(raid, [], { ...baseAttack, effectType: 'SHIELD_PARTY' }, { side: 'PLAYER', userId: 'a' }, events, {})
  const after = JSON.stringify(raid, (k, v) => (v instanceof Map ? Array.from(v.entries()) : v))
  assert.equal(events.length, 1)
  assert.equal(events[0].missed, undefined)
  assert.equal(before, after) // the real effect is read back out of specialEvents by closeRound, not applied here
})

test('applyRaidSpecialAttack: CLEANSE_SELF player-cast clears party paralysis (always) and the caster\'s own poison (self-only, healsAllies false)', () => {
  const raid = makeRaid({ partyParalyzedTurns: 3 })
  const caster = makeParticipant('a', { poisonAmount: 9, poisonTurnsRemaining: 2 })
  const ally = makeParticipant('b', { poisonAmount: 9, poisonTurnsRemaining: 2 })
  raid.participants.set('a', caster); raid.participants.set('b', ally)
  const attack = { ...baseAttack, effectType: 'CLEANSE_SELF', healsAllies: false, cleanseAlsoHeals: false }
  applyRaidSpecialAttack(raid, [caster, ally], attack, { side: 'PLAYER', userId: 'a' }, [], {})
  assert.equal(raid.partyParalyzedTurns, 0) // whole party, unconditional
  assert.deepEqual([caster.poisonAmount, caster.poisonTurnsRemaining], [0, 0]) // self cured
  assert.deepEqual([ally.poisonAmount, ally.poisonTurnsRemaining], [9, 2]) // ally untouched -- healsAllies off
})

test('applyRaidSpecialAttack: CLEANSE_SELF player-cast with healsAllies cures poison party-wide and applies cleanseAlsoHeals', () => {
  const raid = makeRaid({ partyParalyzedTurns: 1 })
  const caster = makeParticipant('a', { hpRemaining: 50, maxHp: 100, poisonAmount: 9, poisonTurnsRemaining: 2 })
  const ally = makeParticipant('b', { hpRemaining: 50, maxHp: 100, poisonAmount: 9, poisonTurnsRemaining: 2 })
  raid.participants.set('a', caster); raid.participants.set('b', ally)
  const attack = { ...baseAttack, effectType: 'CLEANSE_SELF', amount: 15, healsAllies: true, cleanseAlsoHeals: true }
  applyRaidSpecialAttack(raid, [caster, ally], attack, { side: 'PLAYER', userId: 'a' }, [], {})
  assert.deepEqual([caster.poisonAmount, caster.poisonTurnsRemaining], [0, 0])
  assert.deepEqual([ally.poisonAmount, ally.poisonTurnsRemaining], [0, 0])
  assert.equal(caster.hpRemaining, 65)
  assert.equal(ally.hpRemaining, 65)
})

test('applyRaidSpecialAttack: CLEANSE_SELF boss-cast cures the boss\'s own paralyze and shared poison', () => {
  const raid = makeRaid({ enemyParalyzedTurns: 2, enemyPoisonAmount: 8, enemyPoisonTurnsRemaining: 3, enemyHpRemaining: 20 })
  const attack = { ...baseAttack, effectType: 'CLEANSE_SELF', amount: 5, cleanseAlsoHeals: true }
  applyRaidSpecialAttack(raid, [], attack, { side: 'ENEMY' }, [], {})
  assert.equal(raid.enemyParalyzedTurns, 0)
  assert.equal(raid.enemyPoisonAmount, 0)
  assert.equal(raid.enemyPoisonTurnsRemaining, 0)
  assert.equal(raid.enemyHpRemaining, 25)
})

test('applyRaidSpecialAttack: REVIVE_ALLY player-cast revives exactly ONE random knocked-out ally by default', () => {
  const raid = makeRaid()
  const down1 = makeParticipant('down1', { hpRemaining: 0, knockedOutAt: 10, maxHp: 20, poisonAmount: 3, poisonTurnsRemaining: 2, hitStreak: 5, specialCharged: true, pendingAction: 'ATTACK_HIGH' })
  const down2 = makeParticipant('down2', { hpRemaining: 0, knockedOutAt: 20, maxHp: 20 })
  const alive = makeParticipant('a')
  raid.participants.set('down1', down1); raid.participants.set('down2', down2); raid.participants.set('a', alive)
  const attack = { ...baseAttack, effectType: 'REVIVE_ALLY', amount: 15, healsAllies: false }
  const events = []
  applyRaidSpecialAttack(raid, [alive], attack, { side: 'PLAYER', userId: 'a' }, events, {})
  const revivedCount = [down1, down2].filter(p => !p.knockedOutAt).length
  assert.equal(revivedCount, 1) // exactly one, never both
  const revived = down1.knockedOutAt ? down2 : down1
  const stillDown = down1.knockedOutAt ? down1 : down2
  assert.equal(revived.hpRemaining, 15)
  assert.equal(stillDown.hpRemaining, 0)
  assert.equal(events[0].fizzled, undefined)
  assert.equal(events[0].targetUserId, revived.userId)
})

test('applyRaidSpecialAttack: REVIVE_ALLY clears poison/hitStreak/specialCharged/pendingAction on the revived ally (fresh start)', () => {
  const raid = makeRaid()
  const down = makeParticipant('down', { hpRemaining: 0, knockedOutAt: 10, poisonAmount: 3, poisonTurnsRemaining: 2, hitStreak: 5, specialCharged: true, pendingAction: 'ATTACK_HIGH' })
  raid.participants.set('down', down)
  const attack = { ...baseAttack, effectType: 'REVIVE_ALLY', amount: 15 }
  applyRaidSpecialAttack(raid, [], attack, { side: 'PLAYER', userId: 'a' }, [], {})
  assert.equal(down.knockedOutAt, null)
  assert.deepEqual([down.poisonAmount, down.poisonTurnsRemaining], [0, 0])
  assert.equal(down.hitStreak, 0)
  assert.equal(down.specialCharged, false)
  assert.equal(down.pendingAction, null)
})

test('applyRaidSpecialAttack: REVIVE_ALLY with healsAllies revives EVERY knocked-out ally at once', () => {
  const raid = makeRaid()
  const down1 = makeParticipant('down1', { hpRemaining: 0, knockedOutAt: 10, maxHp: 20 })
  const down2 = makeParticipant('down2', { hpRemaining: 0, knockedOutAt: 20, maxHp: 20 })
  const alive = makeParticipant('a')
  raid.participants.set('down1', down1); raid.participants.set('down2', down2); raid.participants.set('a', alive)
  const attack = { ...baseAttack, effectType: 'REVIVE_ALLY', amount: 15, healsAllies: true }
  applyRaidSpecialAttack(raid, [alive], attack, { side: 'PLAYER', userId: 'a' }, [], {})
  assert.equal(down1.knockedOutAt, null)
  assert.equal(down2.knockedOutAt, null)
  assert.equal(down1.hpRemaining, 15)
  assert.equal(down2.hpRemaining, 15)
})

test('applyRaidSpecialAttack: REVIVE_ALLY clamps revived HP to the target\'s own maxHp', () => {
  const raid = makeRaid()
  const down = makeParticipant('down', { hpRemaining: 0, knockedOutAt: 10, maxHp: 10 })
  raid.participants.set('down', down)
  applyRaidSpecialAttack(raid, [], { ...baseAttack, effectType: 'REVIVE_ALLY', amount: 9999 }, { side: 'PLAYER', userId: 'a' }, [], {})
  assert.equal(down.hpRemaining, 10)
})

test('applyRaidSpecialAttack: REVIVE_ALLY fizzles (no effect) when nobody is knocked out', () => {
  const raid = makeRaid()
  const alive = makeParticipant('a')
  raid.participants.set('a', alive)
  const events = []
  applyRaidSpecialAttack(raid, [alive], { ...baseAttack, effectType: 'REVIVE_ALLY', amount: 15 }, { side: 'PLAYER', userId: 'a' }, events, {})
  assert.equal(events[0].fizzled, true)
  assert.equal(alive.hpRemaining, PLAYER_MAX_HP)
})

test('applyRaidSpecialAttack: REVIVE_ALLY has no sensible boss-side meaning — an ENEMY cast only announces, no state change', () => {
  const raid = makeRaid()
  const down = makeParticipant('down', { hpRemaining: 0, knockedOutAt: 10 })
  raid.participants.set('down', down)
  const events = []
  applyRaidSpecialAttack(raid, [], { ...baseAttack, effectType: 'REVIVE_ALLY', amount: 15 }, { side: 'ENEMY' }, events, {})
  assert.equal(events.length, 1)
  assert.equal(down.knockedOutAt, 10) // untouched -- no case for ENEMY-cast REVIVE_ALLY
  assert.equal(down.hpRemaining, 0)
})

// ── Raid "epic feel" escalation mechanics ──────────────────────────────────────────────────────

test('detectPhaseBreakpointsCrossed: crossing 75% returns [75], staying above returns []', () => {
  assert.deepEqual(detectPhaseBreakpointsCrossed(100, 76, 100, []), [])
  assert.deepEqual(detectPhaseBreakpointsCrossed(100, 75, 100, []), [75])
  assert.deepEqual(detectPhaseBreakpointsCrossed(76, 74, 100, []), [75])
})

test('detectPhaseBreakpointsCrossed: a single big round can cross more than one breakpoint at once', () => {
  assert.deepEqual(detectPhaseBreakpointsCrossed(80, 20, 100, []), [75, 50, 25])
  assert.deepEqual(detectPhaseBreakpointsCrossed(80, 30, 100, []), [75, 50])
})

test('detectPhaseBreakpointsCrossed: a breakpoint already in alreadyFired never fires again, even if HP is topped back up and driven back down', () => {
  assert.deepEqual(detectPhaseBreakpointsCrossed(80, 20, 100, [75]), [50, 25])
  assert.deepEqual(detectPhaseBreakpointsCrossed(100, 10, 100, [75, 50, 25]), [])
})

test('detectPhaseBreakpointsCrossed: returns [] when maxHp is falsy (defensive, e.g. an old Redis snapshot)', () => {
  assert.deepEqual(detectPhaseBreakpointsCrossed(50, 0, 0, []), [])
})

test('applyPhaseEscalation: ratchets attackChancePercent and baseDamage up by the raid\'s own configured steps, clamping attackChancePercent at 100', () => {
  const raid = { enemyStats: { attackChancePercent: 95, baseDamage: 2 }, raidPhaseAttackChanceStep: 10, raidPhaseBaseDamageStep: 3 }
  applyPhaseEscalation(raid)
  assert.equal(raid.enemyStats.attackChancePercent, 100) // clamped, not 105
  assert.equal(raid.enemyStats.baseDamage, 5)
})

test('countLandedPartyHits: counts only rows with enemyHit true', () => {
  const perParticipant = [{ enemyHit: true }, { enemyHit: false }, { enemyHit: true }, { enemyHit: false }]
  assert.equal(countLandedPartyHits(perParticipant), 2)
  assert.equal(countLandedPartyHits([]), 0)
})

test('shouldEnrageTrigger: fires once the round count is reached, never again once already triggered', () => {
  assert.equal(shouldEnrageTrigger(24, 25, false), false)
  assert.equal(shouldEnrageTrigger(25, 25, false), true)
  assert.equal(shouldEnrageTrigger(26, 25, false), true)
  assert.equal(shouldEnrageTrigger(100, 25, true), false) // already triggered -- never re-fires
})

test('applyEnrageEscalation: ratchets the same two enemy stats as phases, using enrage\'s own independent step sizes', () => {
  const raid = { enemyStats: { attackChancePercent: 50, baseDamage: 1 }, raidEnrageAttackChanceStep: 15, raidEnrageBaseDamageStep: 2 }
  applyEnrageEscalation(raid)
  assert.equal(raid.enemyStats.attackChancePercent, 65)
  assert.equal(raid.enemyStats.baseDamage, 3)
})

test('isUltimateFireRound: fires on exact multiples of everyRounds, never on 0 or a non-multiple', () => {
  assert.equal(isUltimateFireRound(12, 12), true)
  assert.equal(isUltimateFireRound(24, 12), true)
  assert.equal(isUltimateFireRound(11, 12), false)
  assert.equal(isUltimateFireRound(13, 12), false)
  assert.equal(isUltimateFireRound(0, 0), false) // disabled/defensive -- everyRounds<=0 never fires
  assert.equal(isUltimateFireRound(12, -1), false)
})

test('isUltimateTelegraphRound: true only for the N rounds immediately before a fire round, never on the fire round itself', () => {
  // everyRounds=12, telegraphRounds=1 -> only round 11 (one before round 12) telegraphs.
  assert.equal(isUltimateTelegraphRound(10, 12, 1), false)
  assert.equal(isUltimateTelegraphRound(11, 12, 1), true)
  assert.equal(isUltimateTelegraphRound(12, 12, 1), false) // the fire round itself never also telegraphs
  assert.equal(isUltimateTelegraphRound(23, 12, 1), true) // one before round 24
})

test('isUltimateTelegraphRound: a wider telegraph window covers every round in range', () => {
  // everyRounds=12, telegraphRounds=3 -> rounds 9, 10, 11 all telegraph toward round 12.
  assert.equal(isUltimateTelegraphRound(8, 12, 3), false)
  assert.equal(isUltimateTelegraphRound(9, 12, 3), true)
  assert.equal(isUltimateTelegraphRound(10, 12, 3), true)
  assert.equal(isUltimateTelegraphRound(11, 12, 3), true)
})

test('isUltimateTelegraphRound: disabled/defensive for everyRounds or telegraphRounds <= 0', () => {
  assert.equal(isUltimateTelegraphRound(11, 0, 1), false)
  assert.equal(isUltimateTelegraphRound(11, 12, 0), false)
})

test('shouldTeamComboTrigger: true once at least minHitters participants land a hit this round', () => {
  const perParticipant = [{ enemyHit: true }, { enemyHit: true }, { enemyHit: false }]
  assert.equal(shouldTeamComboTrigger(perParticipant, 2), true)
  assert.equal(shouldTeamComboTrigger(perParticipant, 3), false)
})

test('detectMilestonesCrossed: fixed 90/75/50/25/10% breakpoints, independent of the admin-configured phase breakpoints', () => {
  assert.deepEqual(detectMilestonesCrossed(100, 89, 100, []), [90])
  assert.deepEqual(detectMilestonesCrossed(100, 5, 100, []), [90, 75, 50, 25, 10])
  assert.deepEqual(detectMilestonesCrossed(100, 5, 100, [90, 75, 50, 25, 10]), []) // all already fired
})

test('computeRaidSizeScalePercent: 100 at full party size, minPercent at size 1, linear between', () => {
  assert.equal(computeRaidSizeScalePercent(4, 4, 50), 100)
  assert.equal(computeRaidSizeScalePercent(1, 4, 50), 50)
  // Halfway between size 1 (50%) and size 4 (100%) is size 2.5 — size 2 and 3 land on either
  // side: (50 + (100-50)*(1/3)) ≈ 67, (50 + (100-50)*(2/3)) ≈ 83.
  assert.equal(computeRaidSizeScalePercent(2, 4, 50), 67)
  assert.equal(computeRaidSizeScalePercent(3, 4, 50), 83)
})

test('computeRaidSizeScalePercent: a party at or beyond the cap always returns 100, never extrapolates past it', () => {
  assert.equal(computeRaidSizeScalePercent(5, 4, 50), 100)
  assert.equal(computeRaidSizeScalePercent(8, 4, 50), 100)
})

test('computeRaidSizeScalePercent: a 1-player cap has nothing to interpolate between — always 100', () => {
  assert.equal(computeRaidSizeScalePercent(1, 1, 50), 100)
})

test('computeRaidSizeScalePercent: minScalePercent of 100 is a no-op at every party size', () => {
  assert.equal(computeRaidSizeScalePercent(1, 8, 100), 100)
  assert.equal(computeRaidSizeScalePercent(4, 8, 100), 100)
})

test('computeRaidSizeScalePercent: defensive against non-finite/garbage input', () => {
  assert.equal(computeRaidSizeScalePercent(NaN, 4, 50), 50) // partySize falls back to 1
  assert.equal(computeRaidSizeScalePercent(2, NaN, 50), 100) // maxParticipants falls back to 1 -> cap <= 1
  assert.equal(computeRaidSizeScalePercent(1, 4, 0), 100) // a falsy 0 (never a real admin-configured value — the valid range is 1-100) falls back to the same safe "no scaling" default a missing value would
})

test('filterAndScaleRaidRewardRows: a requiresFullParty row is excluded outright for an under-size party', () => {
  const rows = [{ id: 'a', dropChancePercent: 10, requiresFullParty: false }, { id: 'b', dropChancePercent: 5, requiresFullParty: true }]
  const result = filterAndScaleRaidRewardRows(rows, { reachedFullParty: false, sizeScalePercent: 100 })
  assert.deepEqual(result.map(r => r.id), ['a'])
})

test('filterAndScaleRaidRewardRows: a requiresFullParty row is included once the party reached the cap', () => {
  const rows = [{ id: 'a', dropChancePercent: 10, requiresFullParty: false }, { id: 'b', dropChancePercent: 5, requiresFullParty: true }]
  const result = filterAndScaleRaidRewardRows(rows, { reachedFullParty: true, sizeScalePercent: 100 })
  assert.deepEqual(result.map(r => r.id).sort(), ['a', 'b'])
})

test('filterAndScaleRaidRewardRows: scales every remaining row\'s dropChancePercent by the same percent', () => {
  const rows = [{ id: 'a', dropChancePercent: 20, requiresFullParty: false }]
  const result = filterAndScaleRaidRewardRows(rows, { reachedFullParty: false, sizeScalePercent: 50 })
  assert.equal(result[0].dropChancePercent, 10)
  // The original row object is never mutated — a fresh shallow copy is returned instead.
  assert.equal(rows[0].dropChancePercent, 20)
})

test('filterAndScaleRaidRewardRows: sizeScalePercent 100 leaves rows untouched (same object, no scaling math)', () => {
  const rows = [{ id: 'a', dropChancePercent: 20, requiresFullParty: false }]
  const result = filterAndScaleRaidRewardRows(rows, { reachedFullParty: true, sizeScalePercent: 100 })
  assert.equal(result[0], rows[0])
})

test('resolveRaidDifficultyPercent: 100 when tier or member is falsy', () => {
  const member = { raidDifficultyEasyPercent: 50, raidDifficultyMediumPercent: 75, raidDifficultyHardPercent: 100 }
  assert.equal(resolveRaidDifficultyPercent(null, member), 100)
  assert.equal(resolveRaidDifficultyPercent('EASY', null), 100)
})

test('resolveRaidDifficultyPercent: looks up the matching column per tier', () => {
  const member = { raidDifficultyEasyPercent: 40, raidDifficultyMediumPercent: 65, raidDifficultyHardPercent: 90 }
  assert.equal(resolveRaidDifficultyPercent('EASY', member), 40)
  assert.equal(resolveRaidDifficultyPercent('MEDIUM', member), 65)
  assert.equal(resolveRaidDifficultyPercent('HARD', member), 90)
})

test('resolveRaidDifficultyPercent: out-of-range/garbage column values fall back to 100', () => {
  assert.equal(resolveRaidDifficultyPercent('EASY', { raidDifficultyEasyPercent: 0 }), 100)
  assert.equal(resolveRaidDifficultyPercent('EASY', { raidDifficultyEasyPercent: 101 }), 100)
  assert.equal(resolveRaidDifficultyPercent('EASY', { raidDifficultyEasyPercent: NaN }), 100)
  assert.equal(resolveRaidDifficultyPercent('EASY', {}), 100)
})

test('filterAndScaleRaidRewardRows: a requiresMinDifficulty row is excluded unless this raid\'s tier ranks at or above it', () => {
  const rows = [
    { id: 'any', dropChancePercent: 10, requiresMinDifficulty: null },
    { id: 'easyPlus', dropChancePercent: 10, requiresMinDifficulty: 'EASY' },
    { id: 'mediumPlus', dropChancePercent: 10, requiresMinDifficulty: 'MEDIUM' },
    { id: 'hardOnly', dropChancePercent: 10, requiresMinDifficulty: 'HARD' },
  ]
  const atEasy = filterAndScaleRaidRewardRows(rows, { reachedFullParty: true, sizeScalePercent: 100, difficultyTier: 'EASY' })
  assert.deepEqual(atEasy.map(r => r.id).sort(), ['any', 'easyPlus'])
  const atMedium = filterAndScaleRaidRewardRows(rows, { reachedFullParty: true, sizeScalePercent: 100, difficultyTier: 'MEDIUM' })
  assert.deepEqual(atMedium.map(r => r.id).sort(), ['any', 'easyPlus', 'mediumPlus'])
  const atHard = filterAndScaleRaidRewardRows(rows, { reachedFullParty: true, sizeScalePercent: 100, difficultyTier: 'HARD' })
  assert.deepEqual(atHard.map(r => r.id).sort(), ['any', 'easyPlus', 'hardOnly', 'mediumPlus'])
})

test('filterAndScaleRaidRewardRows: a null/missing difficultyTier (tiers off, or a pre-feature raid) behaves as HARD', () => {
  const rows = [{ id: 'hardOnly', dropChancePercent: 10, requiresMinDifficulty: 'HARD' }]
  const withoutTier = filterAndScaleRaidRewardRows(rows, { reachedFullParty: true, sizeScalePercent: 100 })
  assert.deepEqual(withoutTier.map(r => r.id), ['hardOnly'])
  const withNullTier = filterAndScaleRaidRewardRows(rows, { reachedFullParty: true, sizeScalePercent: 100, difficultyTier: null })
  assert.deepEqual(withNullTier.map(r => r.id), ['hardOnly'])
})
