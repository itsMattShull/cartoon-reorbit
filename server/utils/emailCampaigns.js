// server/utils/emailCampaigns.js
// The automated emails (admin → Manage Emails): who is due, minting each player's one-off code,
// sending, retrying and the stats. Run on a schedule by the `sendAutomatedEmails` cron job
// (server/cron/jobHandlers.js, plain node — so relative imports only) and read by the admin API.
//
// Three campaigns (see emailCampaignRules.js): WELCOME, DISCORD_REMINDER, WINBACK. Each is off until
// an admin switches it on, and each email carries a ClaimCode created for that one player
// (maxClaims 1, hidden from the Manage Codes list) that awards what the campaign is set to award.
//
// Never emailed, whatever the campaign: banned, suspended, deactivated, unsubscribed, flagged
// handicap-redeem accounts (their cToon codes are held until other players claim the same code,
// which a single-use code never gets), or accounts with no email.
import { Prisma } from '@prisma/client'
import { prisma } from '../prisma.js'
import { sendMail, getSmtpConfig, dailyEmailLimit, publicBaseUrl, absoluteLogoUrl } from './mailer.js'
import { buildCampaignEmail } from './emailTemplates.js'
import { validateRewardBundleRefs, parseRewardBundle } from './achievementRewardBundle.js'
import { assertPacksExist } from './codeRewardPacks.js'
import {
  EMAIL_CAMPAIGN_TYPES, CAMPAIGN_META, SEND_PER_RUN, MAX_SEND_ATTEMPTS, RETRY_AFTER_MS, STALE_PENDING_MS,
  defaultCampaign, isSendQuotaError, rewardsAreEmpty, summarizeRewards, campaignWindow, codeExpiry, generateCode, newEmailToken
} from './emailCampaignRules.js'

const DAY_MS = 86_400_000
// Network-level failures mean "SMTP is down / misconfigured", not "this address is bad": stop the
// run and don't burn the players' retry attempts on them.
const SYSTEMIC_SMTP_CODES = new Set(['EAUTH', 'ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ECONNREFUSED', 'ENOTFOUND'])

// ── Settings ─────────────────────────────────────────────────────────────────────────────

function hydrate(row) {
  const rewards = parseRewardBundle(row.rewards && typeof row.rewards === 'object' ? row.rewards : {})
  return { ...row, rewards }
}

/** All three campaigns, creating any missing settings row with its defaults first. */
export async function getCampaigns(db = prisma) {
  let rows = await db.emailCampaign.findMany()
  const have = new Set(rows.map(r => r.type))
  const missing = EMAIL_CAMPAIGN_TYPES.filter(t => !have.has(t))
  if (missing.length) {
    await db.emailCampaign.createMany({
      data: missing.map((t) => {
        const d = defaultCampaign(t)
        return { type: t, enabled: false, delayValue: d.delayValue, codeValidDays: d.codeValidDays, rewards: d.rewards }
      }),
      skipDuplicates: true
    })
    rows = await db.emailCampaign.findMany()
  }
  return Object.fromEntries(rows.map(r => [r.type, hydrate(r)]))
}

/** Saves validated settings. Switching a campaign on stamps `enabledAt` (see EmailCampaign in schema.prisma). */
export async function saveCampaign(db, type, input, now = new Date()) {
  const current = (await getCampaigns(db))[type]
  const turningOn = input.enabled && !current.enabled
  const saved = await db.emailCampaign.update({
    where: { type },
    data: {
      enabled: input.enabled,
      enabledAt: turningOn ? now : current.enabledAt,
      delayValue: input.delayValue,
      codeValidDays: input.codeValidDays,
      rewards: input.rewards
    }
  })
  return { before: current, after: hydrate(saved) }
}

/** Throws a readable error if a configured reward points at a cToon/pack/background that no longer exists. */
export async function assertRewardsExist(db, rewards) {
  await validateRewardBundleRefs(db, [rewards])
  await assertPacksExist(db, [rewards.packs])
}

