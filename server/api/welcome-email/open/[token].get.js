// server/api/welcome-email/open/[token].get.js
// Target of the welcome email's "Redeem Your Code" button. Public on purpose (the link is opened
// from a mail client, not a signed-in session): the unguessable token is the only thing it
// accepts. It stamps the email as opened the first time, then sends the player to /redeem with
// the code filled in. An unknown or malformed token just lands on a plain /redeem.
import { defineEventHandler, getRouterParam, sendRedirect, setResponseHeader } from 'h3'
import { prisma } from '@/server/prisma'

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
  return sendRedirect(event, target, 302)
})
