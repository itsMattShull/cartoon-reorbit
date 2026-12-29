// server/utils/cmoonPrestigeAppearance.js
//
// Pure, DB-free resolution/validation for the admin-editable "epic" prestige-cMoon appearance —
// see GlobalGameConfig.cMoonPrestigeGradientColors's own schema comment. Takes an
// already-loaded GlobalGameConfig row (the caller's own Prisma query) and returns a plain
// decision — no I/O, matching cmoonEnemyMap.js's own precedent for keeping selection/validation
// math testable in isolation.
//
// Deliberately NOT importing isValidHexColor from cmoon.js here, even though the check is
// identical (see HEX_COLOR_RE there) — cmoon.js transitively pulls in queues.js's BullMQ/Redis
// connections, Discord, and cron aggregation, which breaks this file's own "pure, DB-free"
// contract (and, in a test/sandbox process with no reachable Redis, leaves dangling reconnect
// timers that keep the process from ever exiting).
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/
function isValidHexColor(value) {
  return typeof value === 'string' && HEX_COLOR_RE.test(value)
}

// The "epic" prestige-cMoon look's original, hardcoded colors/values — see
// GlobalGameConfig.cMoonPrestigeGradientColors's own schema comment. Exported so the admin UI
// can show these as the current values on a fresh install (before any admin ever saves this
// screen) and offer a "reset to default" action without hand-duplicating them client-side.
export const DEFAULT_CMOON_PRESTIGE_GRADIENT_COLORS = ['#ff5ec0', '#ffd75e', '#4fd6ff', '#8a5cf6']
export const DEFAULT_CMOON_PRESTIGE_ACCENT_COLOR = '#ffd75e'
export const DEFAULT_CMOON_PRESTIGE_GLOW_BLUR_PX = 3
export const DEFAULT_CMOON_PRESTIGE_GLOW_OPACITY = 0.85
const CMOON_PRESTIGE_GRADIENT_COLORS_MIN = 2
const CMOON_PRESTIGE_GRADIENT_COLORS_MAX = 6

// Single source of truth for turning a (possibly partially-configured, possibly entirely
// null/legacy) GlobalGameConfig row into the concrete appearance every consumer actually
// renders — both server/api/cmoons.get.js (CMoonNav.vue's orbit ring) and
// server/api/cmoon/[id].get.js (CMoonPage.vue's shimmer badge) call this rather than each
// re-implementing their own JSON-parse-and-fall-back logic, so the two surfaces can never drift
// out of sync with each other. A malformed/corrupted stored JSON string (hand-edited row, a
// future migration gone wrong) falls back to the default array rather than throwing — this is a
// purely cosmetic feature, never worth a 500 on every cMoon page load.
export function resolveCMoonPrestigeAppearance(config) {
  let gradientColors = DEFAULT_CMOON_PRESTIGE_GRADIENT_COLORS
  if (config?.cMoonPrestigeGradientColors) {
    try {
      const parsed = JSON.parse(config.cMoonPrestigeGradientColors)
      if (Array.isArray(parsed) && parsed.length >= CMOON_PRESTIGE_GRADIENT_COLORS_MIN && parsed.every(isValidHexColor)) {
        gradientColors = parsed
      }
    } catch { /* fall through to the default above */ }
  }
  const accentColor = isValidHexColor(config?.cMoonPrestigeAccentColor) ? config.cMoonPrestigeAccentColor : DEFAULT_CMOON_PRESTIGE_ACCENT_COLOR
  const glowBlurPx = Number.isInteger(config?.cMoonPrestigeGlowBlurPx) && config.cMoonPrestigeGlowBlurPx >= 0
    ? config.cMoonPrestigeGlowBlurPx
    : DEFAULT_CMOON_PRESTIGE_GLOW_BLUR_PX
  const glowOpacity = typeof config?.cMoonPrestigeGlowOpacity === 'number' && config.cMoonPrestigeGlowOpacity >= 0 && config.cMoonPrestigeGlowOpacity <= 1
    ? config.cMoonPrestigeGlowOpacity
    : DEFAULT_CMOON_PRESTIGE_GLOW_OPACITY
  return { gradientColors, accentColor, glowBlurPx, glowOpacity }
}

// Validates an admin-submitted gradient-colors array before it's stored (as JSON) on
// GlobalGameConfig.cMoonPrestigeGradientColors — see cmoon-settings.post.js, the only writer.
// Returns the JSON string to store, or null to reset to the default (an empty/omitted array).
export function parseCMoonPrestigeGradientColors(value) {
  if (value === null || (Array.isArray(value) && value.length === 0)) return { ok: true, data: null }
  if (!Array.isArray(value)) return { ok: false, message: 'Gradient colors must be a list of hex colors' }
  if (value.length < CMOON_PRESTIGE_GRADIENT_COLORS_MIN || value.length > CMOON_PRESTIGE_GRADIENT_COLORS_MAX) {
    return { ok: false, message: `Gradient needs between ${CMOON_PRESTIGE_GRADIENT_COLORS_MIN} and ${CMOON_PRESTIGE_GRADIENT_COLORS_MAX} colors` }
  }
  if (!value.every(isValidHexColor)) return { ok: false, message: 'Every gradient color must be a hex value like #3366ff' }
  return { ok: true, data: JSON.stringify(value) }
}
