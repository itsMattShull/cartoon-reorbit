// server/api/admin/email-campaigns/[type]/test.post.js
// "Send me a test" / "Send a test to a player": emails a sample of this campaign (using its saved
// settings) to the calling admin's own address, or to the player in body.targetUserId. Mints no code and records nothing, so it never touches the stats.
import { defineEventHandler, getRouterParam, getRequestURL, readBody, createError } from 'h3'
import { prisma } from '../../../../prisma.js'
import { requireAdmin, assertSameOrigin } from '../../../../utils/requireAdmin.js'
import { getSmtpConfig } from '../../../../utils/mailer.js'
import { EMAIL_CAMPAIGN_TYPES } from '../../../../utils/emailCampaignRules.js'
import { getCampaigns, sendTestEmail, emailBlockReason } from '../../../../utils/emailCampaigns.js'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const type = getRouterParam(event, 'type')
  if (!EMAIL_CAMPAIGN_TYPES.includes(type)) throw createError({ statusCode: 404, statusMessage: 'Unknown email type.' })
  if (!getSmtpConfig().configured) {
    throw createError({ statusCode: 503, statusMessage: 'Email is not configured. Set SMTP_USER and SMTP_PASS in the server .env and restart.' })
  }

  const body = await readBody(event).catch(() => null)
  const targetUserId = typeof body?.targetUserId === 'string' ? body.targetUserId.trim() : ''
  let to, username
  if (targetUserId) {
    const target = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: { username: true, email: true, active: true, banned: true, suspendedUntil: true, emailOptOut: true }
    })
    const why = emailBlockReason(target)
    if (why) throw createError({ statusCode: why === 'That player was not found.' ? 404 : 400, statusMessage: why })
    to = target.email; username = target.username || undefined
  } else {
    const admin = await prisma.user.findUnique({ where: { id: me.id }, select: { email: true, username: true } })
    if (!admin?.email) throw createError({ statusCode: 400, statusMessage: 'Your account has no email address on file to send the test to.' })
    to = admin.email; username = admin.username || undefined
  }

  const campaign = (await getCampaigns(prisma))[type]
  try {
    await sendTestEmail(prisma, type, campaign, to, getRequestURL(event).origin, { username })
  } catch (err) {
    console.error('[emailCampaigns] test send failed:', err?.message || err)
    throw createError({ statusCode: 502, statusMessage: 'The test email could not be sent. Check the SMTP settings and server logs.' })
  }
  return { ok: true, sentTo: targetUserId ? username || 'the player' : 'you' }
})
