import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  isValidElementName, isValidElementColor, isValidElementMatchupValue, isValidElementMatchupKind,
  parseElementBody, parseElementMatchupBody, ELEMENT_NAME_MAX_LENGTH,
  ELEMENT_MATCHUP_VALUE_MIN, ELEMENT_MATCHUP_VALUE_MAX,
} from '../server/utils/cmoonElement.js'

test('isValidElementName: non-empty, trimmed, within max length', () => {
  assert.equal(isValidElementName('Fire'), true)
  assert.equal(isValidElementName(''), false)
  assert.equal(isValidElementName('   '), false)
  assert.equal(isValidElementName('x'.repeat(ELEMENT_NAME_MAX_LENGTH)), true)
  assert.equal(isValidElementName('x'.repeat(ELEMENT_NAME_MAX_LENGTH + 1)), false)
  assert.equal(isValidElementName(null), false)
})

test('isValidElementColor: accepts 3- and 6-digit hex, rejects everything else', () => {
  assert.equal(isValidElementColor('#e67e22'), true)
  assert.equal(isValidElementColor('#fff'), true)
  assert.equal(isValidElementColor('#FFFFFF'), true)
  assert.equal(isValidElementColor('e67e22'), false, 'missing #')
  assert.equal(isValidElementColor('#gggggg'), false, 'not hex digits')
  assert.equal(isValidElementColor('red'), false)
  assert.equal(isValidElementColor(''), false)
  assert.equal(isValidElementColor(null), false)
})

test('isValidElementMatchupValue: whole number within 1-500', () => {
  assert.equal(isValidElementMatchupValue(ELEMENT_MATCHUP_VALUE_MIN), true)
  assert.equal(isValidElementMatchupValue(ELEMENT_MATCHUP_VALUE_MAX), true)
  assert.equal(isValidElementMatchupValue(ELEMENT_MATCHUP_VALUE_MIN - 1), false)
  assert.equal(isValidElementMatchupValue(ELEMENT_MATCHUP_VALUE_MAX + 1), false)
  assert.equal(isValidElementMatchupValue(1.5), false)
  assert.equal(isValidElementMatchupValue(NaN), false)
})

test('isValidElementMatchupKind: only WEAK_TO or STRONG_AGAINST', () => {
  assert.equal(isValidElementMatchupKind('WEAK_TO'), true)
  assert.equal(isValidElementMatchupKind('STRONG_AGAINST'), true)
  assert.equal(isValidElementMatchupKind('NEUTRAL'), false)
  assert.equal(isValidElementMatchupKind(''), false)
})

test('parseElementBody: a valid create body parses with trimmed name and given fields', () => {
  const result = parseElementBody({ name: '  Fire  ', color: '#e67e22', playerChoice: true, sortOrder: 5 })
  assert.equal(result.ok, true)
  assert.deepEqual(result.data, { name: 'Fire', color: '#e67e22', playerChoice: true, sortOrder: 5 })
})

test('parseElementBody: defaults playerChoice false and sortOrder 0 on create when omitted', () => {
  const result = parseElementBody({ name: 'Water', color: '#2980b9' })
  assert.equal(result.ok, true)
  assert.equal(result.data.playerChoice, false)
  assert.equal(result.data.sortOrder, 0)
})

test('parseElementBody: rejects a missing/blank name', () => {
  assert.equal(parseElementBody({ name: '', color: '#fff' }).ok, false)
  assert.equal(parseElementBody({ color: '#fff' }).ok, false)
})

test('parseElementBody: rejects an invalid color', () => {
  assert.equal(parseElementBody({ name: 'Fire', color: 'orange' }).ok, false)
  assert.equal(parseElementBody({ name: 'Fire', color: '' }).ok, false)
})

test('parseElementBody: rejects a non-boolean playerChoice', () => {
  assert.equal(parseElementBody({ name: 'Fire', color: '#fff', playerChoice: 'yes' }).ok, false)
})

