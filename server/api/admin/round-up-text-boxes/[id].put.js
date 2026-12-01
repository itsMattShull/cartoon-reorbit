// server/api/admin/round-up-text-boxes/[id].put.js
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { parseTextBoxBody } from '@/server/utils/roundUp'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const id = event.context.params?.id
  const textBox = await db.roundUpTextBox.findUnique({ where: { id } })
  if (!textBox) throw createError({ statusCode: 404, statusMessage: 'Text box not found' })

  const body = await readBody(event)
  const parsed = parseTextBoxBody(body, textBox)
  if (!parsed.ok) {
    throw createError({ statusCode: 400, statusMessage: parsed.message })
  }

  await db.roundUpTextBox.update({ where: { id }, data: parsed.data })

  await logAdminChange(db, {
    userId: me.id,
    area: 'RoundUpTextBox',
    key: `update:${id}`,
    prevValue: { text: textBox.text, xPercent: textBox.xPercent, yPercent: textBox.yPercent },
    newValue: { text: parsed.data.text, xPercent: parsed.data.xPercent, yPercent: parsed.data.yPercent },
  })

  return { ok: true }
})
