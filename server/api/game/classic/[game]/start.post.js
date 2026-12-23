import { defineEventHandler, getRouterParam, createError } from 'h3'
import { randomUUID } from 'node:crypto'
import { prisma } from '@/server/prisma'
import { redis } from '@/server/utils/redis'
import { loadClassicGame, runKey, RUN_TTL_SECONDS } from '@/server/utils/classicGameClaims'

const RATE_LIMIT_WINDOW_SEC = 600
const RATE_LIMIT_MAX = 200

// Opens a run: one fight, mission or game. Claims are timed from here.
export default defineEventHandler(async (event) => {
  const userId = event.context.userId
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Not authenticated' })

  const slug = getRouterParam(event, 'game')
  const loaded = await loadClassicGame(prisma, slug)
  if (!loaded) throw createError({ statusCode: 404, statusMessage: 'Unknown game' })
  if (!loaded.enabled) throw createError({ statusCode: 403, statusMessage: 'This game is not available' })

  const runId = randomUUID()
  try {
    const rlKey = `classic:start-rl:${userId}`
    const hits = await redis.incr(rlKey)
    if (hits === 1) await redis.expire(rlKey, RATE_LIMIT_WINDOW_SEC)
    if (hits > RATE_LIMIT_MAX) throw createError({ statusCode: 429, statusMessage: 'Too many games started. Try again shortly.' })
    await redis.set(runKey(userId, slug, runId), String(Date.now()), 'EX', RUN_TTL_SECONDS)
  } catch (err) {
    if (err?.statusCode) throw err
    throw createError({ statusCode: 503, statusMessage: 'Service temporarily unavailable' })
  }

  return { runId }
})
