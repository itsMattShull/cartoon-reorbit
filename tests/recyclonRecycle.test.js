import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getCirculatingCount, isRecycleEligible, pickRandomPlacement, resolveDonationMilestones,
  RECYCLON_CIRCULATION_FLOOR, CANVAS_W, CANVAS_H, TOON_SIZE, getRecyclonUsername
} from '../server/utils/recyclonRecycle.js'

test('getRecyclonUsername: defaults to ReOrbitRecyclon, respects the env override', () => {
  const prev = process.env.RECYCLON_USERNAME
  delete process.env.RECYCLON_USERNAME
  assert.equal(getRecyclonUsername(), 'ReOrbitRecyclon')
  process.env.RECYCLON_USERNAME = 'CustomRecyclonAcct'
  assert.equal(getRecyclonUsername(), 'CustomRecyclonAcct')
  if (prev === undefined) delete process.env.RECYCLON_USERNAME
  else process.env.RECYCLON_USERNAME = prev
})

test('getCirculatingCount: totalMinted minus recyclonRecycledCount, never negative, tolerates missing fields', () => {
  assert.equal(getCirculatingCount({ totalMinted: 500, recyclonRecycledCount: 50 }), 450)
  assert.equal(getCirculatingCount({ totalMinted: 10, recyclonRecycledCount: 999 }), 0)
  assert.equal(getCirculatingCount({}), 0)
  assert.equal(getCirculatingCount(null), 0)
})

test('isRecycleEligible: strictly more than the floor, not at or below it', () => {
  assert.equal(isRecycleEligible({ totalMinted: RECYCLON_CIRCULATION_FLOOR + 1, recyclonRecycledCount: 0 }), true)
  assert.equal(isRecycleEligible({ totalMinted: RECYCLON_CIRCULATION_FLOOR, recyclonRecycledCount: 0 }), false)
  assert.equal(isRecycleEligible({ totalMinted: RECYCLON_CIRCULATION_FLOOR - 1, recyclonRecycledCount: 0 }), false)
  // Already-recycled copies count against eligibility too: floor+1 total minted, 1 already
  // recycled -> circulating is exactly the floor, no longer eligible.
  assert.equal(isRecycleEligible({ totalMinted: RECYCLON_CIRCULATION_FLOOR + 1, recyclonRecycledCount: 1 }), false)
})

test('pickRandomPlacement: stays within the canvas bounds', () => {
  for (let i = 0; i < 50; i++) {
    const { x, y } = pickRandomPlacement([])
    assert.ok(x >= 0 && x <= CANVAS_W - TOON_SIZE, `x=${x} out of bounds`)
    assert.ok(y >= 0 && y <= CANVAS_H - TOON_SIZE, `y=${y} out of bounds`)
  }
})

test('pickRandomPlacement: avoids an exact overlap with an existing toon when a free spot exists', () => {
  // Force every "random" draw to the same spot except on the very last attempt, by stubbing
  // Math.random deterministically: first N-1 draws collide with the existing toon, the last
  // draw lands elsewhere.
  const existing = [{ x: 0, y: 0 }]
  const realRandom = Math.random
  let call = 0
  Math.random = () => {
    call += 1
    // Draws 1-8 (x,y pairs = 16 calls) all resolve to (0,0) by returning 0; the 9th pair (17th+
    // call) returns something that maps to a clearly different cell.
    return call <= 16 ? 0 : 0.9
  }
  try {
    const { x, y } = pickRandomPlacement(existing, 8)
    assert.ok(x !== 0 || y !== 0, 'should have found a spot away from the existing toon')
  } finally {
    Math.random = realRandom
  }
})

test('resolveDonationMilestones: a threshold refires on every multiple of itself', () => {
  const rewards = [
    { threshold: 25, rewardType: 'POINTS', amount: 100 },
    { threshold: 10, rewardType: 'CTOON', ctoonId: 'c1' }
  ]
  assert.deepEqual(resolveDonationMilestones(10, rewards), [rewards[1]])
  assert.deepEqual(resolveDonationMilestones(20, rewards), [rewards[1]])
  assert.deepEqual(resolveDonationMilestones(25, rewards), [rewards[0]])
  // 50 is a multiple of both 25 and 10 -> both fire
  assert.deepEqual(resolveDonationMilestones(50, rewards), rewards)
  assert.deepEqual(resolveDonationMilestones(11, rewards), [])
})

test('resolveDonationMilestones: multiple reward rows can share one threshold', () => {
  const rewards = [
    { threshold: 25, rewardType: 'POINTS', amount: 100 },
    { threshold: 25, rewardType: 'PACK', packId: 'p1' }
  ]
  assert.deepEqual(resolveDonationMilestones(25, rewards), rewards)
})

test('resolveDonationMilestones: zero, negative or non-finite counts/thresholds never match', () => {
  const rewards = [{ threshold: 0, rewardType: 'POINTS' }, { threshold: -5, rewardType: 'POINTS' }, { threshold: NaN, rewardType: 'POINTS' }]
  assert.deepEqual(resolveDonationMilestones(0, [{ threshold: 25 }]), [])
  assert.deepEqual(resolveDonationMilestones(-25, [{ threshold: 25 }]), [])
  assert.deepEqual(resolveDonationMilestones(25, rewards), [])
})
