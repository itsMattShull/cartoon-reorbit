// The auto-balanced pack odds formula (utils/packOdds.js): a cToon's chance is its share of what is left to mint, so
// everything in the pack sells out together. Pure maths — no database. How the numbers get stored, and when they are
// recalculated, is covered against a real Postgres in tests/packAutoOdds.db.test.js.
import test from 'node:test'
import assert from 'node:assert/strict'
import { computePackOdds, apportionPercent, ctoonLeft, packOddsProblem, PACK_ODDS_REASON } from '../utils/packOdds.js'
import { TIME_BASED_CAP } from '../utils/formatQuantity.js'

const sum = (xs) => xs.reduce((a, b) => a + b, 0)

// The release this was designed around: 200 active players, so mint counts of Very Rare 120, Rare 160, Uncommon 200,
// Common 300. Each rarity has one pack exclusive (nothing minted yet) and one cMart cToon that had already sold
// 40 / 30 / 20 / 20 copies before the pack existed.
const RELEASE = [
  { ctoonId: 'vr-exclusive', rarity: 'Very Rare', left: 120 },
  { ctoonId: 'vr-cmart', rarity: 'Very Rare', left: 120 - 40 },
  { ctoonId: 'r-exclusive', rarity: 'Rare', left: 160 },
  { ctoonId: 'r-cmart', rarity: 'Rare', left: 160 - 30 },
  { ctoonId: 'uc-exclusive', rarity: 'Uncommon', left: 200 },
  { ctoonId: 'uc-cmart', rarity: 'Uncommon', left: 200 - 20 },
  { ctoonId: 'c-exclusive', rarity: 'Common', left: 300 },
  { ctoonId: 'c-cmart', rarity: 'Common', left: 300 - 20 }
]
const slots = (counts) => Object.entries(counts).map(([rarity, count]) => ({ rarity, count }))
const ONE_EACH = slots({ 'Very Rare': 1, Rare: 1, Uncommon: 1, Common: 1 })

test('a cToon\'s weight is its share of what is left in its rarity, as whole percents that total 100', () => {
  const odds = computePackOdds({ rarityConfigs: ONE_EACH, options: RELEASE })
  assert.equal(odds.ok, true)
  assert.deepEqual(odds.weights, {
    'vr-exclusive': 60, 'vr-cmart': 40,   // 120 : 80
    'r-exclusive': 55, 'r-cmart': 45,     // 160 : 130  (55.2 / 44.8)
    'uc-exclusive': 53, 'uc-cmart': 47,   // 200 : 180  (52.6 / 47.4)
    'c-exclusive': 52, 'c-cmart': 48      // 300 : 280  (51.7 / 48.3)
  })
})

test('a rarity\'s chance is how many opens it needs next to the neediest rarity, which gets 100%', () => {
  // One card per rarity: Commons need 580 opens, Uncommons 380, Rares 290, Very Rares 200.
  const odds = computePackOdds({ rarityConfigs: ONE_EACH, options: RELEASE })
  assert.deepEqual(odds.probabilities, { Common: 100, Uncommon: 66, Rare: 50, 'Very Rare': 34 })
  assert.equal(odds.opensToSellOut, 580)
  // ...so at those chances every rarity empties after the same number of opens (within the whole-percent rounding).
  for (const r of odds.rarities) {
    const opens = r.left / (r.perOpen * odds.probabilities[r.rarity] / 100)
    assert.ok(Math.abs(opens - 580) / 580 < 0.02, `${r.rarity} empties after ~${Math.round(opens)} opens`)
  }
})

test('handing out more cards of a rarity per pack lowers how often that rarity has to fire', () => {
  const odds = computePackOdds({ rarityConfigs: slots({ 'Very Rare': 1, Rare: 1, Uncommon: 2, Common: 4 }), options: RELEASE })
  // Common and Uncommon only have two cToons each, so a pack hands out at most two of them — and never two copies
  // of the same cToon, so Commons still need 300 opens (the exclusive's 300 copies), Uncommons 200. Rares need 290.
  assert.deepEqual(odds.probabilities, { Common: 100, Rare: 97, Uncommon: 67, 'Very Rare': 67 })
  assert.equal(odds.opensToSellOut, 300)
})

