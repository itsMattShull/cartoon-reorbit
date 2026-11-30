import test from 'node:test'
import assert from 'node:assert/strict'

import {
  slugifyRoundUp, isValidRoundUpSlug, isValidRoundUpTitle, isValidIssueDate,
  parseIssueBody, parsePageBody, parseTextBoxBody,
  ROUND_UP_TITLE_MAX_LENGTH, CAPTION_MAX_LENGTH, TEXT_BOX_MAX_LENGTH, FONT_SIZE_MIN, FONT_SIZE_MAX,
} from '../server/utils/roundUp.js'

test('slugifyRoundUp kebab-cases a title', () => {
  assert.equal(slugifyRoundUp('November 2026 Round-Up!'), 'november-2026-round-up')
  assert.equal(slugifyRoundUp('  leading/trailing spaces  '), 'leading-trailing-spaces')
  assert.equal(slugifyRoundUp(''), '')
})

test('isValidRoundUpSlug only accepts lowercase letters, digits, and hyphens', () => {
  assert.equal(isValidRoundUpSlug('valid-slug-123'), true)
  assert.equal(isValidRoundUpSlug('Invalid Slug'), false)
  assert.equal(isValidRoundUpSlug('has_underscore'), false)
  assert.equal(isValidRoundUpSlug(''), false)
})

test('isValidRoundUpTitle enforces non-empty and the max length', () => {
  assert.equal(isValidRoundUpTitle('A title'), true)
  assert.equal(isValidRoundUpTitle(''), false)
  assert.equal(isValidRoundUpTitle('   '), false)
  assert.equal(isValidRoundUpTitle('a'.repeat(ROUND_UP_TITLE_MAX_LENGTH)), true)
  assert.equal(isValidRoundUpTitle('a'.repeat(ROUND_UP_TITLE_MAX_LENGTH + 1)), false)
})

test('isValidIssueDate accepts real dates and rejects garbage', () => {
  assert.equal(isValidIssueDate('2026-11-01'), true)
  assert.equal(isValidIssueDate(new Date()), true)
  assert.equal(isValidIssueDate('not a date'), false)
  assert.equal(isValidIssueDate(null), false)
  assert.equal(isValidIssueDate(undefined), false)
})

test('parseIssueBody: create auto-derives the slug from the title when omitted', () => {
  const parsed = parseIssueBody({ title: 'November 2026 Round-Up', issueDate: '2026-11-01' }, undefined)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.data.slug, 'november-2026-round-up')
  assert.equal(parsed.data.active, true)
  assert.ok(parsed.data.issueDate instanceof Date)
})

test('parseIssueBody: create rejects the reserved "issues" slug', () => {
  const parsed = parseIssueBody({ title: 'Issues', slug: 'issues', issueDate: '2026-11-01' }, undefined)
  assert.equal(parsed.ok, false)
})

test('parseIssueBody: update with an edited title never re-derives an existing slug', () => {
  const existing = { title: 'Old Title', slug: 'old-slug', issueDate: new Date('2026-10-01'), active: true }
  const parsed = parseIssueBody({ title: 'Completely New Title' }, existing)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.data.slug, 'old-slug')
})

test('parseIssueBody: update can still explicitly change the slug', () => {
  const existing = { title: 'Title', slug: 'old-slug', issueDate: new Date('2026-10-01'), active: true }
  const parsed = parseIssueBody({ slug: 'new-slug' }, existing)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.data.slug, 'new-slug')
})

test('parseIssueBody: rejects a missing title, an invalid slug, and an invalid issue date', () => {
  assert.equal(parseIssueBody({ title: '', issueDate: '2026-11-01' }, undefined).ok, false)
  assert.equal(parseIssueBody({ title: 'X', slug: 'Not Valid', issueDate: '2026-11-01' }, undefined).ok, false)
  assert.equal(parseIssueBody({ title: 'X', issueDate: 'garbage' }, undefined).ok, false)
})

