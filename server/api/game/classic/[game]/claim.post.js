import { defineEventHandler, getRouterParam, readBody, createError } from 'h3'
import { prisma } from '@/server/prisma'
import { redis } from '@/server/utils/redis'
import { milestonesFor } from '@/utils/classicGames'
import {
  loadClassicGame,
  classicDailyLimit,
  claimMilestone,
  runKey,
  START_GRACE_MS
} from '@/server/utils/classicGameClaims'

const RATE_LIMIT_WINDOW_SEC = 60
const RATE_LIMIT_MAX = 60
const RUN_ID = /^[0-9a-f-]{36}$/

// The client says only WHICH milestone was reached. What it is worth, and whether it may be paid
// yet, is decided here.
export default defineEventHandler(async (event) => {
  const userId = event.context.userId
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Not authenticated' })
  const slug = getRouterParam(event, 'game')

  const body = await readBody(event)
  const runId = typeof body?.runId === 'string' && RUN_ID.test(body.runId) ? body.runId : null
  const key = typeof body?.milestone === 'string' ? body.milestone : ''
  if (!runId || !key) throw createError({ statusCode: 400, statusMessage: 'Invalid request body' })

  let startedAt
  try {
    const rlKey = `classic:claim-rl:${userId}`
    const hits = await redis.incr(rlKey)
    if (hits === 1) await redis.expire(rlKey, RATE_LIMIT_WINDOW_SEC)
    if (hits > RATE_LIMIT_MAX) throw createError({ statusCode: 429, statusMessage: 'Too many submissions. Try again shortly.' })
    startedAt = Number(await redis.get(runKey(userId, slug, runId)))
  } catch (err) {
    if (err?.statusCode) throw err
    throw createError({ statusCode: 503, statusMessage: 'Service temporarily unavailable' })
  }

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { banned: true } })
  if (user?.banned) throw createError({ statusCode: 403, statusMessage: 'Account suspended' })

  const loaded = await loadClassicGame(prisma, slug)
  if (!loaded) throw createError({ statusCode: 404, statusMessage: 'Unknown game' })
  if (!loaded.enabled) throw createError({ statusCode: 403, statusMessage: 'This game is not available' })
  if (!startedAt) throw createError({ statusCode: 409, statusMessage: 'Game session not found or expired' })

  const milestone = milestonesFor(slug, loaded.rewards).find(m => m.key === key)
  if (!milestone) throw createError({ statusCode: 400, statusMessage: 'Unknown milestone' })

  // Mini golf's score bonuses also need the stroke total. 9 is the fewest possible on 9 holes.
  if (milestone.strokes != null) {
    const strokes = body.strokes
    if (!Number.isInteger(strokes) || strokes < 9 || strokes > milestone.strokes) {
      throw createError({ statusCode: 400, statusMessage: 'Score does not qualify' })
    }
  }

  const waitMs = milestone.minSeconds * 1000 - START_GRACE_MS - (Date.now() - startedAt)
  if (waitMs > 0) return { status: 'too-soon', points: 0, retryInMs: waitMs }

  return claimMilestone(prisma, {
    userId,
    game: loaded.game,
    milestone,
    cap: await classicDailyLimit(prisma)
  })
})