async function rewardsProblem(db, rewards) {
  try {
    await assertRewardsExist(db, rewards)
    return null
  } catch (e) {
    return e?.statusMessage || e?.message || 'A configured reward no longer exists.'
  }
}

// ── Who is due ───────────────────────────────────────────────────────────────────────────

function baseConditions(now) {
  return Prisma.sql`
    u.active = true AND u.banned = false AND u."emailOptOut" = false
    AND u.email IS NOT NULL AND u.email <> ''
    AND (u."suspendedUntil" IS NULL OR u."suspendedUntil" <= ${now})
    AND NOT EXISTS (SELECT 1 FROM "HandicapRedeemer" h WHERE h."userId" = u.id)`
}

const LAST_ACTIVITY = Prisma.sql`COALESCE(u."lastActivity", u."lastLogin", u."createdAt")`

/**
 * SQL (from "User" u …) selecting the players currently due this campaign's email. `userId`
 * narrows it to one player (used to re-check right before sending).
 */
function dueQuery(type, campaign, now, { count = false, limit = SEND_PER_RUN, userId = null } = {}) {
  const w = campaignWindow(type, campaign, now)
  const typeSql = Prisma.sql`${type}::"EmailCampaignType"`
  let specific
  let order
  if (type === 'WINBACK') {
    specific = Prisma.sql`
      u."inGuild" = true
      AND ${LAST_ACTIVITY} <= ${w.cutoff}
      AND NOT EXISTS (
        SELECT 1 FROM "AutomatedEmail" a
        WHERE a."userId" = u.id AND a.type = ${typeSql} AND a."createdAt" > ${LAST_ACTIVITY}
      )`
    order = Prisma.sql`${LAST_ACTIVITY} DESC`
  } else {
    specific = Prisma.sql`
      ${type === 'DISCORD_REMINDER' ? Prisma.sql`u."inGuild" = false AND` : Prisma.empty}
      u."createdAt" <= ${w.dueBefore} AND u."createdAt" >= ${w.dueAfter}
      AND NOT EXISTS (SELECT 1 FROM "AutomatedEmail" a WHERE a."userId" = u.id AND a.type = ${typeSql})`
    order = Prisma.sql`u."createdAt" ASC`
  }
  const only = userId ? Prisma.sql`AND u.id = ${userId}` : Prisma.empty
  const where = Prisma.sql`${baseConditions(now)} AND ${specific} ${only}`
  return count
    ? Prisma.sql`SELECT COUNT(*)::int AS n FROM "User" u WHERE ${where}`
    : Prisma.sql`SELECT u.id FROM "User" u WHERE ${where} ORDER BY ${order} LIMIT ${limit}`
}

/** How many players are due this campaign's email right now (a preview, if it is switched off). */
export async function countDue(db, type, campaign, now = new Date()) {
  const rows = await db.$queryRaw(dueQuery(type, campaign, now, { count: true }))
  return Number(rows?.[0]?.n ?? 0)
}

async function canStillEmail(db, userId, now) {
  const rows = await db.$queryRaw(Prisma.sql`SELECT 1 FROM "User" u WHERE u.id = ${userId} AND ${baseConditions(now)}`)
  return rows.length > 0
}

// ── Issuing + sending ────────────────────────────────────────────────────────────────────

/**
 * Claims this player's slot and mints their one-off code, atomically. Returns null if they are no
 * longer due (opted out meanwhile, already emailed by an overlapping run…).
 */
