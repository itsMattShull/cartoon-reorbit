// server/api/admin/codes.get.js
import { defineEventHandler, getRequestHeader, getQuery, createError } from 'h3'
import { prisma } from '@/server/prisma'

export default defineEventHandler(async (event) => {
  // 1) Admin check
  const cookie = getRequestHeader(event, 'cookie') || ''
  let me
  try {
    me = await $fetch('/api/auth/me', { headers: { cookie } })
  } catch {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }
  if (!me?.isAdmin) {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden — Admins only' })
  }

  const query = getQuery(event)
  const codeFilter = typeof query.code === 'string' ? query.code.trim() : ''
  const searchTerm = typeof query.q === 'string' ? query.q.trim() : ''
  const hasCodeFilter = Boolean(codeFilter)
  const hasSearchTerm = Boolean(searchTerm)
  const sort = typeof query.sort === 'string' ? query.sort : 'created'
  const page = hasCodeFilter ? 1 : Math.max(parseInt(query.page || '1', 10), 1)
  const limit = hasCodeFilter ? 1 : Math.min(Math.max(parseInt(query.limit || '50', 10), 1), 200)
  // "active" sort ranks currently-redeemable codes first, computed in JS
  // below (Prisma's query builder has no computed/CASE orderBy) -- so it
  // fetches every matching row and paginates in memory instead of at the
  // DB level. Fine at this table's admin-only scale; the other two sorts
  // keep the cheap DB-level skip/take path.
  const sortActive = sort === 'active'
  const skip = hasCodeFilter || sortActive ? 0 : (page - 1) * limit
  const orderBy = sort === 'expires'
    ? [{ expiresAt: 'asc' }, { createdAt: 'desc' }]
    : [{ createdAt: 'desc' }]
  const where = {
    showInFrontend: true,
    ...(hasCodeFilter ? { code: codeFilter } : {}),
    ...(!hasCodeFilter && hasSearchTerm
      ? {
          OR: [
            { code: { contains: searchTerm, mode: 'insensitive' } },
            {
              rewards: {
                some: {
                  ctoons: {
                    some: { ctoon: { name: { contains: searchTerm, mode: 'insensitive' } } }
                  }
                }
              }
            },
            {
              rewards: {
                some: {
                  poolCtoons: {
                    some: { ctoon: { name: { contains: searchTerm, mode: 'insensitive' } } }
                  }
                }
              }
            },
            {
              rewards: {
                some: {
                  packs: {
                    some: { pack: { name: { contains: searchTerm, mode: 'insensitive' } } }
                  }
                }
              }
            },
            {
              prerequisites: {
                some: { ctoon: { name: { contains: searchTerm, mode: 'insensitive' } } }
              }
            }
          ]
        }
      : {})
  }

  // 2) Fetch codes with fixed, pooled, and background rewards
  const [total, fetched] = await Promise.all([
    prisma.claimCode.count({ where }),
    prisma.claimCode.findMany({
      where,
      orderBy,
      skip,
      take: sortActive ? undefined : limit,
      select: {
        code: true,
        maxClaims: true,
        createdAt: true,
        startsAt: true,
        expiresAt: true,
        prereqMinOwned: true,
        _count: { select: { claims: true } },
        prerequisites: {
          select: {
            ctoonId: true,
            ctoon: { select: { id: true, name: true } }
          }
        },
        rewards: {
          select: {
            points: true,
            // fixed cToons (legacy)
            ctoons: {
              select: {
                ctoonId: true,
                quantity: true,
                endBonusAt: true,
                ctoon: { select: { id: true, name: true } }
              }
            },
            // pooled cToons (new)
            pooledUniqueCount: true,
            poolCtoons: {
              select: {
                ctoonId: true,
                weight: true,
                ctoon: { select: { id: true, name: true } }
              }
            },
            // sealed pack rewards
            packs: {
              select: {
                packId: true,
                quantity: true,
                pack: { select: { id: true, name: true, imagePath: true } }
              }
            },
            // background rewards
            backgrounds: {
              select: {
                backgroundId: true,
                background: { select: { id: true, label: true, imagePath: true } }
              }
            },
            // avatar rewards
            avatars: {
              select: {
                avatarId: true,
                avatar: { select: { id: true, label: true, imagePath: true } }
              }
            }
          }
        }
      }
    })
  ])

  let codes = fetched
  if (sortActive) {
    const now = Date.now()
    const isActive = (c) =>
      (!c.startsAt || new Date(c.startsAt).getTime() <= now) &&
      (!c.expiresAt || new Date(c.expiresAt).getTime() > now)
    codes = [...fetched].sort((a, b) => {
      const activeDiff = Number(isActive(b)) - Number(isActive(a))
      if (activeDiff !== 0) return activeDiff
      // Within each group, soonest-expiring first (matches the "expires" sort
      // convention), never-expiring last, then newest-created first.
      const aExp = a.expiresAt ? new Date(a.expiresAt).getTime() : Infinity
      const bExp = b.expiresAt ? new Date(b.expiresAt).getTime() : Infinity
      if (aExp !== bExp) return aExp - bExp
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    }).slice((page - 1) * limit, (page - 1) * limit + limit)
  }

  return { items: codes, total, page, limit }
})
