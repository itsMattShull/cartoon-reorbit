// server/api/backgrounds-available.get.js
import { defineEventHandler, getQuery, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { getOfficialUsername } from '@/server/utils/systemAccounts'

export default defineEventHandler(async (event) => {
  const userId = event.context.userId
  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }

  // Nobody ever logs in as the Official account, so an admin editing its cZone in build mode
  // (see MyCzone.vue's own isAdminEditable wiring) needs ITS owned backgrounds listed, not
  // their own — the client only ever sends targetUsername in that cross-account case (see
  // CzoneEdit.vue), never for its own ordinary self-edit, so this never has to tell the two
  // apart itself. Read-only, so the weak isAdmin check (same bar as the rest of this list,
  // which is just "what shows in a picker") is fine here — the actual save is what's gated
  // strictly, in save.post.js.
  let targetUserId = userId
  const { targetUsername } = getQuery(event)
  if (targetUsername) {
    // A direct lookup rather than event.context.user — see [username].get.js's own
    // isAdminEditable comment for why this route can't lean on guild-check middleware for it.
    const me = await db.user.findUnique({ where: { id: userId }, select: { isAdmin: true } })
    if (!me?.isAdmin) {
      throw createError({ statusCode: 403, statusMessage: 'Admins only' })
    }
    if (targetUsername !== getOfficialUsername()) {
      throw createError({ statusCode: 403, statusMessage: "Admins may only browse the Official account's backgrounds this way" })
    }
    const target = await db.user.findUnique({ where: { username: targetUsername }, select: { id: true } })
    if (!target) throw createError({ statusCode: 404, statusMessage: 'User not found' })
    targetUserId = target.id
  }

  const owned = await db.userBackground.findMany({
    where: { userId: targetUserId },
    select: { backgroundId: true }
  })
  const ownedIds = owned.map(o => o.backgroundId)

  const bgs = await db.background.findMany({
    where: {
      OR: [ { visibility: 'PUBLIC' }, { id: { in: ownedIds } } ]
    },
    orderBy: { createdAt: 'desc' }
  })
  return bgs
})