async function issue(db, userId, type, campaign, now) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`
    const still = await tx.$queryRaw(dueQuery(type, campaign, now, { userId, limit: 1 }))
    if (!still.length) return null

    const r = campaign.rewards
    let code = generateCode(type)
    // Check-then-create (a failed INSERT would abort this transaction, so it can't be retried inside it).
    for (let i = 0; i < 5 && await tx.claimCode.findUnique({ where: { code }, select: { id: true } }); i++) code = generateCode(type)
    const claimCode = await tx.claimCode.create({
      data: {
        code,
        maxClaims: 1,
        showInFrontend: false, // one per player — keep them out of the Manage Codes list
        expiresAt: codeExpiry(campaign, now),
        rewards: {
          create: [{
            points: r.points || 0,
            ...(r.ctoons.length ? { ctoons: { create: r.ctoons.map(c => ({ ctoonId: c.ctoonId, quantity: c.quantity })) } } : {}),
            ...(r.packs.length ? { packs: { create: r.packs.map(p => ({ packId: p.packId, quantity: p.quantity })) } } : {}),
            ...(r.backgrounds.length ? { backgrounds: { create: r.backgrounds.map(b => ({ backgroundId: b.backgroundId })) } } : {})
          }]
        }
      }
    })
    return tx.automatedEmail.create({
      data: { type, userId, codeId: claimCode.id, codeText: claimCode.code, token: newEmailToken(), createdAt: now },
      include: { code: { select: { expiresAt: true } } }
    })
  }, { timeout: 20_000, maxWait: 10_000 })
}

/** Everything about the site that goes into a message; looked up once per run. */
async function messageContext(db, fallbackOrigin = '') {
  const cfg = await db.globalGameConfig.findUnique({ where: { id: 'singleton' }, select: { logoPath: true } })
  const baseUrl = publicBaseUrl(fallbackOrigin)
  return {
    baseUrl,
    logoUrl: absoluteLogoUrl(cfg?.logoPath, baseUrl),
    discordInvite: (process.env.DISCORD_INVITE || '').trim()
  }
}

function composeMessage(type, { username, code, expiresAt, token, rewards }, ctx) {
  const open = `${ctx.baseUrl}/api/email/open/${token}`
  const unsubscribeUrl = `${ctx.baseUrl}/api/email/unsubscribe/${token}`
  const msg = buildCampaignEmail(type, {
    username,
    code,
    expiresAt,
    logoUrl: ctx.logoUrl,
    redeemUrl: open,
    // Tracked, so a click on "Join our Discord" is counted (and still lands on the invite).
    discordUrl: CAMPAIGN_META[type].discordCta && ctx.discordInvite ? `${open}?go=discord` : null,
    unsubscribeUrl,
    rewardSummary: summarizeRewards(rewards)
  })
  return {
    ...msg,
    headers: {
      'List-Unsubscribe': `<${unsubscribeUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
    }
  }
}

/** Sends a stored email row. Returns 'sent' | 'failed' | 'systemic' (stop the run). */
async function deliver(db, row, user, campaign, ctx, now) {
  const msg = composeMessage(row.type, {
    username: user.username, code: row.codeText, expiresAt: row.code?.expiresAt, token: row.token, rewards: campaign.rewards
  }, ctx)
  try {
    await sendMail({ to: user.email, subject: msg.subject, html: msg.html, text: msg.text, headers: msg.headers })
  } catch (err) {
    // SMTP down / out of quota: the account's problem, not this player's. Don't burn their attempts.
    const systemic = SYSTEMIC_SMTP_CODES.has(err?.code) || isSendQuotaError(err)
    await db.automatedEmail.update({
      where: { id: row.id },
      data: {
        failedAt: now,
        failureReason: String(err?.message || err).slice(0, 300),
        ...(systemic ? {} : { attempts: { increment: 1 } })
      }
    })
    console.error(`[emailCampaigns] ${row.type} send failed (${err?.code || 'error'}):`, err?.message || err)
    return systemic ? 'systemic' : 'failed'
  }
  await db.automatedEmail.update({
    where: { id: row.id },
    data: { sentAt: now, attempts: { increment: 1 }, failedAt: null, failureReason: null }
  })
  return 'sent'
}

/** Emails successfully sent in the last 24 hours — what the daily limit counts. */
export async function countSentLast24h(db = prisma, now = new Date()) {
  return db.automatedEmail.count({ where: { sentAt: { gte: new Date(now.getTime() - DAY_MS) } } })
}

/**
 * One scheduled pass. At most SEND_PER_RUN emails (and never past the rolling-24h limit), welcome
 * first, then Discord reminders, then come-backs. Failed sends are retried before new players.
 */
