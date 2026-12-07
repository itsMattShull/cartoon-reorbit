// server/api/admin/list-avatars.get.js
//
// The ClaimCode reward picker's avatar source (AdminLegacyCodesNew.vue/AdminLegacyCodesEdit.vue),
// mirroring list-backgrounds.get.js exactly. Only CODE_ONLY avatars show here: a NORMAL avatar
// is already intended for the other reward pickers (cMoon affinity/PvP/enemy, Recyclon donation
// rewards — server/api/admin/avatars.get.js), and OFFICIAL_ONLY is never grantable through a
// ClaimCode at all (see AvatarVisibility's own schema comment).
import { defineEventHandler, getRequestHeader, createError } from 'h3'
import { prisma as db } from '@/server/prisma'

export default defineEventHandler(async (event) => {
  const cookie = getRequestHeader(event, 'cookie') || ''
  let me
  try { me = await $fetch('/api/auth/me', { headers: { cookie } }) } catch {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }
  if (!me?.isAdmin) throw createError({ statusCode: 403, statusMessage: 'Admins only' })

  const items = await db.avatar.findMany({
    where: { visibility: 'CODE_ONLY' },
    select: { id: true, label: true, imagePath: true }
  })
  return items
})
