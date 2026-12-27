// server/utils/eoyPack.js
// Which cToons go into the End of Year pack: every pack exclusive (not sold in cMart) from a pack
// released this calendar year (Central time) that will still have supply when the EoY pack goes on
// sale at midnight Central on the coming January 1st. Unlimited cToons are left out.

import { centralLocalToUTC } from './centralTime.js'
import { compareRarity } from '../../utils/eoyPack.js'

// Stand-in quantity of a time-based release until its mint window closes: still unlimited.
const TIME_BASED_CAP = 999999999

const chicagoYear = (date) =>
  Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric' }).format(date))

export function getEoyDates(now = new Date()) {
  const year = chicagoYear(now)
  return {
    year,
    yearStart: centralLocalToUTC(`${year}-01-01 00:00`),
    releaseAt: centralLocalToUTC(`${year + 1}-01-01 00:00`)
  }
}

// A pack counts as released once it has gone on sale: the go-live job stamped it, it is listed now,
// or someone has bought it (listed by hand, then sold out or pulled). Drafts and reward-only packs
// don't count.
function releasedAt(pack, now) {
  if (pack.sentAt) return pack.sentAt
  if (pack.scheduledAt && pack.scheduledAt <= now) return pack.scheduledAt
  return pack.createdAt
}

export async function getEoyCandidates(db, now = new Date()) {
  const { year, yearStart, releaseAt } = getEoyDates(now)

  const rows = await db.pack.findMany({
    where: {
      OR: [
        { sentAt: { not: null } },
        { inCmart: true },
        { userPacks: { some: { source: 'PURCHASE' } } }
      ]
    },
    select: {
      name: true,
      sentAt: true,
      scheduledAt: true,
      createdAt: true,
      ctoonOptions: {
        where: { ctoon: { inCmart: false } },
        select: {
          ctoon: {
            select: {
              id: true, name: true, rarity: true, assetPath: true, isSecondEdition: true,
              quantity: true, mintLimitType: true, mintEndDate: true
            }
          }
        }
      }
    },
    orderBy: { createdAt: 'asc' }
  })

  const packs = rows.filter(p => {
    const at = releasedAt(p, now)
    return at >= yearStart && at < releaseAt
  })

  const byId = new Map()
  for (const pack of packs) {
    for (const { ctoon } of pack.ctoonOptions) {
      if (!byId.has(ctoon.id)) byId.set(ctoon.id, { ...ctoon, packs: [] })
      byId.get(ctoon.id).packs.push(pack.name)
    }
  }

  const mintedRows = byId.size
    ? await db.userCtoon.groupBy({ by: ['ctoonId'], where: { ctoonId: { in: [...byId.keys()] } }, _count: { _all: true } })
    : []
  const minted = new Map(mintedRows.map(r => [r.ctoonId, r._count._all]))

  const ctoons = []
  for (const { mintLimitType, mintEndDate, quantity, ...c } of byId.values()) {
    // A time-based mint window that closes before the release leaves nothing to pull.
    if (mintLimitType === 'timeBased' && mintEndDate && mintEndDate <= releaseAt) continue
    if (quantity === null || quantity === TIME_BASED_CAP) continue
    const remaining = quantity - (minted.get(c.id) || 0)
    if (remaining <= 0) continue
    ctoons.push({ ...c, remaining })
  }
  ctoons.sort((a, b) => compareRarity(a.rarity, b.rarity) || a.name.localeCompare(b.name))

  return { year, releaseAt, packCount: packs.length, ctoons }
}
