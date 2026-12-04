// server/api/admin/cmoon-elements/[id].delete.js
// Unlike cmoon-special-attacks' own DELETE (onDelete: Restrict, needs a usage guard before it can
// even attempt the delete), CMoonElement's relations are all onDelete: SetNull/Cascade (see that
// model's own schema comment) — a player's chosenElementId and an enemy's own elementId simply
// clear themselves, and this element's own matchup rows (both directions) are cleaned up
// automatically. So there is nothing to block here; the usage counts below are purely informational,
// echoed back so the admin UI can warn "N players/enemies will lose this" without a second
// round-trip, same spirit as cmoon-special-attacks' own pre-delete count query, just non-blocking.
import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const id = event.context.params?.id
  const element = await db.cMoonElement.findUnique({
    where: { id },
    include: { _count: { select: { chosenByUsers: true, enemyMembers: true } } },
  })
  if (!element) throw createError({ statusCode: 404, statusMessage: 'Element not found' })

  try {
    await db.cMoonElement.delete({ where: { id } })
  } catch (err) {
    if (err?.code === 'P2025') throw createError({ statusCode: 404, statusMessage: 'Element not found' })
    throw err
  }

  await logAdminChange(db, {
    userId: me.id, area: 'CMoonElement', key: `delete:${id}`,
    prevValue: { name: element.name, playerUsageCount: element._count?.chosenByUsers ?? 0, enemyMemberUsageCount: element._count?.enemyMembers ?? 0 },
    newValue: null,
  })

  return {
    ok: true,
    playerUsageCount: element._count?.chosenByUsers ?? 0,
    enemyMemberUsageCount: element._count?.enemyMembers ?? 0,
  }
})
