// server/api/admin/cmoon-enemy-element-shifts/[id].delete.js — remove ONE mid-fight element-shift
// rule (the "remove" half of the add/remove pair in
// cmoon-enemy-members/[id]/element-shifts.post.js). Flat top-level segment, same convention
// cmoon-enemy-member-special-attacks/[id].delete.js already uses for the identical reason:
// nothing else references a shift row directly, so this needs no parent-scoped path. No usage
// guard beyond the row itself — a fired shift's toElement name/color is read live off
// CMoonElement through this join at the moment it fires, never snapshotted onto the row, so it's
// a pure leaf config row.
import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const id = event.context.params?.id
  const row = await db.cMoonEnemyElementShift.findUnique({ where: { id } })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Element shift not found' })

  try {
    await db.cMoonEnemyElementShift.delete({ where: { id } })
  } catch (err) {
    if (err?.code === 'P2025') throw createError({ statusCode: 404, statusMessage: 'Element shift not found' })
    throw err
  }

  await logAdminChange(db, {
    userId: me.id,
    area: 'CMoonEnemyElementShift',
    key: `delete:${id}`,
    prevValue: { enemyMemberId: row.enemyMemberId, trigger: row.trigger, value: row.value, toElementId: row.toElementId },
    newValue: null,
  })

  return { ok: true }
})
