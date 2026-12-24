import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parseMemberBody, parseRewardBody, isValidCritChance, isValidPointsAmount, isValidRank, isValidMinPriorDefeats,
  isValidAttackAccuracyPercent, ATTACK_ACCURACY_PERCENT_MIN, ATTACK_ACCURACY_PERCENT_MAX, ATTACK_ACCURACY_PERCENT_DEFAULT,
  isValidBaseDamage, BASE_DAMAGE_MIN, BASE_DAMAGE_MAX, BASE_DAMAGE_DEFAULT,
  CRIT_CHANCE_MIN, CRIT_CHANCE_MAX, POINTS_REWARD_MIN, POINTS_REWARD_MAX, ENEMY_RANKS, RANK_DEFAULT,
  MIN_PRIOR_DEFEATS_MIN, MIN_PRIOR_DEFEATS_MAX, MIN_PRIOR_DEFEATS_DEFAULT,
  isValidOccurrencePercent, OCCURRENCE_PERCENT_MIN, OCCURRENCE_PERCENT_MAX, OCCURRENCE_PERCENT_DEFAULT,
  filterToHighestRank, pickWeightedEnemy, filterCappedNonRaidCandidates, countRecentSoloStarts, nextSoloSlotAt, resolveMemberSoundPaths,
  MEMBER_SOUND_SLOTS, FACTION_DEFAULT_SOUND_SLOTS,
  parseSpecialAttackBody, isValidSpecialAttackName, isValidSpecialAttackEffectType, isValidSpecialAttackAmount,
  SPECIAL_ATTACK_EFFECT_TYPES, SPECIAL_ATTACK_NAME_MAX_LENGTH, SPECIAL_ATTACK_AMOUNT_MIN, SPECIAL_ATTACK_AMOUNT_MAX, SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_MIN,
  SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_MAX, SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_DEFAULT,
  isValidSpecialAttackReflectPercent, SPECIAL_ATTACK_REFLECT_PERCENT_MIN,
  SPECIAL_ATTACK_REFLECT_PERCENT_MAX, SPECIAL_ATTACK_REFLECT_PERCENT_DEFAULT,
  isValidSpecialAttackSiphonPercent, SPECIAL_ATTACK_SIPHON_PERCENT_MIN,
  SPECIAL_ATTACK_SIPHON_PERCENT_MAX, SPECIAL_ATTACK_SIPHON_PERCENT_DEFAULT,
  isValidSpecialAttackPoisonDurationRounds, SPECIAL_ATTACK_POISON_DURATION_ROUNDS_MIN,
  SPECIAL_ATTACK_POISON_DURATION_ROUNDS_MAX, SPECIAL_ATTACK_POISON_DURATION_ROUNDS_DEFAULT,
  isValidSpecialAttackRequiredHitStreak, SPECIAL_ATTACK_REQUIRED_HIT_STREAK_MIN,
  SPECIAL_ATTACK_REQUIRED_HIT_STREAK_MAX, SPECIAL_ATTACK_REQUIRED_HIT_STREAK_DEFAULT,
  isValidSpecialAttackAccuracyPercent, SPECIAL_ATTACK_ACCURACY_PERCENT_MIN,
  SPECIAL_ATTACK_ACCURACY_PERCENT_MAX, SPECIAL_ATTACK_ACCURACY_PERCENT_DEFAULT,
  parseTauntBody, isValidTauntText, isValidTauntTrigger, TAUNT_TRIGGERS, TAUNT_TEXT_MAX_LENGTH,
  ATTACK_CHANCE_DEFAULT, PITY_THRESHOLD_DEFAULT, FIRST_WIN_BONUS_POINTS_DEFAULT,
  MAX_PARTICIPANTS_DEFAULT, MAX_PARTICIPANTS_MIN, MAX_PARTICIPANTS_MAX,
  RAID_ROUND_LIMIT_DEFAULT, RAID_ROUND_LIMIT_MIN, RAID_ROUND_LIMIT_MAX,
  parseWindUpMoveBody, WIND_UP_OCCURRENCE_PERCENT_DEFAULT, WIND_UP_DIRECTIONS, WIND_UP_BONUS_TYPES,
  RAID_PHASE_ATTACK_CHANCE_STEP_MIN, RAID_PHASE_ATTACK_CHANCE_STEP_MAX, RAID_PHASE_ATTACK_CHANCE_STEP_DEFAULT,
  RAID_PHASE_BASE_DAMAGE_STEP_MIN, RAID_PHASE_BASE_DAMAGE_STEP_MAX, RAID_PHASE_BASE_DAMAGE_STEP_DEFAULT,
  RAID_PHASE_STAGGER_ROUNDS_MIN, RAID_PHASE_STAGGER_ROUNDS_MAX, RAID_PHASE_STAGGER_ROUNDS_DEFAULT,
  RAID_PHASE_STAGGER_DAMAGE_BONUS_MIN, RAID_PHASE_STAGGER_DAMAGE_BONUS_MAX, RAID_PHASE_STAGGER_DAMAGE_BONUS_DEFAULT,
  RAID_MOMENTUM_HITS_TO_CHARGE_MIN, RAID_MOMENTUM_HITS_TO_CHARGE_MAX, RAID_MOMENTUM_HITS_TO_CHARGE_DEFAULT,
  RAID_MOMENTUM_DAMAGE_BONUS_MIN, RAID_MOMENTUM_DAMAGE_BONUS_MAX, RAID_MOMENTUM_DAMAGE_BONUS_DEFAULT,
  RAID_MOMENTUM_DURATION_ROUNDS_MIN, RAID_MOMENTUM_DURATION_ROUNDS_MAX, RAID_MOMENTUM_DURATION_ROUNDS_DEFAULT,
  RAID_ENRAGE_AFTER_ROUNDS_MIN, RAID_ENRAGE_AFTER_ROUNDS_MAX, RAID_ENRAGE_AFTER_ROUNDS_DEFAULT,
  RAID_ENRAGE_ATTACK_CHANCE_STEP_MIN, RAID_ENRAGE_ATTACK_CHANCE_STEP_MAX, RAID_ENRAGE_ATTACK_CHANCE_STEP_DEFAULT,
  RAID_ENRAGE_BASE_DAMAGE_STEP_MIN, RAID_ENRAGE_BASE_DAMAGE_STEP_MAX, RAID_ENRAGE_BASE_DAMAGE_STEP_DEFAULT,
  RAID_ULTIMATE_EVERY_ROUNDS_MIN, RAID_ULTIMATE_EVERY_ROUNDS_MAX, RAID_ULTIMATE_EVERY_ROUNDS_DEFAULT,
  RAID_ULTIMATE_BASE_DAMAGE_MIN, RAID_ULTIMATE_BASE_DAMAGE_MAX, RAID_ULTIMATE_BASE_DAMAGE_DEFAULT,
  RAID_ULTIMATE_TELEGRAPH_ROUNDS_MIN, RAID_ULTIMATE_TELEGRAPH_ROUNDS_MAX, RAID_ULTIMATE_TELEGRAPH_ROUNDS_DEFAULT,
  RAID_TEAM_COMBO_MIN_HITTERS_MIN, RAID_TEAM_COMBO_MIN_HITTERS_MAX, RAID_TEAM_COMBO_MIN_HITTERS_DEFAULT,
  RAID_TEAM_COMBO_BONUS_DAMAGE_MIN, RAID_TEAM_COMBO_BONUS_DAMAGE_MAX, RAID_TEAM_COMBO_BONUS_DAMAGE_DEFAULT,
  RAID_DAMAGE_BONUS_MIN, RAID_DAMAGE_BONUS_MAX, RAID_DAMAGE_BONUS_DEFAULT,
  parseElementShiftBody, isValidElementShiftTrigger, isValidElementShiftValue, ELEMENT_SHIFT_TRIGGERS,
  ELEMENT_SHIFT_ROUND_MIN, ELEMENT_SHIFT_ROUND_MAX, ELEMENT_SHIFT_HP_PERCENT_MIN, ELEMENT_SHIFT_HP_PERCENT_MAX,
  isEnemyMemberLocked,
} from '../server/utils/cmoonEnemy.js'

const baseMemberBody = {
  factionId: 'f1', name: 'Test Enemy', battleMode: 'PER_PLAYER', maxHp: 5, cMoonPointsReward: 10, minPriorDefeats: 0,
  occurrencePercent: OCCURRENCE_PERCENT_DEFAULT,
  isRaidBoss: false, raidAnnouncementText: null, raidOneTime: false, raidCooldownMinutes: 0,
  attackChancePercent: ATTACK_CHANCE_DEFAULT, pityThreshold: PITY_THRESHOLD_DEFAULT, firstWinBonusPoints: FIRST_WIN_BONUS_POINTS_DEFAULT,
  maxParticipants: MAX_PARTICIPANTS_DEFAULT, raidRoundLimit: RAID_ROUND_LIMIT_DEFAULT, windUpEnabled: false,
}

test('isValidRank accepts every declared rank and rejects anything else', () => {
  for (const r of ENEMY_RANKS) assert.equal(isValidRank(r), true)
  assert.equal(isValidRank('BOSS'), false)
  assert.equal(isValidRank(''), false)
  assert.equal(isValidRank(undefined), false)
  assert.equal(isValidRank('goon'), false) // case-sensitive, matches the enum's own casing
})

test('parseMemberBody: rank defaults to GOON on create when omitted', () => {
  const result = parseMemberBody(baseMemberBody, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.rank, RANK_DEFAULT)
})

test('parseMemberBody: accepts an explicit rank', () => {
  const result = parseMemberBody({ ...baseMemberBody, rank: 'UNDERBOSS' }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.rank, 'UNDERBOSS')
})

test('parseMemberBody: rejects an invalid rank', () => {
  assert.equal(parseMemberBody({ ...baseMemberBody, rank: 'BOSS' }, undefined).ok, false)
})

test('parseMemberBody: an update with no rank field in the body keeps the existing rank', () => {
  const existing = { ...baseMemberBody, rank: 'FINAL_BOSS', active: true, sortOrder: 0, critChanceAgainstPercent: 0, critChanceFromPercent: 0, attackAccuracyPercent: 100, baseDamage: 1 }
  const result = parseMemberBody({ name: 'Renamed' }, existing)
  assert.equal(result.ok, true)
  assert.equal(result.data.rank, 'FINAL_BOSS')
})

test('parseMemberBody: rejects a rank change once the member has battle history', () => {
  const existing = { ...baseMemberBody, rank: 'GOON', active: true, sortOrder: 0, critChanceAgainstPercent: 0, critChanceFromPercent: 0, attackAccuracyPercent: 100, baseDamage: 1, hasBattles: true }
  const result = parseMemberBody({ rank: 'FINAL_BOSS' }, existing)
  assert.equal(result.ok, false)
  assert.match(result.message, /rank cannot change/i)
})

test('parseMemberBody: allows a rank change on a member with no battle history yet', () => {
  const existing = { ...baseMemberBody, rank: 'GOON', active: true, sortOrder: 0, critChanceAgainstPercent: 0, critChanceFromPercent: 0, attackAccuracyPercent: 100, baseDamage: 1, hasBattles: false }
  const result = parseMemberBody({ rank: 'FINAL_BOSS' }, existing)
  assert.equal(result.ok, true)
  assert.equal(result.data.rank, 'FINAL_BOSS')
})

