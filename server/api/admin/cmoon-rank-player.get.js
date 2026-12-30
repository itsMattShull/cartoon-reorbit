// server/api/admin/cmoon-rank-player.get.js — one player's current cMoon + rank picture, plus
// every rank on that cMoon's own ladder, for the "Player rank override" section of
// Admin > Manage cMoons. Mirrors server/api/admin/daily-streak-player.get.js's own shape.
import { defineEventHandler, getQuery, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const { userId } = getQuery(event)
  const id = typeof userId === 'string' ? userId.trim() : ''
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Missing userId' })

  const user = await db.user.findUnique({
    where: { id },
    select: {
      id: true, username: true, banned: true, active: true,
      cMoonPoints: true,
      cMoon: { select: { id: true, name: true } },
      currentCMoonRank: { select: { id: true, name: true, sortOrder: true } }
    }
  })
  if (!user) throw createError({ statusCode: 404, statusMessage: 'User not found' })

  // A player who hasn't joined a cMoon yet has no ladder to pick a rank from at all.
  const ranks = user.cMoon
    ? await db.cMoonRank.findMany({
        where: { cMoonId: user.cMoon.id },
        orderBy: { sortOrder: 'asc' },
        select: { id: true, name: true, sortOrder: true }
      })
    : []

  return {
    id: user.id,
    username: user.username,
    banned: user.banned,
    active: user.active,
    cMoonPoints: user.cMoonPoints,
    cMoon: user.cMoon,
    currentCMoonRank: user.currentCMoonRank,
    ranks
  }
})
