// server/api/cmoon/[id]/prestige-rank-progress.get.js
// The caller's OWN progress up the prestige-exclusive Rank Ladder for THIS prestige cMoon (the
// SECOND ladder — see CMoonPrestigeRankTier's own schema comment). Mirrors rank-progress.get.js's
// shape/reasoning for the universal ladder: per-caller, never cacheable, its own lightweight
// endpoint. Unlike prestige-rank-claims.get.js (pending/unclaimed rows only, for the claim
// modal), this always returns the FULL ladder with each tier's reached/claimed state, so
// CMoonPrestigeRankLadderModal can show members the whole prestige ladder — same "full ladder +
// per-caller state" split rank-progress.get.js's own tiers/unclaimedRankRewards keep for the
// universal ladder.
import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { OG_GTOON_DISPLAY_SELECT } from '~/server/utils/ogGtoonDisplay'

export default defineEventHandler(async (event) => {
  const userId = event.context.userId
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Not authenticated' })

  const cMoonId = event.context.params?.id
  if (!cMoonId) throw createError({ statusCode: 400, statusMessage: 'Missing cMoon id' })

  const [me, cMoon, ranks] = await Promise.all([
    db.user.findUnique({ where: { id: userId }, select: { cMoonId: true, cMoonPoints: true } }),
    db.cMoon.findUnique({ where: { id: cMoonId }, select: { isPrestigeCMoon: true } }),
    db.cMoonPrestigeRank.findMany({
      where: { cMoonId },
      orderBy: { tier: { sortOrder: 'asc' } },
      select: {
        tier: {
          select: {
            id: true,
            name: true,
            sortOrder: true,
            pointThreshold: true,
            options: {
              orderBy: { sortOrder: 'asc' },
              select: {
                id: true,
                label: true,
                points: true,
                ctoons: { select: { quantity: true, ctoon: { select: { name: true, assetPath: true, ...OG_GTOON_DISPLAY_SELECT } } } },
                avatars: { select: { avatar: { select: { label: true, imagePath: true } } } },
                backgrounds: { select: { background: { select: { label: true, imagePath: true } } } },
                packs: { select: { quantity: true, pack: { select: { name: true, imagePath: true } } } },
              },
            },
          },
        },
      },
    }),
  ])

  const isMember = me?.cMoonId === cMoonId
  if (!cMoon?.isPrestigeCMoon) {
    return { isMember, isPrestigeCMoon: false, cMoonPoints: 0, tiers: [] }
  }

  const cMoonPoints = isMember ? (me?.cMoonPoints || 0) : 0

  // The caller's own reach/claim state per tier. CMoonPrestigeRankClaim is keyed by
  // (tierId, userId) only — not scoped to this cMoon (see that model's own schema comment) —
  // so a tier reached in an earlier prestige cMoon still shows reached/claimed here too.
  const tierIds = ranks.map(r => r.tier.id)
  const myClaims = tierIds.length
    ? await db.cMoonPrestigeRankClaim.findMany({
        where: { userId, tierId: { in: tierIds } },
        select: { tierId: true, claimedAt: true, optionId: true },
      })
    : []
  const claimByTier = new Map(myClaims.map(c => [c.tierId, c]))

  return {
    isMember,
    isPrestigeCMoon: true,
    cMoonPoints,
    tiers: ranks.map(r => {
      const t = r.tier
      const claim = claimByTier.get(t.id)
      return {
        id: t.id,
        name: t.name,
        sortOrder: t.sortOrder,
        pointThreshold: t.pointThreshold,
        reached: !!claim,
        claimed: !!claim?.claimedAt,
        claimedOptionId: claim?.optionId || null,
        options: t.options.map(o => ({
          id: o.id,
          label: o.label,
          points: o.points,
          ctoons: o.ctoons.map(c => ({ name: c.ctoon?.name, assetPath: c.ctoon?.assetPath, quantity: c.quantity })),
          avatars: o.avatars.map(a => ({ label: a.avatar?.label, imagePath: a.avatar?.imagePath })),
          backgrounds: o.backgrounds.map(b => ({ label: b.background?.label, imagePath: b.background?.imagePath })),
          packs: o.packs.map(p => ({ name: p.pack?.name, imagePath: p.pack?.imagePath, quantity: p.quantity })),
        })),
      }
    }),
  }
})
