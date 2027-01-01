// utils/blockZoom.js
//
// Keeps phones and tablets from zooming the page while someone taps quickly in a game. Browser only.
// The page also needs `touch-action: pan-x pan-y` (or none) on the same element. iPhones ignore
// `user-scalable=no`, and can still zoom on quick taps or on two thumbs moving at once, so those are
// cancelled here too.

const DOUBLE_TAP_MS = 400

// These need the click that follows a tap, which cancelling the tap would take away.
const CONTROLS = 'button, a[href], input, select, textarea, label'

/** Blocks zoom gestures that start in `el`. Returns a function that allows them again. */
export function blockZoom(el) {
  let lastTap = -Infinity

  const cancel = (e) => { if (e.cancelable) e.preventDefault() }
  const onTouchEnd = (e) => {
    const quick = e.timeStamp - lastTap < DOUBLE_TAP_MS
    lastTap = e.timeStamp
    if (quick && !e.target.closest?.(CONTROLS)) cancel(e)
  }

  const listeners = { touchend: onTouchEnd, gesturestart: cancel, gesturechange: cancel, dblclick: cancel }
  for (const [type, fn] of Object.entries(listeners)) el.addEventListener(type, fn, { passive: false })
  return () => {
    for (const [type, fn] of Object.entries(listeners)) el.removeEventListener(type, fn)
  }
}