test('it works from any starting point: nothing sold yet gives an even split', () => {
  const odds = computePackOdds({
    rarityConfigs: slots({ Common: 1 }),
    options: [{ ctoonId: 'a', rarity: 'Common', left: 300 }, { ctoonId: 'b', rarity: 'Common', left: 300 }, { ctoonId: 'c', rarity: 'Common', left: 300 }]
  })
  assert.deepEqual(odds.weights, { a: 34, b: 33, c: 33 })
  assert.deepEqual(odds.probabilities, { Common: 100 })
})

test('a cToon that is nearly gone gets a small weight, never zero', () => {
  const odds = computePackOdds({
    rarityConfigs: slots({ Rare: 1 }),
    options: [{ ctoonId: 'fresh', rarity: 'Rare', left: 1000 }, { ctoonId: 'last-copy', rarity: 'Rare', left: 1 }]
  })
  assert.deepEqual(odds.weights, { fresh: 99, 'last-copy': 1 })
})

test('sold-out cToons are left out: they are about to fall out of the pack', () => {
  const odds = computePackOdds({
    rarityConfigs: slots({ Common: 1, Rare: 1 }),
    options: [
      { ctoonId: 'gone', rarity: 'Common', left: 0 },
      { ctoonId: 'a', rarity: 'Common', left: 30 },
      { ctoonId: 'b', rarity: 'Common', left: 10 },
      { ctoonId: 'rare-gone', rarity: 'Rare', left: 0 }
    ]
  })
  assert.deepEqual(odds.weights, { a: 75, b: 25 })
  assert.deepEqual(odds.probabilities, { Common: 100 }, 'a rarity with nothing left gets no chance of its own')
})

test('a pack with an unlimited cToon cannot be balanced, and says which cToon', () => {
  const odds = computePackOdds({
    rarityConfigs: slots({ Common: 1 }),
    options: [{ ctoonId: 'capped', rarity: 'Common', left: 50 }, { ctoonId: 'endless', rarity: 'Common', left: null }]
  })
  assert.deepEqual(odds, { ok: false, reason: PACK_ODDS_REASON.UNLIMITED_CTOON, ctoonId: 'endless', rarity: 'Common' })
  assert.match(packOddsProblem(odds, 'Endless Toon'), /"Endless Toon" is unlimited/)
})

test('cToons whose rarity has no slot in the pack are ignored — they can never be pulled', () => {
  const odds = computePackOdds({
    rarityConfigs: [{ rarity: 'Common', count: 1 }, { rarity: 'Rare', count: 0 }],
    options: [
      { ctoonId: 'a', rarity: 'Common', left: 10 },
      { ctoonId: 'no-slot', rarity: 'Crazy Rare', left: null },
      { ctoonId: 'zero-count', rarity: 'Rare', left: 5 }
    ]
  })
  assert.equal(odds.ok, true)
  assert.deepEqual(odds.weights, { a: 100 })
  assert.deepEqual(odds.probabilities, { Common: 100 })
})

test('nothing left anywhere, or more than 100 cToons in one rarity, is reported rather than guessed at', () => {
  const spent = computePackOdds({ rarityConfigs: slots({ Common: 1 }), options: [{ ctoonId: 'a', rarity: 'Common', left: 0 }] })
  assert.deepEqual(spent, { ok: false, reason: PACK_ODDS_REASON.NOTHING_LEFT })
  assert.match(packOddsProblem(spent), /no cToon in this pack has copies left/)

  const crowd = Array.from({ length: 101 }, (_, i) => ({ ctoonId: `c${i}`, rarity: 'Common', left: 10 }))
  const crowded = computePackOdds({ rarityConfigs: slots({ Common: 1 }), options: crowd })
  assert.deepEqual(crowded, { ok: false, reason: PACK_ODDS_REASON.TOO_MANY_CTOONS, rarity: 'Common' })
  assert.match(packOddsProblem(crowded), /up to 100 cToons per rarity and Common has more/)
})

