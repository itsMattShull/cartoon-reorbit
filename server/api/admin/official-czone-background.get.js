// server/api/admin/official-czone-background.get.js
//
// Returns the Official account's current cZone background so
// AdminReOrbitRecyclon.vue can preselect it in the picker. The Official
// account can never log in to use the normal Build-mode background picker
// (CzoneEdit.vue), hence this dedicated admin-only read/write pair.
import { defineEventHandler } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'
import { getOfficialUsername } from '@/server/utils/systemAccounts'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const official = await db.user.findUnique({
    where: { username: getOfficialUsername() },
    select: { id: true }
  })
  const cZone = official
    ? await db.cZone.findUnique({ where: { userId: official.id }, select: { background: true } })
    : null

  return { background: cZone?.background || '' }
})
