// utils/roundUpSlug.js
// Single source of truth for the ReOrbit Round-Up issue slug shape, shared between the admin
// editor (components/newsite/AdminReorbitRoundUp.vue, for the live title→slug preview) and the
// server-side validator (server/utils/roundUp.js, imported via a relative path per this
// codebase's own convention for a root utils/ file needed from inside server/utils/ — see
// server/utils/cmoon.js's own import of utils/cmoonEffectTypes.js for the precedent). A literal
// copy of utils/encyclopediaSlug.js's shape rather than a shared import — same deliberate
// per-feature duplication that file's own header explains for sanitizeEncyclopediaHtml.js, so a
// future change to one feature's slug rules can't accidentally reach the other.

export const SLUG_MAX_LENGTH = 96
export const SLUG_RE = /^[a-z0-9-]{1,96}$/

export function slugify(title) {
  return String(title || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/g, '')
}

export function isValidSlug(value) {
  return typeof value === 'string' && SLUG_RE.test(value)
}
