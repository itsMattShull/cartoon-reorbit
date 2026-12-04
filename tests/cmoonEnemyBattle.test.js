import test from 'node:test'
import assert from 'node:assert/strict'
import {
  resolveBattleRound, rollEnemyAction, rollEnemyRewards, buildGrantableReward, rollHitDamage,
  isValidBattleAction, BATTLE_ACTIONS, PLAYER_MAX_HP, NORMAL_HIT_DAMAGE, CRITICAL_HIT_DAMAGE,
  HEAL_ON_SUCCESSFUL_BLOCK, resolveRound, combinePlayerMaxHp, computeHpAdjustmentForTarget,
  combinePlayerMaxStamina, computeStaminaAdjustmentForTarget, applySoloCleanseSelfHeal,
  SPECIAL_ACTION, PARALYZED_ACTION, HIT_STREAK_THRESHOLD, isValidPlayerSubmittedAction,
  isAttack, isBlock, STARTING_STAMINA, pickEffectiveSpecialAttack,
  pickWeightedSpecialAttack, pickEnemySpecialAttack, enemySpecialAttackRequiredHitStreak,
  rollCatchAttempt, resolveElementalMultiplierPercent, detectElementShiftsCrossed,
} from '../server/utils/cmoonEnemyBattle.js'

const baseEnemyMember = { critChanceAgainstPercent: 0, critChanceFromPercent: 0, maxHp: 5 }

test('resolveRound: a landed player hit reduces enemy HP via the returned enemyDamage, and does not touch playerHp', () => {
  const result = resolveRound({ playerAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember, playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP })
  // The enemy's action is random, so only assert what's deterministic: the player never took
  // damage from their OWN attack, and a normal (non-crit, since critChanceFromPercent is 0) hit
  // against the enemy is always NORMAL_HIT_DAMAGE if one landed at all.
  assert.equal(result.newPlayerHp <= PLAYER_MAX_HP, true)
  if (result.enemyHit) assert.equal(result.enemyDamage, NORMAL_HIT_DAMAGE)
  else assert.equal(result.enemyDamage, 0)
})

test('resolveRound: roundEntry.playerDamage/enemyDamage mirror the actual HP deltas, for the floating damage-number UI', () => {
  // `playerHit`/`playerDamage` describe damage dealt TO THE PLAYER (reflected in newPlayerHp);
  // `enemyHit`/`enemyDamage` describe damage dealt TO THE ENEMY (the function's own top-level
  // `enemyDamage`, which the caller subtracts from enemy HP) — see CMoonBattlePopupHost.vue's own
  // floating-damage-number watcher, which reads these two fields directly off the round rather
  // than re-deriving "1, or 2 on a crit" client-side.
  for (let i = 0; i < 50; i++) {
    const result = resolveRound({ playerAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember, playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP })
    const { roundEntry } = result
    assert.equal(roundEntry.enemyDamage, result.enemyDamage)
    assert.equal(roundEntry.playerDamage, PLAYER_MAX_HP - result.newPlayerHp)
    // A side that didn't land a hit always reports 0 damage, never undefined/null — the UI's own
    // `round.enemyDamage > 0` / `round.playerDamage > 0` guards depend on this.
    if (!roundEntry.playerHit) assert.equal(roundEntry.playerDamage, 0)
    if (!roundEntry.enemyHit) assert.equal(roundEntry.enemyDamage, 0)
  }
})

test('resolveRound: a 100% crit-from enemy always deals CRITICAL_HIT_DAMAGE to the player on a landed hit', () => {
  const critEnemy = { ...baseEnemyMember, critChanceFromPercent: 100 }
  // Force a guaranteed player hit by blocking the wrong lane is impossible to force deterministically
  // (the enemy's action is randomized inside resolveRound), so instead run enough trials that at
  // least one lands and assert every landed hit this round was a full crit — matches how
  // rollHitDamage's own unit tests already prove the 100% branch never misses.
  let sawAHit = false
  for (let i = 0; i < 200; i++) {
    const result = resolveRound({ playerAction: 'BLOCK_HIGH', enemyMember: critEnemy, playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP })
    if (result.newPlayerHp < PLAYER_MAX_HP) {
      sawAHit = true
      assert.equal(PLAYER_MAX_HP - result.newPlayerHp, CRITICAL_HIT_DAMAGE)
    }
  }
  assert.equal(sawAHit, true)
})

test('resolveRound: a custom enemyMember.baseDamage sets the enemy\'s landed-hit damage against the player (crit deals double it), never affecting the player\'s own damage against the enemy', () => {
  const heavyEnemy = { ...baseEnemyMember, baseDamage: 40, critChanceFromPercent: 100 }
  let sawAHit = false
  for (let i = 0; i < 200; i++) {
    const bigHp = 1000
    const result = resolveRound({ playerAction: 'BLOCK_HIGH', enemyMember: heavyEnemy, playerHpRemaining: bigHp, playerMaxHp: bigHp })
    if (result.newPlayerHp < bigHp) {
      sawAHit = true
      assert.equal(bigHp - result.newPlayerHp, 80) // crit: 40 * 2
    }
    // The player's own damage against the enemy is untouched by the enemy's baseDamage.
    if (result.roundEntry.enemyHit) assert.equal(result.roundEntry.enemyDamage, NORMAL_HIT_DAMAGE)
  }
  assert.equal(sawAHit, true)
})

test('resolveRound: enemyToPlayerElementalPercent scales the enemy\'s own landed-hit damage against the player', () => {
  const heavyEnemy = { ...baseEnemyMember, baseDamage: 10, critChanceFromPercent: 0 }
  let sawAHit = false
  for (let i = 0; i < 200; i++) {
    const bigHp = 1000
    const result = resolveRound({
      playerAction: 'BLOCK_HIGH', enemyMember: heavyEnemy, playerHpRemaining: bigHp, playerMaxHp: bigHp,
      enemyToPlayerElementalPercent: 150,
    })
    if (result.newPlayerHp < bigHp) { sawAHit = true; assert.equal(bigHp - result.newPlayerHp, 15) }
  }
  assert.equal(sawAHit, true)
})

test('resolveRound: playerToEnemyElementalPercent scales the player\'s own landed-hit damage against the enemy', () => {
  let sawAHit = false
  for (let i = 0; i < 200; i++) {
    const result = resolveRound({
      playerAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember, playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP,
      playerToEnemyElementalPercent: 300,
    })
    if (result.roundEntry.enemyHit) { sawAHit = true; assert.equal(result.roundEntry.enemyDamage, NORMAL_HIT_DAMAGE * 3) }
  }
  assert.equal(sawAHit, true)
})

test('resolveRound: omitting either elemental percent defaults to 100 (no change)', () => {
  let sawAHit = false
  for (let i = 0; i < 100; i++) {
    const result = resolveRound({ playerAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember, playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP })
    if (result.roundEntry.enemyHit) { sawAHit = true; assert.equal(result.roundEntry.enemyDamage, NORMAL_HIT_DAMAGE) }
  }
  assert.equal(sawAHit, true)
})

