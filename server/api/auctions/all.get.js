import { defineEventHandler, getRequestHeader, getQuery, createError } from 'h3'
import { prisma } from '@/server/prisma'
import { encodeUserCtoonId } from '@/server/utils/userCtoonToken'
import { OG_GTOON_DISPLAY_SELECT, ogGtoonDisplay } from '~/server/utils/ogGtoonDisplay'
import { PACK_ITEM_SELECT, packItemFields } from '~/server/utils/auctionItem'
import { parseListFilterQuery, priceRangeWhere } from '~/server/utils/auctionListFilters'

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

function toTitleCase(value) {
  return value
    .toLowerCase()
    .split(' ')
    .filter(Boolean)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function buildCharacterMatches(value) {
  const raw = value.trim()
  if (!raw) return []
  const variants = new Set([raw, raw.toLowerCase(), raw.toUpperCase(), toTitleCase(raw)])
  return [...variants].filter(Boolean)
}

function intersectLists(a, b) {
  if (!a || !b) return []
  const bSet = new Set(b)
  return a.filter(id => bSet.has(id))
}

function buildSortOrder(sort) {
  switch (sort) {
    case 'nameAsc':
      return [{ userCtoon: { ctoon: { name: 'asc' } } }, { id: 'desc' }]
    case 'nameDesc':
      return [{ userCtoon: { ctoon: { name: 'desc' } } }, { id: 'desc' }]
    case 'mintAsc':
      return [{ userCtoon: { mintNumber: 'asc' } }, { id: 'desc' }]
    case 'mintDesc':
      return [{ userCtoon: { mintNumber: 'desc' } }, { id: 'desc' }]
    case 'rarity':
      return [{ userCtoon: { ctoon: { rarity: 'asc' } } }, { id: 'desc' }]
    case 'endAsc':
    case 'endOldest':
      return [{ endAt: 'asc' }, { id: 'desc' }]
    case 'endNewest':
      return [{ endAt: 'desc' }, { id: 'desc' }]
    case 'releaseDateOldest':
      // Explicit nulls placement, matching the epoch-0-as-oldest convention the JS-side sorts in
      // my-auctions.get.js/auction/mybids.get.js/AuctionHouse.vue use for the same option — a
      // cToon with no releaseDate counts as the oldest, so it sorts first here too (Postgres's
      // own default would otherwise put it LAST on asc, the opposite end from those other tabs).
      return [{ userCtoon: { ctoon: { releaseDate: { sort: 'asc', nulls: 'first' } } } }, { id: 'desc' }]
    case 'releaseDateNewest':
      return [{ userCtoon: { ctoon: { releaseDate: { sort: 'desc', nulls: 'last' } } } }, { id: 'desc' }]
    default:
      return [{ endAt: 'asc' }, { id: 'desc' }]
  }
}

export default defineEventHandler(async (event) => {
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
  const gtoonsOnly = isTruthy(query.gtoon)
  const notGtoonsOnly = isTruthy(query.notGtoon)
  const wishlistOnly = isTruthy(query.wishlist)
  const hasBidsOnly = isTruthy(query.hasBids)
  // '__none__' means "cToons with no cMoon assigned"; any other non-empty value is a cMoon id.
  const cMoonFilter = typeof query.cMoon === 'string' ? query.cMoon.trim() : ''
  const sort = typeof query.sort === 'string' ? query.sort : 'endAsc'
  const orderBy = buildSortOrder(sort)
  // 'PACK' | 'CTOON' | '' (both). Any cToon-only filter (rarity, set, series, cMoon, owned, wishlist, gToons-only, …) can
  // only ever match cToon auctions, so those naturally drop pack auctions; a plain name search also matches pack names.
  const typeFilter = typeof query.type === 'string' ? query.type.trim().toUpperCase() : ''
  const seller = typeof query.seller === 'string' ? query.seller.trim() : ''
  const winner = typeof query.winner === 'string' ? query.winner.trim() : ''

  let ownedIds = null
  let ownedSet = null
  let wishlistIds = null
  let ctoonIdFilter = null
  let ctoonIdExclude = null

  if (ownedFilter === 'owned' || ownedFilter === 'unowned') {
    const ownedRows = await prisma.userCtoon.findMany({
      where: { userId },
      select: { ctoonId: true }
    })
    ownedIds = ownedRows.map(r => r.ctoonId)
    ownedSet = new Set(ownedIds)
    if (ownedFilter === 'owned' && ownedIds.length === 0) {
      return { page: pageNum, pageSize: take, total: 0, totalPages: 1, items: [] }
    }
  }

  if (wishlistOnly) {
    const wishlistRows = await prisma.wishlistItem.findMany({
      where: { userId },
      select: { ctoonId: true }
    })
    wishlistIds = wishlistRows.map(r => r.ctoonId)
    if (wishlistIds.length === 0) {
      return { page: pageNum, pageSize: take, total: 0, totalPages: 1, items: [] }
    }
    ctoonIdFilter = wishlistIds
  }

  if (ownedFilter === 'owned') {
    ctoonIdFilter = ctoonIdFilter ? intersectLists(ctoonIdFilter, ownedIds) : ownedIds
  } else if (ownedFilter === 'unowned' && ownedIds && ownedIds.length) {
    if (ctoonIdFilter) {
      ctoonIdFilter = ctoonIdFilter.filter(id => !ownedSet.has(id))
    } else {
      ctoonIdExclude = ownedIds
    }
  }

  if (ctoonIdFilter && ctoonIdFilter.length === 0) {
    return { page: pageNum, pageSize: take, total: 0, totalPages: 1, items: [] }
  }

  const ctoonWhere = {}
  if (sets.length) ctoonWhere.set = { in: sets }
  if (gtoonsOnly) ctoonWhere.AND = [...(ctoonWhere.AND || []), { OR: [{ isGtoon: true }, { isOgGtoon: true }] }]
  if (series.length) ctoonWhere.series = { in: series }
  if (rarities.length) ctoonWhere.rarity = { in: rarities.map(toTitleCase) }
  if (search) {
    const characterValues = buildCharacterMatches(search)
    ctoonWhere.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      ...(characterValues.length ? [{ characters: { hasSome: characterValues } }] : [])
    ]
  }
  if (ctoonIdFilter) ctoonWhere.id = { in: ctoonIdFilter }
  if (cMoonFilter === '__none__') ctoonWhere.cMoonId = null
  else if (cMoonFilter) ctoonWhere.cMoonId = cMoonFilter

  const where = { status: 'CLOSED' }
  if (featuredOnly) where.isFeatured = true
  if (hasBidsOnly) where.bids = { some: {} }
  if (typeFilter === 'PACK' || typeFilter === 'CTOON') where.kind = typeFilter

  // Conditions that must keep pack auctions (no userCtoon) in the result, as the Current tab
  // does. Putting them in ctoonWhere would require a userCtoon and silently drop every pack.
  const and = []
  if (ctoonIdExclude && ctoonIdExclude.length) {
    // Unowned: a pack is never "owned" in the cToon sense, so it stays.
    and.push({ OR: [{ userCtoonId: null }, { userCtoon: { ctoonId: { notIn: ctoonIdExclude } } }] })
  }
  const { priceMin, priceMax, excludeSecondEditions } = parseListFilterQuery(query)
  if (excludeSecondEditions) {
    and.push({ OR: [{ userCtoonId: null }, { userCtoon: { ctoon: { isSecondEdition: false } } }] })
  }
  if (notGtoonsOnly) {
    // Packs are not gToons, so they stay (as on the Current tab).
    and.push({ OR: [{ userCtoonId: null }, { userCtoon: { ctoon: { isGtoon: false, isOgGtoon: false } } }] })
  }
  const priceWhere = priceRangeWhere(priceMin, priceMax)
  if (priceWhere) and.push(priceWhere)
  if (and.length) where.AND = and
  // Only the name search is meaningful for a pack; if it is the ONLY cToon-side filter, match pack names too.
  const onlySearch = search && Object.keys(ctoonWhere).length === 1 && ctoonWhere.OR
  if (onlySearch && typeFilter !== 'CTOON') {
    where.OR = [
      { userCtoon: { ctoon: ctoonWhere } },
      { userPack: { pack: { name: { contains: search, mode: 'insensitive' } } } }
    ]
  } else if (Object.keys(ctoonWhere).length) {
    where.userCtoon = { ctoon: ctoonWhere }
  }
  if (seller) where.creator = { username: { contains: seller, mode: 'insensitive' } }

  if (winner) {
    const matchingUsers = await prisma.user.findMany({
      where: { username: { contains: winner, mode: 'insensitive' } },
      select: { id: true }
    })
    if (!matchingUsers.length) {
      return { page: pageNum, pageSize: take, total: 0, totalPages: 1, items: [] }
    }
    const matchingUserIds = matchingUsers.map(u => u.id)

    // Find auctions where a matching user holds the highest bid
    const userMaxBids = await prisma.bid.groupBy({
      by: ['auctionId'],
      where: { userId: { in: matchingUserIds }, auction: { status: 'CLOSED' } },
      _max: { amount: true }
    })
    if (!userMaxBids.length) {
      return { page: pageNum, pageSize: take, total: 0, totalPages: 1, items: [] }
    }
    const candidateAuctionIds = userMaxBids.map(b => b.auctionId)

    // Get the true max bid per candidate auction
    const auctionMaxBids = await prisma.bid.groupBy({
      by: ['auctionId'],
      where: { auctionId: { in: candidateAuctionIds } },
      _max: { amount: true }
    })
    const maxBidMap = new Map(auctionMaxBids.map(b => [b.auctionId, b._max.amount]))

    // Keep only auctions where the user's max bid equals the auction's max bid
    const winningAuctionIds = userMaxBids
      .filter(b => {
        const userMax = Number(b._max.amount ?? 0)
        const auctionMax = Number(maxBidMap.get(b.auctionId) ?? 0)
        return auctionMax > 0 && userMax >= auctionMax
      })
      .map(b => b.auctionId)

    if (!winningAuctionIds.length) {
      return { page: pageNum, pageSize: take, total: 0, totalPages: 1, items: [] }
    }
    where.id = { in: winningAuctionIds }
  }

  const [total, auctions] = await Promise.all([
    prisma.auction.count({ where }),
    prisma.auction.findMany({
      where,
      orderBy,
      skip,
      take,
      include: {
        userCtoon: {
          select: {
            id: true,
            userId: true,
            ctoonId: true,
            mintNumber: true,
            ctoon: {
              select: {
                assetPath: true, ...OG_GTOON_DISPLAY_SELECT,
                name: true,
                rarity: true,
                isGtoon: true,
                cost: true,
                power: true,
                series: true,
                set: true,
                releaseDate: true,
                characters: true,
                price: true,
                isSecondEdition: true,
                secondEditionOverlayX: true,
                secondEditionOverlayY: true,
                secondEditionOverlaySize: true,
                cMoon: { select: { id: true, name: true, color: true } },
              },
            },
          },
        },
        userPack: PACK_ITEM_SELECT,
        creator: { select: { username: true } },
        bids: {
          orderBy: { amount: 'desc' },
          take: 1,
          select: {
            amount: true,
            user: { select: { username: true } },
          },
        },
        _count: { select: { bids: true } },
      },
    })
  ])

  const totalPages = Math.max(1, Math.ceil(total / take))
  const ctoonIds = auctions
    .map(a => a.userCtoon?.ctoonId)
    .filter(Boolean)
  if (!ownedSet) {
    const owned = ctoonIds.length
      ? await prisma.userCtoon.findMany({
        where: { userId, ctoonId: { in: ctoonIds } },
        select: { ctoonId: true }
      })
      : []
    ownedSet = new Set(owned.map(o => o.ctoonId))
  }

  return {
    page: pageNum,
    pageSize: take,
    total,
    totalPages,
    items: auctions.map(a => ({
      id: a.id,
      status: a.status,
      isFeatured: a.isFeatured,
      userCtoonId: a.userCtoon ? encodeUserCtoonId(a.userCtoon.userId, a.userCtoon.ctoonId, a.userCtoon.mintNumber) : null,
      ctoonId: a.userCtoon?.ctoonId ?? null,
      assetPath: a.userCtoon?.ctoon?.assetPath ?? null,
      ...ogGtoonDisplay(a.userCtoon?.ctoon),
      name: a.userCtoon?.ctoon?.name ?? null,
      set: a.userCtoon?.ctoon?.set ?? null,
      cMoon: a.userCtoon?.ctoon?.cMoon ?? null,
      series: a.userCtoon?.ctoon?.series ?? null,
      releaseDate: a.userCtoon?.ctoon?.releaseDate ?? null,
      rarity: a.userCtoon?.ctoon?.rarity ?? null,
      isGtoon: a.userCtoon?.ctoon?.isGtoon ?? false,
      cost: a.userCtoon?.ctoon?.cost ?? null,
      power: a.userCtoon?.ctoon?.power ?? null,
      characters: a.userCtoon?.ctoon?.characters || [],
      price: a.userCtoon?.ctoon?.price ?? 0,
      mintNumber: a.userCtoon?.mintNumber ?? null,
      isSecondEdition: a.userCtoon?.ctoon?.isSecondEdition ?? false,
      secondEditionOverlayX: a.userCtoon?.ctoon?.secondEditionOverlayX ?? null,
      secondEditionOverlayY: a.userCtoon?.ctoon?.secondEditionOverlayY ?? null,
      secondEditionOverlaySize: a.userCtoon?.ctoon?.secondEditionOverlaySize ?? null,
      createdAt: a.createdAt.toISOString(),
      endAt: a.endAt.toISOString(),
      initialBid: a.initialBet,
      seller: a.creator?.username ?? null,
      winningBid: a.bids[0]?.amount ?? null,
      winningBidder: a.bids[0]?.user?.username ?? null,
      bidCount: a._count?.bids ?? 0,
      isOwned: ownedSet.has(a.userCtoon?.ctoonId),
      ...packItemFields(a),
    })),
  }
})
