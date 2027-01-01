// Runs one Marble Race in real time for server/socket-server.js. The physics lives in
// lib/marbleRaceSim.js; this file only paces it and reports what happened.
import { MarbleRaceSim, TICK_HZ, BROADCAST_EVERY_TICKS, encodeFrame } from '../../lib/marbleRaceSim.js'

const TICK_MS = 1000 / TICK_HZ
// After an event-loop stall, run at most this many ticks at once and drop the rest: the race
// pauses for a moment instead of the server falling further behind.
const MAX_CATCH_UP_TICKS = 6
const MAX_RACE_TICKS = 5 * 60 * TICK_HZ
const SETTLE_TICKS = 4 * TICK_HZ // let the last marbles roll to a stop

/**
 * Callbacks:
 *   onFrame(bytes, { final })  a snapshot to broadcast
 *   onWinner(index)            first marble over the line
 *   onCrossed(order)           someone finished; all finishers so far, in order
 *   onFinished()               everyone is in, or the time limit passed
 * Returns { stop }, which ends the race without further callbacks.
 */
export function runMarbleRace({ count, seed, onFrame, onWinner, onCrossed, onFinished, now = () => performance.now() }) {
  const sim = new MarbleRaceSim({ count, seed })
  let last = now()
  let owed = 0
  let stopAt = Infinity
  let stopped = false
  let timer = null

  const stop = () => {
    stopped = true
    clearInterval(timer)
  }

  const tick = () => {
    const crossed = sim.step()
    if (crossed.length) {
      onCrossed([...sim.finished])
      if (crossed.includes(sim.finished[0])) onWinner(sim.finished[0])
    }
    if (stopAt === Infinity && (sim.allFinished || sim.tick >= MAX_RACE_TICKS)) {
      stopAt = sim.tick + SETTLE_TICKS
      onFinished()
    }
    const final = sim.tick >= stopAt
    if (final || sim.tick % BROADCAST_EVERY_TICKS === 0) onFrame(encodeFrame(sim), { final })
    if (final) stop()
  }

  // setInterval only wakes the loop. The clock decides how many ticks are due, so race speed does
  // not depend on timer accuracy.
  timer = setInterval(() => {
    const t = now()
    owed = Math.min(owed + (t - last) / TICK_MS, MAX_CATCH_UP_TICKS)
    last = t
    while (owed >= 1 && !stopped) {
      owed--
      tick()
    }
  }, 8)

  onFrame(encodeFrame(sim), { final: false })
  return { stop }
}
