import test from 'node:test'
import assert from 'node:assert/strict'
import { parsePrestigeRankTierBody } from '../server/utils/cmoonPrestigeRankValidation.js'
import {
  parsePrestigeRankRewardBundle, validatePrestigeRankRewardBundleShape, parsePrestigeRankOptionsBody,
  MAX_OPTIONS_PER_TIER, MAX_LABEL_LENGTH,
} from '../server/utils/cmoonPrestigeRankRewardBundle.js'

test('parsePrestigeRankTierBody requires a name', () => {
  const res = parsePrestigeRankTierBody({ sortOrder: 0, pointThreshold: 100 })
  assert.equal(res.error, 'Name is required')
})

test('parsePrestigeRankTierBody accepts valid fields', () => {
  const res = parsePrestigeRankTierBody({ name: 'Ascendant', sortOrder: 1, pointThreshold: 50000 })
  assert.equal(res.error, undefined)
  assert.equal(res.name, 'Ascendant')
  assert.equal(res.sortOrder, 1)
  assert.equal(res.pointThreshold, 50000)
})

test('parsePrestigeRankTierBody falls back to `existing` for omitted fields on an edit', () => {
  const existing = { name: 'Old', sortOrder: 2, pointThreshold: 1000 }
  const res = parsePrestigeRankTierBody({ pointThreshold: 2000 }, existing)
  assert.equal(res.error, undefined)
  assert.equal(res.name, 'Old')
  assert.equal(res.sortOrder, 2)
  assert.equal(res.pointThreshold, 2000)
})

test('parsePrestigeRankTierBody rejects a non-numeric sort order', () => {
  const res = parsePrestigeRankTierBody({ name: 'X', sortOrder: 'abc', pointThreshold: 0 })
  assert.match(res.error, /Sort order must be/)
})

test('parsePrestigeRankTierBody rejects a point threshold above the ceiling', () => {
  const res = parsePrestigeRankTierBody({ name: 'X', sortOrder: 0, pointThreshold: 10_000_000 })
  assert.match(res.error, /Point threshold must be/)
})

// ── Reward bundle (per-option) ───────────────────────────────────────────────────────────────

test('parsePrestigeRankRewardBundle collects points/ctoons/avatars/backgrounds/packs', () => {
  const bundle = parsePrestigeRankRewardBundle({
    points: 500,
    ctoons: [{ ctoonId: 'c1', quantity: 2 }],
    avatars: [{ avatarId: 'a1' }, { avatarId: 'a1' }],
    backgrounds: [{ backgroundId: 'b1' }],
    packs: [{ packId: 'p1', quantity: 3 }, { packId: 'p1', quantity: 5 }],
  })
  assert.equal(bundle.points, 500)
  assert.deepEqual(bundle.ctoons, [{ ctoonId: 'c1', quantity: 2 }])
  assert.deepEqual(bundle.avatars, [{ avatarId: 'a1' }])
  assert.deepEqual(bundle.backgrounds, [{ backgroundId: 'b1' }])
  // Re-adding the same pack overwrites the quantity (last one wins), same convention
  // achievementRewardBundle.js's own packs field already uses.
  assert.deepEqual(bundle.packs, [{ packId: 'p1', quantity: 5 }])
})

test('parsePrestigeRankRewardBundle caps pack quantity and floors to 1', () => {
  const bundle = parsePrestigeRankRewardBundle({ packs: [{ packId: 'p1', quantity: 9999 }, { packId: 'p2', quantity: 0 }] })
  assert.equal(bundle.packs.find(p => p.packId === 'p1').quantity, 100)
  assert.equal(bundle.packs.find(p => p.packId === 'p2').quantity, 1)
})

test('parsePrestigeRankRewardBundle treats a blank points field as "no points"', () => {
  const bundle = parsePrestigeRankRewardBundle({})
  assert.equal(bundle.points, null)
})

test('validatePrestigeRankRewardBundleShape rejects an empty bundle', () => {
  const bundle = parsePrestigeRankRewardBundle({})
  assert.match(validatePrestigeRankRewardBundleShape(bundle, 'Empty'), /must grant at least one reward/)
})

test('validatePrestigeRankRewardBundleShape accepts a combination bundle', () => {
  const bundle = parsePrestigeRankRewardBundle({ points: 100, ctoons: [{ ctoonId: 'c1', quantity: 1 }] })
  assert.equal(validatePrestigeRankRewardBundleShape(bundle, 'Combo'), null)
})

test('validatePrestigeRankRewardBundleShape validates points bounds', () => {
  const bundle = parsePrestigeRankRewardBundle({ points: 999999 })
  assert.match(validatePrestigeRankRewardBundleShape(bundle, 'Too much'), /points must be/)
})

test('validatePrestigeRankRewardBundleShape validates cToon/pack quantity bounds', () => {
  const bundle = parsePrestigeRankRewardBundle({ ctoons: [{ ctoonId: 'c1', quantity: 999 }] })
  assert.match(validatePrestigeRankRewardBundleShape(bundle, 'Too many'), /cToon quantity must be/)
})

// ── Options list (the whole tier payload) ────────────────────────────────────────────────────

test('parsePrestigeRankOptionsBody requires at least one option', () => {
  const res = parsePrestigeRankOptionsBody([])
  assert.match(res.error, /At least one reward option is required/)
})

test('parsePrestigeRankOptionsBody caps the number of options', () => {
  const options = Array.from({ length: MAX_OPTIONS_PER_TIER + 1 }, (_, i) => ({ label: `Opt ${i}`, points: 10 }))
  const res = parsePrestigeRankOptionsBody(options)
  assert.match(res.error, new RegExp(`At most ${MAX_OPTIONS_PER_TIER} reward options`))
})

test('parsePrestigeRankOptionsBody requires a label per option', () => {
  const res = parsePrestigeRankOptionsBody([{ points: 10 }])
  assert.match(res.error, /needs a label/)
})

test('parsePrestigeRankOptionsBody rejects an overlong label', () => {
  const res = parsePrestigeRankOptionsBody([{ label: 'x'.repeat(MAX_LABEL_LENGTH + 1), points: 10 }])
  assert.match(res.error, /characters or fewer/)
})

test('parsePrestigeRankOptionsBody parses multiple combination options and assigns sortOrder', () => {
  const res = parsePrestigeRankOptionsBody([
    { label: 'Points only', points: 500 },
    { label: 'cToon + pack', ctoons: [{ ctoonId: 'c1', quantity: 1 }], packs: [{ packId: 'p1', quantity: 2 }] },
  ])
  assert.equal(res.error, undefined)
  assert.equal(res.options.length, 2)
  assert.equal(res.options[0].label, 'Points only')
  assert.equal(res.options[0].sortOrder, 0)
  assert.equal(res.options[1].sortOrder, 1)
  assert.equal(res.options[1].ctoons.length, 1)
  assert.equal(res.options[1].packs.length, 1)
})
