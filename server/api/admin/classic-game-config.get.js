// server/api/admin/classic-game-config.get.js
import { defineEventHandler, getQuery, getRequestHeader, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { loadClassicGame, classicDailyLimit } from '@/server/utils/classicGameClaims'

export default defineEventHandler(async (event) => {
  const cookie = getRequestHeader(event, 'cookie') || ''
  const me = await $fetch('/api/auth/me', { headers: { cookie } }).catch(() => null)
  if (!me?.isAdmin) throw createError({ statusCode: 403, statusMessage: 'Forbidden — Admins only' })

  const loaded = await loadClassicGame(db, getQuery(event).slug)
  if (!loaded) throw createError({ statusCode: 400, statusMessage: 'Unknown game' })

  return {
    slug: loaded.game.slug,
    label: loaded.game.label,
    enabled: loaded.enabled,
    rewards: loaded.rewards,
    dailyPointLimit: await classicDailyLimit(db)
  }
})
