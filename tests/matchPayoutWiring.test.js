// The head-to-head games pay four admin-typed amounts per game (GameConfig.match*Points, read
// through server/utils/gamePoints.js). No payout may be a number or a percentage written into
// the code. Clash and the duel games (Ed, Edd n Eddy RPS, Pokemon) only run inside the socket
// server, so their award paths are checked here by reading the source; TKO and OG gToons are
// exercised for real in tests/dailyGamesPool.db.test.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (rel) => readFileSync(join(root, rel), 'utf8')
const code = (rel) => read(rel)
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')
  .replace(/([^:'"`\\])\/\/.*$/gm, '$1')

const FIELDS = ['matchPvpWinPoints', 'matchPvpLossPoints', 'matchBotWinPoints', 'matchBotLossPoints']
const AWARD_PATHS = [
  'server/api/tko/event.post.js',
  'server/socket-server.js',
  'server/utils/ogGtoonsSocket.js',
  'server/utils/duelRuntime.js',
  'server/utils/edRpsAiMatch.js'
]

test('the four amounts exist on GameConfig, default to 0, and are the ones gamePoints.js reads', async () => {
  const schema = read('prisma/schema.prisma')
  for (const f of FIELDS) assert.match(schema, new RegExp(`\\b${f}\\s+Int\\s+@default\\(0\\)`), `${f} is missing from GameConfig or has a non-zero default`)
  const { MATCH_PAYOUT_FIELDS, readMatchPayouts, matchPayoutFor } = await import('../server/utils/gamePoints.js')
  assert.deepEqual([...MATCH_PAYOUT_FIELDS], FIELDS)
  const p = readMatchPayouts({ matchPvpWinPoints: 4, matchPvpLossPoints: 3, matchBotWinPoints: 2, matchBotLossPoints: 1 })
  assert.deepEqual([[false, true], [false, false], [true, true], [true, false]].map(([vsComputer, won]) => matchPayoutFor(p, { vsComputer, won })), [4, 3, 2, 1])
  assert.deepEqual(readMatchPayouts(undefined), { pvpWin: 0, pvpLoss: 0, botWin: 0, botLoss: 0 }, 'an unset amount must be 0, never a fallback')
})

test('no award path carries a built-in share, percentage or per-win setting', () => {
  const gamePoints = code('server/utils/gamePoints.js')
  for (const gone of ['MATCH_AWARD_SHARE', 'matchAwardPoints', 'awardMatchPoints', 'BOT_LOSS']) {
    assert.ok(!gamePoints.includes(gone), `${gone} is back in gamePoints.js`)
  }
  for (const rel of AWARD_PATHS) {
    const src = code(rel)
    assert.ok(/matchPayoutFor\(/.test(src), `${rel} does not take its amounts from the admin-set match payouts`)
    assert.ok(!/MATCH_AWARD_SHARE|awardMatchPoints|fullDailyAward/.test(src), `${rel} still uses the fixed pool shares`)
    assert.ok(!/cfg\.pointsPerWin|pointsPerWin:\s*true|\.pointsPerWin\b/.test(src), `${rel} reads the retired pointsPerWin setting`)
    assert.ok(!/dailyPointLimit\s*[*/]|[*/]\s*(cap|dailyCap)\b|\b(cap|dailyCap)\s*[*/]/.test(src), `${rel} works a payout out of the pool cap`)
  }
})

test('gToons Clash pays win and loss amounts, against a player and against the computer', () => {
  const src = code('server/socket-server.js')
  assert.ok(src.includes("loadMatchPayouts(db, 'Clash')"), 'Clash no longer reads its own payouts')
  assert.ok(src.includes('{ vsComputer: true, won: true }') && src.includes('{ vsComputer: true, won: false }'), 'the vs-computer win/loss amounts are not both paid')
  assert.ok(src.includes('{ vsComputer: false, won: uid === winnerUserId }'), 'a finished PvP match no longer pays winner and loser their own amounts')
  assert.ok(src.includes("loadMatchPayouts(db, 'OgGtoons')"), 'OG gToons practice no longer reads the OG gToons payouts')
  assert.ok(src.includes("{ vsComputer: true, won: result.outcome === 'PLAYER_WIN' }"), 'OG gToons practice no longer pays the vs-computer amounts')
  // Same-device pairs are paid nothing on both PvP endings (finish and clock run-out).
  assert.equal(src.split('playersShareDevice(db, p1Id, p2Id)').length - 1, 2)
})

test('the duel games (Ed, Edd n Eddy RPS, Pokemon) pay winner and loser from the game row', () => {
  const src = code('server/utils/duelRuntime.js')
  assert.ok(src.includes('...MATCH_PAYOUT_SELECT'), 'the duel config no longer selects the match payouts')
  assert.ok(src.includes('payouts: readMatchPayouts(game)'))
  assert.ok(src.includes("matchPayoutFor(cfg.payouts, { vsComputer: false, won: !!winnerUserId && uid === winnerUserId })"))
  assert.ok(src.includes("if (endReason === 'natural') {"), 'a match not played to the end must owe nobody anything')
  assert.ok(src.includes('pointsPerWin: owed[userId]'), 'each player is no longer paid their own amount')
  assert.ok(src.includes("match.sameIp || match.sameVisitorId) suppressReason = 'same_device'"))
})

test('the admin API validates, saves and logs the four amounts for every head-to-head game', () => {
  const src = code('server/api/admin/game-config.post.js')
  assert.ok(src.includes('for (const field of MATCH_PAYOUT_FIELDS)'))
  assert.ok(!/\bpointsPerWin\b/.test(src), 'the admin save still handles the retired pointsPerWin setting')
  // Clash and TKO share a branch, so four validate calls and four log calls cover the five
  // games (each count below also includes the helper's own definition where it matches).
  assert.equal(src.split('validateMatchPayouts(payload)').length - 1, 5)
  assert.equal(src.split('matchPayoutData(body)').length - 1, 6)
  assert.equal(src.split('await logMatchPayoutChanges(tx,').length - 1, 4)
})

test('the admin Games page has the four inputs on every head-to-head tab', () => {
  const src = read('components/newsite/admin/legacy/AdminLegacyGames.vue')
  for (const f of FIELDS) assert.ok(src.includes(`key: '${f}'`), `${f} has no input`)
  for (const game of ['Clash', 'TKO', 'EdRps', 'PokemonBattle', 'OgGtoons']) {
    assert.ok(src.includes(`matchPayoutInputs('${game}')`), `${game} tab has no payout inputs`)
    assert.ok(src.includes(`v-model.number="matchPayouts.${game}[f.key]"`), `${game} inputs are not bound`)
    assert.ok(src.includes(`loadMatchPayouts('${game}',`), `${game} payouts are never loaded`)
    assert.ok(src.includes(`...matchPayoutBody('${game}')`), `${game} payouts are never saved`)
  }
  assert.ok(!/PointsPerWin|not used/.test(src), 'a retired "Points Per Win" field is still on the page')
})
