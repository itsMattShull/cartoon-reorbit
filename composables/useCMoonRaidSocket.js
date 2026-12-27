// /composables/useCMoonRaidSocket.js
// Thin Socket.IO wrapper for the cMoon Enemy Battles raid boss co-op mode (see
// server/utils/cmoonRaidSocket.js) — same module-scoped-singleton shape as useClashSocket.js so
// every component sharing one browser tab talks to the same connection.
import { ref } from 'vue'
import { io } from 'socket.io-client'
import { useRuntimeConfig } from '#imports'

const raidState = ref(null)   // latest cmoonraid:created/state/roundOpened/roundResolved/ended payload
const lastRound = ref(null)   // the most recent cmoonraid:roundResolved's `round` detail, for the reveal UI
const lastKicked = ref(null)  // most recent cmoonraid:participantKicked payload (AFK), for the remaining party's overlay
const lastError = ref('')
const isConnected = ref(false)
const currentRaidId = ref(null)
// Raid Boss Lobby (cross-cMoon raids) — the live open-raid list while the lobby modal is open.
const lobbyRaids = ref([])
const lobbyLoaded = ref(false)
const lobbyViewer = ref({ inCMoon: true, currentRaidId: null })
// serverNow - Date.now() at the last lobby push: join countdowns use the server's clock, so a
// phone whose clock is off by a minute still sees the right seconds left.
const lobbyClockOffsetMs = ref(0)
// Most recent "squad up in-room" invite received from another player in a MyOrbit room (see
// myorbit:inviteToRaid in server/utils/myOrbitSocket.js) — a one-shot notification, not a log,
// same "latest wins" shape as useMyOrbitSocket.js's own lastEmoteEvent. Cleared by dismissInvite()
// once the viewer has acted on it (joined or dismissed) so a stale invite can't pop up again.
const incomingInvite = ref(null)
// Quick-chat feed (see cmoonraid:quickChat's own comment in cmoonRaidSocket.js) — an append-only
// list rather than "latest wins" like lastKicked above, since two different players can each fire
// one in the same instant and the page needs to show both fading bubbles, not just the second.
// Trimmed to the most recent 20 so a long-running raid's array doesn't grow unbounded; the page
// itself is responsible for its own 5s fade timers, keyed off each entry's own `id`.
const quickChatEvents = ref([])
let lobbySubscribers = 0
let socket

