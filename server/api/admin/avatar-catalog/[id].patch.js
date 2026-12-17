// server/api/admin/avatar-catalog/[id].patch.js — update an Avatar catalog row's label/
// visibility from the standalone "Upload Avatar" admin tool. Mirrors
// server/api/admin/backgrounds/[id].patch.js.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { grantAvatarToOfficialAccount } from '@/server/utils/systemAccounts'

const VALID_VISIBILITY = ['PUBLIC', 'NORMAL', 'CODE_ONLY', 'OFFICIAL_ONLY']

export default defineEventHandler(async (event) => {
  assertSameOrigin(event)
  const me = await requireAdmin(event)

  const id = event.context.params?.id
  const body = await readBody(event)
  const updates = {}

  if ('visibility' in body) {
    if (!VALID_VISIBILITY.includes(body.visibility)) {
      throw createError({ statusCode: 400, statusMessage: 'visibility must be PUBLIC, NORMAL, CODE_ONLY, or OFFICIAL_ONLY' })
    }
    updates.visibility = body.visibility
  }

  if ('label' in body) {
    updates.label = body.label?.trim().slice(0, 100) || null
  }

  if (Object.keys(updates).length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'Nothing to update' })
  }

  const avatar = await db.avatar.findUnique({ where: { id } })
  if (!avatar) throw createError({ statusCode: 404, statusMessage: 'Avatar not found' })

  const updated = await db.avatar.update({ where: { id }, data: updates })

  if (updates.visibility === 'OFFICIAL_ONLY') {
    await grantAvatarToOfficialAccount(db, updated.id)
  }

  for (const [key, newValue] of Object.entries(updates)) {
    await logAdminChange(db, {
      userId: me.id,
      area: 'Avatar',
      key,
      prevValue: avatar[key],
      newValue
    })
  }

  return { id: updated.id, label: updated.label, visibility: updated.visibility }
})
