// server/api/admin/reorbit-recyclon-avatar.post.js — sets the ReOrbit Recyclon account's avatar.
// Same filename/existence validation as /api/auth/set-avatar (a bare filename that actually
// exists in public/avatars), minus its ownership check: an admin may pick ANY avatar — free or
// restricted catalog — for this system account.
import { defineEventHandler, readBody, createError } from 'h3'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { getRecyclonUsername } from '@/server/utils/recyclonRecycle'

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

  const recyclonUsername = getRecyclonUsername()
  const recyclon = await db.user.findUnique({ where: { username: recyclonUsername }, select: { id: true, avatar: true } })
  if (!recyclon) throw createError({ statusCode: 400, statusMessage: `ReOrbit Recyclon account not found: ${recyclonUsername}` })

  await db.user.update({ where: { id: recyclon.id }, data: { avatar } })

  await logAdminChange(db, { userId: me.id, area: 'ReOrbitRecyclon', key: 'avatar', prevValue: recyclon.avatar || null, newValue: avatar })

  return { avatar }
})
