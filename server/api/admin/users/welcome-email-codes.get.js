// server/api/admin/users/welcome-email-codes.get.js
// Codes the admin can attach to a welcome email (the picker in Manage Users → ⋮ → Send Welcome
// Email). Only codes that can still be redeemed are listed: visible, not expired, not fully
// claimed. When ?userId= is given, each code is flagged if that player already redeemed it, and
// the response says how many welcome emails the player has been sent before.
import { defineEventHandler, getQuery } from 'h3'
import { prisma } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const query = getQuery(event)
  const userId = typeof query.userId === 'string' ? query.userId : ''
  const now = new Date()

  const rows = await prisma.claimCode.findMany({
    where: {
      showInFrontend: true,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }]
    },
    orderBy: { createdAt: 'desc' },
    take: 1000,
    select: {
      id: true,
      code: true,
      maxClaims: true,
      startsAt: true,
      expiresAt: true,
      createdAt: true,
      _count: { select: { claims: true } }
    }
  })

  const open = rows.filter(r => r._count.claims < r.maxClaims)

  let redeemedIds = new Set()
  let previousCount = 0
  let lastSentAt = null
  if (userId) {
    const [claims, prev] = await Promise.all([
      prisma.claim.findMany({
        where: { userId, codeId: { in: open.map(r => r.id) } },
        select: { codeId: true }
      }),
      prisma.welcomeEmail.findMany({
        where: { userId },
        orderBy: { sentAt: 'desc' },
        select: { sentAt: true }
      })
    ])
    redeemedIds = new Set(claims.map(c => c.codeId))
    previousCount = prev.length
    lastSentAt = prev[0]?.sentAt ?? null
  }

  return {
    codes: open.map(r => ({
      id: r.id,
      code: r.code,
      claimed: r._count.claims,
      maxClaims: r.maxClaims,
      startsAt: r.startsAt,
      expiresAt: r.expiresAt,
      notStarted: Boolean(r.startsAt && r.startsAt > now),
      alreadyRedeemed: redeemedIds.has(r.id)
    })),
    previousCount,
    lastSentAt
  }
})
