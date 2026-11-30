// server/utils/roundUp.js
// Validation + parsing for admin-authored ReOrbit Round-Up issues/pages/text boxes — mirrors
// server/utils/encyclopedia.js's shape/convention: pure functions, no DB access. Existence checks
// (slug uniqueness, issue/page ownership) are the calling endpoint's job, since that needs Prisma
// and this module deliberately doesn't.
// Named (and re-exported) with a ROUND_UP_/RoundUp prefix, not the plain slugify/isValidSlug/
// isValidTitle/*_MAX_LENGTH server/utils/encyclopedia.js uses — see utils/roundUpSlug.js's own
// header comment for why a shared generic name here would collide with that module in Nitro's
// server-side auto-import registry.
import { slugifyRoundUp, isValidRoundUpSlug, ROUND_UP_SLUG_MAX_LENGTH } from '../../utils/roundUpSlug.js'
import { SORT_ORDER_MIN, SORT_ORDER_MAX, isValidSortOrder } from './sortOrder.js'

export { slugifyRoundUp, isValidRoundUpSlug, ROUND_UP_SLUG_MAX_LENGTH }

export const ROUND_UP_TITLE_MAX_LENGTH = 120
export const CAPTION_MAX_LENGTH = 300
export const TEXT_BOX_MAX_LENGTH = 500
export const FONT_SIZE_MIN = 8
export const FONT_SIZE_MAX = 72
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/

// Path segments already used as static routes under server/api/reorbit-round-up/ — same shadowing
// hazard RESERVED_SLUGS guards against in server/utils/encyclopedia.js (see that file's own
// comment): a dynamic [slug] route never wins against a static sibling route at the same depth.
const RESERVED_SLUGS = new Set(['issues'])

export function isValidRoundUpTitle(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= ROUND_UP_TITLE_MAX_LENGTH
}

export function isValidIssueDate(value) {
  if (!(value instanceof Date) && typeof value !== 'string') return false
  const d = value instanceof Date ? value : new Date(value)
  return !Number.isNaN(d.getTime())
}

function toNumber(value) {
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim() !== '') return Number(value)
  return NaN
}

function toBoolean(value, fallback) {
  if (value === undefined) return fallback
  return typeof value === 'boolean' ? value : null
}

function clampPercent(value) {
  const n = toNumber(value)
  if (!Number.isFinite(n)) return null
  return Math.min(100, Math.max(0, n))
}

// `existing` is the current row on an update (undefined on create) — same convention as
// parseEntryBody in server/utils/encyclopedia.js. Slug handling is identical for the same reason:
// auto-derived from the title on create when omitted, never silently re-derived from an edited
// title on update (issues can be cross-linked/bookmarked the same way entries are).
export function parseIssueBody(input, existing) {
  const title = input?.title === undefined
    ? (existing ? existing.title : '')
    : (typeof input.title === 'string' ? input.title.trim() : '')

  let slug
  if (input?.slug !== undefined) {
    slug = typeof input.slug === 'string' ? input.slug.trim().toLowerCase() : ''
  } else if (existing) {
    slug = existing.slug
  } else {
    slug = slugifyRoundUp(title)
  }

  const issueDate = input?.issueDate === undefined
    ? (existing ? existing.issueDate : null)
    : (isValidIssueDate(input.issueDate) ? new Date(input.issueDate) : null)

  const active = toBoolean(input?.active, existing ? existing.active : true)

  if (!isValidRoundUpTitle(title)) {
    return { ok: false, message: `Title is required (max ${ROUND_UP_TITLE_MAX_LENGTH} characters)` }
  }
  if (!isValidRoundUpSlug(slug)) {
    return { ok: false, message: 'Slug must be lowercase letters, numbers, and hyphens only (no spaces)' }
  }
  if (RESERVED_SLUGS.has(slug)) {
    return { ok: false, message: `"${slug}" is reserved and can't be used as a slug` }
  }
  if (!issueDate) {
    return { ok: false, message: 'A valid issue date is required' }
  }
  if (active === null) {
    return { ok: false, message: 'Active must be true or false' }
  }

  return { ok: true, data: { title, slug, issueDate, active } }
}