test('parseMemberBody: re-saving the SAME rank is allowed even with battle history', () => {
  const existing = { ...baseMemberBody, rank: 'UNDERBOSS', active: true, sortOrder: 0, critChanceAgainstPercent: 0, critChanceFromPercent: 0, attackAccuracyPercent: 100, baseDamage: 1, hasBattles: true }
  const result = parseMemberBody({ rank: 'UNDERBOSS', name: 'Renamed' }, existing)
  assert.equal(result.ok, true)
  assert.equal(result.data.rank, 'UNDERBOSS')
})

test('isValidMinPriorDefeats accepts the full range and rejects outside it', () => {
  assert.equal(isValidMinPriorDefeats(MIN_PRIOR_DEFEATS_MIN), true)
  assert.equal(isValidMinPriorDefeats(MIN_PRIOR_DEFEATS_MAX), true)
  assert.equal(isValidMinPriorDefeats(5), true)
  assert.equal(isValidMinPriorDefeats(-1), false)
  assert.equal(isValidMinPriorDefeats(MIN_PRIOR_DEFEATS_MAX + 1), false)
  assert.equal(isValidMinPriorDefeats(2.5), false)
  assert.equal(isValidMinPriorDefeats(NaN), false)
})

test('parseMemberBody: minPriorDefeats defaults to 0 on create when omitted', () => {
  const result = parseMemberBody(baseMemberBody, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.minPriorDefeats, MIN_PRIOR_DEFEATS_DEFAULT)
})

test('parseMemberBody: accepts an explicit minPriorDefeats', () => {
  const result = parseMemberBody({ ...baseMemberBody, minPriorDefeats: 25 }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.minPriorDefeats, 25)
})

test('parseMemberBody: rejects an out-of-range minPriorDefeats', () => {
  assert.equal(parseMemberBody({ ...baseMemberBody, minPriorDefeats: -1 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, minPriorDefeats: 100001 }, undefined).ok, false)
})

test('parseMemberBody: minPriorDefeats can change freely even with battle history (no lock, unlike rank/battleMode)', () => {
  const existing = { ...baseMemberBody, rank: 'GOON', minPriorDefeats: 3, active: true, sortOrder: 0, critChanceAgainstPercent: 0, critChanceFromPercent: 0, attackAccuracyPercent: 100, baseDamage: 1, hasBattles: true }
  const result = parseMemberBody({ minPriorDefeats: 50 }, existing)
  assert.equal(result.ok, true)
  assert.equal(result.data.minPriorDefeats, 50)
})

test('isValidCritChance accepts the full 0-100 range and rejects outside it', () => {
  assert.equal(isValidCritChance(CRIT_CHANCE_MIN), true)
  assert.equal(isValidCritChance(CRIT_CHANCE_MAX), true)
  assert.equal(isValidCritChance(50), true)
  assert.equal(isValidCritChance(-1), false)
  assert.equal(isValidCritChance(101), false)
  assert.equal(isValidCritChance(50.5), false)
  assert.equal(isValidCritChance(NaN), false)
})

test('parseMemberBody: crit chance fields default to 0 on create when omitted', () => {
  const result = parseMemberBody(baseMemberBody, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.critChanceAgainstPercent, 0)
  assert.equal(result.data.critChanceFromPercent, 0)
})

test('parseMemberBody: accepts explicit crit chance values within range', () => {
  const result = parseMemberBody({ ...baseMemberBody, critChanceAgainstPercent: 25, critChanceFromPercent: 10 }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.critChanceAgainstPercent, 25)
  assert.equal(result.data.critChanceFromPercent, 10)
})

test('parseMemberBody: rejects an out-of-range crit chance', () => {
  assert.equal(parseMemberBody({ ...baseMemberBody, critChanceAgainstPercent: 101 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, critChanceAgainstPercent: -1 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, critChanceFromPercent: 200 }, undefined).ok, false)
})

test('parseMemberBody: an update with no crit chance fields in the body keeps the existing values', () => {
  const existing = { ...baseMemberBody, rank: 'GOON', active: true, sortOrder: 0, critChanceAgainstPercent: 40, critChanceFromPercent: 15, attackAccuracyPercent: 100, baseDamage: 1, hasBattles: false }
  const result = parseMemberBody({}, existing)
  assert.equal(result.ok, true)
  assert.equal(result.data.critChanceAgainstPercent, 40)
  assert.equal(result.data.critChanceFromPercent, 15)
})

// ── attackAccuracyPercent (see CMoonEnemyMember.attackAccuracyPercent's own schema comment) ────
test('isValidAttackAccuracyPercent accepts the full 0-100 range and rejects outside it', () => {
  assert.equal(isValidAttackAccuracyPercent(ATTACK_ACCURACY_PERCENT_MIN), true)
  assert.equal(isValidAttackAccuracyPercent(ATTACK_ACCURACY_PERCENT_MAX), true)
  assert.equal(isValidAttackAccuracyPercent(50), true)
  assert.equal(isValidAttackAccuracyPercent(-1), false)
  assert.equal(isValidAttackAccuracyPercent(101), false)
  assert.equal(isValidAttackAccuracyPercent(50.5), false)
  assert.equal(isValidAttackAccuracyPercent(NaN), false)
})

test('parseMemberBody: attackAccuracyPercent defaults to 100 on create when omitted', () => {
  const result = parseMemberBody(baseMemberBody, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.attackAccuracyPercent, ATTACK_ACCURACY_PERCENT_DEFAULT)
})

test('parseMemberBody: accepts an explicit attackAccuracyPercent within range', () => {
  const result = parseMemberBody({ ...baseMemberBody, attackAccuracyPercent: 65 }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.attackAccuracyPercent, 65)
})

test('parseMemberBody: rejects an out-of-range attackAccuracyPercent', () => {
  assert.equal(parseMemberBody({ ...baseMemberBody, attackAccuracyPercent: 101 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, attackAccuracyPercent: -1 }, undefined).ok, false)
})

test('parseMemberBody: an update with no attackAccuracyPercent field in the body keeps the existing value', () => {
  const existing = { ...baseMemberBody, rank: 'GOON', active: true, sortOrder: 0, critChanceAgainstPercent: 0, critChanceFromPercent: 0, attackAccuracyPercent: 72, baseDamage: 1, hasBattles: false }
  const result = parseMemberBody({}, existing)
  assert.equal(result.ok, true)
  assert.equal(result.data.attackAccuracyPercent, 72)
})

// ── baseDamage (see CMoonEnemyMember.baseDamage's own schema comment) ──────────────────────────
test('isValidBaseDamage accepts the full 1-100 range and rejects outside it', () => {
  assert.equal(isValidBaseDamage(BASE_DAMAGE_MIN), true)
  assert.equal(isValidBaseDamage(BASE_DAMAGE_MAX), true)
  assert.equal(isValidBaseDamage(50), true)
  assert.equal(isValidBaseDamage(0), false)
  assert.equal(isValidBaseDamage(101), false)
  assert.equal(isValidBaseDamage(50.5), false)
  assert.equal(isValidBaseDamage(NaN), false)
})

test('parseMemberBody: baseDamage defaults to 1 on create when omitted', () => {
  const result = parseMemberBody(baseMemberBody, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.baseDamage, BASE_DAMAGE_DEFAULT)
})

test('parseMemberBody: accepts an explicit baseDamage within range', () => {
  const result = parseMemberBody({ ...baseMemberBody, baseDamage: 25 }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.baseDamage, 25)
})

test('parseMemberBody: rejects an out-of-range baseDamage', () => {
  assert.equal(parseMemberBody({ ...baseMemberBody, baseDamage: 101 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, baseDamage: 0 }, undefined).ok, false)
})

test('parseMemberBody: an update with no baseDamage field in the body keeps the existing value', () => {
  const existing = { ...baseMemberBody, rank: 'GOON', active: true, sortOrder: 0, critChanceAgainstPercent: 0, critChanceFromPercent: 0, attackAccuracyPercent: 100, baseDamage: 40, hasBattles: false }
  const result = parseMemberBody({}, existing)
  assert.equal(result.ok, true)
  assert.equal(result.data.baseDamage, 40)
})

test('parseMemberBody: raidOneTime and raidCooldownMinutes default to false/0 on create when omitted', () => {
  const result = parseMemberBody({ ...baseMemberBody, rank: 'FINAL_BOSS', isRaidBoss: true }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.raidOneTime, false)
  assert.equal(result.data.raidCooldownMinutes, 0)
})

test('parseMemberBody: accepts an explicit raidOneTime and raidCooldownMinutes', () => {
  const result = parseMemberBody(
    { ...baseMemberBody, rank: 'FINAL_BOSS', isRaidBoss: true, raidOneTime: true, raidCooldownMinutes: 1440 },
    undefined,
  )
  assert.equal(result.ok, true)
  assert.equal(result.data.raidOneTime, true)
  assert.equal(result.data.raidCooldownMinutes, 1440)
})

test('parseMemberBody: rejects an out-of-range raidCooldownMinutes', () => {
  assert.equal(parseMemberBody({ ...baseMemberBody, rank: 'FINAL_BOSS', isRaidBoss: true, raidCooldownMinutes: -1 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, rank: 'FINAL_BOSS', isRaidBoss: true, raidCooldownMinutes: 43201 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, rank: 'FINAL_BOSS', isRaidBoss: true, raidCooldownMinutes: 1.5 }, undefined).ok, false)
})

test('parseMemberBody: rejects a non-boolean raidOneTime', () => {
  const result = parseMemberBody({ ...baseMemberBody, rank: 'FINAL_BOSS', isRaidBoss: true, raidOneTime: 'yes' }, undefined)
  assert.equal(result.ok, false)
})

test('parseMemberBody: an update with no raid fields in the body keeps the existing raidOneTime/raidCooldownMinutes', () => {
  const existing = {
    ...baseMemberBody, rank: 'FINAL_BOSS', isRaidBoss: true, active: true, sortOrder: 0,
    critChanceAgainstPercent: 0, critChanceFromPercent: 0, attackAccuracyPercent: 100, baseDamage: 1, hasBattles: false,
    raidOneTime: true, raidCooldownMinutes: 720,
  }
  const result = parseMemberBody({}, existing)
  assert.equal(result.ok, true)
  assert.equal(result.data.raidOneTime, true)
  assert.equal(result.data.raidCooldownMinutes, 720)
})

test('isValidPointsAmount accepts the full range and rejects outside it', () => {
  assert.equal(isValidPointsAmount(POINTS_REWARD_MIN), true)
  assert.equal(isValidPointsAmount(POINTS_REWARD_MAX), true)
  assert.equal(isValidPointsAmount(0), false) // min is 1, not 0 — a 0-point reward isn't meaningful
  assert.equal(isValidPointsAmount(POINTS_REWARD_MAX + 1), false)
  assert.equal(isValidPointsAmount(NaN), false)
})