test('ctoonLeft: quantity minus minted, null when there is no fixed quantity', () => {
  assert.equal(ctoonLeft({ quantity: 120 }, 40), 80)
  assert.equal(ctoonLeft({ quantity: 120 }), 120)
  assert.equal(ctoonLeft({ quantity: 5 }, 9), 0, 'over-minted counts as sold out, not negative')
  assert.equal(ctoonLeft({ quantity: null }, 3), null, 'unlimited')
  const future = new Date(Date.now() + 3600e3)
  const past = new Date(Date.now() - 3600e3)
  assert.equal(ctoonLeft({ quantity: TIME_BASED_CAP, mintLimitType: 'timeBased', mintEndDate: future }, 12), null, 'time-based mint still open')
  assert.equal(ctoonLeft({ quantity: TIME_BASED_CAP, mintLimitType: 'timeBased', mintEndDate: past }, 12), 0, 'window closed, not finalized yet')
  assert.equal(ctoonLeft({ quantity: 12, mintLimitType: 'timeBased', mintEndDate: past }, 12), 0, 'finalized')
})

test('apportionPercent always totals 100 with at least 1 each, or says it cannot', () => {
  assert.deepEqual(apportionPercent([]), [])
  assert.deepEqual(apportionPercent([7]), [100])
  assert.deepEqual(apportionPercent([1, 1, 1]), [34, 33, 33])
  assert.deepEqual(apportionPercent([1000, 1, 1]), [98, 1, 1], 'the 1% floor is paid for by the biggest share')
  assert.deepEqual(apportionPercent(Array(100).fill(3)), Array(100).fill(1))
  assert.equal(apportionPercent(Array(101).fill(3)), null)
  assert.equal(apportionPercent([0, 0]), null)
})

test('for any pack: weights total 100 per rarity, follow what is left, and exactly the neediest rarity sits at 100%', () => {
  // Small deterministic generator so a failure is reproducible.
  let seed = 20261203
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 }
  const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1))
  const rarities = ['Common', 'Uncommon', 'Rare', 'Very Rare']

  for (let round = 0; round < 300; round++) {
    const used = rarities.slice(0, int(1, 4))
    const options = used.flatMap(rarity => Array.from({ length: int(1, 12) }, (_, i) => ({ ctoonId: `${rarity}-${i}`, rarity, left: int(0, 600) })))
    const rarityConfigs = used.map(rarity => ({ rarity, count: int(1, 4) }))
    const odds = computePackOdds({ rarityConfigs, options })
    if (!odds.ok) { assert.equal(odds.reason, PACK_ODDS_REASON.NOTHING_LEFT); continue }

    for (const rarity of used) {
      const live = options.filter(o => o.rarity === rarity && o.left > 0)
      if (!live.length) { assert.equal(odds.probabilities[rarity], undefined); continue }
      const weights = live.map(o => odds.weights[o.ctoonId])
      assert.equal(sum(weights), 100, `round ${round} ${rarity}`)
      assert.ok(weights.every(w => Number.isInteger(w) && w >= 1))
      const total = sum(live.map(o => o.left))
      live.forEach((o, i) => {
        // Within a point of the exact share, unless the 1% floor had to lift it.
        const exact = 100 * o.left / total
        assert.ok(Math.abs(weights[i] - exact) < 1 || weights[i] === 1 || live.some(x => 100 * x.left / total < 1), `round ${round} ${o.ctoonId}: ${weights[i]} vs ${exact}`)
      })
      for (const a of live) for (const b of live) if (a.left > b.left) assert.ok(odds.weights[a.ctoonId] >= odds.weights[b.ctoonId])
      const p = odds.probabilities[rarity]
      assert.ok(Number.isInteger(p) && p >= 1 && p <= 100)
    }
    assert.ok(Object.values(odds.probabilities).includes(100), 'the admin form\'s rule: at least one rarity at 100%')
    for (const o of options) if (o.left <= 0) assert.equal(odds.weights[o.ctoonId], undefined)
  }
})
