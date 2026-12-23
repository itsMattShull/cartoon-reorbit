// server/utils/cmoonRaidBalance.js
//
// Monte Carlo balance solver behind the admin "Automate difficulty" button (see
// server/api/admin/cmoon-enemy-members/auto-balance.post.js, and solveFullAutoBalance below).
// Given an admin-chosen Max HP and target win rate, finds attack chance / crit-from / crit-against
// values AND a full set of "epic feel" escalation values (phases/momentum/enrage/ultimate/
// team-combo) such that a fixed, deliberately punishing benchmark party — 8 players at 27 HP,
// every one of them running a special that heals the whole party instead of hitting the boss —
// has roughly the admin's own chosen win rate against this boss.
//
// This is the same simulation technique used to investigate Chief Justice/Big Wig's real win
// rates earlier in this project's history, now turned into a reusable solver. Pure, DB-free
// (same discipline as cmoonEnemyBattle.js/cmoonEnemyRaid.js) — no Prisma import, so it's cheap to
// unit-test directly (see tests/cmoonRaidBalance.test.js).
//
// ── What's simulated vs. assumed ──────────────────────────────────────────────────────────────
// The party comp is a fixed stand-in ("a decent comp"), not read from this boss's actual
// CMoonSpecialAttack catalog — that catalog is open-ended admin content (any effect type, any
// numbers) and modeling it generically here would be both huge in scope and still only a guess at
// what a real party would actually bring. Instead, buildRoles() below picks from four archetypes
// that mirror the shape (not the exact numbers) of four of this game's real
// CMoonSpecialAttackEffectType mechanics — chosen as a representative, not exhaustive, slice of
// "current meta" (see cmoonEnemyRaid.js's applyRaidSpecialAttack for the real mechanics these are
// modeled after):
//   - 'paralyze'     — PARALYZE_OPPONENT-shaped (60% accuracy, 2-round lockout, 4-hit-streak
//                      charge — this game's "Pausing Punch"). Non-stacking, same as the real
//                      effect: a cast while the boss is already paralyzed changes nothing.
//   - 'flat_damage'  — DAMAGE_OPPONENT-shaped (+7 unblockable, 3-hit-streak charge — "Hearty
//                      Pie"). The simplest, most common real special, so it fills the remaining
//                      slots as team size grows.
//   - 'siphon'       — SIPHON_HEALTH-shaped (deals flat damage to the boss AND heals the caster,
//                      3-hit-streak charge) — a sustain pick real parties bring once they have the
//                      roster room for it.
//   - 'raise_attack' — RAISE_ALLY_ATTACK-shaped (a non-stacking, time-limited party-wide crit
//                      boost against the boss, 3-hit-streak charge) — a support pick, same
//                      "no-op while already active" non-stacking rule the real effect has.
// At the default team size (4) buildRoles() returns the exact original 1-paralyze/3-flat_damage
// comp, so the 7hp tool's existing calibration is unchanged unless the admin raises team size.
// The boss's own kit is likewise a generic stand-in: a 3-flat-damage unblockable AoE that
// auto-fires once the boss's shared hit-streak reaches 3 (the "Cog Anvil Drop" shape), not
// whatever faction special this specific boss actually has assigned.
//
// Wind-up/telegraph moves ARE simulated for real, from whatever the admin has entered in the form
// for THIS boss — they're genuine per-boss config already known at solve time, not a guess.
// Rational play is assumed: the whole party holds any charged special and blocks the telegraphed
// lane instead, exactly as recommended against a real telegraph (see closeRound's own comment on
// the mechanic in cmoonRaidSocket.js).
//
// accuracy is held at 100% (the convention every current boss uses) and baseDamage at 1 (already
// the field's floor) — only attackChancePercent / critChanceFromPercent / critChanceAgainstPercent
// are solved for.
//
// ── Epic-feel mechanics (opt-in via the `epicFeel` param) ─────────────────────────────────────
// The original version of this file modeled NONE of the "epic feel" long-fight escalation
// mechanics (phases/momentum/enrage/ultimate/team-combo/raidDamageBonus) at all — if an admin
// enabled any of them after running auto-balance, the solved attack/crit values were silently
// miscalibrated, since the real fight would escalate beyond what was solved for. `simulateRaidTrial`
// now accepts an optional `epicFeel` bundle (shape: `{ phases, momentum, enrage, ultimate,
// teamCombo, damageBonus }`, each sub-object `{ enabled, ...magnitudes }` matching the
// CMoonEnemyMember column names) and, when passed, actually runs the SAME pure functions the real
// engine uses (detectPhaseBreakpointsCrossed/applyPhaseEscalation/shouldEnrageTrigger/
// applyEnrageEscalation/isUltimateFireRound/shouldTeamComboTrigger/countLandedPartyHits, all
// imported from cmoonEnemyRaid.js) rather than reimplementing/duplicating logic that could drift
// from the real one. `epicFeel` defaults to null (off), so every existing caller that never passes
// it — including every test in tests/cmoonRaidBalance.test.js — gets the exact same RNG draw
// sequence as before this was added.
//
// ── The "group heal" benchmark comp (opt-in via `comp: 'groupHeal'`) ──────────────────────────
// `comp` defaults to 'mixed' (the original paralyze/flat_damage/siphon/raise_attack roster from
// ROLE_TEMPLATES, unchanged). `solveFullAutoBalance` below instead simulates comp 'groupHeal': a
// team of BENCHMARK_TEAM_SIZE players (8) at BENCHMARK_PLAYER_HP hp (27) who ALL picked a
// HEAL_SELF-with-healsAllies-shaped special — this game's real "worst-case sustain, zero
// special-driven boss damage" comp (every special heals the whole party instead of hitting the
// boss; the party still chips away via plain ATTACKs while un-charged, same as any comp) — chosen
// as the single admin-facing calibration target per the feature request ("an inputable, custom
// success rate for a team of 8 players with 27 hp all using group heals"), replacing the old
// "Automate stats for 7hp players" / "Automate stats for 27hp players" two-button, admin-picks-
// team-size design (see solveFullAutoBalance's own comment below) with one button against one
// fixed, deliberately punishing benchmark. `solveForTargetWinRate` itself is unchanged and still
// exported/tested against the original 'mixed' comp — `comp`/`epicFeel` are additive parameters a
// caller must opt into, not a replacement for its existing default behavior.

