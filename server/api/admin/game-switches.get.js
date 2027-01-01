import { defineEventHandler } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'
import { listGameSwitches } from '@/server/utils/gameSwitches'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  return { games: await listGameSwitches(db) }
})
