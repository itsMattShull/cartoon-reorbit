// server/api/cmoon/elements.get.js
// Lists every CMoonElement an admin has opted into player choice (playerChoice: true — see
// that column's own schema comment), for the "Choose cMoon Element" picker on the settings page
// (pages/settings.vue). Name/color only — nothing here reveals anything the battle/raid UI
// doesn't already show once a player has it equipped.
import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'

export default defineEventHandler(async (event) => {
  const userId = event.context.userId
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Not authenticated' })

  const elements = await db.cMoonElement.findMany({
    where: { playerChoice: true },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    select: { id: true, name: true, color: true },
  })

  return { elements }
})