export async function runEmailCampaigns({ db = prisma, now = new Date() } = {}) {
  if (!getSmtpConfig().configured) return { skipped: 'SMTP not configured' }

  const campaigns = await getCampaigns(db)
  const enabled = EMAIL_CAMPAIGN_TYPES.filter(t => campaigns[t].enabled)
  if (!enabled.length) return { skipped: 'no email is switched on' }

  let budget = Math.min(SEND_PER_RUN, dailyEmailLimit() - await countSentLast24h(db, now))
  if (budget <= 0) return { skipped: 'daily email limit reached' }

  // A recent SMTP-level failure (down, or out of quota) leaves one email with attempts = 0 and a
  // failedAt. While that is less than an hour old, don't queue more players: each run would
  // otherwise create another code + email row that cannot be sent. The one waiting email is retried
  // after an hour, and sending resumes by itself once it goes through.
  const paused = await db.automatedEmail.count({
    where: { sentAt: null, attempts: 0, failedAt: { gt: new Date(now.getTime() - RETRY_AFTER_MS) } }
  }) > 0

  const ctx = await messageContext(db)
  const result = { sent: 0, failed: 0, byType: {} }
  const tally = (type, outcome) => {
    const t = (result.byType[type] ||= { sent: 0, failed: 0 })
    if (outcome === 'sent') { t.sent++; result.sent++ } else { t.failed++; result.failed++ }
  }

  for (const type of enabled) {
    if (budget <= 0) break
    const campaign = campaigns[type]
    if (rewardsAreEmpty(campaign.rewards)) { result.byType[type] = { error: 'no rewards configured' }; continue }
    // The reminder exists to get players into the server — with no invite to send them to, hold it.
    if (type === 'DISCORD_REMINDER' && !ctx.discordInvite) {
      console.error('[emailCampaigns] DISCORD_REMINDER skipped: DISCORD_INVITE is not set')
      result.byType[type] = { error: 'DISCORD_INVITE is not set' }
      continue
    }
    const problem = await rewardsProblem(db, campaign.rewards)
    if (problem) {
      console.error(`[emailCampaigns] ${type} skipped: ${problem}`)
      result.byType[type] = { error: problem }
      continue
    }

    // 1) Retry emails that were claimed but not delivered.
    const pending = await db.automatedEmail.findMany({
      where: {
        type, sentAt: null, attempts: { lt: MAX_SEND_ATTEMPTS },
        OR: [
          { failedAt: null, createdAt: { lt: new Date(now.getTime() - STALE_PENDING_MS) } },
          { failedAt: { lt: new Date(now.getTime() - RETRY_AFTER_MS) } }
        ]
      },
      orderBy: { createdAt: 'asc' },
      take: budget,
      include: { user: { select: { id: true, username: true, email: true } }, code: { select: { expiresAt: true } } }
    })
    for (const row of pending) {
      if (budget <= 0) break
      if (!await canStillEmail(db, row.userId, now)) {
        // Banned / suspended / opted out since it was queued: never send it.
        await db.automatedEmail.update({
          where: { id: row.id }, data: { attempts: MAX_SEND_ATTEMPTS, failedAt: now, failureReason: 'No longer eligible' }
        })
        continue
      }
      const outcome = await deliver(db, row, row.user, campaign, ctx, new Date())
      if (outcome === 'systemic') return { ...result, aborted: 'SMTP unavailable' }
      budget--; tally(type, outcome)
    }

    // 2) New players who are due.
    if (budget <= 0 || paused) continue
    const due = await db.$queryRaw(dueQuery(type, campaign, now, { limit: budget }))
    for (const { id } of due) {
      if (budget <= 0) break
      const row = await issue(db, id, type, campaign, now)
      if (!row) continue
      const user = await db.user.findUnique({ where: { id }, select: { id: true, username: true, email: true } })
      const outcome = await deliver(db, row, user, campaign, ctx, new Date())
      if (outcome === 'systemic') return { ...result, aborted: 'SMTP unavailable' }
      budget--; tally(type, outcome)
    }
  }
  return result
}

