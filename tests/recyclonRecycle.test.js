import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getCirculatingCount, isRecycleEligible, gridPlacement, resolveDonationMilestones,
  resolveMilestoneProgress, DEFAULT_RECYCLON_CIRCULATION_FLOOR, CANVAS_W, CANVAS_H, TOON_SIZE
} from '../server/utils/recyclonRecycle.js'

test('getCirculatingCount: totalMinted minus recyclonRecycledCount, never negative, tolerates missing fields', () => {
  assert.equal(getCirculatingCount({ totalMinted: 500, recyclonRecycledCount: 50 }), 450)
  assert.equal(getCirculatingCount({ totalMinted: 10, recyclonRecycledCount: 999 }), 0)
  assert.equal(getCirculatingCount({}), 0)
  assert.equal(getCirculatingCount(null), 0)
})

test('isRecycleEligible: strictly more than the floor, not at or below it (defaults to DEFAULT_RECYCLON_CIRCULATION_FLOOR)', () => {
  assert.equal(isRecycleEligible({ totalMinted: DEFAULT_RECYCLON_CIRCULATION_FLOOR + 1, recyclonRecycledCount: 0 }), true)
  assert.equal(isRecycleEligible({ totalMinted: DEFAULT_RECYCLON_CIRCULATION_FLOOR, recyclonRecycledCount: 0 }), false)
  assert.equal(isRecycleEligible({ totalMinted: DEFAULT_RECYCLON_CIRCULATION_FLOOR - 1, recyclonRecycledCount: 0 }), false)
  // Already-recycled copies count against eligibility too: floor+1 total minted, 1 already
  // recycled -> circulating is exactly the floor, no longer eligible.
  assert.equal(isRecycleEligible({ totalMinted: DEFAULT_RECYCLON_CIRCULATION_FLOOR + 1, recyclonRecycledCount: 1 }), false)
})

test('isRecycleEligible: an explicit floor argument overrides the default — admin-configurable', () => {
  assert.equal(isRecycleEligible({ totalMinted: 101, recyclonRecycledCount: 0 }, 100), true)
  assert.equal(isRecycleEligible({ totalMinted: 100, recyclonRecycledCount: 0 }, 100), false)
  // A floor of 0 means every circulating copy is eligible.
  assert.equal(isRecycleEligible({ totalMinted: 1, recyclonRecycledCount: 0 }, 0), true)
  assert.equal(isRecycleEligible({ totalMinted: 0, recyclonRecycledCount: 0 }, 0), false)
})

test('gridPlacement: stays within canvas bounds and fills left-to-right, top-to-bottom', () => {
  const cols = Math.floor(CANVAS_W / TOON_SIZE)
  for (let i = 0; i < 40; i++) {
    const { x, y } = gridPlacement(i)
    assert.ok(x >= 0 && x <= CANVAS_W - TOON_SIZE, `x=${x} out of bounds at index ${i}`)
    assert.ok(y >= 0 && y <= CANVAS_H - TOON_SIZE, `y=${y} out of bounds at index ${i}`)
    assert.equal(x, (i % cols) * TOON_SIZE)
    assert.equal(y, Math.floor(i / cols) * TOON_SIZE)
  }
})

test('gridPlacement: deterministic — same index always gives the same slot', () => {
  assert.deepEqual(gridPlacement(5), gridPlacement(5))
  assert.notDeepEqual(gridPlacement(0), gridPlacement(1))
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

test('resolveMilestoneProgress: counts full firings and progress toward the next one', () => {
  assert.deepEqual(resolveMilestoneProgress(0, 25), { timesReached: 0, progress: 0, remaining: 25 })
  assert.deepEqual(resolveMilestoneProgress(18, 25), { timesReached: 0, progress: 18, remaining: 7 })
  assert.deepEqual(resolveMilestoneProgress(25, 25), { timesReached: 1, progress: 0, remaining: 25 })
  assert.deepEqual(resolveMilestoneProgress(63, 25), { timesReached: 2, progress: 13, remaining: 12 })
})

test('resolveMilestoneProgress: invalid/non-positive thresholds never throw, always zeroed out', () => {
  assert.deepEqual(resolveMilestoneProgress(10, 0), { timesReached: 0, progress: 0, remaining: 0 })
  assert.deepEqual(resolveMilestoneProgress(10, -5), { timesReached: 0, progress: 0, remaining: 0 })
  assert.deepEqual(resolveMilestoneProgress(10, NaN), { timesReached: 0, progress: 0, remaining: 0 })
  assert.deepEqual(resolveMilestoneProgress(-10, 25), { timesReached: 0, progress: 0, remaining: 25 })
})
