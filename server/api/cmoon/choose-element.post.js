// server/api/cmoon/choose-element.post.js
// Sets (or clears) the caller's own cMoon Element choice — see User.chosenElementId's own schema
// comment. Mirrors choose-special-attack.post.js's own shape: a null body clears the choice
// (the player simply has no element — unlike a special attack, there is no cMoon-level default
// to fall back to); a non-null id must point at an element that currently has playerChoice: true.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  assertSameOrigin(event)

  const userId = event.context.userId
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Not authenticated' })

  const body = await readBody(event)
  const elementId = body?.elementId ? String(body.elementId) : null

  if (elementId) {
    const element = await db.cMoonElement.findUnique({ where: { id: elementId }, select: { playerChoice: true } })
    if (!element || !element.playerChoice) {
      throw createError({ statusCode: 403, statusMessage: 'That element is not available to choose' })
    }
  }

  await db.user.update({ where: { id: userId }, data: { chosenElementId: elementId } })

  return { success: true, chosenElementId: elementId }
})
