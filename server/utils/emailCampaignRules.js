// server/utils/emailCampaignRules.js
// The pure half of the automated emails (Manage Emails): what the three campaigns are, how an
// admin's settings are validated, how the one-off code's rewards are described, and the time
// windows that decide who is due. No DB, Nitro or SMTP here, so `node --test` loads it directly;
// server/utils/emailCampaigns.js is the half that touches Postgres and sends mail.
import { randomBytes } from 'node:crypto'
import { createError } from 'h3'
import { parseRewardBundle } from './achievementRewardBundle.js'
import { normalizeRewardPacks, assertRewardPackLimits } from './codeRewardPacks.js'

export const EMAIL_CAMPAIGN_TYPES = ['WELCOME', 'DISCORD_REMINDER', 'WINBACK']

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS

/**
 * Per-campaign facts. `delay*` describe the admin's one timing setting: hours after joining
 * (WELCOME), days after joining while not in the Discord server (DISCORD_REMINDER), or days without
 * any activity (WINBACK).
 */
export const CAMPAIGN_META = {
  WELCOME: {
    label: 'Welcome email',
    blurb: 'Sent a set number of hours after a player joins, with a one-off code just for them.',
    delayUnit: 'hours', delayLabel: 'Send this many hours after the player joins',
    delayDefault: 1, delayMin: 0, delayMax: 720, unitMs: HOUR_MS,
    codePrefix: 'WELCOME', discordCta: true
  },
  DISCORD_REMINDER: {
    label: 'Join Discord reminder',
    blurb: 'Sent to players who still have not joined the Discord server a set number of days after joining, with a one-off code just for them.',
    delayUnit: 'days', delayLabel: 'Send this many days after joining if they are not in the Discord server',
    delayDefault: 3, delayMin: 1, delayMax: 90, unitMs: DAY_MS,
    codePrefix: 'DISCORD', discordCta: true
  },
  WINBACK: {
    label: 'Come-back email',
    blurb: 'Sent to players who have been inactive for a set number of days, with a one-off code just for them. Each player gets at most one per stretch of inactivity.',
    delayUnit: 'days', delayLabel: 'Send after this many days without any activity',
    delayDefault: 30, delayMin: 7, delayMax: 240, unitMs: DAY_MS,
    codePrefix: 'COMEBACK', discordCta: false
  }
}

export const CODE_VALID_DAYS_DEFAULT = 30
export const CODE_VALID_DAYS_MAX = 365
/** Emails sent per scheduled run, so one tick never holds the cron queue for long. */
export const SEND_PER_RUN = 25
/** A failed send is retried this many times in total, an hour apart, then given up on. */
export const MAX_SEND_ATTEMPTS = 3
export const RETRY_AFTER_MS = HOUR_MS
/** A slot that was claimed but neither sent nor marked failed (crash mid-run) is retried after this. */
export const STALE_PENDING_MS = 10 * 60_000
export const MAX_REWARD_POINTS = 1_000_000
export const MAX_REWARD_CTOON_QTY = 100

export function emptyRewards() {
  return { points: 0, ctoons: [], packs: [], backgrounds: [] }
}

export function defaultCampaign(type) {
  return {
    type,
    enabled: false,
    enabledAt: null,
    delayValue: CAMPAIGN_META[type].delayDefault,
    codeValidDays: CODE_VALID_DAYS_DEFAULT,
    rewards: emptyRewards()
  }
}

export function rewardsAreEmpty(r) {
  return !r || (!(r.points > 0) && !r.ctoons?.length && !r.packs?.length && !r.backgrounds?.length)
}

/** "500 points · 2 cToons · 1 pack" — shown in the email so the player knows what the code is worth. */
export function summarizeRewards(r) {
  if (rewardsAreEmpty(r)) return ''
  const n = (count, one, many) => `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`
  const parts = []
  if (r.points > 0) parts.push(n(r.points, 'point', 'points'))
  const ctoons = (r.ctoons || []).reduce((a, c) => a + (c.quantity || 1), 0)
  if (ctoons) parts.push(n(ctoons, 'cToon', 'cToons'))
  const packs = (r.packs || []).reduce((a, p) => a + (p.quantity || 1), 0)
  if (packs) parts.push(n(packs, 'pack', 'packs'))
  if (r.backgrounds?.length) parts.push(n(r.backgrounds.length, 'background', 'backgrounds'))
  return parts.join(' · ')
}

/**
 * Validates + normalises the rewards an admin submitted (or that were stored). Throws a 400 for
 * anything that would make an unredeemable or runaway code. Existence of the referenced rows is
 * checked separately (validateRewardBundleRefs) because that needs the DB.
 */
