// server/api/admin/daily-streak-player.get.js — one player's current Daily Streak picture for
// the "Player streak" section of Admin > Manage Daily Streak: the live counter plus the two
// boundary fields processDailyStreaks/resolvePendingDailyStreaks use (see
// server/utils/dailyStreak.js's own header comment), formatted for display the same CDT way
// server/api/admin/admin-changes.get.js already does.
import { defineEventHandler, getQuery, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'

const fmt = (d) => d ? new Date(d).toLocaleString('en-US', {
  timeZone: 'America/Chicago',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit'
}) : null

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const { userId } = getQuery(event)
  const id = typeof userId === 'string' ? userId.trim() : ''
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Missing userId' })

  const user = await db.user.findUnique({
    where: { id },
    select: {
      id: true, username: true, banned: true, active: true,
      dailyStreakCount: true, dailyStreakLastBoundary: true, dailyStreakPendingBoundary: true
    }
  })
  if (!user) throw createError({ statusCode: 404, statusMessage: 'User not found' })

  return {
    id: user.id,
    username: user.username,
    banned: user.banned,
    active: user.active,
    dailyStreakCount: user.dailyStreakCount,
    dailyStreakLastBoundary: user.dailyStreakLastBoundary,
    dailyStreakLastBoundaryCdt: fmt(user.dailyStreakLastBoundary),
    dailyStreakPendingBoundary: user.dailyStreakPendingBoundary,
    dailyStreakPendingBoundaryCdt: fmt(user.dailyStreakPendingBoundary)
  }
})
