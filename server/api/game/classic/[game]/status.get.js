import { defineEventHandler, getRouterParam, createError } from 'h3'
import { prisma } from '@/server/prisma'
import { milestonesFor } from '@/utils/classicGames'
import { loadClassicGame, classicDailyLimit } from '@/server/utils/classicGameClaims'
import { COMBAT_POOL_GAME_NAMES } from '@/server/utils/gamePoints'
import { getDailyWindowStart } from '@/server/utils/centralTime'

export default defineEventHandler(async (event) => {
  const userId = event.context.userId
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Not authenticated' })

  const loaded = await loadClassicGame(prisma, getRouterParam(event, 'game'))
  if (!loaded) throw createError({ statusCode: 404, statusMessage: 'Unknown game' })
  const { game, enabled, rewards } = loaded
  if (!enabled) return { enabled: false, label: game.label }

  const windowStart = getDailyWindowStart()
  const [claims, used, dailyLimit] = await Promise.all([
    prisma.classicGameClaim.findMany({
      where: { userId, gameName: game.gameName, windowStart },
      select: { milestoneKey: true }
    }),
    prisma.gamePointLog.aggregate({
      where: {
        userId,
        createdAt: { gte: windowStart },
        OR: [{ gameName: null }, { gameName: { notIn: COMBAT_POOL_GAME_NAMES } }]
      },
      _sum: { points: true }
    }),
    classicDailyLimit(prisma)
  ])
  const claimed = new Set(claims.map(c => c.milestoneKey))

  return {
    enabled: true,
    label: game.label,
    // Minimum times stay on the server.
    milestones: milestonesFor(game.slug, rewards).map(({ key, label, points, seconds, strokes }) => ({
      key, label, points, seconds, strokes, claimed: claimed.has(key)
    })),
    dailyLimit,
    earnedToday: Number(used._sum.points || 0),
    resetsAt: new Date(windowStart.getTime() + 24 * 60 * 60 * 1000).toISOString()
  }
})