// ── Held / waiting queue (admin visibility) ──────────────────────────────────────────────

const FAILED_VISIBLE_MS = 14 * DAY_MS

/**
 * Everything that is due or stuck but has not been delivered, so an admin can see why.
 *   state   running | paused (SMTP-level failure, e.g. Gmail quota) | limit (daily cap) | not_configured | idle
 *   items   Retrying / Failed emails already queued, then players Waiting for their first send
 *   waiting how many players are due per switched-on campaign (items shows only the first few)
 */
export async function getEmailQueue(db = prisma, { now = new Date(), perCampaign = 25 } = {}) {
  const smtp = getSmtpConfig()
  const campaigns = await getCampaigns(db)
  const enabled = EMAIL_CAMPAIGN_TYPES.filter(t => campaigns[t].enabled)

  // Overall state, in the order runEmailCampaigns checks it.
  const pausedRow = await db.automatedEmail.findFirst({
    where: { sentAt: null, attempts: 0, failedAt: { gt: new Date(now.getTime() - RETRY_AFTER_MS) } },
    orderBy: { failedAt: 'desc' },
    select: { failedAt: true, failureReason: true }
  })
  const sentLast24h = await countSentLast24h(db, now)
  const limit = dailyEmailLimit()
  let state = { kind: 'running', message: 'Sending normally.' }
  if (!smtp.configured) {
    state = { kind: 'not_configured', message: 'Email is not configured, so nothing is sending.' }
  } else if (!enabled.length) {
    state = { kind: 'idle', message: 'No email is switched on.' }
  } else if (pausedRow) {
    state = {
      kind: 'paused',
      message: 'Sending is paused because the email account is refusing mail (for example Gmail\'s daily quota). It retries automatically and everything below goes out once it works again.',
      reason: pausedRow.failureReason || null,
      resumesAt: new Date(pausedRow.failedAt.getTime() + RETRY_AFTER_MS)
    }
  } else if (sentLast24h >= limit) {
    const oldest = await db.automatedEmail.findMany({
      where: { sentAt: { gt: new Date(now.getTime() - DAY_MS) } },
      orderBy: { sentAt: 'asc' }, skip: Math.max(sentLast24h - limit, 0), take: 1, select: { sentAt: true }
    })
    state = {
      kind: 'limit',
      message: `The daily limit of ${limit} emails is reached. Sending resumes as earlier sends pass 24 hours.`,
      resumesAt: oldest[0]?.sentAt ? new Date(oldest[0].sentAt.getTime() + DAY_MS) : null
    }
  }

  // 1) Queued emails that have not been delivered: still retrying, or gave up.
  const held = await db.automatedEmail.findMany({
    where: {
      sentAt: null,
      OR: [{ attempts: { lt: MAX_SEND_ATTEMPTS } }, { createdAt: { gt: new Date(now.getTime() - FAILED_VISIBLE_MS) } }]
    },
    orderBy: { createdAt: 'asc' },
    take: 100,
    select: {
      id: true, type: true, codeText: true, createdAt: true, attempts: true, failedAt: true, failureReason: true,
      user: { select: { username: true, discordTag: true } }
    }
  })
  const items = held.map((r) => {
    const failed = r.attempts >= MAX_SEND_ATTEMPTS
    const nextAttemptAt = failed ? null
      : new Date((r.failedAt ? r.failedAt.getTime() + RETRY_AFTER_MS : r.createdAt.getTime() + STALE_PENDING_MS))
    return {
      id: r.id, type: r.type, username: r.user?.username || r.user?.discordTag || '(unknown)',
      status: failed ? 'Failed' : 'Retrying',
      detail: failed
        ? `Gave up after ${r.attempts} attempts${r.failureReason ? `: ${r.failureReason}` : ''}`
        : r.failureReason || 'Waiting for the next send run',
      attempts: r.attempts, since: r.createdAt, nextAttemptAt
    }
  }).sort((a, b) => (a.status === b.status ? 0 : a.status === 'Retrying' ? -1 : 1))

  // 2) Players who are due but have not been picked up yet.
  const waiting = {}
  const ctx = await messageContext(db)
  for (const type of enabled) {
    const campaign = campaigns[type]
    waiting[type] = await countDue(db, type, campaign, now)
    if (!waiting[type]) continue

    let hold = null
    if (rewardsAreEmpty(campaign.rewards)) hold = 'No rewards are set for this email'
    else if (type === 'DISCORD_REMINDER' && !ctx.discordInvite) hold = 'DISCORD_INVITE is not set'
    else hold = await rewardsProblem(db, campaign.rewards)
    const detail = hold ? `Held: ${hold}`
      : state.kind === 'paused' ? 'Waiting: sending is paused'
      : state.kind === 'limit' ? 'Waiting: daily limit reached'
      : state.kind === 'not_configured' ? 'Waiting: email is not configured'
      : 'Queued: goes out in the next send run'

    const ids = (await db.$queryRaw(dueQuery(type, campaign, now, { limit: perCampaign }))).map(r => r.id)
    const users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, username: true, discordTag: true } }) : []
    const byId = new Map(users.map(u => [u.id, u]))
    for (const id of ids) {
      const u = byId.get(id)
      items.push({
        id: `due:${type}:${id}`, type, username: u?.username || u?.discordTag || '(unknown)',
        status: hold ? 'Held' : 'Waiting', detail, attempts: 0, since: null, nextAttemptAt: null
      })
    }
  }

  return {
    state, sentLast24h, dailyLimit: limit, waiting,
    counts: {
      retrying: items.filter(i => i.status === 'Retrying').length,
      failed: items.filter(i => i.status === 'Failed').length,
      waiting: Object.values(waiting).reduce((a, b) => a + b, 0)
    },
    items
  }
}

