// server/api/czone/recyclon/empty.post.js
//
// "Empty" clears the ReOrbit Recyclon account's cZone display. The recycled cToons already
// belong to the Recyclon account (recycle.post.js transfers ownership at recycle time) —
// emptying never touches ownership, it only empties every zone's `toons` array so the display
// stops being cluttered. Any signed-in player may empty it, at most once per their own
// admin-configured cooldown (server/utils/recyclonRecycle.js's
// ReOrbitRecyclonConfig.emptyCooldownSeconds), tracked in Redis rather than a DB table since it's
// a short-lived, best-effort rate limit, not an audit trail.
import { defineEventHandler, getRequestHeader, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { redis } from '@/server/utils/redis'
import { assertSameOrigin } from '@/server/utils/requireAdmin'
import { getRecyclonUsername } from '@/server/utils/recyclonRecycle'

function emptyCooldownKey(userId) {
  return `recyclon:empty-cooldown:${userId}`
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
  assertSameOrigin(event)

  const config = await db.reOrbitRecyclonConfig.findUnique({ where: { id: 'singleton' }, select: { emptyCooldownSeconds: true } })
  const cooldownSeconds = Math.max(0, config?.emptyCooldownSeconds ?? 60)

  if (cooldownSeconds > 0) {
    const claimed = await redis.set(emptyCooldownKey(userId), '1', 'EX', cooldownSeconds, 'NX')
    if (claimed !== 'OK') {
      const ttl = await redis.ttl(emptyCooldownKey(userId))
      throw createError({ statusCode: 429, statusMessage: `You can empty it again in ${Math.max(1, ttl)}s.` })
    }
  }

  const recyclonUsername = getRecyclonUsername()
  const recyclon = await db.user.findUnique({ where: { username: recyclonUsername }, select: { id: true } })
  if (!recyclon) {
    throw createError({ statusCode: 400, statusMessage: `ReOrbit Recyclon account not found: ${recyclonUsername}` })
  }

  // Row-locked read-modify-write, same reasoning as recycle.post.js's own identical comment on
  // its cZone update: a plain read-then-write here could lose a recycle that lands in the gap
  // between this request's read and its write, silently dropping it from the display without the
  // display actually having been emptied. The row is guaranteed to exist before the lock is taken
  // for the same reason recycle.post.js's upsert-then-lock is — `FOR UPDATE` locks nothing if
  // there's no row to lock yet.
  await db.$transaction(async (tx) => {
    await tx.cZone.upsert({
      where: { userId: recyclon.id },
      create: { userId: recyclon.id, background: '', layoutData: { zones: [{ background: '', toons: [] }] } },
      update: { updatedAt: new Date() }
    })
    await tx.$executeRaw`SELECT 1 FROM "CZone" WHERE "userId" = ${recyclon.id} FOR UPDATE`
    const czoneRow = await tx.cZone.findUnique({ where: { userId: recyclon.id }, select: { layoutData: true } })
    const existingZones = (czoneRow?.layoutData && typeof czoneRow.layoutData === 'object' && Array.isArray(czoneRow.layoutData.zones))
      ? czoneRow.layoutData.zones
      : []
    const clearedZones = existingZones.map(z => ({ background: z?.background || '', toons: [] }))

    await tx.cZone.update({
      where: { userId: recyclon.id },
      data: { layoutData: { zones: clearedZones.length ? clearedZones : [{ background: '', toons: [] }] } }
    })
  })

  return { success: true }
})