test('resolveRound: a successful player block heals 1 HP, capped at PLAYER_MAX_HP', () => {
  // BLOCK_HIGH cancels an ATTACK_HIGH from the enemy — run enough trials to see it happen at
  // least once (enemy action is 1-of-4 uniform random) and confirm the heal never overflows.
  let sawABlock = false
  for (let i = 0; i < 200; i++) {
    const result = resolveRound({ playerAction: 'BLOCK_HIGH', enemyMember: baseEnemyMember, playerHpRemaining: PLAYER_MAX_HP - 1, playerMaxHp: PLAYER_MAX_HP })
    if (result.roundEntry.playerBlocked) {
      sawABlock = true
      assert.equal(result.newPlayerHp, PLAYER_MAX_HP)
    }
  }
  assert.equal(sawABlock, true)
})

test('resolveRound: the heal-on-block cap follows the passed-in playerMaxHp, not the bare PLAYER_MAX_HP constant', () => {
  // A rank-boosted player's own max HP (e.g. 8, well above the constant) must never get clamped
  // back down to PLAYER_MAX_HP (5) by a leftover hardcoded cap — this is exactly the bug
  // getPlayerCombatMaxHp()/CMoonRankTier.cMoonEnemyBattleHpBonus exists to make possible.
  const boostedMaxHp = PLAYER_MAX_HP + 3
  let sawABlock = false
  for (let i = 0; i < 200; i++) {
    const result = resolveRound({
      playerAction: 'BLOCK_HIGH', enemyMember: baseEnemyMember,
      playerHpRemaining: boostedMaxHp - 1, playerMaxHp: boostedMaxHp,
    })
    if (result.roundEntry.playerBlocked) {
      sawABlock = true
      assert.equal(result.newPlayerHp, boostedMaxHp)
    }
  }
  assert.equal(sawABlock, true)
})

test('resolveBattleRound: matching block cancels the matching-lane attack, and counts as a successful block', () => {
  assert.deepEqual(resolveBattleRound('ATTACK_HIGH', 'BLOCK_HIGH'), { playerHit: false, enemyHit: false, playerBlocked: false, enemyBlocked: true, enemyMissed: false })
  assert.deepEqual(resolveBattleRound('ATTACK_LOW', 'BLOCK_LOW'), { playerHit: false, enemyHit: false, playerBlocked: false, enemyBlocked: true, enemyMissed: false })
  assert.deepEqual(resolveBattleRound('BLOCK_HIGH', 'ATTACK_HIGH'), { playerHit: false, enemyHit: false, playerBlocked: true, enemyBlocked: false, enemyMissed: false })
  assert.deepEqual(resolveBattleRound('BLOCK_LOW', 'ATTACK_LOW'), { playerHit: false, enemyHit: false, playerBlocked: true, enemyBlocked: false, enemyMissed: false })
})

test('resolveBattleRound: wrong-lane block does not cancel the attack, and is not a successful block', () => {
  // player attacks high, enemy blocks low -> enemy still gets hit, enemy's block failed
  assert.deepEqual(resolveBattleRound('ATTACK_HIGH', 'BLOCK_LOW'), { playerHit: false, enemyHit: true, playerBlocked: false, enemyBlocked: false, enemyMissed: false })
  assert.deepEqual(resolveBattleRound('ATTACK_LOW', 'BLOCK_HIGH'), { playerHit: false, enemyHit: true, playerBlocked: false, enemyBlocked: false, enemyMissed: false })
  // player blocks low, enemy attacks high -> player still gets hit, player's block failed
  assert.deepEqual(resolveBattleRound('BLOCK_LOW', 'ATTACK_HIGH'), { playerHit: true, enemyHit: false, playerBlocked: false, enemyBlocked: false, enemyMissed: false })
  assert.deepEqual(resolveBattleRound('BLOCK_HIGH', 'ATTACK_LOW'), { playerHit: true, enemyHit: false, playerBlocked: false, enemyBlocked: false, enemyMissed: false })
})

test('resolveBattleRound: mutual attack lands on both sides and neither counts as a block', () => {
  assert.deepEqual(resolveBattleRound('ATTACK_HIGH', 'ATTACK_HIGH'), { playerHit: true, enemyHit: true, playerBlocked: false, enemyBlocked: false, enemyMissed: false })
  assert.deepEqual(resolveBattleRound('ATTACK_HIGH', 'ATTACK_LOW'), { playerHit: true, enemyHit: true, playerBlocked: false, enemyBlocked: false, enemyMissed: false })
  assert.deepEqual(resolveBattleRound('ATTACK_LOW', 'ATTACK_HIGH'), { playerHit: true, enemyHit: true, playerBlocked: false, enemyBlocked: false, enemyMissed: false })
  assert.deepEqual(resolveBattleRound('ATTACK_LOW', 'ATTACK_LOW'), { playerHit: true, enemyHit: true, playerBlocked: false, enemyBlocked: false, enemyMissed: false })
})

test('resolveBattleRound: mutual block is a no-op AND not a "successful" block for either side (nothing was thrown to stop)', () => {
  assert.deepEqual(resolveBattleRound('BLOCK_HIGH', 'BLOCK_HIGH'), { playerHit: false, enemyHit: false, playerBlocked: false, enemyBlocked: false, enemyMissed: false })
  assert.deepEqual(resolveBattleRound('BLOCK_HIGH', 'BLOCK_LOW'), { playerHit: false, enemyHit: false, playerBlocked: false, enemyBlocked: false, enemyMissed: false })
  assert.deepEqual(resolveBattleRound('BLOCK_LOW', 'BLOCK_HIGH'), { playerHit: false, enemyHit: false, playerBlocked: false, enemyBlocked: false, enemyMissed: false })
  assert.deepEqual(resolveBattleRound('BLOCK_LOW', 'BLOCK_LOW'), { playerHit: false, enemyHit: false, playerBlocked: false, enemyBlocked: false, enemyMissed: false })
})

test('resolveBattleRound: exhaustively covers every 4x4 combination with no exceptions', () => {
  for (const a of BATTLE_ACTIONS) {
    for (const b of BATTLE_ACTIONS) {
      const result = resolveBattleRound(a, b)
      assert.equal(typeof result.playerHit, 'boolean')
      assert.equal(typeof result.enemyHit, 'boolean')
      assert.equal(typeof result.playerBlocked, 'boolean')
      assert.equal(typeof result.enemyBlocked, 'boolean')
      assert.equal(typeof result.enemyMissed, 'boolean')
      // A side can never be simultaneously hit and credited with a successful block.
      assert.ok(!(result.playerHit && result.playerBlocked))
      assert.ok(!(result.enemyHit && result.enemyBlocked))
      // Default accuracy (no 3rd arg) is always 100 -- never a miss.
      assert.equal(result.enemyMissed, false)
    }
  }
})

// ── enemyAccuracyPercent (see CMoonEnemyMember.attackAccuracyPercent's own schema comment) ─────
test('resolveBattleRound: enemyAccuracyPercent 0 always misses an attack that would otherwise land, and never credits a block', () => {
  for (let i = 0; i < 20; i++) {
    const result = resolveBattleRound('BLOCK_LOW', 'ATTACK_HIGH', 0) // wrong-lane block -- would land
    assert.deepEqual(result, { playerHit: false, enemyHit: false, playerBlocked: false, enemyBlocked: false, enemyMissed: true })
  }
})

test('resolveBattleRound: enemyAccuracyPercent 100 (default) never misses', () => {
  for (let i = 0; i < 20; i++) {
    const result = resolveBattleRound('BLOCK_LOW', 'ATTACK_HIGH', 100)
    assert.equal(result.playerHit, true)
    assert.equal(result.enemyMissed, false)
  }
})

