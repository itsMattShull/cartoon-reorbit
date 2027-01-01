import test from 'node:test'
import assert from 'node:assert/strict'
import { blockZoom } from '../utils/blockZoom.js'

/** Sends an event to `el` and says whether it was cancelled. */
function fire(el, type, { at = 0, control = false, cancelable = true } = {}) {
  const event = new Event(type, { cancelable })
  Object.defineProperty(event, 'timeStamp', { value: at })
  Object.defineProperty(event, 'target', { value: { closest: () => (control ? {} : null) } })
  el.dispatchEvent(event)
  return event.defaultPrevented
}

test('quick repeat taps are cancelled, and a single or slow tap is not', () => {
  const el = new EventTarget()
  blockZoom(el)
  assert.equal(fire(el, 'touchend', { at: 1000 }), false)
  assert.equal(fire(el, 'touchend', { at: 1150 }), true)
  assert.equal(fire(el, 'touchend', { at: 1300 }), true)
  assert.equal(fire(el, 'touchend', { at: 2500 }), false)
})

test('buttons and links still get the click from a quick tap', () => {
  const el = new EventTarget()
  blockZoom(el)
  fire(el, 'touchend', { at: 1000 })
  assert.equal(fire(el, 'touchend', { at: 1100, control: true }), false)
})

test('pinching and double clicks are cancelled until it is switched off', () => {
  const el = new EventTarget()
  const allow = blockZoom(el)
  for (const type of ['gesturestart', 'gesturechange', 'dblclick']) assert.equal(fire(el, type), true)
  allow()
  for (const type of ['gesturestart', 'gesturechange', 'dblclick']) assert.equal(fire(el, type), false)
})
