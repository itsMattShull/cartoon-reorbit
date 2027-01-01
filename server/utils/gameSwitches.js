// server/utils/gameSwitches.js
//
// Reads the per-game on/off switches (utils/gameSwitches.js). Not cached: the app runs several
// processes, and a switch an admin flips should take effect everywhere at once. Each read is one
// query on a handful of rows. Relative imports so socket-server.js and tests can load it.
import { createError } from 'h3'
import { GAME_SWITCHES, gameSwitchBySlot, isSwitchedOn } from '../../utils/gameSwitches.js'

const SWITCH_COLUMNS = Object.fromEntries([...new Set(GAME_SWITCHES.map(g => g.column))].map(c => [c, true]))

/** Every game's switch, in Games page order: `[{ slot, label, note, on }]`. */
export async function listGameSwitches(db) {
  const rows = await db.gameConfig.findMany({
    where: { gameName: { in: GAME_SWITCHES.map(g => g.gameName) } },
    select: { gameName: true, ...SWITCH_COLUMNS }
  })
  const byName = new Map(rows.map(r => [r.gameName, r]))
  return GAME_SWITCHES.map(g => ({
    slot: g.slot, label: g.label, note: g.note ?? null, on: isSwitchedOn(g, byName.get(g.gameName))
  }))
}

/**
 * What the daily checklist and the streak need: labels of the games players can earn each daily
 * pool from right now, and whether Win Wheel and Lotto can be played.
 */
export async function dailyTaskGames(db) {
  const rows = await db.gameConfig.findMany({
    where: { gameName: { in: GAME_SWITCHES.map(g => g.gameName) } },
    select: { gameName: true, pointsPerWin: true, ogGtoonsGameEnabled: true, ...SWITCH_COLUMNS }
  })
  const byName = new Map(rows.map(r => [r.gameName, r]))
  const on = GAME_SWITCHES.filter(g => {
    const row = byName.get(g.gameName)
    if (!isSwitchedOn(g, row)) return false
    // OG gToons needs its Live Matches section too, and Pokemon is the one head-to-head game that
    // still pays a per-win amount, so at 0 it pays nothing.
    if (g.slot === 'gtoonsclassic') return row?.ogGtoonsGameEnabled === true
    if (g.slot === 'pokemonbattle') return (row?.pointsPerWin ?? 0) > 0
    return true
  })
  return {
    poolGames: on.filter(g => g.pool === 'general').map(g => g.label),
    combatGames: on.filter(g => g.pool === 'combat').map(g => g.label),
    winwheelOn: on.some(g => g.slot === 'winwheel'),
    lottoOn: on.some(g => g.slot === 'lotto')
  }
}

/** Slots of the games that are switched off. */
export async function switchedOffSlots(db) {
  return (await listGameSwitches(db)).filter(g => !g.on).map(g => g.slot)
}

export async function isGameOn(db, slot) {
  const game = gameSwitchBySlot(slot)
  if (!game) throw new Error(`Unknown game slot "${slot}"`)
  const row = await db.gameConfig.findUnique({
    where: { gameName: game.gameName },
    select: { [game.column]: true }
  })
  return isSwitchedOn(game, row)
}

/** Refuses a new play of a game that is switched off. Runs already in progress are not checked. */
export async function assertGameOn(db, slot) {
  if (await isGameOn(db, slot)) return
  throw createError({ statusCode: 403, statusMessage: `${gameSwitchBySlot(slot).label} is switched off right now.` })
}
