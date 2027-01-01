import { defineEventHandler, readBody, createError } from 'h3'
import { timingSafeEqual } from 'crypto'
import { prisma } from '@/server/prisma'
import { processAchievementsForUser } from '@/server/utils/achievements'
import { awardMatchPoints, MATCH_AWARD_SHARE } from '@/server/utils/gamePoints'
import { isGameOn } from '@/server/utils/gameSwitches'

function timingSafeStringEqual(a, b) {
  const bufA = Buffer.from(String(a ?? ''))
  const bufB = Buffer.from(String(b ?? ''))
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

export default defineEventHandler(async (event) => {
  const body = await readBody(event)

  const passcode = process.env.TKO_PASSCODE
  if (!passcode || !timingSafeStringEqual(body?.auth?.passcode, passcode)) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }

  const { eventId, eventType, match, round, winner, loser, outcome } = body || {}

  if (!eventId || !match?.matchId || !round || !winner || !loser || !outcome) {
    throw createError({ statusCode: 400, statusMessage: 'Missing required event fields' })
  }

  // Idempotency: skip already-processed events
  const existing = await prisma.tkoRound.findUnique({ where: { eventId } })
  if (existing) return { ok: true, duplicate: true }

  // Resolve user IDs from reorbitId (our User.id)
  const [winnerUser, loserUser] = await Promise.all([
    prisma.user.findUnique({ where: { id: winner.reorbitId }, select: { id: true } }).catch(() => null),
    prisma.user.findUnique({ where: { id: loser.reorbitId }, select: { id: true } }).catch(() => null),
  ])

  // Upsert the match record
  const tkoMatch = await prisma.tkoMatch.upsert({
    where: { externalMatchId: match.matchId },
    create: {
      externalMatchId: match.matchId,
      roomId: match.roomId,
      battleCode: match.battleCode,
      mode: match.mode,
      isTraining: !!match.isTraining,
      isChallenge: !!match.isChallenge,
      isPrivate: !!match.isPrivate,
      startedAt: match.startedAt ? new Date(match.startedAt) : null,
    },
    update: {},
  })

  const counted = !!outcome.counted
  // TKO runs on its own site, so switching it off here can only stop it paying points. The round
  // is still recorded.
  const paying = counted && await isGameOn(prisma, 'tko')
  const awards = await prisma.$transaction(async (tx) => {
    await tx.tkoRound.create({
      data: {
        eventId,
        eventType: eventType || 'tko.round_win',
        matchId: tkoMatch.id,
        roundNumber: round.roundNumber,
        bestOf: round.bestOf,
        endedAt: new Date(round.endedAt),
        durationMs: round.durationMs,
        winnerUserId: winnerUser?.id ?? null,
        winnerUsername: winner.username,
        winnerReorbitId: winner.reorbitId,
        winnerCharacterId: parseInt(winner.characterId),
        winnerCharacterName: winner.characterName,
        winnerRemainingHealth: winner.remainingHealth,
        loserUserId: loserUser?.id ?? null,
        loserUsername: loser.username,
        loserReorbitId: loser.reorbitId,
        loserCharacterId: parseInt(loser.characterId),
        loserCharacterName: loser.characterName,
        loserRemainingHealth: loser.remainingHealth,
        result: outcome.result,
        winType: outcome.winType,
        counted,
        disconnect: !!outcome.disconnect,
        forfeit: !!outcome.forfeit,
        timeout: !!outcome.timeout,
      },
    })

    if (!paying) return { winner: 0, loser: 0 }

    const globalConfig = await tx.globalGameConfig.findUnique({
      where: { id: 'singleton' },
      select: { tkoDailyPointLimit: true }
    })
    const cap = Number(globalConfig?.tkoDailyPointLimit ?? 250)

    // A counted round pays a share of the head-to-head pool (MATCH_AWARD_SHARE in
    // server/utils/gamePoints.js), not a per-win amount:
    //   • against another player: 100% to the winner AND to the loser, as long as the round was
    //     played to the end (a disconnect or forfeit pays the loser nothing)
    //   • a training round (against the computer): 100% for a win, 50% for a loss
    const vsComputer = !!match.isTraining
    const playedToEnd = !outcome.disconnect && !outcome.forfeit
    const payees = []
    if (winnerUser?.id) {
      payees.push({ role: 'winner', userId: winnerUser.id, share: vsComputer ? MATCH_AWARD_SHARE.BOT_WIN : MATCH_AWARD_SHARE.PVP_FINISHED })
    }
    if (loserUser?.id && loserUser.id !== winnerUser?.id && playedToEnd) {
      payees.push({ role: 'loser', userId: loserUser.id, share: vsComputer ? MATCH_AWARD_SHARE.BOT_LOSS : MATCH_AWARD_SHARE.PVP_FINISHED })
    }
    // Each award takes a per-user lock; always in the same order so two events can never deadlock.
    payees.sort((a, b) => (a.userId < b.userId ? -1 : 1))

    const paid = { winner: 0, loser: 0 }
    for (const p of payees) {
      paid[p.role] = await awardMatchPoints(tx, {
        userId: p.userId,
        gameName: 'TKO',
        cap,
        share: p.share,
        method: 'Game - TKO'
      })
    }
    return paid
  })

  // Trigger achievement processing for whoever has a reorbit account and was paid or won
  if (winnerUser?.id) {
    processAchievementsForUser(winnerUser.id).catch(() => {})
  }
  if (loserUser?.id && awards.loser > 0) {
    processAchievementsForUser(loserUser.id).catch(() => {})
  }

  return { ok: true, pointsAwarded: awards.winner, loserPointsAwarded: awards.loser }
})
