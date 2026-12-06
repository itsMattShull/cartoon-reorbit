// server/api/czone/recyclon/empty.post.js
//
// "Empty" clears the Official account's Recyclon display (zone 0 of its cZone — see
// server/api/czone/[username].get.js's derived-view comment). The recycled cToons already belong
// to the Official account (recycle.post.js transfers ownership at recycle time); emptying never
// touches ownership, it only sets UserCtoon.isFlushed true on every currently-pending
// (isRecycled && isFlushed IS NULL) copy, which is what drops them out of that zone-0 query —
// there is no cZone layoutData to edit any more (the original design's manual placement
// mechanism is gone, see recyclonRecycle.js's own header comment). Any signed-in player may empty
// it, at most once per their own admin-configured cooldown
// (server/utils/recyclonRecycle.js's ReOrbitRecyclonConfig.emptyCooldownSeconds), tracked in
// Redis rather than a DB table since it's a short-lived, best-effort rate limit, not an audit
// trail.
import { defineEventHandler, getRequestHeader, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { redis } from '@/server/utils/redis'
import { assertSameOrigin } from '@/server/utils/requireAdmin'
import { getOfficialUsername } from '@/server/utils/systemAccounts'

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

  const config = await db.reOrbitRecyclonConfig.findUnique({ where: { id: 'singleton' }, select: { emptyCooldownSeconds: true, emptySoundPath: true } })
  const cooldownSeconds = Math.max(0, config?.emptyCooldownSeconds ?? 60)

  if (cooldownSeconds > 0) {
    const claimed = await redis.set(emptyCooldownKey(userId), '1', 'EX', cooldownSeconds, 'NX')
    if (claimed !== 'OK') {
      const ttl = await redis.ttl(emptyCooldownKey(userId))
      throw createError({ statusCode: 429, statusMessage: `You can empty it again in ${Math.max(1, ttl)}s.` })
    }
  }

  const officialUsername = getOfficialUsername()
  const official = await db.user.findUnique({ where: { username: officialUsername }, select: { id: true } })
  if (!official) {
    throw createError({ statusCode: 400, statusMessage: `Official account not found: ${officialUsername}` })
  }

  // A plain conditional bulk UPDATE — no read-modify-write race to guard against (unlike the old
  // cZone-layoutData version this replaces): two concurrent Empty calls simply both try to flip
  // the same rows to isFlushed:true, which is naturally idempotent, and any recycle landing in
  // the gap either commits before this WHERE clause reads it (flushed immediately, same as any
  // other already-pending copy) or after (not yet flushed, exactly as if Empty had run a moment
  // earlier) — there is no "silently dropped from the display" failure mode to protect against.
  await db.userCtoon.updateMany({
    where: { userId: official.id, isRecycled: true, isFlushed: null },
    data: { isFlushed: true }
  })

  return { success: true, soundPath: config?.emptySoundPath || null }
})
