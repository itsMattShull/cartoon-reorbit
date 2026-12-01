// server/api/admin/round-up-pages/[id].put.js
// Caption text/toggle and reorder — never the image, which is its own dedicated
// [id]/image.post.js, same separation server/api/admin/encyclopedia-entries/[id].put.js keeps
// from its own sibling image upload endpoint.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { parsePageBody } from '@/server/utils/roundUp'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const id = event.context.params?.id
  const page = await db.roundUpPage.findUnique({ where: { id } })
  if (!page) throw createError({ statusCode: 404, statusMessage: 'Round-Up page not found' })

  const body = await readBody(event)
  const parsed = parsePageBody(body, page)
  if (!parsed.ok) {
    throw createError({ statusCode: 400, statusMessage: parsed.message })
  }

  await db.roundUpPage.update({ where: { id }, data: parsed.data })

  await logAdminChange(db, {
    userId: me.id,
    area: 'RoundUpPage',
    key: `update:${id}`,
    prevValue: { captionText: page.captionText, captionEnabled: page.captionEnabled, sortOrder: page.sortOrder },
    newValue: parsed.data,
  })

  return { ok: true }
})