import {
  detectPhaseBreakpointsCrossed, applyPhaseEscalation, countLandedPartyHits,
  shouldEnrageTrigger, applyEnrageEscalation, isUltimateFireRound, shouldTeamComboTrigger,
} from './cmoonEnemyRaid.js'
import {
  RAID_PHASE_ATTACK_CHANCE_STEP_DEFAULT, RAID_PHASE_BASE_DAMAGE_STEP_DEFAULT,
  RAID_PHASE_STAGGER_ROUNDS_DEFAULT, RAID_PHASE_STAGGER_DAMAGE_BONUS_DEFAULT,
  RAID_MOMENTUM_HITS_TO_CHARGE_DEFAULT, RAID_MOMENTUM_DAMAGE_BONUS_DEFAULT, RAID_MOMENTUM_DURATION_ROUNDS_DEFAULT,
  RAID_ENRAGE_AFTER_ROUNDS_DEFAULT, RAID_ENRAGE_ATTACK_CHANCE_STEP_DEFAULT, RAID_ENRAGE_BASE_DAMAGE_STEP_DEFAULT,
  RAID_ULTIMATE_EVERY_ROUNDS_DEFAULT, RAID_ULTIMATE_BASE_DAMAGE_DEFAULT,
  RAID_TEAM_COMBO_MIN_HITTERS_DEFAULT, RAID_TEAM_COMBO_BONUS_DAMAGE_DEFAULT,
} from './cmoonEnemy.js'

function rand() { return Math.random() }
function randomLane() { return rand() < 0.5 ? 'HIGH' : 'LOW' }

const PARALYZE_ACCURACY = 0.6
const PARALYZE_ROUNDS = 2
const PARALYZE_STREAK_THRESHOLD = 4
const FLAT_DAMAGE_AMOUNT = 7
const FLAT_DAMAGE_STREAK_THRESHOLD = 3
const SIPHON_DAMAGE = 6
const SIPHON_HEAL = 3
const SIPHON_STREAK_THRESHOLD = 3
const RAISE_DURATION_ROUNDS = 3
const RAISE_CRIT_BONUS = 0.25
const RAISE_STREAK_THRESHOLD = 3
const BOSS_AOE_DAMAGE = 3
const BOSS_AOE_STREAK_THRESHOLD = 3
const ROUND_LIMIT = 300

// HEAL_SELF-with-healsAllies-shaped — the 'groupHeal' comp's only role (see this file's header
// comment). 8 (a generous fraction of the benchmark's own 27 playerHp) and a 3-hit-streak charge
// match the shape of every other role's magnitude/charge-speed above, not a special case.
const GROUP_HEAL_AMOUNT = 8
const GROUP_HEAL_STREAK_THRESHOLD = 3

