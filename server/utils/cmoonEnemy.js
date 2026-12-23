// server/utils/cmoonEnemy.js
// Validation for the admin-authored side of the cMoon Enemy Battles mini-game —
// CMoonEnemyFaction, CMoonEnemyMember and CMoonEnemyReward rows (see prisma/schema.prisma's
// "cMoon Enemy Battles feature" section). Mirrors server/utils/czoneEffect.js's shape/convention:
// pure functions, no DB access — any "does the referenced row actually exist" check is the
// calling endpoint's job, since that needs Prisma and this module deliberately doesn't.
//
// The combat math itself lives separately in server/utils/cmoonEnemyBattle.js; this file is only
// about what an admin is allowed to save.

import { SORT_ORDER_MIN, SORT_ORDER_MAX, isValidSortOrder } from './sortOrder.js'

export const FACTION_NAME_MAX_LENGTH = 60
export const MEMBER_NAME_MAX_LENGTH = 60
// Free-text blurb shown in the admin list; capped so one runaway paste can't bloat every list
// response that includes it.
export const FACTION_DESCRIPTION_MAX_LENGTH = 500

// Every player starts a fight at their own max HP — GlobalGameConfig.cMoonEnemyBattleDefaultHp
// (5 by default, admin-editable in Manage cMoons) plus any bonus from their current cMoon rank
// tier (see getPlayerCombatMaxHp() in server/utils/cmoon.js) — and each round deals at most one
// hit either way, so a PER_PLAYER enemy much above that is effectively unwinnable solo — the
// high end of this range exists for SHARED_POOL raid-style enemies, whose HP is chipped away by
// many players together.
export const MAX_HP_MIN = 1
export const MAX_HP_MAX = 10000

export const CMOON_POINTS_REWARD_MIN = 0
export const CMOON_POINTS_REWARD_MAX = 5000

export const DROP_CHANCE_MIN = 0
export const DROP_CHANCE_MAX = 100

export const REWARD_QUANTITY_MIN = 1
export const REWARD_QUANTITY_MAX = 20

export const CRIT_CHANCE_MIN = 0
export const CRIT_CHANCE_MAX = 100
export const CRIT_CHANCE_DEFAULT = 0

// 0-100 chance THIS enemy's own normal attack (not its special — see CMoonSpecialAttack's own
// accuracyPercent) actually connects once it would otherwise land (the player chose the wrong
// lane/didn't block it) — see CMoonEnemyMember.attackAccuracyPercent's own schema comment. 100 is
// the admin default so an existing enemy's behavior never changes until an admin dials it down,
// same "default reproduces pre-feature behavior exactly" stance every accuracy-style field this
// session has already taken (CMoonSpecialAttack.accuracyPercent).
export const ATTACK_ACCURACY_PERCENT_MIN = 0
export const ATTACK_ACCURACY_PERCENT_MAX = 100
export const ATTACK_ACCURACY_PERCENT_DEFAULT = 100

// 0-100 chance a fired "Throw Pokeball" special attack (CATCH_ATTEMPT) actually captures THIS
// member — see CMoonEnemyMember.catchRatePercent's own schema comment, and
// rollCatchAttempt in cmoonEnemyBattle.js for the actual roll. 0 is the admin default (not 100,
// unlike every other accuracy-style field above) since catchable itself also defaults false —
// an admin must deliberately opt an enemy INTO being catchable before this number means anything.
export const CATCH_RATE_PERCENT_MIN = 0
export const CATCH_RATE_PERCENT_MAX = 100
export const CATCH_RATE_PERCENT_DEFAULT = 0

// 1-100. The flat damage THIS enemy's own landed normal attack deals to the player — see
// CMoonEnemyMember.baseDamage's own schema comment. 1 is the admin default so an existing enemy's
// damage output never changes until an admin dials it up, same "default reproduces pre-feature
// behavior exactly" stance every field on this model takes.
export const BASE_DAMAGE_MIN = 1
export const BASE_DAMAGE_MAX = 100
export const BASE_DAMAGE_DEFAULT = 1

// 0-100 chance this enemy's own rolled move is an attack rather than a block — see
// CMoonEnemyMember.attackChancePercent's own schema comment. 50 is the admin default AND the
// value that reproduces the original plain-uniform roll exactly.
export const ATTACK_CHANCE_MIN = 0
export const ATTACK_CHANCE_MAX = 100
export const ATTACK_CHANCE_DEFAULT = 50

// 0 disables — see CMoonEnemyMember.pityThreshold's own schema comment.
export const PITY_THRESHOLD_MIN = 0
export const PITY_THRESHOLD_MAX = 50
export const PITY_THRESHOLD_DEFAULT = 0

// Same 0-5000 scale as CMOON_POINTS_REWARD_MIN/MAX — see CMoonEnemyMember.firstWinBonusPoints's
// own schema comment.
export const FIRST_WIN_BONUS_POINTS_MIN = 0
export const FIRST_WIN_BONUS_POINTS_MAX = 5000
export const FIRST_WIN_BONUS_POINTS_DEFAULT = 0

// A POINTS reward row's `quantity` is a points amount, not a copy count — same 0-5000 scale as
// CMoonEnemyMember.cMoonPointsReward, since both are "how many points does a win/prize add".
export const POINTS_REWARD_MIN = 1
export const POINTS_REWARD_MAX = 5000


// Create-time defaults for the optional member fields — kept identical to the column defaults in
// prisma/schema.prisma so "omitted in the POST body" means the same thing as "never set".
export const MAX_HP_DEFAULT = 5
export const CMOON_POINTS_REWARD_DEFAULT = 10
export const REWARD_QUANTITY_DEFAULT = 1

export const BATTLE_MODES = ['PER_PLAYER', 'SHARED_POOL']
export const REWARD_TYPES = ['CTOON', 'AVATAR', 'BACKGROUND', 'POINTS', 'PACK']

// Cosmetic difficulty/importance tier — see CMoonEnemyRank's own schema comment. Declared
// low-to-high, matching the admin dropdown and the enum's own declaration order.
export const ENEMY_RANKS = ['GOON', 'ENFORCER', 'UNDERBOSS', 'FINAL_BOSS']
export const RANK_LABELS = { GOON: 'Goon', ENFORCER: 'Enforcer', UNDERBOSS: 'Underboss', FINAL_BOSS: 'Final Boss' }
export const RANK_DEFAULT = 'GOON'

// A player's own lifetime cMoon Enemy Battle win count must be at least this before a member can
// be offered to them at all — see CMoonEnemyMember.minPriorDefeats' own schema comment. 0 (the
// default) means no requirement. The upper bound is generous rather than tight: an admin building
// a long unlock chain across many factions could reasonably want a high threshold.
export const MIN_PRIOR_DEFEATS_MIN = 0
export const MIN_PRIOR_DEFEATS_MAX = 100000
export const MIN_PRIOR_DEFEATS_DEFAULT = 0

// Admin-authored Discord template for a raid boss announcement — see
// CMoonEnemyMember.raidAnnouncementText's own schema comment for the {cmoon}/{enemy} placeholders.
// Same cap as FACTION_DESCRIPTION_MAX_LENGTH — one runaway paste shouldn't bloat the admin list.
export const RAID_ANNOUNCEMENT_MAX_LENGTH = 500

// How long a raid boss stays unavailable after a WIN before it can be raided again — see
// CMoonEnemyMember.raidCooldownMinutes' own schema comment. 0 (the default) means no cooldown.
// Capped at 30 days rather than something tighter (unlike the battle-popup cooldown's 1-day cap)
// since a raid boss is a deliberately rarer, more organized event an admin might want to gate to
// once a week or less.
export const RAID_COOLDOWN_MINUTES_MIN = 0
export const RAID_COOLDOWN_MINUTES_MAX = 43200
export const RAID_COOLDOWN_MINUTES_DEFAULT = 0

// How many players a raid boss's party can hold — see CMoonEnemyMember.maxParticipants' own
// schema comment. 4 (the original hardcoded MAX_PARTY_SIZE) stays the default so an existing raid
// boss's behavior doesn't change until an admin explicitly raises it.
export const MAX_PARTICIPANTS_MIN = 1
export const MAX_PARTICIPANTS_MAX = 8
export const MAX_PARTICIPANTS_DEFAULT = 4

// Round-count safety valve for a raid boss — see CMoonEnemyMember.raidRoundLimit's own schema
// comment. 300 is the default (the original hardcoded RAID_MAX_ROUNDS_SAFETY went 100 -> 150 ->
// this per-member override), with a floor high enough that no admin can accidentally make a
// raid boss unwinnable-in-time (a raid that hits this cap with neither side at 0 resolves
// ABANDONED) and a ceiling raised to 10000 so a raid can theoretically run that long.
export const RAID_ROUND_LIMIT_MIN = 50
export const RAID_ROUND_LIMIT_MAX = 10000
export const RAID_ROUND_LIMIT_DEFAULT = 300

// Wind-up/telegraph moves (see CMoonEnemyWindUpMove's own schema comment) — same 0-100 "flat,
// independent per-round chance" range as the admin form explains, deliberately a different
// convention from OCCURRENCE_PERCENT_MIN/MAX above (that one's a relative weight, this one isn't).
export const WIND_UP_OCCURRENCE_PERCENT_MIN = 0
export const WIND_UP_OCCURRENCE_PERCENT_MAX = 100
export const WIND_UP_OCCURRENCE_PERCENT_DEFAULT = 25
export const WIND_UP_BONUS_AMOUNT_MIN = 1
export const WIND_UP_BONUS_AMOUNT_MAX = 999
export const WIND_UP_TELEGRAPH_MESSAGE_MAX_LENGTH = 300
export const WIND_UP_DIRECTIONS = ['HIGH', 'LOW']
export const WIND_UP_BONUS_TYPES = ['HEAL_PARTY', 'DAMAGE_ENEMY']

// ── Raid "epic feel" mechanics (see CMoonEnemyMember's own schema comment for the full shape of
// each) — seven independently toggleable knobs, every one off/zero by default so an existing raid
// boss's behavior never changes until an admin opts it in.
export const RAID_PHASE_ATTACK_CHANCE_STEP_MIN = 0
export const RAID_PHASE_ATTACK_CHANCE_STEP_MAX = 100
export const RAID_PHASE_ATTACK_CHANCE_STEP_DEFAULT = 10
export const RAID_PHASE_BASE_DAMAGE_STEP_MIN = 0
export const RAID_PHASE_BASE_DAMAGE_STEP_MAX = 100
export const RAID_PHASE_BASE_DAMAGE_STEP_DEFAULT = 1
export const RAID_PHASE_STAGGER_ROUNDS_MIN = 0
export const RAID_PHASE_STAGGER_ROUNDS_MAX = 20
export const RAID_PHASE_STAGGER_ROUNDS_DEFAULT = 2
export const RAID_PHASE_STAGGER_DAMAGE_BONUS_MIN = 0
export const RAID_PHASE_STAGGER_DAMAGE_BONUS_MAX = 50
export const RAID_PHASE_STAGGER_DAMAGE_BONUS_DEFAULT = 1

export const RAID_MOMENTUM_HITS_TO_CHARGE_MIN = 1
export const RAID_MOMENTUM_HITS_TO_CHARGE_MAX = 1000
export const RAID_MOMENTUM_HITS_TO_CHARGE_DEFAULT = 15
export const RAID_MOMENTUM_DAMAGE_BONUS_MIN = 0
export const RAID_MOMENTUM_DAMAGE_BONUS_MAX = 50
export const RAID_MOMENTUM_DAMAGE_BONUS_DEFAULT = 1
export const RAID_MOMENTUM_DURATION_ROUNDS_MIN = 1
export const RAID_MOMENTUM_DURATION_ROUNDS_MAX = 50
export const RAID_MOMENTUM_DURATION_ROUNDS_DEFAULT = 5