/** Sends a sample of one campaign's email to `to`. Mints no code and records nothing. */
export async function sendTestEmail(db, type, campaign, to, fallbackOrigin = '', { username = 'AwesomeAlienAce' } = {}) {
  const ctx = await messageContext(db, fallbackOrigin)
  const now = new Date()
  const msg = composeMessage(type, {
    username, code: `${CAMPAIGN_META[type].codePrefix}-SAMPLE00`, expiresAt: codeExpiry(campaign, now),
    token: '0'.repeat(48), rewards: campaign.rewards
  }, ctx)
  await sendMail({ to, subject: `[TEST] ${msg.subject}`, html: msg.html, text: msg.text })
}

/**
 * Why this player must not be emailed (the same rules the automated sends use), or null when they
 * may be. Used for admin test-sends to a chosen player, so a test can never reach a banned,
 * suspended, deactivated or unsubscribed account.
 */
export function emailBlockReason(user, now = new Date()) {
  if (!user) return 'That player was not found.'
  if (!user.email) return 'That player has no email address on file.'
  if (user.active === false) return 'That account is deactivated.'
  if (user.banned) return 'That account is banned.'
  if (user.suspendedUntil && new Date(user.suspendedUntil) > now) return 'That account is suspended.'
  if (user.emailOptOut) return 'That player has unsubscribed from emails.'
  return null
}

/** Player search for the "send a test to a player" picker. Never returns the email address itself. */
export async function searchTestRecipients(db, q, limit = 8) {
  const query = String(q || '').trim().replace(/^@+/, '')
  if (!query) return []
  const rows = await db.user.findMany({
    where: { username: { contains: query, mode: 'insensitive' } },
    orderBy: { username: 'asc' },
    take: Math.min(Math.max(Number(limit) || 8, 1), 20),
    select: { id: true, username: true, email: true, active: true, banned: true, suspendedUntil: true, emailOptOut: true }
  })
  const now = new Date()
  return rows.filter(r => r.username).map(r => ({ id: r.id, username: r.username, blockedReason: emailBlockReason(r, now) }))
}

// ── Stats ────────────────────────────────────────────────────────────────────────────────

const REDEEMED = Prisma.sql`EXISTS (
  SELECT 1 FROM "Claim" c
  WHERE c."userId" = a."userId" AND c."codeId" = a."codeId" AND c."claimedAt" >= a."sentAt")`

