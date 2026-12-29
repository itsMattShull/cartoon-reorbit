// server/api/admin/cmoons.get.js
import { defineEventHandler } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'
import { resolveCMoonPrestigeAppearance } from '@/server/utils/cmoonPrestigeAppearance'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const [cmoons, config] = await Promise.all([
    db.cMoon.findMany({
      orderBy: { createdAt: 'asc' },
      include: {
        customJoinEffect: true,
        specialAttack: true,
        captains: { include: { user: { select: { id: true, username: true } } } },
        prizeCtoons: { include: { ctoon: { select: { id: true, name: true, assetPath: true } } } },
        ranks: { orderBy: { sortOrder: 'asc' } },
        poll: {
          select: {
            question: true,
            mode: true,
            submissionOpensAt: true,
            submissionClosesAt: true,
            votingOpensAt: true,
            votingClosesAt: true,
            options: {
              select: { id: true, label: true, _count: { select: { nominations: true } } },
              orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
            },
          },
        },
        affinityLevels: {
          orderBy: { sortOrder: 'asc' },
          include: {
            borderEffect: true,
            glowEffect: true,
            rewardBackground: { select: { id: true, label: true, imagePath: true } },
            rewardAvatars: { include: { avatar: { select: { id: true, label: true, imagePath: true } } } },
          },
        },
        // Single grouped query, not a per-cMoon count() loop.
        _count: { select: { displayedCtoons: true } },
      },
    }),
    db.globalGameConfig.findUnique({
      where: { id: 'singleton' },
      select: {
        cMoonEnabled: true, cMoonEnabledAt: true, cMoonOptOutCooldownDays: true, cMoonPrestigeEnabled: true,
        cMoonEnemyBattlesEnabled: true,
        cMoonBattlePopupChancePercent: true, cMoonBattlePopupCooldownMinutes: true,
        cMoonRaidBattlePopupCooldownMinutes: true,
        cMoonEnemySpawnCapCount: true, cMoonEnemySpawnCapWindowHours: true,
        cMoonRaidBossDiscordChannelId: true, cMoonRaidJoinWindowSeconds: true, cMoonRaidJoinWindowAutoStartEnabled: true,
        cMoonRaidLastJoinerGraceSeconds: true,
        cMoonRaidSoloRewardMultiplierPercent: true,
        cMoonEnemyBattleDefaultHp: true,
        cMoonEnemyBattleStartingStamina: true, cMoonEnemyBattleBlockCounterDamage: true,
        cMoonEnemyHigherTierFirst: true, cMoonCaptainBoostEnabled: true,
        cMoonRaidSoloQueueEnabled: true, cMoonRaidPrivateLobbiesEnabled: true,
        cMoonRaidRejoinCooldownEnabled: true, cMoonRaidRejoinCooldownSeconds: true,
        cMoonRaidAfkKickPenaltyEnabled: true, cMoonRaidAfkKickPenaltySeconds: true,
        cMoonTeamMilestoneEnabled: true, cMoonTeamMilestoneEnemiesInterval: true, cMoonTeamMilestonePointsInterval: true,
        cMoonRankUpAnnounceEnabled: true, cMoonRankUpAnnounceMinSortOrder: true,
        cMoonFinalBossPingEnabled: true, cMoonFinalBossPingCooldownMinutes: true,
        cMoonWelcomePostEnabled: true,
        cMoonWeeklyRecapEnabled: true, cMoonWeeklyRecapDayOfWeek: true, cMoonWeeklyRecapHour: true, cMoonWeeklyRecapMinute: true,
        cMoonSeasonMvpRecapEnabled: true,
        cMoonSharedBossDefeatAnnounceEnabled: true,
        cMoonEnemyCaptureMusicPath: true,
        cMoonPrestigeGradientColors: true, cMoonPrestigeAccentColor: true,
        cMoonPrestigeGlowBlurPx: true, cMoonPrestigeGlowOpacity: true,
      },
    }),
  ])

  return {
    cMoonEnabled: !!config?.cMoonEnabled,
    cMoonEnabledAt: config?.cMoonEnabledAt || null,
    cMoonOptOutCooldownDays: config?.cMoonOptOutCooldownDays ?? 14,
    cMoonPrestigeEnabled: !!config?.cMoonPrestigeEnabled,
    cMoonEnemyBattlesEnabled: !!config?.cMoonEnemyBattlesEnabled,
    cMoonBattlePopupChancePercent: config?.cMoonBattlePopupChancePercent ?? 3,
    cMoonBattlePopupCooldownMinutes: config?.cMoonBattlePopupCooldownMinutes ?? 20,
    cMoonRaidBattlePopupCooldownMinutes: config?.cMoonRaidBattlePopupCooldownMinutes ?? 20,
    cMoonEnemySpawnCapCount: config?.cMoonEnemySpawnCapCount ?? 0,
    cMoonEnemySpawnCapWindowHours: config?.cMoonEnemySpawnCapWindowHours ?? 4,
    cMoonRaidBossDiscordChannelId: config?.cMoonRaidBossDiscordChannelId || '',
    cMoonRaidJoinWindowSeconds: config?.cMoonRaidJoinWindowSeconds ?? 60,
    cMoonRaidJoinWindowAutoStartEnabled: config?.cMoonRaidJoinWindowAutoStartEnabled !== false,
    cMoonRaidLastJoinerGraceSeconds: config?.cMoonRaidLastJoinerGraceSeconds ?? 5,
    cMoonRaidSoloRewardMultiplierPercent: config?.cMoonRaidSoloRewardMultiplierPercent ?? 100,
    cMoonEnemyBattleDefaultHp: config?.cMoonEnemyBattleDefaultHp ?? 5,
    cMoonEnemyBattleStartingStamina: config?.cMoonEnemyBattleStartingStamina ?? 3,
    cMoonEnemyBattleBlockCounterDamage: config?.cMoonEnemyBattleBlockCounterDamage ?? 1,
    cMoonEnemyHigherTierFirst: !!config?.cMoonEnemyHigherTierFirst,
    cMoonCaptainBoostEnabled: !!config?.cMoonCaptainBoostEnabled,
    // Both default true (the existing behavior) — !== false so a row that somehow lacks the
    // column still reads as enabled, same defensive style as resolveScoringConfig's own
    // top10PointsBoardEnabled/top10CtoonsBoardEnabled checks.
    cMoonRaidSoloQueueEnabled: config?.cMoonRaidSoloQueueEnabled !== false,
    cMoonRaidPrivateLobbiesEnabled: config?.cMoonRaidPrivateLobbiesEnabled !== false,
    cMoonRaidRejoinCooldownEnabled: !!config?.cMoonRaidRejoinCooldownEnabled,
    cMoonRaidRejoinCooldownSeconds: config?.cMoonRaidRejoinCooldownSeconds ?? 0,
    cMoonRaidAfkKickPenaltyEnabled: !!config?.cMoonRaidAfkKickPenaltyEnabled,
    cMoonRaidAfkKickPenaltySeconds: config?.cMoonRaidAfkKickPenaltySeconds ?? 0,
    cMoonTeamMilestoneEnabled: !!config?.cMoonTeamMilestoneEnabled,
    cMoonTeamMilestoneEnemiesInterval: config?.cMoonTeamMilestoneEnemiesInterval ?? 100,
    cMoonTeamMilestonePointsInterval: config?.cMoonTeamMilestonePointsInterval ?? 1000,
    cMoonRankUpAnnounceEnabled: !!config?.cMoonRankUpAnnounceEnabled,
    cMoonRankUpAnnounceMinSortOrder: config?.cMoonRankUpAnnounceMinSortOrder ?? 0,
    cMoonFinalBossPingEnabled: !!config?.cMoonFinalBossPingEnabled,
    cMoonFinalBossPingCooldownMinutes: config?.cMoonFinalBossPingCooldownMinutes ?? 60,
    cMoonWelcomePostEnabled: !!config?.cMoonWelcomePostEnabled,
    cMoonWeeklyRecapEnabled: !!config?.cMoonWeeklyRecapEnabled,
    cMoonWeeklyRecapDayOfWeek: config?.cMoonWeeklyRecapDayOfWeek ?? 0,
    cMoonWeeklyRecapHour: config?.cMoonWeeklyRecapHour ?? 9,
    cMoonWeeklyRecapMinute: config?.cMoonWeeklyRecapMinute ?? 0,
    cMoonSeasonMvpRecapEnabled: !!config?.cMoonSeasonMvpRecapEnabled,
    cMoonSharedBossDefeatAnnounceEnabled: !!config?.cMoonSharedBossDefeatAnnounceEnabled,
    cMoonEnemyCaptureMusicPath: config?.cMoonEnemyCaptureMusicPath || null,
    cMoonPrestigeAppearance: resolveCMoonPrestigeAppearance(config),
    cmoons: cmoons.map(c => ({
      id: c.id,
      name: c.name,
      color: c.color,
      pageBgColor: c.pageBgColor,
      accentColor: c.accentColor,
      textColor: c.textColor,
      cardBgColor: c.cardBgColor,
      imagePath: c.imagePath,
      avatarPath: c.avatarPath,
      discordRoleId: c.discordRoleId,
      discordChannelId: c.discordChannelId,
      effectType: c.effectType,
      customJoinEffectId: c.customJoinEffectId,
      customJoinEffect: c.customJoinEffect,
      specialAttackId: c.specialAttackId,
      specialAttack: c.specialAttack,
      joinLocked: c.joinLocked,
      showOnNav: c.showOnNav,
      allowOptOutJoin: c.allowOptOutJoin,
      isPrestigeCMoon: c.isPrestigeCMoon,
      underAttack: c.underAttack,
      memberCount: c.memberCount,
      pageImagePath: c.pageImagePath,
      pageDescription: c.pageDescription,
      buttonImagePath: c.buttonImagePath,
      showButtonOnPages: c.showButtonOnPages,
      pageBannerImagePath: c.pageBannerImagePath,
      displayedCtoonCount: c._count?.displayedCtoons ?? 0,
      poll: c.poll ? {
        question: c.poll.question,
        mode: c.poll.mode,
        submissionOpensAt: c.poll.submissionOpensAt,
        submissionClosesAt: c.poll.submissionClosesAt,
        votingOpensAt: c.poll.votingOpensAt,
        votingClosesAt: c.poll.votingClosesAt,
        // Plain labels for a STANDARD poll's editable option inputs; the full
        // {id, label, nominationCount} shape for a NOMINATION poll's read-only nomination list.
        options: c.poll.mode === 'NOMINATION'
          ? c.poll.options.map(o => ({ id: o.id, label: o.label, nominationCount: o._count.nominations }))
          : c.poll.options.map(o => o.label),
      } : null,
      captains: c.captains.map(cap => ({ userId: cap.userId, username: cap.user?.username || '' })),
      prizeCtoons: c.prizeCtoons.map(pc => ({ ctoonId: pc.ctoonId, quantity: pc.quantity, name: pc.ctoon?.name || '', assetPath: pc.ctoon?.assetPath || null })),
      ranks: c.ranks.map(r => ({ id: r.id, name: r.name, sortOrder: r.sortOrder, discordRoleId: r.discordRoleId, tierId: r.tierId })),
      affinityLevels: c.affinityLevels.map(l => ({
        id: l.id, name: l.name, threshold: l.threshold, sortOrder: l.sortOrder,
        borderEffectId: l.borderEffectId, borderEffect: l.borderEffect,
        glowEffectId: l.glowEffectId, glowEffect: l.glowEffect,
        rewardBackgroundId: l.rewardBackgroundId,
        rewardBackground: l.rewardBackground,
        rewardAvatarIds: l.rewardAvatars.map(ra => ra.avatar.id),
        rewardAvatars: l.rewardAvatars.map(ra => ra.avatar),
      })),
    })),
  }
})