export const RAID_ENRAGE_AFTER_ROUNDS_MIN = 1
export const RAID_ENRAGE_AFTER_ROUNDS_MAX = 10000
export const RAID_ENRAGE_AFTER_ROUNDS_DEFAULT = 25
export const RAID_ENRAGE_ATTACK_CHANCE_STEP_MIN = 0
export const RAID_ENRAGE_ATTACK_CHANCE_STEP_MAX = 100
export const RAID_ENRAGE_ATTACK_CHANCE_STEP_DEFAULT = 15
export const RAID_ENRAGE_BASE_DAMAGE_STEP_MIN = 0
export const RAID_ENRAGE_BASE_DAMAGE_STEP_MAX = 100
export const RAID_ENRAGE_BASE_DAMAGE_STEP_DEFAULT = 1

export const RAID_ULTIMATE_EVERY_ROUNDS_MIN = 2
export const RAID_ULTIMATE_EVERY_ROUNDS_MAX = 10000
export const RAID_ULTIMATE_EVERY_ROUNDS_DEFAULT = 12
export const RAID_ULTIMATE_BASE_DAMAGE_MIN = 1
export const RAID_ULTIMATE_BASE_DAMAGE_MAX = 100
export const RAID_ULTIMATE_BASE_DAMAGE_DEFAULT = 2
export const RAID_ULTIMATE_TELEGRAPH_ROUNDS_MIN = 1
export const RAID_ULTIMATE_TELEGRAPH_ROUNDS_MAX = 10
export const RAID_ULTIMATE_TELEGRAPH_ROUNDS_DEFAULT = 1

export const RAID_TEAM_COMBO_MIN_HITTERS_MIN = 2
export const RAID_TEAM_COMBO_MIN_HITTERS_MAX = 8
export const RAID_TEAM_COMBO_MIN_HITTERS_DEFAULT = 3
export const RAID_TEAM_COMBO_BONUS_DAMAGE_MIN = 1
export const RAID_TEAM_COMBO_BONUS_DAMAGE_MAX = 100
export const RAID_TEAM_COMBO_BONUS_DAMAGE_DEFAULT = 2

export const RAID_DAMAGE_BONUS_MIN = 0
export const RAID_DAMAGE_BONUS_MAX = 50
export const RAID_DAMAGE_BONUS_DEFAULT = 0

// Party-size HP/reward scaling — see CMoonEnemyMember.raidSizeScalingMinPercent's own schema
// comment. 1-100: unlike every other raid knob above, the default (50) does NOT reproduce
// pre-feature behavior (there was no pre-feature behavior to match — this mechanic is new), it's
// just a reasonable starting point an admin is free to retune per boss.
export const RAID_SIZE_SCALING_MIN_PERCENT_MIN = 1
export const RAID_SIZE_SCALING_MIN_PERCENT_MAX = 100
export const RAID_SIZE_SCALING_MIN_PERCENT_DEFAULT = 50

// Player-selectable Easy/Medium/Hard difficulty tiers — see CMoonEnemyMember.
// raidDifficultyTiersEnabled's own schema comment. Same 1-100 range as the size-scaling percent
// above (and the same "stacks with it" relationship); Hard's own default of 100 DOES reproduce
// today's only difficulty exactly, unlike Easy/Medium, which are new, retunable starting points.
export const RAID_DIFFICULTY_PERCENT_MIN = 1
export const RAID_DIFFICULTY_PERCENT_MAX = 100
export const RAID_DIFFICULTY_EASY_PERCENT_DEFAULT = 50
export const RAID_DIFFICULTY_MEDIUM_PERCENT_DEFAULT = 75
export const RAID_DIFFICULTY_HARD_PERCENT_DEFAULT = 100

// The only CMoonEnemyMember columns a battle-sound upload may target — shared between
// cmoon-enemy-members/[id]/sound.post.js (which validates the client-sent `slot` field against
// this set before ever touching Prisma's `data`) and the admin UI, so the two can't drift.
export const MEMBER_SOUND_SLOTS = [
  'appearSoundPath',
  'damageTakenSoundPath',
  'damageAvoidedSoundPath',
  'attackingSoundPath',
  'victorySoundPath',
  'defeatSoundPath',
]

// Same six moments, on CMoonEnemyFaction's "default" columns — shared the same way between
// cmoon-enemy-factions/[id]/sound.post.js and the admin UI. Index-aligned with MEMBER_SOUND_SLOTS
// (same position = same moment) so resolveMemberSoundPaths below can zip the two lists together
// instead of hand-maintaining a separate mapping that could drift out of sync.
export const FACTION_DEFAULT_SOUND_SLOTS = [
  'defaultAppearSoundPath',
  'defaultDamageTakenSoundPath',
  'defaultDamageAvoidedSoundPath',
  'defaultAttackingSoundPath',
  'defaultVictorySoundPath',
  'defaultDefeatSoundPath',
]

// Relative weight in the popup-consider roll's weighted pick — see
// CMoonEnemyMember.occurrencePercent's own schema comment for why this is a weight, not a
// probability out of 100.
export const OCCURRENCE_PERCENT_MIN = 1
export const OCCURRENCE_PERCENT_MAX = 100
export const OCCURRENCE_PERCENT_DEFAULT = 50

// Which id field a reward row of each type must carry — the XOR Prisma can't express (see the
// CMoonEnemyReward model's own comment). No entry for POINTS: it has no id column at all, its
// amount lives in `quantity` instead (see parseRewardBody's own handling of that case).
const REWARD_ID_FIELD = { CTOON: 'ctoonId', AVATAR: 'avatarId', BACKGROUND: 'backgroundId', PACK: 'packId' }
const REWARD_ID_FIELDS = Object.values(REWARD_ID_FIELD)

export function isValidFactionName(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= FACTION_NAME_MAX_LENGTH
}

export function isValidMemberName(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= MEMBER_NAME_MAX_LENGTH
}

export function isValidBattleMode(value) {
  return BATTLE_MODES.includes(value)
}

export function isValidRank(value) {
  return ENEMY_RANKS.includes(value)
}

export function isValidMinPriorDefeats(value) {
  return Number.isInteger(value) && value >= MIN_PRIOR_DEFEATS_MIN && value <= MIN_PRIOR_DEFEATS_MAX
}

export function isValidOccurrencePercent(value) {
  return Number.isInteger(value) && value >= OCCURRENCE_PERCENT_MIN && value <= OCCURRENCE_PERCENT_MAX
}

export function isValidMaxHp(value) {
  return Number.isInteger(value) && value >= MAX_HP_MIN && value <= MAX_HP_MAX
}

export function isValidCMoonPointsReward(value) {
  return Number.isInteger(value) && value >= CMOON_POINTS_REWARD_MIN && value <= CMOON_POINTS_REWARD_MAX
}

export function isValidRewardType(value) {
  return REWARD_TYPES.includes(value)
}

export function isValidDropChance(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= DROP_CHANCE_MIN && value <= DROP_CHANCE_MAX
}

export function isValidRewardQuantity(value) {
  return Number.isInteger(value) && value >= REWARD_QUANTITY_MIN && value <= REWARD_QUANTITY_MAX
}

export function isValidCritChance(value) {
  return Number.isInteger(value) && value >= CRIT_CHANCE_MIN && value <= CRIT_CHANCE_MAX
}

export function isValidAttackAccuracyPercent(value) {
  return Number.isInteger(value) && value >= ATTACK_ACCURACY_PERCENT_MIN && value <= ATTACK_ACCURACY_PERCENT_MAX
}

export function isValidCatchRatePercent(value) {
  return Number.isInteger(value) && value >= CATCH_RATE_PERCENT_MIN && value <= CATCH_RATE_PERCENT_MAX
}

export function isValidBaseDamage(value) {
  return Number.isInteger(value) && value >= BASE_DAMAGE_MIN && value <= BASE_DAMAGE_MAX
}

export function isValidAttackChance(value) {
  return Number.isInteger(value) && value >= ATTACK_CHANCE_MIN && value <= ATTACK_CHANCE_MAX
}

export function isValidPityThreshold(value) {
  return Number.isInteger(value) && value >= PITY_THRESHOLD_MIN && value <= PITY_THRESHOLD_MAX
}

// Shared range check for every raid "epic feel" numeric knob below — each is just a plain
// whole-number range, so one generic helper (with the bounds named in the error message by the
// caller) replaces seven near-identical isValidX functions that would otherwise only differ by
// which MIN/MAX constants they close over.
function isValidIntInRange(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max
}

export function isValidFirstWinBonusPoints(value) {
  return Number.isInteger(value) && value >= FIRST_WIN_BONUS_POINTS_MIN && value <= FIRST_WIN_BONUS_POINTS_MAX
}

export function isValidPointsAmount(value) {
  return Number.isInteger(value) && value >= POINTS_REWARD_MIN && value <= POINTS_REWARD_MAX
}

// Slightly stricter than czoneEffect.js's bare Number(body.field): only a real number or a
// non-blank numeric string is parsed; anything else (null, '', true, an object/array) becomes NaN
// so every isValid*() check below rejects it, rather than Number() quietly turning null/''/false
// into 0 and true into 1. No rounding either — 5.5 HP is rejected, not silently made 6.
function toNumber(value) {
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim() !== '') return Number(value)
  return NaN
}

// `undefined` => keep `fallback`; otherwise the value must be a real boolean (a string 'false'
// would be truthy under a bare !!value, which is exactly the kind of silent flip we don't want on
// an on/off switch). Returns null for an invalid value so the caller can report it.
function toBoolean(value, fallback) {
  if (value === undefined) return fallback
  return typeof value === 'boolean' ? value : null
}

// Nullable id field: absent/null/'' => null, a non-empty string => that string, anything else
// (number, object, ...) => undefined, which callers treat as invalid.
function toOptionalId(value) {
  if (value === undefined || value === null || value === '') return null
  if (typeof value === 'string' && value.trim()) return value.trim()
  return undefined
}

