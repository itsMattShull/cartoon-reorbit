// server/utils/czoneZoneCosmetic.js
//
// Shared read-modify-write for setting ONE zone's own border/glow cosmetic override — used by
// both server/api/czone/border.post.js and glow.post.js so a player can equip a different
// cMoon-affinity border/glow per cZone zone instead of one account-wide choice. A zone's own
// layoutData entry carries no borderCMoonId/glowCMoonId key at all until a player explicitly
// picks something (even "None") for that specific zone — server/api/czone/[username].get.js
// treats an absent key as "inherit the account-wide User.equippedBorderCMoonId/
// equippedGlowCMoonId default" (so every zone keeps looking the same as it does today until the
// player touches this new per-zone picker) and a present key (string or null) as that zone's own
// explicit choice from then on. Setting one of the two cosmetics for a zone always writes BOTH
// keys explicitly (the other forced to null) — the same "equip one, clear the other" rule the
// account-level fields already enforce — so a zone that was inheriting one cosmetic from the old
// global default can never end up ALSO showing an explicitly-equipped different one.
import { prisma as db } from '@/server/prisma'
import { resolveBorderStyle, resolveGlowStyle } from './czoneEffect'

// Mirrors server/api/czone/save.post.js's own maxZones computation (base config count + whatever
// extra zones the player has unlocked, floor-raised to however many zones their layoutData
// already has) — kept as its own copy here rather than imported, the same "each call site
// computes its own zone cap" precedent that file and [username].get.js's normalizeZones already
// follow independently.
export async function maxZoneCount(userId) {
  const [config, userRecord, existing] = await Promise.all([
    db.globalGameConfig.findUnique({ where: { id: 'singleton' }, select: { czoneCount: true } }),
    db.user.findUnique({ where: { id: userId }, select: { additionalCzones: true } }),
    db.cZone.findUnique({ where: { userId }, select: { layoutData: true } }),
  ])
  const baseCount = Number(config?.czoneCount ?? 3)
  const extraCount = Math.max(0, Number(userRecord?.additionalCzones ?? 0))
  let max = Math.max(1, baseCount + extraCount)
  if (existing?.layoutData && typeof existing.layoutData === 'object' && Array.isArray(existing.layoutData.zones)) {
    max = Math.max(max, existing.layoutData.zones.length)
  }
  return max
}

// Sets zones[zoneIndex]'s own borderCMoonId/glowCMoonId (exactly one non-null, or both null to
// clear that zone back to "no cosmetic"), preserving every other zone and that zone's own
// background/toons untouched. Creates the CZone row if the player doesn't have one yet.
//
// Read-modify-write against the same CZone.layoutData column server/api/czone/save.post.js's
// own upsert writes, so the read and the write happen inside one advisory-locked transaction
// (keyed on userId, same key save.post.js's own transaction uses) — otherwise a layout save and
// a zone-cosmetic equip (or two zone-cosmetic equips from two tabs) racing on the same user could
// both read the same stale zones array and the second upsert to land would silently discard
// whichever change the first one made.
export async function setZoneCosmetic(userId, zoneIndex, { borderCMoonId = null, glowCMoonId = null }) {
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`

    const existing = await tx.cZone.findUnique({ where: { userId }, select: { layoutData: true } })
    const zones = (existing?.layoutData && typeof existing.layoutData === 'object' && Array.isArray(existing.layoutData.zones))
      ? existing.layoutData.zones.slice()
      : [{ background: '', toons: [] }]
    while (zones.length <= zoneIndex) zones.push({ background: '', toons: [] })
    zones[zoneIndex] = { ...zones[zoneIndex], borderCMoonId, glowCMoonId }

    // CZone.background has no default — required on create (mirrors save.post.js's own upsert,
    // which always keeps it in sync with zone 0's background).
    const upsertData = { layoutData: { zones }, background: zones[0]?.background || '' }
    await tx.cZone.upsert({
      where: { userId },
      update: upsertData,
      create: { userId, ...upsertData },
    })
  })
}

// Resolves EACH zone's own effective border/glow — that zone's explicit pick (string or null)
// if it has one, else the account-wide equippedBorderCMoonId/equippedGlowCMoonId default (see
// this file's own header comment) — into the styled shape the client renders from
// (resolveBorderStyle/resolveGlowStyle), one batched query per cosmetic type across every
// distinct cMoonId any zone needs rather than a query per zone. Unlike
// server/api/czone/[username].get.js's own top-level border/glow fields, this intentionally
// skips their belt-and-suspenders "fall back to the plain CMoon record" branch for a missing
// UserCMoonBorder/Glow row — equip only ever targets an already-owned cMoon (see border.post.js),
// so that row should always exist, and this is the one route-internal helper, not a
// directly-client-trusted value, that can afford to just treat it as "no cosmetic" instead.
export async function resolveZoneCosmeticStyles(prisma, { userId, zones, equippedBorderCMoonId, equippedGlowCMoonId }) {
  const effective = zones.map((zone) => ({
    borderCMoonId: Object.prototype.hasOwnProperty.call(zone || {}, 'borderCMoonId') ? zone.borderCMoonId : equippedBorderCMoonId,
    glowCMoonId: Object.prototype.hasOwnProperty.call(zone || {}, 'glowCMoonId') ? zone.glowCMoonId : equippedGlowCMoonId,
  }))

  const borderIds = [...new Set(effective.map((e) => e.borderCMoonId).filter(Boolean))]
  const glowIds = [...new Set(effective.map((e) => e.glowCMoonId).filter(Boolean))]

  const [borderRows, glowRows] = await Promise.all([
    borderIds.length
      ? prisma.userCMoonBorder.findMany({
          where: { userId, cMoonId: { in: borderIds } },
          include: { effect: true, cMoon: { select: { name: true, color: true } } }
        })
      : Promise.resolve([]),
    glowIds.length
      ? prisma.userCMoonGlow.findMany({
          where: { userId, cMoonId: { in: glowIds } },
          include: { effect: true, cMoon: { select: { name: true, color: true } } }
        })
      : Promise.resolve([]),
  ])
  const borderByCMoon = new Map(borderRows.map((r) => [r.cMoonId, r]))
  const glowByCMoon = new Map(glowRows.map((r) => [r.cMoonId, r]))

  return effective.map(({ borderCMoonId, glowCMoonId }) => ({
    borderCMoonId,
    glowCMoonId,
    border: borderCMoonId ? resolveBorderStyle(borderByCMoon.get(borderCMoonId) || null) : null,
    glow: glowCMoonId ? resolveGlowStyle(glowByCMoon.get(glowCMoonId) || null) : null,
  }))
}
