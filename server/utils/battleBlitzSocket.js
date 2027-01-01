// server/utils/battleBlitzSocket.js
//
// Online play for Teen Titans Battle Blitz (a classic game, utils/classicGames.js): the random-match
// queue, direct challenges, and passing messages between the two players in a fight. Built like
// ogGtoonsSocket.js and registered the same way from socket-server.js.
//
// The fight itself runs in both browsers from the same random seed, and they swap only button presses.
// So this module never knows the score: online fights pay no points, carry no stake and are not saved.
// If that ever changes, the result must not be taken from a client.
//
// Security: every action is for the user resolved from the session cookie. The two relay handlers run
// about 30 times a second per player, so they use the match this module put on socket.data instead of
// resolving the user again. Relayed messages are rebuilt field by field, never passed through as sent.
//
// State is in memory in this one process, like the other live games. A restart ends the fights in it.

import { randomUUID } from 'crypto'
import { createMatchQueue } from './ogGtoonsQueue.js'

const EV = name => `battleblitz:${name}`

export const RECONNECT_GRACE_MS = 30_000
const QUEUE_STALE_MS = 5 * 60 * 1000
const CHALLENGE_STALE_MS = 2 * 60 * 1000
const MATCH_IDLE_MS = 5 * 60 * 1000
const SWEEP_INTERVAL_MS = 30_000

// Most messages one connection may relay per second. The game sends 30 frames.
const RELAY_LIMIT = 90

const queue = createMatchQueue() // { userId, username, socket, joinedAt }
const lobby = new Map()          // userId -> { username, sockets: Set<socket> }, everyone with the online screen open
const challenges = new Map()     // id -> { id, from: { userId, username, socket }, toUserId, toUsername, createdAt }
const matches = new Map()        // id -> { id, players: [{ userId, username, socket, dropTimer }], lastActivity }
const matchByUser = new Map()    // userId -> match id

/* ── Relayed messages ─────────────────────────────────────────────────────────────────────── */

const int = (v, max = 0x7fffffff) => Number.isInteger(v) && v >= 0 && v <= max
const time = v => typeof v === 'number' && Number.isFinite(v)

/** One device's button presses: `i` holds the ones from frame `b` on, `h` a checksum of an earlier frame. */
export function cleanFrame(m) {
  if (!m || typeof m !== 'object') return null
  const { e, a, b, i, t, h } = m
  if (![e, a, b, t].every(v => int(v)) || !Array.isArray(i) || i.length > 60 || !i.every(v => int(v, 0xffff))) return null
  const hash = Array.isArray(h) && h.length === 2 && int(h[0]) && Number.isInteger(h[1]) ? [h[0], h[1]] : 0
  return { e, a, b, i: [...i], t, h: hash }
}

/** The messages that start a fight or put the two games back in step. */
export function cleanControl(m) {
  switch (m?.k) {
    case 'hi': return typeof m.v === 'string' && m.v.length <= 20 ? { k: 'hi', v: m.v } : null
    case 'old': return { k: 'old' }
    case 'ping':
    case 'pong': return time(m.t) ? { k: m.k, t: m.t } : null
    case 'slip': return int(m.e) ? { k: 'slip', e: m.e } : null
    case 'go': return int(m.e) && int(m.seed) && int(m.d, 30) ? { k: 'go', e: m.e, seed: m.seed, d: m.d, slip: m.slip ? 1 : 0 } : null
    default: return null
  }
}

function underRelayLimit(socket) {
  const now = Date.now()
  const w = socket.data.battleBlitzRelay
  if (!w || now - w.start >= 1000) {
    socket.data.battleBlitzRelay = { start: now, count: 1 }
    return true
  }
  return ++w.count <= RELAY_LIMIT
}

/* ── Lobby ────────────────────────────────────────────────────────────────────────────────── */

const challengeInvolving = userId => [...challenges.values()].find(c => c.from.userId === userId || c.toUserId === userId)
const isFree = userId => !matchByUser.has(userId) && !queue.has(userId) && !challengeInvolving(userId)

function emitToUser(userId, event, payload) {
  for (const s of lobby.get(userId)?.sockets ?? []) s.emit(EV(event), payload)
}

let lobbyTimer = null

/** Sends everyone on the online screen their list of players. Debounced, as changes come in bursts. */
function updateLobby() {
  if (lobbyTimer) return
  lobbyTimer = setTimeout(() => {
    lobbyTimer = null
    const free = [...lobby].filter(([userId]) => isFree(userId)).map(([userId, { username }]) => ({ userId, username }))
      .sort((a, b) => a.username.localeCompare(b.username, undefined, { sensitivity: 'base' }))
    for (const userId of lobby.keys()) {
      emitToUser(userId, 'lobby', {
        players: free.filter(p => p.userId !== userId).map(p => p.username),
        waiting: queue.size
      })
    }
  }, 150)
  lobbyTimer.unref?.()
}

