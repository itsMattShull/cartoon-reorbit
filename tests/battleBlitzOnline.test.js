import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { registerBattleBlitz, sweepBattleBlitz, cleanFrame, cleanControl } from '../server/utils/battleBlitzSocket.js'
import { createBattleBlitzOnline, newOnlineState } from '../utils/battleBlitzOnline.js'

const EV = name => `battleblitz:${name}`
const settle = (ms = 5) => new Promise(resolve => setTimeout(resolve, ms))
const lobbyUpdate = () => settle(190)

/** A joined pair of fake sockets: what the server emits reaches the client side, and the reverse. */
function connection(userId, { enabled = true } = {}) {
  const server = new EventEmitter()
  const client = new EventEmitter()
  const hear = { server: server.emit.bind(server), client: client.emit.bind(client) }
  Object.assign(server, { data: {}, connected: true })
  client.connected = true
  server.emit = (...args) => { if (server.connected) hear.client(...structuredClone(args)) }
  client.emit = (...args) => { if (server.connected) hear.server(...structuredClone(args)) }
  server.volatile = server
  client.volatile = client
  client.drop = () => {
    hear.server('disconnecting')
    server.connected = client.connected = false
    hear.client('disconnect')
  }
  client.disconnect = client.drop
  registerBattleBlitz(null, server, async () => (userId ? { id: userId, username: userId.toUpperCase() } : null),
    { isEnabled: async () => enabled })
  return client
}

/** A player with the real client code, a fake game, and a connection to the real server module. */
function player(userId, options) {
  const state = newOnlineState()
  const game = {
    ready: true, link: null, stopped: 0, got: [],
    start(link) { this.link = link },
    stop() { this.stopped++ },
    control(m) { this.got.push(m) },
    frame(m) { this.got.push(m) }
  }
  let socket = null
  const online = createBattleBlitzOnline({
    state, getGame: () => game,
    getSocket: () => (socket = connection(userId, options))
  })
  return { state, game, online, get socket() { return socket } }
}

async function inLobby(...ids) {
  const players = ids.map(id => player(id))
  players.forEach(p => p.online.press())
  await lobbyUpdate()
  return players
}

async function fighting(...ids) {
  const [a, b] = await inLobby(...ids)
  a.online.search()
  await settle()
  b.online.search()
  await settle()
  return [a, b]
}

const goAway = (...players) => players.forEach(p => p.online.destroy())

test('two players searching are paired, and exactly one hosts', async () => {
  const [a, b] = await fighting('a1', 'b1')
  assert.equal(a.state.screen, 'starting')
  assert.equal(a.state.opponent, 'B1')
  assert.equal(b.state.opponent, 'A1')
  assert.deepEqual([a.game.link.host, b.game.link.host], [true, false])
  goAway(a, b)
})

test('a third player does not join a fight that is full', async () => {
  const [a, b] = await fighting('a2', 'b2')
  const c = player('c2')
  c.online.press()
  await settle()
  c.online.search()
  await settle()
  assert.equal(c.state.searching, true)
  assert.equal(c.state.screen, 'lobby')
  goAway(a, b, c)
})

test('a player can challenge someone from the list and be accepted', async () => {
  const [a, b] = await inLobby('a3', 'b3')
  assert.deepEqual(a.state.players, ['B3'])
  a.online.challenge('B3')
  await settle()
  assert.equal(b.state.received.username, 'A3')
  b.online.answer(true)
  await settle()
  assert.deepEqual([a.state.screen, b.state.screen], ['starting', 'starting'])
  goAway(a, b)
})

test('a declined challenge tells the sender, and both are free again', async () => {
  const [a, b] = await inLobby('a4', 'b4')
  a.online.challenge('B4')
  await settle()
  b.online.answer(false)
  await lobbyUpdate()
  assert.equal(a.state.sent, null)
  assert.match(a.state.message, /B4 turned down/)
  assert.equal(b.state.message, '')
  assert.deepEqual(b.state.players, ['A4'])
  goAway(a, b)
})

test("nobody can answer a challenge that was sent to someone else", async () => {
  const [a, b, c] = await inLobby('a5', 'b5', 'c5')
  a.online.challenge('B5')
  await settle()
  c.socket.emit(EV('challengeAnswer'), { id: b.state.received.id, accept: true })
  await settle()
  assert.equal(a.state.screen, 'lobby')
  assert.ok(b.state.received)
  goAway(a, b, c)
})

test('messages reach the opponent only, and only during the fight', async () => {
  const [a, b] = await fighting('a6', 'b6')
  const [c] = await inLobby('c6')
  const frame = { e: 1, a: 0, b: 0, i: [1, 2], t: 3, h: 0 }
  a.game.link.sendFrame(frame)
  a.game.link.send({ k: 'ping', t: 1.5 })
  c.socket.emit(EV('frame'), frame)
  assert.deepEqual(b.game.got, [frame, { k: 'ping', t: 1.5 }])
  assert.deepEqual(a.game.got, [])
  goAway(a, b, c)
})

