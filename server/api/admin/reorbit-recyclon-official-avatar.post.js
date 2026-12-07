// server/api/admin/reorbit-recyclon-official-avatar.post.js
//
// Sets the Official account's avatar to an EXISTING filename (free-for-all public/avatars file,
// or a restricted Avatar row Official already owns) — same validation set-avatar.post.js runs
// for an ordinary player's own self-service pick, just applied to Official's User row instead of
// event.context.userId's. Uploading a brand-new custom avatar is a separate action: see
// reorbit-recyclon-official-avatar-upload.post.js, which auto-grants ownership first.
import { defineEventHandler, readBody, createError } from 'h3'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { getOfficialUsername } from '@/server/utils/systemAccounts'

export default defineEventHandler(async (event) => {
  assertSameOrigin(event)
  const me = await requireAdmin(event)

  const { avatar } = await readBody(event)
  if (!avatar || typeof avatar !== 'string') throw createError({ statusCode: 400, statusMessage: 'Missing avatar' })

  // Reject path traversal / anything that isn't a bare filename before touching the filesystem —
  // same guard set-avatar.post.js uses.
  if (avatar.includes('/') || avatar.includes('\\') || avatar !== path.basename(avatar)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid avatar' })
  }

  const avatarPath = path.resolve('public/avatars', avatar)
  try { await fs.access(avatarPath) }
  catch { throw createError({ statusCode: 400, statusMessage: 'Invalid avatar' }) }

  const official = await db.user.findUnique({ where: { username: getOfficialUsername() }, select: { id: true, avatar: true } })
  if (!official) throw createError({ statusCode: 400, statusMessage: 'Official account not found' })

  // Same ownership rule as set-avatar.post.js: existing on disk is not authorization for a
  // governed Avatar row — Official must actually hold the matching UserAvatar.
  const restricted = await db.avatar.findUnique({ where: { filename: avatar }, select: { id: true } })
  if (restricted) {
    const owned = await db.userAvatar.findUnique({ where: { userId_avatarId: { userId: official.id, avatarId: restricted.id } } })
    if (!owned) throw createError({ statusCode: 403, statusMessage: 'The Official account has not unlocked that avatar' })
  }

  const prevAvatar = official.avatar
  await db.user.update({ where: { id: official.id }, data: { avatar } })

  await logAdminChange(db, { userId: me.id, area: 'ReOrbitRecyclon', key: 'officialAvatar', prevValue: prevAvatar, newValue: avatar })

  return { avatar }
})
