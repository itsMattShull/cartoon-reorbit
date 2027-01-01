// The on/off switch of each game (utils/gameSwitches.js). A new tile on the Games page that nobody
// gives a switch, or a start route that forgets to check it, fails here.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { COMBAT_POOL_GAME_NAMES } from '../server/utils/gamePoints.js'
import { GAME_SWITCHES, gameSwitchBySlot, isSwitchedOn } from '../utils/gameSwitches.js'

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('every tile on the Games page has a switch and hides with it', () => {
  const home = read('components/newsite/GamesHome.vue')
  const tiles = [...home.matchAll(/v-if="tiles\.(\w+)"/g)].map(m => m[1]).sort()
  const hideable = [...home.matchAll(/isHidden\('(\w+)'\)/g)].map(m => m[1]).sort()
  assert.deepEqual(tiles, GAME_SWITCHES.map(g => g.slot).sort())
  assert.deepEqual(hideable, tiles)
})

test('every game tab on Manage Games has a switch', () => {
  const admin = read('components/newsite/admin/legacy/AdminLegacyGames.vue')
  const tabs = [...admin.match(/const tabs = \[([\s\S]*?)\n\]/)[1].matchAll(/key: '(\w+)'/g)].map(m => m[1])
  const names = new Set(GAME_SWITCHES.map(g => g.gameName))
  assert.deepEqual(tabs.filter(t => t !== 'Global' && !names.has(t)), [])
})

test('the combat pool here matches the one that pays points', () => {
  const combat = GAME_SWITCHES.filter(g => g.pool === 'combat').map(g => g.gameName)
  assert.deepEqual(combat.sort(), [...COMBAT_POOL_GAME_NAMES].sort())
})

test('a game with no saved row keeps the state it had before the switches existed', () => {
  const on = slot => isSwitchedOn(gameSwitchBySlot(slot), null)
  assert.equal(on('winball'), true)
  assert.equal(on('pokemonbattle'), true)
  assert.equal(on('clash'), false)
  assert.equal(on('foodbash'), false)
  assert.equal(isSwitchedOn(gameSwitchBySlot('clash'), { clashHidden: false }), true)
  assert.equal(isSwitchedOn(gameSwitchBySlot('clash'), { clashHidden: true }), false)
})

test('every route that starts a play checks the switch', () => {
  const routes = {
    'server/api/game/winball.post.js': 'winball',
    'server/api/lottery.post.js': 'lotto',
    'server/api/game/winwheel/spin.post.js': 'winwheel',
    'server/api/game/reorbitmatch/start.post.js': 'reorbitmatch',
    'server/api/game/tower/start.post.js': 'tower',
    'server/api/game/reorbitmemory/start.post.js': 'reorbitmemory',
    'server/api/game/guessctoon/start.post.js': 'guessctoon',
    'server/api/game/asteroid/start.post.js': 'asteroid',
    'server/api/game/flappypowerpuff/start.post.js': 'flappy',
    'server/api/game/blackjack/start.post.js': 'blackjack',
    'server/api/game/blackjack/bet.post.js': 'blackjack',
    'server/api/game/fruitsamurai/start.post.js': 'fruitsamurai'
  }
  for (const [file, slot] of Object.entries(routes)) {
    assert.match(read(file), new RegExp(`await assertGameOn\\(\\w+, '${slot}'\\)`), file)
  }
  assert.match(read('server/api/tko/event.post.js'), /isGameOn\(prisma, 'tko'\)/)
  assert.match(read('server/utils/edRpsRuntime.js'), /isEnabled: \(\) => isGameOn\(db, 'edrps'\)/)
  assert.match(read('server/utils/edRpsAiMatch.js'), /isGameOn\(db, 'edrps'\)/)
})

test('every game page sends players away while its game is off', () => {
  const pages = {
    newwinball: 'winball', winball: 'winball', lottery: 'lotto', winwheel: 'winwheel', reorbitmatch: 'reorbitmatch',
    tower: 'tower', reorbitmemory: 'reorbitmemory', guessctoon: 'guessctoon', asteroid: 'asteroid',
    flappypowerpuff: 'flappy', blackjack: 'blackjack', edrps: 'edrps', fruitsamurai: 'fruitsamurai'
  }
  for (const [page, slot] of Object.entries(pages)) {
    const meta = read(`pages/${page}.vue`).match(/definePageMeta\(\{[\s\S]*?\}\)/)[0]
    assert.ok(meta.includes("'game-on'") && meta.includes(`gameSlot: '${slot}'`), page)
  }
})
