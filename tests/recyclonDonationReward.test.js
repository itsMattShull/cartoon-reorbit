import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseRecyclonDonationRewardBody } from '../server/utils/recyclonDonationReward.js'

test('requires a valid threshold between 1 and 100000', () => {
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 0, rewardType: 'POINTS', amount: 100 }).ok, false)
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 100001, rewardType: 'POINTS', amount: 100 }).ok, false)
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 1.5, rewardType: 'POINTS', amount: 100 }).ok, false)
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 25, rewardType: 'POINTS', amount: 100 }).ok, true)
})

test('rejects an unknown reward type', () => {
  const result = parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'WIDGET', amount: 1 })
  assert.equal(result.ok, false)
  assert.match(result.message, /Reward type/)
})

test('CTOON requires ctoonId and rejects every other id field', () => {
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'CTOON', amount: 1 }).ok, false)
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'CTOON', ctoonId: 'c1', packId: 'p1', amount: 1 }).ok, false)
  const ok = parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'CTOON', ctoonId: 'c1', amount: 2 })
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.data, { threshold: 1, rewardType: 'CTOON', amount: 2, ctoonId: 'c1', packId: null, backgroundId: null, avatarId: null })
})

test('PACK requires packId and rejects every other id field', () => {
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'PACK', amount: 1 }).ok, false)
  const ok = parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'PACK', packId: 'p1', amount: 3 })
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.data, { threshold: 1, rewardType: 'PACK', amount: 3, ctoonId: null, packId: 'p1', backgroundId: null, avatarId: null })
})

test('BACKGROUND requires backgroundId, carries no amount', () => {
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'BACKGROUND' }).ok, false)
  const ok = parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'BACKGROUND', backgroundId: 'b1' })
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.data, { threshold: 1, rewardType: 'BACKGROUND', amount: null, ctoonId: null, packId: null, backgroundId: 'b1', avatarId: null })
  // An amount sent anyway for a type that doesn't use one is rejected rather than silently dropped.
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'BACKGROUND', backgroundId: 'b1', amount: 5 }).ok, false)
})

test('AVATAR requires avatarId, carries no amount', () => {
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'AVATAR' }).ok, false)
  const ok = parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'AVATAR', avatarId: 'a1' })
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.data, { threshold: 1, rewardType: 'AVATAR', amount: null, ctoonId: null, packId: null, backgroundId: null, avatarId: 'a1' })
})

test('POINTS and CMOON_POINTS must not set any id field', () => {
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'POINTS', ctoonId: 'c1', amount: 100 }).ok, false)
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'CMOON_POINTS', avatarId: 'a1', amount: 100 }).ok, false)
  const points = parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'POINTS', amount: 500 })
  assert.equal(points.ok, true)
  assert.deepEqual(points.data, { threshold: 1, rewardType: 'POINTS', amount: 500, ctoonId: null, packId: null, backgroundId: null, avatarId: null })
})

test('amount is required and bounded for POINTS/CMOON_POINTS/CTOON/PACK, with no silent default', () => {
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'POINTS' }).ok, false)
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'POINTS', amount: 0 }).ok, false)
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'POINTS', amount: 100001 }).ok, false)
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'POINTS', amount: 100000 }).ok, true)
})

test('CTOON/PACK amounts (a copy count) are capped far tighter than POINTS/CMOON_POINTS', () => {
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'CTOON', ctoonId: 'c1', amount: 21 }).ok, false)
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'CTOON', ctoonId: 'c1', amount: 20 }).ok, true)
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'PACK', packId: 'p1', amount: 21 }).ok, false)
  assert.equal(parseRecyclonDonationRewardBody({ threshold: 1, rewardType: 'POINTS', amount: 21 }).ok, true)
})

test('accepts numbers sent as multipart-style strings', () => {
  const result = parseRecyclonDonationRewardBody({ threshold: '10', rewardType: 'POINTS', amount: '250' })
  assert.equal(result.ok, true)
  assert.deepEqual(result.data, { threshold: 10, rewardType: 'POINTS', amount: 250, ctoonId: null, packId: null, backgroundId: null, avatarId: null })
})
