// server/api/admin/cmoon-prestige-rank-tiers.get.js — list the admin-defined prestige-exclusive
// rank ladder (see prisma/schema.prisma's CMoonPrestigeRankTier comment), each tier's reward
// options, and how many players have reached (and thus can't have an option removed out from
// under them — see cmoon-prestige-rank-tiers/[id].put.js) each one.
import { defineEventHandler } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const tiers = await db.cMoonPrestigeRankTier.findMany({
    orderBy: { sortOrder: 'asc' },
    include: {
      _count: { select: { ranks: true } },
      options: {
        orderBy: { sortOrder: 'asc' },
        include: {
          _count: { select: { claims: true } },
          ctoons: { select: { ctoonId: true, quantity: true, ctoon: { select: { name: true, assetPath: true } } } },
          avatars: { select: { avatarId: true, avatar: { select: { label: true } } } },
          backgrounds: { select: { backgroundId: true, background: { select: { label: true } } } },
          packs: { select: { packId: true, quantity: true, pack: { select: { name: true } } } },
        },
      },
    },
  })

  return {
    tiers: tiers.map(t => ({
      id: t.id,
      name: t.name,
      sortOrder: t.sortOrder,
      pointThreshold: t.pointThreshold,
      // How many prestige cMoons currently mirror this tier — purely informational (lets the
      // admin see at a glance whether any prestige cMoon exists yet to apply it to).
      prestigeCMoonCount: t._count.ranks,
      options: t.options.map(o => ({
        id: o.id,
        label: o.label,
        points: o.points,
        sortOrder: o.sortOrder,
        ctoons: o.ctoons.map(c => ({ ctoonId: c.ctoonId, quantity: c.quantity, name: c.ctoon?.name, assetPath: c.ctoon?.assetPath })),
        avatars: o.avatars.map(a => ({ avatarId: a.avatarId, label: a.avatar?.label })),
        backgrounds: o.backgrounds.map(b => ({ backgroundId: b.backgroundId, label: b.background?.label })),
        packs: o.packs.map(p => ({ packId: p.packId, quantity: p.quantity, name: p.pack?.name })),
        // Claimed-or-pending holder count — removing this option from the tier's list is blocked
        // server-side once this is above zero (see [id].put.js).
        claimCount: o._count.claims,
      })),
    })),
  }
})
