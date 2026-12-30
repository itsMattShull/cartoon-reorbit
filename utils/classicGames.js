// utils/classicGames.js
//
// The "classic" games (public/classic-games/, run by components/newsite/ClassicGame.vue).
// Shared by the server (what a milestone is worth), the admin tabs (what can be edited) and the
// player page.
//
// The games run entirely in the browser, so a finished level cannot be verified the way the other
// arcade games replay a move log. What the server does enforce: each milestone pays once per
// daily window, no sooner than `minSeconds` after the run started, inside the shared daily cap.

export const CLONE_LEVELS = 45
export const FOOD_BASH_FIGHTS = 4
export const STARTUP_MISSIONS = 5
export const MINI_GOLF_PAR = 28
export const BATTLE_BLITZ_OPPONENTS = 5

const MAX_POINTS = 100000
const MAX_SECONDS = 3600
const MAX_ROWS = 10

export const CLASSIC_GAMES = [
  {
    slug: 'food-bash', gameName: 'FoodBash', label: 'Food Bash',
    tileSlot: 'foodbash', tileColumn: 'gameTileFoodbashImagePath'
  },
  {
    slug: 'operation-startup', gameName: 'OperationStartup', label: 'Operation S.T.A.R.T.U.P.',
    tileSlot: 'operationstartup', tileColumn: 'gameTileOperationstartupImagePath'
  },
  {
    slug: 'clone-a-doodle-doo', gameName: 'CloneADoodleDoo', label: 'Clone-A-Doodle-Doo',
    tileSlot: 'cloneadoodledoo', tileColumn: 'gameTileCloneadoodledooImagePath'
  },
  {
    slug: 'ghost-chaser', gameName: 'GhostChaser', label: 'Ghost Chaser',
    tileSlot: 'ghostchaser', tileColumn: 'gameTileGhostchaserImagePath'
  },
  {
    slug: 'mini-golf', gameName: 'MiniGolf', label: 'Cartoon Cove Mini Golf',
    tileSlot: 'minigolf', tileColumn: 'gameTileMinigolfImagePath'
  },
  {
    slug: 'teen-titans-battle-blitz', gameName: 'TeenTitansBattleBlitz', label: 'Teen Titans Battle Blitz',
    tileSlot: 'battleblitz', tileColumn: 'gameTileBattleblitzImagePath'
  }
]

export function classicGameBySlug(slug) {
  return CLASSIC_GAMES.find(g => g.slug === slug) || null
}

export function defaultRewards(slug) {
  switch (slug) {
    case 'food-bash':
      return { fights: [10, 15, 20, 25].map(points => ({ points, minSeconds: 10 })) }
    case 'operation-startup':
      return { missions: Array.from({ length: STARTUP_MISSIONS }, () => ({ points: 20, minSeconds: 30 })) }
    case 'clone-a-doodle-doo':
      return {
        secondsPerLevel: 4,
        levels: Array.from({ length: CLONE_LEVELS }, (_, i) => ((i + 1) % 5 === 0 ? 10 : 0))
      }
    case 'ghost-chaser':
      return {
        catchPoints: 40,
        catchMinSeconds: 15,
        survive: [{ seconds: 90, points: 5 }, { seconds: 120, points: 10 }, { seconds: 150, points: 10 }]
      }
    case 'mini-golf':
      return { finishPoints: 40, finishMinSeconds: 60, bonuses: [{ strokes: MINI_GOLF_PAR, points: 20 }] }
    case 'teen-titans-battle-blitz':
      return { fights: [10, 10, 15, 15, 20].map(points => ({ points, minSeconds: 15 })) }
    default:
      return null
  }
}

class RewardError extends Error {}

function int(value, min, max, name) {
  const n = typeof value === 'number' ? value : NaN
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new RewardError(`${name} must be a whole number from ${min} to ${max}`)
  }
  return n
}

function rows(value, length, name) {
  if (!Array.isArray(value) || value.length !== length) throw new RewardError(`${name} must have ${length} entries`)
  return value
}

function list(value, name) {
  if (!Array.isArray(value) || value.length > MAX_ROWS) throw new RewardError(`${name} must be a list of at most ${MAX_ROWS}`)
  return value
}

function unique(values, name) {
  if (new Set(values).size !== values.length) throw new RewardError(`${name} must not repeat`)
}

function perRound(value, length, name) {
  return rows(value, length, name).map((row, i) => ({
    points: int(row?.points, 0, MAX_POINTS, `${name} ${i + 1} points`),
    minSeconds: int(row?.minSeconds, 0, MAX_SECONDS, `${name} ${i + 1} minimum seconds`)
  }))
}