const STREAK_THRESHOLD_BY_ROLE = {
  paralyze: PARALYZE_STREAK_THRESHOLD,
  flat_damage: FLAT_DAMAGE_STREAK_THRESHOLD,
  siphon: SIPHON_STREAK_THRESHOLD,
  raise_attack: RAISE_STREAK_THRESHOLD,
  group_heal: GROUP_HEAL_STREAK_THRESHOLD,
}

// Fixed per-size comps, not a generic generator — explicit so the exact comp at every team size
// (4-8) is easy to read/audit here rather than derived by some splicing rule. Size 4 is byte-for-
// byte the tool's original fixed roster.
const ROLE_TEMPLATES = {
  4: ['paralyze', 'flat_damage', 'flat_damage', 'flat_damage'],
  5: ['paralyze', 'flat_damage', 'flat_damage', 'flat_damage', 'siphon'],
  6: ['paralyze', 'flat_damage', 'flat_damage', 'flat_damage', 'siphon', 'raise_attack'],
  7: ['paralyze', 'flat_damage', 'flat_damage', 'flat_damage', 'flat_damage', 'siphon', 'raise_attack'],
  8: ['paralyze', 'flat_damage', 'flat_damage', 'flat_damage', 'flat_damage', 'flat_damage', 'siphon', 'raise_attack'],
}

// Benchmark comp for solveFullAutoBalance's single calibration target — see this file's header
// comment. Team size is fixed at 8 (not admin-adjustable, unlike the original 'mixed' comp's
// teamSize param), so BENCHMARK_TEAM_SIZE exists purely so solveFullAutoBalance never hardcodes
// the literal `8` in two places that could drift apart.
const BENCHMARK_TEAM_SIZE = 8
const BENCHMARK_PLAYER_HP = 27

// `comp` ('mixed', the default, or 'groupHeal') picks which roster buildRoles returns — see this
// file's header comment for what each represents. 'mixed' is byte-for-byte unchanged from before
// `comp` existed, so every pre-existing caller (which never passes it) is unaffected.
function buildRoles(teamSize, comp = 'mixed') {
  const size = Math.max(4, Math.min(8, Math.round(Number(teamSize)) || 4))
  if (comp === 'groupHeal') return Array(size).fill('group_heal')
  return ROLE_TEMPLATES[size]
}

/**
 * One simulated raid. `windUpMoves`: [{ occurrencePercent, bonusType: 'HEAL_PARTY'|'DAMAGE_ENEMY',
 * bonusAmount }] — each checked independently per round (first match wins), same semantics as the
 * real engine. `teamSize` (4-8, defaults to 4) and `comp` ('mixed' default, or 'groupHeal') pick
 * the roster from buildRoles above. `epicFeel` (see this file's header comment; defaults to null,
 * meaning none of this block runs and every RNG draw matches the pre-epicFeel version exactly) is
 * `{ phases, momentum, enrage, ultimate, teamCombo, damageBonus }`, each sub-object
 * `{ enabled, ...magnitudes }` named exactly like the matching CMoonEnemyMember columns. Returns
 * 'WIN' | 'WIPE' | 'TIMEOUT'.
 */
