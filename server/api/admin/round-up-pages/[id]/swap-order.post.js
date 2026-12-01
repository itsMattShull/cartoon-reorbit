// server/api/admin/round-up-pages/[id]/swap-order.post.js
// Swaps this page's sortOrder with another page's in ONE transaction — the admin "move up/move
// down" buttons used to fire two separate PUT /round-up-pages/:id requests to do this, which left
// a window where one could succeed and the other fail (a network blip, a transient DB error),
// leaving two pages sharing the same sortOrder with nothing to roll it back. Requires both pages
// belong to the same issue, so a stale client can't be tricked into reordering across issues.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const id = event.context.params?.id
  const body = await readBody(event)
  const otherId = body?.otherPageId
  if (typeof otherId !== 'string' || !otherId) {
    throw createError({ statusCode: 400, statusMessage: 'otherPageId is required' })
  }
  if (otherId === id) {
    throw createError({ statusCode: 400, statusMessage: 'Cannot swap a page with itself' })
  }

  const [page, other] = await Promise.all([
    db.roundUpPage.findUnique({ where: { id } }),
    db.roundUpPage.findUnique({ where: { id: otherId } }),
  ])
  if (!page || !other) throw createError({ statusCode: 404, statusMessage: 'Round-Up page not found' })
  if (page.issueId !== other.issueId) {
    throw createError({ statusCode: 400, statusMessage: 'Both pages must belong to the same issue' })
  }

  await db.$transaction([
    db.roundUpPage.update({ where: { id: page.id }, data: { sortOrder: other.sortOrder } }),
    db.roundUpPage.update({ where: { id: other.id }, data: { sortOrder: page.sortOrder } }),
  ])

  await logAdminChange(db, {
    userId: me.id,
    area: 'RoundUpPage',
    key: `swap-order:${page.id}:${other.id}`,
    prevValue: { [page.id]: page.sortOrder, [other.id]: other.sortOrder },
    newValue: { [page.id]: other.sortOrder, [other.id]: page.sortOrder },
  })

  return { ok: true, sortOrder: other.sortOrder, otherSortOrder: page.sortOrder }
})
