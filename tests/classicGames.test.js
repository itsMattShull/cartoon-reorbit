import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

import {
  CLASSIC_GAMES, classicGameBySlug, defaultRewards, normalizeRewards, validateRewards, milestonesFor
} from '../utils/classicGames.js'
import { isGameRoute } from '../utils/gameRoutePrefixes.js'

const file = name => new URL(`../public/classic-games/${name}`, import.meta.url)
const keys = (slug, rewards) => milestonesFor(slug, rewards).map(m => m.key)

test('every classic game has its file, loads the bridge and has valid defaults', () => {
  assert.equal(CLASSIC_GAMES.length, 5)
  for (const { slug } of CLASSIC_GAMES) {
    assert.ok(existsSync(file(`${slug}.html`)), slug)
    assert.ok(readFileSync(file(`${slug}.html`), 'utf8').includes(`<script src="reorbit-bridge.js" data-game="${slug}">`), slug)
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