export function simulateRaidTrial({
  bossHp, attackChancePercent, critChanceFromPercent, critChanceAgainstPercent, playerHp,
  windUpMoves = [], teamSize = 4, comp = 'mixed', epicFeel = null,
}) {
  const critFrom = critChanceFromPercent / 100
  const critAgainst = critChanceAgainstPercent / 100

  const players = buildRoles(teamSize, comp).map(role => ({ hp: playerHp, maxHp: playerHp, streak: 0, charged: false, alive: true, role }))
  let boss = bossHp
  const bossMaxHp = bossHp
  let bossStreak = 0, paralyzedRoundsLeft = 0, partyRaiseRoundsLeft = 0, rounds = 0

  // Mutable boss combat stats — only ever touched when epicFeel is passed (phases/enrage escalate
  // them in place, exactly like the real engine's raid.enemyStats; see the phases/enrage block at
  // the bottom of the loop). Reading attackChance off here every round rather than once outside
  // the loop is what lets an escalation actually take effect mid-fight.
  const enemyStats = { attackChancePercent, baseDamage: 1 }
  const phasesFired = []
  let phaseStaggerTurnsLeft = 0
  let momentumHitsAccumulated = 0
  let momentumTurnsLeft = 0
  let enrageTriggered = false

  while (boss > 0 && players.some(p => p.alive) && rounds < ROUND_LIMIT) {
    rounds++
    const bossHpBeforeRound = boss

    let telegraph = null
    if (paralyzedRoundsLeft === 0 && windUpMoves.length) {
      for (const move of windUpMoves) {
        const chance = Math.max(0, Math.min(100, Number(move.occurrencePercent) || 0))
        if (chance > 0 && rand() * 100 < chance) { telegraph = move; break }
      }
    }
    const isTelegraph = !!telegraph

    const attackChance = enemyStats.attackChancePercent / 100
    let bossAction
    if (paralyzedRoundsLeft > 0) { bossAction = { type: 'PARALYZED' }; paralyzedRoundsLeft-- }
    else if (isTelegraph) bossAction = { type: 'ATTACK', lane: randomLane() }
    else if (rand() < attackChance) bossAction = { type: 'ATTACK', lane: randomLane() }
    else bossAction = { type: 'BLOCK', lane: randomLane() }

    let bossHitSomeone = false
    let paralyzeLandedThisRound = false
    // Permanent (damageBonus) plus whichever of the two round-scoped buffs (phase stagger,
    // momentum) is currently active — mirrors closeRound's own partyAtkBonus sum in
    // cmoonRaidSocket.js exactly, minus the RAISE_ALLY_ATTACK/LOWER_OPPONENT_ATTACK terms this
    // sim already tracks separately via critAgainst/effectiveCritAgainst below. 0 whenever
    // epicFeel is null, so this never changes a no-epicFeel trial's damage numbers.
    const partyAtkBonus = epicFeel
      ? (epicFeel.damageBonus || 0)
        + (phaseStaggerTurnsLeft > 0 ? epicFeel.phases.staggerDamageBonus : 0)
        + (momentumTurnsLeft > 0 ? epicFeel.momentum.damageBonus : 0)
      : 0
    // Same shape as resolveRaidRound's own perParticipant rows — only built/consulted when
    // epicFeel is present (momentum/team-combo below are the only readers).
    const landedThisRound = []

    for (const p of players) {
      if (!p.alive) continue
      const hpPct = p.hp / p.maxHp
      let action
      if (isTelegraph) {
        // Rational play: hold any charged special and block the revealed lane instead.
        action = { type: 'BLOCK', lane: bossAction.lane }
      } else if (p.charged) action = { type: 'SPECIAL' }
      else if (hpPct < 0.4) action = { type: 'BLOCK', lane: randomLane() }
      else action = { type: 'ATTACK', lane: randomLane() }

      if (action.type === 'SPECIAL') {
        p.charged = false
        // Mirrors the real engine's own bank-leftover-past-threshold math (cmoonRaidSocket.js:
        // `p.hitStreak = Math.max(0, p.hitStreak - hitStreakThreshold)`) — without this, streak
        // stays pinned AT threshold after firing (it's capped there just above), so the very next
        // landed hit would re-trigger `p.streak >= threshold` and recharge the special
        // immediately, instead of requiring a fresh run of hits. streak never exceeds threshold
        // here (charged forces a SPECIAL action before any more ATTACKs can accumulate it
        // further), so this always resets to exactly 0.
        p.streak = Math.max(0, p.streak - STREAK_THRESHOLD_BY_ROLE[p.role])
        if (p.role === 'paralyze') {
          if (rand() < PARALYZE_ACCURACY) paralyzeLandedThisRound = true
        } else if (p.role === 'flat_damage') {
          boss -= FLAT_DAMAGE_AMOUNT
        } else if (p.role === 'siphon') {
          boss -= SIPHON_DAMAGE
          p.hp = Math.min(p.maxHp, p.hp + SIPHON_HEAL)
        } else if (p.role === 'raise_attack') {
          // Non-stacking, same as the real RAISE_ALLY_ATTACK effect (see cmoonEnemyRaid.js): a
          // cast while the buff is already active changes nothing — the streak cost above is
          // still paid either way, same as every other role's cast.
          if (partyRaiseRoundsLeft <= 0) partyRaiseRoundsLeft = RAISE_DURATION_ROUNDS
        } else if (p.role === 'group_heal') {
          // HEAL_SELF with healsAllies: true — heals every alive party member, never the boss.
          // This comp's entire reason to exist: zero special-driven boss damage (see this file's
          // header comment), so there is no boss-damage branch here at all, unlike every other role.
          for (const other of players) if (other.alive) other.hp = Math.min(other.maxHp, other.hp + GROUP_HEAL_AMOUNT)
        }
        landedThisRound.push({ enemyHit: false })
        if (bossAction.type === 'ATTACK') {
          const isCrit = rand() < critFrom
          p.hp -= isCrit ? enemyStats.baseDamage * 2 : enemyStats.baseDamage
          bossHitSomeone = true
        }
      } else {
        const pIsAttack = action.type === 'ATTACK'
        let landedOnBoss = false
        if (pIsAttack) {
          const blockedByBoss = bossAction.type === 'BLOCK' && bossAction.lane === action.lane
          if (!blockedByBoss) {
            // While raise_attack's buff is active, every party member's plain attack (not just
            // the caster's) gets the crit-against bonus — a party-wide buff, same as the real
            // RAISE_ALLY_ATTACK effect's "for the whole side" scope.
            const effectiveCritAgainst = partyRaiseRoundsLeft > 0 ? Math.min(1, critAgainst + RAISE_CRIT_BONUS) : critAgainst
            const isCrit = rand() < effectiveCritAgainst
            boss -= (isCrit ? 2 : 1) + partyAtkBonus
            p.streak++
            const threshold = STREAK_THRESHOLD_BY_ROLE[p.role]
            if (p.streak >= threshold) { p.charged = true; p.streak = threshold }
            landedOnBoss = true
          }
        }
        landedThisRound.push({ enemyHit: landedOnBoss })
        if (bossAction.type === 'ATTACK') {
          const blockedByPlayer = action.type === 'BLOCK' && action.lane === bossAction.lane
          if (!blockedByPlayer) {
            const isCrit = rand() < critFrom
            p.hp -= isCrit ? enemyStats.baseDamage * 2 : enemyStats.baseDamage
            bossHitSomeone = true
          }
        }
      }
      if (p.hp <= 0) { p.hp = 0; p.alive = false }
    }

    if (paralyzeLandedThisRound) paralyzedRoundsLeft = PARALYZE_ROUNDS
    // Decays once per round regardless of whether anyone attacked — same "ticks down every round
    // while active" shape paralyzedRoundsLeft already has. Never touched when no player has the
    // raise_attack role (stays 0 forever), so team size 4's original RNG sequence is unaffected.
    if (partyRaiseRoundsLeft > 0) partyRaiseRoundsLeft--

    if (isTelegraph) {
      // Every alive participant blocked the revealed lane above -> the party always "passes" a
      // telegraph round under this rational-play assumption, same as the real engine's own
      // all-alive-participants-blocked-correctly condition.
      if (telegraph.bonusType === 'HEAL_PARTY') {
        const amount = Number(telegraph.bonusAmount) || 0
        for (const p of players) if (p.alive) p.hp = Math.min(p.maxHp, p.hp + amount)
      } else {
        boss -= Number(telegraph.bonusAmount) || 0
      }
      bossStreak = 0
    } else {
      if (bossHitSomeone) bossStreak++ ; else bossStreak = 0
    }
    if (bossStreak >= BOSS_AOE_STREAK_THRESHOLD) {
      for (const p of players) { if (p.alive) { p.hp -= BOSS_AOE_DAMAGE; if (p.hp <= 0) { p.hp = 0; p.alive = false } } }
      bossStreak = 0
    }

    // ── Epic feel — reuses the real engine's own pure functions (cmoonEnemyRaid.js), never a
    // reimplementation, and entirely skipped (zero extra rand() calls, zero state touched) when
    // epicFeel is null — see this function's own doc comment above. Same relative ordering
    // closeRound uses: team-combo/momentum (this round's landed-hit tally) before ultimate/
    // enrage/phases (each a permanent or periodic escalation evaluated at round's end).
    if (epicFeel) {
      if (epicFeel.teamCombo?.enabled && shouldTeamComboTrigger(landedThisRound, epicFeel.teamCombo.minHitters)) {
        boss -= epicFeel.teamCombo.bonusDamage
      }
      let momentumCharged = false
      if (epicFeel.momentum?.enabled) {
        momentumHitsAccumulated += countLandedPartyHits(landedThisRound)
        if (momentumHitsAccumulated >= epicFeel.momentum.hitsToCharge) {
          momentumHitsAccumulated = 0
          momentumTurnsLeft = epicFeel.momentum.durationRounds
          momentumCharged = true
        }
      }
      if (phaseStaggerTurnsLeft > 0) phaseStaggerTurnsLeft--
      if (momentumTurnsLeft > 0 && !momentumCharged) momentumTurnsLeft--

      if (epicFeel.ultimate?.enabled && isUltimateFireRound(rounds, epicFeel.ultimate.everyRounds)) {
        for (const p of players) { if (p.alive) { p.hp -= epicFeel.ultimate.baseDamage; if (p.hp <= 0) { p.hp = 0; p.alive = false } } }
      }
      if (epicFeel.enrage?.enabled && shouldEnrageTrigger(rounds, epicFeel.enrage.afterRounds, enrageTriggered)) {
        applyEnrageEscalation({ enemyStats, raidEnrageAttackChanceStep: epicFeel.enrage.attackChanceStep, raidEnrageBaseDamageStep: epicFeel.enrage.baseDamageStep })
        enrageTriggered = true
      }
      if (epicFeel.phases?.enabled) {
        const crossed = detectPhaseBreakpointsCrossed(bossHpBeforeRound, boss, bossMaxHp, phasesFired)
        for (const bp of crossed) {
          phasesFired.push(bp)
          applyPhaseEscalation({ enemyStats, raidPhaseAttackChanceStep: epicFeel.phases.attackChanceStep, raidPhaseBaseDamageStep: epicFeel.phases.baseDamageStep })
        }
        if (crossed.length) phaseStaggerTurnsLeft = epicFeel.phases.staggerRounds
      }
    }

    if (boss <= 0) return 'WIN'
    if (!players.some(p => p.alive)) return 'WIPE'
  }
  return 'TIMEOUT'
}