// Shared by the faction create/update endpoints. `existing` is the current row on an update
// (undefined on create); `body.field === undefined` means "leave unchanged", same convention as
// parseCZoneEffectBody.
export function parseFactionBody(body, existing) {
  const name = body?.name === undefined
    ? (existing ? existing.name : '')
    : (typeof body.name === 'string' ? body.name.trim() : '')

  let description
  if (body?.description === undefined) {
    description = existing ? existing.description : null
  } else if (body.description === null) {
    description = null
  } else if (typeof body.description === 'string') {
    description = body.description.trim() || null
  } else {
    return { ok: false, message: 'Description must be text' }
  }

  const active = toBoolean(body?.active, existing ? existing.active : true)
  const sortOrder = body?.sortOrder === undefined
    ? (existing ? existing.sortOrder : 0)
    : toNumber(body.sortOrder)
  // Whether the referenced CMoonJoinEffect actually exists is the caller's DB check (this module
  // deliberately has no Prisma access — see the file header) — this only validates shape.
  const appearEffectId = body?.appearEffectId === undefined
    ? (existing ? existing.appearEffectId : null)
    : toOptionalId(body.appearEffectId)
  // What every member of this faction fires back once ITS OWN hit streak against a player caps
  // out — see CMoonSpecialAttack's own schema comment. Same nullable-id shape/convention as
  // appearEffectId above; existence of the referenced row is the caller's DB check.
  const specialAttackId = body?.specialAttackId === undefined
    ? (existing ? existing.specialAttackId : null)
    : toOptionalId(body.specialAttackId)
  // The battle map every raid against a member of this faction uses by default, unless that
  // specific boss has its own overrideMapId set (see parseMemberBody below, which wins outright
  // when present) — see CMoonEnemyMap's own schema comment. Same nullable-id shape/convention as
  // appearEffectId/specialAttackId above.
  const defaultMapId = body?.defaultMapId === undefined
    ? (existing ? (existing.defaultMapId ?? null) : null)
    : toOptionalId(body.defaultMapId)

  if (!isValidFactionName(name)) {
    return { ok: false, message: `Name is required (max ${FACTION_NAME_MAX_LENGTH} characters)` }
  }
  if (description !== null && description.length > FACTION_DESCRIPTION_MAX_LENGTH) {
    return { ok: false, message: `Description must be ${FACTION_DESCRIPTION_MAX_LENGTH} characters or fewer` }
  }
  if (active === null) {
    return { ok: false, message: 'Active must be true or false' }
  }
  if (!isValidSortOrder(sortOrder)) {
    return { ok: false, message: `Sort order must be a whole number between ${SORT_ORDER_MIN} and ${SORT_ORDER_MAX}` }
  }
  if (appearEffectId === undefined) {
    return { ok: false, message: 'appearEffectId must be a string id' }
  }
  if (specialAttackId === undefined) {
    return { ok: false, message: 'specialAttackId must be a string id' }
  }
  if (defaultMapId === undefined) {
    return { ok: false, message: 'defaultMapId must be a string id' }
  }

  return { ok: true, data: { name, description, active, sortOrder, appearEffectId, specialAttackId, defaultMapId } }
}

