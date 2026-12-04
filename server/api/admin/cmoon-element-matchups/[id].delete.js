// server/api/admin/cmoon-element-matchups/[id].delete.js — remove ONE weak-to/strong-against row
// (the "remove" half of the add/remove pair in cmoon-elements/[id]/matchups.post.js). Flat
// top-level segment, same convention cmoon-enemy-member-special-attacks/[id].delete.js already
// uses for the identical reason: nothing else references a matchup row directly, so this needs
// no parent-scoped path.
import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const id = event.context.params?.id
  const row = await db.cMoonElementMatchup.findUnique({ where: { id } })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Matchup not found' })

  try {
    await db.cMoonElementMatchup.delete({ where: { id } })
  } catch (err) {
    if (err?.code === 'P2025') throw createError({ statusCode: 404, statusMessage: 'Matchup not found' })
    throw err
  }

  await logAdminChange(db, {
    userId: me.id, area: 'CMoonElementMatchup', key: `delete:${id}`,
    prevValue: { elementId: row.elementId, otherElementId: row.otherElementId, kind: row.kind, value: row.value },
    newValue: null,
  })

  return { ok: true }
})