test('leaving ends the fight for the other player', async () => {
  const [a, b] = await fighting('a7', 'b7')
  a.game.link.on('playing')
  assert.equal(a.state.screen, 'playing')
  a.online.press()
  assert.equal(a.state.screen, 'leaving')
  a.online.leave()
  assert.equal(a.state.screen, 'closed')
  assert.equal(b.state.screen, 'over')
  assert.match(b.state.message, /A7 left the fight/)
  assert.deepEqual([a.game.stopped, b.game.stopped], [1, 1])
  goAway(a, b)
})

test('a dropped connection can come back to the same fight', async () => {
  const [a, b] = await fighting('a8', 'b8')
  let matchId
  // The match id only travels to the page that is in the fight, so take it from the client's own rejoin.
  const old = a.socket
  old.drop()
  assert.equal(b.state.screen, 'starting')
  const back = connection('a8')
  old.emit = (event, payload) => { if (event === EV('rejoin')) matchId = payload.matchId }
  old.listeners('connect')[0]()
  back.emit(EV('rejoin'), { matchId })
  await settle()
  back.emit(EV('control'), { k: 'ping', t: 2 })
  assert.deepEqual(b.game.got, [{ k: 'ping', t: 2 }])
  back.emit(EV('leave'))
  assert.equal(b.state.screen, 'over')
  goAway(b)
})

test("a stranger cannot rejoin someone else's fight", async () => {
  const [a, b] = await fighting('a9', 'b9')
  let matchId
  a.socket.on(EV('matchEnd'), m => { matchId = m.matchId })
  const stranger = connection('x9')
  let refused
  stranger.on(EV('matchEnd'), m => { refused = m.reason })
  b.online.leave()
  stranger.emit(EV('rejoin'), { matchId })
  await settle()
  assert.equal(refused, 'gone')
  goAway(a, b)

  const [c, d] = await fighting('c9', 'd9')
  const id = await new Promise((resolve) => {
    c.socket.drop()
    c.socket.emit = (event, payload) => event === EV('rejoin') && resolve(payload.matchId)
    c.socket.listeners('connect')[0]()
  })
  refused = null
  stranger.emit(EV('rejoin'), { matchId: id })
  await settle()
  assert.equal(refused, 'gone')
  stranger.emit(EV('control'), { k: 'ping', t: 1 })
  assert.deepEqual(d.game.got, [])
  d.online.leave()
})

test('reloading the page mid-fight frees the player to start another', async () => {
  const [a, b] = await fighting('a10', 'b10')
  a.socket.drop()
  const [again] = await inLobby('a10')
  again.online.search()
  await settle()
  assert.equal(again.state.searching, true)
  assert.equal(b.state.screen, 'over')
  goAway(again, b)
})

test('closing the screen before the server has let you in leaves nobody behind', async () => {
  const a = player('a11')
  a.online.press()
  a.online.close()
  const [b] = await inLobby('b11')
  assert.deepEqual(b.state.players, [])
  goAway(a, b)
})

test('signed-out players and a switched-off game are turned away', async () => {
  const out = player(null)
  out.online.press()
  await settle()
  assert.match(out.state.message, /sign in/)
  const off = player('a12', { enabled: false })
  off.online.press()
  await settle()
  assert.match(off.state.message, /not available/)
  off.online.search()
  await settle()
  assert.equal(off.state.searching, false)
  goAway(out, off)
})

test('old searches and challenges are swept up', async () => {
  const [a, b, c] = await inLobby('a13', 'b13', 'c13')
  a.online.challenge('B13')
  c.online.search()
  await settle()
  sweepBattleBlitz(Date.now() + 10 * 60 * 1000)
  assert.equal(a.state.sent, null)
  assert.match(a.state.message, /B13 didn't answer/)
  assert.equal(b.state.received, null)
  assert.equal(c.state.searching, false)
  goAway(a, b, c)
})

test('one connection cannot flood its opponent', async () => {
  const [a, b] = await fighting('a14', 'b14')
  for (let t = 0; t < 500; t++) a.game.link.send({ k: 'ping', t })
  assert.ok(b.game.got.length <= 180, `${b.game.got.length} messages got through`)
  goAway(a, b)
})

test('relayed messages are rebuilt, and malformed ones dropped', () => {
  const frame = { e: 1, a: 2, b: 0, i: [0, 64], t: 5, h: [0, -7] }
  assert.deepEqual(cleanFrame({ ...frame, extra: 'x' }), frame)
  for (const bad of [null, 'x', {}, { ...frame, i: Array(61).fill(0) }, { ...frame, i: ['<b>'] }, { ...frame, t: -1 }]) {
    assert.equal(cleanFrame(bad), null)
  }
  assert.deepEqual(cleanControl({ k: 'go', e: 1, seed: 9, d: 4, slip: 0, extra: 'x' }), { k: 'go', e: 1, seed: 9, d: 4, slip: 0 })
  for (const bad of [null, {}, { k: 'chat', text: 'hi' }, { k: 'go', e: 1, seed: 'x', d: 4 }, { k: 'hi', v: 'x'.repeat(21) }]) {
    assert.equal(cleanControl(bad), null)
  }
})