test('resolveBattleRound: a correct block still stops the attack regardless of accuracy -- nothing to miss', () => {
  for (let i = 0; i < 20; i++) {
    const result = resolveBattleRound('BLOCK_HIGH', 'ATTACK_HIGH', 0)
    assert.deepEqual(result, { playerHit: false, enemyHit: false, playerBlocked: true, enemyBlocked: false, enemyMissed: false })
  }
})

test('resolveBattleRound: enemyAccuracyPercent never affects the PLAYER\'s own attack landing on the enemy', () => {
  for (let i = 0; i < 20; i++) {
    const result = resolveBattleRound('ATTACK_HIGH', 'BLOCK_LOW', 0) // enemy's own wrong-lane block
    assert.equal(result.enemyHit, true) // the player's attack still lands -- unaffected
  }
})

test('resolveBattleRound: rejects an invalid action rather than silently resolving one', () => {
  assert.throws(() => resolveBattleRound('NOT_A_REAL_ACTION', 'BLOCK_HIGH'))
  assert.throws(() => resolveBattleRound('ATTACK_HIGH', 'NOT_A_REAL_ACTION'))
  assert.throws(() => resolveBattleRound(undefined, 'BLOCK_HIGH'))
  assert.throws(() => resolveBattleRound('ATTACK_HIGH', null))
})

test('isValidBattleAction only accepts the 4 real actions', () => {
  for (const a of BATTLE_ACTIONS) assert.equal(isValidBattleAction(a), true)
  assert.equal(isValidBattleAction('attack_high'), false) // case-sensitive, no normalization
  assert.equal(isValidBattleAction(''), false)
  assert.equal(isValidBattleAction(null), false)
  assert.equal(isValidBattleAction(undefined), false)
  assert.equal(isValidBattleAction(123), false)
})

test('rollEnemyAction always returns one of the 4 valid actions', () => {
  for (let i = 0; i < 200; i++) {
    assert.equal(isValidBattleAction(rollEnemyAction()), true)
  }
})

test('rollEnemyAction is not always the same action across many rolls', () => {
  const seen = new Set()
  for (let i = 0; i < 200; i++) seen.add(rollEnemyAction())
  // With 200 uniform-random draws from 4 options, seeing only 1 distinct value has probability
  // 4 * (1/4)^200 — astronomically unlikely unless the RNG is broken/hardcoded.
  assert.ok(seen.size > 1, `expected more than one distinct action across 200 rolls, got: ${[...seen]}`)
})

test('rollHitDamage: a miss (hit=false) never deals damage or crits, regardless of chance', () => {
  assert.deepEqual(rollHitDamage(false, 100), { damage: 0, isCrit: false })
  assert.deepEqual(rollHitDamage(false, 0), { damage: 0, isCrit: false })
})

test('rollHitDamage: a 0% (or falsy) crit chance always deals normal damage', () => {
  for (let i = 0; i < 50; i++) {
    assert.deepEqual(rollHitDamage(true, 0), { damage: NORMAL_HIT_DAMAGE, isCrit: false })
    assert.deepEqual(rollHitDamage(true, null), { damage: NORMAL_HIT_DAMAGE, isCrit: false })
    assert.deepEqual(rollHitDamage(true, undefined), { damage: NORMAL_HIT_DAMAGE, isCrit: false })
  }
})

test('rollHitDamage: a 100% crit chance always deals critical (2x) damage', () => {
  for (let i = 0; i < 50; i++) {
    assert.deepEqual(rollHitDamage(true, 100), { damage: CRITICAL_HIT_DAMAGE, isCrit: true })
  }
})

test('rollHitDamage: CRITICAL_HIT_DAMAGE is exactly double NORMAL_HIT_DAMAGE', () => {
  assert.equal(CRITICAL_HIT_DAMAGE, NORMAL_HIT_DAMAGE * 2)
})

test('rollHitDamage: a custom baseDamage is used for a normal hit, and doubled for a crit', () => {
  assert.deepEqual(rollHitDamage(true, 0, 40), { damage: 40, isCrit: false })
  assert.deepEqual(rollHitDamage(true, 100, 40), { damage: 80, isCrit: true })
})

test('rollHitDamage: a miss never deals damage regardless of baseDamage', () => {
  assert.deepEqual(rollHitDamage(false, 100, 40), { damage: 0, isCrit: false })
})

// ── elementalMultiplierPercent (4th param) ──────────────────────────────────────────────────────
test('rollHitDamage: elementalMultiplierPercent of 100 (or omitted) changes nothing', () => {
  assert.deepEqual(rollHitDamage(true, 0, 10, 100), { damage: 10, isCrit: false })
  assert.deepEqual(rollHitDamage(true, 0, 10), { damage: 10, isCrit: false })
})

test('rollHitDamage: elementalMultiplierPercent scales the FINAL damage, after crit doubling', () => {
  assert.deepEqual(rollHitDamage(true, 0, 10, 150), { damage: 15, isCrit: false })
  assert.deepEqual(rollHitDamage(true, 100, 10, 150), { damage: 30, isCrit: true }) // (10*2)*1.5
})

test('rollHitDamage: elementalMultiplierPercent rounds to the nearest whole number and floors at 0', () => {
  assert.deepEqual(rollHitDamage(true, 0, 1, 150), { damage: 2, isCrit: false }) // 1.5 -> 2
  assert.deepEqual(rollHitDamage(true, 0, 1, 10), { damage: 0, isCrit: false }) // 0.1 -> 0, floored not negative
})

test('rollHitDamage: a miss never deals damage regardless of elementalMultiplierPercent', () => {
  assert.deepEqual(rollHitDamage(false, 0, 10, 500), { damage: 0, isCrit: false })
})

// ── resolveElementalMultiplierPercent ───────────────────────────────────────────────────────────
test('resolveElementalMultiplierPercent: 100 (no effect) when either side has no element', () => {
  assert.equal(resolveElementalMultiplierPercent({ attackerElementId: null, attackerMatchups: [], defenderElementId: 'fire', defenderMatchups: [] }), 100)
  assert.equal(resolveElementalMultiplierPercent({ attackerElementId: 'water', attackerMatchups: [], defenderElementId: null, defenderMatchups: [] }), 100)
  assert.equal(resolveElementalMultiplierPercent({ attackerElementId: null, attackerMatchups: [], defenderElementId: null, defenderMatchups: [] }), 100)
})

test('resolveElementalMultiplierPercent: 100 when both elements exist but neither has a matching matchup row', () => {
  assert.equal(resolveElementalMultiplierPercent({
    attackerElementId: 'fire', attackerMatchups: [{ otherElementId: 'grass', kind: 'STRONG_AGAINST', value: 150 }],
    defenderElementId: 'water', defenderMatchups: [],
  }), 100)
})

test('resolveElementalMultiplierPercent: uses only the attacker\'s own STRONG_AGAINST row when the defender has no WEAK_TO row', () => {
  assert.equal(resolveElementalMultiplierPercent({
    attackerElementId: 'fire', attackerMatchups: [{ otherElementId: 'grass', kind: 'STRONG_AGAINST', value: 150 }],
    defenderElementId: 'grass', defenderMatchups: [],
  }), 150)
})

test('resolveElementalMultiplierPercent: uses only the defender\'s own WEAK_TO row when the attacker has no STRONG_AGAINST row', () => {
  assert.equal(resolveElementalMultiplierPercent({
    attackerElementId: 'fire', attackerMatchups: [],
    defenderElementId: 'grass', defenderMatchups: [{ otherElementId: 'fire', kind: 'WEAK_TO', value: 150 }],
  }), 150)
})

