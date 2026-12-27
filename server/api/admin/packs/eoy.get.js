// GET /api/admin/packs/eoy
// Preview of the End of Year pack, for the admin to review before creating it.

import { defineEventHandler } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'
import { getEoyCandidates } from '@/server/utils/eoyPack'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const preview = await getEoyCandidates(db)
  const name = `${preview.year} End of Year Pack`
  const existing = await db.pack.findFirst({ where: { name }, select: { id: true } })

  return { ...preview, name, existingPackId: existing?.id ?? null }
})