test('parseRewardBody: POINTS reward requires no id field and a valid points amount', () => {
  const result = parseRewardBody({ rewardType: 'POINTS', dropChancePercent: 10, quantity: 500 })
  assert.equal(result.ok, true)
  assert.equal(result.data.rewardType, 'POINTS')
  assert.equal(result.data.quantity, 500)
  assert.equal(result.data.ctoonId, null)
  assert.equal(result.data.avatarId, null)
  assert.equal(result.data.backgroundId, null)
})

test('parseRewardBody: POINTS reward rejects a missing/invalid quantity', () => {
  assert.equal(parseRewardBody({ rewardType: 'POINTS', dropChancePercent: 10 }).ok, false)
  assert.equal(parseRewardBody({ rewardType: 'POINTS', dropChancePercent: 10, quantity: 0 }).ok, false)
  assert.equal(parseRewardBody({ rewardType: 'POINTS', dropChancePercent: 10, quantity: 5001 }).ok, false)
})

test('parseRewardBody: POINTS reward rejects setting any id field', () => {
  const result = parseRewardBody({ rewardType: 'POINTS', dropChancePercent: 10, quantity: 100, ctoonId: 'c1' })
  assert.equal(result.ok, false)
})

test('parseRewardBody: CTOON/AVATAR/BACKGROUND reward types are unaffected by the POINTS addition', () => {
  assert.equal(parseRewardBody({ rewardType: 'CTOON', ctoonId: 'c1', dropChancePercent: 10, quantity: 2 }).ok, true)
  assert.equal(parseRewardBody({ rewardType: 'AVATAR', avatarId: 'a1', dropChancePercent: 10 }).ok, true)
  assert.equal(parseRewardBody({ rewardType: 'BACKGROUND', backgroundId: 'b1', dropChancePercent: 10 }).ok, true)
})

test('parseRewardBody: rejects an unknown reward type', () => {
  assert.equal(parseRewardBody({ rewardType: 'GOLD', dropChancePercent: 10, quantity: 100 }).ok, false)
})

// ── occurrencePercent ────────────────────────────────────────────────────

test('isValidOccurrencePercent accepts the full range and rejects outside it', () => {
  assert.equal(isValidOccurrencePercent(OCCURRENCE_PERCENT_MIN), true)
  assert.equal(isValidOccurrencePercent(OCCURRENCE_PERCENT_MAX), true)
  assert.equal(isValidOccurrencePercent(OCCURRENCE_PERCENT_MIN - 1), false)
  assert.equal(isValidOccurrencePercent(OCCURRENCE_PERCENT_MAX + 1), false)
  assert.equal(isValidOccurrencePercent(0), false) // 0 would zero out a candidate's own chance entirely
  assert.equal(isValidOccurrencePercent(50.5), false)
  assert.equal(isValidOccurrencePercent('50'), false)
})

test('parseMemberBody: occurrencePercent defaults to OCCURRENCE_PERCENT_DEFAULT on create when omitted', () => {
  const result = parseMemberBody(baseMemberBody, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.occurrencePercent, OCCURRENCE_PERCENT_DEFAULT)
})

test('parseMemberBody: accepts an explicit occurrencePercent', () => {
  const result = parseMemberBody({ ...baseMemberBody, occurrencePercent: 90 }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.occurrencePercent, 90)
})

test('parseMemberBody: rejects an out-of-range occurrencePercent', () => {
  assert.equal(parseMemberBody({ ...baseMemberBody, occurrencePercent: 0 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, occurrencePercent: 101 }, undefined).ok, false)
})

test('parseMemberBody: an update with no occurrencePercent field in the body keeps the existing value', () => {
  const existing = {
    ...baseMemberBody, id: 'm1', rank: 'GOON', active: true, sortOrder: 0,
    critChanceAgainstPercent: 0, critChanceFromPercent: 0, attackAccuracyPercent: 100, baseDamage: 1, occurrencePercent: 15, hasBattles: false,
  }
  const result = parseMemberBody({}, existing)
  assert.equal(result.ok, true)
  assert.equal(result.data.occurrencePercent, 15)
})

// ── filterToHighestRank ──────────────────────────────────────────────────

test('filterToHighestRank: off (false) returns the list unchanged', () => {
  const candidates = [{ rank: 'GOON' }, { rank: 'FINAL_BOSS' }]
  assert.deepEqual(filterToHighestRank(candidates, false), candidates)
})

test('filterToHighestRank: on narrows to only the highest rank actually present', () => {
  const goon = { id: 1, rank: 'GOON' }
  const underboss = { id: 2, rank: 'UNDERBOSS' }
  const enforcer = { id: 3, rank: 'ENFORCER' }
  const result = filterToHighestRank([goon, underboss, enforcer], true)
  assert.deepEqual(result, [underboss])
})

test('filterToHighestRank: on with every candidate at the same rank keeps them all', () => {
  const a = { id: 1, rank: 'GOON' }
  const b = { id: 2, rank: 'GOON' }
  assert.deepEqual(filterToHighestRank([a, b], true), [a, b])
})

test('filterToHighestRank: an empty list is returned unchanged either way', () => {
  assert.deepEqual(filterToHighestRank([], true), [])
  assert.deepEqual(filterToHighestRank([], false), [])
})

// ── pickWeightedEnemy ────────────────────────────────────────────────────

test('pickWeightedEnemy: returns null for an empty list', () => {
  assert.equal(pickWeightedEnemy([]), null)
})

test('pickWeightedEnemy: a single candidate is always picked regardless of its weight', () => {
  const only = { id: 1, occurrencePercent: 1 }
  for (let i = 0; i < 5; i++) assert.equal(pickWeightedEnemy([only]), only)
})

test('pickWeightedEnemy: a 0-weight roll picks the first candidate, a near-total roll picks the last', () => {
  const low = { id: 'low', occurrencePercent: 10 }
  const high = { id: 'high', occurrencePercent: 90 }
  const realRandom = Math.random
  try {
    Math.random = () => 0 // roll = 0 * 100 = 0 -> falls in low's [0, 10) slice
    assert.equal(pickWeightedEnemy([low, high]), low)
    Math.random = () => 0.999999 // roll ~= 99.9999 -> falls in high's [10, 100) slice
    assert.equal(pickWeightedEnemy([low, high]), high)
  } finally {
    Math.random = realRandom
  }
})

test('pickWeightedEnemy: a missing or invalid weight is clamped to the minimum, never treated as 0', () => {
  const broken = { id: 'broken', occurrencePercent: undefined }
  const realRandom = Math.random
  try {
    Math.random = () => 0 // the only candidate, should still be reachable despite the bad weight
    assert.equal(pickWeightedEnemy([broken]), broken)
  } finally {
    Math.random = realRandom
  }
})

test('pickWeightedEnemy: heavily favors a much higher weight over many rolls (statistical sanity check)', () => {
  const low = { id: 'low', occurrencePercent: 1 }
  const high = { id: 'high', occurrencePercent: 99 }
  let highCount = 0
  const trials = 2000
  for (let i = 0; i < trials; i++) {
    if (pickWeightedEnemy([low, high]) === high) highCount++
  }
  // Expected ~99%; a wide tolerance band keeps this non-flaky while still catching a broken roll
  // (e.g. a regression back to uniform random, which would land this near 50%).
  assert.ok(highCount > trials * 0.9, `expected 'high' to win the vast majority of rolls, got ${highCount}/${trials}`)
})

// ── filterCappedNonRaidCandidates ─────────────────────────────────────────

test('filterCappedNonRaidCandidates: cap of 0 (disabled) returns the list unchanged regardless of recent count', () => {
  const candidates = [{ id: 'a', isRaidBoss: false }, { id: 'b', isRaidBoss: true }]
  assert.deepEqual(filterCappedNonRaidCandidates(candidates, 999, 0), candidates)
})

test('filterCappedNonRaidCandidates: a negative cap is treated the same as 0 (disabled)', () => {
  const candidates = [{ id: 'a', isRaidBoss: false }]
  assert.deepEqual(filterCappedNonRaidCandidates(candidates, 999, -1), candidates)
})

test('filterCappedNonRaidCandidates: under the cap returns the list unchanged', () => {
  const candidates = [{ id: 'a', isRaidBoss: false }, { id: 'b', isRaidBoss: true }]
  assert.deepEqual(filterCappedNonRaidCandidates(candidates, 3, 4), candidates)
})

test('filterCappedNonRaidCandidates: at or above the cap narrows to raid bosses only', () => {
  const nonRaid = { id: 'a', isRaidBoss: false }
  const raid = { id: 'b', isRaidBoss: true }
  assert.deepEqual(filterCappedNonRaidCandidates([nonRaid, raid], 4, 4), [raid])
  assert.deepEqual(filterCappedNonRaidCandidates([nonRaid, raid], 5, 4), [raid])
})

test('filterCappedNonRaidCandidates: capped out with no raid boss candidates empties the list', () => {
  const nonRaid = { id: 'a', isRaidBoss: false }
  assert.deepEqual(filterCappedNonRaidCandidates([nonRaid], 4, 4), [])
})

// ── resolveMemberSoundPaths ──────────────────────────────────────────────

test('resolveMemberSoundPaths: MEMBER_SOUND_SLOTS and FACTION_DEFAULT_SOUND_SLOTS stay index-aligned', () => {
  assert.equal(MEMBER_SOUND_SLOTS.length, FACTION_DEFAULT_SOUND_SLOTS.length)
})

test("resolveMemberSoundPaths: a member's own sound always wins over the faction default", () => {
  const member = { appearSoundPath: '/member-appear.mp3' }
  const faction = { defaultAppearSoundPath: '/faction-appear.mp3' }
  assert.equal(resolveMemberSoundPaths(member, faction).appearSoundPath, '/member-appear.mp3')
})

test('resolveMemberSoundPaths: falls back to the faction default when the member has none', () => {
  const member = { appearSoundPath: null }
  const faction = { defaultAppearSoundPath: '/faction-appear.mp3' }
  assert.equal(resolveMemberSoundPaths(member, faction).appearSoundPath, '/faction-appear.mp3')
})

test('resolveMemberSoundPaths: null when neither the member nor its faction has one', () => {
  const member = { appearSoundPath: null }
  assert.equal(resolveMemberSoundPaths(member, null).appearSoundPath, null)
  assert.equal(resolveMemberSoundPaths(member, undefined).appearSoundPath, null)
})

test('resolveMemberSoundPaths: resolves all six slots independently', () => {
  const member = { appearSoundPath: 'm-appear', damageTakenSoundPath: null, victorySoundPath: null }
  const faction = { defaultDamageTakenSoundPath: 'f-damage-taken', defaultVictorySoundPath: 'f-victory' }
  const resolved = resolveMemberSoundPaths(member, faction)
  assert.equal(resolved.appearSoundPath, 'm-appear')
  assert.equal(resolved.damageTakenSoundPath, 'f-damage-taken')
  assert.equal(resolved.damageAvoidedSoundPath, null)
  assert.equal(resolved.attackingSoundPath, null)
  assert.equal(resolved.victorySoundPath, 'f-victory')
  assert.equal(resolved.defeatSoundPath, null)
})