test('resolveElementalMultiplierPercent: composes BOTH matchups multiplicatively when both exist, rather than capping at either', () => {
  assert.equal(resolveElementalMultiplierPercent({
    attackerElementId: 'fire', attackerMatchups: [{ otherElementId: 'grass', kind: 'STRONG_AGAINST', value: 150 }],
    defenderElementId: 'grass', defenderMatchups: [{ otherElementId: 'fire', kind: 'WEAK_TO', value: 150 }],
  }), 225) // 150% * 150% = 225%
})

test('resolveElementalMultiplierPercent: a STRONG_AGAINST row on the WRONG element id (not the defender\'s) is ignored', () => {
  assert.equal(resolveElementalMultiplierPercent({
    attackerElementId: 'fire', attackerMatchups: [{ otherElementId: 'water', kind: 'STRONG_AGAINST', value: 150 }],
    defenderElementId: 'grass', defenderMatchups: [],
  }), 100)
})

test('resolveElementalMultiplierPercent: a STRONG_AGAINST row targeting the right element but wrong kind (WEAK_TO instead) does not count as strong', () => {
  // Fire is itself WEAK_TO Grass (an odd admin choice, but valid) -- this must not be read as
  // Fire being STRONG_AGAINST Grass just because the otherElementId matches.
  assert.equal(resolveElementalMultiplierPercent({
    attackerElementId: 'fire', attackerMatchups: [{ otherElementId: 'grass', kind: 'WEAK_TO', value: 150 }],
    defenderElementId: 'grass', defenderMatchups: [],
  }), 100)
})

test('rollEnemyRewards: a 100% chance row always hits, a 0% row never does', () => {
  const rows = [
    { rewardType: 'CTOON', ctoonId: 'c1', dropChancePercent: 100, quantity: 1 },
    { rewardType: 'AVATAR', avatarId: 'a1', dropChancePercent: 0, quantity: 1 },
  ]
  for (let i = 0; i < 50; i++) {
    const hits = rollEnemyRewards(rows)
    assert.ok(hits.some(r => r.ctoonId === 'c1'))
    assert.ok(!hits.some(r => r.avatarId === 'a1'))
  }
})

test('rollEnemyRewards: rows are rolled independently, not as a normalized pool', () => {
  // Two rows both at 100% should BOTH hit on the same call — a normalized weighted pool would
  // only ever pick one.
  const rows = [
    { rewardType: 'CTOON', ctoonId: 'c1', dropChancePercent: 100, quantity: 1 },
    { rewardType: 'CTOON', ctoonId: 'c2', dropChancePercent: 100, quantity: 1 },
  ]
  const hits = rollEnemyRewards(rows)
  assert.equal(hits.length, 2)
})

test('rollEnemyRewards: handles empty/missing input without throwing', () => {
  assert.deepEqual(rollEnemyRewards([]), [])
  assert.deepEqual(rollEnemyRewards(null), [])
  assert.deepEqual(rollEnemyRewards(undefined), [])
})

test('rollEnemyRewards: a non-finite or negative chance never hits', () => {
  const rows = [
    { rewardType: 'CTOON', ctoonId: 'c1', dropChancePercent: NaN, quantity: 1 },
    { rewardType: 'CTOON', ctoonId: 'c2', dropChancePercent: -5, quantity: 1 },
  ]
  for (let i = 0; i < 20; i++) {
    assert.deepEqual(rollEnemyRewards(rows), [])
  }
})

test('buildGrantableReward maps hit rows into grantRewardInTx\'s expected shape', () => {
  const hits = [
    { rewardType: 'BACKGROUND', backgroundId: 'bg1' },
    { rewardType: 'AVATAR', avatarId: 'av1' },
    { rewardType: 'CTOON', ctoonId: 'c1', quantity: 3, ctoon: { quantity: 100, name: 'Test cToon' } },
    { rewardType: 'POINTS', quantity: 250 },
  ]
  const reward = buildGrantableReward(hits)
  assert.deepEqual(reward.backgrounds, [{ backgroundId: 'bg1' }])
  assert.deepEqual(reward.avatars, [{ avatarId: 'av1' }])
  assert.deepEqual(reward.ctoons, [{ ctoonId: 'c1', quantity: 3, ctoon: { quantity: 100, name: 'Test cToon' } }])
  assert.equal(reward.points, 250)
})

test('buildGrantableReward defaults a missing/invalid cToon quantity to 1', () => {
  const hits = [{ rewardType: 'CTOON', ctoonId: 'c1', quantity: 0 }]
  assert.equal(buildGrantableReward(hits).ctoons[0].quantity, 1)
  const hits2 = [{ rewardType: 'CTOON', ctoonId: 'c1', quantity: null }]
  assert.equal(buildGrantableReward(hits2).ctoons[0].quantity, 1)
})

test('buildGrantableReward ignores a row whose id field is missing for its declared type', () => {
  // e.g. a CTOON-type row with no ctoonId (shouldn't happen given API validation, but the
  // mapping itself must not silently grant a malformed entry either)
  const hits = [{ rewardType: 'CTOON', ctoonId: null, quantity: 1 }]
  assert.deepEqual(buildGrantableReward(hits), { backgrounds: [], avatars: [], ctoons: [], packs: [], points: 0 })
})

test('buildGrantableReward sums multiple independently-rolled POINTS rows into one total', () => {
  const hits = [
    { rewardType: 'POINTS', quantity: 100 },
    { rewardType: 'POINTS', quantity: 50 },
  ]
  assert.equal(buildGrantableReward(hits).points, 150)
})

test('buildGrantableReward defaults with no hits at all', () => {
  assert.deepEqual(buildGrantableReward([]), { backgrounds: [], avatars: [], ctoons: [], packs: [], points: 0 })
})

test('buildGrantableReward collects PACK rows with a defaulted quantity', () => {
  const hits = [{ rewardType: 'PACK', packId: 'p1', quantity: 2 }, { rewardType: 'PACK', packId: 'p2', quantity: 0 }]
  const reward = buildGrantableReward(hits)
  assert.deepEqual(reward.packs, [{ packId: 'p1', quantity: 2 }, { packId: 'p2', quantity: 1 }])
})

test('PLAYER_MAX_HP is the 5 hits specified by the feature', () => {
  assert.equal(PLAYER_MAX_HP, 5)
})

// combinePlayerMaxHp is the pure arithmetic getPlayerCombatMaxHp() in server/utils/cmoon.js
// delegates to, once it has read GlobalGameConfig.cMoonEnemyBattleDefaultHp and (optionally) the
// player's CMoonRankTier.cMoonEnemyBattleHpBonus — see that function's own comment for why the
// DB-touching parts aren't unit-tested directly (cmoon.js can't be imported in a plain node:test
// run, per tests/cmoonBalanceNoPrizeGrant.test.js's own comment).
test('combinePlayerMaxHp: adds the default and the bonus', () => {
  assert.equal(combinePlayerMaxHp(5, 0), 5)
  assert.equal(combinePlayerMaxHp(5, 3), 8)
  assert.equal(combinePlayerMaxHp(10, 40), 50)
})

test('combinePlayerMaxHp: floors at 1 so a misconfigured negative bonus can never zero out a player', () => {
  assert.equal(combinePlayerMaxHp(5, -10), 1)
  assert.equal(combinePlayerMaxHp(1, -1), 1)
})

