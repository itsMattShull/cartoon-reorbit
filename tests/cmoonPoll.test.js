import test from 'node:test'
import assert from 'node:assert/strict'

import {
  isCMoonMember, sanitizeNominationText, normalizeNominationKey, isValidNominationText,
  resolveNominationPollPhase, validateNominationWindows, NOMINATION_MAX_LENGTH,
} from '../server/utils/cmoonPoll.js'

test('isCMoonMember only true when the user’s own cMoonId matches the cMoon being viewed', () => {
  assert.equal(isCMoonMember({ cMoonId: 'a' }, 'a'), true)
  assert.equal(isCMoonMember({ cMoonId: 'a' }, 'b'), false)
  assert.equal(isCMoonMember({ cMoonId: null }, 'a'), false)
  assert.equal(isCMoonMember(null, 'a'), false)
  assert.equal(isCMoonMember({ cMoonId: 'a' }, null), false)
})

test('sanitizeNominationText trims, collapses whitespace, and caps length', () => {
  assert.equal(sanitizeNominationText('  SpongeBob   SquarePants  '), 'SpongeBob SquarePants')
  assert.equal(sanitizeNominationText(''), '')
  assert.equal(sanitizeNominationText(null), '')
  assert.equal(sanitizeNominationText('a'.repeat(200)).length, NOMINATION_MAX_LENGTH)
})

test('normalizeNominationKey merges case/whitespace variants into the same key', () => {
  assert.equal(normalizeNominationKey('SpongeBob'), normalizeNominationKey('  spongebob  '))
  assert.equal(normalizeNominationKey('SpongeBob'), normalizeNominationKey('SPONGEBOB'))
  assert.notEqual(normalizeNominationKey('SpongeBob'), normalizeNominationKey('Dexter'))
})

test('isValidNominationText rejects empty/whitespace-only text', () => {
  assert.equal(isValidNominationText('SpongeBob'), true)
  assert.equal(isValidNominationText(''), false)
  assert.equal(isValidNominationText('   '), false)
})

test('resolveNominationPollPhase walks through not_configured → not_started → nominating → voting_pending → voting → ended', () => {
  const now = Date.now()
  const HOUR = 60 * 60 * 1000

  assert.equal(resolveNominationPollPhase({}), 'not_configured')
  assert.equal(resolveNominationPollPhase({
    submissionOpensAt: new Date(now),
  }), 'not_configured')

  const windows = {
    submissionOpensAt: new Date(now),
    submissionClosesAt: new Date(now + HOUR),
    votingOpensAt: new Date(now + 2 * HOUR),
    votingClosesAt: new Date(now + 3 * HOUR),
  }
  assert.equal(resolveNominationPollPhase(windows, new Date(now - 1)), 'not_started')
  assert.equal(resolveNominationPollPhase(windows, new Date(now + HOUR / 2)), 'nominating')
  assert.equal(resolveNominationPollPhase(windows, new Date(now + HOUR + 1)), 'voting_pending')
  assert.equal(resolveNominationPollPhase(windows, new Date(now + 2.5 * HOUR)), 'voting')
  assert.equal(resolveNominationPollPhase(windows, new Date(now + 3 * HOUR + 1)), 'ended')

  // Boundary instants belong to the phase that is STARTING, not the one ending (half-open
  // intervals) — the exact moment submissionOpensAt ticks over is already 'nominating'.
  assert.equal(resolveNominationPollPhase(windows, new Date(now)), 'nominating')
  assert.equal(resolveNominationPollPhase(windows, new Date(now + HOUR)), 'voting_pending')
})

test('validateNominationWindows requires all four valid dates, strictly ordered and non-overlapping', () => {
  const now = Date.now()
  const HOUR = 60 * 60 * 1000
  const valid = {
    submissionOpensAt: new Date(now),
    submissionClosesAt: new Date(now + HOUR),
    votingOpensAt: new Date(now + HOUR),
    votingClosesAt: new Date(now + 2 * HOUR),
  }
  assert.equal(validateNominationWindows(valid).ok, true)

  assert.equal(validateNominationWindows({ ...valid, submissionOpensAt: new Date('not a date') }).ok, false)
  assert.equal(validateNominationWindows({ ...valid, submissionClosesAt: valid.submissionOpensAt }).ok, false)
  assert.equal(validateNominationWindows({ ...valid, votingOpensAt: new Date(valid.submissionClosesAt.getTime() - 1) }).ok, false)
  assert.equal(validateNominationWindows({ ...valid, votingClosesAt: valid.votingOpensAt }).ok, false)
})