function parse(slug, input) {
  switch (slug) {
    case 'food-bash':
      return { fights: perRound(input?.fights, FOOD_BASH_FIGHTS, 'Fight') }
    case 'operation-startup':
      return { missions: perRound(input?.missions, STARTUP_MISSIONS, 'Mission') }
    case 'clone-a-doodle-doo':
      return {
        secondsPerLevel: int(input?.secondsPerLevel, 0, 60, 'Minimum seconds per level'),
        levels: rows(input?.levels, CLONE_LEVELS, 'Levels').map((p, i) => int(p, 0, MAX_POINTS, `Level ${i + 1} points`))
      }
    case 'ghost-chaser': {
      const survive = list(input?.survive, 'Survival rewards').map(row => ({
        seconds: int(row?.seconds, 1, MAX_SECONDS, 'Survival seconds'),
        points: int(row?.points, 0, MAX_POINTS, 'Survival points')
      })).sort((a, b) => a.seconds - b.seconds)
      unique(survive.map(r => r.seconds), 'Survival times')
      return {
        catchPoints: int(input?.catchPoints, 0, MAX_POINTS, 'Catch points'),
        catchMinSeconds: int(input?.catchMinSeconds, 0, MAX_SECONDS, 'Catch minimum seconds'),
        survive
      }
    }
    case 'mini-golf': {
      const bonuses = list(input?.bonuses, 'Stroke bonuses').map(row => ({
        strokes: int(row?.strokes, 9, 99, 'Bonus strokes'),
        points: int(row?.points, 0, MAX_POINTS, 'Bonus points')
      })).sort((a, b) => b.strokes - a.strokes)
      unique(bonuses.map(r => r.strokes), 'Bonus stroke totals')
      return {
        finishPoints: int(input?.finishPoints, 0, MAX_POINTS, 'Finish points'),
        finishMinSeconds: int(input?.finishMinSeconds, 0, MAX_SECONDS, 'Finish minimum seconds'),
        bonuses
      }
    }
    case 'teen-titans-battle-blitz':
      return { fights: perRound(input?.fights, BATTLE_BLITZ_OPPONENTS, 'Fight') }
    default:
      throw new RewardError('Unknown game')
  }
}

/** Strict check for an admin save: `{ value }` or `{ error }`. */
export function validateRewards(slug, input) {
  try {
    return { value: parse(slug, input) }
  } catch (err) {
    if (err instanceof RewardError) return { error: err.message }
    throw err
  }
}

/** What is stored, or the defaults when nothing valid is stored. */
export function normalizeRewards(slug, stored) {
  if (stored) {
    const { value } = validateRewards(slug, stored)
    if (value) return value
  }
  return defaultRewards(slug)
}

/**
 * Every payable milestone for a game. Rows worth 0 points are left out.
 * `seconds` / `strokes` are what the player page needs to know when to claim.
 */
export function milestonesFor(slug, rewards) {
  let out = []
  switch (slug) {
    case 'food-bash':
      out = rewards.fights.map((r, i) => ({ key: `fight-${i + 1}`, label: `Win fight ${i + 1}`, ...r }))
      break
    case 'operation-startup':
      out = rewards.missions.map((r, i) => ({ key: `mission-${i + 1}`, label: `Complete mission ${i + 1}`, ...r }))
      break
    case 'clone-a-doodle-doo':
      out = rewards.levels.map((points, i) => ({
        key: `level-${i + 1}`,
        label: `Clear level ${i + 1}`,
        points,
        // Measured from the start of level 1: a later level cannot be reached faster than this.
        minSeconds: rewards.secondsPerLevel * (i + 1)
      }))
      break
    case 'ghost-chaser':
      out = [
        ...rewards.survive.map(r => ({
          key: `survive-${r.seconds}`, label: `Last ${r.seconds} seconds`,
          points: r.points, minSeconds: r.seconds, seconds: r.seconds
        })),
        { key: 'catch', label: 'Catch the ghost car', points: rewards.catchPoints, minSeconds: rewards.catchMinSeconds }
      ]
      break
    case 'mini-golf':
      out = [
        { key: 'finish', label: 'Finish all 9 holes', points: rewards.finishPoints, minSeconds: rewards.finishMinSeconds },
        ...rewards.bonuses.map(r => ({
          key: `strokes-${r.strokes}`, label: `Finish in ${r.strokes} strokes or fewer`,
          points: r.points, minSeconds: rewards.finishMinSeconds, strokes: r.strokes
        }))
      ]
      break
    case 'teen-titans-battle-blitz':
      out = rewards.fights.map((r, i) => ({ key: `opponent-${i + 1}`, label: `Beat opponent ${i + 1}`, ...r }))
      break
  }
  return out.filter(m => m.points > 0)
}
