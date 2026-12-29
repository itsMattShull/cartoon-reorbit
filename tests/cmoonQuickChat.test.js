import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  QUICK_CHAT_TEXT_MAX_LENGTH, isValidQuickChatText, parseQuickChatMessageBody,
  QUICK_CHAT_COOLDOWN_MS, createQuickChatCooldownTracker,
  QUICK_CHAT_MAX_CMOONS, parseQuickChatCMoonIds,
} from '../server/utils/cmoonQuickChat.js'

test('isValidQuickChatText: non-empty after trim, within the length cap', () => {
  assert.equal(isValidQuickChatText('I need heals!'), true)
  assert.equal(isValidQuickChatText('  padded  '), true)
  assert.equal(isValidQuickChatText(''), false)
  assert.equal(isValidQuickChatText('   '), false)
  assert.equal(isValidQuickChatText('x'.repeat(QUICK_CHAT_TEXT_MAX_LENGTH)), true)
  assert.equal(isValidQuickChatText('x'.repeat(QUICK_CHAT_TEXT_MAX_LENGTH + 1)), false)
  assert.equal(isValidQuickChatText(null), false)
  assert.equal(isValidQuickChatText(42), false)
})

test('parseQuickChatMessageBody: create requires text, trims it, defaults sortOrder to 0 and captainOnly to false', () => {
  const ok = parseQuickChatMessageBody({ text: '  Nice!  ' }, undefined)
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.data, { text: 'Nice!', sortOrder: 0, captainOnly: false })

  const withCaptainOnly = parseQuickChatMessageBody({ text: 'Fall back!', captainOnly: true }, undefined)
  assert.equal(withCaptainOnly.ok, true)
  assert.equal(withCaptainOnly.data.captainOnly, true)

  // Truthy/falsy coercion, not strict boolean equality — same tolerance a checkbox's serialized
  // body could realistically send.
  assert.equal(parseQuickChatMessageBody({ text: 'x', captainOnly: 1 }, undefined).data.captainOnly, true)
  assert.equal(parseQuickChatMessageBody({ text: 'x', captainOnly: 0 }, undefined).data.captainOnly, false)

  const missing = parseQuickChatMessageBody({}, undefined)
  assert.equal(missing.ok, false)

  const withOrder = parseQuickChatMessageBody({ text: 'GG', sortOrder: 7 }, undefined)
  assert.equal(withOrder.ok, true)
  assert.equal(withOrder.data.sortOrder, 7)

  // Fractional input is truncated before validation (same convention as the admin UI's own
  // `Math.trunc(Number(...))` sortOrder handling) — only out-of-range values are rejected.
  const truncated = parseQuickChatMessageBody({ text: 'GG', sortOrder: 1.9 }, undefined)
  assert.equal(truncated.ok, true)
  assert.equal(truncated.data.sortOrder, 1)

  const badOrder = parseQuickChatMessageBody({ text: 'GG', sortOrder: 99999 }, undefined)
  assert.equal(badOrder.ok, false)

  const tooLong = parseQuickChatMessageBody({ text: 'x'.repeat(QUICK_CHAT_TEXT_MAX_LENGTH + 1) }, undefined)
  assert.equal(tooLong.ok, false)
})

test('parseQuickChatMessageBody: update keeps existing fields the caller omits', () => {
  const existing = { text: 'Old text', sortOrder: 3, captainOnly: true }
  const textOnly = parseQuickChatMessageBody({ text: 'New text' }, existing)
  assert.equal(textOnly.ok, true)
  assert.deepEqual(textOnly.data, { text: 'New text', sortOrder: 3, captainOnly: true })

  const orderOnly = parseQuickChatMessageBody({ sortOrder: 9 }, existing)
  assert.equal(orderOnly.ok, true)
  assert.deepEqual(orderOnly.data, { text: 'Old text', sortOrder: 9, captainOnly: true })

  const captainOnlyOnly = parseQuickChatMessageBody({ captainOnly: false }, existing)
  assert.equal(captainOnlyOnly.ok, true)
  assert.deepEqual(captainOnlyOnly.data, { text: 'Old text', sortOrder: 3, captainOnly: false })

  const clearedToEmpty = parseQuickChatMessageBody({ text: '   ' }, existing)
  assert.equal(clearedToEmpty.ok, false)
})

test('quick-chat cooldown tracker: blocks a second send inside the window, allows after it elapses', () => {
  const tracker = createQuickChatCooldownTracker()
  const t0 = 1_000_000

  assert.equal(tracker.tryConsume('alice', t0), true)
  assert.equal(tracker.tryConsume('alice', t0 + 1), false)
  assert.equal(tracker.tryConsume('alice', t0 + QUICK_CHAT_COOLDOWN_MS - 1), false)
  assert.equal(tracker.tryConsume('alice', t0 + QUICK_CHAT_COOLDOWN_MS), true)
})

test('quick-chat cooldown tracker: each player has their own independent window', () => {
  const tracker = createQuickChatCooldownTracker()
  const t0 = 2_000_000

  assert.equal(tracker.tryConsume('alice', t0), true)
  assert.equal(tracker.tryConsume('bob', t0 + 1), true)
  assert.equal(tracker.tryConsume('alice', t0 + 2), false)
  assert.equal(tracker.tryConsume('bob', t0 + 3), false)
})

test('parseQuickChatCMoonIds: rejects non-arrays, dedupes, drops non-string entries, caps length', () => {
  assert.equal(parseQuickChatCMoonIds(undefined).ok, false)
  assert.equal(parseQuickChatCMoonIds('a').ok, false)

  const empty = parseQuickChatCMoonIds([])
  assert.equal(empty.ok, true)
  assert.deepEqual(empty.cMoonIds, [])

  const deduped = parseQuickChatCMoonIds(['a', 'b', 'a', 42, null, ''])
  assert.equal(deduped.ok, true)
  assert.deepEqual(deduped.cMoonIds, ['a', 'b'])

  const tooMany = parseQuickChatCMoonIds(Array.from({ length: QUICK_CHAT_MAX_CMOONS + 1 }, (_, i) => `id${i}`))
  assert.equal(tooMany.ok, false)

  const atCap = parseQuickChatCMoonIds(Array.from({ length: QUICK_CHAT_MAX_CMOONS }, (_, i) => `id${i}`))
  assert.equal(atCap.ok, true)
  assert.equal(atCap.cMoonIds.length, QUICK_CHAT_MAX_CMOONS)
})
