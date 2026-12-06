// server/api/admin/cmoon-elements/[id]/matchups.post.js — add ONE weak-to/strong-against row to
// an element, FROM its own point of view (see CMoonElementMatchup's own schema comment). Same
// add-one/remove-one shape as cmoon-enemy-members/[id]/special-attacks.post.js's own comment
// explains for CMoonEnemyMemberSpecialAttack — each row is independent, nothing a whole-list
// write would keep consistent that a single-row write can't.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { parseElementMatchupBody } from '@/server/utils/cmoonElement'
import { requireAdmin, assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  const me = await requireAdmin(event)
  assertSameOrigin(event)

  const elementId = event.context.params?.id
  const element = await db.cMoonElement.findUnique({ where: { id: elementId }, select: { id: true } })
  if (!element) throw createError({ statusCode: 404, statusMessage: 'Element not found' })

  const body = await readBody(event)
  const parsed = parseElementMatchupBody(body)
  if (!parsed.ok) throw createError({ statusCode: 400, statusMessage: parsed.message })

  // An element matched against itself has no sensible meaning (and would otherwise always
  // resolve as both the attacker's and defender's own row in resolveElementalMultiplierPercent,
  // double-applying for no reason) — checked here rather than in parseElementMatchupBody, which
  // has no way to know elementId (it only ever sees the BODY, never the URL param).
  if (parsed.data.otherElementId === elementId) {
    throw createError({ statusCode: 400, statusMessage: 'An element cannot have a matchup against itself' })
  }

  const other = await db.cMoonElement.count({ where: { id: parsed.data.otherElementId } })
  if (!other) throw createError({ statusCode: 404, statusMessage: 'The other element was not found' })

  let created
  try {
    created = await db.cMoonElementMatchup.create({ data: { elementId, ...parsed.data } })
  } catch (err) {
    // Already has a row of this exact kind against this exact other element — same unique-
    // constraint race shape every other add-one admin endpoint in this codebase already handles
    // (see cmoon-enemy-members/[id]/special-attacks.post.js's own P2002 catch). The admin UI
    // deletes the old row and adds a new one to "edit" a value, rather than this endpoint
    // supporting an upsert.
    if (err?.code === 'P2002') {
      throw createError({ statusCode: 409, statusMessage: 'This element already has a matchup of that kind against that element' })
    }
    if (err?.code === 'P2003') {
      throw createError({ statusCode: 409, statusMessage: 'One of these elements was deleted by another request — reload and try again' })
    }
    throw err
  }

  await logAdminChange(db, {
    userId: me.id, area: 'CMoonElementMatchup', key: `create:${created.id}`,
    prevValue: null, newValue: { id: created.id, elementId, ...parsed.data },
  })

  return { id: created.id }
})
