// server/utils/cmoonQuickChat.js
//
// Admin-configurable canned "quick chat" lines (CMoonQuickChatMessage) a player can fire off in a
// raid lobby or live battle — e.g. "I need heals!" — without a free-text box to moderate. Kept
// deliberately short (see QUICK_CHAT_TEXT_MAX_LENGTH) since this is meant to render as a one-line
// button AND a one-line fading bubble on the battle screen without ever wrapping or pushing the
// page's height around — a long admin-entered line would defeat that on a phone-width screen.
import { SORT_ORDER_MIN, SORT_ORDER_MAX, isValidSortOrder } from './sortOrder.js'

export const QUICK_CHAT_TEXT_MAX_LENGTH = 40

export function isValidQuickChatText(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= QUICK_CHAT_TEXT_MAX_LENGTH
}

function toNumber(value) {
  const n = Number(value)
  return Number.isFinite(n) ? Math.trunc(n) : NaN
}

// Same create/update body shape as parseTauntBody in cmoonEnemy.js — `existing` present means
// "update" (any field the caller omits keeps its current value), absent means "create" (an
// omitted field falls back to a sane default).
//
// `cMoonIds` is handled separately from the returned `data` (it's a join-table replace, not a
// scalar column) — see parseQuickChatCMoonIds below. The caller decides whether an omitted
// `body.cMoonIds` means "leave the current assignment alone" (PUT) or "unrestricted" (POST), same
// "undefined means no opinion" shape as every other field here.
export function parseQuickChatMessageBody(body, existing) {
  const text = body?.text === undefined
    ? (existing ? existing.text : '')
    : (typeof body.text === 'string' ? body.text.trim() : '')
  const sortOrder = body?.sortOrder === undefined
    ? (existing ? existing.sortOrder : 0)
    : toNumber(body.sortOrder)
  const captainOnly = body?.captainOnly === undefined
    ? (existing ? !!existing.captainOnly : false)
    : !!body.captainOnly

  if (!isValidQuickChatText(text)) {
    return { ok: false, message: `Text is required (max ${QUICK_CHAT_TEXT_MAX_LENGTH} characters)` }
  }
  if (!isValidSortOrder(sortOrder)) {
    return { ok: false, message: `Sort order must be a whole number between ${SORT_ORDER_MIN} and ${SORT_ORDER_MAX}` }
  }

  return { ok: true, data: { text, sortOrder, captainOnly } }
}

// Max cMoons a single quick-chat message can be restricted to — generous (there are far fewer
// cMoons than this on the live site), just a sanity ceiling against a malformed/abusive body.
export const QUICK_CHAT_MAX_CMOONS = 100

// Dedup + shape-check only — whether each id actually names a real CMoon is a DB existence check
// the endpoint itself runs (same split as cmoon-dispersal-offers.post.js's own cMoonIds handling),
// since this file has no DB access of its own.
export function parseQuickChatCMoonIds(rawCMoonIds) {
  if (!Array.isArray(rawCMoonIds)) return { ok: false, message: 'cMoonIds must be an array' }
  const cMoonIds = [...new Set(rawCMoonIds.filter(x => typeof x === 'string' && x.length > 0))]
  if (cMoonIds.length > QUICK_CHAT_MAX_CMOONS) {
    return { ok: false, message: `At most ${QUICK_CHAT_MAX_CMOONS} cMoons per message` }
  }
  return { ok: true, cMoonIds }
}

// Per-player rate limit (see CMoonQuickChatMessage's own schema comment on why this needs
// server-side enforcement, not just a disabled button) — 2 seconds between sends, same player,
// regardless of which raid/message. A plain Map rather than Redis: this is cosmetic chat-spam
// protection, not game state, so losing it on a process restart (same "fine to lose, not worth a
// Redis round trip for" stance cmoonRaidRedisState.js's own header comment takes for ephemeral
// per-round locks) is an acceptable cost. Exported as a factory so each socket registration module
// (and each test) gets its own isolated map rather than a shared module-level singleton.
export const QUICK_CHAT_COOLDOWN_MS = 2000

export function createQuickChatCooldownTracker() {
  const lastSentAt = new Map()
  return {
    // Returns true and records `now` if the caller may send; returns false (no mutation) if
    // they're still within the cooldown window.
    tryConsume(userId, now = Date.now()) {
      const last = lastSentAt.get(userId)
      if (last !== undefined && now - last < QUICK_CHAT_COOLDOWN_MS) return false
      lastSentAt.set(userId, now)
      return true
    },
  }
}
