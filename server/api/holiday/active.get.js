// server/api/holiday/active.get.js
import { defineEventHandler, getRequestHeader, createError } from 'h3'
import { prisma } from '@/server/prisma'
import { getHolidayDailyOverrides, countCmartPurchasesSince } from '~/server/utils/holidayDailyLimit'
import { OG_GTOON_DISPLAY_SELECT, ogGtoonDisplay } from '~/server/utils/ogGtoonDisplay'

export default defineEventHandler(async (event) => {
  // 1) Auth
  const cookie = getRequestHeader(event, 'cookie') || ''
  let me
  try {
    me = await $fetch('/api/auth/me', { headers: { cookie } })
  } catch {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }
  if (!me?.id) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }

  // 2) Find currently active event (time window & active flag)
  const now = new Date()
  const ev = await prisma.holidayEvent.findFirst({
    where: {
      isActive: true,
      startsAt: { lte: now },
      endsAt:   { gt:  now },
    },
    include: { items: true, poolEntries: true }
  })

  if (!ev) return null

  // 3) Pull full cToon details for the event's items
  const itemIds = ev.items.map(i => i.ctoonId)
  const ctoons = await prisma.ctoon.findMany({
    where: { id: { in: itemIds } },
    select: {
      id: true,
      name: true,
      series: true,
      rarity: true,
      assetPath: true, ...OG_GTOON_DISPLAY_SELECT,
      price: true,
      quantity: true,      // null = unlimited
      inCmart: true,
      isGtoon: true,
      cost: true,
      power: true,
      totalMinted: true, // minted so far
      mintLimitType: true
    },
    orderBy: { name: 'asc' }
  })

  // "Override Daily Gift Limits": how many of each item this user has bought today.
  const overrides = await getHolidayDailyOverrides(prisma, itemIds, now)
  const boughtToday = new Map(await Promise.all(
    [...overrides].map(async ([ctoonId, o]) =>
      [ctoonId, await countCmartPurchasesSince(prisma, me.id, ctoonId, o.windowStart)])
  ))

  const shopCtoons = ctoons.map(c => ({
    id: c.id,
    name: c.name,
    series: c.series,
    rarity: c.rarity,
    assetPath: c.assetPath,
    ...ogGtoonDisplay(c),
    price: c.price,
    // An override ignores a time-based cToon's minting window, so it never reads as sold out.
    quantity: overrides.has(c.id) && c.mintLimitType === 'timeBased' ? null : c.quantity,
    dailyLimit: overrides.get(c.id)?.limit ?? null,
    boughtToday: boughtToday.get(c.id) ?? 0,
    minted: c.totalMinted ?? 0,
    inCmart: c.inCmart,
    isGtoon: c.isGtoon,
    cost: c.cost,
    power: c.power
  }))

  // 4) Shape response
  return {
    id: ev.id,
    name: ev.name,
    startsAt: ev.startsAt.toISOString(),
    endsAt: ev.endsAt.toISOString(),
    minRevealAt: ev.minRevealAt ? ev.minRevealAt.toISOString() : null,
    items: ev.items.map(i => ({ ctoonId: i.ctoonId })),
    poolEntries: ev.poolEntries.map(p => ({
      ctoonId: p.ctoonId,
      probabilityPercent: p.probabilityPercent
    })),
    shopCtoons
  }
})
