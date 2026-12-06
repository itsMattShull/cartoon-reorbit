// server/api/auth/me.get.js
import { defineEventHandler, createError, getCookie, setHeader } from 'h3'
import jwt from 'jsonwebtoken'
import { prisma } from '@/server/prisma'
import { refreshDiscordTokenAndRoles } from '../../utils/refreshDiscordTokenAndRoles.js'
import { resolveBorderStyle, resolveGlowStyle } from '@/server/utils/czoneEffect'
import { adminScopeOf } from '@/utils/adminPermissions'
import { SUPER_ADMIN_DISCORD_ID } from '@/server/utils/adminAuth'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)

  // Try middleware‑injected userId first; otherwise fall back to the persistent JWT cookie.
  let userId = event.context.userId

  if (!userId) {
    const token = getCookie(event, 'session')
    if (token) {
      try {
        const payload = jwt.verify(token, config.jwtSecret)
        userId = payload.sub
        event.context.userId = userId // make it available to downstream handlers
      } catch {
        // Invalid or expired cookie – treat as unauthenticated
      }
    }
  }

  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'Not authenticated' })
  }

  // Fetch only the fields we need, including inGuild as a scalar
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      discordId: true,
      discordTag: true,
      discordAvatar: true,
      avatar: true,
      username: true,
      roles: true,
      banned: true,
      active: true,
      suspendedUntil: true,
      suspendedReason: true,
      isAdmin: true,
      adminRestricted: true,
      adminPermissions: true,
      inGuild: true,
      points: true,
      isBooster: true,
      additionalCzones: true,
      mainZoneIndex: true,
      surveyAnswers: { select: { userId: true } },
      equippedBorderCMoonId: true,
      equippedGlowCMoonId: true,
      chosenSpecialAttackId: true,
      chosenElementId: true,
    }
  })

  if (!user) {
    throw createError({ statusCode: 404, statusMessage: 'User not found' })
  }

  if (user.banned) {
    throw createError({ statusCode: 403, statusMessage: 'Banned' })
  }

  // Temporary suspension — see User.suspendedUntil's schema comment. The ISO timestamp is
  // embedded in the message itself (not a separate `data` field) so composables/useAuth.js's
  // existing string-matching catch block can redirect with it in one place, the same way it
  // already does for the Banned case above.
  if (user.suspendedUntil && user.suspendedUntil > new Date()) {
    throw createError({ statusCode: 403, statusMessage: `Suspended until ${user.suspendedUntil.toISOString()}` })
  }

  // Ensure fresh tokens and up-to-date roles
  await refreshDiscordTokenAndRoles(prisma, user, config)

  const [ctoonCountRows, lockAgg, unreadNotifications, ownedBorders, ownedGlows] = await Promise.all([
    // Total and distinct owned cToons in one statement. This used to be a count plus a groupBy
    // that shipped one row per distinct cToon back to Node only to read its length — on every
    // page load and every internal auth re-fetch, growing with the user's collection.
    prisma.$queryRaw`
      SELECT COUNT(*)::int AS "total", COUNT(DISTINCT "ctoonId")::int AS "unique"
      FROM "UserCtoon"
      WHERE "userId" = ${user.id} AND "burnedAt" IS NULL
    `,
    // Points committed to live auction bids and pending trade offers. UserPoints
    // .points is the GROSS balance — locks are an overlay that every spend path
    // subtracts at spend time — so without this the sidebar shows a number the
    // user cannot actually spend.
    //
    // Both of these ride the /api/auth/me request rather than getting endpoints
    // of their own. Every handler here authenticates by internally re-fetching
    // this route, so a separate endpoint for either figure would re-derive this
    // entire payload (including the two collection aggregates above) to return
    // one integer. Added to the existing Promise.all, they cost one extra
    // round trip each on a request that was happening anyway.
    prisma.lockedPoints.aggregate({
      _sum: { amount: true },
      where: { userId: user.id, status: 'ACTIVE' }
    }),
    prisma.notification.count({ where: { userId: user.id, readAt: null } }),
    // Every cMoon this user has ever earned a border for (small — one row per cMoon they've
    // reached a border-granting affinity level in), so the cZone editor can offer an equip
    // picker without a dedicated round trip.
    prisma.userCMoonBorder.findMany({
      where: { userId: user.id },
      select: { cMoonId: true, cMoon: { select: { name: true, color: true } }, effect: true }
    }),
    // Same idea as ownedBorders above, for the alternative glow cosmetic.
    prisma.userCMoonGlow.findMany({
      where: { userId: user.id },
      select: { cMoonId: true, cMoon: { select: { name: true, color: true } }, effect: true }
    })
  ])

  const ctoonCount = ctoonCountRows[0]?.total ?? 0
  const uniqueCtoonCount = ctoonCountRows[0]?.unique ?? 0
  const lockedPoints = lockAgg._sum.amount || 0
  const grossPoints  = user.points?.points || 0

  // Without this, a browser's HTTP disk cache is free to serve a previous response (even a
  // previous 401, from before login, or from a now-stale session) instead of hitting the
  // network on a later identical GET — nothing else about this request varies by cookie from
  // the cache's point of view. Android Chrome leans on exactly that cache when fast-restoring a
  // tab it froze or discarded under memory pressure (routine on lower-RAM devices), which is
  // what made this endpoint intermittently hand back a stale/unauthenticated result right after
  // backgrounding and returning to the app — wiping composables/useAuth.js's `user.value` (see
  // its own fetchSelf() comment) and, downstream, hiding owner-only UI like the Lock Copy/
  // Recycle buttons on a cToon info card until the player logged out and back in. Every other
  // per-user dynamic GET in this codebase already sets this (see e.g.
  // server/api/collection/self/summary.get.js) — this route, hit on nearly every authenticated
  // request via the internal re-fetch pattern noted above, was simply missing it.
  setHeader(event, 'Cache-Control', 'no-store')

  // Return full session data
  return {
    id: user.id,
    discordId: user.discordId,
    discordTag: user.discordTag,
    discordAvatar: user.discordAvatar,
    avatar: user.avatar,
    username: user.username || null,
    roles: user.roles,
    points: grossPoints,
    lockedPoints,
    // What the user can actually commit right now. Clamped for display only; the
    // spend paths do their own arithmetic and must not be fed a clamped figure.
    availablePoints: Math.max(0, grossPoints - lockedPoints),
    unreadNotifications,
    needsSetup: !(user.username && user.avatar && ctoonCount > 0),
    inGuild: user.inGuild,
    isAdmin: user.isAdmin,
    // Sub-admin scope. The super admin is always full whatever the row says. Clients use this
    // only to shape the UI; server/middleware/require-admin-scope.js is what enforces it.
    adminScope: user.discordId === SUPER_ADMIN_DISCORD_ID
      ? { full: true, permissions: [] }
      : adminScopeOf(user),
    active: user.active,
    ctoonCount,
    uniqueCtoonCount,
    isBooster: user.isBooster,
    additionalCzones: user.additionalCzones ?? 0,
    mainZoneIndex: user.mainZoneIndex ?? 0,
    surveyComplete: !!user.surveyAnswers,
    equippedBorderCMoonId: user.equippedBorderCMoonId || null,
    ownedBorders: ownedBorders.map(resolveBorderStyle),
    equippedGlowCMoonId: user.equippedGlowCMoonId || null,
    ownedGlows: ownedGlows.map(resolveGlowStyle),
    // This player's own cMoon special-attack choice (see User.chosenSpecialAttackId) — the
    // settings page's picker uses this to pre-select the current choice; whether it's still
    // actually in effect (CMoonSpecialAttack.playerChoice may have since been toggled off) is
    // re-checked live at battle time, never assumed here.
    chosenSpecialAttackId: user.chosenSpecialAttackId || null,
    // This player's own cMoon Element choice (see User.chosenElementId) — same "pre-select the
    // current choice, re-checked live at battle/raid time" stance as chosenSpecialAttackId above.
    chosenElementId: user.chosenElementId || null,
  }
})
