// server/api/admin/packs/[id].patch.js
// PATCH /api/admin/packs/:id
// Accepts multipart/form-data with:
//
//   meta   – JSON string:
//            {
//              name, price, description, inCmart, scheduledAtLocal, scheduledOffAtLocal, autoOdds,
//              rarityConfigs: [ { rarity,count,probabilityPercent } ],
//              ctoonOptions : [ { ctoonId, weight } ]
//            }
//   image  – optional PNG / JPEG thumbnail
//
// Notes
// ──────────────────────────────────────────────────────────────
// • All writes happen in a single transaction.
// • We delete old PackRarityConfig / PackCtoonOption rows, then
//   recreate them from the payload.
// • Each new PackCtoonOption weight is validated (1-100) and we
//   console.log the cToon’s name + weight as we go.
// • deleteMany returns {count}; we log that too.
// • An auto-balanced pack (autoOdds) ignores the weights and rarity chances in
//   the payload: they are recalculated from what is left to mint on every save
//   (server/utils/packOdds.js).

import {
  defineEventHandler,
  readMultipartFormData,
  getRequestHeader,
  createError
} from 'h3'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { prisma as db } from '@/server/prisma'
import { schedulePackToggle, bestEffort } from '@/server/utils/queues'
import { applyAutoOdds, autoOddsBlocksSave } from '@/server/utils/packOdds'

/* ───────────── paths ───────────── */
const __dirname = dirname(fileURLToPath(import.meta.url))
const rootDir   = process.env.NODE_ENV === 'production'
  ? join(__dirname, '..', '..', '..')
  : process.cwd()
const packUploadDir = process.env.NODE_ENV === 'production'
  ? join(rootDir, 'cartoon-reorbit-images', 'packs')
  : join(rootDir, 'public', 'packs')

/* ───────────── helpers ─────────── */
async function assertAdmin (event) {
  const cookie = getRequestHeader(event, 'cookie') || ''
  const me = await $fetch('/api/auth/me', { headers: { cookie } })
    .catch(() => null)
  if (!me)           throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  if (!me.isAdmin)   throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
}

function validateMeta (meta) {
  if (!meta?.name?.trim())                throw createError({ statusCode: 400, statusMessage: 'Missing name' })
  if (!Array.isArray(meta.rarityConfigs)) throw createError({ statusCode: 400, statusMessage: 'rarityConfigs array required' })
  if (!Array.isArray(meta.ctoonOptions))  throw createError({ statusCode: 400, statusMessage: 'ctoonOptions array required' })

  const dupRarity = meta.rarityConfigs.map(r => r.rarity)
    .find((r,i,a) => a.indexOf(r) !== i)
  if (dupRarity) throw createError({ statusCode: 400, statusMessage: `Duplicate rarity "${dupRarity}"` })

  const dupCtoon = meta.ctoonOptions.map(o => o.ctoonId)
    .find((r,i,a) => a.indexOf(r) !== i)
  if (dupCtoon) throw createError({ statusCode: 400, statusMessage: `Duplicate cToon "${dupCtoon}"` })

  // An auto-balanced pack's rarity chances are calculated on save, so the ones in the payload aren't checked.
  if (meta.autoOdds !== true) {
    const probs = meta.rarityConfigs.map(r => r.probabilityPercent)
    if (!probs.some(p => p === 100)) throw createError({ statusCode: 400, statusMessage: 'At least one rarity must have 100% probability' })
    if (probs.some(p => p < 1 || p > 100)) throw createError({ statusCode: 400, statusMessage: 'Probabilities must be 1–100' })
  }

  const allowedBehaviors = new Set(['REMOVE_ON_ANY_RARITY_EMPTY', 'KEEP_IF_SINGLE_RARITY_EMPTY'])
  if (meta.sellOutBehavior && !allowedBehaviors.has(meta.sellOutBehavior)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid sellOutBehavior value' })
  }
}

