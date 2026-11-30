import test from 'node:test'
import assert from 'node:assert/strict'

import {
  isValidCZoneEffectThickness, parseCZoneEffectBody,
  THICKNESS_MIN, BORDER_THICKNESS_MAX, GLOW_THICKNESS_MAX,
} from '../server/utils/czoneEffect.js'

test('isValidCZoneEffectThickness enforces a much higher ceiling for BORDER than GLOW', () => {
  assert.equal(isValidCZoneEffectThickness(60, 'BORDER'), true)
  assert.equal(isValidCZoneEffectThickness(61, 'BORDER'), false)
  assert.equal(isValidCZoneEffectThickness(14, 'GLOW'), true)
  assert.equal(isValidCZoneEffectThickness(15, 'GLOW'), false)
  // A BORDER-valid thickness well above GLOW's ceiling is rejected for GLOW.
  assert.equal(isValidCZoneEffectThickness(40, 'GLOW'), false)
})

test('isValidCZoneEffectThickness shares the same floor for both kinds', () => {
  assert.equal(isValidCZoneEffectThickness(THICKNESS_MIN, 'BORDER'), true)
  assert.equal(isValidCZoneEffectThickness(THICKNESS_MIN, 'GLOW'), true)
  assert.equal(isValidCZoneEffectThickness(0, 'BORDER'), false)
  assert.equal(isValidCZoneEffectThickness(0, 'GLOW'), false)
})

test('parseCZoneEffectBody rejects a thickness that is valid for BORDER but not for the GLOW kind being created', () => {
  const res = parseCZoneEffectBody({
    name: 'Test Glow', kind: 'GLOW', color: '#f5b731',
    thickness: 40, glowRadius: 10, opacity: 1, speed: 2,
  })
  assert.equal(res.ok, false)
  assert.match(res.message, new RegExp(`${THICKNESS_MIN} and ${GLOW_THICKNESS_MAX}`))
})

test('parseCZoneEffectBody accepts a large thickness for BORDER that would be invalid for GLOW', () => {
  const res = parseCZoneEffectBody({
    name: 'Test Border', kind: 'BORDER', color: '#f5b731',
    thickness: BORDER_THICKNESS_MAX, glowRadius: 0, opacity: 1, speed: 2,
  })
  assert.equal(res.ok, true)
  assert.equal(res.data.thickness, BORDER_THICKNESS_MAX)
})
