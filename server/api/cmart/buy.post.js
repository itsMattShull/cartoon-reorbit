// server/api/buy.post.js
import { prisma } from '@/server/prisma'
import { mintQueue } from '../../utils/queues'
import { getHolidayDailyOverride } from '../../utils/holidayDailyLimit'
import { QueueEvents } from 'bullmq'
import { createError, readBody } from 'h3'

const redisConnection = {
  host: process.env.REDIS_HOST,
  port: Number(process.env.REDIS_PORT),
  password: process.env.REDIS_PASSWORD || undefined,
}

export default defineEventHandler(async (event) => {
  let queueEvents
  try {
    // — Authentication
    const userId = event.context.userId
    if (!userId) {
      throw createError({ statusCode: 401, statusMessage: 'Not authenticated' })
    }

    // — Payload validation
    const { ctoonId } = await readBody(event)
    if (!ctoonId) {
      throw createError({ statusCode: 400, statusMessage: 'Missing ctoonId' })
    }

    // Fetch cToon for release check (and basic availability)
    const ctoon = await prisma.ctoon.findUnique({
      where: { id: ctoonId },
      select: {
        id: true,
        inCmart: true,
        releaseDate: true,
        quantity: true,
        totalMinted: true,
        price: true,
        initialReleaseQty: true,
        finalReleaseAt: true,
        mintLimitType: true,
        mintEndDate: true
      }
    })

    // Allow if in cMart OR part of an active holiday event OR part of an active Sale.
    // A Sale grants a cToon temporary cMart availability for its window, even if the
    // cToon isn't normally listed (inCmart=false) or its releaseDate hasn't passed.
    const now = new Date()
    const [activeHolidayItem, activeSaleItem] = await Promise.all([
      prisma.holidayEventItem.findFirst({
        where: {
          ctoonId,
          event: {
            isActive: true,
            startsAt: { lte: now },
            endsAt:   { gte: now }
          }
        }
      }),
      prisma.saleCtoon.findFirst({
        where: {
          ctoonId,
          sale: { startAt: { lte: now }, endAt: { gte: now } }
        },
        select: { id: true, saleId: true, price: true, perDayLimit: true },
        orderBy: { createdAt: 'asc' }
      })
    ])

    if (!ctoon || (!ctoon.inCmart && !activeHolidayItem && !activeSaleItem)) {
      throw createError({ statusCode: 404, statusMessage: 'cToon not for sale, get hacked noob.' })
    }

    // A holiday daily-limit override also lifts the release date and minting window.
    const holidayOverride = activeHolidayItem ? await getHolidayDailyOverride(prisma, ctoonId, now) : null

    // Release window gating (two-phase) — a Sale bypasses this the same way inCmart does.
    if (!activeSaleItem && !holidayOverride && ctoon.releaseDate && new Date(ctoon.releaseDate).getTime() > now.getTime()) {
      throw createError({ statusCode: 403, statusMessage: 'cToon not released yet.  Quit being a cheater.' })
    }

    const TIME_BASED_CAP = 999999999

    // Time-based mint window guard
    if (!holidayOverride && ctoon.mintLimitType === 'timeBased' && ctoon.mintEndDate) {
      if (new Date(ctoon.mintEndDate) <= now) {
        // After the minting window closes, allow clearance purchases as long as the
        // mint-end job has finalized the quantity (i.e., it's no longer the
        // TIME_BASED_CAP sentinel).  If the quantity is still TIME_BASED_CAP the
        // mint-end job hasn't run yet — block immediately.
        if (ctoon.quantity === TIME_BASED_CAP) {
          throw createError({ statusCode: 410, statusMessage: 'Minting period has ended.' })
        }
        // quantity is finalized — fall through to the normal sold-out check below
      }
    }

    const isUnlimited = ctoon.quantity === null
    const isTimeBased = ctoon.mintLimitType === 'timeBased'

    if (!isUnlimited) {
      if (isTimeBased) {
        // Time-based cToons never use two-phase logic — during the window the
        // sentinel (999999999) is effectively unlimited; after the window closes
        // the finalized quantity is enforced by the sold-out check below.
      } else if (holidayOverride) {
        // No release phases during an override; only the total quantity applies.
        if (ctoon.totalMinted >= ctoon.quantity) {
          throw createError({ statusCode: 410, statusMessage: 'cToon already sold out.' })
        }
      } else {
        // Standard two-phase logic for defined-limit cToons
        let initialPercent = 75
        let delayHours = 12
        try {
          const cfg = await prisma.globalGameConfig.findUnique({ where: { id: 'singleton' } })
          if (cfg) {
            if (typeof cfg.initialReleasePercent === 'number') initialPercent = cfg.initialReleasePercent
            if (typeof cfg.finalReleaseDelayHours === 'number') delayHours = cfg.finalReleaseDelayHours
          }
        } catch {}

        const qty = Number(ctoon.quantity)

        const initialCapFromPct = Math.max(1, Math.floor((qty * Number(initialPercent)) / 100))
        const initialCap = Math.min(
          qty,
          Math.max(1, Number(ctoon.initialReleaseQty ?? initialCapFromPct))
        )
        const finalReleaseAt = ctoon.finalReleaseAt
          ? new Date(ctoon.finalReleaseAt)
          : ctoon.releaseDate
            ? new Date(new Date(ctoon.releaseDate).getTime() + delayHours * 60 * 60 * 1000)
            : null

        const beforeFinal = finalReleaseAt ? now < finalReleaseAt : false
        const allowedCap = beforeFinal ? initialCap : qty

        // Optional: sold-out fast check before queueing (window-aware)
        if (ctoon.totalMinted >= allowedCap) {
          const msg = beforeFinal
            ? 'Initial window sold out. Please wait for the final release.'
            : 'cToon already sold out.'
          throw createError({ statusCode: 410, statusMessage: msg })
        }
      }
    }

    // — Resolve effective price. An active Sale price takes priority over (and is
    // not stacked with) the global half-price toggle — the two discount mechanisms
    // are independent. Note: this is only used for the wallet pre-check below; the
    // worker re-derives the sale price itself right before charging so a stale value
    // here (e.g. an admin edits/deletes the sale between this check and the job
    // running) can never overcharge or undercharge the user.
    let effectivePrice = ctoon.price
    if (activeSaleItem) {
      effectivePrice = activeSaleItem.price
    } else {
      try {
        const cfg = await prisma.globalGameConfig.findUnique({ where: { id: 'singleton' }, select: { cmartHalfPriceEnabled: true } })
        if (cfg?.cmartHalfPriceEnabled === true) {
          effectivePrice = Math.floor(ctoon.price / 2)
        }
      } catch {}
    }

    // — Verify available points (total - active locks)
    const [wallet, activeLocks] = await Promise.all([
      prisma.userPoints.findUnique({
        where: { userId },
        select: { points: true }
      }),
      prisma.lockedPoints.findMany({
        where: { userId, status: 'ACTIVE' },
        select: { amount: true }
      })
    ])
    const totalPoints = wallet?.points ?? 0
    const lockedSum = activeLocks.reduce((acc, lock) => acc + (lock.amount || 0), 0)
    const availablePoints = totalPoints - lockedSum
    if (effectivePrice > availablePoints) {
      throw createError({ statusCode: 400, statusMessage: 'Not enough available points.' })
    }

    // — Enqueue the mint job. saleId tells the worker to re-derive sale price/limit
    // itself (it does not trust effectivePrice for sale-priced items — see worker).
    const job = await mintQueue.add('mintCtoon', { userId, ctoonId, effectivePrice, saleId: activeSaleItem?.saleId ?? null })

    // — Set up a QueueEvents listener on the same queue
    queueEvents = new QueueEvents(mintQueue.name, { connection: redisConnection })
    await queueEvents.waitUntilReady()

    // — Wait until the worker either completes or fails this job
    try {
      await job.waitUntilFinished(queueEvents)

      // — Success!
      event.node.res.statusCode = 200
      return { success: true, message: 'cToon minted successfully' }

    } catch (err) {
      // — The worker threw an Error; map its message to an HTTP status
      const msg = err.message || 'Unknown error'
      let statusCode = 500

      if (/sold out/i.test(msg))                statusCode = 410
      else if (/minting period/i.test(msg))      statusCode = 410
      else if (/insufficient points/i.test(msg)) statusCode = 400
      else if (/daily limit/i.test(msg))         statusCode = 429
      else if (/purchase limit/i.test(msg))      statusCode = 403
      else if (/not-for-sale/i.test(msg))        statusCode = 404

      throw createError({ statusCode, statusMessage: msg })
    }

  } finally {
    // — Clean up
    if (queueEvents) await queueEvents.close()
  }
})
