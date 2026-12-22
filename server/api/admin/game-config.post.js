// server/api/admin/game-config.post.js
import {
  defineEventHandler,
  readBody,
  getRequestHeader,
  createError
} from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { resolveWinPackSettings } from '@/server/utils/ogGtoonsPackReward'
import { invalidateAssets } from '@/server/utils/pokemonBattleAssets'
import { invalidateOgGtoonsConfigCache } from '@/server/utils/ogGtoonsConfig'
import { invalidateClashConfigCache } from '@/server/utils/clashConfig'
import { REVEAL_TIMING_LIMITS } from '~/utils/ogGtoonReveal'
import { isValidDiscordSnowflake } from '@/server/utils/cmoon'
import { MATCH_PAYOUT_FIELDS } from '@/server/utils/gamePoints'

// ── Operation A.S.T.E.R.O.I.D. field tables ──────────────────────────────────────────────
// Kept as data rather than 26 hand-written if-blocks so the validation, the Prisma write and
// the admin change log can all be driven from one list and cannot drift apart.
// The ranges mirror normalizeConfig() in lib/asteroidSim.js.
const ASTEROID_NUMERIC_RANGES = [
  ['asteroidRankedPlaysPerPeriod', 0, 100],
  ['asteroidPointsPerGame',        0, 100000],
  ['asteroidStartingLives',        1, 9],
  ['asteroidStartAsteroids',       1, 12],
  ['asteroidAsteroidsPerWave',     0, 4],
  ['asteroidAsteroidSpeed',        0.2, 4],
  ['asteroidWaveSpeedGrowth',      0, 0.5],
  ['asteroidMaxSpeedMultiplier',   1, 5],
  ['asteroidTurnRate',             1, 24],
  ['asteroidThrustAccel',          0.02, 1],
  ['asteroidMaxShipSpeed',         1, 16],
  ['asteroidShipDrag',             0.9, 1],
  ['asteroidExtraLifeScore',       0, 1000000],
  ['asteroidShipRadius',           4, 40],
  ['asteroidRespawnInvulnTicks',   0, 600],
  ['asteroidPowerupRadius',        5, 40],
  ['asteroidPowerupLifeTicks',     60, 3600],
  ['asteroidLargeRadius',          10, 80],
  ['asteroidMediumRadius',         6, 60],
  ['asteroidSmallRadius',          3, 40],
  // Per-ship weapons. Ranges mirror normalizeConfig() in lib/asteroidSim.js.
  ['asteroidMosqFireInterval',     3, 60],
  ['asteroidMosqBulletSpeed',      1, 20],
  ['asteroidMosqBulletLife',       10, 300],
  ['asteroidMosqPellets',          1, 12],
  ['asteroidMosqSpread',           0, 512],
  ['asteroidScamFireInterval',     3, 60],
  ['asteroidScamBulletSpeed',      1, 20],
  ['asteroidScamBulletLife',       10, 300],
  ['asteroidScamPellets',          1, 12],
  ['asteroidScamSpread',           0, 512],
  ['asteroidCasFireInterval',      3, 60],
  ['asteroidCasBulletSpeed',       1, 20],
  ['asteroidCasBulletLife',        10, 300],
  ['asteroidCasPellets',           1, 12],
  ['asteroidCasSpread',            0, 512],
  ['asteroidPointsLarge',          0, 10000],
  ['asteroidPointsMedium',         0, 10000],
  ['asteroidPointsSmall',          0, 10000],
  ['asteroidWaveClearBonus',       0, 100000],
  ['asteroidPowerupIntervalTicks', 60, 36000],
  ['asteroidPowerupChancePercent', 0, 100],
  ['asteroidPowerupBlueTicks',     0, 7200],
  ['asteroidPowerupRedTicks',      0, 7200],
  ['asteroidPowerupGreenTicks',    0, 7200]
]

// ── ReOrbit Blackjack field tables ───────────────────────────────────────────────────────
// Same data-driven shape as the asteroid tables above, for the same reason: one list drives
// validation, the Prisma write and the change log so they cannot drift apart.
// The ranges mirror normalizeBlackjackConfig() in server/utils/blackjackEngine.js, which
// clamps again on read — so a row written before these bounds existed still can't break a table.
const BLACKJACK_NUMERIC_RANGES = [
  ['blackjackDailyBuyInLimit', 0, 1000000],
  ['blackjackDailyWinLimit',   0, 1000000],
  ['blackjackMinBet',          10, 10000],
  ['blackjackMaxBet',          10, 100000],
  ['blackjackPracticeStack',   10, 1000000],
  ['blackjackDeckCount',       1, 8],
  ['blackjackPayoutNum',       1, 3],
  ['blackjackPayoutDen',       1, 2]
]

const BLACKJACK_BOOLEAN_FIELDS = [
  'blackjackDealerHitsSoft17',
  'blackjackAllowDouble',
  'blackjackAllowSplit',
  'blackjackAllowInsurance'
]

const BLACKJACK_FIELDS = [
  ...BLACKJACK_NUMERIC_RANGES.map(([k]) => k),
  ...BLACKJACK_BOOLEAN_FIELDS
]

// Ranges mirror CONFIG_LIMITS in lib/edRps.js, which clamps again on every read — this
// rejects here so the admin sees an error instead of silently saving a value the game ignores.
const EDRPS_NUMERIC_RANGES = [
  ['edRpsRoundSeconds', 5, 60],
  ['edRpsWinsNeeded', 1, 10],
  ['edRpsMaxRounds', 1, 21],
  ['edRpsPairDailyAwardLimit', 0, 50]
]

const EDRPS_FIELDS = EDRPS_NUMERIC_RANGES.map(([k]) => k)

// Ranges mirror CONFIG_LIMITS in lib/pokemonBattle.js, which clampConfig() applies again on
// every read -- this is the friendly error, not the safety net.
const POKEMONBATTLE_NUMERIC_RANGES = [
  ['pokemonBattleRoundSeconds', 5, 60],
  ['pokemonBattleWinsNeeded', 1, 6],
  ['pokemonBattleMaxRounds', 1, 21],
  ['pokemonBattlePairDailyAwardLimit', 0, 50]
]
const POKEMONBATTLE_FIELDS = POKEMONBATTLE_NUMERIC_RANGES.map(([k]) => k)

// ── Fruit Samurai field table ────────────────────────────────────────────────────────────
// Ranges mirror CFG_BOUNDS in lib/fruitSamuraiSim.js, which is the source of truth and clamps
// every one of these again on read — including on the way out of the Redis session. Rejecting
// here is what gives the admin an error instead of silently saving a value the game ignores.
//
// The column names are shortened relative to the sim's config keys (the schema has to stay
// inside Postgres' identifier limit), so the mapping is explicit rather than derived.
const FRUITSAMURAI_NUMERIC_RANGES = [
  ['fruitSamuraiRankedPlaysPerPeriod', 0, 100],
  ['fruitSamuraiPointsPerGame', 0, 100000],
  ['fruitSamuraiStartingLives', 1, 5],
  ['fruitSamuraiGravity', 40, 120],
  ['fruitSamuraiLaunchVyMin', 3000, 6000],
  ['fruitSamuraiLaunchVyMax', 3000, 6000],
  ['fruitSamuraiLaunchVxMax', 0, 1200],
  ['fruitSamuraiGraceTicks', 0, 600],
  ['fruitSamuraiSpawnIntervalStart', 30, 600],
  ['fruitSamuraiSpawnIntervalMin', 20, 600],
  ['fruitSamuraiRampTicks', 600, 36000],
  ['fruitSamuraiWaveTwoTicks', 0, 36000],
  ['fruitSamuraiWaveThreeTicks', 0, 36000],
  ['fruitSamuraiEscalationStart', 600, 36000],
  ['fruitSamuraiEscalationTicks', 300, 36000],
  ['fruitSamuraiSpeedStartPct', 50, 200],
  ['fruitSamuraiSpeedMaxPct', 50, 300],
  ['fruitSamuraiJitterTicks', 0, 120],
  ['fruitSamuraiPowerupInterval', 120, 7200],
  ['fruitSamuraiPowerupChancePct', 0, 100],
  ['fruitSamuraiWeightPiggy', 0, 100],
  ['fruitSamuraiWeightHourglass', 0, 100],
  ['fruitSamuraiWeightDynamite', 0, 100],
  ['fruitSamuraiPowerupRadius', 10, 48],
  ['fruitSamuraiPowerupSpeedPct', 50, 150],
  ['fruitSamuraiPiggyMultiplier', 1, 4],
  ['fruitSamuraiPiggyTicks', 60, 3600],
  ['fruitSamuraiHourglassScalePct', 20, 100],
  ['fruitSamuraiHourglassTicks', 60, 3600],
  ['fruitSamuraiDynamiteFuseTicks', 0, 300],
  ['fruitSamuraiDynamiteMultiplier', 1, 6],
  ['fruitSamuraiDynamiteMaxTargets', 1, 40],
  ['fruitSamuraiJackChatterCooldown', 60, 7200]
]

const FRUITSAMURAI_BOOLEAN_FIELDS = ['fruitSamuraiJackChatterEnabled']

const FRUITSAMURAI_FIELDS = [
  ...FRUITSAMURAI_NUMERIC_RANGES.map(([k]) => k),
  ...FRUITSAMURAI_BOOLEAN_FIELDS
]

const ASTEROID_BOOLEAN_FIELDS = [
  'asteroidPowerupsEnabled',
  'asteroidPowerupBlueEnabled',
  'asteroidPowerupRedEnabled',
  'asteroidPowerupGreenEnabled'
]

const ASTEROID_FIELDS = [
  ...ASTEROID_NUMERIC_RANGES.map(([k]) => k),
  ...ASTEROID_BOOLEAN_FIELDS
]

