// server/utils/cmoonElement.js
// Validation for the admin-authored side of the cMoon Element typing system — CMoonElement and
// CMoonElementMatchup rows (see prisma/schema.prisma's own comments on both models for the full
// mechanics: an element is inert on its own; matchup rows are what give it a weak-to/strong-
// against relationship to another element, each with its own admin-editable percent).
//
// Pure functions, no DB access — same "what an admin is allowed to save" scope as
// server/utils/cmoonEnemy.js, which this file otherwise mirrors in shape/convention. The actual
// damage-roll math that CONSUMES these rows lives in server/utils/cmoonEnemyBattle.js's
// resolveElementalMultiplierPercent, not here.

import { SORT_ORDER_MIN, SORT_ORDER_MAX, isValidSortOrder } from './sortOrder.js'

export const ELEMENT_NAME_MAX_LENGTH = 40

// Percent of normal damage a matchup row applies — 1-500, same range CMoonSpecialAttack.
// reflectPercent already uses (see that column's own schema comment for why up to 500, not just
// 100, is deliberate: a strong type advantage should be able to punish harder than a plain hit,
// not just cancel one out).
export const ELEMENT_MATCHUP_VALUE_MIN = 1
export const ELEMENT_MATCHUP_VALUE_MAX = 500

export const ELEMENT_MATCHUP_KINDS = ['WEAK_TO', 'STRONG_AGAINST']

// Same not-quiet-coercion stance as cmoonEnemy.js's own toNumber — NaN rather than 0 for
// null/''/false, so every isValid*() below actually rejects nonsense instead of silently passing.
function toNumber(value) {
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim() !== '') return Number(value)
  return NaN
}

function toBoolean(value, fallback) {
  if (value === undefined) return fallback
  return typeof value === 'boolean' ? value : null
}

export function isValidElementName(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= ELEMENT_NAME_MAX_LENGTH
}

// Plain #rgb or #rrggbb hex — same shape every other admin-picked-color field in this codebase
// (CMoon.color, CZoneEffect colors) already expects from its <input type="color"> on the client.
const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/
export function isValidElementColor(value) {
  return typeof value === 'string' && HEX_COLOR_RE.test(value.trim())
}

export function isValidElementMatchupValue(value) {
  return Number.isInteger(value) && value >= ELEMENT_MATCHUP_VALUE_MIN && value <= ELEMENT_MATCHUP_VALUE_MAX
}

export function isValidElementMatchupKind(value) {
  return ELEMENT_MATCHUP_KINDS.includes(value)
}

// Shared by the element create/update endpoints — same `existing`-means-"leave unchanged on
// omit" convention as cmoonEnemy.js's parseSpecialAttackBody/parseFactionBody.
export function parseElementBody(body, existing) {
  const name = body?.name === undefined
    ? (existing ? existing.name : '')
    : (typeof body.name === 'string' ? body.name.trim() : '')

  const color = body?.color === undefined
    ? (existing ? existing.color : '')
    : (typeof body.color === 'string' ? body.color.trim() : '')

  const playerChoice = toBoolean(body?.playerChoice, existing ? !!existing.playerChoice : false)

  const sortOrder = body?.sortOrder === undefined
    ? (existing ? existing.sortOrder : 0)
    : toNumber(body.sortOrder)

  if (!isValidElementName(name)) {
    return { ok: false, message: `Name is required (max ${ELEMENT_NAME_MAX_LENGTH} characters)` }
  }
  if (!isValidElementColor(color)) {
    return { ok: false, message: 'Color must be a hex value like #e67e22' }
  }
  if (playerChoice === null) {
    return { ok: false, message: 'playerChoice must be true or false' }
  }
  if (!isValidSortOrder(sortOrder)) {
    return { ok: false, message: `Sort order must be a whole number between ${SORT_ORDER_MIN} and ${SORT_ORDER_MAX}` }
  }

  return { ok: true, data: { name, color, playerChoice, sortOrder } }
}

// Shared by the "add one matchup row" admin endpoint — no `existing`/update variant, since
// matchups are add-one/remove-one leaf rows (same shape as CMoonEnemyMemberSpecialAttack's own
// admin endpoints), never edited in place.
export function parseElementMatchupBody(body) {
  const otherElementId = typeof body?.otherElementId === 'string' ? body.otherElementId.trim() : ''
  const kind = typeof body?.kind === 'string' ? body.kind.trim() : ''
  const value = toNumber(body?.value)

  if (!otherElementId) {
    return { ok: false, message: 'otherElementId is required' }
  }
  if (!isValidElementMatchupKind(kind)) {
    return { ok: false, message: `kind must be one of ${ELEMENT_MATCHUP_KINDS.join(', ')}` }
  }
  if (!isValidElementMatchupValue(value)) {
    return { ok: false, message: `Value must be a whole number between ${ELEMENT_MATCHUP_VALUE_MIN} and ${ELEMENT_MATCHUP_VALUE_MAX}` }
  }

  return { ok: true, data: { otherElementId, kind, value } }
}
