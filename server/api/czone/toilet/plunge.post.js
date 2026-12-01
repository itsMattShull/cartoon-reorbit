// server/api/czone/toilet/plunge.post.js
//
// "Plunge" clears the ReOrbit Toilet account's cZone display. The flushed cToons already belong
// to the Toilet account (flush.post.js transfers ownership at flush time) — plunging never
// touches ownership, it only empties every zone's `toons` array so the display stops being
// cluttered. Any signed-in player may plunge, at most once per their own admin-configured
// cooldown (server/utils/toiletFlush.js's ReOrbitToiletConfig.plungeCooldownSeconds), tracked in
// Redis rather than a DB table since it's a short-lived, best-effort rate limit, not an audit
// trail.
import { defineEventHandler, getRequestHeader, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { redis } from '@/server/utils/redis'
import { getToiletUsername } from '@/server/utils/toiletFlush'

function plungeCooldownKey(userId) {
  return `toilet:plunge-cooldown:${userId}`
}

export default defineEventHandler(async (event) => {
  const cookie = getRequestHeader(event, 'cookie') || ''
  let me
  try {
    me = await $fetch('/api/auth/me', { headers: { cookie } })
  } catch {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }
  const userId = me?.id
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })

  const config = await db.reOrbitToiletConfig.findUnique({ where: { id: 'singleton' }, select: { plungeCooldownSeconds: true } })
  const cooldownSeconds = Math.max(0, config?.plungeCooldownSeconds ?? 60)

  if (cooldownSeconds > 0) {
    const claimed = await redis.set(plungeCooldownKey(userId), '1', 'EX', cooldownSeconds, 'NX')
    if (claimed !== 'OK') {
      const ttl = await redis.ttl(plungeCooldownKey(userId))
      throw createError({ statusCode: 429, statusMessage: `You can plunge again in ${Math.max(1, ttl)}s.` })
    }
  }

  const toiletUsername = getToiletUsername()
  const toilet = await db.user.findUnique({ where: { username: toiletUsername }, select: { id: true } })
  if (!toilet) {
    throw createError({ statusCode: 400, statusMessage: `ReOrbit Toilet account not found: ${toiletUsername}` })
  }

  const czoneRow = await db.cZone.findUnique({ where: { userId: toilet.id }, select: { layoutData: true } })
  const existingZones = (czoneRow?.layoutData && typeof czoneRow.layoutData === 'object' && Array.isArray(czoneRow.layoutData.zones))
    ? czoneRow.layoutData.zones
    : []
  const clearedZones = existingZones.map(z => ({ background: z?.background || '', toons: [] }))

  await db.cZone.upsert({
    where: { userId: toilet.id },
    create: { userId: toilet.id, background: '', layoutData: { zones: clearedZones.length ? clearedZones : [{ background: '', toons: [] }] } },
    update: { layoutData: { zones: clearedZones } }
  })

  return { success: true }
})