// Shared by the member create/update endpoints, same `existing` convention as parseFactionBody.
// On an update the caller must pass `existing` as the current row PLUS a `hasBattles` boolean
// (whether any CMoonEnemyBattle row references this member) — this function can't query for it.
//
// Does NOT validate that `factionId` points at a real CMoonEnemyFaction (the caller does that
// against the DB), and does NOT touch `currentHp`/`defeatedAt`: those are derived side effects the
// endpoint applies on top of `data`, not raw body fields an admin sets directly —
//   - on create, the endpoint always sets currentHp = maxHp (harmless for PER_PLAYER, the correct
//     starting pool for SHARED_POOL);
//   - on update, the endpoint resets currentHp = maxHp only when a SHARED_POOL member's maxHp
//     actually changes (or it is newly switched to SHARED_POOL) — never on an unrelated edit like
//     a rename, which would silently revive a defeated shared-pool enemy. Reviving without a
//     maxHp change is its own explicit action (cmoon-enemy-members/[id]/reset.post.js).
export function parseMemberBody(body, existing) {
  const factionId = body?.factionId === undefined
    ? (existing ? existing.factionId : '')
    : (typeof body.factionId === 'string' ? body.factionId.trim() : '')
  const name = body?.name === undefined
    ? (existing ? existing.name : '')
    : (typeof body.name === 'string' ? body.name.trim() : '')
  const maxHp = body?.maxHp === undefined
    ? (existing ? existing.maxHp : MAX_HP_DEFAULT)
    : toNumber(body.maxHp)
  const battleMode = body?.battleMode === undefined
    ? (existing ? existing.battleMode : 'PER_PLAYER')
    : (typeof body.battleMode === 'string' ? body.battleMode.trim() : '')
  const rank = body?.rank === undefined
    ? (existing ? existing.rank : RANK_DEFAULT)
    : (typeof body.rank === 'string' ? body.rank.trim() : '')
  const minPriorDefeats = body?.minPriorDefeats === undefined
    ? (existing ? existing.minPriorDefeats : MIN_PRIOR_DEFEATS_DEFAULT)
    : toNumber(body.minPriorDefeats)
  const occurrencePercent = body?.occurrencePercent === undefined
    ? (existing ? existing.occurrencePercent : OCCURRENCE_PERCENT_DEFAULT)
    : toNumber(body.occurrencePercent)
  const cMoonPointsReward = body?.cMoonPointsReward === undefined
    ? (existing ? existing.cMoonPointsReward : CMOON_POINTS_REWARD_DEFAULT)
    : toNumber(body.cMoonPointsReward)
  const critChanceAgainstPercent = body?.critChanceAgainstPercent === undefined
    ? (existing ? existing.critChanceAgainstPercent : CRIT_CHANCE_DEFAULT)
    : toNumber(body.critChanceAgainstPercent)
  const critChanceFromPercent = body?.critChanceFromPercent === undefined
    ? (existing ? existing.critChanceFromPercent : CRIT_CHANCE_DEFAULT)
    : toNumber(body.critChanceFromPercent)
  const attackAccuracyPercent = body?.attackAccuracyPercent === undefined
    ? (existing ? existing.attackAccuracyPercent : ATTACK_ACCURACY_PERCENT_DEFAULT)
    : toNumber(body.attackAccuracyPercent)
  const baseDamage = body?.baseDamage === undefined
    ? (existing ? existing.baseDamage : BASE_DAMAGE_DEFAULT)
    : toNumber(body.baseDamage)
  // This enemy's own cMoon Element — see CMoonEnemyMember.elementId's own schema comment. Same
  // nullable-FK shape as overrideMapId below: absent/null/'' clears it, a non-empty string sets
  // it (re-checked actually exists by the calling endpoint, same "this file is DB-free" stance
  // every other FK field here already takes).
  const elementId = body?.elementId === undefined
    ? (existing ? (existing.elementId ?? null) : null)
    : toOptionalId(body.elementId)
  const attackChancePercent = body?.attackChancePercent === undefined
    ? (existing ? existing.attackChancePercent : ATTACK_CHANCE_DEFAULT)
    : toNumber(body.attackChancePercent)
  const pityThreshold = body?.pityThreshold === undefined
    ? (existing ? existing.pityThreshold : PITY_THRESHOLD_DEFAULT)
    : toNumber(body.pityThreshold)
  const firstWinBonusPoints = body?.firstWinBonusPoints === undefined
    ? (existing ? existing.firstWinBonusPoints : FIRST_WIN_BONUS_POINTS_DEFAULT)
    : toNumber(body.firstWinBonusPoints)
  const active = toBoolean(body?.active, existing ? existing.active : true)
  const sortOrder = body?.sortOrder === undefined
    ? (existing ? existing.sortOrder : 0)
    : toNumber(body.sortOrder)
  const isRaidBoss = toBoolean(body?.isRaidBoss, existing ? existing.isRaidBoss : false)
  const raidAnnouncementTextRaw = body?.raidAnnouncementText === undefined
    ? (existing ? existing.raidAnnouncementText : null)
    : (typeof body.raidAnnouncementText === 'string' ? body.raidAnnouncementText.trim() : '')
  const raidAnnouncementText = raidAnnouncementTextRaw ? raidAnnouncementTextRaw : null
  const raidOneTime = toBoolean(body?.raidOneTime, existing ? existing.raidOneTime : false)
  const raidCooldownMinutes = body?.raidCooldownMinutes === undefined
    ? (existing ? existing.raidCooldownMinutes : RAID_COOLDOWN_MINUTES_DEFAULT)
    : toNumber(body.raidCooldownMinutes)
  const maxParticipants = body?.maxParticipants === undefined
    ? (existing ? existing.maxParticipants : MAX_PARTICIPANTS_DEFAULT)
    : toNumber(body.maxParticipants)
  const raidRoundLimit = body?.raidRoundLimit === undefined
    ? (existing ? existing.raidRoundLimit : RAID_ROUND_LIMIT_DEFAULT)
    : toNumber(body.raidRoundLimit)
  const windUpEnabled = toBoolean(body?.windUpEnabled, existing ? !!existing.windUpEnabled : false)
  // Overrides whichever map this member's own faction would otherwise default to (see
  // CMoonEnemyFaction.defaultMapId) — meaningless unless isRaidBoss, but not force-cleared when
  // isRaidBoss is toggled off, same "persists independent of the flag" stance raidRoundLimit/
  // windUpEnabled above already take. Same nullable-id shape/convention as parseFactionBody's
  // own defaultMapId.
  const overrideMapId = body?.overrideMapId === undefined
    ? (existing ? (existing.overrideMapId ?? null) : null)
    : toOptionalId(body.overrideMapId)
  const catchable = toBoolean(body?.catchable, existing ? !!existing.catchable : false)
  // Forced to 0 whenever catchable is (or is becoming) false — see CMoonEnemyMember.
  // catchRatePercent's own schema comment on why this is the ONE source of truth for "can this
  // enemy ever be caught" rather than trusting the client to have already zeroed/disabled the
  // field. Checked against the RESOLVED catchable value above, so an update that flips catchable
  // off in the same request also zeroes the rate, not just a request that leaves it unchanged.
  const catchRatePercentRaw = body?.catchRatePercent === undefined
    ? (existing ? existing.catchRatePercent : CATCH_RATE_PERCENT_DEFAULT)
    : toNumber(body.catchRatePercent)
  const catchRatePercent = catchable ? catchRatePercentRaw : 0

  // Raid "epic feel" mechanics — see CMoonEnemyMember's own schema comment for what each pair
  // means. Same "omitted in the body falls back to the existing row, or the column default for a
  // brand new member" shape every numeric/boolean field above already follows — including the
  // same defensive `!!existing[key]`/`existing[key] ?? dflt` coercion windUpEnabled/catchable and
  // maxParticipants/raidRoundLimit already use for an `existing` row that predates this column
  // entirely (can't happen against a real migrated Postgres row, whose NOT NULL DEFAULT backfills
  // every one of these, but IS exactly the shape of an in-memory/test fixture built before this
  // feature existed) — without it, `existing[key]` would resolve to plain `undefined` rather than
  // the column's own default, and every validation check below would reject the whole update.
  const field = (key, isBoolean, dflt) => body?.[key] === undefined
    ? (existing ? (isBoolean ? !!existing[key] : (existing[key] ?? dflt)) : dflt)
    : (isBoolean ? toBoolean(body[key], dflt) : toNumber(body[key]))
  const raidPhasesEnabled = field('raidPhasesEnabled', true, false)
  const raidPhaseAttackChanceStep = field('raidPhaseAttackChanceStep', false, RAID_PHASE_ATTACK_CHANCE_STEP_DEFAULT)
  const raidPhaseBaseDamageStep = field('raidPhaseBaseDamageStep', false, RAID_PHASE_BASE_DAMAGE_STEP_DEFAULT)
  const raidPhaseStaggerRounds = field('raidPhaseStaggerRounds', false, RAID_PHASE_STAGGER_ROUNDS_DEFAULT)
  const raidPhaseStaggerDamageBonus = field('raidPhaseStaggerDamageBonus', false, RAID_PHASE_STAGGER_DAMAGE_BONUS_DEFAULT)
  const raidMomentumEnabled = field('raidMomentumEnabled', true, false)
  const raidMomentumHitsToCharge = field('raidMomentumHitsToCharge', false, RAID_MOMENTUM_HITS_TO_CHARGE_DEFAULT)
  const raidMomentumDamageBonus = field('raidMomentumDamageBonus', false, RAID_MOMENTUM_DAMAGE_BONUS_DEFAULT)
  const raidMomentumDurationRounds = field('raidMomentumDurationRounds', false, RAID_MOMENTUM_DURATION_ROUNDS_DEFAULT)
  const raidEnrageEnabled = field('raidEnrageEnabled', true, false)
  const raidEnrageAfterRounds = field('raidEnrageAfterRounds', false, RAID_ENRAGE_AFTER_ROUNDS_DEFAULT)
  const raidEnrageAttackChanceStep = field('raidEnrageAttackChanceStep', false, RAID_ENRAGE_ATTACK_CHANCE_STEP_DEFAULT)
  const raidEnrageBaseDamageStep = field('raidEnrageBaseDamageStep', false, RAID_ENRAGE_BASE_DAMAGE_STEP_DEFAULT)
  const raidUltimateEnabled = field('raidUltimateEnabled', true, false)
  const raidUltimateEveryRounds = field('raidUltimateEveryRounds', false, RAID_ULTIMATE_EVERY_ROUNDS_DEFAULT)
  const raidUltimateBaseDamage = field('raidUltimateBaseDamage', false, RAID_ULTIMATE_BASE_DAMAGE_DEFAULT)
  const raidUltimateTelegraphRounds = field('raidUltimateTelegraphRounds', false, RAID_ULTIMATE_TELEGRAPH_ROUNDS_DEFAULT)
  const raidTeamComboEnabled = field('raidTeamComboEnabled', true, false)
  const raidTeamComboMinHitters = field('raidTeamComboMinHitters', false, RAID_TEAM_COMBO_MIN_HITTERS_DEFAULT)
  const raidTeamComboBonusDamage = field('raidTeamComboBonusDamage', false, RAID_TEAM_COMBO_BONUS_DAMAGE_DEFAULT)
  const raidDamageBonus = field('raidDamageBonus', false, RAID_DAMAGE_BONUS_DEFAULT)
  const raidMilestonesEnabled = field('raidMilestonesEnabled', true, false)
  const raidSizeScalingEnabled = field('raidSizeScalingEnabled', true, true)
  const raidSizeScalingMinPercent = field('raidSizeScalingMinPercent', false, RAID_SIZE_SCALING_MIN_PERCENT_DEFAULT)
  const raidDifficultyTiersEnabled = field('raidDifficultyTiersEnabled', true, false)
  const raidDifficultyEasyPercent = field('raidDifficultyEasyPercent', false, RAID_DIFFICULTY_EASY_PERCENT_DEFAULT)
  const raidDifficultyMediumPercent = field('raidDifficultyMediumPercent', false, RAID_DIFFICULTY_MEDIUM_PERCENT_DEFAULT)
  const raidDifficultyHardPercent = field('raidDifficultyHardPercent', false, RAID_DIFFICULTY_HARD_PERCENT_DEFAULT)

  if (!factionId) {
    return { ok: false, message: 'Faction is required' }
  }
  if (!isValidMemberName(name)) {
    return { ok: false, message: `Name is required (max ${MEMBER_NAME_MAX_LENGTH} characters)` }
  }
  if (!isValidBattleMode(battleMode)) {
    return { ok: false, message: 'Battle mode must be PER_PLAYER or SHARED_POOL' }
  }
  if (!isValidRank(rank)) {
    return { ok: false, message: `Rank must be one of ${ENEMY_RANKS.join(', ')}` }
  }
  if (existing && existing.hasBattles && battleMode !== existing.battleMode) {
    // Same idea as czoneEffect.js's "kind cannot change after creation": flipping PER_PLAYER <->
    // SHARED_POOL under an enemy that already has battle history would make its logged fights
    // mean something different after the fact (per-battle HP vs. one shared pool) and could strand
    // an in-progress battle mid-fight under the other mode's rules. Compared against the RESOLVED
    // mode (not raw body.battleMode) so an omitted field is never mistaken for a change.
    return { ok: false, message: 'Battle mode cannot change once this enemy has been fought' }
  }
  if (existing && existing.hasBattles && rank !== existing.rank) {
    // Same reasoning as the battleMode lock just above: the rank-scoped achievement criteria
    // (cmoonGoonsDefeatedGte etc., see evaluateUserAgainstAchievement) count wins by joining
    // live against this member's CURRENT rank, not a per-battle snapshot — re-ranking a member
    // after it's been fought would silently reclassify every past win under the new rank.
    return { ok: false, message: 'Rank cannot change once this enemy has been fought' }
  }
  if (!isValidMinPriorDefeats(minPriorDefeats)) {
    return { ok: false, message: `Minimum prior defeats must be a whole number between ${MIN_PRIOR_DEFEATS_MIN} and ${MIN_PRIOR_DEFEATS_MAX}` }
  }
  if (!isValidOccurrencePercent(occurrencePercent)) {
    return { ok: false, message: `Occurrence weight must be a whole number between ${OCCURRENCE_PERCENT_MIN} and ${OCCURRENCE_PERCENT_MAX}` }
  }
  if (!isValidMaxHp(maxHp)) {
    return { ok: false, message: `Max HP must be a whole number between ${MAX_HP_MIN} and ${MAX_HP_MAX}` }
  }
  if (!isValidCMoonPointsReward(cMoonPointsReward)) {
    return { ok: false, message: `cMoon points reward must be a whole number between ${CMOON_POINTS_REWARD_MIN} and ${CMOON_POINTS_REWARD_MAX}` }
  }
  if (!isValidCritChance(critChanceAgainstPercent)) {
    return { ok: false, message: `Critical hit chance against this enemy must be a whole number between ${CRIT_CHANCE_MIN} and ${CRIT_CHANCE_MAX}` }
  }
  if (!isValidCritChance(critChanceFromPercent)) {
    return { ok: false, message: `Critical hit chance from this enemy must be a whole number between ${CRIT_CHANCE_MIN} and ${CRIT_CHANCE_MAX}` }
  }
  if (!isValidAttackAccuracyPercent(attackAccuracyPercent)) {
    return { ok: false, message: `Attack accuracy must be a whole number between ${ATTACK_ACCURACY_PERCENT_MIN} and ${ATTACK_ACCURACY_PERCENT_MAX}` }
  }
  if (!isValidBaseDamage(baseDamage)) {
    return { ok: false, message: `Base damage must be a whole number between ${BASE_DAMAGE_MIN} and ${BASE_DAMAGE_MAX}` }
  }
  if (!isValidAttackChance(attackChancePercent)) {
    return { ok: false, message: `Attack chance must be a whole number between ${ATTACK_CHANCE_MIN} and ${ATTACK_CHANCE_MAX}` }
  }
  if (!isValidPityThreshold(pityThreshold)) {
    return { ok: false, message: `Pity threshold must be a whole number between ${PITY_THRESHOLD_MIN} and ${PITY_THRESHOLD_MAX}` }
  }
  if (!isValidFirstWinBonusPoints(firstWinBonusPoints)) {
    return { ok: false, message: `First-win bonus points must be a whole number between ${FIRST_WIN_BONUS_POINTS_MIN} and ${FIRST_WIN_BONUS_POINTS_MAX}` }
  }
  if (active === null) {
    return { ok: false, message: 'Active must be true or false' }
  }
  if (!isValidSortOrder(sortOrder)) {
    return { ok: false, message: `Sort order must be a whole number between ${SORT_ORDER_MIN} and ${SORT_ORDER_MAX}` }
  }
  if (isRaidBoss === null) {
    return { ok: false, message: 'Raid boss must be true or false' }
  }
  // A raid boss is meant to be a headline fight — see isRaidBoss's own schema comment. Enforced
  // here rather than the database so an admin gets an immediate, specific message.
  if (isRaidBoss && rank !== 'FINAL_BOSS') {
    return { ok: false, message: 'Only a Final Boss can be made a raid boss' }
  }
  if (raidAnnouncementText && raidAnnouncementText.length > RAID_ANNOUNCEMENT_MAX_LENGTH) {
    return { ok: false, message: `Raid announcement must be ${RAID_ANNOUNCEMENT_MAX_LENGTH} characters or fewer` }
  }
  if (raidOneTime === null) {
    return { ok: false, message: 'One-time raid boss must be true or false' }
  }
  if (!Number.isInteger(raidCooldownMinutes) || raidCooldownMinutes < RAID_COOLDOWN_MINUTES_MIN || raidCooldownMinutes > RAID_COOLDOWN_MINUTES_MAX) {
    return { ok: false, message: `Raid cooldown must be a whole number of minutes between ${RAID_COOLDOWN_MINUTES_MIN} and ${RAID_COOLDOWN_MINUTES_MAX}` }
  }
  if (!Number.isInteger(maxParticipants) || maxParticipants < MAX_PARTICIPANTS_MIN || maxParticipants > MAX_PARTICIPANTS_MAX) {
    return { ok: false, message: `Max participants must be a whole number between ${MAX_PARTICIPANTS_MIN} and ${MAX_PARTICIPANTS_MAX}` }
  }
  if (!Number.isInteger(raidRoundLimit) || raidRoundLimit < RAID_ROUND_LIMIT_MIN || raidRoundLimit > RAID_ROUND_LIMIT_MAX) {
    return { ok: false, message: `Raid round limit must be a whole number between ${RAID_ROUND_LIMIT_MIN} and ${RAID_ROUND_LIMIT_MAX}` }
  }
  if (windUpEnabled === null) {
    return { ok: false, message: 'windUpEnabled must be true or false' }
  }
  if (elementId === undefined) {
    return { ok: false, message: 'elementId must be a string id' }
  }
  if (overrideMapId === undefined) {
    return { ok: false, message: 'overrideMapId must be a string id' }
  }
  if (catchable === null) {
    return { ok: false, message: 'Catchable must be true or false' }
  }
  if (!isValidCatchRatePercent(catchRatePercent)) {
    return { ok: false, message: `Catch rate must be a whole number between ${CATCH_RATE_PERCENT_MIN} and ${CATCH_RATE_PERCENT_MAX}` }
  }
  if (raidPhasesEnabled === null) return { ok: false, message: 'Raid phases enabled must be true or false' }
  if (!isValidIntInRange(raidPhaseAttackChanceStep, RAID_PHASE_ATTACK_CHANCE_STEP_MIN, RAID_PHASE_ATTACK_CHANCE_STEP_MAX)) {
    return { ok: false, message: `Phase attack-chance step must be a whole number between ${RAID_PHASE_ATTACK_CHANCE_STEP_MIN} and ${RAID_PHASE_ATTACK_CHANCE_STEP_MAX}` }
  }
  if (!isValidIntInRange(raidPhaseBaseDamageStep, RAID_PHASE_BASE_DAMAGE_STEP_MIN, RAID_PHASE_BASE_DAMAGE_STEP_MAX)) {
    return { ok: false, message: `Phase base-damage step must be a whole number between ${RAID_PHASE_BASE_DAMAGE_STEP_MIN} and ${RAID_PHASE_BASE_DAMAGE_STEP_MAX}` }
  }
  if (!isValidIntInRange(raidPhaseStaggerRounds, RAID_PHASE_STAGGER_ROUNDS_MIN, RAID_PHASE_STAGGER_ROUNDS_MAX)) {
    return { ok: false, message: `Phase stagger rounds must be a whole number between ${RAID_PHASE_STAGGER_ROUNDS_MIN} and ${RAID_PHASE_STAGGER_ROUNDS_MAX}` }
  }
  if (!isValidIntInRange(raidPhaseStaggerDamageBonus, RAID_PHASE_STAGGER_DAMAGE_BONUS_MIN, RAID_PHASE_STAGGER_DAMAGE_BONUS_MAX)) {
    return { ok: false, message: `Phase stagger damage bonus must be a whole number between ${RAID_PHASE_STAGGER_DAMAGE_BONUS_MIN} and ${RAID_PHASE_STAGGER_DAMAGE_BONUS_MAX}` }
  }
  if (raidMomentumEnabled === null) return { ok: false, message: 'Raid momentum enabled must be true or false' }
  if (!isValidIntInRange(raidMomentumHitsToCharge, RAID_MOMENTUM_HITS_TO_CHARGE_MIN, RAID_MOMENTUM_HITS_TO_CHARGE_MAX)) {
    return { ok: false, message: `Momentum hits-to-charge must be a whole number between ${RAID_MOMENTUM_HITS_TO_CHARGE_MIN} and ${RAID_MOMENTUM_HITS_TO_CHARGE_MAX}` }
  }
  if (!isValidIntInRange(raidMomentumDamageBonus, RAID_MOMENTUM_DAMAGE_BONUS_MIN, RAID_MOMENTUM_DAMAGE_BONUS_MAX)) {
    return { ok: false, message: `Momentum damage bonus must be a whole number between ${RAID_MOMENTUM_DAMAGE_BONUS_MIN} and ${RAID_MOMENTUM_DAMAGE_BONUS_MAX}` }
  }
  if (!isValidIntInRange(raidMomentumDurationRounds, RAID_MOMENTUM_DURATION_ROUNDS_MIN, RAID_MOMENTUM_DURATION_ROUNDS_MAX)) {
    return { ok: false, message: `Momentum duration must be a whole number between ${RAID_MOMENTUM_DURATION_ROUNDS_MIN} and ${RAID_MOMENTUM_DURATION_ROUNDS_MAX}` }
  }
  if (raidEnrageEnabled === null) return { ok: false, message: 'Raid enrage enabled must be true or false' }
  if (!isValidIntInRange(raidEnrageAfterRounds, RAID_ENRAGE_AFTER_ROUNDS_MIN, RAID_ENRAGE_AFTER_ROUNDS_MAX)) {
    return { ok: false, message: `Enrage round threshold must be a whole number between ${RAID_ENRAGE_AFTER_ROUNDS_MIN} and ${RAID_ENRAGE_AFTER_ROUNDS_MAX}` }
  }
  if (!isValidIntInRange(raidEnrageAttackChanceStep, RAID_ENRAGE_ATTACK_CHANCE_STEP_MIN, RAID_ENRAGE_ATTACK_CHANCE_STEP_MAX)) {
    return { ok: false, message: `Enrage attack-chance step must be a whole number between ${RAID_ENRAGE_ATTACK_CHANCE_STEP_MIN} and ${RAID_ENRAGE_ATTACK_CHANCE_STEP_MAX}` }
  }
  if (!isValidIntInRange(raidEnrageBaseDamageStep, RAID_ENRAGE_BASE_DAMAGE_STEP_MIN, RAID_ENRAGE_BASE_DAMAGE_STEP_MAX)) {
    return { ok: false, message: `Enrage base-damage step must be a whole number between ${RAID_ENRAGE_BASE_DAMAGE_STEP_MIN} and ${RAID_ENRAGE_BASE_DAMAGE_STEP_MAX}` }
  }
  if (raidUltimateEnabled === null) return { ok: false, message: 'Raid ultimate enabled must be true or false' }
  if (!isValidIntInRange(raidUltimateEveryRounds, RAID_ULTIMATE_EVERY_ROUNDS_MIN, RAID_ULTIMATE_EVERY_ROUNDS_MAX)) {
    return { ok: false, message: `Ultimate round interval must be a whole number between ${RAID_ULTIMATE_EVERY_ROUNDS_MIN} and ${RAID_ULTIMATE_EVERY_ROUNDS_MAX}` }
  }
  if (!isValidIntInRange(raidUltimateBaseDamage, RAID_ULTIMATE_BASE_DAMAGE_MIN, RAID_ULTIMATE_BASE_DAMAGE_MAX)) {
    return { ok: false, message: `Ultimate base damage must be a whole number between ${RAID_ULTIMATE_BASE_DAMAGE_MIN} and ${RAID_ULTIMATE_BASE_DAMAGE_MAX}` }
  }
  if (!isValidIntInRange(raidUltimateTelegraphRounds, RAID_ULTIMATE_TELEGRAPH_ROUNDS_MIN, RAID_ULTIMATE_TELEGRAPH_ROUNDS_MAX)) {
    return { ok: false, message: `Ultimate telegraph rounds must be a whole number between ${RAID_ULTIMATE_TELEGRAPH_ROUNDS_MIN} and ${RAID_ULTIMATE_TELEGRAPH_ROUNDS_MAX}` }
  }
  if (raidUltimateEnabled && raidUltimateTelegraphRounds >= raidUltimateEveryRounds) {
    return { ok: false, message: 'Ultimate telegraph rounds must be fewer than the round interval, or the telegraph would never clear before the next one fires' }
  }
  if (raidTeamComboEnabled === null) return { ok: false, message: 'Raid team combo enabled must be true or false' }
  if (!isValidIntInRange(raidTeamComboMinHitters, RAID_TEAM_COMBO_MIN_HITTERS_MIN, RAID_TEAM_COMBO_MIN_HITTERS_MAX)) {
    return { ok: false, message: `Team combo minimum hitters must be a whole number between ${RAID_TEAM_COMBO_MIN_HITTERS_MIN} and ${RAID_TEAM_COMBO_MIN_HITTERS_MAX}` }
  }
  if (!isValidIntInRange(raidTeamComboBonusDamage, RAID_TEAM_COMBO_BONUS_DAMAGE_MIN, RAID_TEAM_COMBO_BONUS_DAMAGE_MAX)) {
    return { ok: false, message: `Team combo bonus damage must be a whole number between ${RAID_TEAM_COMBO_BONUS_DAMAGE_MIN} and ${RAID_TEAM_COMBO_BONUS_DAMAGE_MAX}` }
  }
  if (!isValidIntInRange(raidDamageBonus, RAID_DAMAGE_BONUS_MIN, RAID_DAMAGE_BONUS_MAX)) {
    return { ok: false, message: `Raid damage bonus must be a whole number between ${RAID_DAMAGE_BONUS_MIN} and ${RAID_DAMAGE_BONUS_MAX}` }
  }
  if (raidMilestonesEnabled === null) return { ok: false, message: 'Raid milestones enabled must be true or false' }
  if (raidSizeScalingEnabled === null) return { ok: false, message: 'Raid size scaling enabled must be true or false' }
  if (!isValidIntInRange(raidSizeScalingMinPercent, RAID_SIZE_SCALING_MIN_PERCENT_MIN, RAID_SIZE_SCALING_MIN_PERCENT_MAX)) {
    return { ok: false, message: `Party-size scaling minimum percent must be a whole number between ${RAID_SIZE_SCALING_MIN_PERCENT_MIN} and ${RAID_SIZE_SCALING_MIN_PERCENT_MAX}` }
  }
  if (raidDifficultyTiersEnabled === null) return { ok: false, message: 'Raid difficulty tiers enabled must be true or false' }
  for (const [value, label] of [
    [raidDifficultyEasyPercent, 'Easy'], [raidDifficultyMediumPercent, 'Medium'], [raidDifficultyHardPercent, 'Hard'],
  ]) {
    if (!isValidIntInRange(value, RAID_DIFFICULTY_PERCENT_MIN, RAID_DIFFICULTY_PERCENT_MAX)) {
      return { ok: false, message: `${label} difficulty percent must be a whole number between ${RAID_DIFFICULTY_PERCENT_MIN} and ${RAID_DIFFICULTY_PERCENT_MAX}` }
    }
  }

  return {
    ok: true,
    data: {
      factionId, name, maxHp, battleMode, rank, minPriorDefeats, occurrencePercent, cMoonPointsReward,
      critChanceAgainstPercent, critChanceFromPercent, attackAccuracyPercent, baseDamage, elementId, attackChancePercent, pityThreshold, firstWinBonusPoints,
      active, sortOrder,
      isRaidBoss, raidAnnouncementText, raidOneTime, raidCooldownMinutes, maxParticipants, raidRoundLimit, windUpEnabled, overrideMapId,
      catchable, catchRatePercent,
      raidPhasesEnabled, raidPhaseAttackChanceStep, raidPhaseBaseDamageStep, raidPhaseStaggerRounds, raidPhaseStaggerDamageBonus,
      raidMomentumEnabled, raidMomentumHitsToCharge, raidMomentumDamageBonus, raidMomentumDurationRounds,
      raidEnrageEnabled, raidEnrageAfterRounds, raidEnrageAttackChanceStep, raidEnrageBaseDamageStep,
      raidUltimateEnabled, raidUltimateEveryRounds, raidUltimateBaseDamage, raidUltimateTelegraphRounds,
      raidTeamComboEnabled, raidTeamComboMinHitters, raidTeamComboBonusDamage,
      raidDamageBonus, raidMilestonesEnabled,
      raidSizeScalingEnabled, raidSizeScalingMinPercent,
      raidDifficultyTiersEnabled, raidDifficultyEasyPercent, raidDifficultyMediumPercent, raidDifficultyHardPercent,
    },
  }
}

