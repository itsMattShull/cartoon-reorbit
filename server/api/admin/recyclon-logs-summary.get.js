// server/api/admin/recyclon-logs-summary.get.js
//
// Headline metrics for the Recyclon Recycle Logs admin panel: how many copies have ever been
// recycled in total, and which cToons get recycled most often. RecyclonRecycle is the permanent
// one-row-per-recycle audit log (see its schema comment) — this is just a groupBy over it, so
// there is nothing to keep in sync and nothing a bulk recycle (recycle-stream.post.js) or a
// player's own recycle (czone/recyclon/recycle.post.js) needs to update separately.
import { defineEventHandler, getRequestHeader, createError } from 'h3'
import { prisma } from '@/server/prisma'

const TOP_N = 20

export default defineEventHandler(async (event) => {
  const cookie = getRequestHeader(event, 'cookie') || ''
  let me
  try {
    me = await $fetch('/api/auth/me', { headers: { cookie } })
  } catch {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }
  if (!me?.isAdmin) {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden — Admins only' })
  }

  const [totalRecycled, groups] = await Promise.all([
    prisma.recyclonRecycle.count(),
    prisma.recyclonRecycle.groupBy({
      by: ['ctoonId'],
      _count: { _all: true },
      orderBy: { _count: { ctoonId: 'desc' } },
      take: TOP_N
    })
  ])

  const ctoons = await prisma.ctoon.findMany({
    where: { id: { in: groups.map(g => g.ctoonId) } },
    select: { id: true, name: true, assetPath: true, rarity: true }
  })
  const byId = new Map(ctoons.map(c => [c.id, c]))

  const topCtoons = groups.map(g => ({
    ctoonId: g.ctoonId,
    count: g._count._all,
    name: byId.get(g.ctoonId)?.name || 'Unknown',
    assetPath: byId.get(g.ctoonId)?.assetPath || null,
    rarity: byId.get(g.ctoonId)?.rarity || null
  }))

  return { totalRecycled, topCtoons }
})
