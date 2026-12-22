// "Override Daily Gift Limits": while a holiday event with HolidayEvent.dailyLimitOverride is running, each of its
// Holiday Items can be bought from the cMart that many times per user per day (8pm Central reset). The override
// replaces the cToon's per-user / time-based / Sale purchase limits, its release date and its minting window.
import { getDailyWindowStart } from './centralTime.js'

/** Map of ctoonId -> { limit, windowStart } for the ids an active override covers. */
export async function getHolidayDailyOverrides(db, ctoonIds, now = new Date()) {
  const events = await db.holidayEvent.findMany({
    where: {
      isActive: true,
      startsAt: { lte: now },
      endsAt: { gt: now },
      dailyLimitOverride: { not: null },
      items: { some: { ctoonId: { in: ctoonIds } } }
    },
    select: {
      startsAt: true,
      dailyLimitOverride: true,
      items: { where: { ctoonId: { in: ctoonIds } }, select: { ctoonId: true } }
    }
  })

  const dayStart = getDailyWindowStart(now)
  const overrides = new Map()
  for (const ev of events) {
    // Only purchases made during the event count, even on a partial first day.
    const windowStart = ev.startsAt > dayStart ? ev.startsAt : dayStart
    for (const { ctoonId } of ev.items) {
      // An item in two overlapping events gets the more generous limit.
      if (overrides.has(ctoonId) && overrides.get(ctoonId).limit >= ev.dailyLimitOverride) continue
      overrides.set(ctoonId, { limit: ev.dailyLimitOverride, windowStart })
    }
  }
  return overrides
}

export async function getHolidayDailyOverride(db, ctoonId, now = new Date()) {
  return (await getHolidayDailyOverrides(db, [ctoonId], now)).get(ctoonId) ?? null
}

export function countCmartPurchasesSince(db, userId, ctoonId, windowStart) {
  return db.cmartPurchaseLog.count({ where: { userId, ctoonId, createdAt: { gte: windowStart } } })
}