// ── Match payouts for the head-to-head games ─────────────────────────────────────────────────
// TKO, gToons Clash, OG gToons, Ed, Edd n Eddy RPS and Pokemon each carry four admin-typed
// amounts (MATCH_PAYOUT_FIELDS — see server/utils/gamePoints.js). A save may send any of them;
// one it leaves out keeps its stored value. Validation, the write and the change log all run off
// the same list so they cannot drift apart.
const MATCH_PAYOUT_MAX = 1_000_000

function validateMatchPayouts(payload) {
  for (const field of MATCH_PAYOUT_FIELDS) {
    const v = payload[field]
    if (v == null) continue
    if (!Number.isInteger(v) || v < 0 || v > MATCH_PAYOUT_MAX) {
      throw createError({ statusCode: 400, statusMessage: `"${field}" must be a whole number between 0 and ${MATCH_PAYOUT_MAX}` })
    }
  }
}

function matchPayoutData(body) {
  const data = {}
  for (const field of MATCH_PAYOUT_FIELDS) {
    if (body[field] != null) data[field] = body[field]
  }
  return data
}

async function logMatchPayoutChanges(tx, { userId, area, before, body }) {
  for (const field of MATCH_PAYOUT_FIELDS) {
    const next = body[field]
    const prev = before?.[field]
    if (next != null && prev !== next) {
      await logAdminChange(tx, { userId, area, key: field, prevValue: prev, newValue: next })
    }
  }
}

