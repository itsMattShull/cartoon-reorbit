// server/utils/cmoonPrestigeRankRewardBundle.js
//
// Shared shape for one CMoonPrestigeRankOption's reward bundle (points + any number of distinct
// cToons/avatars/backgrounds/packs, each with their own quantity where that applies) — mirrors
// server/utils/achievementRewardBundle.js's own parseRewardBundle/validateRewardBundleRefs
// (the universal ladder's claim-option bundle), with one addition: avatars, which that bundle
// doesn't support but a prestige rank reward explicitly should (see this feature's own request).
// Kept in its own module, not folded into achievementRewardBundle.js, so the two ladders' admin
// endpoints can't drift into depending on each other — same "self-contained, not routed through
// the Achievement engine" stance CMoonPrestigeRankTier's own schema comment already takes.
import { createError } from 'h3'
import { REWARD_QUANTITY_MIN, REWARD_QUANTITY_MAX, isValidRewardQuantity, POINTS_REWARD_MIN, POINTS_REWARD_MAX, isValidPointsAmount } from './cmoonEnemy.js'

// Per-reward ceiling on copies of one pack — same guard achievementRewardBundle.js's own
// MAX_PACK_QUANTITY applies, against a typo minting a flood of packs.
export const MAX_PACK_QUANTITY = 100
export const MAX_OPTIONS_PER_TIER = 6
export const MAX_LABEL_LENGTH = 60

export function parsePrestigeRankRewardBundle(rewards = {}) {
  const rawPoints = rewards?.points
  const points = rawPoints === undefined || rawPoints === null || rawPoints === ''
    ? null
    : Math.trunc(Number(rawPoints))
  return {
    points,
    ctoons: (Array.isArray(rewards?.ctoons) ? rewards.ctoons : [])
      .filter(r => r?.ctoonId)
      .map(r => ({ ctoonId: String(r.ctoonId), quantity: Math.max(1, Math.trunc(Number(r.quantity || 1))) })),
    avatars: [...new Set(
      (Array.isArray(rewards?.avatars) ? rewards.avatars : [])
        .filter(r => r?.avatarId)
        .map(r => String(r.avatarId))
    )].map(avatarId => ({ avatarId })),
    backgrounds: [...new Set(
      (Array.isArray(rewards?.backgrounds) ? rewards.backgrounds : [])
        .filter(r => r?.backgroundId)
        .map(r => String(r.backgroundId))
    )].map(backgroundId => ({ backgroundId })),
    // One row per distinct pack (the table is unique on [optionId, packId]); a repeated packId in
    // the payload keeps the last quantity, same "re-add overwrites" convention
    // achievementRewardBundle.js's own packs field already uses.
    packs: [...new Map(
      (Array.isArray(rewards?.packs) ? rewards.packs : [])
        .filter(r => r?.packId)
        .map(r => [String(r.packId), { packId: String(r.packId), quantity: Math.min(MAX_PACK_QUANTITY, Math.max(1, Math.floor(Number(r.quantity || 1)) || 1)) }]),
    ).values()],
  }
}

// Validates one option's bundle in isolation: must grant SOMETHING, every per-item quantity must
// be in bounds, and points (when set) must be in bounds. Returns an error string, or null if ok.
export function validatePrestigeRankRewardBundleShape(bundle, label) {
  const has = bundle.points != null || bundle.ctoons.length || bundle.avatars.length || bundle.backgrounds.length || bundle.packs.length
  if (!has) return `Option "${label}" must grant at least one reward`
  if (bundle.points != null && !isValidPointsAmount(bundle.points)) {
    return `Option "${label}": points must be a whole number between ${POINTS_REWARD_MIN} and ${POINTS_REWARD_MAX}`
  }
  for (const c of bundle.ctoons) {
    if (!isValidRewardQuantity(c.quantity)) {
      return `Option "${label}": cToon quantity must be a whole number between ${REWARD_QUANTITY_MIN} and ${REWARD_QUANTITY_MAX}`
    }
  }
  for (const p of bundle.packs) {
    if (!isValidRewardQuantity(p.quantity)) {
      return `Option "${label}": pack quantity must be a whole number between ${REWARD_QUANTITY_MIN} and ${REWARD_QUANTITY_MAX}`
    }
  }
  return null
}

export async function validatePrestigeRankRewardBundleRefs(db, bundles) {
  const ctoonIds = [...new Set(bundles.flatMap(b => b.ctoons.map(c => c.ctoonId)))]
  if (ctoonIds.length) {
    const validCount = await db.ctoon.count({ where: { id: { in: ctoonIds } } })
    if (validCount !== ctoonIds.length) throw createError({ statusCode: 400, statusMessage: 'One or more reward cToons do not exist' })
  }
  const avatarIds = [...new Set(bundles.flatMap(b => b.avatars.map(a => a.avatarId)))]
  if (avatarIds.length) {
    const validCount = await db.avatar.count({ where: { id: { in: avatarIds } } })
    if (validCount !== avatarIds.length) throw createError({ statusCode: 400, statusMessage: 'One or more reward avatars do not exist' })
  }
  const backgroundIds = [...new Set(bundles.flatMap(b => b.backgrounds.map(bg => bg.backgroundId)))]
  if (backgroundIds.length) {
    const validCount = await db.background.count({ where: { id: { in: backgroundIds } } })
    if (validCount !== backgroundIds.length) throw createError({ statusCode: 400, statusMessage: 'One or more reward backgrounds do not exist' })
  }
  const packIds = [...new Set(bundles.flatMap(b => b.packs.map(p => p.packId)))]
  if (packIds.length) {
    const validCount = await db.pack.count({ where: { id: { in: packIds } } })
    if (validCount !== packIds.length) throw createError({ statusCode: 400, statusMessage: 'One or more reward packs do not exist' })
  }
}

// Parses + validates a tier's whole `options` array from an admin create/edit request body.
// Returns { options } or { error }. Caller still owes validatePrestigeRankRewardBundleRefs(db, ...)
// for the id-existence check, same two-step split achievements.post.js's own
// parseRewardBundle/validateRewardBundleRefs pair already uses.
export function parsePrestigeRankOptionsBody(rawOptions) {
  const list = Array.isArray(rawOptions) ? rawOptions : []
  if (!list.length) return { error: 'At least one reward option is required' }
  if (list.length > MAX_OPTIONS_PER_TIER) return { error: `At most ${MAX_OPTIONS_PER_TIER} reward options are allowed per rank` }

  const options = []
  for (let i = 0; i < list.length; i++) {
    const raw = list[i]
    const label = typeof raw?.label === 'string' ? raw.label.trim() : ''
    if (!label) return { error: `Option ${i + 1} needs a label` }
    if (label.length > MAX_LABEL_LENGTH) return { error: `Option "${label}" label must be ${MAX_LABEL_LENGTH} characters or fewer` }
    const bundle = parsePrestigeRankRewardBundle(raw)
    const bundleError = validatePrestigeRankRewardBundleShape(bundle, label)
    if (bundleError) return { error: bundleError }
    // `id` (an existing CMoonPrestigeRankOption) is passed straight through, untrusted — the
    // admin edit endpoint re-validates it actually belongs to this tier before using it.
    const id = typeof raw?.id === 'string' && raw.id ? raw.id : undefined
    options.push({ id, label, sortOrder: i, ...bundle })
  }
  return { options }
}
