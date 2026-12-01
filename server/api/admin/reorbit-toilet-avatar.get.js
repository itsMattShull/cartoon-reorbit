// server/api/admin/reorbit-toilet-avatar.get.js — the ReOrbit Toilet account's current avatar
// filename plus the full avatar catalog (every file in public/avatars, restricted or free) — same
// listing GET /api/avatars builds for a real player, minus the ownership filter: this is a system
// account under full admin control, not a player's own unlocked set.
import { defineEventHandler, createError } from 'h3'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'
import { getToiletUsername } from '@/server/utils/toiletFlush'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const toiletUsername = getToiletUsername()
  const [toilet, files] = await Promise.all([
    db.user.findUnique({ where: { username: toiletUsername }, select: { avatar: true } }),
    fs.readdir(path.resolve('public/avatars'))
  ])
  if (!toilet) throw createError({ statusCode: 400, statusMessage: `ReOrbit Toilet account not found: ${toiletUsername}` })

  const avatars = files.filter(f => /\.(png|jpe?g|gif)$/i.test(f)).sort()

  return { avatar: toilet.avatar || null, avatars }
})