// imagePath is deliberately not handled here — it's only ever set by the dedicated image-upload
// endpoint (server/api/admin/round-up-pages/[id]/image.post.js), same separation
// server/api/admin/encyclopedia-entries/[id]/image.post.js keeps from parseEntryBody.
export function parsePageBody(input, existing) {
  const captionText = input?.captionText === undefined
    ? (existing ? existing.captionText : '')
    : (typeof input.captionText === 'string' ? input.captionText.trim() : '')

  const captionEnabled = toBoolean(input?.captionEnabled, existing ? existing.captionEnabled : false)

  const sortOrder = input?.sortOrder === undefined
    ? (existing ? existing.sortOrder : 0)
    : toNumber(input.sortOrder)

  if (captionText.length > CAPTION_MAX_LENGTH) {
    return { ok: false, message: `Caption must be ${CAPTION_MAX_LENGTH} characters or fewer` }
  }
  if (captionEnabled === null) {
    return { ok: false, message: 'captionEnabled must be true or false' }
  }
  if (!isValidSortOrder(sortOrder)) {
    return { ok: false, message: `Sort order must be a whole number between ${SORT_ORDER_MIN} and ${SORT_ORDER_MAX}` }
  }

  return { ok: true, data: { captionText, captionEnabled, sortOrder } }
}

export function parseTextBoxBody(input, existing) {
  const text = input?.text === undefined
    ? (existing ? existing.text : '')
    : (typeof input.text === 'string' ? input.text.trim() : '')

  const xPercent = input?.xPercent === undefined ? (existing ? existing.xPercent : 10) : clampPercent(input.xPercent)
  const yPercent = input?.yPercent === undefined ? (existing ? existing.yPercent : 10) : clampPercent(input.yPercent)
  const widthPercent = input?.widthPercent === undefined ? (existing ? existing.widthPercent : 30) : clampPercent(input.widthPercent)
  const heightPercent = input?.heightPercent === undefined ? (existing ? existing.heightPercent : 10) : clampPercent(input.heightPercent)

  const fontSizePx = input?.fontSizePx === undefined ? (existing ? existing.fontSizePx : 18) : toNumber(input.fontSizePx)

  const color = input?.color === undefined
    ? (existing ? existing.color : '#ffffff')
    : (typeof input.color === 'string' ? input.color.trim() : '')

  const sortOrder = input?.sortOrder === undefined
    ? (existing ? existing.sortOrder : 0)
    : toNumber(input.sortOrder)

  if (text.length === 0) {
    return { ok: false, message: 'Text box content cannot be empty' }
  }
  if (text.length > TEXT_BOX_MAX_LENGTH) {
    return { ok: false, message: `Text box content must be ${TEXT_BOX_MAX_LENGTH} characters or fewer` }
  }
  if (xPercent == null || yPercent == null || widthPercent == null || heightPercent == null) {
    return { ok: false, message: 'Position and size must be numbers between 0 and 100' }
  }
  if (!Number.isFinite(fontSizePx) || fontSizePx < FONT_SIZE_MIN || fontSizePx > FONT_SIZE_MAX) {
    return { ok: false, message: `Font size must be between ${FONT_SIZE_MIN} and ${FONT_SIZE_MAX}` }
  }
  if (!HEX_COLOR_RE.test(color)) {
    return { ok: false, message: 'Color must be a 6-digit hex value (e.g. #ffffff)' }
  }
  if (!isValidSortOrder(sortOrder)) {
    return { ok: false, message: `Sort order must be a whole number between ${SORT_ORDER_MIN} and ${SORT_ORDER_MAX}` }
  }

  // Each field is independently clamped into 0-100 above, but that alone doesn't stop a box
  // positioned near an edge from extending past it (e.g. xPercent: 90, widthPercent: 80 are both
  // individually valid but push the box to 170% of the page width). The admin editor's own drag
  // logic already keeps x+width/y+height within bounds by construction; this is the same clamp
  // applied server-side so a direct API call can't persist a box that renders off the page.
  const clampedX = Math.min(xPercent, 100 - widthPercent)
  const clampedY = Math.min(yPercent, 100 - heightPercent)

  return {
    ok: true,
    data: { text, xPercent: clampedX, yPercent: clampedY, widthPercent, heightPercent, fontSizePx: Math.trunc(fontSizePx), color, sortOrder }
  }
}
