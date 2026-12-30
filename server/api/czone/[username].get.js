// server/api/czone/[username].get.js

import { defineEventHandler, createError } from 'h3'

import { prisma } from '@/server/prisma'
import { getGlobalConfig, isCMoonCaptain, resolveCaptainDisplayCMoonId, displayRankName } from '@/server/utils/cmoon'
import { resolveBorderStyle, resolveGlowStyle } from '@/server/utils/czoneEffect'
import { resolveZoneCosmeticStyles } from '@/server/utils/czoneZoneCosmetic'
import { ogGtoonDisplay } from '~/server/utils/ogGtoonDisplay'
import { getOfficialUsername } from '@/server/utils/systemAccounts'
import { gridPlacement } from '@/server/utils/recyclonRecycle'
import { keepBurnedCzoneSlot } from '@/server/utils/czoneBurned'

// How many of the most recently recycled, still-pending (isRecycled && isFlushed IS NULL)
// copies the Official account's own cZone shows on its zone-0 Recyclon display — see this
// route's own "Henry Orbit's Recyclon" comment further down for the full picture.
const RECYCLON_DISPLAY_COUNT = 40

// A zone's own borderCMoonId/glowCMoonId key is present (string or null) only once a player has
// explicitly picked something for that specific zone via the per-zone picker — absent means
// "inherit the account-wide default" (see server/utils/czoneZoneCosmetic.js's own header comment
// and resolveZoneCosmetics below). Carries that presence/absence through zone normalization
// rather than discarding it the way a fresh `{ background, toons }` reconstruction would.
function withZoneCosmeticKeys(target, subZone) {
  if (subZone && typeof subZone === 'object') {
    if (Object.prototype.hasOwnProperty.call(subZone, 'borderCMoonId')) target.borderCMoonId = subZone.borderCMoonId
    if (Object.prototype.hasOwnProperty.call(subZone, 'glowCMoonId')) target.glowCMoonId = subZone.glowCMoonId
  }
  return target
}

function normalizeZones(layoutData, background, targetCount) {
  let zones = []
  if (layoutData && typeof layoutData === 'object' && Array.isArray(layoutData.zones)) {
    zones = layoutData.zones.map((subZone) => withZoneCosmeticKeys({
      background: typeof subZone?.background === 'string' ? subZone.background : '',
      toons: Array.isArray(subZone?.toons) ? subZone.toons : []
    }, subZone))
  } else if (Array.isArray(layoutData)) {
    zones = [{
      background: typeof background === 'string' ? background : '',
      toons: layoutData
    }]
  } else {
    zones = [{
      background: typeof background === 'string' ? background : '',
      toons: []
    }]
  }

  while (zones.length < targetCount) {
    zones.push({ background: '', toons: [] })
  }
  return zones
}

