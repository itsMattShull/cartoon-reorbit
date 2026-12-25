// server/api/admin/cmoon-quick-chat-messages/[id].delete.js — remove one quick-chat line. A pure
// leaf config row (nothing else references it, same as cmoon-enemy-rewards/[id].delete.js) — no
// uploaded file to unlink, unlike cmoon-enemy-taunts/[id].delete.js.
import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const id = event.context.params?.id
  const message = await db.cMoonQuickChatMessage.findUnique({ where: { id } })
  if (!message) throw createError({ statusCode: 404, statusMessage: 'Quick-chat message not found' })

  try {
    await db.cMoonQuickChatMessage.delete({ where: { id } })
  } catch (err) {
    if (err?.code === 'P2025') {
      throw createError({ statusCode: 404, statusMessage: 'Quick-chat message not found' })
    }
    throw err
  }

  await logAdminChange(db, {
    userId: me.id,
    area: 'CMoonQuickChatMessage',
    key: `delete:${id}`,
    prevValue: { text: message.text, sortOrder: message.sortOrder },
    newValue: null,
  })

  return { ok: true }
})
