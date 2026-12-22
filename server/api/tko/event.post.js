import { defineEventHandler, readBody, createError } from 'h3'
import { timingSafeEqual } from 'crypto'
import { prisma } from '@/server/prisma'
import { processAchievementsForUser } from '@/server/utils/achievements'
import { awardCappedGamePoints, loadMatchPayouts, matchPayoutFor } from '@/server/utils/gamePoints'
import { playersShareDevice } from '@/server/utils/sameDevice'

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

  // The match's own stored flag, not this event's copy of it: the first event for a match fixes
  // whether it is a training match, so a later event cannot change how the match pays.
  const vsComputer = !!tkoMatch.isTraining
  // Two accounts on one device could fill each other's daily games pool with a single round, so
  // a round between them pays nobody — the same rule Ed, Edd n Eddy RPS applies (sameDevice.js).
  const sameDevice = counted && !vsComputer && !!winnerUser?.id && !!loserUser?.id &&
    await playersShareDevice(prisma, winnerUser.id, loserUser.id)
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

    if (!counted || sameDevice) return { winner: 0, loser: 0 }

    // A counted round pays the amounts an admin set on the TKO admin tab (GameConfig.match*Points,
    // see server/utils/gamePoints.js), capped by what is left of each player's daily games pool:
    //   • against another player: the "win" amount to the winner and the "loss" amount to the
    //     loser, as long as the round was played to the end (a disconnect or forfeit pays the
    //     loser nothing)
    //   • a training round (against the computer): the "win vs computer" / "loss vs computer"
    //     amounts
    const { payouts, cap } = await loadMatchPayouts(tx, 'TKO')
    const playedToEnd = !outcome.disconnect && !outcome.forfeit
    const payees = []
    if (winnerUser?.id) {
      payees.push({ role: 'winner', userId: winnerUser.id, amount: matchPayoutFor(payouts, { vsComputer, won: true }) })
    }
    if (loserUser?.id && loserUser.id !== winnerUser?.id && playedToEnd) {
      payees.push({ role: 'loser', userId: loserUser.id, amount: matchPayoutFor(payouts, { vsComputer, won: false }) })
    }
    // Each award takes a per-user lock; always in the same order so two events can never deadlock.
    payees.sort((a, b) => (a.userId < b.userId ? -1 : 1))

    const paid = { winner: 0, loser: 0 }
    for (const p of payees) {
      paid[p.role] = await awardCappedGamePoints(tx, {
        userId: p.userId,
        gameName: 'TKO',
        cap,
        pointsPerWin: p.amount,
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

  return {
    ok: true,
    pointsAwarded: awards.winner,
    loserPointsAwarded: awards.loser,
    ...(sameDevice ? { suppressReason: 'same_device' } : {})
  }
})