export function useCMoonRaidSocket() {
  if (!socket) {
    const runtime = useRuntimeConfig()
    socket = io(
      import.meta.env.PROD ? undefined : `http://localhost:${runtime.public.socketPort}`,
      { reconnectionDelayMax: 5000, withCredentials: true }
    )

    socket.on('connect', () => {
      isConnected.value = true
      if (currentRaidId.value) socket.emit('cmoonraid:getState', { raidId: currentRaidId.value })
      // A reconnect drops server-side room membership — rejoin the lobby if it's still open.
      if (lobbySubscribers > 0) socket.emit('cmoonraid:lobbySubscribe')
    })
    socket.on('disconnect', () => { isConnected.value = false })

    const applyState = (state) => { raidState.value = state; if (state?.id) currentRaidId.value = state.id }
    socket.on('cmoonraid:created', applyState)
    socket.on('cmoonraid:state', applyState)
    socket.on('cmoonraid:participantJoined', applyState)
    socket.on('cmoonraid:participantLeft', applyState)
    socket.on('cmoonraid:roundOpened', (state) => { lastRound.value = null; applyState(state) })
    socket.on('cmoonraid:participantActed', applyState)
    socket.on('cmoonraid:roundResolved', (state) => { lastRound.value = state.round || null; applyState(state) })
    socket.on('cmoonraid:ended', applyState)
    // Sent directly to THIS socket only (never broadcast — see cmoonraid:leave's own comment in
    // cmoonRaidSocket.js), since by the time it fires this socket already left the room and would
    // never receive the room-wide participantLeft broadcast meant for everyone else. Clears local
    // state so the raid page can tell "I left" apart from "still loading" and navigate away.
    socket.on('cmoonraid:leftRaid', (payload) => {
      if (!payload?.raidId || payload.raidId === currentRaidId.value) {
        raidState.value = null
        currentRaidId.value = null
      }
    })
    // Targeted the same way as leftRaid above — applyAfkKicks (cmoonRaidSocket.js) can't call
    // socket.leave() directly the way a voluntary leave does (it doesn't run inside this player's
    // own socket handler), but it does remove this socket from the raid room server-side via
    // socketsLeave before broadcasting, so by the time the room-wide participantKicked broadcast
    // below goes out, this socket is already gone and never receives it. Reuses the same "I'm
    // out, show why" shape as leftRaid, just with a message the page surfaces through lastError.
    socket.on('cmoonraid:kicked', (payload) => {
      if (!payload?.raidId || payload.raidId === currentRaidId.value) {
        lastError.value = 'You were kicked from the raid for inactivity.'
        raidState.value = null
        currentRaidId.value = null
      }
    })
    // Room-wide — reaches everyone STILL in the raid (the kicked player already got the targeted
    // event above and is on their way out). Applies the refreshed roster like every other state
    // push, and separately stamps `lastKicked` with a fresh object each time so the raid page's
    // own watcher can fire a banner even if the same userId is kicked twice in one raid.
    socket.on('cmoonraid:participantKicked', (payload) => {
      applyState(payload)
      lastKicked.value = { kicked: payload?.kicked || [], at: Date.now() }
    })
    // Broadcast to the WHOLE room (unlike cmoonraid:leftRaid above, which is targeted — a cancel
    // kicks out every current participant, not just the caller) — see cmoonraid:cancelRaid's own
    // comment in cmoonRaidSocket.js. Clears local state the same way leftRaid does, and surfaces
    // the message through lastError so the page's existing "no raid loaded" branch shows it.
    socket.on('cmoonraid:cancelled', (payload) => {
      // Guarded the same way cmoonraid:leftRaid is just above (there by raidId, here by id —
      // this event's payload is a plain publicRaidView spread, which names it `id`) rather than
      // trusting that this socket can never still be a stale member of an old raid's room while
      // genuinely in a different, newer one — defensive, not relied on by any known live path.
      if (!payload?.id || payload.id === currentRaidId.value) {
        lastError.value = payload?.message || 'This raid was cancelled.'
        raidState.value = null
        currentRaidId.value = null
      }
    })
    socket.on('cmoonraid:error', (payload) => { lastError.value = payload?.message || 'Something went wrong' })
    socket.on('cmoonraid:lobby', (payload) => {
      lobbyRaids.value = Array.isArray(payload?.raids) ? payload.raids : []
      if (Number.isFinite(payload?.serverNow)) lobbyClockOffsetMs.value = payload.serverNow - Date.now()
      lobbyLoaded.value = true
    })
    socket.on('cmoonraid:lobbyViewer', (payload) => {
      lobbyViewer.value = { inCMoon: payload?.inCMoon !== false, currentRaidId: payload?.currentRaidId || null }
    })
    // Not namespaced cmoonraid:* on the wire — see myorbit:inviteToRaid's own comment in
    // myOrbitSocket.js for why it's named plainly (it's about a raid, not about MyOrbit, even
    // though it's sent FROM a MyOrbit handler).
    socket.on('cmoonraid:invite', (payload) => {
      if (payload?.raidId) incomingInvite.value = payload
    })
    socket.on('cmoonraid:quickChat', (payload) => {
      if (!payload?.id) return
      quickChatEvents.value = [...quickChatEvents.value, payload].slice(-20)
    })
  }

  function startRaid(enemyMemberId, { isPrivate = false, difficultyTier = null } = {}) {
    lastError.value = ''
    socket.emit('cmoonraid:start', { enemyMemberId, isPrivate, difficultyTier })
  }
  function joinRaid(raidId) {
    lastError.value = ''
    currentRaidId.value = raidId
    socket.emit('cmoonraid:join', { raidId })
  }
  function leaveRaid(raidId) {
    socket.emit('cmoonraid:leave', { raidId })
  }
  function getState(raidId) {
    currentRaidId.value = raidId
    socket.emit('cmoonraid:getState', { raidId })
  }
  function submitAction(raidId, action, roundNumber) {
    lastError.value = ''
    socket.emit('cmoonraid:action', { raidId, action, roundNumber })
  }
  // Lobby controls (see cmoonRaidSocket.js's own registerCMoonRaid comment for what each does
  // server-side) — initiator-only toggleKeepOpen/forceStart, any-participant voteSpeedUp.
  function toggleKeepOpen(raidId, keepOpen) {
    lastError.value = ''
    socket.emit('cmoonraid:toggleKeepOpen', { raidId, keepOpen })
  }
  function forceStartRaid(raidId) {
    lastError.value = ''
    socket.emit('cmoonraid:forceStart', { raidId })
  }
  function voteSpeedUp(raidId) {
    lastError.value = ''
    socket.emit('cmoonraid:voteSpeedUp', { raidId })
  }
  // FORMING only (see cmoonraid:setSpecialAttack's own comment in cmoonRaidSocket.js) — any
  // participant can change which special attack they'll fight THIS raid with while the lobby's
  // still open; specialAttackId: null clears back to the cMoon's own default. Also persists as the
  // player's account-wide Settings default, same as the plain REST choose-special-attack endpoint.
  // Takes an optional onResult(ok, message) callback, invoked once the server acks THIS specific
  // request — unlike every other call here, the raid page needs to confirm/roll back its own
  // optimistic update, and the shared `lastError` ref (set by ANY later error/kick/cancel in this
  // raid, not just this call) is too ambiguous a signal for that; see the server handler's own
  // comment for the bug this used to cause.
  function setSpecialAttack(raidId, specialAttackId, onResult) {
    lastError.value = ''
    socket.emit('cmoonraid:setSpecialAttack', { raidId, specialAttackId }, (res) => {
      if (typeof onResult === 'function') onResult(!!res?.ok, res?.message || '')
    })
  }
  // Initiator-only: cancel the whole FORMING lobby, kicking out every other participant too —
  // see cmoonraid:cancelRaid's own comment in cmoonRaidSocket.js.
  function cancelRaid(raidId) {
    lastError.value = ''
    socket.emit('cmoonraid:cancelRaid', { raidId })
  }
  // Any current participant, FORMING or IN_PROGRESS alike — fires one admin-configured
  // quick-chat line to the whole raid room. The 2s cooldown is enforced server-side
  // (cmoonraid:quickChat's own comment in cmoonRaidSocket.js); this emit is fire-and-forget,
  // same as voteSpeedUp above, so a bypassed cooldown just gets silently dropped server-side.
  function sendQuickChat(raidId, messageId) {
    socket.emit('cmoonraid:quickChat', { raidId, messageId })
  }

  // Ref-counted so two open lobby views don't unsubscribe each other.
  function subscribeLobby() {
    lobbySubscribers += 1
    if (lobbySubscribers === 1) {
      lobbyLoaded.value = false
      socket.emit('cmoonraid:lobbySubscribe')
    }
  }
  function unsubscribeLobby() {
    lobbySubscribers = Math.max(0, lobbySubscribers - 1)
    if (lobbySubscribers === 0) socket.emit('cmoonraid:lobbyUnsubscribe')
  }
  function dismissInvite() {
    incomingInvite.value = null
  }

  return {
    socket, raidState, lastRound, lastKicked, lastError, isConnected, currentRaidId,
    lobbyRaids, lobbyLoaded, lobbyViewer, lobbyClockOffsetMs, incomingInvite, quickChatEvents,
    startRaid, joinRaid, leaveRaid, getState, submitAction, subscribeLobby, unsubscribeLobby,
    toggleKeepOpen, forceStartRaid, voteSpeedUp, cancelRaid, dismissInvite, setSpecialAttack,
    sendQuickChat,
  }
}