// ── Special attacks (CMoonSpecialAttack) ────────────────────────────────────────────────────
const baseSpecialAttackBody = { name: 'Toxic Bite', description: null, effectType: 'DAMAGE_OPPONENT', amount: 10 }

test('isValidSpecialAttackName: non-empty up to the max length, rejects blank/too-long/non-string', () => {
  assert.equal(isValidSpecialAttackName('Toxic Bite'), true)
  assert.equal(isValidSpecialAttackName('x'.repeat(SPECIAL_ATTACK_NAME_MAX_LENGTH)), true)
  assert.equal(isValidSpecialAttackName('x'.repeat(SPECIAL_ATTACK_NAME_MAX_LENGTH + 1)), false)
  assert.equal(isValidSpecialAttackName(''), false)
  assert.equal(isValidSpecialAttackName('   '), false)
  assert.equal(isValidSpecialAttackName(null), false)
  assert.equal(isValidSpecialAttackName(123), false)
})

test('isValidSpecialAttackEffectType accepts every declared type and rejects anything else', () => {
  for (const t of SPECIAL_ATTACK_EFFECT_TYPES) assert.equal(isValidSpecialAttackEffectType(t), true)
  assert.equal(isValidSpecialAttackEffectType('DAMAGE_SELF'), false)
  assert.equal(isValidSpecialAttackEffectType(''), false)
  assert.equal(isValidSpecialAttackEffectType(null), false)
})

test('isValidSpecialAttackAmount: whole numbers within [MIN, MAX], rejects out-of-range/fractional/non-numeric', () => {
  assert.equal(isValidSpecialAttackAmount(SPECIAL_ATTACK_AMOUNT_MIN), true)
  assert.equal(isValidSpecialAttackAmount(SPECIAL_ATTACK_AMOUNT_MAX), true)
  assert.equal(isValidSpecialAttackAmount(SPECIAL_ATTACK_AMOUNT_MIN - 1), false)
  assert.equal(isValidSpecialAttackAmount(SPECIAL_ATTACK_AMOUNT_MAX + 1), false)
  assert.equal(isValidSpecialAttackAmount(5.5), false)
  assert.equal(isValidSpecialAttackAmount(NaN), false)
  assert.equal(isValidSpecialAttackAmount(undefined), false)
})

test('parseSpecialAttackBody: a valid create body parses with trimmed name and the given fields', () => {
  const result = parseSpecialAttackBody({ ...baseSpecialAttackBody, name: '  Toxic Bite  ' })
  assert.equal(result.ok, true)
  assert.deepEqual(result.data, {
    name: 'Toxic Bite', description: null, effectType: 'DAMAGE_OPPONENT', amount: 10,
    healsAllies: false, playerChoice: false, pvpEligible: true, raiseDurationRounds: SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_DEFAULT,
    reflectPercent: SPECIAL_ATTACK_REFLECT_PERCENT_DEFAULT, siphonPercent: SPECIAL_ATTACK_SIPHON_PERCENT_DEFAULT,
    poisonDurationRounds: SPECIAL_ATTACK_POISON_DURATION_ROUNDS_DEFAULT, cleanseAlsoHeals: false,
    requiredHitStreak: SPECIAL_ATTACK_REQUIRED_HIT_STREAK_DEFAULT, accuracyPercent: SPECIAL_ATTACK_ACCURACY_PERCENT_DEFAULT,
  })
})

test('parseSpecialAttackBody: rejects a missing/blank name', () => {
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, name: '' }).ok, false)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, name: undefined }).ok, false)
})

test('parseSpecialAttackBody: rejects an invalid effectType or amount', () => {
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'NOT_REAL' }).ok, false)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, amount: 0 }).ok, false)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, amount: 1000 }).ok, false)
})

test('parseSpecialAttackBody: a blank/null description normalizes to null, a real one is trimmed', () => {
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, description: '' }).data.description, null)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, description: null }).data.description, null)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, description: '  A nasty bite.  ' }).data.description, 'A nasty bite.')
})

test('parseSpecialAttackBody: on update, an omitted field falls back to the existing row, not a bare default', () => {
  const existing = {
    name: 'Old Name', description: 'Old desc', effectType: 'HEAL_SELF', amount: 7,
    healsAllies: true, playerChoice: true, pvpEligible: true, raiseDurationRounds: SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_DEFAULT,
    reflectPercent: SPECIAL_ATTACK_REFLECT_PERCENT_DEFAULT, siphonPercent: SPECIAL_ATTACK_SIPHON_PERCENT_DEFAULT,
    poisonDurationRounds: SPECIAL_ATTACK_POISON_DURATION_ROUNDS_DEFAULT, cleanseAlsoHeals: false,
    requiredHitStreak: 5, accuracyPercent: 80,
  }
  const result = parseSpecialAttackBody({ amount: 20 }, existing)
  assert.equal(result.ok, true)
  assert.deepEqual(result.data, {
    name: 'Old Name', description: 'Old desc', effectType: 'HEAL_SELF', amount: 20,
    healsAllies: true, playerChoice: true, pvpEligible: true, raiseDurationRounds: SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_DEFAULT,
    reflectPercent: SPECIAL_ATTACK_REFLECT_PERCENT_DEFAULT, siphonPercent: SPECIAL_ATTACK_SIPHON_PERCENT_DEFAULT,
    poisonDurationRounds: SPECIAL_ATTACK_POISON_DURATION_ROUNDS_DEFAULT, cleanseAlsoHeals: false,
    requiredHitStreak: 5, accuracyPercent: 80,
  })
})

test('parseSpecialAttackBody: pvpEligible defaults true on create, is settable to false, and rejects non-booleans', () => {
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody }).data.pvpEligible, true)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, pvpEligible: false }).data.pvpEligible, false)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, pvpEligible: 'nope' }).ok, false)
  // On update, an omitted pvpEligible falls back to the existing row, same as every other field.
  const existing = {
    name: 'Old Name', description: 'Old desc', effectType: 'HEAL_SELF', amount: 7,
    healsAllies: true, playerChoice: true, pvpEligible: false, raiseDurationRounds: SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_DEFAULT,
    reflectPercent: SPECIAL_ATTACK_REFLECT_PERCENT_DEFAULT, siphonPercent: SPECIAL_ATTACK_SIPHON_PERCENT_DEFAULT,
    poisonDurationRounds: SPECIAL_ATTACK_POISON_DURATION_ROUNDS_DEFAULT, cleanseAlsoHeals: false,
    requiredHitStreak: 5, accuracyPercent: 80,
  }
  assert.equal(parseSpecialAttackBody({}, existing).data.pvpEligible, false)
})

// ── raiseDurationRounds (RAISE_ALLY_ATTACK's own non-stacking duration, see its schema comment) ──

test('parseSpecialAttackBody: raiseDurationRounds defaults to the DEFAULT constant on create when omitted', () => {
  const result = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'RAISE_ALLY_ATTACK' })
  assert.equal(result.ok, true)
  assert.equal(result.data.raiseDurationRounds, SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_DEFAULT)
})

test('parseSpecialAttackBody: accepts the full raiseDurationRounds range and rejects outside it, only for RAISE_ALLY_ATTACK', () => {
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'RAISE_ALLY_ATTACK', raiseDurationRounds: SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_MIN }).ok, true)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'RAISE_ALLY_ATTACK', raiseDurationRounds: SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_MAX }).ok, true)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'RAISE_ALLY_ATTACK', raiseDurationRounds: SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_MIN - 1 }).ok, false)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'RAISE_ALLY_ATTACK', raiseDurationRounds: SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_MAX + 1 }).ok, false)
  // An out-of-range value is only rejected for RAISE_ALLY_ATTACK — for any other effectType it's
  // silently normalized to the default rather than validated, same stance healsAllies/HEAL_SELF
  // takes (see that field's own test below).
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'DAMAGE_OPPONENT', raiseDurationRounds: 9999 }).ok, true)
})

test('parseSpecialAttackBody: raiseDurationRounds is only ever stored when effectType is RAISE_ALLY_ATTACK', () => {
  const result = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'DAMAGE_OPPONENT', raiseDurationRounds: 250 })
  assert.equal(result.ok, true)
  assert.equal(result.data.raiseDurationRounds, SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_DEFAULT)

  const raiseResult = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'RAISE_ALLY_ATTACK', raiseDurationRounds: 250 })
  assert.equal(raiseResult.ok, true)
  assert.equal(raiseResult.data.raiseDurationRounds, 250)
})

test('parseSpecialAttackBody: healsAllies is only ever stored true when effectType is HEAL_SELF, SIPHON_HEALTH, CLEANSE_SELF, or REVIVE_ALLY', () => {
  // A truthy healsAllies sent alongside any other effectType is silently normalized to false —
  // see that field's own schema comment on why this is never trusted to the client/admin UI alone.
  const result = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'DAMAGE_OPPONENT', healsAllies: true })
  assert.equal(result.ok, true)
  assert.equal(result.data.healsAllies, false)

  const healResult = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'HEAL_SELF', healsAllies: true })
  assert.equal(healResult.ok, true)
  assert.equal(healResult.data.healsAllies, true)

  const siphonResult = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'SIPHON_HEALTH', healsAllies: true })
  assert.equal(siphonResult.ok, true)
  assert.equal(siphonResult.data.healsAllies, true)

  // REVIVE_ALLY reuses this same field as "revive one random knocked-out ally (off) vs. every
  // knocked-out ally (on)" — see CMoonSpecialAttackEffectType.REVIVE_ALLY's own schema comment.
  const reviveResult = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'REVIVE_ALLY', healsAllies: true })
  assert.equal(reviveResult.ok, true)
  assert.equal(reviveResult.data.healsAllies, true)
})

test('parseSpecialAttackBody: an omitted healsAllies defaults to false on create', () => {
  const result = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'HEAL_SELF' })
  assert.equal(result.ok, true)
  assert.equal(result.data.healsAllies, false)
})

// ── reflectPercent (REFLECT_DAMAGE's own reflect scale, see its schema comment) ──────────────

test('parseSpecialAttackBody: reflectPercent defaults to the DEFAULT constant on create when omitted', () => {
  const result = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'REFLECT_DAMAGE' })
  assert.equal(result.ok, true)
  assert.equal(result.data.reflectPercent, SPECIAL_ATTACK_REFLECT_PERCENT_DEFAULT)
})

test('parseSpecialAttackBody: accepts the full reflectPercent range (1-500) and rejects outside it, only for REFLECT_DAMAGE', () => {
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'REFLECT_DAMAGE', reflectPercent: SPECIAL_ATTACK_REFLECT_PERCENT_MIN }).ok, true)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'REFLECT_DAMAGE', reflectPercent: SPECIAL_ATTACK_REFLECT_PERCENT_MAX }).ok, true)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'REFLECT_DAMAGE', reflectPercent: SPECIAL_ATTACK_REFLECT_PERCENT_MIN - 1 }).ok, false)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'REFLECT_DAMAGE', reflectPercent: SPECIAL_ATTACK_REFLECT_PERCENT_MAX + 1 }).ok, false)
  // An out-of-range value is only rejected for REFLECT_DAMAGE — for any other effectType it's
  // silently normalized to the default rather than validated, same stance raiseDurationRounds takes.
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'DAMAGE_OPPONENT', reflectPercent: 9999 }).ok, true)
})

