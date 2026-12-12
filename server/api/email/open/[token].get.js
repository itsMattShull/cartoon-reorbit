// server/api/email/open/[token].get.js
// Target of every button in the automated emails. Public on purpose (it's opened from a mail client,
// not a signed-in session): the unguessable token is the only thing it accepts.
//
//   (no query)   the "Redeem" button: stamps the email as opened (first time only), then sends the
//                player to /redeem with their one-off code filled in. A player with no session
//                (typically opening the email on their phone) is sent through Discord sign-in
//                first, with /redeem?code=… parked in a cookie so the OAuth callback brings them
//                back to it instead of dropping them on /home with the code lost.
//   ?go=discord  the "Join our Discord" button: stamps opened + discordClickedAt, then redirects
//                to the server invite.
//
// An unknown or malformed token just lands on a plain /redeem (or the invite) and records nothing.
import { defineEventHandler, getRouterParam, getQuery, sendRedirect, setResponseHeader, setCookie } from 'h3'
import { prisma } from '../../../prisma.js'
import { EMAIL_TOKEN_RE } from '../../../utils/emailCampaignRules.js'
import { POST_LOGIN_COOKIE, postLoginCookieOptions, safePostLoginPath } from '../../../utils/postLoginRedirect.js'

export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const token = getRouterParam(event, 'token') || ''
  const goDiscord = getQuery(event).go === 'discord'

  let code = ''
  if (EMAIL_TOKEN_RE.test(token)) {
    try {
      const row = await prisma.automatedEmail.findUnique({ where: { token }, select: { id: true, codeText: true } })
      if (row) {
        code = row.codeText
        // HEAD requests (link previews / some scanners) shouldn't count as a person opening it.
        if (event.method === 'GET') {
          const now = new Date()
          await prisma.automatedEmail.updateMany({ where: { id: row.id, openedAt: null }, data: { openedAt: now } })
          if (goDiscord) {
            await prisma.automatedEmail.updateMany({ where: { id: row.id, discordClickedAt: null }, data: { discordClickedAt: now } })
          }
        }
      }
    } catch (err) {
      console.error('[email] open tracking failed:', err?.message || err)
    }
  }

  if (goDiscord) return sendRedirect(event, (process.env.DISCORD_INVITE || '').trim() || '/join-discord', 302)

  const target = code ? `/redeem?code=${encodeURIComponent(code)}` : '/redeem'
  if (!event.context.userId) {
    const dest = safePostLoginPath(target)
    if (dest) setCookie(event, POST_LOGIN_COOKIE, dest, postLoginCookieOptions())
    return sendRedirect(event, '/api/auth/discord', 302)
  }
  return sendRedirect(event, target, 302)
})
