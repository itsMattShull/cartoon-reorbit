// Public: which games are switched off. Page middleware (middleware/game-on.js) asks before
// opening a game. Exposes the slots and nothing else.
import { defineEventHandler, setHeader } from 'h3'
import { prisma as db } from '@/server/prisma'
import { switchedOffSlots } from '@/server/utils/gameSwitches'

export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  return { off: await switchedOffSlots(db) }
})
