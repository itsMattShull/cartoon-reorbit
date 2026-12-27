// utils/eoyPack.js
// Settings for the "Create EoY pack" button on Manage Packs. Pure, so the review modal and the
// server build the pack's rarity setup from the same rules.

export const EOY_PLACEHOLDER_IMAGE = '/eoy-pack-placeholder.png'
export const EOY_DAILY_LIMIT = 2
export const EOY_DEFAULT_PRICE = 900

export const EOY_RARITY_ORDER = ['Common', 'Uncommon', 'Rare', 'Very Rare', 'Crazy Rare', 'Prize Only', 'Code Only', 'Auction Only']

// Same per-rarity defaults as the New Pack form. Any other rarity gets the Crazy Rare odds.
const RARITY_DEFAULTS = {
  Common:       { count: 4, probabilityPercent: 100 },
  Uncommon:     { count: 2, probabilityPercent: 100 },
  Rare:         { count: 1, probabilityPercent: 100 },
  'Very Rare':  { count: 1, probabilityPercent: 25 },
  'Crazy Rare': { count: 1, probabilityPercent: 10 }
}
const OTHER_RARITY = { count: 1, probabilityPercent: 10 }

const rank = (rarity) => {
  const i = EOY_RARITY_ORDER.indexOf(rarity)
  return i === -1 ? EOY_RARITY_ORDER.length : i
}

export const compareRarity = (a, b) => rank(a) - rank(b) || String(a).localeCompare(String(b))

/**
 * @param {Array<{ id: string, rarity: string }>} ctoons
 * @returns {{
 *   rarityConfigs: Array<{ rarity: string, count: number, probabilityPercent: number }>,
 *   ctoonOptions: Array<{ ctoonId: string, weight: number }>
 * }}
 */
export function buildEoyPackContents(ctoons) {
  const byRarity = new Map()
  for (const c of ctoons) {
    if (!byRarity.has(c.rarity)) byRarity.set(c.rarity, [])
    byRarity.get(c.rarity).push(c.id)
  }

  const rarityConfigs = []
  const ctoonOptions = []
  for (const rarity of [...byRarity.keys()].sort(compareRarity)) {
    const ids = byRarity.get(rarity)
    const def = RARITY_DEFAULTS[rarity] || OTHER_RARITY
    rarityConfigs.push({ rarity, count: Math.min(def.count, ids.length), probabilityPercent: def.probabilityPercent })

    // Even split that totals 100 (what the Edit Pack page requires). Past 100 cToons in one rarity
    // a whole-number split can't total 100, so each gets the minimum of 1.
    const base = Math.floor(100 / ids.length)
    let extra = 100 - base * ids.length
    for (const ctoonId of ids) {
      ctoonOptions.push({ ctoonId, weight: base === 0 ? 1 : base + (extra-- > 0 ? 1 : 0) })
    }
  }

  // A pack needs at least one guaranteed rarity: promote the most common one if none is.
  if (rarityConfigs.length && !rarityConfigs.some(r => r.probabilityPercent === 100)) {
    rarityConfigs[0].probabilityPercent = 100
  }

  return { rarityConfigs, ctoonOptions }
}
