// server/api/lottery.get.js
import { defineEventHandler, getRequestHeader, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { getChicagoMorningWindowStart } from '@/server/utils/dailyTaskWindows'

export default defineEventHandler(async (event) => {
  // require auth
  const cookie = getRequestHeader(event, 'cookie') || ''
  let me
  try {
    me = await $fetch('/api/auth/me', { headers: { cookie } })
  } catch {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }
  if (!me?.id) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })

  // ensure LottoSettings exists
  const settings = await db.lottoSettings.findUnique({
    where: { id: 'lotto' },
    include: {
      ctoonPool: {
        include: { ctoon: true }
      }
    }
  })
  if (!settings) {
    throw createError({ statusCode: 500, statusMessage: 'Lotto settings not found. Please seed the database.' })
  }

  // fetch or create user's lotto state
  let u = await db.lottoUser.findUnique({ where: { userId: me.id } })
  const now = new Date()
  // Chicago 8:00 AM window start — same helper Winwheel and the daily-streak completeness checks
  // use, so this never drifts out of sync with them (see dailyTaskWindows.js's own header comment
  // on why the old toLocaleString round-trip here was unstable by up to ~1s between calls).
  const windowStart = getChicagoMorningWindowStart(now)

  if (!u) {
    u = await db.lottoUser.create({ data: { userId: me.id, odds: Math.max(0, settings.baseOdds), lastReset: now } })
  } else {
    // reset daily purchases if lastReset is before current Chicago window start
    if (!u.lastReset || new Date(u.lastReset).getTime() < windowStart.getTime()) {
      u = await db.lottoUser.update({ where: { userId: me.id }, data: { purchasesToday: 0, lastReset: now } })
    }
    // ensure odds at least baseOdds
    if (u.odds == null || u.odds < settings.baseOdds) {
      u = await db.lottoUser.update({ where: { userId: me.id }, data: { odds: settings.baseOdds } })
    }
  }

  const remaining = (settings.countPerDay === -1) ? -1 : Math.max(0, settings.countPerDay - u.purchasesToday)

  const availablePrizes = settings.ctoonPool
    .map(p => p.ctoon)
    .filter(c => c.quantity === null || c.totalMinted < c.quantity)

  return {
    odds: u.odds,
    remaining, cost: settings.cost, prizePool: availablePrizes
  }
})