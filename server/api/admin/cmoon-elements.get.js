// server/api/admin/cmoon-elements.get.js
import { defineEventHandler } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const elements = await db.cMoonElement.findMany({
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    include: {
      matchupsFrom: { include: { otherElement: { select: { id: true, name: true, color: true } } } },
      _count: { select: { chosenByUsers: true, enemyMembers: true } },
    },
  })

  return {
    elements: elements.map(e => ({
      id: e.id,
      name: e.name,
      color: e.color,
      playerChoice: e.playerChoice,
      sortOrder: e.sortOrder,
      matchups: e.matchupsFrom.map(m => ({
        id: m.id,
        otherElementId: m.otherElementId,
        otherElementName: m.otherElement?.name || null,
        otherElementColor: m.otherElement?.color || null,
        kind: m.kind,
        value: m.value,
      })),
      playerUsageCount: e._count?.chosenByUsers ?? 0,
      enemyMemberUsageCount: e._count?.enemyMembers ?? 0,
    })),
  }
})
