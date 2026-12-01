import test from 'node:test'
import assert from 'node:assert/strict'

import { hexToRgba, isSafeCMoonColor, lightenHex } from '../utils/cmoonColor.js'

test('hexToRgba converts a hex color + alpha into an rgba() string', () => {
  assert.equal(hexToRgba('#f5b731', 1), 'rgba(245, 183, 49, 1)')
  assert.equal(hexToRgba('#000000', 0.5), 'rgba(0, 0, 0, 0.5)')
  assert.equal(hexToRgba('#ffffff', 0), 'rgba(255, 255, 255, 0)')
})

test('hexToRgba falls back to the plain fallback background on an invalid hex', () => {
  assert.equal(hexToRgba('not-a-color', 1), hexToRgba('#3a4a63', 1))
  assert.equal(hexToRgba('', 1), hexToRgba('#3a4a63', 1))
  assert.equal(hexToRgba(null, 1), hexToRgba('#3a4a63', 1))
})

test('hexToRgba falls back to fully opaque on a non-finite alpha', () => {
  assert.equal(hexToRgba('#f5b731', NaN), hexToRgba('#f5b731', 1))
  assert.equal(hexToRgba('#f5b731', undefined), hexToRgba('#f5b731', 1))
})

test('isSafeCMoonColor/lightenHex are unaffected by the hexToRgba addition', () => {
  assert.equal(isSafeCMoonColor('#f5b731'), true)
  assert.equal(isSafeCMoonColor('f5b731'), false)
  assert.equal(lightenHex('#000000', 1), '#ffffff')
})
