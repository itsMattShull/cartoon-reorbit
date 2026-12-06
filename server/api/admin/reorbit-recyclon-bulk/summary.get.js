// server/api/admin/reorbit-recyclon-bulk/summary.get.js
//
// Lists, grouped by cToon, how many copies the Official account currently holds that an admin
// could bulk-recycle right now (server/api/admin/reorbit-recyclon-bulk/recycle-stream.post.js) —
// e.g. insta-bid wins, dissolve payouts, give-to-official grants. Deliberately excludes copies
// already recycled by a player (UserCtoon.isRecycled true — see that column's own schema comment:
// the Official account's own non-recycled cToons always have this false) since those already
// reduced Ctoon.recyclonRecycledCount once; bulk-recycling them again would double-count.
//
// "Eligible" here must mean exactly the same thing recycle-stream.post.js will actually process,
// or an admin could confirm "Recycle all N" from this count and have more than N copies silently
// recycled. An active auction or a pending trade is a real hold and excluded from the count below
// (recycle-stream.post.js skips those too, it never touches them). A copy merely sitting in a
// not-yet-launched featured-auction queue (DissolveAuctionQueue, or an AuctionOnly row with
// isStarted:false — no real Auction/Bid exists yet for either) is NOT excluded: recycle-stream.post.js
// cancels that queue entry and recycles the copy, so it counts as eligible here too.
import { defineEventHandler } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'
import { getOfficialUsername } from '@/server/utils/systemAccounts'
import { getCirculatingCount } from '@/server/utils/recyclonRecycle'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const officialUsername = getOfficialUsername()
  const official = await db.user.findUnique({ where: { username: officialUsername }, select: { id: true } })
  if (!official) return { items: [] }

  const baseRows = await db.userCtoon.findMany({
    where: { userId: official.id, burnedAt: null, isRecycled: false },
    select: { id: true, ctoonId: true }
  })
  if (!baseRows.length) return { items: [] }

  const allIds = baseRows.map(r => r.id)
  const [activeAuctionRows, pendingTradeRows] = await Promise.all([
    db.auction.findMany({ where: { userCtoonId: { in: allIds }, status: 'ACTIVE' }, select: { userCtoonId: true } }),
    db.tradeOfferCtoon.findMany({ where: { userCtoonId: { in: allIds }, tradeOffer: { status: 'PENDING' } }, select: { userCtoonId: true } })
  ])
  const lockedIds = new Set([
    ...activeAuctionRows.map(r => r.userCtoonId),
    ...pendingTradeRows.map(r => r.userCtoonId)
  ])

  const eligibleCountByCtoon = new Map()
  for (const row of baseRows) {
    if (lockedIds.has(row.id)) continue
    eligibleCountByCtoon.set(row.ctoonId, (eligibleCountByCtoon.get(row.ctoonId) || 0) + 1)
  }
  if (!eligibleCountByCtoon.size) return { items: [] }

  const ctoons = await db.ctoon.findMany({
    where: { id: { in: [...eligibleCountByCtoon.keys()] } },
    select: { id: true, name: true, assetPath: true, rarity: true, totalMinted: true, recyclonRecycledCount: true }
  })

  const items = ctoons
    .map(c => ({
      ctoonId: c.id,
      name: c.name,
      assetPath: c.assetPath,
      rarity: c.rarity,
      circulatingCount: getCirculatingCount(c),
      eligibleCount: eligibleCountByCtoon.get(c.id) || 0
    }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))

  return { items }
})
