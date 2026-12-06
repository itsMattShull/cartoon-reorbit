// server/api/admin/avatars.get.js — list the restricted Avatar catalog (for the cMoon
// affinity-level/PvP/enemy and Recyclon donation reward pickers). Free filesystem avatars aren't
// catalog rows, so they don't appear here — only avatars actually grantable as a reward.
//
// Excludes CODE_ONLY (reserved for the ClaimCode reward picker, server/api/admin/
// list-avatars.get.js, so admins don't accidentally double-grant a code-exclusive avatar through
// one of these other reward systems) and OFFICIAL_ONLY (reserved for the Official account via
// server/api/admin/reorbit-recyclon-official-avatar-upload.post.js, never grantable elsewhere).
import { defineEventHandler } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const avatars = await db.avatar.findMany({
    where: { visibility: 'NORMAL' },
    orderBy: { createdAt: 'desc' },
    select: { id: true, label: true, filename: true, imagePath: true },
  })
  return avatars
})
