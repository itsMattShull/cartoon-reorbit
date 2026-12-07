// File: server/api/my-auctions.get.js

import { defineEventHandler, getRequestHeader, getQuery, createError } from 'h3'
import { prisma } from '@/server/prisma'
import { encodeUserCtoonId } from '@/server/utils/userCtoonToken'
import { PACK_ITEM_OWNER_SELECT, packItemFields, packOwnerFlags } from '~/server/utils/auctionItem'
import { OG_GTOON_DISPLAY_SELECT, ogGtoonDisplay } from '~/server/utils/ogGtoonDisplay'
import { parseListFilterQuery, matchesPriceAndEdition } from '~/server/utils/auctionListFilters'

function normalizeListParam(value) {
  if (Array.isArray(value)) {
    return value.map(v => String(v).trim()).filter(Boolean)
  }
  if (typeof value === 'string') {
    return value.split(',').map(v => v.trim()).filter(Boolean)
  }
  return []
}

function isTruthy(value) {
  return ['1', 'true', 'yes'].includes(String(value).toLowerCase())
}

function applyAuctionFilters(items, filters) {
  const term = (filters.search || '').toLowerCase().trim()
  const setFilter = filters.sets || []
  const requireGtoons = filters.gtoonsOnly
  const seriesFilter = filters.series || []
  const rarityFilter = filters.rarities || []
  const ownedFilter = filters.owned || ''
  const requireFeatured = filters.featuredOnly
  const requireBids = filters.hasBidsOnly
  const wishlistSet = filters.wishlistSet || null
  // '__none__' means "cToons with no cMoon assigned"; any other non-empty value is a cMoon id.
  const cMoonFilter = filters.cMoon || ''

  // 'PACK' | 'CTOON' | '' (both). Any cToon-only filter drops packs on its own (a pack has no rarity/set/series).
  const typeFilter = filters.type || ''

  return items.filter(item => {
    if (!item) return false
    if (typeFilter === 'PACK' && item.kind !== 'PACK') return false
    if (typeFilter === 'CTOON' && item.kind === 'PACK') return false
    if (term) {
      const nameMatch = (item.name || '').toLowerCase().includes(term)
      const chars = Array.isArray(item.characters) ? item.characters : []
      const charMatch = chars.some(ch => String(ch || '').toLowerCase().includes(term))
      if (!nameMatch && !charMatch) return false
    }
    if (setFilter.length && !setFilter.includes(item.set)) return false
    if (requireGtoons && !item.isGtoon && !item.isOgGtoon) return false
    if (filters.notGtoonsOnly && (item.isGtoon || item.isOgGtoon)) return false
    if (seriesFilter.length && !seriesFilter.includes(item.series)) return false
    if (rarityFilter.length && !rarityFilter.includes(item.rarity)) return false
    if (requireFeatured && !item.isFeatured) return false
    if (ownedFilter === 'owned' && !item.isOwned) return false
    if (ownedFilter === 'unowned' && item.isOwned) return false
    if (wishlistSet && !wishlistSet.has(item.ctoonId)) return false
    if (requireBids && Number(item.bidCount ?? 0) < 1) return false
    if (cMoonFilter === '__none__' && item.cMoon) return false
    if (cMoonFilter && cMoonFilter !== '__none__' && item.cMoon?.id !== cMoonFilter) return false
    if (!matchesPriceAndEdition(item, filters)) return false
    return true
  })
}


function sortMyAuctions(items, sort) {
  const list = Array.isArray(items) ? [...items] : []

  switch (sort) {
    case 'nameAsc':
      return list.sort((a, b) => (a?.name || '').localeCompare(b?.name || ''))
    case 'nameDesc':
      return list.sort((a, b) => (b?.name || '').localeCompare(a?.name || ''))
    case 'mintAsc':
      return list.sort((a, b) => (a?.mintNumber || 0) - (b?.mintNumber || 0))
    case 'mintDesc':
      return list.sort((a, b) => (b?.mintNumber || 0) - (a?.mintNumber || 0))
    case 'rarity':
      return list.sort((a, b) => (a?.rarity || '').localeCompare(b?.rarity || ''))
    case 'endOldest':
      return list.sort((a, b) => new Date(a.endAt) - new Date(b.endAt))
    case 'endNewest':
      return list.sort((a, b) => new Date(b.endAt) - new Date(a.endAt))
    case 'releaseDateOldest':
      return list.sort((a, b) => (a?.releaseDate ? new Date(a.releaseDate).getTime() : 0) - (b?.releaseDate ? new Date(b.releaseDate).getTime() : 0))
    case 'releaseDateNewest':
      return list.sort((a, b) => (b?.releaseDate ? new Date(b.releaseDate).getTime() : 0) - (a?.releaseDate ? new Date(a.releaseDate).getTime() : 0))
    case 'endAsc':
    default: {
      const now = Date.now()
      const active = []
      const ended = []

      for (const item of list) {
        const endTs = Number(new Date(item?.endAt))
        if (Number.isFinite(endTs) && endTs <= now) ended.push(item)
        else active.push(item)
      }

      active.sort((a, b) => new Date(a.endAt) - new Date(b.endAt))
      ended.sort((a, b) => new Date(b.endAt) - new Date(a.endAt))
      return [...active, ...ended]
    }
  }
}

