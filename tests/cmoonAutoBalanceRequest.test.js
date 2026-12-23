import test from 'node:test'
import assert from 'node:assert/strict'
import { parseAutoBalanceBody } from '../server/utils/cmoonAutoBalanceRequest.js'

test('parses maxHp and defaults targetWinRatePercent to 25 when omitted', () => {
  const result = parseAutoBalanceBody({ maxHp: 150 })
  assert.equal(result.maxHp, 150)
  assert.equal(result.targetWinRatePercent, 25)
  assert.deepEqual(result.windUpMoves, [])
})

test('accepts an explicit targetWinRatePercent within 1-99', () => {
  assert.equal(parseAutoBalanceBody({ maxHp: 150, targetWinRatePercent: 60 }).targetWinRatePercent, 60)
  assert.equal(parseAutoBalanceBody({ maxHp: 150, targetWinRatePercent: '10' }).targetWinRatePercent, 10)
})

test('rejects an out-of-range targetWinRatePercent instead of silently clamping it', () => {
  assert.throws(() => parseAutoBalanceBody({ maxHp: 150, targetWinRatePercent: 0 }), /targetWinRatePercent/)
  assert.throws(() => parseAutoBalanceBody({ maxHp: 150, targetWinRatePercent: 100 }), /targetWinRatePercent/)
})

test('rejects a missing or out-of-range maxHp', () => {
  assert.throws(() => parseAutoBalanceBody({}), /maxHp/)
  assert.throws(() => parseAutoBalanceBody({ maxHp: 0 }), /maxHp/)
  assert.throws(() => parseAutoBalanceBody({ maxHp: 20000 }), /maxHp/)
})

test('windUpMoves are only honored when windUpEnabled is true', () => {
  const moves = [{ occurrencePercent: 20, bonusType: 'HEAL_PARTY', bonusAmount: 2 }]
  assert.deepEqual(parseAutoBalanceBody({ maxHp: 150, windUpEnabled: false, windUpMoves: moves }).windUpMoves, [])
  assert.deepEqual(
    parseAutoBalanceBody({ maxHp: 150, windUpEnabled: true, windUpMoves: moves }).windUpMoves,
    [{ occurrencePercent: 20, bonusType: 'HEAL_PARTY', bonusAmount: 2 }],
  )
})

test('invalid individual windUpMoves entries are filtered out, not thrown', () => {
  const moves = [
    { occurrencePercent: 20, bonusType: 'HEAL_PARTY', bonusAmount: 2 },
    { occurrencePercent: 0, bonusType: 'HEAL_PARTY', bonusAmount: 2 }, // zero chance, filtered
    { occurrencePercent: 10, bonusType: 'DAMAGE_ENEMY', bonusAmount: -1 }, // negative amount, filtered
  ]
  const result = parseAutoBalanceBody({ maxHp: 150, windUpEnabled: true, windUpMoves: moves })
  assert.equal(result.windUpMoves.length, 1)
})