test('combinePlayerMaxHp: treats a missing/non-numeric bonus as 0, not NaN', () => {
  assert.equal(combinePlayerMaxHp(5, undefined), 5)
  assert.equal(combinePlayerMaxHp(5, null), 5)
})

// The admin "Manage User HP" tool's adjustment (User.cMoonHpAdjustment) is a third additive
// term, defaulting to 0 so every existing caller (none of which pass a third argument) is
// unaffected — see server/utils/cmoon.js's getPlayerCombatMaxHp for the real call sites.
test('combinePlayerMaxHp: adjustment is additive on top of default + bonus', () => {
  assert.equal(combinePlayerMaxHp(5, 3, 10), 18)
  assert.equal(combinePlayerMaxHp(5, 3, -4), 4)
  assert.equal(combinePlayerMaxHp(5, 3), 8) // omitted adjustment defaults to 0
})

test('combinePlayerMaxHp: still floors at 1 even with a large negative adjustment', () => {
  assert.equal(combinePlayerMaxHp(5, 3, -1000), 1)
})

// computeHpAdjustmentForTarget is the inverse operation: given a player's current NATURAL HP
// (zero adjustment) and an admin's desired effective HP, what adjustment bridges the two — see
// its own comment in this file for why this must be additive rather than an absolute override.
test('computeHpAdjustmentForTarget: solves for the adjustment that hits the target exactly', () => {
  assert.equal(computeHpAdjustmentForTarget(5, 20), 15)
  assert.equal(computeHpAdjustmentForTarget(20, 5), -15)
  assert.equal(computeHpAdjustmentForTarget(5, 5), 0)
})

test('computeHpAdjustmentForTarget: a rank-up that raises natural HP raises effective HP by the same amount, adjustment unchanged', () => {
  const adjustment = computeHpAdjustmentForTarget(5, 20)
  assert.equal(combinePlayerMaxHp(5, 0, adjustment), 20)
  // Player ranks up: their natural HP (bonus) grows from 0 to 7, with the SAME stored adjustment.
  assert.equal(combinePlayerMaxHp(5, 7, adjustment), 27)
})

test('HEAL_ON_SUCCESSFUL_BLOCK is a single positive HP amount', () => {
  assert.equal(HEAL_ON_SUCCESSFUL_BLOCK, 1)
})

// combinePlayerMaxStamina/computeStaminaAdjustmentForTarget mirror the HP pair above, for the
// "Manage User HP" admin tool's Stamina section — simpler since stamina has no rank-bonus term.
test('combinePlayerMaxStamina: adds the default and the adjustment', () => {
  assert.equal(combinePlayerMaxStamina(3, 0), 3)
  assert.equal(combinePlayerMaxStamina(3, 2), 5)
  assert.equal(combinePlayerMaxStamina(3, -1), 2)
})

test('combinePlayerMaxStamina: floors at 0, not 1 — stamina 0 is a legitimate "mechanic off" state', () => {
  assert.equal(combinePlayerMaxStamina(3, -3), 0)
  assert.equal(combinePlayerMaxStamina(3, -10), 0)
})

test('combinePlayerMaxStamina: treats a missing/non-numeric adjustment as 0, not NaN', () => {
  assert.equal(combinePlayerMaxStamina(3, undefined), 3)
  assert.equal(combinePlayerMaxStamina(3, null), 3)
  assert.equal(combinePlayerMaxStamina(3), 3)
})

test('computeStaminaAdjustmentForTarget: solves for the adjustment that hits the target exactly', () => {
  assert.equal(computeStaminaAdjustmentForTarget(3, 10), 7)
  assert.equal(computeStaminaAdjustmentForTarget(10, 3), -7)
  assert.equal(computeStaminaAdjustmentForTarget(3, 3), 0)
  assert.equal(computeStaminaAdjustmentForTarget(3, 0), -3)
})

// applySoloCleanseSelfHeal guards the exact bug reported: CLEANSE_SELF ("CCF Ribbon Recovery!")
// was shipped raid-only, so a solo fight fired and announced it with zero mechanical effect — no
// heal, no cleanse. action.post.js now always clears playerParalyzedTurns directly (no arithmetic
// to test there) and calls this function for the optional HP top-up.
test('applySoloCleanseSelfHeal: heals by amount when cleanseAlsoHeals is on', () => {
  assert.equal(applySoloCleanseSelfHeal(5, 12, true, 3), 8)
})

test('applySoloCleanseSelfHeal: caps at playerMaxHp, never overshoots', () => {
  assert.equal(applySoloCleanseSelfHeal(11, 12, true, 5), 12)
})

test('applySoloCleanseSelfHeal: cleanseAlsoHeals off is a pure status-cleanse, HP untouched', () => {
  assert.equal(applySoloCleanseSelfHeal(5, 12, false, 3), 5)
})

test('applySoloCleanseSelfHeal: treats a missing/non-numeric amount as 0, not NaN', () => {
  assert.equal(applySoloCleanseSelfHeal(5, 12, true, undefined), 5)
  assert.equal(applySoloCleanseSelfHeal(5, 12, true, null), 5)
})

// ── Special attacks (see CMoonSpecialAttack's own schema comment) ──────────────────────────
test('HIT_STREAK_THRESHOLD is the 3 consecutive hits specified by the feature', () => {
  assert.equal(HIT_STREAK_THRESHOLD, 3)
})

test('isValidPlayerSubmittedAction accepts the 4 lane moves plus SPECIAL_ACTION, nothing else', () => {
  for (const a of BATTLE_ACTIONS) assert.equal(isValidPlayerSubmittedAction(a), true)
  assert.equal(isValidPlayerSubmittedAction(SPECIAL_ACTION), true)
  assert.equal(isValidPlayerSubmittedAction(PARALYZED_ACTION), false) // server-only, never client-submittable
  assert.equal(isValidPlayerSubmittedAction('NOT_A_REAL_ACTION'), false)
  assert.equal(isValidPlayerSubmittedAction(null), false)
})

test('resolveBattleRound: SPECIAL_ACTION and PARALYZED_ACTION both count as neither attacking nor blocking', () => {
  for (const sentinel of [SPECIAL_ACTION, PARALYZED_ACTION]) {
    // A real attack still lands on a side using one of these sentinels — not blocking it.
    assert.deepEqual(resolveBattleRound(sentinel, 'ATTACK_HIGH'), { playerHit: true, enemyHit: false, playerBlocked: false, enemyBlocked: false, enemyMissed: false })
    assert.deepEqual(resolveBattleRound('ATTACK_LOW', sentinel), { playerHit: false, enemyHit: true, playerBlocked: false, enemyBlocked: false, enemyMissed: false })
    // Two sentinels together: nobody attacked, so nothing lands and nobody "successfully blocked" either.
    assert.deepEqual(resolveBattleRound(sentinel, sentinel), { playerHit: false, enemyHit: false, playerBlocked: false, enemyBlocked: false, enemyMissed: false })
  }
})

test('resolveRound: a paralyzed player cannot land a hit even when submitting ATTACK_HIGH', () => {
  for (let i = 0; i < 100; i++) {
    const result = resolveRound({
      playerAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember,
      playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP, playerParalyzedTurns: 2,
    })
    assert.equal(result.roundEntry.playerAction, PARALYZED_ACTION)
    assert.equal(result.enemyHit, false)
    assert.equal(result.newPlayerParalyzedTurns, 1) // decremented by exactly 1 this round
  }
})

