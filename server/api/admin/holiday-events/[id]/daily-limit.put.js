// PUT /api/admin/holiday-events/:id/daily-limit
// Turn the event's "Override Daily Gift Limits" on (dailyLimit = 1..999) or off (dailyLimit = null).

import { defineEventHandler, readBody, createError, getRouterParam } from 'h3'
import { prisma } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'

export default defineEventHandler(async (event) => {
  const me = event.context.user
  if (!me?.isAdmin) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })

  const id = getRouterParam(event, 'id')
  const { dailyLimit } = await readBody(event) || {}
  if (dailyLimit !== null && !(Number.isInteger(dailyLimit) && dailyLimit >= 1 && dailyLimit <= 999)) {
    throw createError({ statusCode: 400, statusMessage: 'dailyLimit must be a whole number from 1 to 999, or null' })
  }

  const existing = await prisma.holidayEvent.findUnique({ where: { id }, select: { dailyLimitOverride: true } })
  if (!existing) throw createError({ statusCode: 404, statusMessage: 'Holiday event not found' })

  await prisma.holidayEvent.update({ where: { id }, data: { dailyLimitOverride: dailyLimit } })
  if (existing.dailyLimitOverride !== dailyLimit) {
    await logAdminChange(prisma, {
      userId: me.id,
      area: `HolidayEvent:${id}`,
      key: 'dailyLimitOverride',
      prevValue: existing.dailyLimitOverride,
      newValue: dailyLimit
    })
  }

  return { dailyLimitOverride: dailyLimit }
})
