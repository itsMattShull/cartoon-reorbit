// server/api/admin/daily-streak-grant-day.post.js — "Grant Everyone Streak Credit" in Admin >
// Manage Daily Streak: treats one admin-chosen calendar day as fully completed for every active,
// non-banned player at once (an outage/bug day where real task completion can't be trusted), via
// server/utils/dailyStreak.js's grantDailyStreakCreditForBoundary. Bounded to the recent past —
// this is meant for "yesterday's outage", not an open-ended historical rewrite tool.
import { defineEventHandler, readBody, createError } from 'h3'
import { DateTime } from 'luxon'
import { prisma as db } from '@/server/prisma'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { getChicagoDailyBoundary } from '@/server/utils/dailyTaskWindows'
import { grantDailyStreakCreditForBoundary } from '@/server/utils/dailyStreak'

const MAX_DAYS_BACK = 30

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const body = await readBody(event)
  const dateStr = typeof body?.date === 'string' ? body.date.trim() : ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw createError({ statusCode: 400, statusMessage: 'date must be a YYYY-MM-DD string' })
  }

  // 8pm Chicago on the chosen date — getChicagoDailyBoundary resolves `asOf` to the most recent
  // 8pm boundary AT OR BEFORE it, stepping back a day whenever asOf is earlier in the day than
  // 8pm (dailyTaskWindows.js's own `chicagoNow < boundaryLocal` check). Noon is NOT safe here like
  // it is for the 8am-anchored getChicagoMorningWindowStart (the pattern
  // server/api/admin/cmoons/backfill-daily-tasks.post.js uses, for that function) — noon is always
  // before 8pm the same day, so it would always resolve one day EARLIER than the date actually
  // chosen here.
  const chosen = DateTime.fromISO(dateStr, { zone: 'America/Chicago' }).set({ hour: 20, minute: 0, second: 0, millisecond: 0 })
  if (!chosen.isValid) throw createError({ statusCode: 400, statusMessage: 'date must be a valid calendar date' })

  const today = DateTime.now().setZone('America/Chicago').startOf('day')
  const chosenDay = chosen.startOf('day')
  if (chosenDay > today) throw createError({ statusCode: 400, statusMessage: 'date cannot be in the future' })
  if (chosenDay < today.minus({ days: MAX_DAYS_BACK })) {
    throw createError({ statusCode: 400, statusMessage: `date cannot be more than ${MAX_DAYS_BACK} days in the past` })
  }

  const boundary = getChicagoDailyBoundary(chosen.toJSDate())
  const result = await grantDailyStreakCreditForBoundary(boundary)

  await logAdminChange(db, {
    userId: me.id,
    area: 'DailyStreak',
    key: 'grantDayCredit',
    prevValue: null,
    newValue: { date: dateStr, boundary: result.boundary, eligible: result.eligible, credited: result.credited, skipped: result.skipped }
  })

  return { ok: true, eligible: result.eligible, credited: result.credited, skipped: result.skipped }
})
