// server/api/email/unsubscribe/[token].post.js
// Opts the player out of every automated email (User.emailOptOut). Used by the confirmation page's
// button and by mail clients' one-click "List-Unsubscribe-Post" button.
import { defineEventHandler, getRouterParam, setResponseHeader, createError } from 'h3'
import { prisma } from '../../../prisma.js'
import { EMAIL_TOKEN_RE } from '../../../utils/emailCampaignRules.js'
import { unsubscribePage } from '../../../utils/unsubscribePage.js'

export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Content-Type', 'text/html; charset=utf-8')
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const token = getRouterParam(event, 'token') || ''
  const row = EMAIL_TOKEN_RE.test(token)
    ? await prisma.automatedEmail.findUnique({ where: { token }, select: { userId: true } })
    : null
  if (!row) throw createError({ statusCode: 404, statusMessage: 'This unsubscribe link is not valid.' })
  await prisma.user.update({ where: { id: row.userId }, data: { emailOptOut: true } })
  return unsubscribePage('done', token)
})