function validatePayload(payload) {
  if (!payload?.gameName || typeof payload.gameName !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'Missing or invalid "gameName"' })
  }

  if (payload.gameName === 'Winball') {
    ['leftCupPoints','rightCupPoints','goldCupPoints'].forEach(fld => {
      if (payload[fld] == null || typeof payload[fld] !== 'number') {
        throw createError({ statusCode: 400, statusMessage: `Missing or invalid "${fld}", must be a number` })
      }
    })
    if (payload.grandPrizeCtoonId != null && typeof payload.grandPrizeCtoonId !== 'string') {
      throw createError({ statusCode: 400, statusMessage: '"grandPrizeCtoonId" must be a string or null' })
    }
    const colorFields = [
      'winballColorBackground','winballColorBackboard','winballColorWalls','winballColorBall',
      'winballColorBumpers','winballColorLeftCup','winballColorRightCup','winballColorGoldCup','winballColorCap','winballColorTransform','winballOverlayColor',
      'winballBackboardImagePath','winballBumper1ImagePath','winballBumper2ImagePath','winballBumper3ImagePath'
    ]
    for (const fld of colorFields) {
      if (payload[fld] != null && typeof payload[fld] !== 'string') {
        throw createError({ statusCode: 400, statusMessage: `"${fld}" must be a string or null` })
      }
    }
    const physicsFields = [
      'winballGravity','winballBallMass','winballBallLinearDamping','winballBallAngularDamping',
      'winballBallWallRestitution','winballPlungerMaxPull','winballPlungerImpactFactor','winballPlungerForce',
      'winballOverlayAlpha','winballColorTransformIntensity','winballImageWidthPercent','winballImageOffsetXPercent','winballImageOffsetYPercent',
      'winballBumper1Radius','winballBumper1Height','winballBumper1X','winballBumper1Z',
      'winballBumper2Radius','winballBumper2Height','winballBumper2X','winballBumper2Z',
      'winballBumper3Radius','winballBumper3Height','winballBumper3X','winballBumper3Z',
      'winballTriangle1Radius','winballTriangle1Depth','winballTriangle1X','winballTriangle1Z',
      'winballTriangle2Radius','winballTriangle2Depth','winballTriangle2X','winballTriangle2Z',
      'winballPeg1Radius','winballPeg1Height','winballPeg1X','winballPeg1Z',
      'winballPeg2Radius','winballPeg2Height','winballPeg2X','winballPeg2Z',
      'winballPeg3Radius','winballPeg3Height','winballPeg3X','winballPeg3Z',
      'winballPeg4Radius','winballPeg4Height','winballPeg4X','winballPeg4Z',
      'winballPeg5Radius','winballPeg5Height','winballPeg5X','winballPeg5Z',
      'winballPeg6Radius','winballPeg6Height','winballPeg6X','winballPeg6Z',
      'winballPeg7Radius','winballPeg7Height','winballPeg7X','winballPeg7Z',
      'winballPeg8Radius','winballPeg8Height','winballPeg8X','winballPeg8Z',
      'winballPeg9Radius','winballPeg9Height','winballPeg9X','winballPeg9Z',
      'winballPeg10Radius','winballPeg10Height','winballPeg10X','winballPeg10Z',
      'winballPeg11Radius','winballPeg11Height','winballPeg11X','winballPeg11Z',
      'winballPeg12Radius','winballPeg12Height','winballPeg12X','winballPeg12Z'
    ]
    for (const fld of physicsFields) {
      if (payload[fld] != null && typeof payload[fld] !== 'number') {
        throw createError({ statusCode: 400, statusMessage: `"${fld}" must be a number or null` })
      }
    }

  } else if (payload.gameName === 'Clash' || payload.gameName === 'TKO') {
    validateMatchPayouts(payload)
    if (payload.clashHidden != null && typeof payload.clashHidden !== 'boolean') {
      throw createError({ statusCode: 400, statusMessage: '"clashHidden" must be true or false' })
    }

  } else if (payload.gameName === 'Winwheel') {
    if (payload.spinCost == null || typeof payload.spinCost !== 'number') {
      throw createError({ statusCode: 400, statusMessage: 'Missing or invalid "spinCost", must be a number' })
    }
    if (payload.pointsWon == null || typeof payload.pointsWon !== 'number') {
      throw createError({ statusCode: 400, statusMessage: 'Missing or invalid "pointsWon", must be a number' })
    }
    if (payload.maxDailySpins == null || typeof payload.maxDailySpins !== 'number') {
      throw createError({ statusCode: 400, statusMessage: 'Missing or invalid "maxDailySpins", must be a number' })
    }
    if (!Array.isArray(payload.exclusiveCtoons)) {
      throw createError({ statusCode: 400, statusMessage: 'Missing or invalid "exclusiveCtoons", must be an array of cToon IDs' })
    }
    payload.exclusiveCtoons.forEach(id => {
      if (typeof id !== 'string') {
        throw createError({ statusCode: 400, statusMessage: 'Each entry in "exclusiveCtoons" must be a string cToon ID' })
      }
    })
    if (payload.winWheelImagePath != null && typeof payload.winWheelImagePath !== 'string') {
      throw createError({ statusCode: 400, statusMessage: '"winWheelImagePath" must be a string or null' })
    }
    if (payload.winWheelSoundPath != null && typeof payload.winWheelSoundPath !== 'string') {
      throw createError({ statusCode: 400, statusMessage: '"winWheelSoundPath" must be a string or null' })
    }
    if (
      payload.winWheelSoundMode != null &&
      payload.winWheelSoundMode !== 'repeat' &&
      payload.winWheelSoundMode !== 'once'
    ) {
      throw createError({ statusCode: 400, statusMessage: '"winWheelSoundMode" must be "repeat", "once", or null' })
    }
    if (payload.tripleNothingCtoonId != null && typeof payload.tripleNothingCtoonId !== 'string') {
      throw createError({ statusCode: 400, statusMessage: '"tripleNothingCtoonId" must be a string or null' })
    }
    if (payload.winWheelNothingGifPath != null && typeof payload.winWheelNothingGifPath !== 'string') {
      throw createError({ statusCode: 400, statusMessage: '"winWheelNothingGifPath" must be a string or null' })
    }
    if (payload.winWheelNothingText != null && typeof payload.winWheelNothingText !== 'string') {
      throw createError({ statusCode: 400, statusMessage: '"winWheelNothingText" must be a string or null' })
    }

  } else if (payload.gameName === 'ReOrbitMatch') {
    if (payload.reorbitPlaysPerPeriod == null || typeof payload.reorbitPlaysPerPeriod !== 'number' || payload.reorbitPlaysPerPeriod < 1) {
      throw createError({ statusCode: 400, statusMessage: '"reorbitPlaysPerPeriod" must be a positive number' })
    }
    if (payload.reorbitPointsPerGame == null || typeof payload.reorbitPointsPerGame !== 'number' || payload.reorbitPointsPerGame < 0) {
      throw createError({ statusCode: 400, statusMessage: '"reorbitPointsPerGame" must be a non-negative number' })
    }
    if (payload.reorbitTimeSeconds != null && (typeof payload.reorbitTimeSeconds !== 'number' || payload.reorbitTimeSeconds < 30)) {
      throw createError({ statusCode: 400, statusMessage: '"reorbitTimeSeconds" must be null or a number >= 30' })
    }
    if (payload.reorbitComboMs == null || typeof payload.reorbitComboMs !== 'number' || payload.reorbitComboMs < 1000 || payload.reorbitComboMs > 15000) {
      throw createError({ statusCode: 400, statusMessage: '"reorbitComboMs" must be a number between 1000 and 15000' })
    }
    if (payload.reorbitGridSize == null || typeof payload.reorbitGridSize !== 'number' || payload.reorbitGridSize < 4 || payload.reorbitGridSize > 10) {
      throw createError({ statusCode: 400, statusMessage: '"reorbitGridSize" must be between 4 and 10' })
    }
    if (!Array.isArray(payload.reorbitEmojis)) {
      throw createError({ statusCode: 400, statusMessage: '"reorbitEmojis" must be an array' })
    }
    const maxEmojis = Math.min(payload.reorbitGridSize, 10)
    if (payload.reorbitEmojis.length > 0 && (payload.reorbitEmojis.length < 4 || payload.reorbitEmojis.length > maxEmojis)) {
      throw createError({ statusCode: 400, statusMessage: `"reorbitEmojis" must have 4–${maxEmojis} items for a ${payload.reorbitGridSize}×${payload.reorbitGridSize} grid` })
    }
    for (const e of payload.reorbitEmojis) {
      if (typeof e !== 'string' || e.trim().length === 0) {
        throw createError({ statusCode: 400, statusMessage: 'Each emoji must be a non-empty string' })
      }
    }
  } else if (payload.gameName === 'TowerStack') {
    if (payload.towerPlaysPerPeriod == null || typeof payload.towerPlaysPerPeriod !== 'number' || payload.towerPlaysPerPeriod < 1) {
      throw createError({ statusCode: 400, statusMessage: '"towerPlaysPerPeriod" must be a positive number' })
    }
    if (payload.towerPointsPerGame == null || typeof payload.towerPointsPerGame !== 'number' || payload.towerPointsPerGame < 0) {
      throw createError({ statusCode: 400, statusMessage: '"towerPointsPerGame" must be a non-negative number' })
    }
    if (payload.towerBaseSpeed == null || typeof payload.towerBaseSpeed !== 'number' || payload.towerBaseSpeed <= 0) {
      throw createError({ statusCode: 400, statusMessage: '"towerBaseSpeed" must be a positive number' })
    }
    if (payload.towerSpeedGrowthPerLayer == null || typeof payload.towerSpeedGrowthPerLayer !== 'number' || payload.towerSpeedGrowthPerLayer < 0) {
      throw createError({ statusCode: 400, statusMessage: '"towerSpeedGrowthPerLayer" must be a non-negative number' })
    }
    if (payload.towerMaxSpeedMultiplier == null || typeof payload.towerMaxSpeedMultiplier !== 'number' || payload.towerMaxSpeedMultiplier < 1) {
      throw createError({ statusCode: 400, statusMessage: '"towerMaxSpeedMultiplier" must be a number >= 1' })
    }
    if (payload.towerPerfectEpsilon == null || typeof payload.towerPerfectEpsilon !== 'number' || payload.towerPerfectEpsilon < 0) {
      throw createError({ statusCode: 400, statusMessage: '"towerPerfectEpsilon" must be a non-negative number' })
    }
    if (payload.towerMaxLayers == null || typeof payload.towerMaxLayers !== 'number' || payload.towerMaxLayers < 10 || payload.towerMaxLayers > 2000) {
      throw createError({ statusCode: 400, statusMessage: '"towerMaxLayers" must be between 10 and 2000' })
    }
  } else if (payload.gameName === 'ReOrbitMemory') {
    if (payload.reorbitMemoryPlaysPerPeriod == null || typeof payload.reorbitMemoryPlaysPerPeriod !== 'number' || payload.reorbitMemoryPlaysPerPeriod < 1) {
      throw createError({ statusCode: 400, statusMessage: '"reorbitMemoryPlaysPerPeriod" must be a positive number' })
    }
    if (payload.reorbitMemoryPointsPerGame == null || typeof payload.reorbitMemoryPointsPerGame !== 'number' || payload.reorbitMemoryPointsPerGame < 0) {
      throw createError({ statusCode: 400, statusMessage: '"reorbitMemoryPointsPerGame" must be a non-negative number' })
    }
    const validPairs = [6, 8, 10, 12]
    if (payload.reorbitMemoryPairs == null || !validPairs.includes(payload.reorbitMemoryPairs)) {
      throw createError({ statusCode: 400, statusMessage: `"reorbitMemoryPairs" must be one of ${validPairs.join(', ')}` })
    }
    if (payload.reorbitMemoryTimeSeconds != null && (typeof payload.reorbitMemoryTimeSeconds !== 'number' || payload.reorbitMemoryTimeSeconds < 30)) {
      throw createError({ statusCode: 400, statusMessage: '"reorbitMemoryTimeSeconds" must be null or a number >= 30' })
    }
    if (payload.reorbitMemoryFlipBackDelayMs == null || typeof payload.reorbitMemoryFlipBackDelayMs !== 'number' || payload.reorbitMemoryFlipBackDelayMs < 300 || payload.reorbitMemoryFlipBackDelayMs > 3000) {
      throw createError({ statusCode: 400, statusMessage: '"reorbitMemoryFlipBackDelayMs" must be between 300 and 3000' })
    }
    if (payload.reorbitMemoryCardBackImagePath != null && typeof payload.reorbitMemoryCardBackImagePath !== 'string') {
      throw createError({ statusCode: 400, statusMessage: '"reorbitMemoryCardBackImagePath" must be a string or null' })
    }
  } else if (payload.gameName === 'OperationAsteroid') {
    // Ranges here MUST stay in sync with normalizeConfig() in lib/asteroidSim.js, which is
    // the last line of defence: it re-clamps everything at /start, so a value that slipped past
    // this check still cannot produce a world the simulation is unstable in.
    for (const [key, lo, hi] of ASTEROID_NUMERIC_RANGES) {
      const v = payload[key]
      if (v == null || typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) {
        throw createError({ statusCode: 400, statusMessage: `"${key}" must be a number between ${lo} and ${hi}` })
      }
    }
    for (const key of ASTEROID_BOOLEAN_FIELDS) {
      if (typeof payload[key] !== 'boolean') {
        throw createError({ statusCode: 400, statusMessage: `"${key}" must be a boolean` })
      }
    }
  } else if (payload.gameName === 'GuessCtoon') {
    // Plays are unlimited; this caps how many per day COUNT. 0 is legal — it turns scoring
    // off entirely while leaving the game playable.
    if (payload.guessCtoonScoredPlaysPerPeriod == null || typeof payload.guessCtoonScoredPlaysPerPeriod !== 'number' || payload.guessCtoonScoredPlaysPerPeriod < 0 || payload.guessCtoonScoredPlaysPerPeriod > 100) {
      throw createError({ statusCode: 400, statusMessage: '"guessCtoonScoredPlaysPerPeriod" must be between 0 and 100' })
    }
    if (payload.guessCtoonPointsPerGame == null || typeof payload.guessCtoonPointsPerGame !== 'number' || payload.guessCtoonPointsPerGame < 0) {
      throw createError({ statusCode: 400, statusMessage: '"guessCtoonPointsPerGame" must be a non-negative number' })
    }
    if (payload.guessCtoonSecondsPerQuestion == null || typeof payload.guessCtoonSecondsPerQuestion !== 'number' || payload.guessCtoonSecondsPerQuestion < 4 || payload.guessCtoonSecondsPerQuestion > 120) {
      throw createError({ statusCode: 400, statusMessage: '"guessCtoonSecondsPerQuestion" must be between 4 and 120' })
    }
    if (payload.guessCtoonChoices == null || typeof payload.guessCtoonChoices !== 'number' || payload.guessCtoonChoices < 3 || payload.guessCtoonChoices > 6) {
      throw createError({ statusCode: 400, statusMessage: '"guessCtoonChoices" must be between 3 and 6' })
    }
    if (payload.guessCtoonMaxQuestions == null || typeof payload.guessCtoonMaxQuestions !== 'number' || payload.guessCtoonMaxQuestions < 5 || payload.guessCtoonMaxQuestions > 100) {
      throw createError({ statusCode: 400, statusMessage: '"guessCtoonMaxQuestions" must be between 5 and 100' })
    }
    if (payload.guessCtoonMinStreakForPoints == null || typeof payload.guessCtoonMinStreakForPoints !== 'number' || payload.guessCtoonMinStreakForPoints < 0 || payload.guessCtoonMinStreakForPoints > 100) {
      throw createError({ statusCode: 400, statusMessage: '"guessCtoonMinStreakForPoints" must be between 0 and 100' })
    }
  } else if (payload.gameName === 'FlappyPowerpuff') {
    // Ranges mirror CFG_BOUNDS in server/utils/flappyPowerpuffEngine.js. The engine clamps
    // again at /start and /end regardless — this endpoint is only one of several write paths
    // into the row — but rejecting here gives the admin an error instead of silently saving a
    // value the game will ignore. Note Number.isFinite, not typeof: typeof NaN is 'number'
    // and NaN passes every comparison, so a bare range check would let it through.
    const numeric = [
      ['flappyPlaysPerPeriod', 1, 100],
      ['flappyPointsPerGame', 0, 100000],
      ['flappyGravity', 100, 5000],
      ['flappyFlapVelocity', -1200, -50],
      ['flappyScrollSpeed', 20, 1000],
      ['flappyPipeGap', 60, 600],
      ['flappyPipeSpacing', 120, 2000],
      ['flappySpeedGrowthPerPipe', 0, 0.5],
      ['flappyMaxSpeedMultiplier', 1, 5],
      ['flappyMaxScore', 1, 100000],
      ['flappyMaxSessionSeconds', 30, 1800]
    ]
    for (const [field, min, max] of numeric) {
      const v = payload[field]
      if (!Number.isFinite(v) || v < min || v > max) {
        throw createError({ statusCode: 400, statusMessage: `"${field}" must be a number between ${min} and ${max}` })
      }
    }
    for (const field of ['flappyBlossomImagePath', 'flappyBubblesImagePath', 'flappyButtercupImagePath', 'flappyCityImagePath']) {
      if (payload[field] != null && typeof payload[field] !== 'string') {
        throw createError({ statusCode: 400, statusMessage: `"${field}" must be a string or null` })
      }
    }
  } else if (payload.gameName === 'FruitSamurai') {
    // Number.isInteger, not typeof: typeof NaN is 'number' and NaN passes every comparison, so
    // a bare range check would let it through. Every tunable in this game is a whole number —
    // the simulation is integer-only by design, so a float here is a bug, not a rounding.
    for (const [field, min, max] of FRUITSAMURAI_NUMERIC_RANGES) {
      const v = payload[field]
      if (!Number.isInteger(v) || v < min || v > max) {
        throw createError({ statusCode: 400, statusMessage: `"${field}" must be a whole number between ${min} and ${max}` })
      }
    }
    for (const field of FRUITSAMURAI_BOOLEAN_FIELDS) {
      if (payload[field] != null && typeof payload[field] !== 'boolean') {
        throw createError({ statusCode: 400, statusMessage: `"${field}" must be a boolean` })
      }
    }
    for (const field of ['fruitSamuraiJackImagePath', 'fruitSamuraiBackgroundImagePath']) {
      if (payload[field] != null && typeof payload[field] !== 'string') {
        throw createError({ statusCode: 400, statusMessage: `"${field}" must be a string or null` })
      }
    }
    // The sim repairs these on read, but an admin who saves them inverted deserves to be told
    // rather than to wonder why the game ignored the value.
    if (payload.fruitSamuraiLaunchVyMin > payload.fruitSamuraiLaunchVyMax) {
      throw createError({ statusCode: 400, statusMessage: 'Launch velocity minimum cannot exceed the maximum' })
    }
    if (payload.fruitSamuraiSpawnIntervalMin > payload.fruitSamuraiSpawnIntervalStart) {
      throw createError({ statusCode: 400, statusMessage: 'Spawn interval minimum cannot exceed the starting interval' })
    }
    if (payload.fruitSamuraiSpeedMaxPct < payload.fruitSamuraiSpeedStartPct) {
      throw createError({ statusCode: 400, statusMessage: 'Maximum speed cannot be below the starting speed' })
    }
    const wTotal = payload.fruitSamuraiWeightPiggy + payload.fruitSamuraiWeightHourglass + payload.fruitSamuraiWeightDynamite
    if (wTotal <= 0) {
      throw createError({ statusCode: 400, statusMessage: 'At least one power-up must have a non-zero weight' })
    }
  } else if (payload.gameName === 'Blackjack') {
    for (const [field, min, max] of BLACKJACK_NUMERIC_RANGES) {
      const v = payload[field]
      if (!Number.isInteger(v) || v < min || v > max) {
        throw createError({ statusCode: 400, statusMessage: `"${field}" must be a whole number between ${min} and ${max}` })
      }
    }
    for (const field of BLACKJACK_BOOLEAN_FIELDS) {
      if (payload[field] != null && typeof payload[field] !== 'boolean') {
        throw createError({ statusCode: 400, statusMessage: `"${field}" must be true or false` })
      }
    }
    // Cross-field rules the per-field ranges cannot express. Without this an admin can set a
    // minimum above the maximum (no bet is ever legal). The max bet is deliberately NOT tied to
    // the daily buy-in: a bet can never exceed the chips on hand anyway, so the buy-in already
    // bounds what a single hand can risk.
    if (payload.blackjackMaxBet < payload.blackjackMinBet) {
      throw createError({ statusCode: 400, statusMessage: 'Max bet must be at least the min bet' })
    }
    if (payload.blackjackMinBet % 10 !== 0 || payload.blackjackMaxBet % 10 !== 0) {
      throw createError({ statusCode: 400, statusMessage: 'Bets must be multiples of 10 so 3:2 and insurance pay whole points' })
    }
    if (payload.blackjackPayoutNum < payload.blackjackPayoutDen) {
      throw createError({ statusCode: 400, statusMessage: 'A blackjack must pay at least even money' })
    }
  } else if (payload.gameName === 'EdRps') {
    for (const [field, min, max] of EDRPS_NUMERIC_RANGES) {
      const v = payload[field]
      if (!Number.isInteger(v) || v < min || v > max) {
        throw createError({ statusCode: 400, statusMessage: `"${field}" must be a whole number between ${min} and ${max}` })
      }
    }
    // A best-of-N needs 2N-1 rounds for both players to be able to reach N wins; fewer and a
    // match sitting at match point could never resolve.
    if (payload.edRpsMaxRounds < payload.edRpsWinsNeeded * 2 - 1) {
      throw createError({
        statusCode: 400,
        statusMessage: `Max rounds must be at least ${payload.edRpsWinsNeeded * 2 - 1} for a first-to-${payload.edRpsWinsNeeded} match`
      })
    }
    validateMatchPayouts(payload)
  } else if (payload.gameName === 'PokemonBattle') {
    for (const [field, min, max] of POKEMONBATTLE_NUMERIC_RANGES) {
      const v = payload[field]
      if (!Number.isInteger(v) || v < min || v > max) {
        throw createError({ statusCode: 400, statusMessage: `"${field}" must be a whole number between ${min} and ${max}` })
      }
    }
    // A best-of-N needs 2N-1 rounds for both players to be able to reach N wins; fewer and a
    // match sitting at match point could never resolve.
    if (payload.pokemonBattleMaxRounds < payload.pokemonBattleWinsNeeded * 2 - 1) {
      throw createError({
        statusCode: 400,
        statusMessage: `Max rounds must be at least ${payload.pokemonBattleWinsNeeded * 2 - 1} for a first-to-${payload.pokemonBattleWinsNeeded} match`
      })
    }
    validateMatchPayouts(payload)
  } else if (payload.gameName === 'OgGtoons') {
    validateMatchPayouts(payload)
    // Visibility switches need no range-check; the reveal pacing values do.
    for (const [key, limit] of Object.entries(OG_REVEAL_FIELDS)) {
      const v = payload[key]
      if (v == null || v === '') continue
      if (!Number.isInteger(v) || v < limit.min || v > limit.max) {
        throw createError({ statusCode: 400, statusMessage: `"${key}" must be a whole number of milliseconds between ${limit.min} and ${limit.max}` })
      }
    }
  } else {
    throw createError({ statusCode: 400, statusMessage: `Unknown gameName "${payload.gameName}"` })
  }
}

