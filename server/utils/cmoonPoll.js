// server/utils/cmoonPoll.js
// Pure helpers for cMoon polls (both the original STANDARD admin-preset-options kind and the
// newer NOMINATION kind, where members submit the options themselves). No DB access here — the
// calling endpoints own existence/ownership checks, same convention as server/utils/roundUp.js.

export const NOMINATION_MAX_LENGTH = 120

// Deliberately only a membership check (no active/banned check) — callers that need those check
// them separately via the same `me` row they already fetched for other reasons (mirrors
// poll-vote.post.js's own existing `me.banned`/`me.active` check, which this doesn't duplicate).
export function isCMoonMember(user, cMoonId) {
  return !!user && !!cMoonId && user.cMoonId === cMoonId
}

export function sanitizeNominationText(text) {
  return typeof text === 'string' ? text.trim().replace(/\s+/g, ' ').slice(0, NOMINATION_MAX_LENGTH) : ''
}

// Case-insensitive, whitespace-collapsed key used to merge two members' nominations of "the same"
// cartoon character into one CMoonPollOption rather than creating near-duplicate options.
export function normalizeNominationKey(text) {
  return sanitizeNominationText(text).toLowerCase()
}

export function isValidNominationText(text) {
  return sanitizeNominationText(text).length > 0
}

// A NOMINATION poll's phase is derived live from its four admin-set windows compared to `now`,
// rather than stored as its own column — nothing needs a cron to advance it, and it can never go
// stale relative to the timestamps that actually define it. Returns:
//   'not_configured' — the admin created a NOMINATION poll but hasn't set all four windows yet
//   'not_started'     — windows are set, but the nomination window hasn't opened yet
//   'nominating'      — the nomination window is open
//   'voting_pending'  — nominations closed, voting hasn't opened yet
//   'voting'          — the voting window is open
//   'ended'           — the voting window has closed
// STANDARD polls don't use this — they stay simply "open" until an admin replaces/deletes them,
// exactly like before this feature.
export function resolveNominationPollPhase(poll, now = new Date()) {
  const opensAt = poll?.submissionOpensAt
  const closesAt = poll?.submissionClosesAt
  const votingOpensAt = poll?.votingOpensAt
  const votingClosesAt = poll?.votingClosesAt
  if (!opensAt || !closesAt || !votingOpensAt || !votingClosesAt) return 'not_configured'

  const t = now.getTime()
  if (t < new Date(opensAt).getTime()) return 'not_started'
  if (t < new Date(closesAt).getTime()) return 'nominating'
  if (t < new Date(votingOpensAt).getTime()) return 'voting_pending'
  if (t < new Date(votingClosesAt).getTime()) return 'voting'
  return 'ended'
}

// Validates the four windows an admin sets for a NOMINATION poll. All four are required together
// (a NOMINATION poll with only some windows set would be stuck in 'not_configured' forever) and
// must be strictly ordered: nominations close before (or exactly when) voting opens, so the two
// windows never overlap — resolveNominationPollPhase assumes that ordering.
export function validateNominationWindows({ submissionOpensAt, submissionClosesAt, votingOpensAt, votingClosesAt }) {
  const dates = { submissionOpensAt, submissionClosesAt, votingOpensAt, votingClosesAt }
  for (const [key, value] of Object.entries(dates)) {
    if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
      return { ok: false, message: `${key} must be a valid date/time` }
    }
  }
  if (submissionOpensAt.getTime() >= submissionClosesAt.getTime()) {
    return { ok: false, message: 'The nomination window must open before it closes' }
  }
  if (submissionClosesAt.getTime() > votingOpensAt.getTime()) {
    return { ok: false, message: 'Voting must open on or after the nomination window closes' }
  }
  if (votingOpensAt.getTime() >= votingClosesAt.getTime()) {
    return { ok: false, message: 'The voting window must open before it closes' }
  }
  return { ok: true }
}
