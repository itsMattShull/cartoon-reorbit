// server/api/admin/round-up-issues/[id].put.js
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { parseIssueBody } from '@/server/utils/roundUp'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const id = event.context.params?.id
  const issue = await db.roundUpIssue.findUnique({ where: { id } })
  if (!issue) throw createError({ statusCode: 404, statusMessage: 'Round-Up issue not found' })

  const body = await readBody(event)
  const parsed = parseIssueBody(body, issue)
  if (!parsed.ok) {
    throw createError({ statusCode: 400, statusMessage: parsed.message })
  }

  try {
    await db.roundUpIssue.update({ where: { id }, data: parsed.data })
  } catch (err) {
    if (err?.code === 'P2002') {
      throw createError({ statusCode: 409, statusMessage: 'An issue with that slug already exists' })
    }
    throw err
  }

  await logAdminChange(db, {
    userId: me.id,
    area: 'RoundUpIssue',
    key: `update:${id}`,
    prevValue: { title: issue.title, slug: issue.slug, active: issue.active, issueDate: issue.issueDate },
    newValue: { title: parsed.data.title, slug: parsed.data.slug, active: parsed.data.active, issueDate: parsed.data.issueDate },
  })

  return { ok: true, slug: parsed.data.slug }
})
