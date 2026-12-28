// Pure math for utils/packOdds.js's distributeProportional — no DB needed. See
// server/utils/packOddsBalance.js for how this feeds the actual pack-pool rebalance.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { distributeProportional, sumOdds, MIN_ODDS } from '../utils/packOdds.js'

test('equal shares split evenly, to 2 decimal places, summing to exactly 100', () => {
  const weights = distributeProportional([1, 1, 1])
  assert.deepEqual(weights.sort(), [33.33, 33.33, 33.34])
  assert.equal(sumOdds(weights), 100)
})

test('weights are proportional to share, not equal', () => {
  // 1 : 4 ratio
  const [a, b] = distributeProportional([1, 4])
  assert.equal(a, 20)
  assert.equal(b, 80)
  assert.equal(sumOdds([a, b]), 100)
})

test('a share near zero still gets at least MIN_ODDS, never literally 0', () => {
  const weights = distributeProportional([0.0001, 1, 1, 1])
  assert.ok(weights[0] >= MIN_ODDS)
  assert.equal(sumOdds(weights), 100)
})

test('all-zero shares fall back to an even split rather than dividing by zero', () => {
  const weights = distributeProportional([0, 0, 0, 0])
  assert.deepEqual(weights, [25, 25, 25, 25])
})

test('a single share takes the whole 100', () => {
  assert.deepEqual(distributeProportional([0.37]), [100])
})

test('always sums to exactly 100 (to the cent) across a range of share counts and ratios', () => {
  const cases = [
    [1],
    [1, 1],
    [1, 2, 3],
    [0.01, 0.5, 1, 10, 100],
    Array.from({ length: 37 }, (_, i) => i + 1),
    Array.from({ length: 150 }, () => 1)
  ]
  for (const shares of cases) {
    const weights = distributeProportional(shares)
    assert.equal(weights.length, shares.length)
    assert.equal(sumOdds(weights), 100)
    for (const w of weights) assert.ok(w >= MIN_ODDS, `weight ${w} below MIN_ODDS`)
  }
})

test('a share bumped up to the MIN_ODDS floor never also steals a leftover rounding cent', () => {
  // raw shares (out of 10000 cents): ~0.9999, ~4999.5, ~4999.5 — the first floors to 0 and gets
  // bumped to the 1-cent floor; its raw value is high enough that reading it as a naive leftover
  // "remainder" would wrongly hand it a 2nd bonus cent on top of the floor bump.
  const weights = distributeProportional([1, 5000, 5000])
  assert.equal(weights[0], 0.01)
  assert.equal(sumOdds(weights), 100)
})

test('respects a custom total', () => {
  const weights = distributeProportional([1, 1], 50)
  assert.deepEqual(weights, [25, 25])
})
