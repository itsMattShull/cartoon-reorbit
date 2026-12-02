// server/api/admin/reorbit-recyclon-avatar.get.js — the ReOrbit Recyclon account's current avatar
// filename plus the full avatar catalog (every file in public/avatars, restricted or free) — same
// listing GET /api/avatars builds for a real player, minus the ownership filter: this is a system
// account under full admin control, not a player's own unlocked set.
import { defineEventHandler, createError } from 'h3'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'
import { getRecyclonUsername } from '@/server/utils/recyclonRecycle'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const recyclonUsername = getRecyclonUsername()
  const [recyclon, files] = await Promise.all([
    db.user.findUnique({ where: { username: recyclonUsername }, select: { avatar: true } }),
    fs.readdir(path.resolve('public/avatars'))
  ])
  if (!recyclon) throw createError({ statusCode: 400, statusMessage: `ReOrbit Recyclon account not found: ${recyclonUsername}` })

  const avatars = files.filter(f => /\.(png|jpe?g|gif)$/i.test(f)).sort()

  return { avatar: recyclon.avatar || null, avatars }
})
