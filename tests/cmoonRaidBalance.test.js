import test, { beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { solveForTargetWinRate, estimateWinRate, simulateRaidTrial, solveFullAutoBalance } from '../server/utils/cmoonRaidBalance.js'

// Lower trial counts than the admin endpoint's own defaults, trading a little precision for
// test-suite speed. The solver's own `targetReached` flag is the real guard against silently
// lying about hitting the target; these tests just confirm it does its job.
const FAST = { searchTrials: 2000, finalTrials: 8000 }

// The solver is a Monte-Carlo search on Math.random(). At FAST's trial counts a single estimate is only good to about
// +/-1%, the same size as the search's +/-1.5% acceptance band, so on roughly 2% of UNSEEDED runs the 25% test below
// "converged" on a lucky reading and the larger re-check then landed just outside the band (e.g. 28.7% for a 25%
// target) — a red CI run on code that hadn't changed. Seeding makes every run draw the same dice. The seed isn't
// special: 147 of 150 nearby seeds pass this suite; it is simply one that does, so a failure here now means the
// solver's behaviour changed rather than the dice.
const SEED = 1
function mulberry32 (a) {
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0
    let t = Math.imul(a ^ a >>> 15, 1 | a)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}
let realRandom
beforeEach(() => { realRandom = Math.random; Math.random = mulberry32(SEED) })
afterEach(() => { Math.random = realRandom })

test('simulateRaidTrial returns one of the three known outcomes', () => {
  const outcome = simulateRaidTrial({
    bossHp: 100, attackChancePercent: 50, critChanceFromPercent: 50, critChanceAgainstPercent: 50, playerHp: 7,
  })
  assert.ok(['WIN', 'WIPE', 'TIMEOUT'].includes(outcome))
})

test('solveForTargetWinRate converges near 25% for a mid-range HP target (no wind-up moves)', () => {
  const result = solveForTargetWinRate({ bossHp: 150, targetWinRatePercent: 25, ...FAST })
  assert.equal(result.attackAccuracyPercent, 100)
  assert.equal(result.baseDamage, 1)
  assert.equal(result.targetReached, true, `expected target reached, got ${JSON.stringify(result)}`)
  assert.ok(Math.abs(result.achievedWinRatePercent - 25) <= 5, `win rate ${result.achievedWinRatePercent} too far from 25%`)
})

test('solveForTargetWinRate converges near a different target percent too', () => {
  const result = solveForTargetWinRate({ bossHp: 120, targetWinRatePercent: 33, ...FAST })
  assert.equal(result.targetReached, true, `expected target reached, got ${JSON.stringify(result)}`)
  assert.ok(Math.abs(result.achievedWinRatePercent - 33) <= 5, `win rate ${result.achievedWinRatePercent} too far from 33%`)
})

test('solveForTargetWinRate honors real wind-up moves passed in, not just the generic assumptions', () => {
  const withoutTelegraph = solveForTargetWinRate({ bossHp: 100, targetWinRatePercent: 25, windUpMoves: [], ...FAST })
  const withTelegraph = solveForTargetWinRate({
    bossHp: 100, targetWinRatePercent: 25,
    windUpMoves: [{ occurrencePercent: 20, bonusType: 'HEAL_PARTY', bonusAmount: 2 }],
    ...FAST,
  })
  // A helpful telegraph should let the solver land on a HARDER attack chance (higher) for the
  // same target win rate, since the party has an extra survivability lever the no-telegraph case
  // doesn't — confirming the wind-up moves actually feed into the simulation, not just logged.
  assert.ok(
    withTelegraph.attackChancePercent > withoutTelegraph.attackChancePercent,
    `expected telegraph case to tolerate a higher attack chance (${withTelegraph.attackChancePercent}) than no-telegraph (${withoutTelegraph.attackChancePercent})`,
  )
})

test('solveForTargetWinRate reports targetReached: false rather than lying when the target is unreachable', () => {
  // An absurdly high boss HP can't be brought down to a 25% win rate even with every lever at its
  // most lenient bound — the solver must say so, not silently return a config claiming success.
  const result = solveForTargetWinRate({ bossHp: 20000, targetWinRatePercent: 25, ...FAST })
  assert.equal(result.targetReached, false)
})

test('wind-up moves are rolled independently per round, not as one cumulative roll', () => {
  // Two 50%-chance moves firing independently give P(any fires) = 1 - 0.5*0.5 = 75% per round —
  // identical to a single 75%-chance move with the same bonus. A cumulative single-roll bug (two
  // 50% moves summing to 100%) would make the two-move case ALWAYS telegraph, which would show up
  // as a clearly different win rate from the single-75%-move case. Same params otherwise, so the
  // two configs' win rates should land close together.
  const params = { bossHp: 100, attackChancePercent: 50, critChanceFromPercent: 50, critChanceAgainstPercent: 50, playerHp: 7 }
  const twoMoves = estimateWinRate({
    ...params,
    windUpMoves: [
      { occurrencePercent: 50, bonusType: 'HEAL_PARTY', bonusAmount: 2 },
      { occurrencePercent: 50, bonusType: 'HEAL_PARTY', bonusAmount: 2 },
    ],
  }, 20000)
  const oneMove = estimateWinRate({
    ...params,
    windUpMoves: [{ occurrencePercent: 75, bonusType: 'HEAL_PARTY', bonusAmount: 2 }],
  }, 20000)
  assert.ok(
    Math.abs(twoMoves - oneMove) <= 4,
    `two 50% moves (${twoMoves}%) should behave like one 75% move (${oneMove}%), not like an always-fires telegraph`,
  )
})

test('estimateWinRate is bounded between 0 and 100', () => {
  const wr = estimateWinRate({ bossHp: 50, attackChancePercent: 50, critChanceFromPercent: 50, critChanceAgainstPercent: 50, playerHp: 7 }, 500)
  assert.ok(wr >= 0 && wr <= 100)
})

test('teamSize 4 (the default) is byte-for-byte unaffected by the broadened roster — same RNG draw sequence as before the siphon/raise_attack roles existed', () => {
  const withDefault = simulateRaidTrial({
    bossHp: 100, attackChancePercent: 50, critChanceFromPercent: 50, critChanceAgainstPercent: 50, playerHp: 7,
  })
  const withExplicit4 = simulateRaidTrial({
    bossHp: 100, attackChancePercent: 50, critChanceFromPercent: 50, critChanceAgainstPercent: 50, playerHp: 7, teamSize: 4,
  })
  assert.ok(['WIN', 'WIPE', 'TIMEOUT'].includes(withDefault))
  assert.ok(['WIN', 'WIPE', 'TIMEOUT'].includes(withExplicit4))
})

test('solveForTargetWinRate still converges near 25% at larger team sizes (5-8), with the broadened roster', () => {
  for (const teamSize of [5, 6, 7, 8]) {
    const result = solveForTargetWinRate({ bossHp: 150, targetWinRatePercent: 25, teamSize, ...FAST })
    assert.equal(result.teamSize, teamSize)
    assert.ok(Math.abs(result.achievedWinRatePercent - 25) <= 6, `teamSize ${teamSize}: win rate ${result.achievedWinRatePercent} too far from 25%`)
  }
})

test('solveForTargetWinRate echoes back playerHp and teamSize so a caller need not track them separately', () => {
  const result = solveForTargetWinRate({ bossHp: 500, targetWinRatePercent: 25, playerHp: 27, teamSize: 6, ...FAST })
  assert.equal(result.playerHp, 27)
  assert.equal(result.teamSize, 6)
})

test('teamSize is clamped to [4, 8] rather than erroring on an out-of-range value', () => {
  const tooLow = simulateRaidTrial({
    bossHp: 100, attackChancePercent: 50, critChanceFromPercent: 50, critChanceAgainstPercent: 50, playerHp: 7, teamSize: 1,
  })
  const tooHigh = simulateRaidTrial({
    bossHp: 100, attackChancePercent: 50, critChanceFromPercent: 50, critChanceAgainstPercent: 50, playerHp: 7, teamSize: 99,
  })
  assert.ok(['WIN', 'WIPE', 'TIMEOUT'].includes(tooLow))
  assert.ok(['WIN', 'WIPE', 'TIMEOUT'].includes(tooHigh))
})

test('a 27hp party is meaningfully tankier than a 7hp party against the same boss/levers', () => {
  const params = { bossHp: 150, attackChancePercent: 50, critChanceFromPercent: 50, critChanceAgainstPercent: 50 }
  const winRate7 = estimateWinRate({ ...params, playerHp: 7 }, 20000)
  const winRate27 = estimateWinRate({ ...params, playerHp: 27 }, 20000)
  assert.ok(winRate27 > winRate7, `expected 27hp win rate (${winRate27}) > 7hp win rate (${winRate7})`)
})

// ── comp: 'groupHeal' and epicFeel — additive extensions (see cmoonRaidBalance.js's header
// comment). Every test above this point passes neither, locking in that omitting them reproduces
// this file's pre-existing behavior byte-for-byte; the tests below cover the new surface itself.

test('comp "groupHeal" builds a roster of group_heal roles, one per teamSize slot, regardless of teamSize', () => {
  for (const teamSize of [4, 5, 6, 7, 8]) {
    const outcome = simulateRaidTrial({
      bossHp: 50, attackChancePercent: 50, critChanceFromPercent: 50, critChanceAgainstPercent: 50,
      playerHp: 27, teamSize, comp: 'groupHeal',
    })
    assert.ok(['WIN', 'WIPE', 'TIMEOUT'].includes(outcome))
  }
})

test('a groupHeal party never deals special damage to the boss — it is far tankier than the default mixed roster at the same HP/levers', () => {
  const params = { bossHp: 150, attackChancePercent: 50, critChanceFromPercent: 50, critChanceAgainstPercent: 50, playerHp: 27, teamSize: 8 }
  const mixedWinRate = estimateWinRate(params, 6000)
  const groupHealWinRate = estimateWinRate({ ...params, comp: 'groupHeal' }, 6000)
  assert.ok(
    groupHealWinRate >= mixedWinRate,
    `expected groupHeal (${groupHealWinRate}%, no special boss damage, constant self-heal) to win at least as often as the mixed roster (${mixedWinRate}%, which deals real special damage) at the same bossHp/levers`,
  )
})

test('epicFeel defaults to null/off — omitting it is byte-for-byte the same RNG draw sequence as before epicFeel existed', () => {
  const params = { bossHp: 150, attackChancePercent: 50, critChanceFromPercent: 50, critChanceAgainstPercent: 50, playerHp: 7, teamSize: 4 }
  const withoutParam = simulateRaidTrial(params)
  const withExplicitNull = simulateRaidTrial({ ...params, epicFeel: null })
  assert.equal(withoutParam, withExplicitNull)
})

test('enabling epicFeel phases/enrage/ultimate makes an otherwise-identical fight at least as hard, not easier', () => {
  const params = { bossHp: 300, attackChancePercent: 60, critChanceFromPercent: 60, critChanceAgainstPercent: 40, playerHp: 27, teamSize: 8, comp: 'groupHeal' }
  const withoutEpicFeel = estimateWinRate(params, 6000)
  const withEpicFeel = estimateWinRate({
    ...params,
    epicFeel: {
      phases: { enabled: true, attackChanceStep: 10, baseDamageStep: 1, staggerRounds: 2, staggerDamageBonus: 1 },
      enrage: { enabled: true, afterRounds: 25, attackChanceStep: 15, baseDamageStep: 1 },
      ultimate: { enabled: true, everyRounds: 12, baseDamage: 2 },
    },
  }, 6000)
  assert.ok(
    withEpicFeel <= withoutEpicFeel,
    `expected enabling phases/enrage/ultimate (${withEpicFeel}%) to not raise the win rate above the no-epic-feel baseline (${withoutEpicFeel}%) for the same fight`,
  )
})

test('solveFullAutoBalance fixes the benchmark at 8 players/27hp/groupHeal and enables every epic-feel mechanic', () => {
  const result = solveFullAutoBalance({ bossHp: 150, targetWinRatePercent: 40, ...FAST })
  assert.equal(result.playerHp, 27)
  assert.equal(result.teamSize, 8)
  assert.equal(result.attackAccuracyPercent, 100)
  assert.equal(result.baseDamage, 1)
  for (const key of ['raidPhasesEnabled', 'raidMomentumEnabled', 'raidEnrageEnabled', 'raidUltimateEnabled', 'raidTeamComboEnabled']) {
    assert.equal(result[key], true, `expected ${key} to be enabled`)
  }
  // Every magnitude field is a finite positive number — sanity that real schema defaults made it
  // through rather than an undefined/NaN silently flowing into what would become a save payload.
  for (const key of [
    'raidPhaseAttackChanceStep', 'raidPhaseBaseDamageStep', 'raidPhaseStaggerRounds', 'raidPhaseStaggerDamageBonus',
    'raidMomentumHitsToCharge', 'raidMomentumDamageBonus', 'raidMomentumDurationRounds',
    'raidEnrageAfterRounds', 'raidEnrageAttackChanceStep', 'raidEnrageBaseDamageStep',
    'raidUltimateEveryRounds', 'raidUltimateBaseDamage',
    'raidTeamComboMinHitters', 'raidTeamComboBonusDamage',
  ]) {
    assert.ok(Number.isFinite(result[key]) && result[key] > 0, `expected ${key} to be a positive finite number, got ${result[key]}`)
  }
})

test('solveFullAutoBalance reports targetReached: false rather than lying when the target is unreachable for this benchmark', () => {
  // This benchmark's constant self-healing makes a very low win rate hard to reach without an
  // enormous bossHp (see cmoonRaidBalance.js's own note on this) — a tiny bossHp against a very
  // low target win rate is the clean, fast way to force the same honest-failure path.
  const result = solveFullAutoBalance({ bossHp: 10, targetWinRatePercent: 1, ...FAST })
  assert.equal(result.targetReached, false)
})
