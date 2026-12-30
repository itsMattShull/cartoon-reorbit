import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

import {
  CLASSIC_GAMES, classicGameBySlug, defaultRewards, normalizeRewards, validateRewards, milestonesFor
} from '../utils/classicGames.js'
import { isGameRoute } from '../utils/gameRoutePrefixes.js'
import { createClassicGameWatcher } from '../utils/classicGameWatchers.js'
import { guardBuiltins } from '../utils/classicGameHost.js'

const file = name => new URL(`../public/classic-games/${name}`, import.meta.url)
const keys = (slug, rewards) => milestonesFor(slug, rewards).map(m => m.key)

// Runs a converted script far enough to register itself, without starting the game.
function registered(slug) {
  const window = {}
  new Function('window', readFileSync(file(`${slug}.js`), 'utf8'))(window)
  return window.reorbitClassicGames[slug]
}

test('every classic game has its script, data and valid defaults', () => {
  assert.equal(CLASSIC_GAMES.length, 6)
  for (const { slug } of CLASSIC_GAMES) {
    const game = registered(slug)
    assert.equal(typeof game.start, 'function', slug)
    for (const id of game.data) assert.doesNotThrow(() => JSON.parse(readFileSync(file(`${slug}/${id}.json`), 'utf8')), `${slug}/${id}`)
    assert.deepEqual(validateRewards(slug, defaultRewards(slug)).value, defaultRewards(slug), slug)
    assert.ok(isGameRoute(`/classic/${slug}`), slug)
  }
  assert.equal(classicGameBySlug('nope'), null)
})

test('default milestones match what was agreed', () => {
  assert.deepEqual(keys('food-bash', defaultRewards('food-bash')), ['fight-1', 'fight-2', 'fight-3', 'fight-4'])
  assert.equal(keys('operation-startup', defaultRewards('operation-startup')).length, 5)
  assert.deepEqual(keys('clone-a-doodle-doo', defaultRewards('clone-a-doodle-doo')),
    [5, 10, 15, 20, 25, 30, 35, 40, 45].map(n => `level-${n}`))
  assert.deepEqual(keys('ghost-chaser', defaultRewards('ghost-chaser')), ['survive-90', 'survive-120', 'survive-150', 'catch'])
  assert.deepEqual(keys('mini-golf', defaultRewards('mini-golf')), ['finish', 'strokes-28'])
  assert.deepEqual(keys('teen-titans-battle-blitz', defaultRewards('teen-titans-battle-blitz')),
    [1, 2, 3, 4, 5].map(n => `opponent-${n}`))
})

test('rows worth nothing are not milestones, and later clone levels need more time', () => {
  const clone = defaultRewards('clone-a-doodle-doo')
  clone.levels[0] = 7
  const [first, fifth] = milestonesFor('clone-a-doodle-doo', clone)
  assert.deepEqual([first.key, first.minSeconds, fifth.key, fifth.minSeconds], ['level-1', 4, 'level-5', 20])
  const golf = { finishPoints: 0, finishMinSeconds: 0, bonuses: [] }
  assert.deepEqual(keys('mini-golf', golf), [])
})

test('admin input is rejected rather than coerced', () => {
  const food = defaultRewards('food-bash')
  for (const bad of [-1, 1.5, '10', '', null, 100001]) {
    food.fights[0].points = bad
    assert.match(validateRewards('food-bash', food).error, /Fight 1 points/, String(bad))
  }
  assert.ok(validateRewards('food-bash', { fights: [] }).error)
  assert.ok(validateRewards('clone-a-doodle-doo', { secondsPerLevel: 4, levels: [1] }).error)
  const ghost = defaultRewards('ghost-chaser')
  ghost.survive.push({ seconds: 90, points: 1 })
  assert.match(validateRewards('ghost-chaser', ghost).error, /must not repeat/)
  assert.ok(validateRewards('nope', {}).error)
})

