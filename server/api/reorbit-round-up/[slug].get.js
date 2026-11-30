// server/api/reorbit-round-up/[slug].get.js
// Public single-issue lookup by slug. An inactive issue, or a slug matching no issue at all,
// returns the same 404 either way — same "never reveal deactivated vs. never-existed" stance as
// server/api/encyclopedia/[slug].get.js.
import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'

export default defineEventHandler(async (event) => {
  const slug = event.context.params?.slug
  const issue = slug
    ? await db.roundUpIssue.findUnique({
        where: { slug },
        include: {
          pages: {
            orderBy: { sortOrder: 'asc' },
            include: { textBoxes: { orderBy: { sortOrder: 'asc' } } },
          },
        },
      })
    : null
  if (!issue || !issue.active) {
    throw createError({ statusCode: 404, statusMessage: 'Round-Up issue not found' })
  }

  return {
    title: issue.title,
    slug: issue.slug,
    issueDate: issue.issueDate,
    pages: issue.pages.map(p => ({
      id: p.id,
      imagePath: p.imagePath,
      caption: p.captionEnabled ? p.captionText : '',
      textBoxes: p.textBoxes.map(tb => ({
        id: tb.id,
        text: tb.text,
        xPercent: tb.xPercent,
        yPercent: tb.yPercent,
        widthPercent: tb.widthPercent,
        heightPercent: tb.heightPercent,
        fontSizePx: tb.fontSizePx,
        color: tb.color,
      })),
    })),
  }
})