export function estimateWinRate(params, trials = 8000) {
  let wins = 0
  for (let i = 0; i < trials; i++) if (simulateRaidTrial(params) === 'WIN') wins++
  return (100 * wins) / trials
}

// Generic single-parameter bisection toward a target win rate. `higherIsHarder`: true when
// raising the lever's value lowers the win rate (attackChance, critFrom); false when raising it
// raises the win rate (critAgainst). Self-corrects toward whichever bound is closer even when the
// target isn't actually reachable within [lo, hi] — the caller checks `converged` to know whether
// to escalate to the next lever.
function searchLever(evalWinRate, lo, hi, target, { tolerance = 1, maxIter = 10, higherIsHarder = true } = {}) {
  let a = lo, b = hi
  let mid = (a + b) / 2
  let wr = evalWinRate(mid)
  for (let i = 0; i < maxIter; i++) {
    if (Math.abs(wr - target) <= tolerance) return { value: mid, winRate: wr, converged: true }
    const tooHard = wr < target // win rate below target -> current value is too punishing
    if (higherIsHarder) {
      if (tooHard) b = mid; else a = mid
    } else {
      if (tooHard) a = mid; else b = mid
    }
    mid = (a + b) / 2
    wr = evalWinRate(mid)
  }
  return { value: mid, winRate: wr, converged: Math.abs(wr - target) <= tolerance }
}

