// server/utils/devSignupGate.js
//
// On dev.cartoonreorbit.com only Discord usernames on the DevSignupAllowlist table (managed in
// the admin console: Users & Moderation -> Dev Sign-up Allowlist) may create an account. Accounts
// that already exist keep signing in, and every other host is unrestricted.
import { getRequestHeader } from 'h3'

export const DEV_SIGNUP_HOST = 'dev.cartoonreorbit.com'

// Discord usernames: letters, digits, "_" and ".", 2-32 characters, case-insensitive.
const USERNAME = /^[a-z0-9_.]{2,32}$/

/** Lowercased username without a leading "@", or null if it can't be a Discord username. */
export function normalizeDiscordUsername(value) {
  if (typeof value !== 'string') return null
  const name = value.trim().replace(/^@/, '').toLowerCase()
  return USERNAME.test(name) ? name : null
}

/** Bare lowercase hostname of a Host header or URL ("https://X:443/y" -> "x"), or ''. */
function hostnameOf(value) {
  const first = String(value || '').split(',')[0].trim()
  if (!first) return ''
  try {
    return new URL(first.includes('://') ? first : `http://${first}`).hostname.toLowerCase().replace(/\.$/, '')
  } catch {
    return ''
  }
}

/**
 * Whether sign-ups are restricted for this request. ANY of the signals naming the dev host turns
 * the gate on: the configured Discord redirect URI (which a visitor can't change, and which still
 * works if a reverse proxy rewrites Host) and the request's own host headers. So a forged header
 * can only add the restriction, never remove it from the dev server.
 */
export function isDevSignupRestricted(event) {
  const config = useRuntimeConfig(event)
  return [
    config.discord?.redirectUri,
    getRequestHeader(event, 'host'),
    getRequestHeader(event, 'x-forwarded-host')
  ].some(v => hostnameOf(v) === DEV_SIGNUP_HOST)
}

export async function isUsernameAllowlisted(db, discordUsername) {
  const name = normalizeDiscordUsername(discordUsername)
  if (!name) return false
  const row = await db.devSignupAllowlist.findUnique({
    where: { discordUsername: name },
    select: { id: true }
  })
  return Boolean(row)
}
