// server/api/cmoon/quick-chat-messages.get.js
// Lists admin-configured CMoonQuickChatMessage rows this player is eligible to send, for the
// quick-chat picker on the raid lobby/battle screen (pages/cmoon-raid/[id].vue). Any logged-in
// player — these are the canned lines everyone in a raid is meant to be able to fire off, nothing
// admin-only about reading the list. "Eligible" = the message has no cMoon assignment at all
// (unrestricted, see CMoonQuickChatMessage.assignedCMoons' own schema comment) OR is assigned to
// this player's own CURRENT cMoonId — a player with no cMoon only ever sees unrestricted messages.
// A captainOnly message additionally requires this player be a CURRENT CMoonCaptain of that same
// cMoonId — see CMoonQuickChatMessage.captainOnly's own schema comment. This is the picker-display
// filter only; cmoonRaidSocket.js's own quickChat handler re-checks both conditions server-side
// before actually broadcasting anything (never trust the client).
import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'

export default defineEventHandler(async (event) => {
  const userId = event.context.userId
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Not authenticated' })

  const user = await db.user.findUnique({ where: { id: userId }, select: { cMoonId: true } })
  const isCaptain = user?.cMoonId
    ? !!(await db.cMoonCaptain.findUnique({ where: { cMoonId_userId: { cMoonId: user.cMoonId, userId } } }))
    : false

  const messages = await db.cMoonQuickChatMessage.findMany({
    where: {
      AND: [
        {
          OR: [
            { assignedCMoons: { none: {} } },
            ...(user?.cMoonId ? [{ assignedCMoons: { some: { cMoonId: user.cMoonId } } }] : []),
          ],
        },
        { OR: [{ captainOnly: false }, ...(isCaptain ? [{ captainOnly: true }] : [])] },
      ],
    },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, text: true },
  })

  return { messages }
})
