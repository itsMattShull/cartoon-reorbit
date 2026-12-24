// server/api/admin/cmoon-enemy-members.get.js
// Flat list of every enemy member across all factions (filtered client-side), matching
// czone-effects.get.js's flat style rather than nesting under a faction id — members get their
// own list/filter view instead of being edited from inside a faction-specific subpage.
import { defineEventHandler } from 'h3'
import { prisma as db } from '@/server/prisma'
import { requireAdmin } from '@/server/utils/requireAdmin'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const members = await db.cMoonEnemyMember.findMany({
    orderBy: [{ factionId: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
    include: {
      faction: { select: { id: true, name: true } },
      _count: { select: { rewards: true, battles: true } },
      // Each member's reward rows are included (not just counted) because the only way to remove
      // one is DELETE /cmoon-enemy-rewards/:rewardId — the admin UI needs the row ids, plus a
      // display name for whatever each row awards.
      rewards: {
        orderBy: { createdAt: 'asc' },
        include: {
          ctoon: { select: { id: true, name: true, assetPath: true } },
          avatar: { select: { id: true, label: true, imagePath: true } },
          background: { select: { id: true, label: true, imagePath: true } },
          pack: { select: { id: true, name: true, imagePath: true } },
        },
      },
      // "Throw Pokeball" capture-only reward table (see CMoonEnemyCaptureReward's own schema
      // comment) — same "include the full rows, not just a count" shape as rewards above, for
      // the same reason (its only removal path is its own DELETE endpoint).
      captureRewards: {
        orderBy: { createdAt: 'asc' },
        include: {
          ctoon: { select: { id: true, name: true, assetPath: true } },
          avatar: { select: { id: true, label: true, imagePath: true } },
          background: { select: { id: true, label: true, imagePath: true } },
          pack: { select: { id: true, name: true, imagePath: true } },
        },
      },
      // Each member's wind-up/telegraph moves — same "include the full rows, not just a count"
      // shape as rewards above, since the only way to remove one is its own DELETE endpoint and
      // the admin UI needs the row ids.
      windUpMoves: { orderBy: { createdAt: 'asc' } },
      // This member's own unique taunts (CMoonEnemyMemberTaunt) — same shape as the faction's own
      // shared taunt pool (factions.get.js's own `taunts` include), just scoped to one member.
      taunts: { orderBy: [{ trigger: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }] },
      // This member's own special-attack overrides — same "include the full rows" shape as
      // rewards/windUpMoves above, since the only way to remove one is its own DELETE endpoint.
      // When non-empty, these ALWAYS win over the faction's shared specialAttack (see
      // pickEnemySpecialAttack in cmoonEnemyBattle.js).
      specialAttacks: { orderBy: { sortOrder: 'asc' }, include: { specialAttack: { select: { id: true, name: true } } } },
      // This member's own cMoon Element — name/color only, the picker/ID-card list needs nothing
      // else (see CMoonEnemyMember.elementId's own schema comment).
      element: { select: { id: true, name: true, color: true } },
      // This member's own mid-fight element-shift rules — same "include the full rows" shape as
      // rewards/windUpMoves above, since the only way to remove one is its own DELETE endpoint.
      elementShifts: {
        orderBy: { sortOrder: 'asc' },
        include: { toElement: { select: { id: true, name: true, color: true } } },
      },
    },
  })

  return {
    members: members.map(m => ({
      id: m.id,
      factionId: m.factionId,
      faction: m.faction,
      name: m.name,
      imagePath: m.imagePath,
      maxHp: m.maxHp,
      battleMode: m.battleMode,
      rank: m.rank,
      minPriorDefeats: m.minPriorDefeats,
      occurrencePercent: m.occurrencePercent,
      currentHp: m.currentHp,
      cMoonPointsReward: m.cMoonPointsReward,
      critChanceAgainstPercent: m.critChanceAgainstPercent,
      critChanceFromPercent: m.critChanceFromPercent,
      attackAccuracyPercent: m.attackAccuracyPercent,
      baseDamage: m.baseDamage,
      elementId: m.elementId,
      elementName: m.element?.name || null,
      elementColor: m.element?.color || null,
      attackChancePercent: m.attackChancePercent,
      pityThreshold: m.pityThreshold,
      firstWinBonusPoints: m.firstWinBonusPoints,
      appearSoundPath: m.appearSoundPath,
      damageTakenSoundPath: m.damageTakenSoundPath,
      damageAvoidedSoundPath: m.damageAvoidedSoundPath,
      attackingSoundPath: m.attackingSoundPath,
      victorySoundPath: m.victorySoundPath,
      defeatSoundPath: m.defeatSoundPath,
      active: m.active,
      isRaidBoss: m.isRaidBoss,
      raidAnnouncementText: m.raidAnnouncementText,
      raidOneTime: m.raidOneTime,
      raidCooldownMinutes: m.raidCooldownMinutes,
      maxParticipants: m.maxParticipants,
      raidRoundLimit: m.raidRoundLimit,
      windUpEnabled: m.windUpEnabled,
      overrideMapId: m.overrideMapId,
      catchable: m.catchable,
      catchRatePercent: m.catchRatePercent,
      // "Epic feel — long-fight escalation" fields (see parseMemberBody in cmoonEnemy.js, which
      // already parses/persists all of these correctly) — missing here meant the admin edit form
      // (startEditMember in AdminCMoonEnemies.vue) always saw `undefined` for every one of them,
      // regardless of what was actually saved, and rendered them back as off/default every time:
      // "saving, then going back to edit, clears the previous settings." The save path was never
      // the bug; this list response was just never including what it saved.
      raidPhasesEnabled: m.raidPhasesEnabled,
      raidPhaseAttackChanceStep: m.raidPhaseAttackChanceStep,
      raidPhaseBaseDamageStep: m.raidPhaseBaseDamageStep,
      raidPhaseStaggerRounds: m.raidPhaseStaggerRounds,
      raidPhaseStaggerDamageBonus: m.raidPhaseStaggerDamageBonus,
      raidMomentumEnabled: m.raidMomentumEnabled,
      raidMomentumHitsToCharge: m.raidMomentumHitsToCharge,
      raidMomentumDamageBonus: m.raidMomentumDamageBonus,
      raidMomentumDurationRounds: m.raidMomentumDurationRounds,
      raidEnrageEnabled: m.raidEnrageEnabled,
      raidEnrageAfterRounds: m.raidEnrageAfterRounds,
      raidEnrageAttackChanceStep: m.raidEnrageAttackChanceStep,
      raidEnrageBaseDamageStep: m.raidEnrageBaseDamageStep,
      raidUltimateEnabled: m.raidUltimateEnabled,
      raidUltimateEveryRounds: m.raidUltimateEveryRounds,
      raidUltimateBaseDamage: m.raidUltimateBaseDamage,
      raidUltimateTelegraphRounds: m.raidUltimateTelegraphRounds,
      raidTeamComboEnabled: m.raidTeamComboEnabled,
      raidTeamComboMinHitters: m.raidTeamComboMinHitters,
      raidTeamComboBonusDamage: m.raidTeamComboBonusDamage,
      raidDamageBonus: m.raidDamageBonus,
      raidMilestonesEnabled: m.raidMilestonesEnabled,
      raidSizeScalingEnabled: m.raidSizeScalingEnabled,
      raidSizeScalingMinPercent: m.raidSizeScalingMinPercent,
      raidDifficultyTiersEnabled: m.raidDifficultyTiersEnabled,
      raidDifficultyEasyPercent: m.raidDifficultyEasyPercent,
      raidDifficultyMediumPercent: m.raidDifficultyMediumPercent,
      raidDifficultyHardPercent: m.raidDifficultyHardPercent,
      raidDefeatedAt: m.raidDefeatedAt,
      defeatedAt: m.defeatedAt,
      sortOrder: m.sortOrder,
      rewardCount: m._count?.rewards ?? 0,
      battleCount: m._count?.battles ?? 0,
      // Mirrors the two server-side rules keyed off battle history (battle mode is locked, and
      // DELETE is refused in favour of deactivating), so the admin form can disable those
      // controls up front instead of waiting for the 400/409.
      hasBattles: (m._count?.battles ?? 0) > 0,
      rewards: m.rewards.map(r => ({
        id: r.id,
        rewardType: r.rewardType,
        ctoonId: r.ctoonId,
        avatarId: r.avatarId,
        backgroundId: r.backgroundId,
        packId: r.packId,
        dropChancePercent: r.dropChancePercent,
        quantity: r.quantity,
        requiresFullParty: r.requiresFullParty,
        requiresMinDifficulty: r.requiresMinDifficulty,
        ctoon: r.ctoon,
        avatar: r.avatar,
        background: r.background,
        pack: r.pack,
      })),
      captureRewards: m.captureRewards.map(r => ({
        id: r.id,
        rewardType: r.rewardType,
        ctoonId: r.ctoonId,
        avatarId: r.avatarId,
        backgroundId: r.backgroundId,
        packId: r.packId,
        dropChancePercent: r.dropChancePercent,
        quantity: r.quantity,
        ctoon: r.ctoon,
        avatar: r.avatar,
        background: r.background,
        pack: r.pack,
      })),
      windUpMoves: m.windUpMoves.map(w => ({
        id: w.id,
        telegraphMessage: w.telegraphMessage,
        direction: w.direction,
        occurrencePercent: w.occurrencePercent,
        bonusType: w.bonusType,
        bonusAmount: w.bonusAmount,
      })),
      taunts: m.taunts.map(t => ({
        id: t.id, trigger: t.trigger, text: t.text, soundPath: t.soundPath, active: t.active, sortOrder: t.sortOrder,
      })),
      specialAttacks: m.specialAttacks.map(s => ({
        id: s.id, specialAttackId: s.specialAttackId, usePercent: s.usePercent,
        specialAttack: s.specialAttack,
      })),
      elementShifts: m.elementShifts.map(s => ({
        id: s.id, trigger: s.trigger, value: s.value, toElementId: s.toElementId, toElement: s.toElement, sortOrder: s.sortOrder,
      })),
    })),
  }
})
