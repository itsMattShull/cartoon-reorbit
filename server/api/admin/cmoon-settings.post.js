// server/api/admin/cmoon-settings.post.js
// Dedicated toggle for the cMoon feature flag, kept separate from the general
// global-config endpoint so the whole feature can be ripped out later by
// deleting this file + the cMoon-specific tables, without touching anything else.
import { defineEventHandler, readBody, getRequestHeader, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { logAdminChange } from '@/server/utils/adminChangeLog'
import { invalidateGlobalConfigCache, isValidHexColor } from '@/server/utils/cmoon'
import { parseCMoonPrestigeGradientColors, resolveCMoonPrestigeAppearance } from '@/server/utils/cmoonPrestigeAppearance'
import { assertSameOrigin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  // Pre-existing gap: this endpoint had no CSRF check before it also grew the two
  // cMoonBattlePopup* fields below — added while touching this file for that, matching every
  // other admin mutation endpoint's convention (see server/utils/requireAdmin.js).
  assertSameOrigin(event)
  const cookie = getRequestHeader(event, 'cookie') || ''
  let me
  try { me = await $fetch('/api/auth/me', { headers: { cookie } }) } catch { throw createError({ statusCode: 401, statusMessage: 'Unauthorized' }) }
  if (!me?.isAdmin) throw createError({ statusCode: 403, statusMessage: 'Forbidden — Admins only' })

  const body = await readBody(event)

  const existing = await db.globalGameConfig.findUnique({ where: { id: 'singleton' } })
  const wasEnabled = !!existing?.cMoonEnabled

  const data = {}
  // Gated like every other field below (not always-on): this endpoint now has THREE separate
  // save buttons in AdminCMoon.vue (the flag itself, the enemy-battles flag, the popup settings),
  // and each one previously had to echo back its own client-cached copy of cMoonEnabled just to
  // avoid clobbering it on every save — a stale copy in one browser tab (e.g. after another admin
  // flips it elsewhere) would then silently un-toggle it as a side effect of an unrelated save.
  // Omitted entirely, it now just preserves whatever's already in the DB.
  let enabled = wasEnabled
  if (body?.cMoonEnabled !== undefined) {
    enabled = !!body.cMoonEnabled
    data.cMoonEnabled = enabled
    // Rising edge only: starting the feature (re)sets the launch timestamp, purely informational
    // (shown in the admin panel as "Launched X"). Flipping it off never touches this — turning it
    // back on later doesn't reset it unexpectedly. There is no selection deadline to set: players
    // pick a cMoon or explicitly opt out, with no auto-assignment either way.
    if (enabled && !wasEnabled) {
      data.cMoonEnabledAt = new Date()
    }
  }

  // Optional: how long an opted-out player must wait before rejoining (see
  // computeCMoonRejoinAvailableAt in server/utils/cmoon.js). Omitted from the body when this
  // request is only toggling the feature flag itself — preserves the existing value in that case.
  if (body?.cMoonOptOutCooldownDays !== undefined) {
    const days = Number(body.cMoonOptOutCooldownDays)
    if (!Number.isInteger(days) || days < 0 || days > 365) {
      throw createError({ statusCode: 400, statusMessage: 'Cooldown must be a whole number of days between 0 and 365' })
    }
    data.cMoonOptOutCooldownDays = days
  }

  // Master on/off switch for cMoon Prestige — see GlobalGameConfig.cMoonPrestigeEnabled's schema
  // comment and server/utils/cmoonPrestige.js.
  if (body?.cMoonPrestigeEnabled !== undefined) {
    data.cMoonPrestigeEnabled = !!body.cMoonPrestigeEnabled
  }

  // "Epic" prestige-cMoon appearance — see GlobalGameConfig.cMoonPrestigeGradientColors's own
  // schema comment and resolveCMoonPrestigeAppearance in server/utils/cmoon.js, the only reader.
  // Each of the four is independently omittable (undefined = leave as-is) and independently
  // resettable to the shipped default by explicitly sending null.
  if (body?.cMoonPrestigeGradientColors !== undefined) {
    const parsed = parseCMoonPrestigeGradientColors(body.cMoonPrestigeGradientColors)
    if (!parsed.ok) throw createError({ statusCode: 400, statusMessage: parsed.message })
    data.cMoonPrestigeGradientColors = parsed.data
  }
  if (body?.cMoonPrestigeAccentColor !== undefined) {
    if (body.cMoonPrestigeAccentColor !== null && !isValidHexColor(body.cMoonPrestigeAccentColor)) {
      throw createError({ statusCode: 400, statusMessage: 'Accent color must be a hex value like #3366ff' })
    }
    data.cMoonPrestigeAccentColor = body.cMoonPrestigeAccentColor || null
  }
  if (body?.cMoonPrestigeGlowBlurPx !== undefined) {
    if (body.cMoonPrestigeGlowBlurPx === null) {
      data.cMoonPrestigeGlowBlurPx = null
    } else {
      // Strictly typeof 'number', not Number(...) — a cleared <input> can submit '' (an admin
      // selects-all-and-deletes meaning to retype), and Number('') is 0, which would otherwise
      // silently pass the 0-12 range check and save as "no glow" rather than erroring.
      const px = body.cMoonPrestigeGlowBlurPx
      if (typeof px !== 'number' || !Number.isInteger(px) || px < 0 || px > 12) {
        throw createError({ statusCode: 400, statusMessage: 'Glow blur must be a whole number of pixels between 0 and 12' })
      }
      data.cMoonPrestigeGlowBlurPx = px
    }
  }
  if (body?.cMoonPrestigeGlowOpacity !== undefined) {
    if (body.cMoonPrestigeGlowOpacity === null) {
      data.cMoonPrestigeGlowOpacity = null
    } else {
      // See the matching comment on cMoonPrestigeGlowBlurPx above — Number('') is 0, a valid
      // opacity, so a cleared field must be rejected by type, not coerced.
      const opacity = body.cMoonPrestigeGlowOpacity
      if (typeof opacity !== 'number' || !Number.isFinite(opacity) || opacity < 0 || opacity > 1) {
        throw createError({ statusCode: 400, statusMessage: 'Glow opacity must be a number between 0 and 1' })
      }
      data.cMoonPrestigeGlowOpacity = opacity
    }
  }

  // Master on/off switch for the whole cMoon Enemy Battles feature — see
  // GlobalGameConfig.cMoonEnemyBattlesEnabled's schema comment. Checked before anything else in
  // server/api/cmoon/battle/consider.post.js and start.post.js, independent of the appearance-rate
  // knobs below (those only matter once this is on).
  if (body?.cMoonEnemyBattlesEnabled !== undefined) {
    data.cMoonEnemyBattlesEnabled = !!body.cMoonEnemyBattlesEnabled
  }

  // How often the cMoon Enemy Battles popup rolls on page navigation, and how long a player must
  // wait after being offered one (whether they fought or declined) before being offered again —
  // see server/api/cmoon/battle/consider.post.js, the only reader of either field.
  if (body?.cMoonBattlePopupChancePercent !== undefined) {
    const pct = Number(body.cMoonBattlePopupChancePercent)
    if (!Number.isInteger(pct) || pct < 0 || pct > 100) {
      throw createError({ statusCode: 400, statusMessage: 'Battle popup chance must be a whole number between 0 and 100' })
    }
    data.cMoonBattlePopupChancePercent = pct
  }
  if (body?.cMoonBattlePopupCooldownMinutes !== undefined) {
    const minutes = Number(body.cMoonBattlePopupCooldownMinutes)
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) {
      throw createError({ statusCode: 400, statusMessage: 'Solo battle popup cooldown must be a whole number of minutes between 0 and 1440' })
    }
    data.cMoonBattlePopupCooldownMinutes = minutes
  }
  // Separate from the solo cooldown above — see GlobalGameConfig.cMoonRaidBattlePopupCooldownMinutes's
  // own schema comment for why these are two independent settings now.
  if (body?.cMoonRaidBattlePopupCooldownMinutes !== undefined) {
    const minutes = Number(body.cMoonRaidBattlePopupCooldownMinutes)
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) {
      throw createError({ statusCode: 400, statusMessage: 'Raid boss popup cooldown must be a whole number of minutes between 0 and 1440' })
    }
    data.cMoonRaidBattlePopupCooldownMinutes = minutes
  }

  // Caps how many NON-raid-boss enemies a single player can be offered within a rolling window —
  // see GlobalGameConfig.cMoonEnemySpawnCapCount's own schema comment. 0 disables the cap (same
  // "0 disables" convention as the popup chance % above); the window field is only meaningful once
  // the cap itself is > 0, but still validated independently so an admin can pre-set it either way.
  if (body?.cMoonEnemySpawnCapCount !== undefined) {
    const cap = Number(body.cMoonEnemySpawnCapCount)
    if (!Number.isInteger(cap) || cap < 0 || cap > 1000) {
      throw createError({ statusCode: 400, statusMessage: 'Spawn cap must be a whole number between 0 and 1000' })
    }
    data.cMoonEnemySpawnCapCount = cap
  }
  if (body?.cMoonEnemySpawnCapWindowHours !== undefined) {
    const hours = Number(body.cMoonEnemySpawnCapWindowHours)
    if (!Number.isInteger(hours) || hours < 1 || hours > 720) {
      throw createError({ statusCode: 400, statusMessage: 'Spawn cap window must be a whole number of hours between 1 and 720' })
    }
    data.cMoonEnemySpawnCapWindowHours = hours
  }

  // Discord channel a raid boss announcement posts to — see announceCMoonRaidBoss in
  // server/utils/discord.js. Same admin-configurable-with-env-fallback shape as
  // achievementDiscordChannelId; empty string clears it back to null (falls back to
  // DISCORD_ANNOUNCEMENTS_CHANNEL).
  if (body?.cMoonRaidBossDiscordChannelId !== undefined) {
    const raw = typeof body.cMoonRaidBossDiscordChannelId === 'string' ? body.cMoonRaidBossDiscordChannelId.trim() : ''
    data.cMoonRaidBossDiscordChannelId = raw || null
  }

  // How long a raid's FORMING join window stays open by default — see
  // GlobalGameConfig.cMoonRaidJoinWindowSeconds' own schema comment. 15-120s; a raid leader's own
  // keep-open/speed-vote controls (cmoonRaidSocket.js) operate independently on top of this.
  if (body?.cMoonRaidJoinWindowSeconds !== undefined) {
    const seconds = Number(body.cMoonRaidJoinWindowSeconds)
    if (!Number.isInteger(seconds) || seconds < 15 || seconds > 120) {
      throw createError({ statusCode: 400, statusMessage: 'Raid join window must be a whole number of seconds between 15 and 120' })
    }
    data.cMoonRaidJoinWindowSeconds = seconds
  }

  // Whether the join window above is allowed to force-start combat on expiry — see
  // GlobalGameConfig.cMoonRaidJoinWindowAutoStartEnabled's own schema comment. Snapshotted onto
  // each raid at creation, same as every other raid-wide toggle.
  if (body?.cMoonRaidJoinWindowAutoStartEnabled !== undefined) {
    data.cMoonRaidJoinWindowAutoStartEnabled = !!body.cMoonRaidJoinWindowAutoStartEnabled
  }

  // How long combat waits after the party's last seat fills before actually starting — see
  // GlobalGameConfig.cMoonRaidLastJoinerGraceSeconds' own schema comment. 0-30s; 0 restores the
  // old instant-start-on-full-party behavior.
  if (body?.cMoonRaidLastJoinerGraceSeconds !== undefined) {
    const seconds = Number(body.cMoonRaidLastJoinerGraceSeconds)
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > 30) {
      throw createError({ statusCode: 400, statusMessage: 'Last-joiner grace period must be a whole number of seconds between 0 and 30' })
    }
    data.cMoonRaidLastJoinerGraceSeconds = seconds
  }

  // Solo-raid points multiplier — see GlobalGameConfig.cMoonRaidSoloRewardMultiplierPercent's own
  // schema comment. 100 = no bonus (the default), up to 500.
  if (body?.cMoonRaidSoloRewardMultiplierPercent !== undefined) {
    const pct = Number(body.cMoonRaidSoloRewardMultiplierPercent)
    if (!Number.isInteger(pct) || pct < 100 || pct > 500) {
      throw createError({ statusCode: 400, statusMessage: 'Solo raid reward multiplier must be a whole number between 100 and 500' })
    }
    data.cMoonRaidSoloRewardMultiplierPercent = pct
  }

  // Every player's starting/max HP for a cMoon Enemy Battle (solo or raid) — see
  // getPlayerCombatMaxHp() in server/utils/cmoon.js, the only reader. Bounded the same way
  // CMoonEnemyMember's own maxHp is (server/utils/cmoonEnemy.js's MAX_HP_MIN/MAX_HP_MAX): each
  // round deals at most one hit, so a value far above this range would make every PER_PLAYER
  // enemy effectively unwinnable on the admin's side of the fight, not just the player's.
  if (body?.cMoonEnemyBattleDefaultHp !== undefined) {
    const hp = Number(body.cMoonEnemyBattleDefaultHp)
    if (!Number.isInteger(hp) || hp < 1 || hp > 50) {
      throw createError({ statusCode: 400, statusMessage: 'Default HP must be a whole number between 1 and 50' })
    }
    data.cMoonEnemyBattleDefaultHp = hp
  }

  // Stamina mechanic (solo battles only) — see GlobalGameConfig.cMoonEnemyBattleStartingStamina's
  // own schema comment. 0 disables it for every new battle; upper bound matches the HP field's
  // own "keep this sane relative to a fight's own round count" reasoning above.
  if (body?.cMoonEnemyBattleStartingStamina !== undefined) {
    const stamina = Number(body.cMoonEnemyBattleStartingStamina)
    if (!Number.isInteger(stamina) || stamina < 0 || stamina > 50) {
      throw createError({ statusCode: 400, statusMessage: 'Starting stamina must be a whole number between 0 and 50' })
    }
    data.cMoonEnemyBattleStartingStamina = stamina
  }
  if (body?.cMoonEnemyBattleBlockCounterDamage !== undefined) {
    const dmg = Number(body.cMoonEnemyBattleBlockCounterDamage)
    if (!Number.isInteger(dmg) || dmg < 0 || dmg > 50) {
      throw createError({ statusCode: 400, statusMessage: 'Block counter damage must be a whole number between 0 and 50' })
    }
    data.cMoonEnemyBattleBlockCounterDamage = dmg
  }

  // "Higher tiered enemies first" — see GlobalGameConfig.cMoonEnemyHigherTierFirst's own schema
  // comment. Read by consider.post.js's candidate roll, nowhere else.
  if (body?.cMoonEnemyHigherTierFirst !== undefined) {
    data.cMoonEnemyHigherTierFirst = !!body.cMoonEnemyHigherTierFirst
  }

  // "Captain boost effect" — see GlobalGameConfig.cMoonCaptainBoostEnabled's own schema comment.
  // Read live (never snapshotted onto an in-flight raid except the toggle itself) by
  // effectiveHitStreakThreshold in server/utils/cmoonEnemyRaid.js.
  if (body?.cMoonCaptainBoostEnabled !== undefined) {
    data.cMoonCaptainBoostEnabled = !!body.cMoonCaptainBoostEnabled
  }

  // "Display captains with their cMoon rather than prestige" — see
  // GlobalGameConfig.cMoonCaptainDisplayHomeTeamEnabled's own schema comment and
  // resolveCaptainDisplayCMoonId in server/utils/cmoon.js, the single resolver every reader
  // (cZone, raid/PvP participant profiles) calls.
  if (body?.cMoonCaptainDisplayHomeTeamEnabled !== undefined) {
    data.cMoonCaptainDisplayHomeTeamEnabled = !!body.cMoonCaptainDisplayHomeTeamEnabled
  }

  // Solo raid queueing / private raid lobbies — see GlobalGameConfig.cMoonRaidSoloQueueEnabled/
  // cMoonRaidPrivateLobbiesEnabled's own schema comments. Snapshotted onto each raid at creation
  // (cmoonraid:start) same as every other raid-wide toggle, so flipping either here never
  // retroactively changes a raid already in flight.
  if (body?.cMoonRaidSoloQueueEnabled !== undefined) {
    data.cMoonRaidSoloQueueEnabled = !!body.cMoonRaidSoloQueueEnabled
  }
  if (body?.cMoonRaidPrivateLobbiesEnabled !== undefined) {
    data.cMoonRaidPrivateLobbiesEnabled = !!body.cMoonRaidPrivateLobbiesEnabled
  }

  // Raid rejoin cooldown — see GlobalGameConfig.cMoonRaidRejoinCooldownEnabled/
  // cMoonRaidRejoinCooldownSeconds' own schema comments. Off by default; 0-10000 seconds.
  if (body?.cMoonRaidRejoinCooldownEnabled !== undefined) {
    data.cMoonRaidRejoinCooldownEnabled = !!body.cMoonRaidRejoinCooldownEnabled
  }
  if (body?.cMoonRaidRejoinCooldownSeconds !== undefined) {
    const seconds = Number(body.cMoonRaidRejoinCooldownSeconds)
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > 10000) {
      throw createError({ statusCode: 400, statusMessage: 'Raid rejoin cooldown must be a whole number of seconds between 0 and 10000' })
    }
    data.cMoonRaidRejoinCooldownSeconds = seconds
  }

  // AFK-kick raid penalty — see GlobalGameConfig.cMoonRaidAfkKickPenaltyEnabled/
  // cMoonRaidAfkKickPenaltySeconds' own schema comments. Off by default; 0-10000 seconds.
  if (body?.cMoonRaidAfkKickPenaltyEnabled !== undefined) {
    data.cMoonRaidAfkKickPenaltyEnabled = !!body.cMoonRaidAfkKickPenaltyEnabled
  }
  if (body?.cMoonRaidAfkKickPenaltySeconds !== undefined) {
    const seconds = Number(body.cMoonRaidAfkKickPenaltySeconds)
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > 10000) {
      throw createError({ statusCode: 400, statusMessage: 'AFK-kick raid penalty must be a whole number of seconds between 0 and 10000' })
    }
    data.cMoonRaidAfkKickPenaltySeconds = seconds
  }

  // How long a player gets to choose their move each combat round — see
  // GlobalGameConfig.cMoonRaidRoundTimeoutSeconds' own schema comment. 5-120s.
  if (body?.cMoonRaidRoundTimeoutSeconds !== undefined) {
    const seconds = Number(body.cMoonRaidRoundTimeoutSeconds)
    if (!Number.isInteger(seconds) || seconds < 5 || seconds > 120) {
      throw createError({ statusCode: 400, statusMessage: 'Raid round timeout must be a whole number of seconds between 5 and 120' })
    }
    data.cMoonRaidRoundTimeoutSeconds = seconds
  }

  // How many consecutive rounds of inaction get a player AFK-kicked from an IN_PROGRESS raid —
  // see GlobalGameConfig.cMoonRaidAfkKickRounds' own schema comment. 1-20 rounds.
  if (body?.cMoonRaidAfkKickRounds !== undefined) {
    const rounds = Number(body.cMoonRaidAfkKickRounds)
    if (!Number.isInteger(rounds) || rounds < 1 || rounds > 20) {
      throw createError({ statusCode: 400, statusMessage: 'AFK-kick round threshold must be a whole number between 1 and 20' })
    }
    data.cMoonRaidAfkKickRounds = rounds
  }

  // cMoon points awarded for solving a riddle (either kind) — see claimCMoonRiddleSolve in
  // server/utils/cmoonRiddle.js, the only reader.
  if (body?.cMoonRiddlePoints !== undefined) {
    const pts = Number(body.cMoonRiddlePoints)
    if (!Number.isInteger(pts) || pts < 0 || pts > 10000) {
      throw createError({ statusCode: 400, statusMessage: 'Riddle points must be a whole number between 0 and 10000' })
    }
    data.cMoonRiddlePoints = pts
  }

  // Weekly riddle auto-posting schedule — see server/cron/cmoon-riddle-rotation.js, the only
  // reader of all four fields together.
  if (body?.cMoonRiddleRotationEnabled !== undefined) {
    data.cMoonRiddleRotationEnabled = !!body.cMoonRiddleRotationEnabled
  }
  if (body?.cMoonRiddleRotationDayOfWeek !== undefined) {
    const dow = Number(body.cMoonRiddleRotationDayOfWeek)
    if (!Number.isInteger(dow) || dow < 0 || dow > 6) {
      throw createError({ statusCode: 400, statusMessage: 'Rotation day of week must be 0 (Sunday) through 6 (Saturday)' })
    }
    data.cMoonRiddleRotationDayOfWeek = dow
  }
  if (body?.cMoonRiddleRotationHour !== undefined) {
    const hour = Number(body.cMoonRiddleRotationHour)
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
      throw createError({ statusCode: 400, statusMessage: 'Rotation hour must be a whole number between 0 and 23' })
    }
    data.cMoonRiddleRotationHour = hour
  }
  if (body?.cMoonRiddleRotationMinute !== undefined) {
    const minute = Number(body.cMoonRiddleRotationMinute)
    if (!Number.isInteger(minute) || minute < 0 || minute > 59) {
      throw createError({ statusCode: 400, statusMessage: 'Rotation minute must be a whole number between 0 and 59' })
    }
    data.cMoonRiddleRotationMinute = minute
  }

  // cMoon points awarded to EACH cMoon that completes a split-clue scavenger hunt — see
  // claimCMoonHuntCompletion in server/utils/cmoonHunt.js, the only reader.
  if (body?.cMoonHuntPoints !== undefined) {
    const pts = Number(body.cMoonHuntPoints)
    if (!Number.isInteger(pts) || pts < 0 || pts > 10000) {
      throw createError({ statusCode: 400, statusMessage: 'Hunt points must be a whole number between 0 and 10000' })
    }
    data.cMoonHuntPoints = pts
  }

  // Team milestone posts (enemies defeated / team points) — see
  // GlobalGameConfig.cMoonTeamMilestoneEnabled's own schema comment, the only reader besides this
  // endpoint being announceTeamEnemiesMilestone/announceTeamPointsMilestones in
  // server/utils/cmoonDiscordEvents.js.
  if (body?.cMoonTeamMilestoneEnabled !== undefined) {
    data.cMoonTeamMilestoneEnabled = !!body.cMoonTeamMilestoneEnabled
  }
  if (body?.cMoonTeamMilestoneEnemiesInterval !== undefined) {
    const n = Number(body.cMoonTeamMilestoneEnemiesInterval)
    if (!Number.isInteger(n) || n < 1 || n > 100000) {
      throw createError({ statusCode: 400, statusMessage: 'Enemies-defeated milestone interval must be a whole number between 1 and 100000' })
    }
    data.cMoonTeamMilestoneEnemiesInterval = n
  }
  if (body?.cMoonTeamMilestonePointsInterval !== undefined) {
    const n = Number(body.cMoonTeamMilestonePointsInterval)
    if (!Number.isInteger(n) || n < 1 || n > 1000000) {
      throw createError({ statusCode: 400, statusMessage: 'Points milestone interval must be a whole number between 1 and 1000000' })
    }
    data.cMoonTeamMilestonePointsInterval = n
  }

  // Rank-up team-channel announcement — see announceCMoonRankUp/announceCMoonRankUpFromRecalc in
  // server/utils/cmoonDiscordEvents.js, the only readers.
  if (body?.cMoonRankUpAnnounceEnabled !== undefined) {
    data.cMoonRankUpAnnounceEnabled = !!body.cMoonRankUpAnnounceEnabled
  }
  if (body?.cMoonRankUpAnnounceMinSortOrder !== undefined) {
    const minSortOrder = Number(body.cMoonRankUpAnnounceMinSortOrder)
    if (!Number.isInteger(minSortOrder) || minSortOrder < 0 || minSortOrder > 1000) {
      throw createError({ statusCode: 400, statusMessage: 'Rank-up announce floor must be a whole number between 0 and 1000' })
    }
    data.cMoonRankUpAnnounceMinSortOrder = minSortOrder
  }

  // Solo Final Boss appearance ping — see pingFinalBossAppeared in server/utils/cmoonDiscordEvents.js.
  if (body?.cMoonFinalBossPingEnabled !== undefined) {
    data.cMoonFinalBossPingEnabled = !!body.cMoonFinalBossPingEnabled
  }
  if (body?.cMoonFinalBossPingCooldownMinutes !== undefined) {
    const minutes = Number(body.cMoonFinalBossPingCooldownMinutes)
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) {
      throw createError({ statusCode: 400, statusMessage: 'Final Boss ping cooldown must be a whole number of minutes between 0 and 1440' })
    }
    data.cMoonFinalBossPingCooldownMinutes = minutes
  }

  // New-member welcome post — see announceCMoonWelcome in server/utils/cmoonDiscordEvents.js.
  if (body?.cMoonWelcomePostEnabled !== undefined) {
    data.cMoonWelcomePostEnabled = !!body.cMoonWelcomePostEnabled
  }

  // Weekly top-slayer recap schedule — see server/cron/cmoon-weekly-recap.js, the only reader of
  // all four fields together (same shape as the riddle rotation schedule above).
  if (body?.cMoonWeeklyRecapEnabled !== undefined) {
    data.cMoonWeeklyRecapEnabled = !!body.cMoonWeeklyRecapEnabled
  }
  if (body?.cMoonWeeklyRecapDayOfWeek !== undefined) {
    const dow = Number(body.cMoonWeeklyRecapDayOfWeek)
    if (!Number.isInteger(dow) || dow < 0 || dow > 6) {
      throw createError({ statusCode: 400, statusMessage: 'Recap day of week must be 0 (Sunday) through 6 (Saturday)' })
    }
    data.cMoonWeeklyRecapDayOfWeek = dow
  }
  if (body?.cMoonWeeklyRecapHour !== undefined) {
    const hour = Number(body.cMoonWeeklyRecapHour)
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
      throw createError({ statusCode: 400, statusMessage: 'Recap hour must be a whole number between 0 and 23' })
    }
    data.cMoonWeeklyRecapHour = hour
  }
  if (body?.cMoonWeeklyRecapMinute !== undefined) {
    const minute = Number(body.cMoonWeeklyRecapMinute)
    if (!Number.isInteger(minute) || minute < 0 || minute > 59) {
      throw createError({ statusCode: 400, statusMessage: 'Recap minute must be a whole number between 0 and 59' })
    }
    data.cMoonWeeklyRecapMinute = minute
  }

  // End-of-season MVP recap — see postSeasonMvpRecap in server/utils/cmoonDiscordEvents.js,
  // triggered from start-new.post.js on every season rollover, not a cron.
  if (body?.cMoonSeasonMvpRecapEnabled !== undefined) {
    data.cMoonSeasonMvpRecapEnabled = !!body.cMoonSeasonMvpRecapEnabled
  }

  // Server-wide SHARED_POOL boss-defeat announcement — see announceSharedPoolBossDefeated in
  // server/utils/cmoonDiscordEvents.js, the only reader.
  if (body?.cMoonSharedBossDefeatAnnounceEnabled !== undefined) {
    data.cMoonSharedBossDefeatAnnounceEnabled = !!body.cMoonSharedBossDefeatAnnounceEnabled
  }

  const updated = await db.globalGameConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', dailyPointLimit: 100, ...data },
    update: data,
  })
  invalidateGlobalConfigCache()

  await logAdminChange(db, {
    userId: me.id,
    area: 'cMoon',
    key: 'cMoonEnabled',
    prevValue: {
      cMoonEnabled: wasEnabled,
      cMoonOptOutCooldownDays: existing?.cMoonOptOutCooldownDays,
      cMoonEnemyBattlesEnabled: existing?.cMoonEnemyBattlesEnabled,
      cMoonBattlePopupChancePercent: existing?.cMoonBattlePopupChancePercent,
      cMoonBattlePopupCooldownMinutes: existing?.cMoonBattlePopupCooldownMinutes,
      cMoonRaidBattlePopupCooldownMinutes: existing?.cMoonRaidBattlePopupCooldownMinutes,
      cMoonEnemySpawnCapCount: existing?.cMoonEnemySpawnCapCount,
      cMoonEnemySpawnCapWindowHours: existing?.cMoonEnemySpawnCapWindowHours,
      cMoonRaidBossDiscordChannelId: existing?.cMoonRaidBossDiscordChannelId,
      cMoonRaidJoinWindowSeconds: existing?.cMoonRaidJoinWindowSeconds,
      cMoonRaidJoinWindowAutoStartEnabled: existing?.cMoonRaidJoinWindowAutoStartEnabled,
      cMoonRaidLastJoinerGraceSeconds: existing?.cMoonRaidLastJoinerGraceSeconds,
      cMoonRaidSoloRewardMultiplierPercent: existing?.cMoonRaidSoloRewardMultiplierPercent,
      cMoonEnemyBattleDefaultHp: existing?.cMoonEnemyBattleDefaultHp,
      cMoonEnemyBattleStartingStamina: existing?.cMoonEnemyBattleStartingStamina,
      cMoonEnemyBattleBlockCounterDamage: existing?.cMoonEnemyBattleBlockCounterDamage,
      cMoonEnemyHigherTierFirst: existing?.cMoonEnemyHigherTierFirst,
      cMoonCaptainBoostEnabled: existing?.cMoonCaptainBoostEnabled,
      cMoonCaptainDisplayHomeTeamEnabled: existing?.cMoonCaptainDisplayHomeTeamEnabled,
      cMoonRaidSoloQueueEnabled: existing?.cMoonRaidSoloQueueEnabled,
      cMoonRaidPrivateLobbiesEnabled: existing?.cMoonRaidPrivateLobbiesEnabled,
      cMoonRaidRejoinCooldownEnabled: existing?.cMoonRaidRejoinCooldownEnabled,
      cMoonRaidRejoinCooldownSeconds: existing?.cMoonRaidRejoinCooldownSeconds,
      cMoonRaidAfkKickPenaltyEnabled: existing?.cMoonRaidAfkKickPenaltyEnabled,
      cMoonRaidAfkKickPenaltySeconds: existing?.cMoonRaidAfkKickPenaltySeconds,
      cMoonRaidRoundTimeoutSeconds: existing?.cMoonRaidRoundTimeoutSeconds,
      cMoonRaidAfkKickRounds: existing?.cMoonRaidAfkKickRounds,
      cMoonRiddlePoints: existing?.cMoonRiddlePoints,
      cMoonRiddleRotationEnabled: existing?.cMoonRiddleRotationEnabled,
      cMoonRiddleRotationDayOfWeek: existing?.cMoonRiddleRotationDayOfWeek,
      cMoonRiddleRotationHour: existing?.cMoonRiddleRotationHour,
      cMoonRiddleRotationMinute: existing?.cMoonRiddleRotationMinute,
      cMoonHuntPoints: existing?.cMoonHuntPoints,
      cMoonTeamMilestoneEnabled: existing?.cMoonTeamMilestoneEnabled,
      cMoonTeamMilestoneEnemiesInterval: existing?.cMoonTeamMilestoneEnemiesInterval,
      cMoonTeamMilestonePointsInterval: existing?.cMoonTeamMilestonePointsInterval,
      cMoonRankUpAnnounceEnabled: existing?.cMoonRankUpAnnounceEnabled,
      cMoonRankUpAnnounceMinSortOrder: existing?.cMoonRankUpAnnounceMinSortOrder,
      cMoonFinalBossPingEnabled: existing?.cMoonFinalBossPingEnabled,
      cMoonFinalBossPingCooldownMinutes: existing?.cMoonFinalBossPingCooldownMinutes,
      cMoonWelcomePostEnabled: existing?.cMoonWelcomePostEnabled,
      cMoonWeeklyRecapEnabled: existing?.cMoonWeeklyRecapEnabled,
      cMoonWeeklyRecapDayOfWeek: existing?.cMoonWeeklyRecapDayOfWeek,
      cMoonWeeklyRecapHour: existing?.cMoonWeeklyRecapHour,
      cMoonWeeklyRecapMinute: existing?.cMoonWeeklyRecapMinute,
      cMoonSeasonMvpRecapEnabled: existing?.cMoonSeasonMvpRecapEnabled,
      cMoonSharedBossDefeatAnnounceEnabled: existing?.cMoonSharedBossDefeatAnnounceEnabled,
      cMoonPrestigeGradientColors: existing?.cMoonPrestigeGradientColors,
      cMoonPrestigeAccentColor: existing?.cMoonPrestigeAccentColor,
      cMoonPrestigeGlowBlurPx: existing?.cMoonPrestigeGlowBlurPx,
      cMoonPrestigeGlowOpacity: existing?.cMoonPrestigeGlowOpacity,
    },
    newValue: {
      cMoonEnabled: enabled,
      cMoonEnabledAt: updated.cMoonEnabledAt,
      cMoonOptOutCooldownDays: updated.cMoonOptOutCooldownDays,
      cMoonEnemyBattlesEnabled: updated.cMoonEnemyBattlesEnabled,
      cMoonBattlePopupChancePercent: updated.cMoonBattlePopupChancePercent,
      cMoonBattlePopupCooldownMinutes: updated.cMoonBattlePopupCooldownMinutes,
      cMoonRaidBattlePopupCooldownMinutes: updated.cMoonRaidBattlePopupCooldownMinutes,
      cMoonEnemySpawnCapCount: updated.cMoonEnemySpawnCapCount,
      cMoonEnemySpawnCapWindowHours: updated.cMoonEnemySpawnCapWindowHours,
      cMoonRaidBossDiscordChannelId: updated.cMoonRaidBossDiscordChannelId,
      cMoonRaidJoinWindowSeconds: updated.cMoonRaidJoinWindowSeconds,
      cMoonRaidJoinWindowAutoStartEnabled: updated.cMoonRaidJoinWindowAutoStartEnabled,
      cMoonRaidLastJoinerGraceSeconds: updated.cMoonRaidLastJoinerGraceSeconds,
      cMoonRaidSoloRewardMultiplierPercent: updated.cMoonRaidSoloRewardMultiplierPercent,
      cMoonEnemyBattleDefaultHp: updated.cMoonEnemyBattleDefaultHp,
      cMoonEnemyBattleStartingStamina: updated.cMoonEnemyBattleStartingStamina,
      cMoonEnemyBattleBlockCounterDamage: updated.cMoonEnemyBattleBlockCounterDamage,
      cMoonEnemyHigherTierFirst: updated.cMoonEnemyHigherTierFirst,
      cMoonCaptainBoostEnabled: updated.cMoonCaptainBoostEnabled,
      cMoonCaptainDisplayHomeTeamEnabled: updated.cMoonCaptainDisplayHomeTeamEnabled,
      cMoonRaidSoloQueueEnabled: updated.cMoonRaidSoloQueueEnabled,
      cMoonRaidPrivateLobbiesEnabled: updated.cMoonRaidPrivateLobbiesEnabled,
      cMoonRaidRejoinCooldownEnabled: updated.cMoonRaidRejoinCooldownEnabled,
      cMoonRaidRejoinCooldownSeconds: updated.cMoonRaidRejoinCooldownSeconds,
      cMoonRaidAfkKickPenaltyEnabled: updated.cMoonRaidAfkKickPenaltyEnabled,
      cMoonRaidAfkKickPenaltySeconds: updated.cMoonRaidAfkKickPenaltySeconds,
      cMoonRaidRoundTimeoutSeconds: updated.cMoonRaidRoundTimeoutSeconds,
      cMoonRaidAfkKickRounds: updated.cMoonRaidAfkKickRounds,
      cMoonRiddlePoints: updated.cMoonRiddlePoints,
      cMoonRiddleRotationEnabled: updated.cMoonRiddleRotationEnabled,
      cMoonRiddleRotationDayOfWeek: updated.cMoonRiddleRotationDayOfWeek,
      cMoonRiddleRotationHour: updated.cMoonRiddleRotationHour,
      cMoonRiddleRotationMinute: updated.cMoonRiddleRotationMinute,
      cMoonHuntPoints: updated.cMoonHuntPoints,
      cMoonTeamMilestoneEnabled: updated.cMoonTeamMilestoneEnabled,
      cMoonTeamMilestoneEnemiesInterval: updated.cMoonTeamMilestoneEnemiesInterval,
      cMoonTeamMilestonePointsInterval: updated.cMoonTeamMilestonePointsInterval,
      cMoonRankUpAnnounceEnabled: updated.cMoonRankUpAnnounceEnabled,
      cMoonRankUpAnnounceMinSortOrder: updated.cMoonRankUpAnnounceMinSortOrder,
      cMoonFinalBossPingEnabled: updated.cMoonFinalBossPingEnabled,
      cMoonFinalBossPingCooldownMinutes: updated.cMoonFinalBossPingCooldownMinutes,
      cMoonWelcomePostEnabled: updated.cMoonWelcomePostEnabled,
      cMoonWeeklyRecapEnabled: updated.cMoonWeeklyRecapEnabled,
      cMoonWeeklyRecapDayOfWeek: updated.cMoonWeeklyRecapDayOfWeek,
      cMoonWeeklyRecapHour: updated.cMoonWeeklyRecapHour,
      cMoonWeeklyRecapMinute: updated.cMoonWeeklyRecapMinute,
      cMoonSeasonMvpRecapEnabled: updated.cMoonSeasonMvpRecapEnabled,
      cMoonSharedBossDefeatAnnounceEnabled: updated.cMoonSharedBossDefeatAnnounceEnabled,
      cMoonPrestigeGradientColors: updated.cMoonPrestigeGradientColors,
      cMoonPrestigeAccentColor: updated.cMoonPrestigeAccentColor,
      cMoonPrestigeGlowBlurPx: updated.cMoonPrestigeGlowBlurPx,
      cMoonPrestigeGlowOpacity: updated.cMoonPrestigeGlowOpacity,
    },
  })

  return {
    cMoonEnabled: updated.cMoonEnabled,
    cMoonEnabledAt: updated.cMoonEnabledAt,
    cMoonOptOutCooldownDays: updated.cMoonOptOutCooldownDays,
    cMoonPrestigeEnabled: updated.cMoonPrestigeEnabled,
    cMoonEnemyBattlesEnabled: updated.cMoonEnemyBattlesEnabled,
    cMoonBattlePopupChancePercent: updated.cMoonBattlePopupChancePercent,
    cMoonBattlePopupCooldownMinutes: updated.cMoonBattlePopupCooldownMinutes,
    cMoonRaidBattlePopupCooldownMinutes: updated.cMoonRaidBattlePopupCooldownMinutes,
    cMoonEnemySpawnCapCount: updated.cMoonEnemySpawnCapCount,
    cMoonEnemySpawnCapWindowHours: updated.cMoonEnemySpawnCapWindowHours,
    cMoonRaidBossDiscordChannelId: updated.cMoonRaidBossDiscordChannelId,
    cMoonRaidJoinWindowSeconds: updated.cMoonRaidJoinWindowSeconds,
    cMoonRaidJoinWindowAutoStartEnabled: updated.cMoonRaidJoinWindowAutoStartEnabled,
    cMoonRaidLastJoinerGraceSeconds: updated.cMoonRaidLastJoinerGraceSeconds,
    cMoonRaidSoloRewardMultiplierPercent: updated.cMoonRaidSoloRewardMultiplierPercent,
    cMoonEnemyBattleDefaultHp: updated.cMoonEnemyBattleDefaultHp,
    cMoonEnemyBattleStartingStamina: updated.cMoonEnemyBattleStartingStamina,
    cMoonEnemyBattleBlockCounterDamage: updated.cMoonEnemyBattleBlockCounterDamage,
    cMoonEnemyHigherTierFirst: updated.cMoonEnemyHigherTierFirst,
    cMoonCaptainBoostEnabled: updated.cMoonCaptainBoostEnabled,
    cMoonCaptainDisplayHomeTeamEnabled: updated.cMoonCaptainDisplayHomeTeamEnabled,
    cMoonRaidSoloQueueEnabled: updated.cMoonRaidSoloQueueEnabled,
    cMoonRaidPrivateLobbiesEnabled: updated.cMoonRaidPrivateLobbiesEnabled,
    cMoonRaidRejoinCooldownEnabled: updated.cMoonRaidRejoinCooldownEnabled,
    cMoonRaidRejoinCooldownSeconds: updated.cMoonRaidRejoinCooldownSeconds,
    cMoonRaidAfkKickPenaltyEnabled: updated.cMoonRaidAfkKickPenaltyEnabled,
    cMoonRaidAfkKickPenaltySeconds: updated.cMoonRaidAfkKickPenaltySeconds,
    cMoonRaidRoundTimeoutSeconds: updated.cMoonRaidRoundTimeoutSeconds,
    cMoonRaidAfkKickRounds: updated.cMoonRaidAfkKickRounds,
    cMoonRiddlePoints: updated.cMoonRiddlePoints,
    cMoonRiddleRotationEnabled: updated.cMoonRiddleRotationEnabled,
    cMoonRiddleRotationDayOfWeek: updated.cMoonRiddleRotationDayOfWeek,
    cMoonRiddleRotationHour: updated.cMoonRiddleRotationHour,
    cMoonRiddleRotationMinute: updated.cMoonRiddleRotationMinute,
    cMoonHuntPoints: updated.cMoonHuntPoints,
    cMoonTeamMilestoneEnabled: updated.cMoonTeamMilestoneEnabled,
    cMoonTeamMilestoneEnemiesInterval: updated.cMoonTeamMilestoneEnemiesInterval,
    cMoonTeamMilestonePointsInterval: updated.cMoonTeamMilestonePointsInterval,
    cMoonRankUpAnnounceEnabled: updated.cMoonRankUpAnnounceEnabled,
    cMoonRankUpAnnounceMinSortOrder: updated.cMoonRankUpAnnounceMinSortOrder,
    cMoonFinalBossPingEnabled: updated.cMoonFinalBossPingEnabled,
    cMoonFinalBossPingCooldownMinutes: updated.cMoonFinalBossPingCooldownMinutes,
    cMoonWelcomePostEnabled: updated.cMoonWelcomePostEnabled,
    cMoonWeeklyRecapEnabled: updated.cMoonWeeklyRecapEnabled,
    cMoonWeeklyRecapDayOfWeek: updated.cMoonWeeklyRecapDayOfWeek,
    cMoonWeeklyRecapHour: updated.cMoonWeeklyRecapHour,
    cMoonWeeklyRecapMinute: updated.cMoonWeeklyRecapMinute,
    cMoonSeasonMvpRecapEnabled: updated.cMoonSeasonMvpRecapEnabled,
    cMoonSharedBossDefeatAnnounceEnabled: updated.cMoonSharedBossDefeatAnnounceEnabled,
    cMoonPrestigeAppearance: resolveCMoonPrestigeAppearance(updated),
  }
})