export default defineEventHandler(async (event) => {
  const { username } = event.context.params
  if (!username) throw createError({ statusCode: 400, statusMessage: 'Username is required' })

  // 1) Fetch user by username, including their cZones
  const user = await prisma.user.findUnique({
    where: { username },
    include: {
      cZones: true,
      cMoon: { select: { id: true, name: true, color: true, avatarPath: true, pageBannerImagePath: true } },
      currentCMoonRank: { select: { name: true } },
      // A single extra FK join, not a live scan of the user's CMoonAffinity rows — border
      // eligibility is denormalized onto User.equippedBorderCMoonId at grant/equip time
      // specifically so this hot, public-facing route never has to compute it per view.
      equippedBorder: { select: { id: true, name: true, color: true } },
      // Same idea as equippedBorder above, for the alternative glow cosmetic — mutually
      // exclusive with it at equip time, so at most one of the two is ever non-null.
      equippedGlow: { select: { id: true, name: true, color: true } }
    }
  })

  // 2) If no such user, return 404
  if (!user) {
    throw createError({
      statusCode: 404,
      statusMessage: 'User not found'
    })
  }

  // Henry Orbit's Recyclon account — computed here (rather than down where the zone-0 derived
  // view is built) because viewerIsOwner/isAdminEditable below both need it too.
  const officialUsername = getOfficialUsername()
  const isOfficial = user.username === officialUsername

  // The per-toon `id` field on the public payload is the UserCtoon
  // record ID. Anyone visiting another user's cZone could harvest those
  // IDs and feed them into ownership-mutating endpoints (this was the
  // recon vector for the trade-room exploit). Only return it to the
  // owner viewing their own cZone — the layout still renders for
  // everyone else from `ctoonId`, `mintNumber`, asset, etc.
  const viewerId = event.context.userId || event.context.user?.id || null
  // Nobody ever logs in as the Official account (see getOfficialUsername's own header comment),
  // so an admin edits its cZone (background + non-zero zones' toon placement) from THIS page
  // directly instead — see save.post.js's own targetUsername comment for the other half of this.
  // A direct, explicit lookup (not event.context.user, which guild-check middleware only ever
  // populates for a user with a discordId) so this never depends on a second middleware's own
  // unrelated gating — and it only runs at all for the one rare page (isOfficial) that needs it,
  // so every other cZone view on this hot route still pays nothing extra.
  const viewerIsAdmin = (isOfficial && viewerId)
    ? await prisma.user.findUnique({ where: { id: viewerId }, select: { isAdmin: true, banned: true, active: true } })
        .then(row => !!row?.isAdmin && !row.banned && row.active !== false)
    : false
  const isAdminEditable = isOfficial && viewerIsAdmin
  const viewerIsOwner = !!viewerId && (viewerId === user.id || isAdminEditable)

  // Independent lookups run concurrently — this route already treats latency as
  // worth engineering around (see the ownedUserCtoons comment above). isFavorited
  // is never allowed to fail the whole zone view: default to false on error.
  const [cMoonConfig, config, isFavorited, favoriteCount, equippedBorderRow, equippedGlowRow] = await Promise.all([
    getGlobalConfig(),
    prisma.globalGameConfig.findUnique({
      where: { id: 'singleton' },
      select: { czoneCount: true }
    }),
    (viewerId && !viewerIsOwner)
      ? prisma.favoriteCzone
          .findUnique({ where: { userId_favoritedUserId: { userId: viewerId, favoritedUserId: user.id } } })
          .then(row => !!row)
          .catch(() => false)
      : Promise.resolve(false),
    // Shown to everyone (owner included) next to the star toggle — never allowed to fail the
    // whole zone view, same stance as isFavorited above.
    prisma.favoriteCzone.count({ where: { favoritedUserId: user.id } }).catch(() => 0),
    // The equippedBorder relation above only carries the CMoon's own {id, name, color} — the
    // actual granted CZoneEffect (if any) lives on the UserCMoonBorder row for this specific
    // (user, cMoon) pair, since which effect was granted depends on which affinity level the user
    // crossed, not just which cMoon. A single indexed lookup on the compound unique key, same
    // "cheap enough for this hot route" bar as the rest of this Promise.all.
    user.equippedBorderCMoonId
      ? prisma.userCMoonBorder.findUnique({
          where: { userId_cMoonId: { userId: user.id, cMoonId: user.equippedBorderCMoonId } },
          include: { effect: true, cMoon: { select: { name: true, color: true } } }
        })
      : Promise.resolve(null),
    user.equippedGlowCMoonId
      ? prisma.userCMoonGlow.findUnique({
          where: { userId_cMoonId: { userId: user.id, cMoonId: user.equippedGlowCMoonId } },
          include: { effect: true, cMoon: { select: { name: true, color: true } } }
        })
      : Promise.resolve(null)
  ])
  const cMoonEnabled = !!cMoonConfig?.cMoonEnabled
  const baseCount = Number(config?.czoneCount ?? 3)
  const extraCount = Math.max(0, Number(user.additionalCzones ?? 0))
  let targetCount = Math.max(1, baseCount + extraCount)

  // ── Henry Orbit's Recyclon (see server/utils/recyclonRecycle.js's own header comment) ───────
  // The Official account's zone 0 is a DERIVED view, not whatever its own layoutData happens to
  // hold: the RECYCLON_DISPLAY_COUNT most recently recycled copies still pending (never flushed),
  // in recycle order — RecyclonRecycle.recycledAt is the source of that ordering since UserCtoon
  // itself carries no recycle timestamp, only the permanent isRecycled flag. A fresh grid
  // position (gridPlacement) is computed every time rather than stored, since there is no
  // persisted layout to drift from any more (see recycle.post.js/empty.post.js's own comments on
  // why the old manual-placement mechanism is gone).
  // RecyclonRecycle has no `userCtoon` relation field (only the scalar, unique userCtoonId — see
  // that model's own schema comment), so this can't be one nested-relation query. Filter to THIS
  // account's own still-pending copies first (indexed on [userId, isRecycled, isFlushed], and
  // naturally bounded — "Empty" periodically clears it), THEN look up just those rows' recycledAt
  // to order and cap the display at RECYCLON_DISPLAY_COUNT. Previously this ran the opposite way
  // (globally most-recent RecyclonRecycle rows first, filtered down to pending-for-this-account
  // after) on the assumption that "Empty flushes everything pending at once" keeps the two
  // orderings equivalent — true only if this is the SOLE source of RecyclonRecycle rows between
  // Empties. On a server with concurrent recyclers (real production traffic, or just a shared dev
  // environment with several testers), someone else's more-recent recycle can push a genuinely
  // still-pending row out of the global top-N entirely, well before the fetched slice is even
  // filtered — so a real donor's own pending copies could vanish from zone 0 despite never being
  // flushed. Scoping by account first makes that impossible: a copy can only be excluded here for
  // being flushed, not-recycled, or ranking outside this account's OWN most-recent N.
  let pendingToons = []
  if (isOfficial) {
    const pendingRows = await prisma.userCtoon.findMany({
      where: { userId: user.id, isRecycled: true, isFlushed: null },
      select: { id: true }
    })
    if (pendingRows.length) {
      const recentLogs = await prisma.recyclonRecycle.findMany({
        where: { userCtoonId: { in: pendingRows.map(r => r.id) } },
        orderBy: { recycledAt: 'desc' },
        take: RECYCLON_DISPLAY_COUNT,
        select: { userCtoonId: true }
      })
      pendingToons = recentLogs.map((r, i) => ({ id: r.userCtoonId, ...gridPlacement(i) }))
    }
  }

  // 3) Build a set of all userCtoon IDs the user still owns
  const allCZoneToonIds = new Set()
  // The pending-recycled items above never live in any zone's layoutData (there's nothing to
  // "still own via a zone" for them to be orphan-cleaned against), so they're added here
  // directly — this is what makes them flow through the SAME ownedUserCtoons/ctoonMeta
  // enrichment pipeline below as every other displayed toon, with no duplicated metadata logic.
  for (const t of pendingToons) allCZoneToonIds.add(t.id)
  for (const zone of user.cZones) {
    if (
      zone.layoutData &&
      typeof zone.layoutData === 'object' &&
      Array.isArray(zone.layoutData.zones)
    ) {
      for (const subZone of zone.layoutData.zones) {
        for (const item of subZone.toons || []) {
          if (item.id) {
            allCZoneToonIds.add(item.id)
          }
        }
      }
    } else if (Array.isArray(zone.layoutData)) {
      for (const item of zone.layoutData) {
        if (item?.id) {
          allCZoneToonIds.add(item.id)
        }
      }
    }
  }

  // Fetch only those userCtoons still owned
  const heldUserCtoons = await prisma.userCtoon.findMany({
    where: {
      id: { in: Array.from(allCZoneToonIds) },
      userId: user.id
    },
    include: {
      ctoon: { include: { holidayItems: { select: { id: true }, take: 1 } } },
      holidayRedemptionAsSource: { select: { id: true } }
    }
  })
  // Burned copies are never shown, but a box that is still being opened keeps its saved spot so the
  // prize can take it (see keepBurnedCzoneSlot).
  const ownedUserCtoons = heldUserCtoons.filter((uc) => !uc.burnedAt)
  const ownedSet = new Set(ownedUserCtoons.map((uc) => uc.id))
  const keepSet = new Set(ownedSet)
  for (const uc of heldUserCtoons) {
    if (uc.burnedAt && keepBurnedCzoneSlot(uc)) keepSet.add(uc.id)
  }

  // Helper: Enrich a single userCtoon ID with metadata
  const TIME_BASED_CAP = 999999999
  const now = new Date()
  const ctoonMeta = {}
  for (const uc of ownedUserCtoons) {
    // If a time-based cToon's mint window has closed but the finalization job
    // hasn't written the real quantity yet (sentinel still in place), substitute
    // totalMinted so the cZone displays the actual count instead of "???".
    const effectiveQuantity = (
      uc.ctoon.mintLimitType === 'timeBased' &&
      uc.ctoon.mintEndDate &&
      new Date(uc.ctoon.mintEndDate) <= now &&
      uc.ctoon.quantity === TIME_BASED_CAP
    ) ? uc.ctoon.totalMinted : uc.ctoon.quantity

    ctoonMeta[uc.id] = {
      mintNumber: uc.mintNumber,
      quantity: effectiveQuantity,
      name: uc.ctoon.name,
      assetPath: uc.ctoon.assetPath,
      series: uc.ctoon.series,
      rarity: uc.ctoon.rarity,
      isFirstEdition: uc.isFirstEdition,
      ctoonId: uc.ctoon.id,
      og: ogGtoonDisplay(uc.ctoon),
      isGtoon: uc.ctoon.isGtoon,
      cost: uc.ctoon.cost,
      power: uc.ctoon.power,
      isSecondEdition: uc.ctoon.isSecondEdition,
      secondEditionOverlayX: uc.ctoon.secondEditionOverlayX,
      secondEditionOverlayY: uc.ctoon.secondEditionOverlayY,
      secondEditionOverlaySize: uc.ctoon.secondEditionOverlaySize
    }
  }

  // 4) For each cZone, remove any orphaned toons and
  //    update the DB if we filtered out anything (batched)
  const pendingUpdates = []
  for (const z of user.cZones) {
    if (
      z.layoutData &&
      typeof z.layoutData === 'object' &&
      Array.isArray(z.layoutData.zones)
    ) {
      let dirty = false
      const cleanedZones = z.layoutData.zones.map((subZone) => {
        const kept = (subZone.toons || []).filter((item) =>
          keepSet.has(item.id)
        )
        if (kept.length !== (subZone.toons || []).length) {
          dirty = true
        }
        return withZoneCosmeticKeys({
          background: subZone.background || '',
          toons: kept
        }, subZone)
      })

      if (dirty) {
        z.layoutData = { zones: cleanedZones }
        pendingUpdates.push(
          prisma.cZone.update({
            where: { id: z.id },
            data: { layoutData: { zones: cleanedZones } }
          })
        )
      }
    } else if (Array.isArray(z.layoutData)) {
      const kept = z.layoutData.filter((item) => keepSet.has(item?.id))
      if (kept.length !== z.layoutData.length) {
        z.layoutData = kept
        pendingUpdates.push(
          prisma.cZone.update({
            where: { id: z.id },
            data: { layoutData: kept }
          })
        )
      }
    }
  }
  if (pendingUpdates.length) await Promise.all(pendingUpdates)

  // 5) Choose the first cZone (if any) to return; otherwise prepare an empty default
  let chosenZone
  if (user.cZones.length > 0) {
    chosenZone = user.cZones[0]
  } else {
    // No existing cZone → return a blank zone structure
    chosenZone = {
      id: null,
      layoutData: {
        zones: [{ background: '', toons: [] }]
      },
      isPublic: true
    }
  }

  const normalizedZones = normalizeZones(
    chosenZone.layoutData,
    chosenZone.background,
    targetCount
  )

  // Overrides zone 0's toons with the derived Recyclon view computed above — the Official
  // account's OWN background for that zone is kept (whatever it set normally), only the toons
  // list itself is replaced. Every other zone is untouched: this account's real collection, if
  // it displays one anywhere past zone 0, renders exactly as it always has.
  if (isOfficial) {
    normalizedZones[0] = { background: normalizedZones[0]?.background || '', toons: pendingToons }
  }

  // Each zone's OWN effective border/glow (its explicit pick, else the account-wide default) —
  // see resolveZoneCosmeticStyles' own header comment. Computed once here, up front, so the
  // enrichment map below stays a plain synchronous .map().
  const zoneCosmetics = await resolveZoneCosmeticStyles(prisma, {
    userId: user.id,
    zones: normalizedZones,
    equippedBorderCMoonId: user.equippedBorderCMoonId,
    equippedGlowCMoonId: user.equippedGlowCMoonId,
  })

  // 6) Enrich each sub-zone’s toons with metadata
  const enrichedZones = normalizedZones.map((subZone, zoneIdx) => {
    const visibleToons = (subZone.toons || []).filter((item) => ownedSet.has(item.id))
    const enrichedToons = visibleToons.map((item, itemIdx) => {
      const meta = ctoonMeta[item.id] || {}
      // Replace `id` (UserCtoon ID) with a synthetic, position-stable token
      // for non-owner viewers. The cZone page uses `id` for v-for keys and
      // local drag-comparison logic, so it must remain unique and defined,
      // but it must not be a real UserCtoon UUID — that was the recon
      // vector for the trade-room exploit. The token format is intentionally
      // not a UUID, and the modal endpoint treats unrecognized values as a
      // missing userCtoonId.
      const publicId = viewerIsOwner
        ? item.id
        : `cz:${zoneIdx}:${itemIdx}:${meta.ctoonId || 'x'}:${meta.mintNumber ?? 'x'}`
      return {
        ...item,
        id: publicId,
        // The Henry Orbit's Recyclon derived view (pendingToons, further up) computes a fresh grid
        // position every time rather than storing one, so unlike a normally-placed toon — whose
        // `item` already carries whatever assetPath/name the client snapshotted at placement time —
        // its items have no name/assetPath of their own at all. Always prefer the live DB values
        // here (same reasoning as the OG gToon look below: never the stale snapshot) so both cases
        // render correctly.
        name: meta.name ?? item.name ?? null,
        assetPath: meta.assetPath ?? item.assetPath ?? null,
        mintNumber: meta.mintNumber ?? null,
        quantity: meta.quantity ?? null,
        series: meta.series ?? null,
        rarity: meta.rarity ?? null,
        isFirstEdition: meta.isFirstEdition ?? null,
        ctoonId: meta.ctoonId ?? null,
        // Live OG gToon look (never the snapshot persisted in the layout), so admin edits show up everywhere.
        ...(meta.og || { isOgGtoon: false }),
        isGtoon: meta.isGtoon ?? null,
        cost: meta.cost ?? null,
        power: meta.power ?? null,
        isSecondEdition: meta.isSecondEdition ?? null,
        secondEditionOverlayX: meta.secondEditionOverlayX ?? null,
        secondEditionOverlayY: meta.secondEditionOverlayY ?? null,
        secondEditionOverlaySize: meta.secondEditionOverlaySize ?? null
      }
    })
    const cosmetic = zoneCosmetics[zoneIdx] || {}
    return {
      background: subZone.background || '',
      toons: enrichedToons,
      // This zone's OWN effective cosmetics (see resolveZoneCosmeticStyles) — independent of the
      // ownerName-level border/glow fields below, which stay the account-wide default for any
      // other consumer that isn't zone-aware yet.
      borderCMoonId: cosmetic.borderCMoonId ?? null,
      glowCMoonId: cosmetic.glowCMoonId ?? null,
      border: cosmetic.border ?? null,
      glow: cosmetic.glow ?? null
    }
  })

  // A captain always displays as "Captain" regardless of their actually-earned rank tier — see
  // displayRankName in server/utils/cmoon.js. Only worth the extra lookup when there's a cMoon
  // rank name to potentially override in the first place.
  //
  // GlobalGameConfig.cMoonCaptainDisplayHomeTeamEnabled (default on) — see
  // resolveCaptainDisplayCMoonId's own comment: a captain who's prestiged away from their
  // captained cMoon shows THAT team here (name/color/avatar + "Captain"), not the prestige cMoon
  // they actually belong to now. Falls through to the ordinary per-current-cMoon check whenever
  // there's no override (toggle off, or just an ordinary captain of their own current team).
  let isCaptain = false
  let displayCMoon = (cMoonEnabled && user.cMoon) || null
  if (cMoonEnabled && user.cMoon) {
    const homeCMoonId = await resolveCaptainDisplayCMoonId(user.id, user.cMoonId, cMoonConfig)
    if (homeCMoonId) {
      isCaptain = true
      displayCMoon = await prisma.cMoon.findUnique({
        where: { id: homeCMoonId },
        select: { id: true, name: true, color: true, avatarPath: true, pageBannerImagePath: true },
      }) || user.cMoon
    } else {
      isCaptain = await isCMoonCaptain(user.cMoonId, user.id)
    }
  }

  // 7) Return the payload containing owner info and the 3-zone array
  return {
    ownerId: user.id,
    avatar: user.avatar,
    ownerName: user.username,
    // Lets the client show the "Recyclon" header + Empty button without hardcoding the
    // (admin-overridable via OFFICIAL_USERNAME) account name itself. True for the Official
    // account on every view of its own page — nobody ever signs in as it, so this is never
    // gated on viewerIsOwner the way a normal player's own controls would be.
    isReOrbitRecyclon: isOfficial,
    // Lets MyCzone.vue show Build controls for an admin here even though isOwnZone (computed
    // client-side from the logged-in username) is never true for the Official account — see this
    // route's own isAdminEditable comment above.
    isAdminEditable,
    isBooster: user.isBooster,
    isFavorited,
    favoriteCount,
    lastActivity: user.lastActivity ?? null,
    cMoon: displayCMoon,
    cMoonRankName: displayCMoon ? displayRankName(user.currentCMoonRank?.name, isCaptain) : null,
    // Permanent personal achievement, independent of cMoonEnabled/membership — same "survives
    // leaving the cMoon that granted it" stance as the border/glow cosmetics below.
    prestigeLevel: user.prestigeLevel || 0,
    // Independent of cMoonEnabled/membership above — an earned border/glow is a permanent
    // personal cosmetic, visible even if the member later leaves the cMoon that granted it.
    // Mutually exclusive at equip time, so at most one of these two is ever non-null.
    // Prefer the (user, cMoon) UserCMoonBorder/Glow row fetched above, which carries the actual
    // granted effect; equippedBorderRow/equippedGlowRow should always exist whenever
    // equippedBorderCMoonId/equippedGlowCMoonId is set (equip only ever targets an already-owned
    // cMoon — see server/api/czone/border.post.js), but fall back to the plain CMoon relation
    // (still resolves to the legacy defaults, never crashes) in case that invariant is ever violated.
    border: equippedBorderRow
      ? resolveBorderStyle(equippedBorderRow)
      : (user.equippedBorder ? resolveBorderStyle({ cMoonId: user.equippedBorder.id, cMoon: user.equippedBorder, effect: null }) : null),
    glow: equippedGlowRow
      ? resolveGlowStyle(equippedGlowRow)
      : (user.equippedGlow ? resolveGlowStyle({ cMoonId: user.equippedGlow.id, cMoon: user.equippedGlow, effect: null }) : null),
    cZone: {
      id: chosenZone.id,
      zones: enrichedZones,
      isPublic: chosenZone.isPublic ?? true,
      // Clamped here (not just at set-time) since targetCount can shrink after the owner last
      // chose a main zone — e.g. an admin lowering GlobalGameConfig.czoneCount. See
      // User.mainZoneIndex's own schema comment; MyCzone.vue uses this as the zone it opens on.
      mainZoneIndex: Math.min(Math.max(0, Number(user.mainZoneIndex ?? 0)), enrichedZones.length - 1)
    }
  }
})
