// server/api/cmoon/[id]/prestige-rank-claims.get.js
// The caller's own pending (reached-but-not-yet-claimed) rewards on the prestige-exclusive rank
// ladder (see CMoonPrestigeRankTier/CMoonPrestigeRankClaim's own schema comments) for THIS cMoon
// — only ever non-empty when the caller is a current member of a cMoon flagged isPrestigeCMoon.
// Mirrors rank-progress.get.js's own "per-caller, never cacheable" shape/reasoning, kept as its
// own endpoint (not folded into rank-progress.get.js) since this ladder is a deliberately
// separate, self-contained system — see CMoonPrestigeRankTier's own schema comment.
import { defineEventHandler, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { OG_GTOON_DISPLAY_SELECT } from '~/server/utils/ogGtoonDisplay'

export default defineEventHandler(async (event) => {
  const userId = event.context.userId
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Not authenticated' })

  const cMoonId = event.context.params?.id
  if (!cMoonId) throw createError({ statusCode: 400, statusMessage: 'Missing cMoon id' })

  const me = await db.user.findUnique({ where: { id: userId }, select: { cMoonId: true } })
  const cMoon = await db.cMoon.findUnique({ where: { id: cMoonId }, select: { isPrestigeCMoon: true, name: true } })
  const isMember = me?.cMoonId === cMoonId
  if (!isMember || !cMoon?.isPrestigeCMoon) return { claims: [] }

  const pending = await db.cMoonPrestigeRankClaim.findMany({
    where: { userId, claimedAt: null, tier: { ranks: { some: { cMoonId } } } },
    orderBy: { tier: { sortOrder: 'asc' } },
    select: {
      id: true,
      tierId: true,
      reachedAt: true,
      tier: {
        select: {
          name: true,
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
  })

  return {
    claims: pending.map(c => ({
      tierId: c.tierId,
      rankName: c.tier.name,
      pointThreshold: c.tier.pointThreshold,
      reachedAt: c.reachedAt,
      options: c.tier.options.map(o => ({
        id: o.id,
        label: o.label,
        points: o.points,
        ctoons: o.ctoons.map(c2 => ({ name: c2.ctoon?.name, assetPath: c2.ctoon?.assetPath, quantity: c2.quantity })),
        avatars: o.avatars.map(a => ({ label: a.avatar?.label, imagePath: a.avatar?.imagePath })),
        backgrounds: o.backgrounds.map(b => ({ label: b.background?.label, imagePath: b.background?.imagePath })),
        packs: o.packs.map(p => ({ name: p.pack?.name, imagePath: p.pack?.imagePath, quantity: p.quantity })),
      })),
    })),
  }
})