export function normalizeRewards(raw) {
  const bundle = parseRewardBundle(raw && typeof raw === 'object' ? raw : {})
  if (bundle.points > MAX_REWARD_POINTS) {
    throw createError({ statusCode: 400, statusMessage: `Points can be at most ${MAX_REWARD_POINTS.toLocaleString('en-US')}.` })
  }
  bundle.points = Math.floor(bundle.points)
  const seen = new Set()
  bundle.ctoons = bundle.ctoons.filter(c => (seen.has(c.ctoonId) ? false : seen.add(c.ctoonId)))
  for (const c of bundle.ctoons) {
    if (!Number.isInteger(c.quantity) || c.quantity > MAX_REWARD_CTOON_QTY) {
      throw createError({ statusCode: 400, statusMessage: `cToon quantity must be a whole number from 1 to ${MAX_REWARD_CTOON_QTY}.` })
    }
  }
  const bgSeen = new Set()
  bundle.backgrounds = bundle.backgrounds.filter(b => (bgSeen.has(b.backgroundId) ? false : bgSeen.add(b.backgroundId)))
  // The same per-pack / total caps a hand-made code has. Raw (un-clamped) quantities are what
  // normalizeRewardPacks must see, otherwise an over-limit request would be silently shrunk.
  const rawPacks = Array.isArray(raw?.packs) ? raw.packs.filter(p => p?.packId) : []
  bundle.packs = normalizeRewardPacks(rawPacks, 'packs')
  assertRewardPackLimits([bundle.packs])
  return bundle
}

/**
 * Validates the admin's settings for one campaign. `rewards` must be non-empty to switch the
 * campaign on (a code that awards nothing would be a broken promise in the email).
 */
export function validateCampaignInput(type, body) {
  const meta = CAMPAIGN_META[type]
  if (!meta) throw createError({ statusCode: 404, statusMessage: 'Unknown email type.' })
  const b = body && typeof body === 'object' ? body : {}

  const delayValue = Number(b.delayValue)
  if (!Number.isInteger(delayValue) || delayValue < meta.delayMin || delayValue > meta.delayMax) {
    throw createError({
      statusCode: 400,
      statusMessage: `Timing must be a whole number of ${meta.delayUnit} from ${meta.delayMin} to ${meta.delayMax}.`
    })
  }
  const codeValidDays = Number(b.codeValidDays)
  if (!Number.isInteger(codeValidDays) || codeValidDays < 1 || codeValidDays > CODE_VALID_DAYS_MAX) {
    throw createError({ statusCode: 400, statusMessage: `Code validity must be a whole number of days from 1 to ${CODE_VALID_DAYS_MAX}.` })
  }
  const rewards = normalizeRewards(b.rewards)
  const enabled = b.enabled === true
  if (enabled && rewardsAreEmpty(rewards)) {
    throw createError({ statusCode: 400, statusMessage: 'Choose at least one reward before turning this email on.' })
  }
  return { enabled, delayValue, codeValidDays, rewards }
}

// No 0/O/1/I/L so a code read off a phone screen can be typed back without guessing.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

/** A fresh one-off code such as WELCOME-K7X2M9QD (~1e11 possibilities; callers retry on a clash). */
export function generateCode(type, bytes = randomBytes(8)) {
  let out = ''
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length]
  return `${CAMPAIGN_META[type].codePrefix}-${out}`
}

/** Unguessable id for an email's tracked and unsubscribe links. */
export function newEmailToken() {
  return randomBytes(24).toString('hex')
}
export const EMAIL_TOKEN_RE = /^[a-f0-9]{48}$/

/**
 * The time bounds the "who is due" queries use, for one campaign at `now`.
 *   WELCOME / DISCORD_REMINDER: a player is due once `createdAt + delay` has passed, but only if that
 *     moment is after the campaign was switched on — `createdAt` must fall in [dueAfter, dueBefore].
 *   WINBACK: due once their last activity is at or before `cutoff`.
 * A campaign that has never been switched on is previewed as if it were switched on right now.
 */
export function campaignWindow(type, campaign, now = new Date()) {
  const meta = CAMPAIGN_META[type]
  const delayMs = campaign.delayValue * meta.unitMs
  const t = now.getTime()
  if (type === 'WINBACK') return { cutoff: new Date(t - delayMs) }
  const enabledAt = campaign.enabledAt ? new Date(campaign.enabledAt).getTime() : t
  return { dueBefore: new Date(t - delayMs), dueAfter: new Date(enabledAt - delayMs) }
}

/** When a code issued at `now` stops working. */
export function codeExpiry(campaign, now = new Date()) {
  return new Date(now.getTime() + campaign.codeValidDays * DAY_MS)
}

/**
 * True when an SMTP error means "the account is out of sending quota / being rate limited", as
 * opposed to "this recipient is bad". Gmail answers with e.g. `550 5.4.5 Daily user sending quota
 * exceeded`. That is the account's problem, not the player's, so the run pauses and the player is
 * not penalised. A per-recipient rejection (`550 no such user`) deliberately does not match.
 */
export function isSendQuotaError(err) {
  const text = `${err?.response || ''} ${err?.message || ''}`
  if (/\b(5\.4\.5|4\.7\.0)\b/.test(text)) return true
  return /(daily|user)\s+sending\s+(quota|limit)|sending\s+(quota|limit)\s+exceeded|quota\s+exceeded|unusual\s+rate|rate\s+limit|too\s+many\s+(messages|emails)/i.test(text)
}
