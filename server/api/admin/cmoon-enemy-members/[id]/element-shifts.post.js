// server/api/admin/cmoon-enemy-members/[id]/element-shifts.post.js — add ONE mid-fight element-
// shift rule to an enemy member (solo or raid boss). See CMoonEnemyElementShift's own schema
// comment — many rows allowed per member, same add-one/remove-one shape as special-attacks.post.js's
// own comment explains for CMoonEnemyMemberSpecialAttack: each row fires independently, so there's
// nothing a whole-list write would keep consistent that a single-row write can't.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { parseElementShiftBody } from '@/server/utils/cmoonEnemy'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const enemyMemberId = event.context.params?.id
  const member = await db.cMoonEnemyMember.findUnique({ where: { id: enemyMemberId }, select: { id: true } })
  if (!member) throw createError({ statusCode: 404, statusMessage: 'Enemy member not found' })

  const body = await readBody(event)
  const parsed = parseElementShiftBody(body)
  if (!parsed.ok) throw createError({ statusCode: 400, statusMessage: parsed.message })

  const toElement = await db.cMoonElement.count({ where: { id: parsed.data.toElementId } })
  if (!toElement) throw createError({ statusCode: 404, statusMessage: 'Target element not found' })

  let created
  try {
    created = await db.cMoonEnemyElementShift.create({ data: { enemyMemberId, ...parsed.data } })
  } catch (err) {
    // The enemy or the target element was deleted by a concurrent request — same P2003 race shape
    // every other add-one admin endpoint in this feature already handles.
    if (err?.code === 'P2003') {
      throw createError({ statusCode: 409, statusMessage: 'The enemy or the target element was deleted by another request — reload and try again' })
    }
    throw err
  }

  await logAdminChange(db, {
    userId: me.id,
    area: 'CMoonEnemyElementShift',
    key: `create:${created.id}`,
    prevValue: null,
    newValue: { id: created.id, enemyMemberId, ...parsed.data },
  })

  return { id: created.id }
})