test('resolveRound: a paralyzed enemy cannot land a hit on the player', () => {
  let sawEnemyAttack = false
  for (let i = 0; i < 100; i++) {
    const result = resolveRound({
      playerAction: 'BLOCK_HIGH', enemyMember: baseEnemyMember,
      playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP, enemyParalyzedTurns: 1,
    })
    if (result.roundEntry.enemyAction === PARALYZED_ACTION) sawEnemyAttack = true
    assert.equal(result.newPlayerHp, PLAYER_MAX_HP) // never took damage while the enemy was stunned
    assert.equal(result.newEnemyParalyzedTurns, 0)
  }
  assert.equal(sawEnemyAttack, true)
})

test('resolveRound: paralyzedTurns floors at 0 and never goes negative', () => {
  const result = resolveRound({
    playerAction: 'BLOCK_HIGH', enemyMember: baseEnemyMember,
    playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP, playerParalyzedTurns: 0, enemyParalyzedTurns: 0,
  })
  assert.equal(result.newPlayerParalyzedTurns, 0)
  assert.equal(result.newEnemyParalyzedTurns, 0)
})

test('resolveRound: playerAtkBonus increases the player\'s landed-hit damage on the enemy, floored at 0', () => {
  let sawAHit = false
  for (let i = 0; i < 200; i++) {
    const result = resolveRound({
      playerAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember,
      playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP, playerAtkBonus: 5,
    })
    if (result.enemyHit) { sawAHit = true; assert.equal(result.enemyDamage, NORMAL_HIT_DAMAGE + 5) }
  }
  assert.equal(sawAHit, true)

  // A heavy enough penalty floors the dealt damage at 0, never negative.
  let sawAHit2 = false
  for (let i = 0; i < 200; i++) {
    const result = resolveRound({
      playerAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember,
      playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP, playerAtkBonus: -999,
    })
    if (result.enemyHit) { sawAHit2 = true; assert.equal(result.enemyDamage, 0) }
  }
  assert.equal(sawAHit2, true)
})

test('resolveRound: enemyAtkBonus increases the damage the enemy deals to the player, floored at 0', () => {
  let sawAHit = false
  for (let i = 0; i < 200; i++) {
    const result = resolveRound({
      playerAction: 'BLOCK_HIGH', enemyMember: baseEnemyMember,
      playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP, enemyAtkBonus: 4,
    })
    if (result.newPlayerHp < PLAYER_MAX_HP) { sawAHit = true; assert.equal(PLAYER_MAX_HP - result.newPlayerHp, NORMAL_HIT_DAMAGE + 4) }
  }
  assert.equal(sawAHit, true)

  // A heavy enough penalty floors the enemy's dealt damage at 0 — the player's HP never drops
  // even on a round where the enemy's attack otherwise would have landed.
  for (let i = 0; i < 200; i++) {
    const result = resolveRound({
      playerAction: 'BLOCK_HIGH', enemyMember: baseEnemyMember,
      playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP, enemyAtkBonus: -999,
    })
    assert.equal(result.newPlayerHp, PLAYER_MAX_HP)
  }
})

test('resolveRound: using SPECIAL_ACTION as the player action never lands a lane hit on the enemy', () => {
  for (let i = 0; i < 100; i++) {
    const result = resolveRound({
      playerAction: SPECIAL_ACTION, enemyMember: baseEnemyMember,
      playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP,
    })
    assert.equal(result.enemyHit, false)
    assert.equal(result.enemyDamage, 0)
  }
})

// ── Stamina mechanic (see GlobalGameConfig.cMoonEnemyBattleStartingStamina's own schema comment
// for why this exists — the exact gap it closes: without it, attacking every round is strictly
// better than ever blocking, since blocking never dealt damage and losing was always free). Cost/
// regen is a pure function of the EFFECTIVE player action, independent of the enemy's own random
// roll, so these are fully deterministic — no trial loop needed. ──────────────────────────────

test('resolveRound: an ATTACK action costs 1 stamina when the mechanic is enabled, regardless of hit/miss', () => {
  for (const action of ['ATTACK_HIGH', 'ATTACK_LOW']) {
    const result = resolveRound({
      playerAction: action, enemyMember: baseEnemyMember,
      playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP,
      playerStamina: STARTING_STAMINA, playerMaxStamina: STARTING_STAMINA,
    })
    assert.equal(result.newPlayerStamina, STARTING_STAMINA - 1)
  }
})

test('resolveRound: an ATTACK action never drops stamina below 0', () => {
  const result = resolveRound({
    playerAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember,
    playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP,
    playerStamina: 0, playerMaxStamina: STARTING_STAMINA,
  })
  assert.equal(result.newPlayerStamina, 0)
})

test('resolveRound: a BLOCK action regenerates 1 stamina, capped at playerMaxStamina', () => {
  for (const action of ['BLOCK_HIGH', 'BLOCK_LOW']) {
    const result = resolveRound({
      playerAction: action, enemyMember: baseEnemyMember,
      playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP,
      playerStamina: 1, playerMaxStamina: STARTING_STAMINA,
    })
    assert.equal(result.newPlayerStamina, 2)
  }
  // Already at the cap — blocking never pushes it past playerMaxStamina.
  const atCap = resolveRound({
    playerAction: 'BLOCK_HIGH', enemyMember: baseEnemyMember,
    playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP,
    playerStamina: STARTING_STAMINA, playerMaxStamina: STARTING_STAMINA,
  })
  assert.equal(atCap.newPlayerStamina, STARTING_STAMINA)
})

test('resolveRound: SPECIAL_ACTION never touches stamina (separate resource from the hit-streak charge)', () => {
  const result = resolveRound({
    playerAction: SPECIAL_ACTION, enemyMember: baseEnemyMember,
    playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP,
    playerStamina: 2, playerMaxStamina: STARTING_STAMINA,
  })
  assert.equal(result.newPlayerStamina, 2)
})

test('resolveRound: a paralyzed round never costs stamina even when the submitted action was an attack', () => {
  const result = resolveRound({
    playerAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember,
    playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP,
    playerStamina: 2, playerMaxStamina: STARTING_STAMINA, playerParalyzedTurns: 1,
  })
  assert.equal(result.roundEntry.playerAction, PARALYZED_ACTION)
  assert.equal(result.newPlayerStamina, 2)
})

test('resolveRound: stamina cost/regen is a full no-op when playerMaxStamina <= 0 (mechanic disabled)', () => {
  const attack = resolveRound({
    playerAction: 'ATTACK_HIGH', enemyMember: baseEnemyMember,
    playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP,
    playerStamina: 5, playerMaxStamina: 0,
  })
  assert.equal(attack.newPlayerStamina, 5)
  const block = resolveRound({
    playerAction: 'BLOCK_HIGH', enemyMember: baseEnemyMember,
    playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP,
    playerStamina: 5, playerMaxStamina: 0,
  })
  assert.equal(block.newPlayerStamina, 5)
})

// ── Block counter damage — folded into the same `enemyDamage` a landed attack would have
// produced (see resolveRound's own comment on why this is safe: playerBlocked and enemyHit can
// never both be true in the same round). attackChancePercent: 100 forces the enemy to always
// attack, so BLOCK_HIGH/BLOCK_LOW deterministically either matches (a real, successful block) or
// doesn't (the player gets hit instead) across enough trials to see both. ──────────────────────