// Admin-tunable pace of the one-card-at-a-time reveal; limits come from utils/ogGtoonReveal.js.
const OG_REVEAL_FIELDS = {
  ogGtoonsRevealFirstMs: REVEAL_TIMING_LIMITS.firstMs,
  ogGtoonsRevealCardMs: REVEAL_TIMING_LIMITS.cardMs,
  ogGtoonsRevealEffectsMs: REVEAL_TIMING_LIMITS.effectsMs,
  ogGtoonsRevealQuietMs: REVEAL_TIMING_LIMITS.quietMs
}

export default defineEventHandler(async (event) => {
  // 1) Auth
  const cookie = getRequestHeader(event, 'cookie') || ''
  let me
  try {
    me = await $fetch('/api/auth/me', { headers: { cookie } })
  } catch {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }
  if (!me?.isAdmin) {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden — Admins only' })
  }

  // 2) Read + validate
  const body = await readBody(event)
  validatePayload(body)

  const {
    gameName,
    // ReOrbitMatch fields
    reorbitPlaysPerPeriod,
    reorbitPointsPerGame,
    reorbitTimeSeconds = null,
    reorbitEmojis = [],
    reorbitGridSize,
    reorbitComboMs,
    // TowerStack fields
    towerPlaysPerPeriod,
    towerPointsPerGame,
    towerBaseSpeed,
    towerSpeedGrowthPerLayer,
    towerMaxSpeedMultiplier,
    towerPerfectEpsilon,
    towerMaxLayers,
    // ReOrbitMemory fields
    reorbitMemoryPlaysPerPeriod,
    reorbitMemoryPointsPerGame,
    reorbitMemoryPairs,
    reorbitMemoryTimeSeconds = null,
    reorbitMemoryFlipBackDelayMs,
    reorbitMemoryCardBackImagePath = null,
    // GuessCtoon fields
    guessCtoonScoredPlaysPerPeriod,
    guessCtoonPointsPerGame,
    guessCtoonSecondsPerQuestion,
    guessCtoonChoices,
    guessCtoonMaxQuestions,
    guessCtoonMinStreakForPoints,
    // FlappyPowerpuff fields
    flappyPlaysPerPeriod,
    flappyPointsPerGame,
    flappyGravity,
    flappyFlapVelocity,
    flappyScrollSpeed,
    flappyPipeGap,
    flappyPipeSpacing,
    flappySpeedGrowthPerPipe,
    flappyMaxSpeedMultiplier,
    flappyMaxScore,
    flappyMaxSessionSeconds,
    flappyBlossomImagePath = null,
    flappyBubblesImagePath = null,
    flappyButtercupImagePath = null,
    flappyCityImagePath = null,
    // Winball fields
    leftCupPoints,
    rightCupPoints,
    goldCupPoints,
    grandPrizeCtoonId,
    winballColorBackground = null,
    winballColorBackboard = null,
    winballColorWalls = null,
    winballColorBall = null,
    winballColorBumpers = null,
    winballColorLeftCup = null,
    winballColorRightCup = null,
    winballColorGoldCup = null,
    winballColorCap = null,
    winballColorTransform = null,
    winballOverlayColor = null,
    winballBackboardImagePath = null,
    winballBumper1ImagePath = null,
    winballBumper2ImagePath = null,
    winballBumper3ImagePath = null,
    winballGravity = null,
    winballBallMass = null,
    winballBallLinearDamping = null,
    winballBallAngularDamping = null,
    winballBallWallRestitution = null,
    winballPlungerMaxPull = null,
    winballPlungerImpactFactor = null,
    winballPlungerForce = null,
    winballOverlayAlpha = null,
    winballColorTransformIntensity = null,
    winballImageWidthPercent = null,
    winballImageOffsetXPercent = null,
    winballImageOffsetYPercent = null,
    winballBumper1Radius = null,
    winballBumper1Height = null,
    winballBumper1X = null,
    winballBumper1Z = null,
    winballBumper2Radius = null,
    winballBumper2Height = null,
    winballBumper2X = null,
    winballBumper2Z = null,
    winballBumper3Radius = null,
    winballBumper3Height = null,
    winballBumper3X = null,
    winballBumper3Z = null,
    winballTriangle1Radius = null,
    winballTriangle1Depth = null,
    winballTriangle1X = null,
    winballTriangle1Z = null,
    winballTriangle2Radius = null,
    winballTriangle2Depth = null,
    winballTriangle2X = null,
    winballTriangle2Z = null,
    winballPeg1Radius = null, winballPeg1Height = null, winballPeg1X = null, winballPeg1Z = null,
    winballPeg2Radius = null, winballPeg2Height = null, winballPeg2X = null, winballPeg2Z = null,
    winballPeg3Radius = null, winballPeg3Height = null, winballPeg3X = null, winballPeg3Z = null,
    winballPeg4Radius = null, winballPeg4Height = null, winballPeg4X = null, winballPeg4Z = null,
    winballPeg5Radius = null, winballPeg5Height = null, winballPeg5X = null, winballPeg5Z = null,
    winballPeg6Radius = null, winballPeg6Height = null, winballPeg6X = null, winballPeg6Z = null,
    winballPeg7Radius = null, winballPeg7Height = null, winballPeg7X = null, winballPeg7Z = null,
    winballPeg8Radius = null, winballPeg8Height = null, winballPeg8X = null, winballPeg8Z = null,
    winballPeg9Radius = null, winballPeg9Height = null, winballPeg9X = null, winballPeg9Z = null,
    winballPeg10Radius = null, winballPeg10Height = null, winballPeg10X = null, winballPeg10Z = null,
    winballPeg11Radius = null, winballPeg11Height = null, winballPeg11X = null, winballPeg11Z = null,
    winballPeg12Radius = null, winballPeg12Height = null, winballPeg12X = null, winballPeg12Z = null,
    // Winwheel fields
    spinCost,
    pointsWon,
    maxDailySpins,
    exclusiveCtoons = [],
    tripleNothingCtoonId = null,
    winWheelImagePath = null,
    winWheelSoundPath = null,
    winWheelSoundMode = null,
    winWheelNothingGifPath = null,
    winWheelNothingText = null
  } = body

  // 3) Upsert
  try {
    const before = await db.gameConfig.findUnique({
      where: { gameName },
      include: { exclusiveCtoons: true }
    })

    // OG gToons PvP pack reward settings (pack + per-player limit per 8pm window). Validated here, against the database,
    // BEFORE anything is written: the pack must exist and actually have something in it (otherwise winners would be handed
    // a sealed pack that can never be opened — "Nothing is left to pull").
    let winPack = { changed: false }
    let winPackAudit = null
    if (gameName === 'OgGtoons') {
      winPack = resolveWinPackSettings(body, before)
      if (winPack.error) throw createError({ statusCode: 400, statusMessage: winPack.error })
      if (winPack.changed) {
        const describe = async (id, limit) => {
          if (!id) return 'off'
          const p = await db.pack.findUnique({ where: { id }, select: { name: true } })
          return `${p?.name ?? 'unknown pack'} (${id}) × ${limit}/player/window`
        }
        if (winPack.packId) {
          const pack = await db.pack.findUnique({
            where: { id: winPack.packId },
            select: { id: true, rarityConfigs: { select: { id: true }, take: 1 }, ctoonOptions: { select: { id: true }, take: 1 } }
          })
          if (!pack) throw createError({ statusCode: 400, statusMessage: 'That reward pack does not exist.' })
          if (!pack.rarityConfigs.length || !pack.ctoonOptions.length) {
            throw createError({ statusCode: 400, statusMessage: 'That pack has no cToons configured, so winners could not open it. Pick a pack that has contents.' })
          }
        }
        winPackAudit = {
          prev: await describe(before?.ogGtoonsWinPackId ?? null, before?.ogGtoonsWinPackPerUserLimit ?? null),
          next: await describe(winPack.packId, winPack.limit)
        }
      }
    }

    const result = await db.$transaction(async tx => {
      let createData = { gameName }
      let updateData = { updatedAt: new Date() }

      if (gameName === 'Winball') {
        const winballColors = {
          winballColorBackground: winballColorBackground || '#ffffff',
          winballColorBackboard: winballColorBackboard || '#F0E6FF',
          winballColorWalls: winballColorWalls || '#4b4b4b',
          winballColorBall: winballColorBall || '#ff0000',
          winballColorBumpers: winballColorBumpers || '#8c8cff',
          winballColorLeftCup: winballColorLeftCup || '#8c8cff',
          winballColorRightCup: winballColorRightCup || '#8c8cff',
          winballColorGoldCup: winballColorGoldCup || '#FFD700',
          winballColorCap: winballColorCap || '#ffd000',
          winballColorTransform: winballColorTransform || '#ffffff',
          winballOverlayColor: winballOverlayColor || '#ffffff',
          winballBackboardImagePath: winballBackboardImagePath || null,
          winballBumper1ImagePath: winballBumper1ImagePath || null,
          winballBumper2ImagePath: winballBumper2ImagePath || null,
          winballBumper3ImagePath: winballBumper3ImagePath || null
        }
        const winballPhysics = {
          winballGravity:             winballGravity             ?? 15,
          winballBallMass:            winballBallMass            ?? 8,
          winballBallLinearDamping:   winballBallLinearDamping   ?? 0.2,
          winballBallAngularDamping:  winballBallAngularDamping  ?? 0,
          winballBallWallRestitution: winballBallWallRestitution ?? 1.2,
          winballPlungerMaxPull:      winballPlungerMaxPull      ?? 0.6,
          winballPlungerImpactFactor: winballPlungerImpactFactor ?? 0.2,
          winballPlungerForce:        winballPlungerForce        ?? 500,
          winballOverlayAlpha:         winballOverlayAlpha         ?? 0,
          winballColorTransformIntensity: winballColorTransformIntensity ?? 0,
          winballImageWidthPercent:    winballImageWidthPercent    ?? 100,
          winballImageOffsetXPercent:  winballImageOffsetXPercent  ?? 0,
          winballImageOffsetYPercent:  winballImageOffsetYPercent  ?? 0,
          winballBumper1Radius: winballBumper1Radius ?? 6,
          winballBumper1Height: winballBumper1Height ?? 6,
          winballBumper1X:      winballBumper1X      ?? -8,
          winballBumper1Z:      winballBumper1Z      ?? -9,
          winballBumper2Radius: winballBumper2Radius ?? 6,
          winballBumper2Height: winballBumper2Height ?? 6,
          winballBumper2X:      winballBumper2X      ?? -1,
          winballBumper2Z:      winballBumper2Z      ?? 0,
          winballBumper3Radius: winballBumper3Radius ?? 6,
          winballBumper3Height: winballBumper3Height ?? 6,
          winballBumper3X:      winballBumper3X      ?? 6,
          winballBumper3Z:      winballBumper3Z      ?? -9,
          winballTriangle1Radius: winballTriangle1Radius ?? 6,
          winballTriangle1Depth:  winballTriangle1Depth  ?? 6,
          winballTriangle1X:      winballTriangle1X      ?? -15,
          winballTriangle1Z:      winballTriangle1Z      ?? -2,
          winballTriangle2Radius: winballTriangle2Radius ?? 0,
          winballTriangle2Depth:  winballTriangle2Depth  ?? 6,
          winballTriangle2X:      winballTriangle2X      ?? 15,
          winballTriangle2Z:      winballTriangle2Z      ?? -2,
          winballPeg1Radius:  winballPeg1Radius  ?? 1.5, winballPeg1Height:  winballPeg1Height  ?? 4, winballPeg1X:  winballPeg1X  ?? -11, winballPeg1Z:  winballPeg1Z  ?? -17,
          winballPeg2Radius:  winballPeg2Radius  ?? 1.5, winballPeg2Height:  winballPeg2Height  ?? 4, winballPeg2X:  winballPeg2X  ?? -3,  winballPeg2Z:  winballPeg2Z  ?? -17,
          winballPeg3Radius:  winballPeg3Radius  ?? 1.5, winballPeg3Height:  winballPeg3Height  ?? 4, winballPeg3X:  winballPeg3X  ?? 5,   winballPeg3Z:  winballPeg3Z  ?? -17,
          winballPeg4Radius:  winballPeg4Radius  ?? 1.5, winballPeg4Height:  winballPeg4Height  ?? 4, winballPeg4X:  winballPeg4X  ?? 12,  winballPeg4Z:  winballPeg4Z  ?? -17,
          winballPeg5Radius:  winballPeg5Radius  ?? 1.5, winballPeg5Height:  winballPeg5Height  ?? 4, winballPeg5X:  winballPeg5X  ?? -12, winballPeg5Z:  winballPeg5Z  ?? -6,
          winballPeg6Radius:  winballPeg6Radius  ?? 1.5, winballPeg6Height:  winballPeg6Height  ?? 4, winballPeg6X:  winballPeg6X  ?? -5,  winballPeg6Z:  winballPeg6Z  ?? -6,
          winballPeg7Radius:  winballPeg7Radius  ?? 1.5, winballPeg7Height:  winballPeg7Height  ?? 4, winballPeg7X:  winballPeg7X  ?? 2,   winballPeg7Z:  winballPeg7Z  ?? -6,
          winballPeg8Radius:  winballPeg8Radius  ?? 1.5, winballPeg8Height:  winballPeg8Height  ?? 4, winballPeg8X:  winballPeg8X  ?? 10,  winballPeg8Z:  winballPeg8Z  ?? -6,
          winballPeg9Radius:  winballPeg9Radius  ?? 1.5, winballPeg9Height:  winballPeg9Height  ?? 4, winballPeg9X:  winballPeg9X  ?? -12, winballPeg9Z:  winballPeg9Z  ?? 4,
          winballPeg10Radius: winballPeg10Radius ?? 1.5, winballPeg10Height: winballPeg10Height ?? 4, winballPeg10X: winballPeg10X ?? -5,  winballPeg10Z: winballPeg10Z ?? 5,
          winballPeg11Radius: winballPeg11Radius ?? 1.5, winballPeg11Height: winballPeg11Height ?? 4, winballPeg11X: winballPeg11X ?? 3,   winballPeg11Z: winballPeg11Z ?? 4,
          winballPeg12Radius: winballPeg12Radius ?? 1.5, winballPeg12Height: winballPeg12Height ?? 4, winballPeg12X: winballPeg12X ?? 11,  winballPeg12Z: winballPeg12Z ?? 4
        }
        createData = {
          ...createData,
          leftCupPoints,
          rightCupPoints,
          goldCupPoints,
          grandPrizeCtoonId: grandPrizeCtoonId || null,
          ...winballColors,
          ...winballPhysics
        }
        updateData = {
          ...updateData,
          leftCupPoints,
          rightCupPoints,
          goldCupPoints,
          grandPrizeCtoonId: grandPrizeCtoonId || null,
          ...winballColors,
          ...winballPhysics
        }
      } else if (gameName === 'ReOrbitMatch') {
        const reorbitData = {
          reorbitPlaysPerPeriod,
          reorbitPointsPerGame,
          reorbitTimeSeconds: reorbitTimeSeconds || null,
          reorbitEmojis,
          reorbitGridSize,
          reorbitComboMs
        }
        createData = { ...createData, ...reorbitData }
        updateData = { ...updateData, ...reorbitData }
      } else if (gameName === 'TowerStack') {
        const towerData = {
          towerPlaysPerPeriod,
          towerPointsPerGame,
          towerBaseSpeed,
          towerSpeedGrowthPerLayer,
          towerMaxSpeedMultiplier,
          towerPerfectEpsilon,
          towerMaxLayers
        }
        createData = { ...createData, ...towerData }
        updateData = { ...updateData, ...towerData }
      } else if (gameName === 'OperationAsteroid') {
        const asteroidData = {}
        for (const key of ASTEROID_FIELDS) asteroidData[key] = body[key]
        createData = { ...createData, ...asteroidData }
        updateData = { ...updateData, ...asteroidData }
      } else if (gameName === 'ReOrbitMemory') {
        const memoryData = {
          reorbitMemoryPlaysPerPeriod,
          reorbitMemoryPointsPerGame,
          reorbitMemoryPairs,
          reorbitMemoryTimeSeconds: reorbitMemoryTimeSeconds || null,
          reorbitMemoryFlipBackDelayMs,
          reorbitMemoryCardBackImagePath: reorbitMemoryCardBackImagePath || null
        }
        createData = { ...createData, ...memoryData }
        updateData = { ...updateData, ...memoryData }
      } else if (gameName === 'GuessCtoon') {
        const guessData = {
          guessCtoonScoredPlaysPerPeriod,
          guessCtoonPointsPerGame,
          guessCtoonSecondsPerQuestion,
          guessCtoonChoices,
          guessCtoonMaxQuestions,
          guessCtoonMinStreakForPoints
        }
        createData = { ...createData, ...guessData }
        updateData = { ...updateData, ...guessData }
      } else if (gameName === 'FlappyPowerpuff') {
        // Image paths are written by /api/admin/flappy-image, so a settings save must not
        // clobber them back to null when the form didn't send them.
        const flappyData = {
          flappyPlaysPerPeriod,
          flappyPointsPerGame,
          flappyGravity,
          flappyFlapVelocity,
          flappyScrollSpeed,
          flappyPipeGap,
          flappyPipeSpacing,
          flappySpeedGrowthPerPipe,
          flappyMaxSpeedMultiplier,
          flappyMaxScore,
          flappyMaxSessionSeconds
        }
        if (flappyBlossomImagePath != null) flappyData.flappyBlossomImagePath = flappyBlossomImagePath
        if (flappyBubblesImagePath != null) flappyData.flappyBubblesImagePath = flappyBubblesImagePath
        if (flappyButtercupImagePath != null) flappyData.flappyButtercupImagePath = flappyButtercupImagePath
        if (flappyCityImagePath != null) flappyData.flappyCityImagePath = flappyCityImagePath
        createData = { ...createData, ...flappyData }
        updateData = { ...updateData, ...flappyData }
      } else if (gameName === 'FruitSamurai') {
        const fruitSamuraiData = {}
        for (const key of FRUITSAMURAI_FIELDS) {
          if (body[key] != null) fruitSamuraiData[key] = body[key]
        }
        // Image paths are written by /api/admin/fruitsamurai-image, so a settings save must not
        // clobber them back to null when the form didn't send them.
        if (body.fruitSamuraiJackImagePath != null) fruitSamuraiData.fruitSamuraiJackImagePath = body.fruitSamuraiJackImagePath
        if (body.fruitSamuraiBackgroundImagePath != null) fruitSamuraiData.fruitSamuraiBackgroundImagePath = body.fruitSamuraiBackgroundImagePath
        createData = { ...createData, ...fruitSamuraiData }
        updateData = { ...updateData, ...fruitSamuraiData }
      } else if (gameName === 'Blackjack') {
        const blackjackData = {}
        for (const key of BLACKJACK_FIELDS) {
          if (body[key] != null) blackjackData[key] = body[key]
        }
        createData = { ...createData, ...blackjackData }
        updateData = { ...updateData, ...blackjackData }
      } else if (gameName === 'EdRps') {
        const edRpsData = { ...matchPayoutData(body) }
        for (const key of EDRPS_FIELDS) {
          if (body[key] != null) edRpsData[key] = body[key]
        }
        createData = { ...createData, ...edRpsData }
        updateData = { ...updateData, ...edRpsData }
      } else if (gameName === 'PokemonBattle') {
        const pkmnData = { ...matchPayoutData(body) }
        for (const key of POKEMONBATTLE_FIELDS) {
          if (body[key] != null) pkmnData[key] = body[key]
        }
        // Explicit null check, not a truthiness one: `false` is the whole point of this field.
        if (body.pokemonBattleEnabled != null) {
          pkmnData.pokemonBattleEnabled = Boolean(body.pokemonBattleEnabled)
        }
        createData = { ...createData, ...pkmnData }
        updateData = { ...updateData, ...pkmnData }
      } else if (gameName === 'OgGtoons') {
        // Explicit null checks, not truthiness ones: `false` is the whole point of each field.
        const ogGtoonsData = { ...matchPayoutData(body) }
        for (const key of ['ogGtoonsMatchmakingEnabled', 'ogGtoonsGameEnabled', 'ogGtoonsDeckBuildingEnabled', 'ogGtoonsLeaderboardEnabled', 'ogGtoonsPracticeEnabled', 'ogGtoonsTournamentsEnabled', 'ogGtoonsGamesPageVisible']) {
          if (body[key] != null) ogGtoonsData[key] = Boolean(body[key])
        }
        // Reveal pacing (ms). Blank/null resets a field to the built-in default.
        for (const key of Object.keys(OG_REVEAL_FIELDS)) {
          if (key in body) ogGtoonsData[key] = body[key] == null || body[key] === '' ? null : Number(body[key])
        }
        // PvP pack reward (validated above; only written when the form actually sent it).
        if (winPack.changed) {
          ogGtoonsData.ogGtoonsWinPackId = winPack.packId
          ogGtoonsData.ogGtoonsWinPackPerUserLimit = winPack.limit
        }
        // Queue-join Discord channel (server/utils/discord.js#announceOgGtoonsQueueJoin). Blank
        // clears it back to null (falls back to DISCORD_ANNOUNCEMENTS_CHANNEL); same
        // trim-then-validate shape as every other admin-set channel/snowflake id in this codebase.
        if ('ogGtoonsQueueDiscordChannelId' in body) {
          const raw = typeof body.ogGtoonsQueueDiscordChannelId === 'string' ? body.ogGtoonsQueueDiscordChannelId.trim() : ''
          if (raw && !isValidDiscordSnowflake(raw)) {
            throw createError({ statusCode: 400, statusMessage: 'Queue Join Announcement Channel ID must be a numeric channel/snowflake ID' })
          }
          ogGtoonsData.ogGtoonsQueueDiscordChannelId = raw || null
        }
        createData = { ...createData, ...ogGtoonsData }
        updateData = { ...updateData, ...ogGtoonsData }
      } else if (gameName === 'Clash' || gameName === 'TKO') {
        createData = { ...createData, ...matchPayoutData(body) }
        updateData = { ...updateData, ...matchPayoutData(body) }
        // Explicit null check, not a truthiness one: `false` (show the game) is a real value.
        if (gameName === 'Clash' && body.clashHidden != null) {
          createData.clashHidden = Boolean(body.clashHidden)
          updateData.clashHidden = Boolean(body.clashHidden)
        }
      } else if (gameName === 'Winwheel') {
        console.log('Upserting Winwheel config with image path:', winWheelImagePath)
        createData = {
          ...createData,
          spinCost,
          pointsWon,
          maxDailySpins,
          winWheelImagePath: winWheelImagePath || null,
          winWheelSoundPath: winWheelSoundPath || null,
          winWheelSoundMode: winWheelSoundMode || 'repeat',
          winWheelNothingGifPath: winWheelNothingGifPath || null,
          winWheelNothingText: winWheelNothingText || null,
          tripleNothingCtoonId: tripleNothingCtoonId || null
        }
        updateData = {
          ...updateData,
          spinCost,
          pointsWon,
          maxDailySpins,
          winWheelImagePath: winWheelImagePath || null,
          winWheelSoundPath: winWheelSoundPath || null,
          winWheelSoundMode: winWheelSoundMode || 'repeat',
          winWheelNothingGifPath: winWheelNothingGifPath || null,
          winWheelNothingText: winWheelNothingText || null,
          tripleNothingCtoonId: tripleNothingCtoonId || null
        }
      }

      const includeOptions = gameName === 'Winball'
        ? { grandPrizeCtoon: { select: { id: true, name: true, rarity: true, assetPath: true } } }
        : gameName === 'Winwheel'
          ? {
              exclusiveCtoons: { include: { ctoon: { select: { id: true, name: true, rarity: true, assetPath: true } } } },
              tripleNothingCtoon: { select: { id: true, name: true, rarity: true, assetPath: true } }
            }
          : undefined

      const cfg = await tx.gameConfig.upsert({
        where: { gameName },
        create: createData,
        update: updateData,
        include: includeOptions
      })

      if (gameName === 'Winwheel') {
        await tx.winWheelOption.deleteMany({ where: { gameConfigId: cfg.id } })
        if (exclusiveCtoons.length) {
          await tx.winWheelOption.createMany({
            data: exclusiveCtoons.map(ctoonId => ({ gameConfigId: cfg.id, ctoonId }))
          })
        }
      }

      // Log changes within the transaction (best-effort)
      try {
        const area = `GameConfig:${gameName}`
        if (gameName === 'Winball') {
          const changes = [
            ['leftCupPoints', before?.leftCupPoints, leftCupPoints],
            ['rightCupPoints', before?.rightCupPoints, rightCupPoints],
            ['goldCupPoints', before?.goldCupPoints, goldCupPoints],
            ['grandPrizeCtoonId', before?.grandPrizeCtoonId || null, grandPrizeCtoonId || null],
            ['winballColorBackground', before?.winballColorBackground, winballColorBackground],
            ['winballColorBackboard', before?.winballColorBackboard, winballColorBackboard],
            ['winballColorWalls', before?.winballColorWalls, winballColorWalls],
            ['winballColorBall', before?.winballColorBall, winballColorBall],
            ['winballColorBumpers', before?.winballColorBumpers, winballColorBumpers],
            ['winballColorLeftCup', before?.winballColorLeftCup, winballColorLeftCup],
            ['winballColorRightCup', before?.winballColorRightCup, winballColorRightCup],
            ['winballColorGoldCup', before?.winballColorGoldCup, winballColorGoldCup],
            ['winballColorCap', before?.winballColorCap, winballColorCap],
            ['winballColorTransform', before?.winballColorTransform, winballColorTransform],
            ['winballOverlayColor', before?.winballOverlayColor, winballOverlayColor],
            ['winballBackboardImagePath', before?.winballBackboardImagePath || null, winballBackboardImagePath || null],
            ['winballBumper1ImagePath', before?.winballBumper1ImagePath || null, winballBumper1ImagePath || null],
            ['winballBumper2ImagePath', before?.winballBumper2ImagePath || null, winballBumper2ImagePath || null],
            ['winballBumper3ImagePath', before?.winballBumper3ImagePath || null, winballBumper3ImagePath || null],
            ['winballGravity', before?.winballGravity, winballGravity],
            ['winballBallMass', before?.winballBallMass, winballBallMass],
            ['winballBallLinearDamping', before?.winballBallLinearDamping, winballBallLinearDamping],
            ['winballBallAngularDamping', before?.winballBallAngularDamping, winballBallAngularDamping],
            ['winballBallWallRestitution', before?.winballBallWallRestitution, winballBallWallRestitution],
            ['winballPlungerMaxPull', before?.winballPlungerMaxPull, winballPlungerMaxPull],
            ['winballPlungerImpactFactor', before?.winballPlungerImpactFactor, winballPlungerImpactFactor],
            ['winballPlungerForce', before?.winballPlungerForce, winballPlungerForce],
            ['winballOverlayAlpha', before?.winballOverlayAlpha, winballOverlayAlpha],
            ['winballColorTransformIntensity', before?.winballColorTransformIntensity, winballColorTransformIntensity],
            ['winballImageWidthPercent', before?.winballImageWidthPercent, winballImageWidthPercent],
            ['winballImageOffsetXPercent', before?.winballImageOffsetXPercent, winballImageOffsetXPercent],
            ['winballImageOffsetYPercent', before?.winballImageOffsetYPercent, winballImageOffsetYPercent],
            ['winballBumper1Radius', before?.winballBumper1Radius, winballBumper1Radius],
            ['winballBumper1Height', before?.winballBumper1Height, winballBumper1Height],
            ['winballBumper1X', before?.winballBumper1X, winballBumper1X],
            ['winballBumper1Z', before?.winballBumper1Z, winballBumper1Z],
            ['winballBumper2Radius', before?.winballBumper2Radius, winballBumper2Radius],
            ['winballBumper2Height', before?.winballBumper2Height, winballBumper2Height],
            ['winballBumper2X', before?.winballBumper2X, winballBumper2X],
            ['winballBumper2Z', before?.winballBumper2Z, winballBumper2Z],
            ['winballBumper3Radius', before?.winballBumper3Radius, winballBumper3Radius],
            ['winballBumper3Height', before?.winballBumper3Height, winballBumper3Height],
            ['winballBumper3X', before?.winballBumper3X, winballBumper3X],
            ['winballBumper3Z', before?.winballBumper3Z, winballBumper3Z],
            ['winballTriangle1Radius', before?.winballTriangle1Radius, winballTriangle1Radius],
            ['winballTriangle1Depth', before?.winballTriangle1Depth, winballTriangle1Depth],
            ['winballTriangle1X', before?.winballTriangle1X, winballTriangle1X],
            ['winballTriangle1Z', before?.winballTriangle1Z, winballTriangle1Z],
            ['winballTriangle2Radius', before?.winballTriangle2Radius, winballTriangle2Radius],
            ['winballTriangle2Depth', before?.winballTriangle2Depth, winballTriangle2Depth],
            ['winballTriangle2X', before?.winballTriangle2X, winballTriangle2X],
            ['winballTriangle2Z', before?.winballTriangle2Z, winballTriangle2Z],
            ['winballPeg1Radius', before?.winballPeg1Radius, winballPeg1Radius],
            ['winballPeg1Height', before?.winballPeg1Height, winballPeg1Height],
            ['winballPeg1X', before?.winballPeg1X, winballPeg1X],
            ['winballPeg1Z', before?.winballPeg1Z, winballPeg1Z],
            ['winballPeg2Radius', before?.winballPeg2Radius, winballPeg2Radius],
            ['winballPeg2Height', before?.winballPeg2Height, winballPeg2Height],
            ['winballPeg2X', before?.winballPeg2X, winballPeg2X],
            ['winballPeg2Z', before?.winballPeg2Z, winballPeg2Z],
            ['winballPeg3Radius', before?.winballPeg3Radius, winballPeg3Radius],
            ['winballPeg3Height', before?.winballPeg3Height, winballPeg3Height],
            ['winballPeg3X', before?.winballPeg3X, winballPeg3X],
            ['winballPeg3Z', before?.winballPeg3Z, winballPeg3Z],
            ['winballPeg4Radius', before?.winballPeg4Radius, winballPeg4Radius],
            ['winballPeg4Height', before?.winballPeg4Height, winballPeg4Height],
            ['winballPeg4X', before?.winballPeg4X, winballPeg4X],
            ['winballPeg4Z', before?.winballPeg4Z, winballPeg4Z],
            ['winballPeg5Radius', before?.winballPeg5Radius, winballPeg5Radius],
            ['winballPeg5Height', before?.winballPeg5Height, winballPeg5Height],
            ['winballPeg5X', before?.winballPeg5X, winballPeg5X],
            ['winballPeg5Z', before?.winballPeg5Z, winballPeg5Z],
            ['winballPeg6Radius', before?.winballPeg6Radius, winballPeg6Radius],
            ['winballPeg6Height', before?.winballPeg6Height, winballPeg6Height],
            ['winballPeg6X', before?.winballPeg6X, winballPeg6X],
            ['winballPeg6Z', before?.winballPeg6Z, winballPeg6Z],
            ['winballPeg7Radius', before?.winballPeg7Radius, winballPeg7Radius],
            ['winballPeg7Height', before?.winballPeg7Height, winballPeg7Height],
            ['winballPeg7X', before?.winballPeg7X, winballPeg7X],
            ['winballPeg7Z', before?.winballPeg7Z, winballPeg7Z],
            ['winballPeg8Radius', before?.winballPeg8Radius, winballPeg8Radius],
            ['winballPeg8Height', before?.winballPeg8Height, winballPeg8Height],
            ['winballPeg8X', before?.winballPeg8X, winballPeg8X],
            ['winballPeg8Z', before?.winballPeg8Z, winballPeg8Z],
            ['winballPeg9Radius', before?.winballPeg9Radius, winballPeg9Radius],
            ['winballPeg9Height', before?.winballPeg9Height, winballPeg9Height],
            ['winballPeg9X', before?.winballPeg9X, winballPeg9X],
            ['winballPeg9Z', before?.winballPeg9Z, winballPeg9Z],
            ['winballPeg10Radius', before?.winballPeg10Radius, winballPeg10Radius],
            ['winballPeg10Height', before?.winballPeg10Height, winballPeg10Height],
            ['winballPeg10X', before?.winballPeg10X, winballPeg10X],
            ['winballPeg10Z', before?.winballPeg10Z, winballPeg10Z],
            ['winballPeg11Radius', before?.winballPeg11Radius, winballPeg11Radius],
            ['winballPeg11Height', before?.winballPeg11Height, winballPeg11Height],
            ['winballPeg11X', before?.winballPeg11X, winballPeg11X],
            ['winballPeg11Z', before?.winballPeg11Z, winballPeg11Z],
            ['winballPeg12Radius', before?.winballPeg12Radius, winballPeg12Radius],
            ['winballPeg12Height', before?.winballPeg12Height, winballPeg12Height],
            ['winballPeg12X', before?.winballPeg12X, winballPeg12X],
            ['winballPeg12Z', before?.winballPeg12Z, winballPeg12Z]
          ]
          for (const [key, prev, next] of changes) {
            if (prev !== next) await logAdminChange(tx, { userId: me.id, area, key, prevValue: prev, newValue: next })
          }
        } else if (gameName === 'ReOrbitMatch') {
          const changes = [
            ['reorbitPlaysPerPeriod', before?.reorbitPlaysPerPeriod, reorbitPlaysPerPeriod],
            ['reorbitPointsPerGame', before?.reorbitPointsPerGame, reorbitPointsPerGame],
            ['reorbitTimeSeconds', before?.reorbitTimeSeconds ?? null, reorbitTimeSeconds || null],
            ['reorbitGridSize', before?.reorbitGridSize, reorbitGridSize],
            ['reorbitComboMs', before?.reorbitComboMs, reorbitComboMs],
            ['reorbitEmojis', JSON.stringify(before?.reorbitEmojis ?? []), JSON.stringify(reorbitEmojis)]
          ]
          for (const [key, prev, next] of changes) {
            if (String(prev) !== String(next)) {
              await logAdminChange(tx, { userId: me.id, area: 'GameConfig:ReOrbitMatch', key, prevValue: prev, newValue: next })
            }
          }
        } else if (gameName === 'TowerStack') {
          const changes = [
            ['towerPlaysPerPeriod', before?.towerPlaysPerPeriod, towerPlaysPerPeriod],
            ['towerPointsPerGame', before?.towerPointsPerGame, towerPointsPerGame],
            ['towerBaseSpeed', before?.towerBaseSpeed, towerBaseSpeed],
            ['towerSpeedGrowthPerLayer', before?.towerSpeedGrowthPerLayer, towerSpeedGrowthPerLayer],
            ['towerMaxSpeedMultiplier', before?.towerMaxSpeedMultiplier, towerMaxSpeedMultiplier],
            ['towerPerfectEpsilon', before?.towerPerfectEpsilon, towerPerfectEpsilon],
            ['towerMaxLayers', before?.towerMaxLayers, towerMaxLayers]
          ]
          for (const [key, prev, next] of changes) {
            if (prev !== next) {
              await logAdminChange(tx, { userId: me.id, area: 'GameConfig:TowerStack', key, prevValue: prev, newValue: next })
            }
          }
        } else if (gameName === 'OperationAsteroid') {
          for (const key of ASTEROID_FIELDS) {
            const prev = before?.[key]
            const next = body[key]
            if (String(prev) !== String(next)) {
              await logAdminChange(tx, { userId: me.id, area: 'GameConfig:OperationAsteroid', key, prevValue: prev, newValue: next })
            }
          }
        } else if (gameName === 'ReOrbitMemory') {
          const changes = [
            ['reorbitMemoryPlaysPerPeriod', before?.reorbitMemoryPlaysPerPeriod, reorbitMemoryPlaysPerPeriod],
            ['reorbitMemoryPointsPerGame', before?.reorbitMemoryPointsPerGame, reorbitMemoryPointsPerGame],
            ['reorbitMemoryPairs', before?.reorbitMemoryPairs, reorbitMemoryPairs],
            ['reorbitMemoryTimeSeconds', before?.reorbitMemoryTimeSeconds ?? null, reorbitMemoryTimeSeconds || null],
            ['reorbitMemoryFlipBackDelayMs', before?.reorbitMemoryFlipBackDelayMs, reorbitMemoryFlipBackDelayMs],
            ['reorbitMemoryCardBackImagePath', before?.reorbitMemoryCardBackImagePath || null, reorbitMemoryCardBackImagePath || null]
          ]
          for (const [key, prev, next] of changes) {
            if (prev !== next) {
              await logAdminChange(tx, { userId: me.id, area: 'GameConfig:ReOrbitMemory', key, prevValue: prev, newValue: next })
            }
          }
        } else if (gameName === 'GuessCtoon') {
          const changes = [
            ['guessCtoonScoredPlaysPerPeriod', before?.guessCtoonScoredPlaysPerPeriod, guessCtoonScoredPlaysPerPeriod],
            ['guessCtoonPointsPerGame', before?.guessCtoonPointsPerGame, guessCtoonPointsPerGame],
            ['guessCtoonSecondsPerQuestion', before?.guessCtoonSecondsPerQuestion, guessCtoonSecondsPerQuestion],
            ['guessCtoonChoices', before?.guessCtoonChoices, guessCtoonChoices],
            ['guessCtoonMaxQuestions', before?.guessCtoonMaxQuestions, guessCtoonMaxQuestions],
            ['guessCtoonMinStreakForPoints', before?.guessCtoonMinStreakForPoints, guessCtoonMinStreakForPoints]
          ]
          for (const [key, prev, next] of changes) {
            if (prev !== next) {
              await logAdminChange(tx, { userId: me.id, area: 'GameConfig:GuessCtoon', key, prevValue: prev, newValue: next })
            }
          }
        } else if (gameName === 'FlappyPowerpuff') {
          const changes = [
            ['flappyPlaysPerPeriod', before?.flappyPlaysPerPeriod, flappyPlaysPerPeriod],
            ['flappyPointsPerGame', before?.flappyPointsPerGame, flappyPointsPerGame],
            ['flappyGravity', before?.flappyGravity, flappyGravity],
            ['flappyFlapVelocity', before?.flappyFlapVelocity, flappyFlapVelocity],
            ['flappyScrollSpeed', before?.flappyScrollSpeed, flappyScrollSpeed],
            ['flappyPipeGap', before?.flappyPipeGap, flappyPipeGap],
            ['flappyPipeSpacing', before?.flappyPipeSpacing, flappyPipeSpacing],
            ['flappySpeedGrowthPerPipe', before?.flappySpeedGrowthPerPipe, flappySpeedGrowthPerPipe],
            ['flappyMaxSpeedMultiplier', before?.flappyMaxSpeedMultiplier, flappyMaxSpeedMultiplier],
            ['flappyMaxScore', before?.flappyMaxScore, flappyMaxScore],
            ['flappyMaxSessionSeconds', before?.flappyMaxSessionSeconds, flappyMaxSessionSeconds]
          ]
          for (const [key, prev, next] of changes) {
            if (prev !== next) {
              await logAdminChange(tx, { userId: me.id, area: 'GameConfig:FlappyPowerpuff', key, prevValue: prev, newValue: next })
            }
          }
        } else if (gameName === 'Blackjack') {
          for (const key of BLACKJACK_FIELDS) {
            const prev = before?.[key]
            const next = body[key]
            if (next != null && prev !== next) {
              await logAdminChange(tx, { userId: me.id, area: 'GameConfig:Blackjack', key, prevValue: prev, newValue: next })
            }
          }
        } else if (gameName === 'EdRps') {
          await logMatchPayoutChanges(tx, { userId: me.id, area, before, body })
          for (const key of EDRPS_FIELDS) {
            const prev = before?.[key]
            const next = body[key]
            if (next != null && prev !== next) {
              await logAdminChange(tx, { userId: me.id, area: 'GameConfig:EdRps', key, prevValue: prev, newValue: next })
            }
          }
        } else if (gameName === 'OgGtoons') {
          await logMatchPayoutChanges(tx, { userId: me.id, area, before, body })
          // The reward gives out real items, so a change is audited with the pack's NAME, not just its id.
          if (winPackAudit && winPackAudit.prev !== winPackAudit.next) {
            await logAdminChange(tx, { userId: me.id, area: 'GameConfig:OgGtoons', key: 'pvpWinPackReward', prevValue: winPackAudit.prev, newValue: winPackAudit.next })
          }
        } else if (gameName === 'PokemonBattle') {
          await logMatchPayoutChanges(tx, { userId: me.id, area, before, body })
          for (const key of POKEMONBATTLE_FIELDS) {
            const prev = before?.[key]
            const next = body[key]
            if (next != null && prev !== next) {
              await logAdminChange(tx, { userId: me.id, area: 'GameConfig:PokemonBattle', key, prevValue: prev, newValue: next })
            }
          }
          // Taking a game offline is the kind of change someone asks about later, so it is
          // logged like any other.
          if (body.pokemonBattleEnabled != null) {
            const wasOn = before?.pokemonBattleEnabled !== false
            const nowOn = Boolean(body.pokemonBattleEnabled)
            if (wasOn !== nowOn) {
              await logAdminChange(tx, {
                userId: me.id, area: 'GameConfig:PokemonBattle', key: 'pokemonBattleEnabled',
                prevValue: String(wasOn), newValue: String(nowOn)
              })
            }
          }
        } else if (gameName === 'Clash' || gameName === 'TKO') {
          await logMatchPayoutChanges(tx, { userId: me.id, area, before, body })
          // Hiding or revealing a game is the kind of change someone asks about later, so it is
          // logged like any other.
          if (gameName === 'Clash' && body.clashHidden != null) {
            const wasHidden = before?.clashHidden !== false
            const nowHidden = Boolean(body.clashHidden)
            if (wasHidden !== nowHidden) {
              await logAdminChange(tx, {
                userId: me.id, area, key: 'clashHidden',
                prevValue: String(wasHidden), newValue: String(nowHidden)
              })
            }
          }
        } else if (gameName === 'Winwheel') {
          const changes = [
            ['spinCost', before?.spinCost, spinCost],
            ['pointsWon', before?.pointsWon, pointsWon],
            ['maxDailySpins', before?.maxDailySpins, maxDailySpins],
            ['winWheelImagePath', before?.winWheelImagePath || null, winWheelImagePath || null],
            ['winWheelSoundPath', before?.winWheelSoundPath || null, winWheelSoundPath || null],
            ['winWheelSoundMode', before?.winWheelSoundMode || 'repeat', winWheelSoundMode || 'repeat'],
            ['winWheelNothingGifPath', before?.winWheelNothingGifPath || null, winWheelNothingGifPath || null],
            ['winWheelNothingText', before?.winWheelNothingText || null, winWheelNothingText || null],
            ['tripleNothingCtoonId', before?.tripleNothingCtoonId || null, tripleNothingCtoonId || null]
          ]
          for (const [key, prev, next] of changes) {
            if (prev !== next) await logAdminChange(tx, { userId: me.id, area, key, prevValue: prev, newValue: next })
          }
          // pool change
          const beforeIds = (before?.exclusiveCtoons || []).map(r => r.ctoonId).sort()
          const afterIds  = (exclusiveCtoons || []).slice().sort()
          if (JSON.stringify(beforeIds) !== JSON.stringify(afterIds)) {
            await logAdminChange(tx, {
              userId: me.id,
              area,
              key: 'exclusiveCtoons',
              prevValue: beforeIds,
              newValue: afterIds
            })
          }
        }
      } catch {}

      return cfg
    })

    // The public asset/config read is cached for a minute; without this the "Game is live"
    // toggle would silently lag on the Games Home page and the game route itself.
    if (gameName === 'PokemonBattle') invalidateAssets()
    if (gameName === 'OgGtoons') invalidateOgGtoonsConfigCache()
    if (gameName === 'Clash') invalidateClashConfigCache()

    return result
  } catch (err) {
    console.error('Error upserting GameConfig:', err)
    if (err.statusCode) throw err
    throw createError({ statusCode: 500, statusMessage: 'Failed to save game configuration' })
  }
})
