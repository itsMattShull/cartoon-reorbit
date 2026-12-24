import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { computeDailyTaskStatus } from '@/server/utils/dailyTaskStatus'
import { enabledClassicGames } from '@/server/utils/classicGameClaims'

export default defineEventHandler(async (event) => {
  const userId = event.context.userId
  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'Not authenticated' })
  }

  const [daily, classic] = await Promise.all([computeDailyTaskStatus(db, userId), enabledClassicGames(db)])
  // Named in the checklist's game points line while they are switched on.
  return { ...daily, config: { ...daily.config, classicGames: classic.map(g => g.label) } }
})