test('parseSpecialAttackBody: reflectPercent is only ever stored when effectType is REFLECT_DAMAGE', () => {
  const result = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'DAMAGE_OPPONENT', reflectPercent: 250 })
  assert.equal(result.ok, true)
  assert.equal(result.data.reflectPercent, SPECIAL_ATTACK_REFLECT_PERCENT_DEFAULT)

  const reflectResult = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'REFLECT_DAMAGE', reflectPercent: 250 })
  assert.equal(reflectResult.ok, true)
  assert.equal(reflectResult.data.reflectPercent, 250)
})

// ── siphonPercent (SIPHON_HEALTH's own heal-conversion scale, see its schema comment) ─────────

test('parseSpecialAttackBody: siphonPercent defaults to the DEFAULT constant on create when omitted', () => {
  const result = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'SIPHON_HEALTH' })
  assert.equal(result.ok, true)
  assert.equal(result.data.siphonPercent, SPECIAL_ATTACK_SIPHON_PERCENT_DEFAULT)
})

test('parseSpecialAttackBody: accepts the full siphonPercent range (1-100) and rejects outside it, only for SIPHON_HEALTH', () => {
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'SIPHON_HEALTH', siphonPercent: SPECIAL_ATTACK_SIPHON_PERCENT_MIN }).ok, true)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'SIPHON_HEALTH', siphonPercent: SPECIAL_ATTACK_SIPHON_PERCENT_MAX }).ok, true)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'SIPHON_HEALTH', siphonPercent: SPECIAL_ATTACK_SIPHON_PERCENT_MIN - 1 }).ok, false)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'SIPHON_HEALTH', siphonPercent: SPECIAL_ATTACK_SIPHON_PERCENT_MAX + 1 }).ok, false)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'DAMAGE_OPPONENT', siphonPercent: 9999 }).ok, true)
})

test('parseSpecialAttackBody: siphonPercent is only ever stored when effectType is SIPHON_HEALTH', () => {
  const result = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'DAMAGE_OPPONENT', siphonPercent: 75 })
  assert.equal(result.ok, true)
  assert.equal(result.data.siphonPercent, SPECIAL_ATTACK_SIPHON_PERCENT_DEFAULT)

  const siphonResult = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'SIPHON_HEALTH', siphonPercent: 75 })
  assert.equal(siphonResult.ok, true)
  assert.equal(siphonResult.data.siphonPercent, 75)
})

// ── poisonDurationRounds (POISON_OPPONENT's own tick count) ────────────────────────────────────
test('parseSpecialAttackBody: poisonDurationRounds defaults to the DEFAULT constant on create when omitted', () => {
  const result = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'POISON_OPPONENT' })
  assert.equal(result.ok, true)
  assert.equal(result.data.poisonDurationRounds, SPECIAL_ATTACK_POISON_DURATION_ROUNDS_DEFAULT)
})

test('parseSpecialAttackBody: accepts the full poisonDurationRounds range (1-20) and rejects outside it, only for POISON_OPPONENT', () => {
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'POISON_OPPONENT', poisonDurationRounds: SPECIAL_ATTACK_POISON_DURATION_ROUNDS_MIN }).ok, true)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'POISON_OPPONENT', poisonDurationRounds: SPECIAL_ATTACK_POISON_DURATION_ROUNDS_MAX }).ok, true)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'POISON_OPPONENT', poisonDurationRounds: SPECIAL_ATTACK_POISON_DURATION_ROUNDS_MIN - 1 }).ok, false)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'POISON_OPPONENT', poisonDurationRounds: SPECIAL_ATTACK_POISON_DURATION_ROUNDS_MAX + 1 }).ok, false)
  // Out of range but ignored for an unrelated effectType -- never rejected.
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'DAMAGE_OPPONENT', poisonDurationRounds: 9999 }).ok, true)
})

test('parseSpecialAttackBody: poisonDurationRounds is only ever stored when effectType is POISON_OPPONENT', () => {
  const result = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'DAMAGE_OPPONENT', poisonDurationRounds: 15 })
  assert.equal(result.data.poisonDurationRounds, SPECIAL_ATTACK_POISON_DURATION_ROUNDS_DEFAULT)

  const poisonResult = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'POISON_OPPONENT', poisonDurationRounds: 15 })
  assert.equal(poisonResult.data.poisonDurationRounds, 15)
})

// ── cleanseAlsoHeals (CLEANSE_SELF's optional HP top-up) ────────────────────────────────────────
test('parseSpecialAttackBody: cleanseAlsoHeals is only ever stored true when effectType is CLEANSE_SELF', () => {
  const result = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'DAMAGE_OPPONENT', cleanseAlsoHeals: true })
  assert.equal(result.data.cleanseAlsoHeals, false)

  const cleanseResult = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'CLEANSE_SELF', cleanseAlsoHeals: true })
  assert.equal(cleanseResult.data.cleanseAlsoHeals, true)
})

// ── healsAllies now also applies to CLEANSE_SELF (self-vs-party poison cure) ────────────────────
test('parseSpecialAttackBody: healsAllies is also storable for CLEANSE_SELF', () => {
  const result = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'CLEANSE_SELF', healsAllies: true })
  assert.equal(result.ok, true)
  assert.equal(result.data.healsAllies, true)
})

// ── requiredHitStreak/accuracyPercent (apply to EVERY effectType, unlike every field above) ────
test('parseSpecialAttackBody: requiredHitStreak defaults to the DEFAULT constant and validates its full range for ANY effectType', () => {
  const result = parseSpecialAttackBody({ ...baseSpecialAttackBody })
  assert.equal(result.data.requiredHitStreak, SPECIAL_ATTACK_REQUIRED_HIT_STREAK_DEFAULT)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, requiredHitStreak: SPECIAL_ATTACK_REQUIRED_HIT_STREAK_MIN }).ok, true)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, requiredHitStreak: SPECIAL_ATTACK_REQUIRED_HIT_STREAK_MAX }).ok, true)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, requiredHitStreak: SPECIAL_ATTACK_REQUIRED_HIT_STREAK_MIN - 1 }).ok, false)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, requiredHitStreak: SPECIAL_ATTACK_REQUIRED_HIT_STREAK_MAX + 1 }).ok, false)
})

test('parseSpecialAttackBody: accuracyPercent defaults to the DEFAULT constant and validates its full range for ANY effectType', () => {
  const result = parseSpecialAttackBody({ ...baseSpecialAttackBody })
  assert.equal(result.data.accuracyPercent, SPECIAL_ATTACK_ACCURACY_PERCENT_DEFAULT)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, accuracyPercent: SPECIAL_ATTACK_ACCURACY_PERCENT_MIN }).ok, true)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, accuracyPercent: SPECIAL_ATTACK_ACCURACY_PERCENT_MAX }).ok, true)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, accuracyPercent: SPECIAL_ATTACK_ACCURACY_PERCENT_MIN - 1 }).ok, false)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, accuracyPercent: SPECIAL_ATTACK_ACCURACY_PERCENT_MAX + 1 }).ok, false)
})

// ── CATCH_ATTEMPT ("Throw Pokeball") — amount and accuracyPercent are both ignored/forced, since
// there's exactly ONE success roll for this ability (the target member's own catchRatePercent,
// rolled elsewhere via rollCatchAttempt) ───────────────────────────────────────────────────────
test('parseSpecialAttackBody: CATCH_ATTEMPT is a valid effectType and ignores amount entirely', () => {
  const result = parseSpecialAttackBody({ name: 'Throw Pokeball', description: null, effectType: 'CATCH_ATTEMPT' }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.effectType, 'CATCH_ATTEMPT')
  // amount is normally required (1-999) and this body omits it entirely — CATCH_ATTEMPT must not
  // reject that the way every other effectType would.
  assert.equal(typeof result.data.amount, 'number')
})

test('parseSpecialAttackBody: CATCH_ATTEMPT forces accuracyPercent to 100 regardless of what was submitted', () => {
  const result = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'CATCH_ATTEMPT', accuracyPercent: 1 }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.accuracyPercent, 100)
})

test('parseSpecialAttackBody: switching a stored CATCH_ATTEMPT attack to another effectType re-validates amount normally', () => {
  const existing = {
    ...baseSpecialAttackBody, effectType: 'CATCH_ATTEMPT', amount: 1, accuracyPercent: 100,
    requiredHitStreak: SPECIAL_ATTACK_REQUIRED_HIT_STREAK_DEFAULT,
  }
  const result = parseSpecialAttackBody({ effectType: 'DAMAGE_OPPONENT' }, existing)
  // existing.amount (1) satisfies SPECIAL_ATTACK_AMOUNT_MIN — the point is amount IS validated
  // once the effectType is no longer CATCH_ATTEMPT, not that this particular value happens to pass.
  assert.equal(result.ok, true)
  assert.equal(result.data.amount, 1)
})

// ── TAUNT — amount is ignored/forced (no magnitude to a redirect), but UNLIKE CATCH_ATTEMPT its
// accuracyPercent stays fully real: a taunt that misses protects nobody ─────────────────────────
test('parseSpecialAttackBody: TAUNT is a valid effectType and ignores amount entirely', () => {
  const result = parseSpecialAttackBody({ name: 'Taunt', description: null, effectType: 'TAUNT' }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.effectType, 'TAUNT')
  // amount is normally required (1-999) and this body omits it entirely — TAUNT must not reject
  // that the way every other effectType (besides CATCH_ATTEMPT) would.
  assert.equal(typeof result.data.amount, 'number')
})

test('parseSpecialAttackBody: TAUNT keeps a real, independently-validated accuracyPercent (unlike CATCH_ATTEMPT)', () => {
  const result = parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'TAUNT', accuracyPercent: 42 }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.accuracyPercent, 42)
  assert.equal(parseSpecialAttackBody({ ...baseSpecialAttackBody, effectType: 'TAUNT', accuracyPercent: SPECIAL_ATTACK_ACCURACY_PERCENT_MAX + 1 }).ok, false)
})

test('parseSpecialAttackBody: switching a stored TAUNT attack to another effectType re-validates amount normally', () => {
  const existing = {
    ...baseSpecialAttackBody, effectType: 'TAUNT', amount: 1, accuracyPercent: 100,
    requiredHitStreak: SPECIAL_ATTACK_REQUIRED_HIT_STREAK_DEFAULT,
  }
  const result = parseSpecialAttackBody({ effectType: 'DAMAGE_OPPONENT' }, existing)
  assert.equal(result.ok, true)
  assert.equal(result.data.amount, 1)
})

