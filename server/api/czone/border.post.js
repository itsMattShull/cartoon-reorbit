// server/api/czone/border.post.js
// Choose which earned cMoon-affinity cZone border (if any) is displayed on the caller's cZone. A
// member can own more than one (see UserCMoonBorder — affinity is permanent per-cMoon and
// survives leaving), so equipping is an explicit choice rather than always "whichever cMoon
// you're in". Ownership is re-checked from the database — never trust a client-supplied cMoonId
// blindly, same reasoning that flags server/api/auth/set-avatar.post.js's disk-existence-only
// check as the pattern NOT to copy.
//
// Border and glow (see glow.post.js) are mutually exclusive cZone cosmetics — a member can own
// both (from the same or different cMoons) but only one is ever displayed. Turning a border ON
// here always clears any equipped glow in the same write, so the two fields can never both be
// non-null at once; turning it off (cMoonId null) only clears this field, since the other
// cosmetic wasn't touched.
//
// Optional `zoneIndex`: a player can equip a DIFFERENT border (or glow, or neither) per cZone
// zone instead of one account-wide choice. Omitting it keeps today's behavior exactly — it sets
// the account-wide default (User.equippedBorderCMoonId), which is also what any zone that has
// never been given its own explicit pick still falls back to (see
// server/utils/czoneZoneCosmetic.js's own header comment and [username].get.js's resolution).
// Passing it instead sets ONLY that one zone's own choice, leaving the account-wide default and
// every other zone untouched.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { assertSameOrigin } from '@/server/utils/requireAdmin'
import { maxZoneCount, setZoneCosmetic } from '@/server/utils/czoneZoneCosmetic'

export default defineEventHandler(async (event) => {
  assertSameOrigin(event)

  const userId = event.context.userId
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Not authenticated' })

  const body = await readBody(event)
  const cMoonId = body?.cMoonId ? String(body.cMoonId) : null
  const zoneIndex = (body?.zoneIndex === undefined || body?.zoneIndex === null) ? null : Number(body.zoneIndex)

  if (zoneIndex !== null) {
    const max = await maxZoneCount(userId)
    if (!Number.isInteger(zoneIndex) || zoneIndex < 0 || zoneIndex >= max) {
      throw createError({ statusCode: 400, statusMessage: 'Invalid zoneIndex' })
    }
  }

  if (cMoonId) {
    const owned = await db.userCMoonBorder.findUnique({ where: { userId_cMoonId: { userId, cMoonId } } })
    if (!owned) throw createError({ statusCode: 403, statusMessage: 'You have not earned a border for that cMoon' })
  }

  if (zoneIndex !== null) {
    await setZoneCosmetic(userId, zoneIndex, { borderCMoonId: cMoonId, glowCMoonId: null })
    return { success: true, zoneIndex, borderCMoonId: cMoonId }
  }

  await db.user.update({
    where: { id: userId },
    data: cMoonId
      ? { equippedBorderCMoonId: cMoonId, equippedGlowCMoonId: null }
      : { equippedBorderCMoonId: null },
  })

  return { success: true, equippedBorderCMoonId: cMoonId }
})
