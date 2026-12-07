// server/api/admin/reorbit-recyclon-official-avatar.get.js
//
// Returns the Official account's current avatar plus every avatar an admin could pick for it
// right now without a fresh upload — i.e. exactly the set server/api/avatars.get.js would return
// for the Official account itself (free-for-all public/avatars files, minus whichever are
// governed-but-unowned, plus whatever restricted Avatar rows Official already owns via
// UserAvatar — most commonly a prior OFFICIAL_ONLY upload). Nobody ever logs in as Official, so
// there's no "their own settings page" to reuse; this is that page's admin-side equivalent,
// scoped the same way server/api/czone/backgrounds-available.get.js's targetUsername branch is.
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { defineEventHandler } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'
import { getOfficialUsername } from '@/server/utils/systemAccounts'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const official = await db.user.findUnique({ where: { username: getOfficialUsername() }, select: { id: true, avatar: true } })
  if (!official) return { current: null, available: [] }

  const dir = path.resolve('public/avatars')
  const files = await fs.readdir(dir).catch(() => [])
  const imageFiles = files.filter(f => /\.(png|jpe?g|gif)$/i.test(f))

  const restricted = await db.avatar.findMany({ select: { filename: true } })
  const restrictedSet = new Set(restricted.map(r => r.filename))
  const freeAvatars = imageFiles.filter(f => !restrictedSet.has(f))

  const owned = await db.userAvatar.findMany({
    where: { userId: official.id },
    select: { avatar: { select: { filename: true, imagePath: true, label: true } } }
  })
  const ownedAvatars = owned.map(o => o.avatar).filter(Boolean)

  const available = [
    ...freeAvatars.map(f => ({ filename: f, imagePath: `/avatars/${f}`, label: null })),
    ...ownedAvatars
  ]

  return { current: official.avatar, available }
})