test('isValidSpecialAttackPoisonDurationRounds/isValidSpecialAttackRequiredHitStreak/isValidSpecialAttackAccuracyPercent reject non-integers and out-of-range values', () => {
  assert.equal(isValidSpecialAttackPoisonDurationRounds(3), true)
  assert.equal(isValidSpecialAttackPoisonDurationRounds(0), false)
  assert.equal(isValidSpecialAttackPoisonDurationRounds(21), false)
  assert.equal(isValidSpecialAttackPoisonDurationRounds(2.5), false)

  assert.equal(isValidSpecialAttackRequiredHitStreak(3), true)
  assert.equal(isValidSpecialAttackRequiredHitStreak(0), false)
  assert.equal(isValidSpecialAttackRequiredHitStreak(11), false)

  assert.equal(isValidSpecialAttackAccuracyPercent(0), true) // 0 is a valid (if useless) accuracy
  assert.equal(isValidSpecialAttackAccuracyPercent(100), true)
  assert.equal(isValidSpecialAttackAccuracyPercent(-1), false)
  assert.equal(isValidSpecialAttackAccuracyPercent(101), false)
})

test('isValidSpecialAttackReflectPercent/isValidSpecialAttackSiphonPercent reject non-integers and out-of-range values', () => {
  assert.equal(isValidSpecialAttackReflectPercent(100), true)
  assert.equal(isValidSpecialAttackReflectPercent(500), true)
  assert.equal(isValidSpecialAttackReflectPercent(0), false)
  assert.equal(isValidSpecialAttackReflectPercent(501), false)
  assert.equal(isValidSpecialAttackReflectPercent(50.5), false)
  assert.equal(isValidSpecialAttackSiphonPercent(50), true)
  assert.equal(isValidSpecialAttackSiphonPercent(100), true)
  assert.equal(isValidSpecialAttackSiphonPercent(0), false)
  assert.equal(isValidSpecialAttackSiphonPercent(101), false)
})

// ── Enemy taunts (CMoonEnemyTaunt) ──────────────────────────────────────────────────────────
test('isValidTauntText accepts non-blank text within the length cap, rejects blank/overlong/non-string', () => {
  assert.equal(isValidTauntText('You call that a punch?'), true)
  assert.equal(isValidTauntText(''), false)
  assert.equal(isValidTauntText('   '), false)
  assert.equal(isValidTauntText('x'.repeat(TAUNT_TEXT_MAX_LENGTH)), true)
  assert.equal(isValidTauntText('x'.repeat(TAUNT_TEXT_MAX_LENGTH + 1)), false)
  assert.equal(isValidTauntText(undefined), false)
  assert.equal(isValidTauntText(42), false)
})

test('isValidTauntTrigger only accepts APPEAR/CRIT', () => {
  assert.equal(isValidTauntTrigger('APPEAR'), true)
  assert.equal(isValidTauntTrigger('CRIT'), true)
  assert.equal(isValidTauntTrigger('WIN'), false)
  assert.equal(isValidTauntTrigger(undefined), false)
  assert.deepEqual(TAUNT_TRIGGERS, ['APPEAR', 'CRIT'])
})

test('parseTauntBody: a valid create body parses with trimmed text and the given trigger', () => {
  const result = parseTauntBody({ trigger: 'APPEAR', text: '  Fresh meat!  ' }, undefined)
  assert.equal(result.ok, true)
  assert.deepEqual(result.data, { trigger: 'APPEAR', text: 'Fresh meat!', active: true, sortOrder: 0 })
})

test('parseTauntBody: rejects a missing/blank text or an invalid trigger on create', () => {
  assert.equal(parseTauntBody({ trigger: 'APPEAR', text: '' }, undefined).ok, false)
  assert.equal(parseTauntBody({ trigger: 'APPEAR', text: undefined }, undefined).ok, false)
  assert.equal(parseTauntBody({ trigger: 'NOT_REAL', text: 'Hi' }, undefined).ok, false)
  assert.equal(parseTauntBody({ text: 'Hi' }, undefined).ok, false)
})

test('parseTauntBody: on update, trigger is locked to the existing row even if the body sends a different one', () => {
  const existing = { trigger: 'APPEAR', text: 'Old line', active: true, sortOrder: 0 }
  const result = parseTauntBody({ trigger: 'CRIT', text: 'New line' }, existing)
  assert.equal(result.ok, true)
  // trigger is NOT part of the returned data on update at all — see parseTauntBody's own comment
  // on why only text/active/sortOrder are ever written back.
  assert.deepEqual(result.data, { text: 'New line', active: true, sortOrder: 0 })
})

test('parseTauntBody: on update, an omitted field falls back to the existing row, not a bare default', () => {
  const existing = { trigger: 'CRIT', text: 'Old line', active: false, sortOrder: 5 }
  const result = parseTauntBody({}, existing)
  assert.equal(result.ok, true)
  assert.deepEqual(result.data, { text: 'Old line', active: false, sortOrder: 5 })
})

test('parseTauntBody: rejects a non-boolean active and an out-of-range sortOrder', () => {
  assert.equal(parseTauntBody({ trigger: 'APPEAR', text: 'Hi', active: 'yes' }, undefined).ok, false)
  assert.equal(parseTauntBody({ trigger: 'APPEAR', text: 'Hi', sortOrder: 99999 }, undefined).ok, false)
})

// ── countRecentSoloStarts ─────────────────────────────────────────────────

function fakeDb() {
  const calls = []
  return { calls, cMoonEnemyBattle: { count: async (args) => { calls.push(args); return 7 } } }
}

test('countRecentSoloStarts: counts only this player\'s non-raid battles started inside the window', async () => {
  const db = fakeDb()
  const before = Date.now()
  assert.equal(await countRecentSoloStarts(db, 'u1', 12), 7)
  const { where } = db.calls[0]
  assert.equal(where.userId, 'u1')
  assert.equal(where.raidId, null)
  const expected = before - 12 * 60 * 60 * 1000
  assert.ok(Math.abs(where.startedAt.gte.getTime() - expected) < 1000)
})

test('countRecentSoloStarts: a missing or invalid window falls back to 4 hours', async () => {
  const db = fakeDb()
  const before = Date.now()
  await countRecentSoloStarts(db, 'u1', 0)
  assert.ok(Math.abs(db.calls[0].where.startedAt.gte.getTime() - (before - 4 * 60 * 60 * 1000)) < 1000)
})

// ── nextSoloSlotAt ────────────────────────────────────────────────────────

test('nextSoloSlotAt: null when the cap is off or the player is under it', () => {
  const t = [new Date('2026-10-26T10:00:00Z')]
  assert.equal(nextSoloSlotAt(t, 0, 12), null)
  assert.equal(nextSoloSlotAt(t, 4, 12), null)
})

test('nextSoloSlotAt: at the cap, the slot frees when the oldest start leaves the window', () => {
  const t = ['2026-10-26T13:00:00Z', '2026-10-26T10:00:00Z', '2026-10-26T12:00:00Z', '2026-10-26T11:00:00Z']
  assert.equal(nextSoloSlotAt(t, 4, 12).toISOString(), '2026-10-26T22:00:00.000Z')
})

test('nextSoloSlotAt: over the cap, waits until enough starts age out to drop below it', () => {
  const t = ['2026-10-26T09:00:00Z', '2026-10-26T10:00:00Z', '2026-10-26T11:00:00Z', '2026-10-26T12:00:00Z', '2026-10-26T13:00:00Z']
  assert.equal(nextSoloSlotAt(t, 4, 12).toISOString(), '2026-10-26T22:00:00.000Z')
})

// ── maxParticipants (up-to-8 raid parties) ───────────────────────────────

test('parseMemberBody: maxParticipants defaults to MAX_PARTICIPANTS_DEFAULT on create when omitted', () => {
  const result = parseMemberBody(baseMemberBody, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.maxParticipants, MAX_PARTICIPANTS_DEFAULT)
})

test('parseMemberBody: accepts the full maxParticipants range and rejects outside it', () => {
  assert.equal(parseMemberBody({ ...baseMemberBody, maxParticipants: MAX_PARTICIPANTS_MIN }, undefined).ok, true)
  assert.equal(parseMemberBody({ ...baseMemberBody, maxParticipants: MAX_PARTICIPANTS_MAX }, undefined).ok, true)
  assert.equal(parseMemberBody({ ...baseMemberBody, maxParticipants: MAX_PARTICIPANTS_MIN - 1 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, maxParticipants: MAX_PARTICIPANTS_MAX + 1 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, maxParticipants: 4.5 }, undefined).ok, false)
})

test('parseMemberBody: an update with no maxParticipants/windUpEnabled fields keeps the existing values', () => {
  const existing = {
    ...baseMemberBody, rank: 'GOON', active: true, sortOrder: 0, critChanceAgainstPercent: 0, critChanceFromPercent: 0, attackAccuracyPercent: 100, baseDamage: 1,
    maxParticipants: 8, windUpEnabled: true,
  }
  const result = parseMemberBody({ name: 'Renamed' }, existing)
  assert.equal(result.ok, true)
  assert.equal(result.data.maxParticipants, 8)
  assert.equal(result.data.windUpEnabled, true)
})

// ── raidRoundLimit (raid round-count safety valve, default 300, up to 10000) ────────────

test('parseMemberBody: raidRoundLimit defaults to RAID_ROUND_LIMIT_DEFAULT on create when omitted', () => {
  const result = parseMemberBody(baseMemberBody, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.raidRoundLimit, RAID_ROUND_LIMIT_DEFAULT)
})

test('parseMemberBody: accepts the full raidRoundLimit range and rejects outside it', () => {
  assert.equal(parseMemberBody({ ...baseMemberBody, raidRoundLimit: RAID_ROUND_LIMIT_MIN }, undefined).ok, true)
  assert.equal(parseMemberBody({ ...baseMemberBody, raidRoundLimit: RAID_ROUND_LIMIT_MAX }, undefined).ok, true)
  assert.equal(parseMemberBody({ ...baseMemberBody, raidRoundLimit: RAID_ROUND_LIMIT_MIN - 1 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, raidRoundLimit: RAID_ROUND_LIMIT_MAX + 1 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, raidRoundLimit: 300.5 }, undefined).ok, false)
})

test('parseMemberBody: an update with no raidRoundLimit field in the body keeps the existing value', () => {
  const existing = {
    ...baseMemberBody, rank: 'GOON', active: true, sortOrder: 0, critChanceAgainstPercent: 0, critChanceFromPercent: 0, attackAccuracyPercent: 100, baseDamage: 1,
    raidRoundLimit: 400,
  }
  const result = parseMemberBody({ name: 'Renamed' }, existing)
  assert.equal(result.ok, true)
  assert.equal(result.data.raidRoundLimit, 400)
})

// ── catchable / catchRatePercent ("Throw Pokeball") ───────────────────────
test('parseMemberBody: catchable and catchRatePercent both default off/0 on create when omitted', () => {
  const result = parseMemberBody({ ...baseMemberBody }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.catchable, false)
  assert.equal(result.data.catchRatePercent, 0)
})

test('parseMemberBody: catchRatePercent is stored as submitted while catchable is true', () => {
  const result = parseMemberBody({ ...baseMemberBody, catchable: true, catchRatePercent: 35 }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.catchable, true)
  assert.equal(result.data.catchRatePercent, 35)
})

test('parseMemberBody: catchRatePercent is FORCED to 0 whenever catchable is false, even if a nonzero rate was submitted', () => {
  const result = parseMemberBody({ ...baseMemberBody, catchable: false, catchRatePercent: 80 }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.catchRatePercent, 0)
})