// Create-only, same shape/convention as parseRewardBody above (add-row/remove-row, no in-place
// edit) — see CMoonEnemyWindUpMove's own schema comment for the occurrencePercent/bonus fields.
export function parseWindUpMoveBody(body) {
  const telegraphMessage = typeof body?.telegraphMessage === 'string' ? body.telegraphMessage.trim() : ''
  if (!telegraphMessage || telegraphMessage.length > WIND_UP_TELEGRAPH_MESSAGE_MAX_LENGTH) {
    return { ok: false, message: `Telegraph message is required (max ${WIND_UP_TELEGRAPH_MESSAGE_MAX_LENGTH} characters)` }
  }
  const direction = typeof body?.direction === 'string' ? body.direction.trim() : ''
  if (!WIND_UP_DIRECTIONS.includes(direction)) {
    return { ok: false, message: `Direction must be one of ${WIND_UP_DIRECTIONS.join(', ')}` }
  }
  const occurrencePercent = toNumber(body?.occurrencePercent)
  if (!Number.isInteger(occurrencePercent) || occurrencePercent < WIND_UP_OCCURRENCE_PERCENT_MIN || occurrencePercent > WIND_UP_OCCURRENCE_PERCENT_MAX) {
    return { ok: false, message: `Occurrence chance must be a whole number between ${WIND_UP_OCCURRENCE_PERCENT_MIN} and ${WIND_UP_OCCURRENCE_PERCENT_MAX}` }
  }
  const bonusType = typeof body?.bonusType === 'string' ? body.bonusType.trim() : ''
  if (!WIND_UP_BONUS_TYPES.includes(bonusType)) {
    return { ok: false, message: `Bonus type must be one of ${WIND_UP_BONUS_TYPES.join(', ')}` }
  }
  const bonusAmount = toNumber(body?.bonusAmount)
  if (!Number.isInteger(bonusAmount) || bonusAmount < WIND_UP_BONUS_AMOUNT_MIN || bonusAmount > WIND_UP_BONUS_AMOUNT_MAX) {
    return { ok: false, message: `Bonus amount must be a whole number between ${WIND_UP_BONUS_AMOUNT_MIN} and ${WIND_UP_BONUS_AMOUNT_MAX}` }
  }

  return { ok: true, data: { telegraphMessage, direction, occurrencePercent, bonusType, bonusAmount } }
}

