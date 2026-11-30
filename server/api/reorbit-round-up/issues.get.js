// server/api/reorbit-round-up/issues.get.js
// Public, unauthenticated list of active issues — backs the Round-Up index. Deliberately
// lightweight: just enough to render the index cards (title, slug, date, cover image from the
// issue's first page), same reasoning server/api/encyclopedia/entries.get.js gives for leaving
// out full body content.
import { defineEventHandler } from 'h3'
import { prisma as db } from '@/server/prisma'

export default defineEventHandler(async () => {
  const issues = await db.roundUpIssue.findMany({
    where: { active: true },
    orderBy: [{ issueDate: 'desc' }, { title: 'asc' }],
    select: {
      title: true,
      slug: true,
      issueDate: true,
      pages: { orderBy: { sortOrder: 'asc' }, take: 1, select: { imagePath: true } },
    },
  })

  return {
    issues: issues.map(i => ({
      title: i.title,
      slug: i.slug,
      issueDate: i.issueDate,
      coverImagePath: i.pages[0]?.imagePath || null,
    })),
  }
})