test('parseMemberBody: toggling catchable off in an update also zeroes a previously-set catch rate, even with no catchRatePercent field in this request', () => {
  const existing = { ...baseMemberBody, rank: 'GOON', active: true, sortOrder: 0, critChanceAgainstPercent: 0, critChanceFromPercent: 0, attackAccuracyPercent: 100, baseDamage: 1, catchable: true, catchRatePercent: 60 }
  const result = parseMemberBody({ catchable: false }, existing)
  assert.equal(result.ok, true)
  assert.equal(result.data.catchable, false)
  assert.equal(result.data.catchRatePercent, 0)
})

test('parseMemberBody: an update with neither field keeps the existing catchable/catchRatePercent', () => {
  const existing = { ...baseMemberBody, rank: 'GOON', active: true, sortOrder: 0, critChanceAgainstPercent: 0, critChanceFromPercent: 0, attackAccuracyPercent: 100, baseDamage: 1, catchable: true, catchRatePercent: 42 }
  const result = parseMemberBody({ name: 'Renamed' }, existing)
  assert.equal(result.ok, true)
  assert.equal(result.data.catchable, true)
  assert.equal(result.data.catchRatePercent, 42)
})

test('parseMemberBody: rejects a catchRatePercent outside 0-100 while catchable', () => {
  assert.equal(parseMemberBody({ ...baseMemberBody, catchable: true, catchRatePercent: -1 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, catchable: true, catchRatePercent: 101 }, undefined).ok, false)
})

// ── Wind-up/telegraph moves ───────────────────────────────────────────────

const baseWindUpBody = {
  telegraphMessage: 'The boss rears back!', direction: 'HIGH', occurrencePercent: WIND_UP_OCCURRENCE_PERCENT_DEFAULT,
  bonusType: 'HEAL_PARTY', bonusAmount: 2,
}

test('parseWindUpMoveBody: a valid body parses with every field intact', () => {
  const result = parseWindUpMoveBody(baseWindUpBody)
  assert.equal(result.ok, true)
  assert.deepEqual(result.data, baseWindUpBody)
})

test('parseWindUpMoveBody: rejects a missing/blank/too-long telegraph message', () => {
  assert.equal(parseWindUpMoveBody({ ...baseWindUpBody, telegraphMessage: '' }).ok, false)
  assert.equal(parseWindUpMoveBody({ ...baseWindUpBody, telegraphMessage: 'x'.repeat(301) }).ok, false)
})

test('parseWindUpMoveBody: direction must be one of WIND_UP_DIRECTIONS', () => {
  for (const d of WIND_UP_DIRECTIONS) assert.equal(parseWindUpMoveBody({ ...baseWindUpBody, direction: d }).ok, true)
  assert.equal(parseWindUpMoveBody({ ...baseWindUpBody, direction: 'SIDEWAYS' }).ok, false)
})

test('parseWindUpMoveBody: bonusType must be one of WIND_UP_BONUS_TYPES', () => {
  for (const b of WIND_UP_BONUS_TYPES) assert.equal(parseWindUpMoveBody({ ...baseWindUpBody, bonusType: b }).ok, true)
  assert.equal(parseWindUpMoveBody({ ...baseWindUpBody, bonusType: 'CONFUSE' }).ok, false)
})

test('parseWindUpMoveBody: occurrencePercent accepts the full 0-100 range (a flat per-round chance, not a weight) and rejects outside it', () => {
  assert.equal(parseWindUpMoveBody({ ...baseWindUpBody, occurrencePercent: 0 }).ok, true)
  assert.equal(parseWindUpMoveBody({ ...baseWindUpBody, occurrencePercent: 100 }).ok, true)
  assert.equal(parseWindUpMoveBody({ ...baseWindUpBody, occurrencePercent: -1 }).ok, false)
  assert.equal(parseWindUpMoveBody({ ...baseWindUpBody, occurrencePercent: 101 }).ok, false)
})

test('parseWindUpMoveBody: rejects a non-integer or out-of-range bonusAmount', () => {
  assert.equal(parseWindUpMoveBody({ ...baseWindUpBody, bonusAmount: 0 }).ok, false)
  assert.equal(parseWindUpMoveBody({ ...baseWindUpBody, bonusAmount: 1000 }).ok, false)
  assert.equal(parseWindUpMoveBody({ ...baseWindUpBody, bonusAmount: 2.5 }).ok, false)
})

// ── Raid "epic feel" escalation toggles (parseMemberBody) ────────────────────────────────────

test('parseMemberBody: every epic-feel toggle/number defaults off/default on create when omitted', () => {
  const result = parseMemberBody(baseMemberBody, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.raidPhasesEnabled, false)
  assert.equal(result.data.raidPhaseAttackChanceStep, RAID_PHASE_ATTACK_CHANCE_STEP_DEFAULT)
  assert.equal(result.data.raidPhaseBaseDamageStep, RAID_PHASE_BASE_DAMAGE_STEP_DEFAULT)
  assert.equal(result.data.raidPhaseStaggerRounds, RAID_PHASE_STAGGER_ROUNDS_DEFAULT)
  assert.equal(result.data.raidPhaseStaggerDamageBonus, RAID_PHASE_STAGGER_DAMAGE_BONUS_DEFAULT)
  assert.equal(result.data.raidMomentumEnabled, false)
  assert.equal(result.data.raidMomentumHitsToCharge, RAID_MOMENTUM_HITS_TO_CHARGE_DEFAULT)
  assert.equal(result.data.raidMomentumDamageBonus, RAID_MOMENTUM_DAMAGE_BONUS_DEFAULT)
  assert.equal(result.data.raidMomentumDurationRounds, RAID_MOMENTUM_DURATION_ROUNDS_DEFAULT)
  assert.equal(result.data.raidEnrageEnabled, false)
  assert.equal(result.data.raidEnrageAfterRounds, RAID_ENRAGE_AFTER_ROUNDS_DEFAULT)
  assert.equal(result.data.raidEnrageAttackChanceStep, RAID_ENRAGE_ATTACK_CHANCE_STEP_DEFAULT)
  assert.equal(result.data.raidEnrageBaseDamageStep, RAID_ENRAGE_BASE_DAMAGE_STEP_DEFAULT)
  assert.equal(result.data.raidUltimateEnabled, false)
  assert.equal(result.data.raidUltimateEveryRounds, RAID_ULTIMATE_EVERY_ROUNDS_DEFAULT)
  assert.equal(result.data.raidUltimateBaseDamage, RAID_ULTIMATE_BASE_DAMAGE_DEFAULT)
  assert.equal(result.data.raidUltimateTelegraphRounds, RAID_ULTIMATE_TELEGRAPH_ROUNDS_DEFAULT)
  assert.equal(result.data.raidTeamComboEnabled, false)
  assert.equal(result.data.raidTeamComboMinHitters, RAID_TEAM_COMBO_MIN_HITTERS_DEFAULT)
  assert.equal(result.data.raidTeamComboBonusDamage, RAID_TEAM_COMBO_BONUS_DAMAGE_DEFAULT)
  assert.equal(result.data.raidDamageBonus, RAID_DAMAGE_BONUS_DEFAULT)
  assert.equal(result.data.raidMilestonesEnabled, false)
})

test('parseMemberBody: accepts explicit epic-feel values within range, toggled on', () => {
  const result = parseMemberBody({
    ...baseMemberBody,
    raidPhasesEnabled: true, raidPhaseAttackChanceStep: 20, raidPhaseBaseDamageStep: 2, raidPhaseStaggerRounds: 3, raidPhaseStaggerDamageBonus: 2,
    raidMomentumEnabled: true, raidMomentumHitsToCharge: 10, raidMomentumDamageBonus: 2, raidMomentumDurationRounds: 4,
    raidEnrageEnabled: true, raidEnrageAfterRounds: 30, raidEnrageAttackChanceStep: 20, raidEnrageBaseDamageStep: 2,
    raidUltimateEnabled: true, raidUltimateEveryRounds: 15, raidUltimateBaseDamage: 3, raidUltimateTelegraphRounds: 2,
    raidTeamComboEnabled: true, raidTeamComboMinHitters: 4, raidTeamComboBonusDamage: 3,
    raidDamageBonus: 5, raidMilestonesEnabled: true,
  }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.raidPhasesEnabled, true)
  assert.equal(result.data.raidMomentumHitsToCharge, 10)
  assert.equal(result.data.raidEnrageAfterRounds, 30)
  assert.equal(result.data.raidUltimateEveryRounds, 15)
  assert.equal(result.data.raidTeamComboMinHitters, 4)
  assert.equal(result.data.raidDamageBonus, 5)
  assert.equal(result.data.raidMilestonesEnabled, true)
})

test('parseMemberBody: rejects a non-boolean epic-feel enabled toggle', () => {
  assert.equal(parseMemberBody({ ...baseMemberBody, raidPhasesEnabled: 'yes' }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, raidEnrageEnabled: 1 }, undefined).ok, false)
})

test('parseMemberBody: rejects out-of-range epic-feel numeric fields', () => {
  assert.equal(parseMemberBody({ ...baseMemberBody, raidPhaseAttackChanceStep: -1 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, raidPhaseAttackChanceStep: 101 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, raidMomentumHitsToCharge: 0 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, raidMomentumHitsToCharge: 1001 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, raidEnrageAfterRounds: 0 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, raidUltimateEveryRounds: 1 }, undefined).ok, false) // min is 2
  assert.equal(parseMemberBody({ ...baseMemberBody, raidUltimateBaseDamage: 0 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, raidUltimateTelegraphRounds: 11 }, undefined).ok, false) // max is 10
  assert.equal(parseMemberBody({ ...baseMemberBody, raidTeamComboMinHitters: 1 }, undefined).ok, false) // min is 2
  assert.equal(parseMemberBody({ ...baseMemberBody, raidTeamComboBonusDamage: 0 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, raidDamageBonus: -1 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, raidDamageBonus: 51 }, undefined).ok, false) // max is 50
  assert.equal(parseMemberBody({ ...baseMemberBody, raidPhaseAttackChanceStep: 1.5 }, undefined).ok, false) // must be an integer
})

// ── Party-size HP/reward scaling (parseMemberBody) ───────────────────────────────────────────

test('parseMemberBody: raidSizeScalingEnabled defaults true and raidSizeScalingMinPercent defaults 50 on create when omitted', () => {
  const result = parseMemberBody(baseMemberBody, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.raidSizeScalingEnabled, true)
  assert.equal(result.data.raidSizeScalingMinPercent, 50)
})

test('parseMemberBody: accepts raidSizeScalingEnabled explicitly off with a custom minPercent', () => {
  const result = parseMemberBody({ ...baseMemberBody, raidSizeScalingEnabled: false, raidSizeScalingMinPercent: 25 }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.raidSizeScalingEnabled, false)
  assert.equal(result.data.raidSizeScalingMinPercent, 25)
})

test('parseMemberBody: rejects a non-boolean raidSizeScalingEnabled', () => {
  assert.equal(parseMemberBody({ ...baseMemberBody, raidSizeScalingEnabled: 'yes' }, undefined).ok, false)
})