// Create-only (reward rows are added/removed whole, never partially patched — see
// cmoon-enemy-members/[id]/rewards.post.js), so there's no `existing` parameter. Enforces the
// exactly-one-id-matching-rewardType rule here, since Prisma can't: the id field for the chosen
// type must be set, and the other three must be absent/null/''. Existence of the referenced
// cToon/avatar/background/pack is the caller's DB check.
export function parseRewardBody(body) {
  const rewardType = typeof body?.rewardType === 'string' ? body.rewardType.trim() : ''
  if (!isValidRewardType(rewardType)) {
    return { ok: false, message: 'Reward type must be CTOON, AVATAR, BACKGROUND, POINTS, or PACK' }
  }

  const ids = {}
  for (const field of REWARD_ID_FIELDS) {
    const parsed = toOptionalId(body?.[field])
    if (parsed === undefined) return { ok: false, message: `${field} must be a string id` }
    ids[field] = parsed
  }
  // POINTS has no id column at all (see REWARD_ID_FIELD's own comment) — wantField is undefined
  // for it, so it's required to carry NONE of the three id fields rather than exactly one.
  const wantField = REWARD_ID_FIELD[rewardType]
  if (wantField) {
    if (!ids[wantField]) {
      return { ok: false, message: `${wantField} is required when the reward type is ${rewardType}` }
    }
    const extra = REWARD_ID_FIELDS.filter(f => f !== wantField && ids[f])
    if (extra.length) {
      return { ok: false, message: `Reward type ${rewardType} must set only ${wantField} (got ${extra.join(', ')} too)` }
    }
  } else {
    const extra = REWARD_ID_FIELDS.filter(f => ids[f])
    if (extra.length) {
      return { ok: false, message: `Reward type ${rewardType} must not set ${extra.join(', ')}` }
    }
  }

  // Required, no silent default: this is the one number that decides how often a prize drops,
  // so an omitted value is far more likely a client bug than a deliberate "use 10%".
  const dropChancePercent = toNumber(body?.dropChancePercent)
  if (!isValidDropChance(dropChancePercent)) {
    return { ok: false, message: `Drop chance must be a number between ${DROP_CHANCE_MIN} and ${DROP_CHANCE_MAX}` }
  }

  // quantity means a copy count for cToons/packs, a points amount for POINTS (see the schema
  // comment + buildGrantableReward), and is otherwise stored as 1 regardless of the body (avatars/
  // backgrounds), so a stray value from the client can't leave a misleading number in the admin
  // list.
  let quantity = REWARD_QUANTITY_DEFAULT
  if ((rewardType === 'CTOON' || rewardType === 'PACK') && body?.quantity !== undefined) {
    quantity = toNumber(body.quantity)
    if (!isValidRewardQuantity(quantity)) {
      return { ok: false, message: `Quantity must be a whole number between ${REWARD_QUANTITY_MIN} and ${REWARD_QUANTITY_MAX}` }
    }
  } else if (rewardType === 'POINTS') {
    // Required, no silent default — same reasoning as dropChancePercent above: an admin adding a
    // points prize with no amount is far more likely a mistake than a deliberate "0 points".
    quantity = toNumber(body?.quantity)
    if (!isValidPointsAmount(quantity)) {
      return { ok: false, message: `Points amount must be a whole number between ${POINTS_REWARD_MIN} and ${POINTS_REWARD_MAX}` }
    }
  }

  return {
    ok: true,
    data: {
      rewardType,
      ctoonId: ids.ctoonId,
      avatarId: ids.avatarId,
      backgroundId: ids.backgroundId,
      packId: ids.packId,
      dropChancePercent,
      quantity,
    },
  }
}

// Validates the body for adding ONE CMoonEnemyMemberSpecialAttack override row — see that model's
// own schema comment and pickEnemySpecialAttack in cmoonEnemyBattle.js for why this exists at all
// (a member with any of these always uses this pool instead of its faction's single shared
// attack). Same add-one/remove-one shape as parseRewardBody above, just simpler: there's no
// type-conditional id to resolve, only a required specialAttackId and an optional relative weight.
export function parseMemberSpecialAttackBody(body) {
  const specialAttackId = toOptionalId(body?.specialAttackId)
  if (!specialAttackId) {
    return { ok: false, message: 'specialAttackId is required' }
  }

  // Same "not a percent out of 100, never required to sum to 100" relative-weight semantics as
  // CMoonEnemyMember.occurrencePercent — reuses that column's own bounds (OCCURRENCE_PERCENT_MIN/
  // MAX) rather than inventing a separate range for what is the same kind of knob. The default
  // (100, not OCCURRENCE_PERCENT_DEFAULT's 50) matches CMoonEnemyMemberSpecialAttack.usePercent's
  // own schema default exactly — a single row with no weight specified should be "the only
  // candidate" in every practical sense, same as a member with just one configured.
  let usePercent = 100
  if (body?.usePercent !== undefined) {
    usePercent = toNumber(body.usePercent)
    if (!isValidOccurrencePercent(usePercent)) {
      return { ok: false, message: `Use weight must be a whole number between ${OCCURRENCE_PERCENT_MIN} and ${OCCURRENCE_PERCENT_MAX}` }
    }
  }

  return { ok: true, data: { specialAttackId, usePercent } }
}

// Narrows an already-eligible candidate list (consider.post.js has already applied active/
// defeated/minPriorDefeats/raid-availability filtering before calling this) down to just the
// highest CMoonEnemyRank tier actually present, when GlobalGameConfig.cMoonEnemyHigherTierFirst
// is on — "the highest enemy available to the player takes precedence," i.e. a full pre-filter,
// not merely extra weight. `candidates` need only have a `rank` field. Returns the input
// unchanged when the toggle is off or the list is empty (nothing to narrow).
export function filterToHighestRank(candidates, higherTierFirst) {
  if (!higherTierFirst || !candidates.length) return candidates
  let topIndex = -1
  for (const c of candidates) {
    const idx = ENEMY_RANKS.indexOf(c.rank)
    if (idx > topIndex) topIndex = idx
  }
  if (topIndex < 0) return candidates
  const topRank = ENEMY_RANKS[topIndex]
  return candidates.filter(c => c.rank === topRank)
}

// Weighted "roulette wheel" pick by occurrencePercent (see that column's own schema comment — a
// relative weight, not a probability out of 100). `candidates` need only have an `occurrencePercent`
// field; a missing/invalid weight is clamped to OCCURRENCE_PERCENT_MIN rather than treated as 0, so
// one malformed row can never zero out its own chance entirely or, worse, make every weight in the
// pool 0 (which would make a plain uniform fallback silently kick in and defeat the whole feature).
// Returns null for an empty list — same "caller decides what 'nothing offered' means" contract
// consider.post.js already has for its own empty-candidates check.
export function pickWeightedEnemy(candidates) {
  if (!candidates.length) return null
  const weights = candidates.map(c => {
    const w = Number(c.occurrencePercent)
    return Number.isFinite(w) && w >= OCCURRENCE_PERCENT_MIN ? w : OCCURRENCE_PERCENT_MIN
  })
  const total = weights.reduce((sum, w) => sum + w, 0)
  let roll = Math.random() * total
  for (let i = 0; i < candidates.length; i++) {
    roll -= weights[i]
    if (roll <= 0) return candidates[i]
  }
  // Floating-point rounding can in principle leave `roll` fractionally positive after the last
  // subtraction — the last candidate is the correct pick either way (its slice is what was left).
  return candidates[candidates.length - 1]
}

// Whether a given member is still locked for this viewer — the one gate both
// server/api/cmoon/enemies.get.js (the roster list) and server/api/cmoon/enemies/[id]/drops.get.js
// (the per-enemy drop-info modal) must agree on byte-for-byte, since a locked member's name/art/
// drops are meant to be withheld entirely (see enemies.get.js's own header comment on why) — two
// independently-drifting copies of this check would risk the drops endpoint leaking a member the
// roster itself still hides. A raid boss's own gate is solo-only (see personalWinCount's own
// comment at its enemies.get.js call site for why a shared raid win mustn't unlock it faster).
export function isEnemyMemberLocked(member, { personalWinCount, personalSoloWinCount }) {
  const myWinCount = member.isRaidBoss ? personalSoloWinCount : personalWinCount
  return myWinCount < member.minPriorDefeats
}

// How many NON-raid solo battles this player has actually started within the last `windowHours`
// — the number GlobalGameConfig.cMoonEnemySpawnCapCount is measured against. Counted straight
// from CMoonEnemyBattle (the real battle rows, raid synthetic rows excluded via raidId: null)
// rather than the separate CMoonEnemyPopupLog side table, so the cap can never under-count if that
// log and the battles ever drift apart. Shared by consider.post.js (narrows the offer pool) and
// start.post.js (authoritative backstop at "Fight!" time) so both measure it identically.
export async function countRecentSoloStarts(db, userId, windowHours) {
  const hours = Number(windowHours) > 0 ? Number(windowHours) : 4
  const windowStart = new Date(Date.now() - hours * 60 * 60 * 1000)
  return db.cMoonEnemyBattle.count({ where: { userId, raidId: null, startedAt: { gte: windowStart } } })
}

// When a player at the non-raid spawn cap gets their next solo slot back. `startTimes` are the
// startedAt values of their solo battles inside the current window (any order). Returns null when
// the cap is off or they're still under it; otherwise the moment enough of those starts age out of
// the window to drop the count below the cap. Pure so the onboarding countdown can be unit-tested
// against the same rule consider.post.js enforces via countRecentSoloStarts.
export function nextSoloSlotAt(startTimes, capCount, windowHours) {
  if (!capCount || capCount <= 0) return null
  const times = startTimes.map(t => new Date(t).getTime()).sort((a, b) => a - b)
  if (times.length < capCount) return null
  const hours = Number(windowHours) > 0 ? Number(windowHours) : 4
  return new Date(times[times.length - capCount] + hours * 60 * 60 * 1000)
}

// Narrows the candidate pool to raid bosses only once a player has hit GlobalGameConfig's
// cMoonEnemySpawnCapCount within the last cMoonEnemySpawnCapWindowHours — see that field's own
// schema comment for why raid bosses are exempt. `capCount <= 0` means "no cap," a no-op; so does
// `recentNonRaidCount < capCount` (still under the limit). consider.post.js is the only caller —
// it already bails out with "nothing offered" if this empties the pool.
export function filterCappedNonRaidCandidates(candidates, recentNonRaidCount, capCount) {
  if (!capCount || capCount <= 0 || recentNonRaidCount < capCount) return candidates
  return candidates.filter(c => c.isRaidBoss)
}

// ── Special attacks (CMoonSpecialAttack) — see that model's own schema comment ──────────────
export const SPECIAL_ATTACK_NAME_MAX_LENGTH = 60
export const SPECIAL_ATTACK_DESCRIPTION_MAX_LENGTH = 300
export const SPECIAL_ATTACK_EFFECT_TYPES = [
  'DAMAGE_OPPONENT', 'HEAL_SELF', 'PARALYZE_OPPONENT', 'LOWER_OPPONENT_ATTACK', 'RAISE_ALLY_ATTACK',
  'REFLECT_DAMAGE', 'SIPHON_HEALTH',
  // Raid-only — see cmoonEnemyRaid.js's own header comment for why a solo battle's resolveRound
  // has no case for any of these three (the attack still fires and announces, just no mechanical
  // effect there).
  'POISON_OPPONENT', 'CLEANSE_SELF', 'SHIELD_PARTY',
  // Raid + PvP (not solo) — revives a knocked-out teammate, see CMoonSpecialAttackEffectType.
  // REVIVE_ALLY's own schema comment.
  'REVIVE_ALLY',
  // Raid-only, PLAYER-only — redirects the boss's shared attack onto the caster alone for the
  // round, protecting everyone else. See CMoonSpecialAttackEffectType.TAUNT's own schema comment.
  'TAUNT',
  // Solo-only, the mirror image of the raid-only block above — see CMoonSpecialAttackEffectType.
  // CATCH_ATTEMPT's own schema comment for why neither raid nor PvP has a case for this one.
  'CATCH_ATTEMPT',
]
// Same bound for every effect type, even though they mean different units (damage/heal points,
// paralyze turns, attack-stat delta) — simplest shared cap that comfortably covers each one;
// paralyze in particular is additionally soft-capped by MAX_ROUNDS_SAFETY just by being a count
// of rounds in a battle that can't run forever anyway.
export const SPECIAL_ATTACK_AMOUNT_MIN = 1
export const SPECIAL_ATTACK_AMOUNT_MAX = 999