test('stored rewards are sorted, and anything unusable falls back to the defaults', () => {
  const ghost = { catchPoints: 1, catchMinSeconds: 0, survive: [{ seconds: 60, points: 2 }, { seconds: 30, points: 1 }] }
  assert.deepEqual(normalizeRewards('ghost-chaser', ghost).survive.map(r => r.seconds), [30, 60])
  assert.deepEqual(normalizeRewards('ghost-chaser', null), defaultRewards('ghost-chaser'))
  assert.deepEqual(normalizeRewards('ghost-chaser', { junk: true }), defaultRewards('ghost-chaser'))
})

// Each watcher against a stand-in for the game's own state.
function watch(slug, game) {
  const sent = []
  const check = createClassicGameWatcher(slug, game, event => sent.push(event))
  return { sent, check, take: () => sent.splice(0).map(e => e.key || (e.seconds ? `${e.seconds}s` : e.type)) }
}

test('food bash reports a fight start and its win once each', () => {
  const game = { ROOT: { $f: 7 } }
  const { check, take } = watch('food-bash', game)
  check()
  game.ROOT.$f = 9
  check()
  check()
  assert.deepEqual(take(), ['run-start'])
  game.ROOT.$f = 14
  check()
  check()
  assert.deepEqual(take(), ['fight-1'])
})

test('operation startup reports each mission flag once', () => {
  const game = { ROOT: {}, LV: [] }
  const { check, take } = watch('operation-startup', game)
  game.LV[5] = {}
  check()
  game.ROOT.level2_flag = 1
  check()
  check()
  assert.deepEqual(take(), ['run-start', 'mission-2'])
})

test('clone-a-doodle-doo pays a cleared level and not a lost one', () => {
  const board = { _levelcounter: 1, _outcome: '', endlevel(outcome) { this._outcome = outcome; this._levelcounter++ } }
  const { check, take } = watch('clone-a-doodle-doo', { ROOT: { mygameboard: board } })
  check()
  board.endlevel('win')
  board.endlevel('lose')
  assert.deepEqual(take(), ['run-start', 'level-1'])
})

test('ghost chaser counts seconds, a catch and a fresh chase', () => {
  const car = { pstarttimer: 0 }
  const game = { ROOT: { game_mc: { ghostcar_mc: car } }, G: {} }
  const { check, take } = watch('ghost-chaser', game)
  check()
  car.pstarttimer = 48
  check()
  game.G.gend = 'caught'
  check()
  check()
  assert.deepEqual(take(), ['run-start', '2s', 'catch'])
  delete game.G.gend
  car.pstarttimer = 0
  check()
  assert.deepEqual(take(), ['run-start'])
})

test('mini golf reports a finished one-player round only', () => {
  const player = { _score: Array(9).fill(3), _totalscore: 27 }
  const solo = { $f: 46, mygameboard: { _players: [player] } }
  const one = watch('mini-golf', { ROOT: solo })
  one.check()
  one.check()
  assert.deepEqual(one.sent, [{ type: 'run-start' }, { type: 'milestone', key: 'finish', strokes: 27 }])
  const two = watch('mini-golf', { ROOT: { $f: 46, mygameboard: { _players: [player, player] } } })
  two.check()
  assert.deepEqual(two.take(), ['run-start'])
})

test('battle blitz reports each fight, and a win once', () => {
  const game = { ROOT: { match: null } }
  const { check, take } = watch('teen-titans-battle-blitz', game)
  check()
  assert.deepEqual(take(), [])
  game.ROOT.match = { fight: {}, opponent: 2, won: false }
  check()
  game.ROOT.match.won = true
  check()
  check()
  assert.deepEqual(take(), ['run-start', 'opponent-2'])
  game.ROOT.match = { fight: {}, opponent: 2, won: false }
  check()
  assert.deepEqual(take(), ['run-start'])
})

test('methods a game adds to the built-ins are removed when it closes', () => {
  const restore = guardBuiltins()
  Object.defineProperty(String.prototype, 'charat', { value: String.prototype.charAt, configurable: true })
  Object.prototype.addedByAGame = 1
  restore()
  assert.equal('charat' in String.prototype, false)
  assert.equal('addedByAGame' in {}, false)
  assert.equal('abc'.charAt(1), 'b')
})