test('parseMemberBody: rejects an out-of-range raidSizeScalingMinPercent', () => {
  assert.equal(parseMemberBody({ ...baseMemberBody, raidSizeScalingMinPercent: 0 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, raidSizeScalingMinPercent: 101 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, raidSizeScalingMinPercent: 1.5 }, undefined).ok, false)
})

test('parseMemberBody: an update omitting raidSizeScalingEnabled/MinPercent falls back to the existing row, not the create default', () => {
  // Built from a successful create parse (rather than hand-rolled) so every field parseMemberBody
  // might read off `existing` is present and already valid — baseMemberBody itself only carries
  // the fields a bare create needs, several of which (critChanceAgainstPercent, rank, ...) fall
  // back to the schema DEFAULT on create but to `existing.<field>` verbatim on update, with no
  // `?? dflt` safety net the way this file's own new field()-based fields get.
  const created = parseMemberBody(baseMemberBody, undefined)
  assert.equal(created.ok, true)
  const existing = { ...created.data, id: 'm1', raidSizeScalingEnabled: false, raidSizeScalingMinPercent: 10, hasBattles: false }
  const result = parseMemberBody({ ...baseMemberBody }, existing)
  assert.equal(result.ok, true)
  assert.equal(result.data.raidSizeScalingEnabled, false)
  assert.equal(result.data.raidSizeScalingMinPercent, 10)
})

// ── Easy/Medium/Hard difficulty tiers (parseMemberBody) ──────────────────────────────────────

test('parseMemberBody: raidDifficultyTiersEnabled defaults false and percents default 50/75/100 on create when omitted', () => {
  const result = parseMemberBody(baseMemberBody, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.raidDifficultyTiersEnabled, false)
  assert.equal(result.data.raidDifficultyEasyPercent, 50)
  assert.equal(result.data.raidDifficultyMediumPercent, 75)
  assert.equal(result.data.raidDifficultyHardPercent, 100)
})

test('parseMemberBody: accepts raidDifficultyTiersEnabled explicitly on with custom percents', () => {
  const result = parseMemberBody({
    ...baseMemberBody, raidDifficultyTiersEnabled: true,
    raidDifficultyEasyPercent: 30, raidDifficultyMediumPercent: 60, raidDifficultyHardPercent: 90,
  }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.raidDifficultyTiersEnabled, true)
  assert.equal(result.data.raidDifficultyEasyPercent, 30)
  assert.equal(result.data.raidDifficultyMediumPercent, 60)
  assert.equal(result.data.raidDifficultyHardPercent, 90)
})

test('parseMemberBody: rejects a non-boolean raidDifficultyTiersEnabled', () => {
  assert.equal(parseMemberBody({ ...baseMemberBody, raidDifficultyTiersEnabled: 'yes' }, undefined).ok, false)
})

test('parseMemberBody: rejects an out-of-range difficulty percent on any of the three tiers', () => {
  assert.equal(parseMemberBody({ ...baseMemberBody, raidDifficultyEasyPercent: 0 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, raidDifficultyMediumPercent: 101 }, undefined).ok, false)
  assert.equal(parseMemberBody({ ...baseMemberBody, raidDifficultyHardPercent: 1.5 }, undefined).ok, false)
})

test('parseMemberBody: an update omitting difficulty-tier fields falls back to the existing row, not the create default', () => {
  const created = parseMemberBody(baseMemberBody, undefined)
  assert.equal(created.ok, true)
  const existing = {
    ...created.data, id: 'm1', hasBattles: false,
    raidDifficultyTiersEnabled: true, raidDifficultyEasyPercent: 35, raidDifficultyMediumPercent: 55, raidDifficultyHardPercent: 95,
  }
  const result = parseMemberBody({ ...baseMemberBody }, existing)
  assert.equal(result.ok, true)
  assert.equal(result.data.raidDifficultyTiersEnabled, true)
  assert.equal(result.data.raidDifficultyEasyPercent, 35)
  assert.equal(result.data.raidDifficultyMediumPercent, 55)
  assert.equal(result.data.raidDifficultyHardPercent, 95)
})

test('parseMemberBody: rejects an ultimate telegraph window that is not strictly shorter than its own round interval, only while the ultimate is enabled', () => {
  const tooLong = { ...baseMemberBody, raidUltimateEnabled: true, raidUltimateEveryRounds: 5, raidUltimateTelegraphRounds: 5 }
  assert.equal(parseMemberBody(tooLong, undefined).ok, false)
  const tooLongButOff = { ...baseMemberBody, raidUltimateEnabled: false, raidUltimateEveryRounds: 5, raidUltimateTelegraphRounds: 5 }
  assert.equal(parseMemberBody(tooLongButOff, undefined).ok, true) // off -- cross-field check never runs
  const exactlyShortEnough = { ...baseMemberBody, raidUltimateEnabled: true, raidUltimateEveryRounds: 5, raidUltimateTelegraphRounds: 4 }
  assert.equal(parseMemberBody(exactlyShortEnough, undefined).ok, true)
})

test('parseMemberBody: an update with no epic-feel fields in the body keeps the existing values', () => {
  const created = parseMemberBody({ ...baseMemberBody, raidPhasesEnabled: true, raidPhaseAttackChanceStep: 25 }, undefined).data
  const result = parseMemberBody({ name: 'Renamed' }, created)
  assert.equal(result.ok, true)
  assert.equal(result.data.raidPhasesEnabled, true)
  assert.equal(result.data.raidPhaseAttackChanceStep, 25)
})

// ── elementId ────────────────────────────────────────────────────────────────────────────────
test('parseMemberBody: elementId defaults to null on create when omitted', () => {
  const result = parseMemberBody(baseMemberBody, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.elementId, null)
})

test('parseMemberBody: accepts an explicit elementId', () => {
  const result = parseMemberBody({ ...baseMemberBody, elementId: 'fire-id' }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.data.elementId, 'fire-id')
})

test('parseMemberBody: absent/null/empty-string elementId all clear it to null', () => {
  const existing = { ...baseMemberBody, rank: 'GOON', active: true, sortOrder: 0, critChanceAgainstPercent: 0, critChanceFromPercent: 0, attackAccuracyPercent: 100, baseDamage: 1, elementId: 'fire-id' }
  assert.equal(parseMemberBody({ elementId: null }, existing).data.elementId, null)
  assert.equal(parseMemberBody({ elementId: '' }, existing).data.elementId, null)
  // Omitted entirely -> keeps the existing value, same "undefined means unchanged" convention
  // every other field here follows.
  assert.equal(parseMemberBody({ name: 'Renamed' }, existing).data.elementId, 'fire-id')
})

test('parseMemberBody: rejects a non-string, non-nullish elementId', () => {
  assert.equal(parseMemberBody({ ...baseMemberBody, elementId: 42 }, undefined).ok, false)
})

// ── Element shifts (CMoonEnemyElementShift) ─────────────────────────────────────────────────────
test('isValidElementShiftTrigger: only ROUND/HP_PERCENT', () => {
  for (const t of ELEMENT_SHIFT_TRIGGERS) assert.equal(isValidElementShiftTrigger(t), true)
  assert.equal(isValidElementShiftTrigger('BOGUS'), false)
  assert.equal(isValidElementShiftTrigger(undefined), false)
})

test('isValidElementShiftValue: bounds differ per trigger kind', () => {
  assert.equal(isValidElementShiftValue('ROUND', ELEMENT_SHIFT_ROUND_MIN), true)
  assert.equal(isValidElementShiftValue('ROUND', ELEMENT_SHIFT_ROUND_MAX), true)
  assert.equal(isValidElementShiftValue('ROUND', ELEMENT_SHIFT_ROUND_MIN - 1), false)
  assert.equal(isValidElementShiftValue('ROUND', ELEMENT_SHIFT_ROUND_MAX + 1), false)
  assert.equal(isValidElementShiftValue('HP_PERCENT', ELEMENT_SHIFT_HP_PERCENT_MIN), true)
  assert.equal(isValidElementShiftValue('HP_PERCENT', ELEMENT_SHIFT_HP_PERCENT_MAX), true)
  assert.equal(isValidElementShiftValue('HP_PERCENT', 100), false)
  assert.equal(isValidElementShiftValue('HP_PERCENT', 0), false)
  // A value valid for ROUND can be out of range for HP_PERCENT and vice versa.
  assert.equal(isValidElementShiftValue('HP_PERCENT', 150), false)
  assert.equal(isValidElementShiftValue('ROUND', 1.5), false)
})

test('parseElementShiftBody: a valid ROUND row parses with defaults', () => {
  const result = parseElementShiftBody({ trigger: 'ROUND', value: 5, toElementId: 'water-id' })
  assert.equal(result.ok, true)
  assert.deepEqual(result.data, { trigger: 'ROUND', value: 5, toElementId: 'water-id', sortOrder: 0 })
})

test('parseElementShiftBody: a valid HP_PERCENT row parses with an explicit sortOrder', () => {
  const result = parseElementShiftBody({ trigger: 'HP_PERCENT', value: 50, toElementId: 'fire-id', sortOrder: 3 })
  assert.equal(result.ok, true)
  assert.deepEqual(result.data, { trigger: 'HP_PERCENT', value: 50, toElementId: 'fire-id', sortOrder: 3 })
})

test('parseElementShiftBody: rejects a missing/invalid trigger, missing toElementId, and an out-of-range value for that trigger', () => {
  assert.equal(parseElementShiftBody({ trigger: 'BOGUS', value: 5, toElementId: 'x' }).ok, false)
  assert.equal(parseElementShiftBody({ trigger: 'ROUND', value: 5 }).ok, false)
  assert.equal(parseElementShiftBody({ trigger: 'ROUND', value: 5, toElementId: '' }).ok, false)
  assert.equal(parseElementShiftBody({ trigger: 'HP_PERCENT', value: 150, toElementId: 'x' }).ok, false)
  assert.equal(parseElementShiftBody({ trigger: 'ROUND', value: 0, toElementId: 'x' }).ok, false)
})

test('isEnemyMemberLocked: a non-raid-boss member reads the combined win count', () => {
  const member = { isRaidBoss: false, minPriorDefeats: 5 }
  assert.equal(isEnemyMemberLocked(member, { personalWinCount: 4, personalSoloWinCount: 10 }), true)
  assert.equal(isEnemyMemberLocked(member, { personalWinCount: 5, personalSoloWinCount: 0 }), false)
})

test('isEnemyMemberLocked: a raid boss member reads the solo-only win count instead', () => {
  const member = { isRaidBoss: true, minPriorDefeats: 5 }
  // A high combined count (padded by raid wins) must NOT unlock a raid boss on its own.
  assert.equal(isEnemyMemberLocked(member, { personalWinCount: 20, personalSoloWinCount: 4 }), true)
  assert.equal(isEnemyMemberLocked(member, { personalWinCount: 0, personalSoloWinCount: 5 }), false)
})

test('isEnemyMemberLocked: a 0 minPriorDefeats member is never locked', () => {
  assert.equal(isEnemyMemberLocked({ isRaidBoss: false, minPriorDefeats: 0 }, { personalWinCount: 0, personalSoloWinCount: 0 }), false)
})