// Only meaningful for RAISE_ALLY_ATTACK — how many rounds its attack-stat raise lasts in a RAID
// (see CMoonSpecialAttack.raiseDurationRounds' own schema comment; a solo battle ignores this
// entirely). 300 stays the default so an existing RAISE_ALLY_ATTACK attack's behavior doesn't
// meaningfully change until an admin explicitly lowers it.
export const SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_MIN = 1
export const SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_MAX = 300
export const SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_DEFAULT = 300

// Only meaningful for REFLECT_DAMAGE — see CMoonSpecialAttack.reflectPercent's own schema
// comment for why this goes above 100 (up to 500%), unlike siphonPercent below.
export const SPECIAL_ATTACK_REFLECT_PERCENT_MIN = 1
export const SPECIAL_ATTACK_REFLECT_PERCENT_MAX = 500
export const SPECIAL_ATTACK_REFLECT_PERCENT_DEFAULT = 100

// Only meaningful for SIPHON_HEALTH — see CMoonSpecialAttack.siphonPercent's own schema comment.
export const SPECIAL_ATTACK_SIPHON_PERCENT_MIN = 1
export const SPECIAL_ATTACK_SIPHON_PERCENT_MAX = 100
export const SPECIAL_ATTACK_SIPHON_PERCENT_DEFAULT = 50

// Only meaningful for POISON_OPPONENT — see CMoonSpecialAttack.poisonDurationRounds' own schema
// comment.
export const SPECIAL_ATTACK_POISON_DURATION_ROUNDS_MIN = 1
export const SPECIAL_ATTACK_POISON_DURATION_ROUNDS_MAX = 20
export const SPECIAL_ATTACK_POISON_DURATION_ROUNDS_DEFAULT = 3

// Applies to EVERY effectType, unlike every other field above — see
// CMoonSpecialAttack.requiredHitStreak's own schema comment for the captain-boost interaction.
export const SPECIAL_ATTACK_REQUIRED_HIT_STREAK_MIN = 1
export const SPECIAL_ATTACK_REQUIRED_HIT_STREAK_MAX = 10
export const SPECIAL_ATTACK_REQUIRED_HIT_STREAK_DEFAULT = 3

// Applies to EVERY effectType, same as requiredHitStreak above — see
// CMoonSpecialAttack.accuracyPercent's own schema comment.
export const SPECIAL_ATTACK_ACCURACY_PERCENT_MIN = 0
export const SPECIAL_ATTACK_ACCURACY_PERCENT_MAX = 100
export const SPECIAL_ATTACK_ACCURACY_PERCENT_DEFAULT = 100

export function isValidSpecialAttackName(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= SPECIAL_ATTACK_NAME_MAX_LENGTH
}

export function isValidSpecialAttackEffectType(value) {
  return SPECIAL_ATTACK_EFFECT_TYPES.includes(value)
}

export function isValidSpecialAttackAmount(value) {
  return Number.isInteger(value) && value >= SPECIAL_ATTACK_AMOUNT_MIN && value <= SPECIAL_ATTACK_AMOUNT_MAX
}

export function isValidSpecialAttackRaiseDurationRounds(value) {
  return Number.isInteger(value) && value >= SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_MIN && value <= SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_MAX
}

export function isValidSpecialAttackReflectPercent(value) {
  return Number.isInteger(value) && value >= SPECIAL_ATTACK_REFLECT_PERCENT_MIN && value <= SPECIAL_ATTACK_REFLECT_PERCENT_MAX
}

export function isValidSpecialAttackSiphonPercent(value) {
  return Number.isInteger(value) && value >= SPECIAL_ATTACK_SIPHON_PERCENT_MIN && value <= SPECIAL_ATTACK_SIPHON_PERCENT_MAX
}

export function isValidSpecialAttackPoisonDurationRounds(value) {
  return Number.isInteger(value) && value >= SPECIAL_ATTACK_POISON_DURATION_ROUNDS_MIN && value <= SPECIAL_ATTACK_POISON_DURATION_ROUNDS_MAX
}

export function isValidSpecialAttackRequiredHitStreak(value) {
  return Number.isInteger(value) && value >= SPECIAL_ATTACK_REQUIRED_HIT_STREAK_MIN && value <= SPECIAL_ATTACK_REQUIRED_HIT_STREAK_MAX
}

export function isValidSpecialAttackAccuracyPercent(value) {
  return Number.isInteger(value) && value >= SPECIAL_ATTACK_ACCURACY_PERCENT_MIN && value <= SPECIAL_ATTACK_ACCURACY_PERCENT_MAX
}

// Shared by the special-attack create/update endpoints — same `existing`-means-"leave unchanged
// on omit" convention as parseFactionBody above.
export function parseSpecialAttackBody(body, existing) {
  const name = body?.name === undefined
    ? (existing ? existing.name : '')
    : (typeof body.name === 'string' ? body.name.trim() : '')

  let description
  if (body?.description === undefined) {
    description = existing ? existing.description : null
  } else if (body.description === null) {
    description = null
  } else if (typeof body.description === 'string') {
    description = body.description.trim() || null
  } else {
    return { ok: false, message: 'Description must be text' }
  }

  const effectType = body?.effectType === undefined
    ? (existing ? existing.effectType : '')
    : (typeof body.effectType === 'string' ? body.effectType.trim() : '')
  // Ignored/forced for CATCH_ATTEMPT and TAUNT (see those effectTypes' own schema comments —
  // neither "Throw Pokeball" nor a damage redirect deals any damage/heal/etc. of its own, so the
  // usual 1-999 "how much" number means nothing for either one), same "ignore a stale value from
  // switching the dropdown away and back" stance every other effect-specific field below already
  // takes for ITS own effect type.
  const amountRaw = body?.amount === undefined
    ? (existing ? existing.amount : undefined)
    : toNumber(body.amount)
  // Only meaningful for RAISE_ALLY_ATTACK (see that column's own schema comment) — validated
  // below only for that effectType, same "ignore a stale value from switching the dropdown away
  // and back" stance healsAllies takes just below.
  const raiseDurationRoundsRaw = body?.raiseDurationRounds === undefined
    ? (existing ? existing.raiseDurationRounds : SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_DEFAULT)
    : toNumber(body.raiseDurationRounds)
  // Only meaningful for REFLECT_DAMAGE/SIPHON_HEALTH respectively (see those columns' own schema
  // comments) — same "ignore a stale value from switching the dropdown away and back" stance
  // raiseDurationRounds/healsAllies already take above/below.
  const reflectPercentRaw = body?.reflectPercent === undefined
    ? (existing ? existing.reflectPercent : SPECIAL_ATTACK_REFLECT_PERCENT_DEFAULT)
    : toNumber(body.reflectPercent)
  const siphonPercentRaw = body?.siphonPercent === undefined
    ? (existing ? existing.siphonPercent : SPECIAL_ATTACK_SIPHON_PERCENT_DEFAULT)
    : toNumber(body.siphonPercent)
  // Only meaningful for POISON_OPPONENT — same "ignore a stale value from switching the dropdown
  // away and back" stance every other effect-specific field above already takes.
  const poisonDurationRoundsRaw = body?.poisonDurationRounds === undefined
    ? (existing ? existing.poisonDurationRounds : SPECIAL_ATTACK_POISON_DURATION_ROUNDS_DEFAULT)
    : toNumber(body.poisonDurationRounds)
  // Only meaningful for HEAL_SELF/SIPHON_HEALTH/CLEANSE_SELF (see that column's own schema
  // comment) — a truthy value sent alongside any other effectType is silently normalized to false
  // below rather than stored, so a stale client payload (or a leftover value from switching the
  // dropdown away from one of these three and back) can never leave a meaningless flag set on a
  // DAMAGE_OPPONENT/PARALYZE_OPPONENT/etc row.
  const healsAlliesRaw = toBoolean(body?.healsAllies, existing ? !!existing.healsAllies : false)
  // Only meaningful for CLEANSE_SELF — same "ignore/normalize a stale value" stance healsAllies
  // itself just took above.
  const cleanseAlsoHealsRaw = toBoolean(body?.cleanseAlsoHeals, existing ? !!existing.cleanseAlsoHeals : false)
  // Whether a player can choose this attack for themselves — see CMoonSpecialAttack.playerChoice's
  // own schema comment. Independent of effectType, unlike healsAllies above.
  const playerChoice = toBoolean(body?.playerChoice, existing ? !!existing.playerChoice : false)
  // Whether this attack is reachable in cMoon PvP at all — see CMoonSpecialAttack.pvpEligible's own
  // schema comment. Independent of effectType; defaults true (every pre-existing attack stays
  // reachable unless an admin explicitly pulls it).
  const pvpEligible = toBoolean(body?.pvpEligible, existing ? existing.pvpEligible !== false : true)
  // Applies to EVERY effectType, unlike every field above this point — see
  // CMoonSpecialAttack.requiredHitStreak/accuracyPercent's own schema comments.
  const requiredHitStreak = body?.requiredHitStreak === undefined
    ? (existing ? existing.requiredHitStreak : SPECIAL_ATTACK_REQUIRED_HIT_STREAK_DEFAULT)
    : toNumber(body.requiredHitStreak)
  // Ignored/forced for CATCH_ATTEMPT — see that effectType's own schema comment on why there is
  // exactly ONE success roll for a catch attempt (the target member's own catchRatePercent), not
  // this accuracy roll stacked on top of it.
  const accuracyPercentRaw = body?.accuracyPercent === undefined
    ? (existing ? existing.accuracyPercent : SPECIAL_ATTACK_ACCURACY_PERCENT_DEFAULT)
    : toNumber(body.accuracyPercent)

  if (!isValidSpecialAttackName(name)) {
    return { ok: false, message: `Name is required (max ${SPECIAL_ATTACK_NAME_MAX_LENGTH} characters)` }
  }
  if (description !== null && description.length > SPECIAL_ATTACK_DESCRIPTION_MAX_LENGTH) {
    return { ok: false, message: `Description must be ${SPECIAL_ATTACK_DESCRIPTION_MAX_LENGTH} characters or fewer` }
  }
  if (!isValidSpecialAttackEffectType(effectType)) {
    return { ok: false, message: `Effect must be one of ${SPECIAL_ATTACK_EFFECT_TYPES.join(', ')}` }
  }
  if (effectType !== 'CATCH_ATTEMPT' && effectType !== 'TAUNT' && !isValidSpecialAttackAmount(amountRaw)) {
    return { ok: false, message: `Amount must be a whole number between ${SPECIAL_ATTACK_AMOUNT_MIN} and ${SPECIAL_ATTACK_AMOUNT_MAX}` }
  }
  if (effectType === 'RAISE_ALLY_ATTACK' && !isValidSpecialAttackRaiseDurationRounds(raiseDurationRoundsRaw)) {
    return { ok: false, message: `Raise duration must be a whole number of rounds between ${SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_MIN} and ${SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_MAX}` }
  }
  if (effectType === 'REFLECT_DAMAGE' && !isValidSpecialAttackReflectPercent(reflectPercentRaw)) {
    return { ok: false, message: `Reflect percent must be a whole number between ${SPECIAL_ATTACK_REFLECT_PERCENT_MIN} and ${SPECIAL_ATTACK_REFLECT_PERCENT_MAX}` }
  }
  if (effectType === 'SIPHON_HEALTH' && !isValidSpecialAttackSiphonPercent(siphonPercentRaw)) {
    return { ok: false, message: `Siphon percent must be a whole number between ${SPECIAL_ATTACK_SIPHON_PERCENT_MIN} and ${SPECIAL_ATTACK_SIPHON_PERCENT_MAX}` }
  }
  if (effectType === 'POISON_OPPONENT' && !isValidSpecialAttackPoisonDurationRounds(poisonDurationRoundsRaw)) {
    return { ok: false, message: `Poison duration must be a whole number of rounds between ${SPECIAL_ATTACK_POISON_DURATION_ROUNDS_MIN} and ${SPECIAL_ATTACK_POISON_DURATION_ROUNDS_MAX}` }
  }
  if (healsAlliesRaw === null) {
    return { ok: false, message: 'healsAllies must be true or false' }
  }
  if (cleanseAlsoHealsRaw === null) {
    return { ok: false, message: 'cleanseAlsoHeals must be true or false' }
  }
  if (playerChoice === null) {
    return { ok: false, message: 'playerChoice must be true or false' }
  }
  if (pvpEligible === null) {
    return { ok: false, message: 'pvpEligible must be true or false' }
  }
  if (!isValidSpecialAttackRequiredHitStreak(requiredHitStreak)) {
    return { ok: false, message: `Required hit streak must be a whole number between ${SPECIAL_ATTACK_REQUIRED_HIT_STREAK_MIN} and ${SPECIAL_ATTACK_REQUIRED_HIT_STREAK_MAX}` }
  }
  if (effectType !== 'CATCH_ATTEMPT' && !isValidSpecialAttackAccuracyPercent(accuracyPercentRaw)) {
    return { ok: false, message: `Accuracy percent must be a whole number between ${SPECIAL_ATTACK_ACCURACY_PERCENT_MIN} and ${SPECIAL_ATTACK_ACCURACY_PERCENT_MAX}` }
  }
  // REVIVE_ALLY reuses this same field as "revive one random knocked-out ally (off) vs. every
  // knocked-out ally (on)" — see CMoonSpecialAttackEffectType.REVIVE_ALLY's own schema comment.
  const healsAllies = (effectType === 'HEAL_SELF' || effectType === 'SIPHON_HEALTH' || effectType === 'CLEANSE_SELF' || effectType === 'REVIVE_ALLY') ? healsAlliesRaw : false
  const cleanseAlsoHeals = effectType === 'CLEANSE_SELF' ? cleanseAlsoHealsRaw : false
  const raiseDurationRounds = effectType === 'RAISE_ALLY_ATTACK' ? raiseDurationRoundsRaw : SPECIAL_ATTACK_RAISE_DURATION_ROUNDS_DEFAULT
  const reflectPercent = effectType === 'REFLECT_DAMAGE' ? reflectPercentRaw : SPECIAL_ATTACK_REFLECT_PERCENT_DEFAULT
  const siphonPercent = effectType === 'SIPHON_HEALTH' ? siphonPercentRaw : SPECIAL_ATTACK_SIPHON_PERCENT_DEFAULT
  const poisonDurationRounds = effectType === 'POISON_OPPONENT' ? poisonDurationRoundsRaw : SPECIAL_ATTACK_POISON_DURATION_ROUNDS_DEFAULT
  // Fixed, ignored values for CATCH_ATTEMPT — see amountRaw/accuracyPercentRaw's own comments
  // above for why neither the usual "how much" nor "chance this cast lands" number applies here.
  // TAUNT shares the same "no magnitude" treatment for amount (still a NOT NULL column, so it
  // needs SOME stored value) but, unlike CATCH_ATTEMPT, keeps its own real accuracyPercent — a
  // taunt that misses its own accuracy roll protects nobody, same as any other special attack.
  const amount = (effectType === 'CATCH_ATTEMPT' || effectType === 'TAUNT') ? 1 : amountRaw
  const accuracyPercent = effectType === 'CATCH_ATTEMPT' ? 100 : accuracyPercentRaw

  return {
    ok: true,
    data: {
      name, description, effectType, amount, healsAllies, playerChoice, pvpEligible, raiseDurationRounds, reflectPercent, siphonPercent,
      poisonDurationRounds, cleanseAlsoHeals, requiredHitStreak, accuracyPercent,
    },
  }
}

