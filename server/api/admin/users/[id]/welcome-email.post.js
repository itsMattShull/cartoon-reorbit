// server/api/admin/users/[id]/welcome-email.post.js
// Manage Users → ⋮ → Send Welcome Email. Emails the player (at the address Discord gave us when
// they signed in) a mobile-friendly "Welcome to Cartoon ReOrbit" message with the chosen code,
// the site logo at the top, and a tracked "Redeem Your Code" button. The WelcomeEmail row
// records sent/opened; "redeemed" is derived from the player's Claim for that code.
import { defineEventHandler, readBody, createError, getRouterParam, getRequestURL } from 'h3'
import { randomBytes } from 'node:crypto'
import { prisma } from '@/server/prisma'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import {
  getSmtpConfig, sendMail, publicBaseUrl, absoluteLogoUrl, buildWelcomeEmail
} from '@/server/utils/welcomeEmail'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Missing user id' })

  const body = await readBody(event)
  const codeId = typeof body?.codeId === 'string' ? body.codeId : ''
  if (!codeId) throw createError({ statusCode: 400, statusMessage: 'Select a code to send.' })

  if (!getSmtpConfig().configured) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Email is not configured. Set SMTP_USER and SMTP_PASS in the server .env and restart.'
    })
  }

  const target = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true, username: true, discordTag: true, email: true,
      active: true, banned: true, suspendedUntil: true
    }
  })
  if (!target) throw createError({ statusCode: 404, statusMessage: 'User not found' })
  if (!target.email) {
    throw createError({ statusCode: 400, statusMessage: 'This user has no email address on file.' })
  }
  // Never email a banned, suspended or deactivated account. Checked here (not just in the modal)
  // so a stale list or a direct API call can't bypass it.
  if (target.banned) {
    throw createError({ statusCode: 400, statusMessage: 'This account is banned, so no email was sent.' })
  }
  if (target.suspendedUntil && target.suspendedUntil > new Date()) {
    throw createError({ statusCode: 400, statusMessage: 'This account is suspended, so no email was sent.' })
  }
  if (!target.active) {
    throw createError({ statusCode: 400, statusMessage: 'This account is deactivated, so no email was sent.' })
  }

  const code = await prisma.claimCode.findUnique({
    where: { id: codeId },
    select: {
      id: true, code: true, maxClaims: true, expiresAt: true, showInFrontend: true,
      _count: { select: { claims: true } }
    }
  })
  if (!code || !code.showInFrontend) throw createError({ statusCode: 404, statusMessage: 'Code not found' })
  if (code.expiresAt && code.expiresAt <= new Date()) {
    throw createError({ statusCode: 400, statusMessage: 'That code has expired.' })
  }
  if (code._count.claims >= code.maxClaims) {
    throw createError({ statusCode: 400, statusMessage: 'That code has been fully redeemed.' })
  }
  const alreadyClaimed = await prisma.claim.findFirst({
    where: { userId: target.id, codeId: code.id },
    select: { id: true }
  })
  if (alreadyClaimed) {
    throw createError({ statusCode: 400, statusMessage: 'This user has already redeemed that code.' })
  }

  const cfg = await prisma.globalGameConfig.findUnique({
    where: { id: 'singleton' },
    select: { logoPath: true }
  })
  const baseUrl = publicBaseUrl(getRequestURL(event).origin)
  const token = randomBytes(24).toString('hex')

  const record = await prisma.welcomeEmail.create({
    data: {
      userId: target.id,
      codeId: code.id,
      codeText: code.code,
      sentById: me.id,
      token
    }
  })

  const { subject, html, text } = buildWelcomeEmail({
    username: target.username,
    code: code.code,
    logoUrl: absoluteLogoUrl(cfg?.logoPath, baseUrl),
    buttonUrl: `${baseUrl}/api/welcome-email/open/${token}`
  })

  try {
    await sendMail({ to: target.email, subject, html, text })
  } catch (err) {
    // Nothing was delivered, so don't leave a "Sent" row (or a live tracking link) behind.
    await prisma.welcomeEmail.delete({ where: { id: record.id } }).catch(() => {})
    console.error('[welcomeEmail] send failed:', err?.message || err)
    throw createError({
      statusCode: 502,
      statusMessage: 'The email could not be sent. Check the SMTP settings and server logs.'
    })
  }

  await logAdminChange(prisma, {
    userId: me.id,
    area: 'Admin:Users',
    key: 'welcome-email',
    prevValue: null,
    newValue: { code: code.code },
    targetUserId: target.id,
    targetUsername: target.username
  })

  return { ok: true, id: record.id, sentAt: record.sentAt }
})
