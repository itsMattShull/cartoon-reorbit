// utils/cmoonPrestigeAppearance.js
// Turns the resolved { gradientColors, accentColor, glowBlurPx, glowOpacity } appearance (see
// resolveCMoonPrestigeAppearance in server/utils/cmoon.js) into CSS custom properties, so
// CMoonNav.vue's orbit ring and CMoonPage.vue's shimmer badge can both read the SAME
// admin-configured "epic" look via var(--cmoon-prestige-*) in their own scoped CSS, rather than
// each re-deriving it from the raw appearance object independently.
import { hexToRgba } from './cmoonColor.js'

// Deliberately NOT importing these from server/utils/cmoon.js's own DEFAULT_CMOON_PRESTIGE_*
// constants — that file pulls in Prisma and other server-only deps, which would bloat (or break)
// the client bundle just to share four literals. Same "duplicate the tiny constant, don't import
// the server module" call as HEX_COLOR_RE in server/utils/cmoonEnemyMap.js.
export const FALLBACK_COLORS = ['#ff5ec0', '#ffd75e', '#4fd6ff', '#8a5cf6']
export const FALLBACK_ACCENT = '#ffd75e'
export const FALLBACK_BLUR_PX = 3
export const FALLBACK_OPACITY = 0.85

export function cMoonPrestigeAppearanceStyle(appearance) {
  const colors = Array.isArray(appearance?.gradientColors) && appearance.gradientColors.length
    ? appearance.gradientColors
    : FALLBACK_COLORS
  const accent = appearance?.accentColor || FALLBACK_ACCENT
  const lastColor = colors[colors.length - 1]
  return {
    // Closes the loop back to the first color, matching a conic/linear gradient's own
    // "first and last stop the same color" look this treatment originally shipped with.
    '--cmoon-prestige-colors': [...colors, colors[0]].join(', '),
    '--cmoon-prestige-accent': accent,
    '--cmoon-prestige-accent-glow': hexToRgba(accent, 0.9),
    '--cmoon-prestige-blur': `${Number.isFinite(appearance?.glowBlurPx) ? appearance.glowBlurPx : 3}px`,
    '--cmoon-prestige-opacity': Number.isFinite(appearance?.glowOpacity) ? appearance.glowOpacity : 0.85,
    // The shimmer badge's own box-shadow tint — originally a hardcoded purple (the gradient's own
    // last stop at the time), so it's derived from the gradient's last color rather than needing
    // its own separate admin field.
    '--cmoon-prestige-shadow': hexToRgba(lastColor, 0.6),
  }
}
