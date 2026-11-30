// server/api/admin/round-up-issues/[id].get.js
// Full issue detail for the admin editor — pages and their text boxes, both ordered.
import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const id = event.context.params?.id
  const issue = await db.roundUpIssue.findUnique({
    where: { id },
    include: {
      pages: {
        orderBy: { sortOrder: 'asc' },
        include: { textBoxes: { orderBy: { sortOrder: 'asc' } } },
      },
    },
  })
  if (!issue) throw createError({ statusCode: 404, statusMessage: 'Round-Up issue not found' })

  return issue
})
