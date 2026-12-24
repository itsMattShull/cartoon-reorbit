// Fast & Flurrious — mobile touch controls (build v20).
// Swipes act like arrow-key holds; a double tap acts like Space (jump).
//
// The game polls swoof's AVM1 Key.isDown(keyCode), which is fed by window
// keydown/keyup listeners. So the most faithful simulation is to dispatch
// synthetic KeyboardEvents with keyCode/which defined — the runtime's own
// handlers (recordKey + swflib keyboard state) process them exactly like real
// presses. No game bytecode is touched.
//
// Gesture model (touch pointers only, on the game canvas):
//   * swipe  : finger moves > 28px in a dominant direction  -> arrow key held
//              for ~320ms (a short carve, like a quick tap of the key)
//   * dbltap : second tap within 320ms, within 24px of the first, with no
//              swipe in between                                   -> Space held
//              for ~200ms (one jump; the game re-triggers only in
//              normalMode, so a held press can't double-jump)
(function () {
  'use strict';
  if (typeof window === 'undefined') return;

  var SWIPE_PX = 28;        // dominant-axis distance that counts as a swipe
  var TAP_SLOP = 24;        // max travel for a tap (vs a swipe)
  var DOUBLE_TAP_MS = 320;  // window for the second tap
  var STEER_HOLD_MS = 320;  // how long a swipe holds the arrow key
  var JUMP_HOLD_MS = 200;   // how long a double tap holds Space

  var KEY_NAME = { 32: ' ', 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown' };

  // swoof's AVM1 runtime SHADOWS the global KeyboardEvent with its own class
  // (the game exposes AVM1 classes globally), so `new KeyboardEvent(...)` here
  // would build the wrong object and dispatchEvent would throw. Grab the
  // pristine DOM constructor from a hidden same-origin iframe instead.
  var NativeKeyboardEvent = (function () {
    try {
      var f = document.createElement('iframe');
      f.style.display = 'none';
      document.documentElement.appendChild(f);
      return f.contentWindow.KeyboardEvent;
    } catch (_) { return null; }
  })();

  function makeKey(type, code) {
    var ev;
    if (NativeKeyboardEvent) {
      ev = new NativeKeyboardEvent(type, {
        key: KEY_NAME[code] || '', bubbles: true, cancelable: true
      });
    } else {
      ev = new Event(type, { bubbles: true, cancelable: true });
    }
    // keyCode/which are legacy read-only props — shadow them per-instance.
    // The runtime's keyboardCode()/recordKey() read these first.
    try {
      Object.defineProperty(ev, 'keyCode', { value: code });
      Object.defineProperty(ev, 'which', { value: code });
      if (ev.key === undefined) Object.defineProperty(ev, 'key', { value: KEY_NAME[code] || '' });
    } catch (_) {}
    return ev;
  }

  function pressKey(code, holdMs) {
    window.dispatchEvent(makeKey('keydown', code));
    setTimeout(function () { window.dispatchEvent(makeKey('keyup', code)); }, holdMs);
  }

  function bindStage(stage) {
    if (!stage || stage.__fafTouchBound) return;
    stage.__fafTouchBound = true;

    var gesture = null;   // { id, x0, y0, t0, swiped, lastTapT, lastTapX, lastTapY }
    var lastTap = { t: 0, x: 0, y: 0 };

    stage.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'touch') return;
      var now = Date.now();
      gesture = {
        id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: now,
        swiped: false,
        lastTapT: lastTap.t, lastTapX: lastTap.x, lastTapY: lastTap.y
      };
      // Double tap: close in time + space to the previous tap, no swipe since.
      var dt = now - lastTap.t;
      var dist = Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y);
      if (dt < DOUBLE_TAP_MS && dist < TAP_SLOP) {
        pressKey(32, JUMP_HOLD_MS);           // Space = jump
        lastTap.t = 0;                        // consume; triple-tap won't re-jump
        if (gesture) gesture.swiped = true;   // don't also treat as swipe start
      } else {
        lastTap.t = now; lastTap.x = e.clientX; lastTap.y = e.clientY;
      }
    }, { passive: true });

    stage.addEventListener('pointermove', function (e) {
      if (!gesture || e.pointerId !== gesture.id || gesture.swiped) return;
      var dx = e.clientX - gesture.x0;
      var dy = e.clientY - gesture.y0;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_PX) return;
      gesture.swiped = true;
      lastTap.t = 0; // a swipe is not a tap; break double-tap chains
      var code;
      if (Math.abs(dx) >= Math.abs(dy)) code = dx > 0 ? 39 : 37; // Right : Left
      else code = dy > 0 ? 40 : 38;                              // Down  : Up
      pressKey(code, STEER_HOLD_MS);
    }, { passive: true });

    function endGesture(e) {
      if (!gesture || (e.pointerId !== undefined && e.pointerId !== gesture.id)) return;
      gesture = null;
    }
    stage.addEventListener('pointerup', endGesture, { passive: true });
    stage.addEventListener('pointercancel', endGesture, { passive: true });
  }

  function tryBind() {
    var stage = document.getElementById('stage');
    if (stage) { bindStage(stage); return true; }
    return false;
  }
  if (!tryBind()) {
    // Canvas may not exist yet on very slow loads.
    var iv = setInterval(function () { if (tryBind()) clearInterval(iv); }, 250);
    setTimeout(function () { clearInterval(iv); }, 30000);
  }
})();