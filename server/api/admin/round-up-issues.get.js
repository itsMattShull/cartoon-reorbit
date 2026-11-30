// server/api/admin/round-up-issues.get.js
import { defineEventHandler } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const issues = await db.roundUpIssue.findMany({
    orderBy: [{ issueDate: 'desc' }, { title: 'asc' }],
    include: { _count: { select: { pages: true } } },
  })

  return {
    issues: issues.map(i => ({
      id: i.id,
      title: i.title,
      slug: i.slug,
      issueDate: i.issueDate,
      active: i.active,
      pageCount: i._count.pages,
      updatedAt: i.updatedAt,
    })),
  }
})