function leaveLobby(socket) {
  const userId = socket.data.battleBlitzLobbyUserId
  if (!userId) return
  socket.data.battleBlitzLobbyUserId = null
  const entry = lobby.get(userId)
  entry?.sockets.delete(socket)
  if (entry && !entry.sockets.size) lobby.delete(userId)
  if (queue.get(userId)?.socket === socket) queue.remove(userId)
  for (const c of [...challenges.values()]) {
    if (c.from.socket === socket || (c.toUserId === userId && !lobby.has(userId))) dropChallenge(c, 'gone')
  }
  updateLobby()
}

/** Ends a challenge that never became a fight and tells both sides. */
function dropChallenge(c, reason) {
  if (!challenges.delete(c.id)) return
  c.from.socket.emit(EV('challengeOver'), { id: c.id, username: c.toUsername, reason })
  emitToUser(c.toUserId, 'challengeOver', { id: c.id, username: c.from.username, reason })
  updateLobby()
}

/* ── Matches ──────────────────────────────────────────────────────────────────────────────── */

/** Everything here is synchronous, so a player can never be put in two fights at once. */
function startMatch(a, b) {
  const match = { id: randomUUID(), players: [a, b].map(p => ({ ...p, dropTimer: null })), lastActivity: Date.now() }
  matches.set(match.id, match)
  for (const p of match.players) {
    queue.remove(p.userId)
    const pending = challengeInvolving(p.userId)
    if (pending) dropChallenge(pending, 'busy')
    matchByUser.set(p.userId, match.id)
  }
  // The first player hosts: that browser picks the random seed both fights start from.
  match.players.forEach((p, i) => {
    p.socket.data.battleBlitzMatchId = match.id
    p.socket.emit(EV('matchStart'), { matchId: match.id, host: i === 0, opponent: match.players[1 - i].username })
  })
  updateLobby()
}

function endMatch(match, reason, exceptUserId = null) {
  if (!matches.delete(match.id)) return
  for (const p of match.players) {
    clearTimeout(p.dropTimer)
    if (matchByUser.get(p.userId) === match.id) matchByUser.delete(p.userId)
    if (p.socket.data.battleBlitzMatchId === match.id) p.socket.data.battleBlitzMatchId = null
    if (p.userId !== exceptUserId) p.socket.emit(EV('matchEnd'), { matchId: match.id, reason })
  }
  updateLobby()
}

/** This connection's fight, as `{ match, me, them }`, or null. */
function currentMatch(socket) {
  const match = matches.get(socket.data.battleBlitzMatchId)
  const i = match ? match.players.findIndex(p => p.socket === socket) : -1
  return i < 0 ? null : { match, me: match.players[i], them: match.players[1 - i] }
}

function pairQueue() {
  for (;;) {
    const pair = queue.takePair(
      e => e.socket.connected !== false && !matchByUser.has(e.userId),
      e => e.socket.emit(EV('queueLeft'))
    )
    if (!pair) return
    startMatch(...pair)
  }
}

export function sweepBattleBlitz(now = Date.now()) {
  for (const e of queue.removeOlderThan(now - QUEUE_STALE_MS)) e.socket.emit(EV('queueLeft'), { reason: 'expired' })
  for (const c of [...challenges.values()]) if (now - c.createdAt > CHALLENGE_STALE_MS) dropChallenge(c, 'expired')
  for (const m of [...matches.values()]) if (now - m.lastActivity > MATCH_IDLE_MS) endMatch(m, 'idle')
  updateLobby()
}

let sweepTimer = null
export function startBattleBlitzSweep() {
  if (sweepTimer) return
  sweepTimer = setInterval(() => sweepBattleBlitz(), SWEEP_INTERVAL_MS)
  sweepTimer.unref?.()
}

/* ── Registration ─────────────────────────────────────────────────────────────────────────── */