/**
 * Per-campaign and total counts.
 *   sent       delivered
 *   opened     followed any link in the email
 *   redeemed   redeemed the email's code after it was sent
 *   discordClicks  pressed "Join our Discord"
 *   inDiscord  of those sent, how many are in the Discord server now (the point of the reminder)
 *   failed / pending  gave up after retries / still waiting to send or retry
 */
export async function getEmailStats(db = prisma) {
  const rows = await db.$queryRaw(Prisma.sql`
    SELECT a.type::text AS type,
      COUNT(*) FILTER (WHERE a."sentAt" IS NOT NULL)::int AS sent,
      COUNT(*) FILTER (WHERE a."sentAt" IS NOT NULL AND a."openedAt" IS NOT NULL)::int AS opened,
      COUNT(*) FILTER (WHERE a."sentAt" IS NOT NULL AND ${REDEEMED})::int AS redeemed,
      COUNT(*) FILTER (WHERE a."sentAt" IS NOT NULL AND a."discordClickedAt" IS NOT NULL)::int AS "discordClicks",
      COUNT(*) FILTER (WHERE a."sentAt" IS NOT NULL AND u."inGuild" = true)::int AS "inDiscord",
      COUNT(*) FILTER (WHERE a."sentAt" IS NULL AND a.attempts >= ${MAX_SEND_ATTEMPTS})::int AS failed,
      COUNT(*) FILTER (WHERE a."sentAt" IS NULL AND a.attempts < ${MAX_SEND_ATTEMPTS})::int AS pending
    FROM "AutomatedEmail" a JOIN "User" u ON u.id = a."userId"
    GROUP BY a.type`)
  const blank = () => ({ sent: 0, opened: 0, redeemed: 0, discordClicks: 0, inDiscord: 0, failed: 0, pending: 0 })
  const byType = Object.fromEntries(EMAIL_CAMPAIGN_TYPES.map(t => [t, blank()]))
  const total = blank()
  for (const r of rows) {
    for (const k of Object.keys(total)) { byType[r.type][k] = Number(r[k]); total[k] += Number(r[k]) }
  }
  return { byType, total }
}

/** Most recent emails across (or within) the campaigns, with a Sent / Opened / Redeemed status. */
export async function getRecentEmails(db = prisma, { type = null, limit = 50 } = {}) {
  const rows = await db.automatedEmail.findMany({
    where: type ? { type } : {},
    orderBy: { createdAt: 'desc' },
    take: Math.min(Math.max(limit, 1), 200),
    select: {
      id: true, type: true, userId: true, codeId: true, codeText: true, createdAt: true, sentAt: true,
      attempts: true, failedAt: true, failureReason: true, openedAt: true,
      user: { select: { username: true, discordTag: true } }
    }
  })
  const claims = rows.length
    ? await db.claim.findMany({
        where: {
          userId: { in: [...new Set(rows.map(r => r.userId))] },
          codeId: { in: [...new Set(rows.map(r => r.codeId).filter(Boolean))] }
        },
        select: { userId: true, codeId: true, claimedAt: true }
      })
    : []
  const claimedAt = new Map(claims.map(c => [`${c.userId}:${c.codeId}`, c.claimedAt]))
  return rows.map((r) => {
    const at = r.codeId ? claimedAt.get(`${r.userId}:${r.codeId}`) : null
    let status
    if (!r.sentAt) status = r.attempts >= MAX_SEND_ATTEMPTS ? 'Failed' : 'Pending'
    else if (at && at >= r.sentAt) status = 'Redeemed'
    else if (r.openedAt) status = 'Opened'
    else status = 'Sent'
    return {
      id: r.id,
      type: r.type,
      username: r.user?.username || r.user?.discordTag || '(unknown)',
      code: r.codeText,
      at: r.sentAt || r.failedAt || r.createdAt,
      status,
      reason: status === 'Failed' || status === 'Pending' ? r.failureReason : null
    }
  })
}
