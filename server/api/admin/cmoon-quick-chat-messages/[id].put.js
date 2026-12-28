// server/api/admin/cmoon-quick-chat-messages/[id].put.js — edit a quick-chat line's text/order.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { parseQuickChatMessageBody, parseQuickChatCMoonIds } from '@/server/utils/cmoonQuickChat'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const id = event.context.params?.id
  const message = await db.cMoonQuickChatMessage.findUnique({
    where: { id },
    include: { assignedCMoons: { select: { cMoonId: true } } },
  })
  if (!message) throw createError({ statusCode: 404, statusMessage: 'Quick-chat message not found' })

  const body = await readBody(event)
  const parsed = parseQuickChatMessageBody(body, message)
  if (!parsed.ok) {
    throw createError({ statusCode: 400, statusMessage: parsed.message })
  }

  const prevCMoonIds = message.assignedCMoons.map(a => a.cMoonId)
  // Omitted (or explicitly null) means "leave the current assignment alone" — same "no opinion"
  // convention parseQuickChatMessageBody's own text/sortOrder fields already use.
  const replacingCMoonIds = body?.cMoonIds != null
  let cMoonIds = prevCMoonIds
  if (replacingCMoonIds) {
    const cMoonIdsParsed = parseQuickChatCMoonIds(body.cMoonIds)
    if (!cMoonIdsParsed.ok) {
      throw createError({ statusCode: 400, statusMessage: cMoonIdsParsed.message })
    }
    cMoonIds = cMoonIdsParsed.cMoonIds
    if (cMoonIds.length) {
      const count = await db.cMoon.count({ where: { id: { in: cMoonIds } } })
      if (count !== cMoonIds.length) throw createError({ statusCode: 400, statusMessage: 'One or more cMoons do not exist' })
    }
  }

  await db.$transaction(async (tx) => {
    await tx.cMoonQuickChatMessage.update({ where: { id }, data: parsed.data })
    if (replacingCMoonIds) {
      await tx.cMoonQuickChatMessageCMoon.deleteMany({ where: { messageId: id } })
      if (cMoonIds.length) {
        await tx.cMoonQuickChatMessageCMoon.createMany({
          data: cMoonIds.map(cMoonId => ({ messageId: id, cMoonId })),
        })
      }
    }
  })

  await logAdminChange(db, {
    userId: me.id,
    area: 'CMoonQuickChatMessage',
    key: `update:${id}`,
    prevValue: { text: message.text, sortOrder: message.sortOrder, cMoonIds: prevCMoonIds },
    newValue: { ...parsed.data, cMoonIds },
  })

  return { ok: true }
})
