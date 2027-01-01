// utils/gameSwitches.js
//
// The on/off switch of every game on the Games page (Manage Games > Global Settings, and the top of
// each game's own tab). Shared by the server, the admin page and the tests. `slot` is the same key
// the Games page tiles use; `gameName` is the game's GameConfig row.
//
// Most games use GameConfig.gameEnabled. Three kinds already had a switch of their own before that
// column existed, and keep using it so a saved setting never moved: gToons Clash (`clashHidden`,
// where true means off), Pokemon, and the classic games (off until switched on).
//
// `pool` is the daily points pool the game pays from: 'general' (GlobalGameConfig.dailyPointLimit),
// 'combat' (tkoDailyPointLimit, COMBAT_POOL_GAME_NAMES in server/utils/gamePoints.js) or null for
// games outside both (Lotto, Win Wheel, Blackjack). The daily checklist names games from it.
import { CLASSIC_GAMES } from './classicGames.js'

const plain = (slot, gameName, label, pool, note) => ({
  slot, gameName, label, pool, note, column: 'gameEnabled', onValue: true, defaultOn: true
})

const NOT_A_DAILY_TASK = 'While it is off it is not a daily task, so it cannot break a daily streak.'

export const GAME_SWITCHES = [
  {
    ...plain('gtoonsclassic', 'OgGtoons', 'gToons (Original)', 'combat'),
    note: 'Off closes every gToons section at once. On goes back to the section settings on its own tab.'
  },
  plain('winball', 'Winball', 'Winball', 'general'),
  plain('lotto', 'Lotto', 'Lotto', null, NOT_A_DAILY_TASK),
  plain('winwheel', 'Winwheel', 'Win Wheel', null, NOT_A_DAILY_TASK),
  { slot: 'clash', gameName: 'Clash', label: 'gToons Clash', pool: 'combat', column: 'clashHidden', onValue: false, defaultOn: false },
  plain('tko', 'TKO', 'TKO', 'combat', 'TKO runs on its own site, so players can still open it there. While it is off, TKO rounds pay no points.'),
  plain('reorbitmatch', 'ReOrbitMatch', 'ReOrbit Match', 'general'),
  plain('tower', 'TowerStack', 'Tower Stack', 'general'),
  plain('reorbitmemory', 'ReOrbitMemory', 'ReOrbit Memory', 'general'),
  plain('guessctoon', 'GuessCtoon', 'Guess that cToon!', 'general'),
  plain('asteroid', 'OperationAsteroid', 'Operation A.S.T.E.R.O.I.D.', 'general'),
  plain('flappy', 'FlappyPowerpuff', 'Flappy Powerpuff!', 'general'),
  plain('blackjack', 'Blackjack', 'ReOrbit Blackjack', null, 'While it is off, players with chips on the table can still open it to cash out.'),
  plain('edrps', 'EdRps', 'Ed, Edd n Eddy RPS', 'combat'),
  plain('fruitsamurai', 'FruitSamurai', 'Fruit Samurai', 'general'),
  {
    slot: 'pokemonbattle', gameName: 'PokemonBattle', label: 'Pokemon: Fire, Water, Grass!', pool: 'combat',
    column: 'pokemonBattleEnabled', onValue: true, defaultOn: true
  },
  ...CLASSIC_GAMES.map(g => ({
    slot: g.tileSlot, gameName: g.gameName, label: g.label, pool: 'general', column: 'classicEnabled', onValue: true, defaultOn: false
  }))
]

export function gameSwitchBySlot(slot) {
  return GAME_SWITCHES.find(g => g.slot === slot) || null
}

/** Whether a game is on, given its GameConfig row (or null when it has none yet). */
export function isSwitchedOn(game, row) {
  const value = row?.[game.column]
  return value == null ? game.defaultOn : value === game.onValue
}
