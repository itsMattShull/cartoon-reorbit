import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  resolveCMoonPrestigeAppearance,
  parseCMoonPrestigeGradientColors,
  DEFAULT_CMOON_PRESTIGE_GRADIENT_COLORS,
  DEFAULT_CMOON_PRESTIGE_ACCENT_COLOR,
  DEFAULT_CMOON_PRESTIGE_GLOW_BLUR_PX,
  DEFAULT_CMOON_PRESTIGE_GLOW_OPACITY,
} from '../server/utils/cmoonPrestigeAppearance.js'

test('resolveCMoonPrestigeAppearance: a null/empty config falls back to the shipped defaults', () => {
  assert.deepEqual(resolveCMoonPrestigeAppearance(null), {
    gradientColors: DEFAULT_CMOON_PRESTIGE_GRADIENT_COLORS,
    accentColor: DEFAULT_CMOON_PRESTIGE_ACCENT_COLOR,
    glowBlurPx: DEFAULT_CMOON_PRESTIGE_GLOW_BLUR_PX,
    glowOpacity: DEFAULT_CMOON_PRESTIGE_GLOW_OPACITY,
  })
  assert.deepEqual(resolveCMoonPrestigeAppearance({}), resolveCMoonPrestigeAppearance(null))
})

test('resolveCMoonPrestigeAppearance: a fully-configured row is read through as-is', () => {
  const config = {
    cMoonPrestigeGradientColors: JSON.stringify(['#111111', '#222222', '#333333']),
    cMoonPrestigeAccentColor: '#abcdef',
    cMoonPrestigeGlowBlurPx: 7,
    cMoonPrestigeGlowOpacity: 0.3,
  }
  assert.deepEqual(resolveCMoonPrestigeAppearance(config), {
    gradientColors: ['#111111', '#222222', '#333333'],
    accentColor: '#abcdef',
    glowBlurPx: 7,
    glowOpacity: 0.3,
  })
})

test('resolveCMoonPrestigeAppearance: each of the four fields falls back independently', () => {
  const resolved = resolveCMoonPrestigeAppearance({
    cMoonPrestigeGradientColors: null,
    cMoonPrestigeAccentColor: null,
    cMoonPrestigeGlowBlurPx: null,
    cMoonPrestigeGlowOpacity: null,
  })
  assert.deepEqual(resolved.gradientColors, DEFAULT_CMOON_PRESTIGE_GRADIENT_COLORS)
  assert.equal(resolved.accentColor, DEFAULT_CMOON_PRESTIGE_ACCENT_COLOR)
  assert.equal(resolved.glowBlurPx, DEFAULT_CMOON_PRESTIGE_GLOW_BLUR_PX)
  assert.equal(resolved.glowOpacity, DEFAULT_CMOON_PRESTIGE_GLOW_OPACITY)
})

test('resolveCMoonPrestigeAppearance: malformed/corrupted stored JSON falls back rather than throwing', () => {
  const resolved = resolveCMoonPrestigeAppearance({ cMoonPrestigeGradientColors: 'not valid json{{{' })
  assert.deepEqual(resolved.gradientColors, DEFAULT_CMOON_PRESTIGE_GRADIENT_COLORS)
})

test('resolveCMoonPrestigeAppearance: a stored array with fewer than 2 colors or an invalid hex falls back', () => {
  assert.deepEqual(
    resolveCMoonPrestigeAppearance({ cMoonPrestigeGradientColors: JSON.stringify(['#111111']) }).gradientColors,
    DEFAULT_CMOON_PRESTIGE_GRADIENT_COLORS,
  )
  assert.deepEqual(
    resolveCMoonPrestigeAppearance({ cMoonPrestigeGradientColors: JSON.stringify(['#111111', 'not-a-color']) }).gradientColors,
    DEFAULT_CMOON_PRESTIGE_GRADIENT_COLORS,
  )
})

test('resolveCMoonPrestigeAppearance: an invalid accent color falls back, independent of the gradient', () => {
  const resolved = resolveCMoonPrestigeAppearance({ cMoonPrestigeAccentColor: 'not-a-hex' })
  assert.equal(resolved.accentColor, DEFAULT_CMOON_PRESTIGE_ACCENT_COLOR)
})

test('resolveCMoonPrestigeAppearance: an out-of-range blur/opacity falls back', () => {
  assert.equal(resolveCMoonPrestigeAppearance({ cMoonPrestigeGlowBlurPx: -1 }).glowBlurPx, DEFAULT_CMOON_PRESTIGE_GLOW_BLUR_PX)
  assert.equal(resolveCMoonPrestigeAppearance({ cMoonPrestigeGlowBlurPx: 2.5 }).glowBlurPx, DEFAULT_CMOON_PRESTIGE_GLOW_BLUR_PX)
  assert.equal(resolveCMoonPrestigeAppearance({ cMoonPrestigeGlowOpacity: -0.1 }).glowOpacity, DEFAULT_CMOON_PRESTIGE_GLOW_OPACITY)
  assert.equal(resolveCMoonPrestigeAppearance({ cMoonPrestigeGlowOpacity: 1.1 }).glowOpacity, DEFAULT_CMOON_PRESTIGE_GLOW_OPACITY)
  // Exactly 0 and 1 are both valid opacities, not treated as falsy/out-of-range.
  assert.equal(resolveCMoonPrestigeAppearance({ cMoonPrestigeGlowOpacity: 0 }).glowOpacity, 0)
  assert.equal(resolveCMoonPrestigeAppearance({ cMoonPrestigeGlowOpacity: 1 }).glowOpacity, 1)
})

test('parseCMoonPrestigeGradientColors: null or an empty array resets to the default', () => {
  assert.deepEqual(parseCMoonPrestigeGradientColors(null), { ok: true, data: null })
  assert.deepEqual(parseCMoonPrestigeGradientColors([]), { ok: true, data: null })
})

test('parseCMoonPrestigeGradientColors: a valid 2-6 color array stores as JSON', () => {
  const colors = ['#ff5ec0', '#ffd75e', '#4fd6ff']
  const result = parseCMoonPrestigeGradientColors(colors)
  assert.equal(result.ok, true)
  assert.deepEqual(JSON.parse(result.data), colors)
})

test('parseCMoonPrestigeGradientColors: rejects a non-array, too few, too many, or invalid-hex entries', () => {
  assert.equal(parseCMoonPrestigeGradientColors('#ff5ec0').ok, false)
  assert.equal(parseCMoonPrestigeGradientColors(['#ff5ec0']).ok, false)
  assert.equal(parseCMoonPrestigeGradientColors(Array(7).fill('#ff5ec0')).ok, false)
  assert.equal(parseCMoonPrestigeGradientColors(['#ff5ec0', 'not-a-color']).ok, false)
})
