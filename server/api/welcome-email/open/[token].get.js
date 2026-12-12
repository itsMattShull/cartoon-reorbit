// server/api/welcome-email/open/[token].get.js
// Target of the welcome email's "Redeem Your Code" button. Public on purpose (the link is opened
// from a mail client, not a signed-in session): the unguessable token is the only thing it
// accepts. It stamps the email as opened the first time, then sends the player to /redeem with
// the code filled in. An unknown or malformed token just lands on a plain /redeem.
//
// A player with no session (typically opening the email on their phone) is sent through Discord
// sign-in first, with /redeem?code=… parked in a cookie so the OAuth callback brings them back
// to it instead of dropping them on /home with the code lost.
import { defineEventHandler, getRouterParam, sendRedirect, setResponseHeader, setCookie } from 'h3'
import { prisma } from '@/server/prisma'
import { POST_LOGIN_COOKIE, postLoginCookieOptions, safePostLoginPath } from '@/server/utils/postLoginRedirect'

export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const token = getRouterParam(event, 'token') || ''

  let target = '/redeem'
  if (/^[a-f0-9]{48}$/.test(token)) {
    try {
      const row = await prisma.welcomeEmail.findUnique({
        where: { token },
        select: { id: true, codeText: true }
      })
      if (row) {
        // HEAD requests (link previews / some scanners) shouldn't count as a person opening it.
        if (event.method === 'GET') {
          await prisma.welcomeEmail.updateMany({
            where: { id: row.id, openedAt: null },
            data: { openedAt: new Date() }
          })
        }
        target = `/redeem?code=${encodeURIComponent(row.codeText)}`
      }
    } catch (err) {
      console.error('[welcomeEmail] open tracking failed:', err?.message || err)
    }
  }
  if (!event.context.userId) {
    const dest = safePostLoginPath(target)
    if (dest) setCookie(event, POST_LOGIN_COOKIE, dest, postLoginCookieOptions())
    return sendRedirect(event, '/api/auth/discord', 302)
  }
  return sendRedirect(event, target, 302)
})