// Resolves a member's six battle sound paths, falling back to its faction's own default for
// whichever slot the member left null — see CMoonEnemyFaction's default*SoundPath columns and
// MEMBER_SOUND_SLOTS/FACTION_DEFAULT_SOUND_SLOTS's shared, index-aligned ordering above. `member`
// and `faction` are plain objects with those columns (faction may be null/undefined, same as an
// unfetched relation); never mutates either input. Used by serializeEnemyForClient
// (server/utils/cmoonEnemyBattle.js) and the raid socket's enemy snapshot
// (server/utils/cmoonRaidSocket.js) so solo battles, raids, and both admin previews all resolve
// the fallback identically.
export function resolveMemberSoundPaths(member, faction) {
  const resolved = {}
  for (let i = 0; i < MEMBER_SOUND_SLOTS.length; i++) {
    const memberSlot = MEMBER_SOUND_SLOTS[i]
    const factionSlot = FACTION_DEFAULT_SOUND_SLOTS[i]
    resolved[memberSlot] = member?.[memberSlot] || faction?.[factionSlot] || null
  }
  return resolved
}

// ── Enemy taunts (CMoonEnemyTaunt) — see that model's own schema comment ────────────────────
export const TAUNT_TEXT_MAX_LENGTH = 200
export const TAUNT_TRIGGERS = ['APPEAR', 'CRIT']

export function isValidTauntText(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= TAUNT_TEXT_MAX_LENGTH
}

export function isValidTauntTrigger(value) {
  return TAUNT_TRIGGERS.includes(value)
}

// Shared by the taunt create/update endpoints, same `existing`-means-"leave unchanged on omit"
// convention as parseFactionBody/parseSpecialAttackBody above. `trigger` is deliberately NOT
// editable on update (only create) — same reasoning as parseMemberBody's battleMode lock: a taunt
// already in the APPEAR pool moving to CRIT (or vice versa) would silently change which moment an
// admin's already-reviewed line shows up at. An admin who wants that just deletes and re-adds it.
export function parseTauntBody(body, existing) {
  const trigger = existing
    ? existing.trigger
    : (typeof body?.trigger === 'string' ? body.trigger.trim() : '')
  const text = body?.text === undefined
    ? (existing ? existing.text : '')
    : (typeof body.text === 'string' ? body.text.trim() : '')
  const active = toBoolean(body?.active, existing ? existing.active : true)
  const sortOrder = body?.sortOrder === undefined
    ? (existing ? existing.sortOrder : 0)
    : toNumber(body.sortOrder)

  if (!isValidTauntTrigger(trigger)) {
    return { ok: false, message: `Trigger must be one of ${TAUNT_TRIGGERS.join(', ')}` }
  }
  if (!isValidTauntText(text)) {
    return { ok: false, message: `Text is required (max ${TAUNT_TEXT_MAX_LENGTH} characters)` }
  }
  if (active === null) {
    return { ok: false, message: 'Active must be true or false' }
  }
  if (!isValidSortOrder(sortOrder)) {
    return { ok: false, message: `Sort order must be a whole number between ${SORT_ORDER_MIN} and ${SORT_ORDER_MAX}` }
  }

  return { ok: true, data: existing ? { text, active, sortOrder } : { trigger, text, active, sortOrder } }
}

// ── Mid-fight element shifts (CMoonEnemyElementShift) ───────────────────────────────────────────
// See that model's own schema comment — an admin-authored rule that swaps a member's element at a
// given round number or HP percent, shared by solo battles and raids alike (unlike the raid-only
// "epic feel" mechanics above). Same add-one/remove-one shape as parseMemberSpecialAttackBody.
export const ELEMENT_SHIFT_TRIGGERS = ['ROUND', 'HP_PERCENT']
// Generously up to raid's own round-limit ceiling (RAID_MAX_ROUNDS_SAFETY in cmoonEnemyRaid.js) —
// a solo fight's own MAX_ROUNDS_SAFETY (100, cmoonEnemyBattle.js) is lower, so a ROUND shift an
// admin configures above 100 simply never fires in a solo fight (that one just abandons first),
// never an error: the same row can still fire correctly against a raid boss.
export const ELEMENT_SHIFT_ROUND_MIN = 1
export const ELEMENT_SHIFT_ROUND_MAX = 500
// 1-99: a shift AT 100% would fire before the fight even starts (nothing to "shift" from yet, the
// enemy hasn't taken a scratch), and 0% is after death — detectElementShiftsCrossed never gets a
// chance to see it.
export const ELEMENT_SHIFT_HP_PERCENT_MIN = 1
export const ELEMENT_SHIFT_HP_PERCENT_MAX = 99

export function isValidElementShiftTrigger(value) {
  return ELEMENT_SHIFT_TRIGGERS.includes(value)
}

// The valid range for `value` depends on which trigger kind it's paired with — a bare "between 1
// and 500" would happily accept an HP_PERCENT row of 150, which detectElementShiftsCrossed would
// then simply never cross (pctAfter can't go below 0), silently dead rather than rejected.
export function isValidElementShiftValue(trigger, value) {
  if (!Number.isInteger(value)) return false
  if (trigger === 'ROUND') return value >= ELEMENT_SHIFT_ROUND_MIN && value <= ELEMENT_SHIFT_ROUND_MAX
  if (trigger === 'HP_PERCENT') return value >= ELEMENT_SHIFT_HP_PERCENT_MIN && value <= ELEMENT_SHIFT_HP_PERCENT_MAX
  return false
}

export function parseElementShiftBody(body) {
  const trigger = body?.trigger
  if (!isValidElementShiftTrigger(trigger)) {
    return { ok: false, message: `Trigger must be one of ${ELEMENT_SHIFT_TRIGGERS.join(', ')}` }
  }

  const toElementId = toOptionalId(body?.toElementId)
  if (!toElementId) {
    return { ok: false, message: 'toElementId is required' }
  }

  const value = toNumber(body?.value)
  if (!isValidElementShiftValue(trigger, value)) {
    const [min, max] = trigger === 'ROUND'
      ? [ELEMENT_SHIFT_ROUND_MIN, ELEMENT_SHIFT_ROUND_MAX]
      : [ELEMENT_SHIFT_HP_PERCENT_MIN, ELEMENT_SHIFT_HP_PERCENT_MAX]
    return { ok: false, message: `Value must be a whole number between ${min} and ${max} for this trigger` }
  }

  const sortOrder = body?.sortOrder === undefined ? 0 : toNumber(body.sortOrder)
  if (!isValidSortOrder(sortOrder)) {
    return { ok: false, message: `Sort order must be a whole number between ${SORT_ORDER_MIN} and ${SORT_ORDER_MAX}` }
  }

  return { ok: true, data: { trigger, value, toElementId, sortOrder } }
}