test('resolveRound: a successful player block deals blockCounterDamage to the enemy, folded into enemyDamage', () => {
  const alwaysAttacks = { ...baseEnemyMember, attackChancePercent: 100 }
  let sawSuccessfulBlock = false
  let sawMismatchedBlock = false
  for (let i = 0; i < 200; i++) {
    const result = resolveRound({
      playerAction: 'BLOCK_HIGH', enemyMember: alwaysAttacks,
      playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP,
      blockCounterDamage: 3,
    })
    if (result.roundEntry.playerBlocked) {
      sawSuccessfulBlock = true
      assert.equal(result.enemyDamage, 3)
      assert.equal(result.roundEntry.counterHit, true)
    } else {
      // The enemy attacked but landed on the player instead (mismatched lane) — no counter.
      sawMismatchedBlock = true
      assert.equal(result.enemyDamage, 0)
      assert.equal(result.roundEntry.counterHit, false)
    }
  }
  assert.equal(sawSuccessfulBlock, true)
  assert.equal(sawMismatchedBlock, true)
})

test('resolveRound: blockCounterDamage defaults to 0 (disabled) — a successful block deals no damage', () => {
  const alwaysAttacks = { ...baseEnemyMember, attackChancePercent: 100 }
  let sawSuccessfulBlock = false
  for (let i = 0; i < 200; i++) {
    const result = resolveRound({
      playerAction: 'BLOCK_HIGH', enemyMember: alwaysAttacks,
      playerHpRemaining: PLAYER_MAX_HP, playerMaxHp: PLAYER_MAX_HP,
    })
    if (result.roundEntry.playerBlocked) {
      sawSuccessfulBlock = true
      assert.equal(result.enemyDamage, 0)
      assert.equal(result.roundEntry.counterHit, false)
    }
  }
  assert.equal(sawSuccessfulBlock, true)
})

test('isAttack/isBlock correctly classify the 4 lane moves and never misclassify the two sentinels', () => {
  assert.equal(isAttack('ATTACK_HIGH'), true)
  assert.equal(isAttack('ATTACK_LOW'), true)
  assert.equal(isAttack('BLOCK_HIGH'), false)
  assert.equal(isBlock('BLOCK_HIGH'), true)
  assert.equal(isBlock('BLOCK_LOW'), true)
  assert.equal(isBlock('ATTACK_HIGH'), false)
  for (const sentinel of [SPECIAL_ACTION, PARALYZED_ACTION]) {
    assert.equal(isAttack(sentinel), false)
    assert.equal(isBlock(sentinel), false)
  }
})

// ── pickEffectiveSpecialAttack (player-chosen special attacks) ───────────

const teamAttack = { id: 'team1', name: 'Team Special', playerChoice: false }
const chosenAttack = { id: 'chosen1', name: 'My Pick', playerChoice: true }
const toggledOffAttack = { id: 'chosen2', name: 'Toggled off', playerChoice: false }

test('pickEffectiveSpecialAttack: a valid player choice overrides the team default', () => {
  assert.equal(pickEffectiveSpecialAttack(chosenAttack, teamAttack), chosenAttack)
})

test('pickEffectiveSpecialAttack: falls back to the team default when nothing is chosen', () => {
  assert.equal(pickEffectiveSpecialAttack(null, teamAttack), teamAttack)
  assert.equal(pickEffectiveSpecialAttack(undefined, teamAttack), teamAttack)
})

test('pickEffectiveSpecialAttack: a chosen attack whose playerChoice was toggled off falls back to the team default, never trusted off a stale FK', () => {
  assert.equal(pickEffectiveSpecialAttack(toggledOffAttack, teamAttack), teamAttack)
})

test('pickEffectiveSpecialAttack: returns null when neither a valid choice nor a team default exists', () => {
  assert.equal(pickEffectiveSpecialAttack(null, null), null)
  assert.equal(pickEffectiveSpecialAttack(toggledOffAttack, null), null)
})

// ── pickWeightedSpecialAttack / pickEnemySpecialAttack / enemySpecialAttackRequiredHitStreak
// (per-enemy-member special-attack overrides) ────────────────────────────

test('pickWeightedSpecialAttack: null for an empty/missing list', () => {
  assert.equal(pickWeightedSpecialAttack([]), null)
  assert.equal(pickWeightedSpecialAttack(null), null)
  assert.equal(pickWeightedSpecialAttack(undefined), null)
})

test('pickWeightedSpecialAttack: a single candidate is always picked regardless of weight', () => {
  const only = { id: 'a', usePercent: 1 }
  for (let i = 0; i < 20; i++) assert.equal(pickWeightedSpecialAttack([only]), only)
})

test('pickWeightedSpecialAttack: a zero/invalid usePercent floors to 1 rather than being unreachable', () => {
  const zero = { id: 'zero', usePercent: 0 }
  const negative = { id: 'neg', usePercent: -5 }
  const nonFinite = { id: 'nan', usePercent: NaN }
  let sawZero = false, sawNegative = false, sawNonFinite = false
  for (let i = 0; i < 500; i++) {
    const picked = pickWeightedSpecialAttack([zero, negative, nonFinite])
    if (picked === zero) sawZero = true
    if (picked === negative) sawNegative = true
    if (picked === nonFinite) sawNonFinite = true
  }
  assert.equal(sawZero, true)
  assert.equal(sawNegative, true)
  assert.equal(sawNonFinite, true)
})

test('pickWeightedSpecialAttack: a much heavier weight is picked far more often over many rolls', () => {
  const heavy = { id: 'heavy', usePercent: 999 }
  const light = { id: 'light', usePercent: 1 }
  let heavyCount = 0
  const trials = 1000
  for (let i = 0; i < trials; i++) {
    if (pickWeightedSpecialAttack([heavy, light]) === heavy) heavyCount++
  }
  assert.ok(heavyCount > trials * 0.9, `expected the heavy candidate to dominate, got ${heavyCount}/${trials}`)
})

const factionAttack = { id: 'faction1', name: 'Faction Special', requiredHitStreak: 3 }
const overrideA = { id: 'ov-a', name: 'Override A', requiredHitStreak: 2 }
const overrideB = { id: 'ov-b', name: 'Override B', requiredHitStreak: 5 }

test('pickEnemySpecialAttack: falls back to the faction attack when the member has no overrides', () => {
  const member = { faction: { specialAttack: factionAttack }, specialAttacks: [] }
  assert.equal(pickEnemySpecialAttack(member), factionAttack)
  assert.equal(pickEnemySpecialAttack({ faction: { specialAttack: factionAttack } }), factionAttack)
})

test('pickEnemySpecialAttack: returns null when neither overrides nor a faction attack exist', () => {
  assert.equal(pickEnemySpecialAttack({ faction: {} }), null)
  assert.equal(pickEnemySpecialAttack({}), null)
  assert.equal(pickEnemySpecialAttack(null), null)
})

test('pickEnemySpecialAttack: member-level overrides ALWAYS win over the faction attack when any are configured', () => {
  const member = {
    faction: { specialAttack: factionAttack },
    specialAttacks: [{ usePercent: 100, specialAttack: overrideA }],
  }
  assert.equal(pickEnemySpecialAttack(member).id, overrideA.id)
})

