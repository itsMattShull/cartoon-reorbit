// server/api/admin/reorbit-toilet-avatar.post.js — sets the ReOrbit Toilet account's avatar.
// Same filename/existence validation as /api/auth/set-avatar (a bare filename that actually
// exists in public/avatars), minus its ownership check: an admin may pick ANY avatar — free or
// restricted catalog — for this system account.
import { defineEventHandler, readBody, createError } from 'h3'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { getToiletUsername } from '@/server/utils/toiletFlush'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const body = await readBody(event)
  const avatar = typeof body?.avatar === 'string' ? body.avatar : ''
  if (!avatar || avatar.includes('/') || avatar.includes('\\') || avatar !== path.basename(avatar)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid avatar' })
  }

  const avatarPath = path.resolve('public/avatars', avatar)
  try {
    await fs.access(avatarPath)
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Invalid avatar' })
  }

  const toiletUsername = getToiletUsername()
  const toilet = await db.user.findUnique({ where: { username: toiletUsername }, select: { id: true, avatar: true } })
  if (!toilet) throw createError({ statusCode: 400, statusMessage: `ReOrbit Toilet account not found: ${toiletUsername}` })

  await db.user.update({ where: { id: toilet.id }, data: { avatar } })

  await logAdminChange(db, { userId: me.id, area: 'ReOrbitToilet', key: 'avatar', prevValue: toilet.avatar || null, newValue: avatar })

  return { avatar }
})