test('parsePageBody: defaults captionEnabled to false and sortOrder to 0 on create', () => {
  const parsed = parsePageBody({}, undefined)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.data.captionText, '')
  assert.equal(parsed.data.captionEnabled, false)
  assert.equal(parsed.data.sortOrder, 0)
})

test('parsePageBody: update keeps existing fields untouched when omitted', () => {
  const existing = { captionText: 'Existing caption', captionEnabled: true, sortOrder: 3 }
  const parsed = parsePageBody({ sortOrder: 5 }, existing)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.data.captionText, 'Existing caption')
  assert.equal(parsed.data.captionEnabled, true)
  assert.equal(parsed.data.sortOrder, 5)
})

test('parsePageBody: rejects an over-length caption', () => {
  const parsed = parsePageBody({ captionText: 'a'.repeat(CAPTION_MAX_LENGTH + 1) }, undefined)
  assert.equal(parsed.ok, false)
})

test('parseTextBoxBody: rejects empty text', () => {
  assert.equal(parseTextBoxBody({ text: '' }, undefined).ok, false)
  assert.equal(parseTextBoxBody({ text: '   ' }, undefined).ok, false)
})

test('parseTextBoxBody: rejects over-length text', () => {
  const parsed = parseTextBoxBody({ text: 'a'.repeat(TEXT_BOX_MAX_LENGTH + 1) }, undefined)
  assert.equal(parsed.ok, false)
})

test('parseTextBoxBody: clamps percentage fields into 0-100 rather than rejecting out-of-range input', () => {
  const parsed = parseTextBoxBody({ text: 'Hi', xPercent: -10, yPercent: 150, widthPercent: 30, heightPercent: 10 }, undefined)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.data.xPercent, 0)
  // yPercent=150 clamps to 100 first, then the edge clamp pulls it back to 90 so y + height(10)
  // still fits within the page — see the dedicated edge-clamp test below for that behavior alone.
  assert.equal(parsed.data.yPercent, 90)
})

test('parseTextBoxBody: rejects an out-of-range font size', () => {
  assert.equal(parseTextBoxBody({ text: 'Hi', fontSizePx: FONT_SIZE_MIN - 1 }, undefined).ok, false)
  assert.equal(parseTextBoxBody({ text: 'Hi', fontSizePx: FONT_SIZE_MAX + 1 }, undefined).ok, false)
  assert.equal(parseTextBoxBody({ text: 'Hi', fontSizePx: FONT_SIZE_MIN }, undefined).ok, true)
})

test('parseTextBoxBody: rejects a non-hex color', () => {
  assert.equal(parseTextBoxBody({ text: 'Hi', color: 'red' }, undefined).ok, false)
  assert.equal(parseTextBoxBody({ text: 'Hi', color: '#fff' }, undefined).ok, false)
  assert.equal(parseTextBoxBody({ text: 'Hi', color: '#ffffff' }, undefined).ok, true)
})

test('parseTextBoxBody: clamps a box whose position+size would push it past the page edge', () => {
  const parsed = parseTextBoxBody({ text: 'Hi', xPercent: 90, yPercent: 10, widthPercent: 80, heightPercent: 10 }, undefined)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.data.xPercent, 20) // 100 - widthPercent(80)
  assert.equal(parsed.data.widthPercent, 80)
  assert.equal(parsed.data.yPercent, 10) // unaffected — y + height(10) already fits
})

test('parseTextBoxBody: update keeps existing position/style untouched when omitted', () => {
  const existing = { text: 'Old', xPercent: 20, yPercent: 30, widthPercent: 40, heightPercent: 15, fontSizePx: 24, color: '#ff0000', sortOrder: 2 }
  const parsed = parseTextBoxBody({ text: 'New text' }, existing)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.data.xPercent, 20)
  assert.equal(parsed.data.fontSizePx, 24)
  assert.equal(parsed.data.color, '#ff0000')
})
