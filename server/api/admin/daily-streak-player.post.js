// server/api/admin/daily-streak-player.post.js — manually set one player's Daily Streak counter
// to an exact number of days (restoring a streak lost to a bug/outage, or correcting a mistake),
// for the "Player streak" section of Admin > Manage Daily Streak.
//
// Deliberately touches ONLY User.dailyStreakCount, never dailyStreakLastBoundary/
// dailyStreakPendingBoundary — the next nightly cron run (server/utils/dailyStreak.js) still
// evaluates this player normally against that day's real task completion, using the new count as
// its base. Clearing/backdating the boundary fields isn't needed for that and would risk
// suppressing a legitimate evaluation (e.g. a pending Winwheel/Lotto verdict this edit has
// nothing to do with).
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { logAdminChange } from '@/server/utils/adminChangeLog'

const MIN_STREAK = 0
const MAX_STREAK = 3650 // same bound AdminDailyStreak.vue already enforces on DailyStreakReward.day

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const body = await readBody(event)
  const userId = typeof body?.userId === 'string' ? body.userId.trim() : ''
  if (!userId) throw createError({ statusCode: 400, statusMessage: 'Missing userId' })

  // Number() on the raw value, NOT Math.trunc() first — truncating before the isInteger check
  // would make it pass for any float (Math.trunc always returns an integer), silently rounding
  // input like 1.5 down to 1 instead of rejecting it. Mirrors parseDailyStreakRewardBody's own
  // toNumber()-then-Number.isInteger() validation (server/utils/dailyStreakReward.js).
  const streakCount = typeof body?.streakCount === 'string' && body.streakCount.trim() !== ''
    ? Number(body.streakCount)
    : body?.streakCount
  if (!Number.isInteger(streakCount) || streakCount < MIN_STREAK || streakCount > MAX_STREAK) {
    throw createError({ statusCode: 400, statusMessage: `streakCount must be between ${MIN_STREAK} and ${MAX_STREAK}` })
  }

  const existing = await db.user.findUnique({ where: { id: userId }, select: { id: true, username: true, dailyStreakCount: true } })
  if (!existing) throw createError({ statusCode: 404, statusMessage: 'User not found' })

  const updated = await db.user.update({
    where: { id: userId },
    data: { dailyStreakCount: streakCount },
    select: { dailyStreakCount: true, dailyStreakLastBoundary: true, dailyStreakPendingBoundary: true }
  })

  await logAdminChange(db, {
    userId: me.id,
    area: 'DailyStreak',
    key: 'dailyStreakCount',
    prevValue: existing.dailyStreakCount,
    newValue: streakCount,
    targetUserId: existing.id,
    targetUsername: existing.username
  })

  return {
    id: existing.id,
    username: existing.username,
    dailyStreakCount: updated.dailyStreakCount,
    dailyStreakLastBoundary: updated.dailyStreakLastBoundary,
    dailyStreakPendingBoundary: updated.dailyStreakPendingBoundary
  }
})