export default defineEventHandler(async (event) => {
  // 1. Authenticate
  const cookie = getRequestHeader(event, 'cookie') || ''
  let me
  try {
    me = await $fetch('/api/auth/me', { headers: { cookie } })
  } catch {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }
  const userId = me?.id
  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }

  const query = getQuery(event)
  const { page = '1', limit = '50' } = query
  const pageNum = Math.max(1, parseInt(String(page), 10) || 1)
  const take = Math.min(100, Math.max(1, parseInt(String(limit), 10) || 50))
  const skip = (pageNum - 1) * take

  const search = typeof query.q === 'string' ? query.q.trim() : ''
  const sets = normalizeListParam(query.set)
  const series = normalizeListParam(query.series)
  const rarities = normalizeListParam(query.rarity)
  const ownedFilter = typeof query.owned === 'string' ? query.owned : ''
  const featuredOnly = isTruthy(query.featured)
  const wishlistOnly = isTruthy(query.wishlist)
  const hasBidsOnly = isTruthy(query.hasBids)
  const gtoonsOnly = isTruthy(query.gtoon)
  const notGtoonsOnly = isTruthy(query.notGtoon)
  const cMoonFilter = typeof query.cMoon === 'string' ? query.cMoon.trim() : ''
  const sort = typeof query.sort === 'string' ? query.sort : 'endAsc'

  let wishlistSet = null
  if (wishlistOnly) {
    const wishlistRows = await prisma.wishlistItem.findMany({
      where: { userId },
      select: { ctoonId: true }
    })
    const wishlistIds = wishlistRows.map(r => r.ctoonId)
    if (wishlistIds.length === 0) {
      return { page: pageNum, pageSize: take, total: 0, totalPages: 1, items: [] }
    }
    wishlistSet = new Set(wishlistIds)
  }

  // 2. Fetch this user’s auctions, with cToon and top bid/user
  const auctions = await prisma.auction.findMany({
    where: { creatorId: userId },
    include: {
      userCtoon: {
        select: {
          id: true,
          userId: true,
          ctoonId: true,
          mintNumber: true,
          burnedAt: true,
          ctoon: {
            select: {
              assetPath: true, ...OG_GTOON_DISPLAY_SELECT,
              name: true,
              rarity: true,
              series: true,
              set: true,
              releaseDate: true,
              isGtoon: true,
              cost: true,
              power: true,
              characters: true,
              price: true,
              isSecondEdition: true,
              secondEditionOverlayX: true,
              secondEditionOverlayY: true,
              secondEditionOverlaySize: true,
              cMoon: { select: { id: true, name: true, color: true } },
            },
          },
          auctions: { where: { status: 'ACTIVE' }, select: { id: true } },
        },
      },
      // Pack auctions have no userCtoon (see server/utils/auctionItem.js).
      userPack: PACK_ITEM_OWNER_SELECT,
      bids: {
        orderBy: { amount: 'desc' },
        take: 1,
        select: {
          amount: true,
          user: {           // bidder relationship is called `user` on Bid
            select: { username: true },
          },
        },
      },
      _count: { select: { bids: true } },
    },
    orderBy: { endAt: 'desc' },
  })

  // An auction that closed without a winner never changed hands, so the cToon is
  // still sitting in the creator's collection and can go straight back up.
  // Gate on who owns it *now*, not on who created the auction: after an unsold
  // close the cToon is tradeable again and may since have been traded away,
  // while the closed auction still carries this user as its creator.
  const canRelistAuction = (a) => (
    a.status === 'CLOSED' &&
    a.winnerId === null &&
    a.userCtoon?.userId === userId &&
    !a.userCtoon?.burnedAt &&
    (a.userCtoon?.auctions?.length ?? 0) === 0
  )

  // "Owned" means the same thing on every Auction House tab: the viewer holds at least one
  // copy of this cToon right now. Comparing the auctioned copy's owner to the viewer instead
  // marked every live listing as owned (the seller still holds it until it closes), so the
  // Unowned filter emptied this tab.
  const listedCtoonIds = [...new Set(auctions.map(a => a.userCtoon?.ctoonId).filter(Boolean))]
  const ownedRows = listedCtoonIds.length
    ? await prisma.userCtoon.findMany({
      where: { userId, ctoonId: { in: listedCtoonIds } },
      select: { ctoonId: true }
    })
    : []
  const ownedSet = new Set(ownedRows.map(r => r.ctoonId))

  const items = auctions.map(a => ({
    id:               a.id,
    status:           a.status,
    isFeatured:       a.isFeatured,
    userCtoonId:      a.userCtoon ? encodeUserCtoonId(a.userCtoon.userId, a.userCtoon.ctoonId, a.userCtoon.mintNumber) : null,
    ctoonId:          a.userCtoon?.ctoonId ?? null,
    assetPath:        a.userCtoon?.ctoon?.assetPath ?? null,
    ...ogGtoonDisplay(a.userCtoon?.ctoon),
    name:             a.userCtoon?.ctoon?.name ?? null,
    set:              a.userCtoon?.ctoon?.set ?? null,
    cMoon:            a.userCtoon?.ctoon?.cMoon ?? null,
    series:           a.userCtoon?.ctoon?.series ?? null,
    releaseDate:      a.userCtoon?.ctoon?.releaseDate ?? null,
    rarity:           a.userCtoon?.ctoon?.rarity ?? null,
    isGtoon:          a.userCtoon?.ctoon?.isGtoon ?? false,
    cost:             a.userCtoon?.ctoon?.cost ?? null,
    power:            a.userCtoon?.ctoon?.power ?? null,
    characters:       a.userCtoon?.ctoon?.characters || [],
    price:            a.userCtoon?.ctoon?.price ?? 0,
    mintNumber:       a.userCtoon?.mintNumber ?? null,
    isSecondEdition:  a.userCtoon?.ctoon?.isSecondEdition ?? false,
    secondEditionOverlayX: a.userCtoon?.ctoon?.secondEditionOverlayX ?? null,
    secondEditionOverlayY: a.userCtoon?.ctoon?.secondEditionOverlayY ?? null,
    secondEditionOverlaySize: a.userCtoon?.ctoon?.secondEditionOverlaySize ?? null,
    createdAt:        a.createdAt.toISOString(),
    endAt:            a.endAt.toISOString(),      // <— new
    // Exact listed length, so re-listing can prefill it rather than snapping
    // endAt - createdAt to the nearest preset. Null on pre-migration rows.
    durationMinutes:  a.durationMinutes ?? null,
    initialBid:       a.initialBet,
    highestBid:       a.bids[0]?.amount ?? null,
    winningBid:       a.bids[0]?.amount ?? null,
    winningBidder:    a.bids[0]?.user.username ?? null,
    bidCount:         a._count?.bids ?? 0,
    isOwned:          ownedSet.has(a.userCtoon?.ctoonId),
    isOwner:          a.userCtoon?.userId === userId,
    hasActiveAuction: (a.userCtoon?.auctions?.length ?? 0) > 0,
    canRelist:        canRelistAuction(a),
    ...packItemFields(a),
    ...packOwnerFlags(a, userId),
  }))

  const filtered = applyAuctionFilters(items, {
    search,
    sets,
    series,
    rarities,
    owned: ownedFilter,
    featuredOnly,
    wishlistSet,
    hasBidsOnly,
    gtoonsOnly,
    notGtoonsOnly,
    cMoon: cMoonFilter,
    type: typeof query.type === 'string' ? query.type.trim().toUpperCase() : '',
    ...parseListFilterQuery(query)
  })

  const sorted = sortMyAuctions(filtered, sort)
  const total = sorted.length
  const totalPages = Math.max(1, Math.ceil(total / take))
  const paged = sorted.slice(skip, skip + take)

  // 3. Return endAt so frontend can show “In Progress” vs “Ended”
  return {
    page: pageNum,
    pageSize: take,
    total,
    totalPages,
    items: paged
  }
})