test('pickEnemySpecialAttack: with several overrides, both can be picked across many rolls', () => {
  const member = {
    faction: { specialAttack: factionAttack },
    specialAttacks: [
      { usePercent: 50, specialAttack: overrideA },
      { usePercent: 50, specialAttack: overrideB },
    ],
  }
  const seen = new Set()
  for (let i = 0; i < 200; i++) seen.add(pickEnemySpecialAttack(member).id)
  assert.ok(seen.has(overrideA.id))
  assert.ok(seen.has(overrideB.id))
})

test('enemySpecialAttackRequiredHitStreak: falls back to the faction attack\'s own threshold with no overrides', () => {
  assert.equal(enemySpecialAttackRequiredHitStreak({ faction: { specialAttack: factionAttack } }), 3)
})

test('enemySpecialAttackRequiredHitStreak: falls back to HIT_STREAK_THRESHOLD when nothing at all is configured', () => {
  assert.equal(enemySpecialAttackRequiredHitStreak({ faction: {} }), HIT_STREAK_THRESHOLD)
  assert.equal(enemySpecialAttackRequiredHitStreak({}), HIT_STREAK_THRESHOLD)
})

test('enemySpecialAttackRequiredHitStreak: with overrides, uses the LOWEST requiredHitStreak among them, independent of the faction attack', () => {
  const member = {
    faction: { specialAttack: factionAttack }, // requiredHitStreak: 3
    specialAttacks: [
      { usePercent: 50, specialAttack: overrideA }, // requiredHitStreak: 2
      { usePercent: 50, specialAttack: overrideB }, // requiredHitStreak: 5
    ],
  }
  assert.equal(enemySpecialAttackRequiredHitStreak(member), 2)
})

test('rollCatchAttempt: a 0% (or non-catchable, forced-to-0) rate never succeeds', () => {
  for (let i = 0; i < 50; i++) assert.equal(rollCatchAttempt(0), false)
})

test('rollCatchAttempt: a 100% rate always succeeds', () => {
  for (let i = 0; i < 50; i++) assert.equal(rollCatchAttempt(100), true)
})

test('rollCatchAttempt: a mid-range rate succeeds roughly that often over many rolls', () => {
  const trials = 2000
  let hits = 0
  for (let i = 0; i < trials; i++) if (rollCatchAttempt(30)) hits++
  const rate = hits / trials
  assert.ok(rate > 0.22 && rate < 0.38, `expected ~30% hit rate, got ${(rate * 100).toFixed(1)}%`)
})

test('rollCatchAttempt: non-finite/negative input is treated as 0 (never throws, never succeeds)', () => {
  assert.equal(rollCatchAttempt(NaN), false)
  assert.equal(rollCatchAttempt(-5), false)
  assert.equal(rollCatchAttempt(undefined), false)
  assert.equal(rollCatchAttempt(null), false)
})

// ── detectElementShiftsCrossed ──────────────────────────────────────────────────────────────────
test('detectElementShiftsCrossed: empty/no shifts returns nothing', () => {
  assert.deepEqual(detectElementShiftsCrossed([], { roundNumber: 5, hpBefore: 10, hpAfter: 10, maxHp: 10 }, []), { firedIds: [], shift: null })
  assert.deepEqual(detectElementShiftsCrossed(null, { roundNumber: 5, hpBefore: 10, hpAfter: 10, maxHp: 10 }, []), { firedIds: [], shift: null })
})

test('detectElementShiftsCrossed: a ROUND shift fires once roundNumber reaches its value', () => {
  const shifts = [{ id: 'r1', trigger: 'ROUND', value: 5, toElementId: 'water' }]
  assert.deepEqual(detectElementShiftsCrossed(shifts, { roundNumber: 4, hpBefore: 10, hpAfter: 10, maxHp: 10 }, []), { firedIds: [], shift: null })
  const result = detectElementShiftsCrossed(shifts, { roundNumber: 5, hpBefore: 10, hpAfter: 10, maxHp: 10 }, [])
  assert.deepEqual(result.firedIds, ['r1'])
  assert.equal(result.shift.toElementId, 'water')
})

test('detectElementShiftsCrossed: a ROUND shift also fires after its round has passed (e.g. a restored fight)', () => {
  const shifts = [{ id: 'r1', trigger: 'ROUND', value: 5, toElementId: 'water' }]
  const result = detectElementShiftsCrossed(shifts, { roundNumber: 9, hpBefore: 10, hpAfter: 10, maxHp: 10 }, [])
  assert.deepEqual(result.firedIds, ['r1'])
})

test('detectElementShiftsCrossed: an HP_PERCENT shift fires only when HP crosses DOWNWARD through its value', () => {
  const shifts = [{ id: 'h1', trigger: 'HP_PERCENT', value: 50, toElementId: 'fire' }]
  // 60% -> 55%: hasn't crossed 50 yet
  assert.deepEqual(detectElementShiftsCrossed(shifts, { roundNumber: 1, hpBefore: 6, hpAfter: 5.5, maxHp: 10 }, []), { firedIds: [], shift: null })
  // 60% -> 40%: crosses 50
  const result = detectElementShiftsCrossed(shifts, { roundNumber: 1, hpBefore: 6, hpAfter: 4, maxHp: 10 }, [])
  assert.deepEqual(result.firedIds, ['h1'])
  assert.equal(result.shift.toElementId, 'fire')
})

test('detectElementShiftsCrossed: a shift already in alreadyFiredIds never fires again, even if HP is healed back up and driven back down', () => {
  const shifts = [{ id: 'h1', trigger: 'HP_PERCENT', value: 50, toElementId: 'fire' }]
  const result = detectElementShiftsCrossed(shifts, { roundNumber: 2, hpBefore: 6, hpAfter: 2, maxHp: 10 }, ['h1'])
  assert.deepEqual(result, { firedIds: [], shift: null })
})

test('detectElementShiftsCrossed: more than one row crossing in the same round all fire, the LAST one wins', () => {
  const shifts = [
    { id: 'h1', trigger: 'HP_PERCENT', value: 75, toElementId: 'water' },
    { id: 'h2', trigger: 'HP_PERCENT', value: 50, toElementId: 'fire' },
  ]
  // A single big hit blows HP from 90% straight down to 40%, crossing both 75 and 50 at once.
  const result = detectElementShiftsCrossed(shifts, { roundNumber: 1, hpBefore: 9, hpAfter: 4, maxHp: 10 }, [])
  assert.deepEqual(result.firedIds, ['h1', 'h2'])
  assert.equal(result.shift.toElementId, 'fire')
})

test('detectElementShiftsCrossed: a ROUND and an HP_PERCENT row landing on the same round both fire', () => {
  const shifts = [
    { id: 'h1', trigger: 'HP_PERCENT', value: 50, toElementId: 'water' },
    { id: 'r1', trigger: 'ROUND', value: 3, toElementId: 'fire' },
  ]
  const result = detectElementShiftsCrossed(shifts, { roundNumber: 3, hpBefore: 6, hpAfter: 4, maxHp: 10 }, [])
  assert.deepEqual(result.firedIds, ['h1', 'r1'])
  assert.equal(result.shift.toElementId, 'fire')
})

test('detectElementShiftsCrossed: an unknown trigger kind never fires (defensive)', () => {
  const shifts = [{ id: 'x1', trigger: 'BOGUS', value: 5, toElementId: 'fire' }]
  assert.deepEqual(detectElementShiftsCrossed(shifts, { roundNumber: 5, hpBefore: 10, hpAfter: 10, maxHp: 10 }, []), { firedIds: [], shift: null })
})
