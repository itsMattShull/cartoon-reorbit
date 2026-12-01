// server/api/admin/cmoons/[id]/poll-options/[optionId].delete.js
// Removes one nomination (a CMoonPollOption) from a NOMINATION-mode poll, cascading its
// CMoonPollNomination rows — the lightweight moderation this feature offers instead of a full
// review queue: an admin can drop a bad/duplicate submission any time before (or during) voting.
// Not available for a STANDARD poll — its options are admin-authored to begin with, and removing
// one mid-poll isn't part of that flow (use "Replace Poll" there instead).
import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'
import { invalidatePollResults } from '@/server/utils/cmoon'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const cMoonId = event.context.params?.id
  const optionId = event.context.params?.optionId
  if (!cMoonId || !optionId) throw createError({ statusCode: 400, statusMessage: 'Missing cMoon or option id' })

  const option = await db.cMoonPollOption.findUnique({
    where: { id: optionId },
    select: { id: true, label: true, pollId: true, poll: { select: { cMoonId: true, mode: true } } },
  })
  if (!option || option.poll.cMoonId !== cMoonId) throw createError({ statusCode: 404, statusMessage: 'Nomination not found' })
  if (option.poll.mode !== 'NOMINATION') throw createError({ statusCode: 400, statusMessage: 'Only nominations on a NOMINATION poll can be removed this way' })

  await db.cMoonPollOption.delete({ where: { id: option.id } })
  invalidatePollResults(option.pollId)

  await logAdminChange(db, { userId: me.id, area: `cMoon:${cMoonId}`, key: 'poll-nomination', prevValue: option.label, newValue: null })

  return { ok: true }
})
