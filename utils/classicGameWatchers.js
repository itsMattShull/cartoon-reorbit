// utils/classicGameWatchers.js
//
// Watches a running classic game's own state and reports when a run starts and what was reached.
// It never changes how a game plays. `game` is the handle from the converted script: ROOT, G and LV
// are the game's own top-level variables. Each watcher returns a check to call every 100ms or so.

const watchers = {
  // Frames: each fight is played on one still frame, and winning it lands on another.
  'food-bash': (game, send) => {
    const START = [9, 22, 32, 42]
    const WIN = [14, 27, 37, 47]
    let last = null
    return () => {
      const frame = game.ROOT.$f
      if (frame === last) return
      last = frame
      if (START.includes(frame)) send({ type: 'run-start' })
      const won = WIN.indexOf(frame)
      if (won !== -1) send({ type: 'milestone', key: `fight-${won + 1}` })
    }
  },

  // A mission is its own movie loaded into level 5; finishing one raises its flag.
  'operation-startup': (game, send) => {
    let mission = null
    const flags = [false, false, false, false, false]
    return () => {
      const level = game.LV[5] || null
      if (level && level !== mission) send({ type: 'run-start' })
      mission = level
      for (let i = 0; i < flags.length; i++) {
        const done = Number(game.ROOT[`level${i + 1}_flag`]) === 1
        if (done && !flags[i]) send({ type: 'milestone', key: `mission-${i + 1}` })
        flags[i] = done
      }
    }
  },

  // The game board counts levels, and calls endlevel() with how each one went.
  'clone-a-doodle-doo': (game, send) => {
    let board = null
    let level = 0
    return () => {
      const current = game.ROOT.mygameboard
      if (!current || typeof current.endlevel !== 'function') return
      if (current !== board) {
        board = current
        level = 0
        const endLevel = board.endlevel
        const wrapped = function (...args) {
          const cleared = Number(this._levelcounter)
          const result = endLevel.apply(this, args)
          if (this._outcome !== 'lose' && cleared > 0) send({ type: 'milestone', key: `level-${cleared}` })
          return result
        }
        wrapped.$sup = endLevel.$sup
        board.endlevel = wrapped
      }
      const now = Number(board._levelcounter) || 0
      if (now === 1 && level !== 1) send({ type: 'run-start' })
      level = now
    }
  },

  // The ghost car counts the frames of a chase, 24 to the second.
  'ghost-chaser': (game, send) => {
    let chasing = false
    let frames = 0
    let reported = 0
    return () => {
      const car = game.ROOT.game_mc && game.ROOT.game_mc.ghostcar_mc
      // G.gend is the last chase's result until the next one clears it.
      if (game.G.gend !== undefined) {
        if (chasing && game.G.gend === 'caught') send({ type: 'milestone', key: 'catch' })
        chasing = false
        return
      }
      if (!car) {
        chasing = false
        return
      }
      const now = Number(car.pstarttimer) || 0
      // A frame count that went backwards is a fresh chase.
      if (!chasing || now < frames) {
        chasing = true
        reported = 0
        send({ type: 'run-start' })
      }
      frames = now
      const seconds = Math.floor(now / 24)
      if (seconds > reported) {
        reported = seconds
        send({ type: 'seconds', seconds })
      }
    }
  },

  // One-player rounds only.
  'mini-golf': (game, send) => {
    let player = null
    let finished = false
    return () => {
      const players = game.ROOT.mygameboard && game.ROOT.mygameboard._players
      if (!players || !players.length) return
      if (players[0] !== player) {
        player = players[0]
        finished = false
        send({ type: 'run-start' })
      }
      if (finished || players.length !== 1) return
      const holes = player._score
      if (game.ROOT.$f === 46 && holes && holes.length === 9) {
        finished = true
        send({ type: 'milestone', key: 'finish', strokes: Number(player._totalscore) })
      }
    }
  },

  // Fights against the computer only: ROOT.match is null in two-player and online fights. Opponents are numbered
  // in the order the game unlocks them.
  'teen-titans-battle-blitz': (game, send) => {
    let fight = null
    let won = false
    return () => {
      const match = game.ROOT.match
      if (!match) return
      if (match.fight !== fight) {
        fight = match.fight
        won = false
        send({ type: 'run-start' })
      }
      if (match.won && !won) {
        won = true
        send({ type: 'milestone', key: `opponent-${match.opponent}` })
      }
    }
  }
}

export function createClassicGameWatcher(slug, game, send) {
  return watchers[slug](game, send)
}
