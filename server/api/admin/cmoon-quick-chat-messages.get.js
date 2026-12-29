// server/api/admin/cmoon-quick-chat-messages.get.js — list every configured quick-chat line.
import { defineEventHandler } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const messages = await db.cMoonQuickChatMessage.findMany({
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    include: { assignedCMoons: { select: { cMoonId: true } } },
  })

  return {
    messages: messages.map(m => ({
      id: m.id, text: m.text, sortOrder: m.sortOrder, captainOnly: m.captainOnly,
      cMoonIds: m.assignedCMoons.map(a => a.cMoonId),
    })),
  }
})