test('parseElementBody: on update, an omitted field falls back to the existing row, not a bare default', () => {
  const existing = { name: 'Fire', color: '#e67e22', playerChoice: true, sortOrder: 5 }
  const result = parseElementBody({ color: '#ff0000' }, existing)
  assert.equal(result.ok, true)
  assert.deepEqual(result.data, { name: 'Fire', color: '#ff0000', playerChoice: true, sortOrder: 5 })
})

test('parseElementMatchupBody: a valid body parses with trimmed fields', () => {
  const result = parseElementMatchupBody({ otherElementId: '  grass-id  ', kind: 'STRONG_AGAINST', value: 150 })
  assert.equal(result.ok, true)
  assert.deepEqual(result.data, { otherElementId: 'grass-id', kind: 'STRONG_AGAINST', value: 150 })
})

test('parseElementMatchupBody: rejects a missing otherElementId', () => {
  assert.equal(parseElementMatchupBody({ kind: 'WEAK_TO', value: 150 }).ok, false)
  assert.equal(parseElementMatchupBody({ otherElementId: '', kind: 'WEAK_TO', value: 150 }).ok, false)
})

test('parseElementMatchupBody: rejects an invalid kind', () => {
  assert.equal(parseElementMatchupBody({ otherElementId: 'x', kind: 'NEUTRAL', value: 150 }).ok, false)
})

test('parseElementMatchupBody: rejects an out-of-range or non-integer value', () => {
  assert.equal(parseElementMatchupBody({ otherElementId: 'x', kind: 'WEAK_TO', value: 0 }).ok, false)
  assert.equal(parseElementMatchupBody({ otherElementId: 'x', kind: 'WEAK_TO', value: 501 }).ok, false)
  assert.equal(parseElementMatchupBody({ otherElementId: 'x', kind: 'WEAK_TO', value: 1.5 }).ok, false)
})

// Source-text contract: every endpoint that calls resolveRound() for an actual combat round
// must thread the elemental multiplier params through, or an enemy's displayed element badge
// (serializeEnemyForClient's elementName/elementColor) silently has no effect on the damage that
// endpoint computes — exactly the gap an earlier review caught in the admin preview endpoint
// (preview-action.post.js originally fetched the enemy's element for display but never passed
// enemyToPlayerElementalPercent/playerToEnemyElementalPercent into resolveRound).
test('every resolveRound() call site threads the elemental multiplier params', () => {
  const files = [
    'server/api/cmoon/battle/[id]/action.post.js',
    'server/api/admin/cmoon-enemy-members/[id]/preview-action.post.js',
  ]
  for (const file of files) {
    const src = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
    const call = src.slice(src.indexOf('resolveRound({'), src.indexOf('resolveRound({') + 400)
    assert.ok(call.includes('enemyToPlayerElementalPercent'), `${file}: resolveRound() call is missing enemyToPlayerElementalPercent`)
    assert.ok(call.includes('playerToEnemyElementalPercent'), `${file}: resolveRound() call is missing playerToEnemyElementalPercent`)
  }
})

// Source-text contract: element-shift detection in the solo battle endpoint must stay gated
// behind isSharedPool, or two players independently fighting the same SHARED_POOL community
// boss (each with their own CMoonEnemyBattle row, but one shared HP pool) could see it shift to
// different elements at different moments — exactly the inconsistency an earlier review caught.
test('action.post.js gates element-shift detection behind isSharedPool', () => {
  const src = fs.readFileSync(new URL('../server/api/cmoon/battle/[id]/action.post.js', import.meta.url), 'utf8')
  const anchor = src.indexOf('detectElementShiftsCrossed(')
  assert.ok(anchor !== -1, 'detectElementShiftsCrossed call not found')
  const before = src.slice(Math.max(0, anchor - 200), anchor)
  assert.ok(before.includes('isSharedPool'), 'detectElementShiftsCrossed call is not gated behind isSharedPool')
})
