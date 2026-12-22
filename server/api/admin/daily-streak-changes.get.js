// server/api/admin/daily-streak-changes.get.js — "Recent streak changes" panel on Admin > Manage
// Daily Streak: AdminChangeLog rows for this feature specifically, reachable under the
// `dailyStreak` permission alone. Deliberately NOT a thin wrapper around the generic
// /api/admin/admin-changes endpoint — that endpoint is gated on the separate `adminChanges`
// permission (utils/adminPermissions.js), so a sub-admin granted only `dailyStreak` (exactly the
// scope every other endpoint in this feature uses) would be refused there even filtering to their
// own area. Hard-filtering to area: 'DailyStreak' server-side, rather than trusting a
// client-supplied area query param, keeps "a dailyStreak-only sub-admin only ever sees
// DailyStreak-area log entries" an actual guarantee, not just a client convention.
import { defineEventHandler, getQuery, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'

const fmt = (d) => new Date(d).toLocaleString('en-US', {
  timeZone: 'America/Chicago',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit'
})

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const q = getQuery(event)
  const limit = q.limit ? Math.min(1000, Math.max(1, Number(q.limit))) : 100
  if (!Number.isFinite(limit)) throw createError({ statusCode: 400, statusMessage: 'Invalid limit' })

  const rows = await db.adminChangeLog.findMany({
    where: { area: 'DailyStreak' },
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: {
      user: { select: { id: true, username: true, discordTag: true } },
      targetUser: { select: { id: true, username: true, discordTag: true } }
    }
  })

  return rows.map(r => ({
    id: r.id,
    userId: r.userId,
    user: { id: r.user.id, username: r.user.username, discordTag: r.user.discordTag },
    key: r.key,
    prevValue: r.prevValue,
    newValue: r.newValue,
    targetUserId: r.targetUserId,
    targetUsername: r.targetUsername ?? r.targetUser?.username ?? null,
    createdAt: r.createdAt,
    createdAtCdt: fmt(r.createdAt)
  }))
})