/** `isEnabled()` resolves to whether an admin has the game switched on. */
export function registerBattleBlitz(io, socket, resolveSocketUser, { isEnabled }) {
  socket.data = socket.data || {}
  const fail = (code, message) => socket.emit(EV('error'), { code, message })

  /** Registers a handler that gets the signed-in user first. */
  const on = (name, handler) => socket.on(EV(name), async (payload) => {
    try {
      const user = await resolveSocketUser(socket)
      if (!user) return fail('unauth', 'Please sign in again to play online.')
      if (socket.connected === false) return
      await handler(user, payload && typeof payload === 'object' ? payload : {})
    } catch (err) {
      console.error(`[battleBlitz] ${name} failed:`, err?.message || err)
      fail('failed', 'Something went wrong. Try again.')
    }
  })

  /** Whether this player can look for a fight. Clears away one they left by closing or reloading the page. */
  const canStart = (user) => {
    if (socket.data.battleBlitzLobbyUserId !== user.id) {
      fail('notReady', 'Online play is not ready. Try again in a moment.')
      return false
    }
    const match = matches.get(matchByUser.get(user.id))
    if (!match) return true
    if (match.players.find(p => p.userId === user.id).socket.connected === false) {
      endMatch(match, 'left', user.id)
      return true
    }
    fail('inMatch', 'You are already in a fight in another tab.')
    return false
  }

  // Joining waits on the database, and the screen may be closed again meanwhile.
  let wantsLobby = false
  socket.on(EV('lobbyJoin'), () => { wantsLobby = true })
  on('lobbyJoin', async (user) => {
    if (!await isEnabled()) return fail('disabled', 'Online play is not available right now.')
    if (!wantsLobby || socket.connected === false) return
    const entry = lobby.get(user.id) || { username: user.username, sockets: new Set() }
    entry.sockets.add(socket)
    lobby.set(user.id, entry)
    socket.data.battleBlitzLobbyUserId = user.id
    updateLobby()
  })

  socket.on(EV('lobbyLeave'), () => {
    wantsLobby = false
    leaveLobby(socket)
  })

  on('queueJoin', (user) => {
    if (!canStart(user)) return
    const pending = challengeInvolving(user.id)
    if (pending) dropChallenge(pending, 'busy')
    queue.add({ userId: user.id, username: user.username, socket, joinedAt: Date.now() })
    socket.emit(EV('queueJoined'))
    updateLobby()
    pairQueue()
  })

  on('queueLeave', (user) => {
    queue.remove(user.id)
    socket.emit(EV('queueLeft'))
    updateLobby()
  })

  on('challengeSend', (user, { username }) => {
    if (!canStart(user)) return
    const target = [...lobby].find(([id, p]) => p.username === username && id !== user.id)
    if (!target || !isFree(target[0])) return fail('unavailable', 'That player is not free right now.')
    if (challengeInvolving(user.id)) return fail('pending', 'You already have a challenge waiting.')
    queue.remove(user.id)
    const c = {
      id: randomUUID(), from: { userId: user.id, username: user.username, socket },
      toUserId: target[0], toUsername: target[1].username, createdAt: Date.now()
    }
    challenges.set(c.id, c)
    socket.emit(EV('challengeSent'), { id: c.id, username: c.toUsername })
    emitToUser(c.toUserId, 'challengeReceived', { id: c.id, username: user.username })
    updateLobby()
  })

  on('challengeAnswer', (user, { id, accept }) => {
    const c = challenges.get(id)
    if (!c || c.toUserId !== user.id) return fail('gone', 'That challenge is no longer open.')
    if (!accept) return dropChallenge(c, 'declined')
    if (!canStart(user)) return
    if (c.from.socket.connected === false || matchByUser.has(c.from.userId)) return dropChallenge(c, 'gone')
    challenges.delete(c.id)
    // Other tabs of either player may still show the challenge.
    emitToUser(c.toUserId, 'challengeOver', { id: c.id, username: c.from.username, reason: 'accepted' })
    startMatch(c.from, { userId: user.id, username: user.username, socket })
  })

  on('challengeCancel', (user, { id }) => {
    const c = challenges.get(id)
    if (c?.from.userId === user.id) dropChallenge(c, 'cancelled')
  })

  // A page whose connection dropped mid-fight comes back with the match it was in.
  on('rejoin', (user, { matchId }) => {
    const match = matches.get(matchId)
    const i = match ? match.players.findIndex(p => p.userId === user.id) : -1
    if (i < 0) return socket.emit(EV('matchEnd'), { matchId, reason: 'gone' })
    const me = match.players[i]
    clearTimeout(me.dropTimer)
    me.dropTimer = null
    if (me.socket !== socket) me.socket.data.battleBlitzMatchId = null
    me.socket = socket
    socket.data.battleBlitzMatchId = match.id
    match.lastActivity = Date.now()
  })

  socket.on(EV('leave'), () => {
    const cur = currentMatch(socket)
    if (cur) endMatch(cur.match, 'left', cur.me.userId)
  })

  socket.on(EV('control'), (raw) => {
    const cur = underRelayLimit(socket) && currentMatch(socket)
    const message = cur && cleanControl(raw)
    if (!message) return
    cur.match.lastActivity = Date.now()
    cur.them.socket.emit(EV('control'), message)
  })

  // Each message repeats whatever the other side has not confirmed yet, so a lost one does no harm and
  // none are queued up for a player whose connection has stalled.
  socket.on(EV('frame'), (raw) => {
    const cur = underRelayLimit(socket) && currentMatch(socket)
    const frame = cur && cleanFrame(raw)
    if (!frame) return
    cur.match.lastActivity = Date.now()
    cur.them.socket.volatile.emit(EV('frame'), frame)
  })

  socket.on('disconnecting', () => {
    leaveLobby(socket)
    const cur = currentMatch(socket)
    if (!cur) return
    clearTimeout(cur.me.dropTimer)
    cur.me.dropTimer = setTimeout(() => endMatch(cur.match, 'left', cur.me.userId), RECONNECT_GRACE_MS)
    cur.me.dropTimer.unref?.()
  })
}