const DEFAULT_CRIT_FROM = 90
const DEFAULT_CRIT_AGAINST = 10

/**
 * Solves for attackChancePercent / critChanceFromPercent / critChanceAgainstPercent such that a
 * `teamSize`-player, all-`playerHp`hp party (the "decent comp" above, from buildRoles) hits
 * ~targetWinRatePercent against `bossHp`. windUpMoves reflects whatever the admin has currently
 * entered for this boss (may be empty). `teamSize` is clamped to 4-8 by buildRoles. `comp`
 * ('mixed' default) and `epicFeel` (null default) are additive — see this file's header comment
 * and simulateRaidTrial's own doc comment; omitting both reproduces this function's exact
 * pre-existing behavior.
 * Returns { attackChancePercent, critChanceFromPercent, critChanceAgainstPercent,
 * attackAccuracyPercent: 100, baseDamage: 1, playerHp, teamSize, achievedWinRatePercent,
 * targetReached }.
 */
export function solveForTargetWinRate({
  bossHp, windUpMoves = [], targetWinRatePercent = 25, playerHp = 7, teamSize = 4,
  comp = 'mixed', epicFeel = null,
  searchTrials = 6000, finalTrials = 30000, tolerancePercent = 1.5,
}) {
  const hp = Math.max(1, Number(bossHp) || 1)
  const moves = Array.isArray(windUpMoves) ? windUpMoves : []

  const evalFor = (attackChancePercent, critChanceFromPercent, critChanceAgainstPercent) => (value, trials = searchTrials) =>
    estimateWinRate({
      bossHp: hp, playerHp, teamSize, comp, epicFeel, windUpMoves: moves,
      attackChancePercent: attackChancePercent === null ? value : attackChancePercent,
      critChanceFromPercent: critChanceFromPercent === null ? value : critChanceFromPercent,
      critChanceAgainstPercent: critChanceAgainstPercent === null ? value : critChanceAgainstPercent,
    }, trials)

  // Step 1: attack chance, holding crit-from/crit-against at the roster's usual defaults.
  let attackChance = 50, critFrom = DEFAULT_CRIT_FROM, critAgainst = DEFAULT_CRIT_AGAINST
  let step1 = searchLever(evalFor(null, critFrom, critAgainst), 10, 95, targetWinRatePercent, { tolerance: tolerancePercent, higherIsHarder: true })
  attackChance = step1.value

  let converged = step1.converged
  if (!converged) {
    // Step 2: crit-from, holding attack chance at wherever step 1 saturated.
    const step2 = searchLever(evalFor(attackChance, null, critAgainst), 10, 95, targetWinRatePercent, { tolerance: tolerancePercent, higherIsHarder: true })
    critFrom = step2.value
    converged = step2.converged
    if (!converged) {
      // Step 3: crit-against (raising it makes the party kill faster -> shorter exposure -> HIGHER
      // win rate, so this lever runs the opposite direction from the first two).
      const step3 = searchLever(evalFor(attackChance, critFrom, null), 5, 90, targetWinRatePercent, { tolerance: tolerancePercent, higherIsHarder: false })
      critAgainst = step3.value
      converged = step3.converged
    }
  }

  const finalWinRate = estimateWinRate({
    bossHp: hp, playerHp, teamSize, comp, epicFeel, windUpMoves: moves,
    attackChancePercent: attackChance, critChanceFromPercent: critFrom, critChanceAgainstPercent: critAgainst,
  }, finalTrials)

  return {
    attackChancePercent: Math.round(attackChance * 10) / 10,
    critChanceFromPercent: Math.round(critFrom * 10) / 10,
    critChanceAgainstPercent: Math.round(critAgainst * 10) / 10,
    attackAccuracyPercent: 100,
    baseDamage: 1,
    // Echoed back (not derived from any solved lever) purely so a caller rendering this result
    // doesn't need to separately remember which HP preset/team size it asked for.
    playerHp,
    teamSize: buildRoles(teamSize, comp).length,
    achievedWinRatePercent: Math.round(finalWinRate * 10) / 10,
    // A little looser than the per-step tolerance: the final check re-samples at higher trial
    // count, so a config that converged during search can still land just outside the per-step
    // band by chance — this is "close enough to report as a real success," not a second search.
    targetReached: Math.abs(finalWinRate - targetWinRatePercent) <= tolerancePercent * 2,
  }
}

