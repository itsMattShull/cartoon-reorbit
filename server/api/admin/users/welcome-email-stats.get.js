// server/api/admin/users/welcome-email-stats.get.js
// Manage Users → "Welcome Email Stats": totals (sent / opened / redeemed) plus the most recently
// sent welcome emails with a per-email status.
//
// Status, strongest first: Redeemed = the player has a Claim for the email's code made on/after
// the email was sent (a code they'd already redeemed beforehand doesn't count); Opened = they
// followed the email's button link; otherwise Sent.
import { defineEventHandler, getQuery } from 'h3'
import { prisma } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const query = getQuery(event)
  const limit = Math.min(Math.max(parseInt(query.limit || '50', 10) || 50, 1), 200)

  const [sent, opened, redeemedRows, recent] = await Promise.all([
    prisma.welcomeEmail.count(),
    prisma.welcomeEmail.count({ where: { openedAt: { not: null } } }),
    prisma.$queryRaw`
      SELECT COUNT(*)::int AS n
      FROM "WelcomeEmail" w
      WHERE EXISTS (
        SELECT 1 FROM "Claim" c
        WHERE c."userId" = w."userId" AND c."codeId" = w."codeId" AND c."claimedAt" >= w."sentAt"
      )`,
    prisma.welcomeEmail.findMany({
      orderBy: { sentAt: 'desc' },
      take: limit,
      select: {
        id: true, userId: true, codeId: true, codeText: true, sentAt: true, openedAt: true,
        user: { select: { username: true, discordTag: true } }
      }
    })
  ])

  const claims = recent.length
    ? await prisma.claim.findMany({
        where: {
          userId: { in: [...new Set(recent.map(r => r.userId))] },
          codeId: { in: [...new Set(recent.map(r => r.codeId).filter(Boolean))] }
        },
        select: { userId: true, codeId: true, claimedAt: true }
      })
    : []
  const claimedAt = new Map()
  for (const c of claims) {
    const key = `${c.userId}:${c.codeId}`
    const prev = claimedAt.get(key)
    claimedAt.set(key, prev && prev < c.claimedAt ? prev : c.claimedAt)
  }

  return {
    sent,
    opened,
    redeemed: Number(redeemedRows?.[0]?.n ?? 0),
    recent: recent.map((r) => {
      const redeemedAt = r.codeId ? claimedAt.get(`${r.userId}:${r.codeId}`) : null
      const isRedeemed = Boolean(redeemedAt && redeemedAt >= r.sentAt)
      return {
        id: r.id,
        username: r.user?.username || r.user?.discordTag || '(unknown)',
        code: r.codeText,
        sentAt: r.sentAt,
        status: isRedeemed ? 'Redeemed' : r.openedAt ? 'Opened' : 'Sent'
      }
    })
  }
})
