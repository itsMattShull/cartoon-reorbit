// server/api/admin/cmoon-elements/[id].put.js
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { parseElementBody } from '@/server/utils/cmoonElement'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const id = event.context.params?.id
  const element = await db.cMoonElement.findUnique({ where: { id } })
  if (!element) throw createError({ statusCode: 404, statusMessage: 'Element not found' })

  const body = await readBody(event)
  const parsed = parseElementBody(body, element)
  if (!parsed.ok) throw createError({ statusCode: 400, statusMessage: parsed.message })

  try {
    await db.cMoonElement.update({ where: { id }, data: parsed.data })
  } catch (err) {
    if (err?.code === 'P2002') {
      throw createError({ statusCode: 409, statusMessage: 'An element with that name already exists' })
    }
    throw err
  }

  await logAdminChange(db, { userId: me.id, area: 'CMoonElement', key: `update:${id}`, prevValue: { name: element.name }, newValue: { name: parsed.data.name } })

  return { ok: true }
})
