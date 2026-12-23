// Added to each classic game by ReOrbit. Watches the game's own state and tells the page around it
// (pages/classic/[game].vue) when a run starts and what was reached. It never changes how a game
// plays, and does nothing when the game is opened on its own.
//
// ROOT, G and LV are the games' own top-level variables.
/* global ROOT, G, LV */
(function () {
  'use strict'
  if (window.parent === window) return

  var game = document.currentScript.getAttribute('data-game')
  var send = function (message) {
    message.source = 'reorbit-classic'
    message.game = game
    window.parent.postMessage(message, window.location.origin)
  }

  var watchers = {
    // Frames: each fight is played on one still frame, and winning it lands on another.
    'food-bash': function () {
      var START = [9, 22, 32, 42]
      var WIN = [14, 27, 37, 47]
      var last = null
      return function () {
        var frame = ROOT.$f
        if (frame === last) return
        last = frame
        if (START.indexOf(frame) !== -1) send({ type: 'run-start' })
        var won = WIN.indexOf(frame)
        if (won !== -1) send({ type: 'milestone', key: 'fight-' + (won + 1) })
      }
    },

    // A mission is its own movie loaded into level 5; finishing one raises its flag.
    'operation-startup': function () {
      var mission = null
      var flags = [false, false, false, false, false]
      return function () {
        if (LV[5] && LV[5] !== mission) send({ type: 'run-start' })
        mission = LV[5] || null
        for (var i = 0; i < flags.length; i++) {
          var done = Number(ROOT['level' + (i + 1) + '_flag']) === 1
          if (done && !flags[i]) send({ type: 'milestone', key: 'mission-' + (i + 1) })
          flags[i] = done
        }
      }
    },

    // The game board counts levels, and calls endlevel() with how each one went.
    'clone-a-doodle-doo': function () {
      var board = null
      var level = 0
      return function () {
        var current = ROOT.mygameboard
        if (!current || typeof current.endlevel !== 'function') return
        if (current !== board) {
          board = current
          level = 0
          var endLevel = board.endlevel
          var wrapped = function () {
            var cleared = Number(this._levelcounter)
            var result = endLevel.apply(this, arguments)
            if (this._outcome !== 'lose' && cleared > 0) send({ type: 'milestone', key: 'level-' + cleared })
            return result
          }
          wrapped.$sup = endLevel.$sup
          board.endlevel = wrapped
        }
        var now = Number(board._levelcounter) || 0
        if (now === 1 && level !== 1) send({ type: 'run-start' })
        level = now
      }
    },

    // The ghost car counts the frames of a chase, 24 to the second.
    'ghost-chaser': function () {
      var chasing = false
      var frames = 0
      var reported = 0
      return function () {
        var car = ROOT.game_mc && ROOT.game_mc.ghostcar_mc
        // G.gend is the last chase's result until the next one clears it.
        if (G.gend !== undefined) {
          if (chasing && G.gend === 'caught') send({ type: 'milestone', key: 'catch' })
          chasing = false
          return
        }
        if (!car) {
          chasing = false
          return
        }
        var now = Number(car.pstarttimer) || 0
        // A frame count that went backwards is a fresh chase.
        if (!chasing || now < frames) {
          chasing = true
          reported = 0
          send({ type: 'run-start' })
        }
        frames = now
        var seconds = Math.floor(now / 24)
        if (seconds > reported) {
          reported = seconds
          send({ type: 'seconds', seconds: seconds })
        }
      }
    },

    // One-player rounds only.
    'mini-golf': function () {
      var player = null
      var finished = false
      return function () {
        var board = ROOT.mygameboard
        var players = board && board._players
        if (!players || !players.length) return
        if (players[0] !== player) {
          player = players[0]
          finished = false
          send({ type: 'run-start' })
        }
        if (finished || players.length !== 1) return
        var holes = player._score
        if (ROOT.$f === 46 && holes && holes.length === 9) {
          finished = true
          send({ type: 'milestone', key: 'finish', strokes: Number(player._totalscore) })
        }
      }
    }
  }

  if (!watchers[game]) return
  var check = watchers[game]()
  var failed = false
  setInterval(function () {
    try {
      check()
    } catch (err) {
      if (!failed) console.error('[reorbit-bridge]', err)
      failed = true
    }
  }, 100)
})()