// Every epic-feel magnitude here is that mechanic's own CMoonEnemyMember schema default (see
// cmoonEnemy.js) — the same values a brand-new member already starts with before any auto-balance
// runs, not a bespoke HP-scaled formula. raidDamageBonus is left at its default of 0 (off):
// unlike the other five, it has no detect/trigger condition of its own — it's a flat, permanent
// buff to the party the whole fight, with no natural "reasonable magnitude" to infer from an HP
// target the way a periodic/one-time escalation's step size can be, so it stays a manual knob.
function defaultEpicFeelBundle() {
  return {
    phases: {
      enabled: true,
      attackChanceStep: RAID_PHASE_ATTACK_CHANCE_STEP_DEFAULT,
      baseDamageStep: RAID_PHASE_BASE_DAMAGE_STEP_DEFAULT,
      staggerRounds: RAID_PHASE_STAGGER_ROUNDS_DEFAULT,
      staggerDamageBonus: RAID_PHASE_STAGGER_DAMAGE_BONUS_DEFAULT,
    },
    momentum: {
      enabled: true,
      hitsToCharge: RAID_MOMENTUM_HITS_TO_CHARGE_DEFAULT,
      damageBonus: RAID_MOMENTUM_DAMAGE_BONUS_DEFAULT,
      durationRounds: RAID_MOMENTUM_DURATION_ROUNDS_DEFAULT,
    },
    enrage: {
      enabled: true,
      afterRounds: RAID_ENRAGE_AFTER_ROUNDS_DEFAULT,
      attackChanceStep: RAID_ENRAGE_ATTACK_CHANCE_STEP_DEFAULT,
      baseDamageStep: RAID_ENRAGE_BASE_DAMAGE_STEP_DEFAULT,
    },
    ultimate: {
      enabled: true,
      everyRounds: RAID_ULTIMATE_EVERY_ROUNDS_DEFAULT,
      baseDamage: RAID_ULTIMATE_BASE_DAMAGE_DEFAULT,
    },
    teamCombo: {
      enabled: true,
      minHitters: RAID_TEAM_COMBO_MIN_HITTERS_DEFAULT,
      bonusDamage: RAID_TEAM_COMBO_BONUS_DAMAGE_DEFAULT,
    },
    damageBonus: 0,
  }
}

