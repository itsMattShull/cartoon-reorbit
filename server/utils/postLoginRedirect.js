// server/utils/postLoginRedirect.js
// "Where to send the player once Discord sign-in finishes", for links that have to survive the
// login round-trip (today: the welcome email's Redeem button, which is usually opened on a phone
// with no session). The login flow itself always ends at /home and drops the query string, so the
// target is parked in a short-lived cookie and consumed by server/api/auth/discord/callback.get.js.
//
// Never trust the cookie as a URL: it's only honoured if it matches the allowlist below, so it
// can't be turned into an open redirect by someone who can set a cookie.
export const POST_LOGIN_COOKIE = 'post_login_redirect'
export const POST_LOGIN_MAX_AGE = 15 * 60 // seconds — enough for Discord 2FA, short enough to go stale

const ALLOWED = /^\/redeem(\?code=[A-Za-z0-9._~%-]{1,300})?$/

/** The path if it's an allowed post-login destination, else null. */
export function safePostLoginPath(value) {
  return typeof value === 'string' && ALLOWED.test(value) ? value : null
}

export function postLoginCookieOptions() {
  return {
    httpOnly: true,
    // Lax still rides along on the top-level GET navigation back from discord.com.
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: POST_LOGIN_MAX_AGE,
    path: '/'
  }
}