function parseLocalYmdHm(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(s)
  if (!m) return null
  return { y: +m[1], m: +m[2], d: +m[3], h: +m[4], mi: +m[5] }
}

function centralLocalToUTC(localYmdHm) {
  const parts = parseLocalYmdHm(localYmdHm)
  if (!parts) return null

  const { y, m, d, h, mi } = parts
  const utcGuessMs = Date.UTC(y, m - 1, d, h, mi, 0)

  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  })
  const displayed = Object.fromEntries(
    fmt.formatToParts(new Date(utcGuessMs))
      .filter(p => p.type !== 'literal')
      .map(p => [p.type, p.value])
  )
  const zonalMs = Date.UTC(
    Number(displayed.year),
    Number(displayed.month) - 1,
    Number(displayed.day),
    Number(displayed.hour),
    Number(displayed.minute),
    Number(displayed.second)
  )

  const offsetMs = zonalMs - utcGuessMs
  return new Date(utcGuessMs - offsetMs)
}

/* ─────────── main handler ───────── */
export default defineEventHandler(async (event) => {
  await assertAdmin(event)

  const packId = event.context.params.id
  if (!packId) throw createError({ statusCode: 400, statusMessage: 'Missing id param' })

  /* ── parse formdata ───────────────────────── */
  const parts = await readMultipartFormData(event)
  let imagePart = null, metaPart = null
  for (const p of parts) {
    if (p.filename)     imagePart = p
    else if (p.name === 'meta') metaPart = p
  }
  if (!metaPart) throw createError({ statusCode: 400, statusMessage: 'Missing meta field' })

  let meta
  try { meta = JSON.parse(metaPart.data.toString()) }
  catch { throw createError({ statusCode: 400, statusMessage: 'meta must be valid JSON' }) }

  validateMeta(meta)

  const scheduledAtLocal = String(meta?.scheduledAtLocal || '').trim()
  let scheduledAt = null
  if (scheduledAtLocal) {
    const parts = parseLocalYmdHm(scheduledAtLocal)
    if (!parts) {
      throw createError({ statusCode: 400, statusMessage: 'scheduledAtLocal must be "YYYY-MM-DD HH:mm"' })
    }
    if (parts.mi !== 0) {
      throw createError({ statusCode: 400, statusMessage: 'scheduledAtLocal must be on the hour (minutes = 00)' })
    }
    scheduledAt = centralLocalToUTC(scheduledAtLocal)
    if (!scheduledAt || Number.isNaN(scheduledAt.getTime())) {
      throw createError({ statusCode: 400, statusMessage: 'scheduledAtLocal must be "YYYY-MM-DD HH:mm"' })
    }
  }

  const scheduledOffAtLocal = String(meta?.scheduledOffAtLocal || '').trim()
  let scheduledOffAt = null
  if (scheduledOffAtLocal) {
    const parts = parseLocalYmdHm(scheduledOffAtLocal)
    if (!parts) {
      throw createError({ statusCode: 400, statusMessage: 'scheduledOffAtLocal must be "YYYY-MM-DD HH:mm"' })
    }
    if (parts.mi !== 0) {
      throw createError({ statusCode: 400, statusMessage: 'scheduledOffAtLocal must be on the hour (minutes = 00)' })
    }
    scheduledOffAt = centralLocalToUTC(scheduledOffAtLocal)
    if (!scheduledOffAt || Number.isNaN(scheduledOffAt.getTime())) {
      throw createError({ statusCode: 400, statusMessage: 'scheduledOffAtLocal must be "YYYY-MM-DD HH:mm"' })
    }
  }

  /* ── optional thumbnail upload ─────────────── */
  let imagePath = null
  if (imagePart) {
    if (!['image/png','image/jpeg'].includes(imagePart.type))
      throw createError({ statusCode: 400, statusMessage: 'Only PNG or JPEG images allowed' })
    await mkdir(packUploadDir, { recursive: true })
    const fname = `${Date.now()}_${imagePart.filename}`
    await writeFile(join(packUploadDir, fname), imagePart.data)
    imagePath = process.env.NODE_ENV === 'production'
      ? `/images/packs/${fname}`
      : `/packs/${fname}`
  }

  /* ── DB transaction ────────────────────────── */
  const result = await db.$transaction(async (tx) => {
    /* re-arm the auto-listing cron whenever the go-live time actually changes —
       otherwise a pack that already went live once (sentAt set) would never be
       picked up again by markScheduledPacksInCmart(), which only considers
       packs where sentAt is still null */
    const existing = await tx.pack.findUnique({
      where: { id: packId },
      select: { scheduledAt: true }
    })
    const prevScheduledAtMs = existing?.scheduledAt ? existing.scheduledAt.getTime() : null
    const nextScheduledAtMs = scheduledAt ? scheduledAt.getTime() : null
    const scheduleRearmed = !!scheduledAt && prevScheduledAtMs !== nextScheduledAtMs

    /* update pack row (this UPDATE also locks it, so a pack being opened right now waits for the save) */
    const saved = await tx.pack.update({
      where: { id: packId },
      select: { autoOdds: true },
      data: {
        name:               meta.name.trim(),
        price:              meta.price ?? 0,
        description:        meta.description ?? null,
        inCmart:            !!meta.inCmart,
        priceDecays:        meta.priceDecays !== false,
        // Only an explicit true/false changes it, so a form that predates the switch can't turn it off.
        ...(typeof meta.autoOdds === 'boolean' ? { autoOdds: meta.autoOdds } : {}),
        sellOutBehavior:    meta.sellOutBehavior ?? 'REMOVE_ON_ANY_RARITY_EMPTY',
        dailyPurchaseLimit: meta.dailyPurchaseLimit != null ? Number(meta.dailyPurchaseLimit) : null,
        maxBuysPerUser:     meta.maxBuysPerUser     != null ? Number(meta.maxBuysPerUser)     : null,
        scheduledOffAt,
        scheduledAt,
        ...(scheduleRearmed ? { sentAt: null } : {}),
        ...(imagePath ? { imagePath } : {})
      }
    })

    const autoOdds = saved.autoOdds === true

    /* replace rarity configs (auto-balanced: the chance is a placeholder until applyAutoOdds below) */
    await tx.packRarityConfig.deleteMany({ where: { packId } })
    await tx.packRarityConfig.createMany({
      data: meta.rarityConfigs.map(r => ({
        packId,
        rarity: r.rarity,
        count:  r.count,
        probabilityPercent: autoOdds ? 100 : r.probabilityPercent
      }))
    })

    /* delete old options & log count */
    await tx.packCtoonOption.deleteMany({ where: { packId } })

    /* build & validate new options */
    const optionData = meta.ctoonOptions.map(o => {
      if (autoOdds) return { packId, ctoonId: o.ctoonId, weight: 1 }
      const w = Number(o.weight)
      if (isNaN(w) || w < 1 || w > 100)
        throw createError({ statusCode: 400, statusMessage: `Invalid weight "${o.weight}" for cToon ${o.ctoonId}` })

      return { packId, ctoonId: o.ctoonId, weight: w }
    })

    await tx.packCtoonOption.createMany({ data: optionData })

    /* auto-balanced pack: every save recalculates the odds from what is left to mint — this covers
       adding/removing cToons, changing the cards-per-rarity counts, and listing the pack by hand */
    if (autoOdds) {
      const odds = await applyAutoOdds(tx, packId)
      if (autoOddsBlocksSave(odds)) throw createError({ statusCode: 400, statusMessage: odds.message })
    }

    return { id: packId }
  })

  // Exact-time go-live / go-off (the cron sweep is only the safety net). Re-scheduling replaces
  // the pack's earlier delayed jobs, so an edited time can't fire at the old one.
  await bestEffort('pack schedule', () => schedulePackToggle(result.id, scheduledAt, scheduledOffAt))

  return { id: result.id, imagePath }
})