/**
 * The single "Automate difficulty" tool this file's header comment describes — replaces the old
 * per-HP-preset buttons. Solves attack/crit chances AND enables every epic-feel mechanic at its
 * own schema-default magnitude (see defaultEpicFeelBundle above), all calibrated TOGETHER against
 * one fixed, deliberately punishing benchmark: BENCHMARK_TEAM_SIZE (8) players at
 * BENCHMARK_PLAYER_HP (27) hp, every one of them running the 'groupHeal' comp (a special that
 * heals the whole party instead of ever hitting the boss) — the exact comp the feature request
 * named ("a team of 8 players with 27 hp all using group heals"). Only `bossHp` and
 * `targetWinRatePercent` are admin inputs; everything else about the benchmark is fixed so the
 * tool's result is reproducible and comparable across bosses.
 * Returns solveForTargetWinRate's own fields, PLUS the matching CMoonEnemyMember epic-feel column
 * names (raidPhasesEnabled, raidPhaseAttackChanceStep, ... ) so a caller can spread this directly
 * into an admin review form — never auto-saved, same review-before-save convention the old
 * per-HP-preset buttons already used.
 *
 * This benchmark comp's self-sustain (8 heals a round, each undoing a full attack's worth of
 * damage) combined with several escalations firing on fixed round/HP-percent thresholds makes the
 * achieved win rate a genuinely chunky (occasionally non-monotonic in bossHp) function rather than
 * a smooth curve attackChance/critFrom alone produce — the same reason `targetReached` exists:
 * when a given Max HP lands on an awkward step, this honestly reports its best effort rather than
 * lying, and the admin's practical remedy (same as the old tool) is to nudge Max HP and re-run.
 */
export function solveFullAutoBalance({
  bossHp, windUpMoves = [], targetWinRatePercent = 25,
  searchTrials = 6000, finalTrials = 30000, tolerancePercent = 1.5,
}) {
  const epicFeel = defaultEpicFeelBundle()
  const solved = solveForTargetWinRate({
    bossHp, windUpMoves, targetWinRatePercent,
    playerHp: BENCHMARK_PLAYER_HP, teamSize: BENCHMARK_TEAM_SIZE, comp: 'groupHeal', epicFeel,
    searchTrials, finalTrials, tolerancePercent,
  })

  return {
    ...solved,
    raidPhasesEnabled: true,
    raidPhaseAttackChanceStep: epicFeel.phases.attackChanceStep,
    raidPhaseBaseDamageStep: epicFeel.phases.baseDamageStep,
    raidPhaseStaggerRounds: epicFeel.phases.staggerRounds,
    raidPhaseStaggerDamageBonus: epicFeel.phases.staggerDamageBonus,
    raidMomentumEnabled: true,
    raidMomentumHitsToCharge: epicFeel.momentum.hitsToCharge,
    raidMomentumDamageBonus: epicFeel.momentum.damageBonus,
    raidMomentumDurationRounds: epicFeel.momentum.durationRounds,
    raidEnrageEnabled: true,
    raidEnrageAfterRounds: epicFeel.enrage.afterRounds,
    raidEnrageAttackChanceStep: epicFeel.enrage.attackChanceStep,
    raidEnrageBaseDamageStep: epicFeel.enrage.baseDamageStep,
    raidUltimateEnabled: true,
    raidUltimateEveryRounds: epicFeel.ultimate.everyRounds,
    raidUltimateBaseDamage: epicFeel.ultimate.baseDamage,
    raidTeamComboEnabled: true,
    raidTeamComboMinHitters: epicFeel.teamCombo.minHitters,
    raidTeamComboBonusDamage: epicFeel.teamCombo.bonusDamage,
  }
}
