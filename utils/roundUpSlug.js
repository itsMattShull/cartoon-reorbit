// utils/roundUpSlug.js
// Single source of truth for the ReOrbit Round-Up issue slug shape, shared between the admin
// editor (components/newsite/AdminReorbitRoundUp.vue, for the live title→slug preview) and the
// server-side validator (server/utils/roundUp.js, imported via a relative path per this
// codebase's own convention for a root utils/ file needed from inside server/utils/ — see
// server/utils/cmoon.js's own import of utils/cmoonEffectTypes.js for the precedent). A literal
// copy of utils/encyclopediaSlug.js's shape rather than a shared import — same deliberate
// per-feature duplication that file's own header explains for sanitizeEncyclopediaHtml.js, so a
// future change to one feature's slug rules can't accidentally reach the other.
//
// Exported names are feature-prefixed (ROUND_UP_*/*RoundUpSlug), unlike encyclopediaSlug.js's
// plain slugify/isValidSlug — Nuxt auto-imports every export from top-level utils/*.js files
// globally, and identically-named exports across two such files collide in that registry (Nuxt
// silently picks one file's version for any unqualified use of the name, logging a "Duplicated
// imports" warning at dev/build time). Both call sites here use an explicit import either way, so
// the collision was cosmetic today, but the plain names risk a real bug the day some other file
// starts relying on the auto-imported version.

export const ROUND_UP_SLUG_MAX_LENGTH = 96
const ROUND_UP_SLUG_RE = /^[a-z0-9-]{1,96}$/

export function slugifyRoundUp(title) {
  return String(title || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, ROUND_UP_SLUG_MAX_LENGTH)
    .replace(/-+$/g, '')
}

export function isValidRoundUpSlug(value) {
  return typeof value === 'string' && ROUND_UP_SLUG_RE.test(value)
}
