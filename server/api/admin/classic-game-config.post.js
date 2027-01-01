// server/api/admin/classic-game-config.post.js
import { defineEventHandler, readBody, getRequestHeader, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { classicGameBySlug, validateRewards } from '@/utils/classicGames'
import { loadClassicGame } from '@/server/utils/classicGameClaims'

export default defineEventHandler(async (event) => {
  const cookie = getRequestHeader(event, 'cookie') || ''
  const me = await $fetch('/api/auth/me', { headers: { cookie } }).catch(() => null)
  if (!me?.isAdmin) throw createError({ statusCode: 403, statusMessage: 'Forbidden — Admins only' })

  const body = await readBody(event)
  const game = classicGameBySlug(body?.slug)
  if (!game) throw createError({ statusCode: 400, statusMessage: 'Unknown game' })
  // Optional: the game's tab saves rewards only, and the on/off switch has its own endpoint
  // (game-switches.post.js).
  if (body.enabled !== undefined && typeof body.enabled !== 'boolean') {
    throw createError({ statusCode: 400, statusMessage: '"enabled" must be true or false' })
  }
  const { value: rewards, error } = validateRewards(game.slug, body.rewards)
  if (error) throw createError({ statusCode: 400, statusMessage: error })

  const before = await loadClassicGame(db, game.slug)
  const enabled = body.enabled ?? before.enabled
  const data = { classicRewards: rewards, ...(body.enabled !== undefined && { classicEnabled: enabled }) }
  await db.gameConfig.upsert({
    where: { gameName: game.gameName },
    create: { gameName: game.gameName, ...data },
    update: data
  })

  const area = `GameConfig:${game.gameName}`
  if (before.enabled !== enabled) {
    await logAdminChange(db, { userId: me.id, area, key: 'classicEnabled', prevValue: before.enabled, newValue: enabled })
  }
  for (const key of Object.keys(rewards)) {
    if (JSON.stringify(before.rewards[key]) === JSON.stringify(rewards[key])) continue
    await logAdminChange(db, { userId: me.id, area, key, prevValue: before.rewards[key], newValue: rewards[key] })
  }

  return { slug: game.slug, enabled, rewards }
})
