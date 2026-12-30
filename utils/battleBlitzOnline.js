// utils/battleBlitzOnline.js
//
// The browser's side of online play for Teen Titans Battle Blitz: finds an opponent through
// server/utils/battleBlitzSocket.js, then carries messages between that server and the game.
// Plain functions around a socket and a state object, so it can be tested without a page;
// components/newsite/BattleBlitzOnline.vue is the screen for it.

const EV = name => `battleblitz:${name}`

// How long the two games get to start together.
const START_TIMEOUT_MS = 20_000

export const newOnlineState = () => ({
  // closed | lobby | starting | playing | waiting (for the opponent's connection) | leaving (are you sure?) | over
  screen: 'closed',
  connected: false,
  players: [],      // usernames who can be challenged
  waiting: 0,       // players in the random-match queue
  searching: false,
  sent: null,       // the challenge you sent: { id, username }
  received: null,   // the challenge you got: { id, username }
  opponent: '',
  message: ''
})

const CHALLENGE_OVER = {
  declined: 'turned down your challenge.',
  expired: "didn't answer in time.",
  busy: 'is busy now.',
  gone: 'left the online screen.',
  cancelled: 'took back the challenge.'
}

const MATCH_OVER = {
  left: name => `${name} left the fight.`,
  idle: () => 'The fight stopped because nobody was playing.',
  lost: name => `Lost touch with ${name}.`,
  gone: () => 'Your connection dropped for too long, so the fight ended.',
  old: () => 'You and your opponent have different versions of the game. Refresh the page and try again.',
  start: name => `Couldn't start the fight with ${name}. Try again.`
}

/**
 * `state` is a newOnlineState() object to keep up to date. `getSocket()` returns the connection and is
 * first called when the player opens the online screen. `getGame()` returns the running game's
 * `ROOT.online`, or null while it is still loading.
 */
export function createBattleBlitzOnline({ state, getSocket, getGame }) {
  let socket = null
  let matchId = null
  let startTimer = null

  const clearSearch = () => {
    state.searching = false
    state.sent = null
    state.received = null
  }

  function finish(reason) {
    if (!matchId) return
    clearTimeout(startTimer)
    matchId = null
    const describe = MATCH_OVER[reason] || MATCH_OVER.left
    state.message = describe(state.opponent)
    state.screen = 'over'
    getGame()?.stop()
  }

  const handlers = {
    connect() {
      state.connected = true
      if (matchId) socket.emit(EV('rejoin'), { matchId })
      else if (state.screen === 'lobby') socket.emit(EV('lobbyJoin'))
    },
    disconnect() {
      state.connected = false
      state.players = []
      // The server forgets a search or challenge when the connection goes. A fight has time to come back.
      clearSearch()
    },
    [EV('lobby')]({ players, waiting }) {
      state.players = players
      state.waiting = waiting
    },
    [EV('error')]({ message }) {
      if (state.screen === 'lobby') state.message = message
    },
    [EV('queueJoined')]() { state.searching = true },
    [EV('queueLeft')]({ reason } = {}) {
      state.searching = false
      if (reason === 'expired') state.message = 'Nobody else was looking for a fight. Try again later.'
    },
    [EV('challengeSent')](c) { state.sent = c },
    [EV('challengeReceived')](c) { state.received = c },
    [EV('challengeOver')]({ id, username, reason }) {
      const mine = state.sent?.id === id
      if (!mine && state.received?.id !== id) return
      if (mine) state.sent = null
      else state.received = null
      const own = mine ? 'cancelled' : 'declined'
      if (reason !== own && CHALLENGE_OVER[reason]) state.message = `${username} ${CHALLENGE_OVER[reason]}`
    },
    [EV('matchStart')](m) {
      const game = getGame()
      if (state.screen !== 'lobby' || !game?.ready) {
        socket.emit(EV('leave'))
        return
      }
      matchId = m.matchId
      clearSearch()
      Object.assign(state, { screen: 'starting', opponent: m.opponent, message: '' })
      socket.emit(EV('lobbyLeave'))
      startTimer = setTimeout(() => leave('start'), START_TIMEOUT_MS)
      const id = m.matchId
      game.start({
        host: m.host,
        send: message => { if (matchId === id) socket.emit(EV('control'), message) },
        // Not worth keeping while the connection is down: the next one repeats what is missing.
        sendFrame: message => { if (matchId === id) socket.volatile.emit(EV('frame'), message) },
        on(what, reason) {
          if (matchId !== id) return
          if (what === 'ended') return leave(reason)
          clearTimeout(startTimer)
          if (state.screen !== 'leaving') state.screen = what
        }
      })
    },
    [EV('control')](m) { if (matchId) getGame()?.control(m) },
    [EV('frame')](m) { if (matchId) getGame()?.frame(m) },
    [EV('matchEnd')](m) { if (m.matchId === matchId) finish(m.reason) }
  }

  /** Ends the fight from this side and says why. */
  function leave(reason) {
    if (!matchId) return
    socket.emit(EV('leave'))
    finish(reason)
  }

  function toLobby() {
    Object.assign(state, { screen: 'lobby', message: '' })
    if (!socket) {
      socket = getSocket()
      for (const [event, fn] of Object.entries(handlers)) socket.on(event, fn)
    }
    // Otherwise 'connect' does this.
    if (socket.connected) handlers.connect()
  }

  return {
    /** The ONLINE button, which reads LEAVE during a fight. */
    press() {
      if (matchId) state.screen = 'leaving'
      else if (state.screen === 'closed' && getGame()?.ready) toLobby()
    },
    toLobby,
    close() {
      if (state.screen === 'lobby') socket.emit(EV('lobbyLeave'))
      clearSearch()
      state.screen = 'closed'
    },
    stay() { if (state.screen === 'leaving') state.screen = 'playing' },
    leave() {
      leave('left')
      state.screen = 'closed'
    },
    search() {
      state.message = ''
      socket.emit(EV('queueJoin'))
    },
    stopSearch() { socket.emit(EV('queueLeave')) },
    challenge(username) {
      state.message = ''
      socket.emit(EV('challengeSend'), { username })
    },
    cancelChallenge() { if (state.sent) socket.emit(EV('challengeCancel'), { id: state.sent.id }) },
    answer(accept) { if (state.received) socket.emit(EV('challengeAnswer'), { id: state.received.id, accept }) },
    /** The page is going away. The server drops this player from the lobby and any fight. */
    destroy() {
      clearTimeout(startTimer)
      if (!socket) return
      if (matchId) socket.emit(EV('leave'))
      matchId = null
      socket.disconnect()
    }
  }
}
