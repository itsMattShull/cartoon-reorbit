// Auto-balanced pack odds against a real Postgres: the formula's numbers get STORED at the three moments the feature
// promises — when a pack is saved, when it goes live in cMart, and each time a cToon sells out of it — never per
// pull, and a pack that isn't auto-balanced behaves exactly as it always has. The formula itself (and the worked
// example these fixtures are a tenth-size copy of) is covered in tests/packOdds.test.js.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { skipUnlessDb, boot, mkUser, mkCtoon, mkUserPack, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, buyer
let applyAutoOdds, rebalancePackOdds, autoOddsBlocksSave, openUserPack, SCHEDULED_EVENT_HANDLERS

// The create endpoint writes the thumbnail under public/packs before it validates anything; after() removes them.
const UPLOAD_NAME = 'autoOddsTest.png'
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
)

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  ;({ applyAutoOdds, rebalancePackOdds, autoOddsBlocksSave } = await import('../server/utils/packOdds.js'))
  ;({ openUserPack } = await import('../server/utils/openUserPack.js'))
  ;({ SCHEDULED_EVENT_HANDLERS } = await import('../server/cron/jobHandlers.js'))
  const createPack = (await import('../server/api/admin/packs.post.js')).default
  const editPack = (await import('../server/api/admin/packs/[id].patch.js')).default
  api = await startApi([
    { method: 'post', path: '/api/admin/packs', handler: createPack },
    { method: 'patch', path: '/api/admin/packs/:id', handler: editPack }
  ])
  buyer = await mkUser(prisma)
})
after(async () => {
  await api?.close()
  if (skipUnlessDb) return
  const dir = join(process.cwd(), 'public', 'packs')
  for (const f of await readdir(dir).catch(() => [])) {
    if (f.endsWith(`_${UPLOAD_NAME}`)) await unlink(join(dir, f)).catch(() => {})
  }
  await prisma.$disconnect()
})

const tag = () => Math.random().toString(36).slice(2, 8)
const mkAdmin = () => mkUser(prisma, { username: `admin_${tag()}` }).then(u =>
  prisma.user.update({ where: { id: u.id }, data: { isAdmin: true } })
)

/** `copies` more of a cToon minted — as if bought straight from the cMart. */
async function sell (ctoon, copies) {
  const already = await prisma.userCtoon.count({ where: { ctoonId: ctoon.id } })
  await prisma.userCtoon.createMany({
    data: Array.from({ length: copies }, (_, i) => ({ userId: buyer.id, ctoonId: ctoon.id, mintNumber: already + i + 1 }))
  })
}
const capped = (rarity, quantity, over = {}) => mkCtoon(prisma, { rarity, quantity, initialQuantity: quantity, ...over })

/**
 * The release the feature was designed around, at a tenth of the size: per rarity one pack exclusive (nothing minted)
 * and one cMart cToon that has already sold 4 / 3 / 2 / 2 copies of its 12 / 16 / 20 / 30.
 */
async function mkRelease () {
  const toons = {}
  for (const [rarity, quantity, sold] of [['Very Rare', 12, 4], ['Rare', 16, 3], ['Uncommon', 20, 2], ['Common', 30, 2]]) {
    const exclusive = await capped(rarity, quantity, { inCmart: false })
    const cmart = await capped(rarity, quantity, { inCmart: true })
    await sell(cmart, sold)
    toons[rarity] = { exclusive, cmart }
  }
  const all = Object.values(toons).flatMap(t => [t.exclusive, t.cmart])
  // What the formula gives with one card per rarity: weights follow what is left (12:8, 16:13, 20:18, 30:28) and
  // each rarity's chance is its opens-needed (20, 29, 38, 58) next to the neediest.
  const odds = {
    weights: {
      [toons['Very Rare'].exclusive.id]: 60, [toons['Very Rare'].cmart.id]: 40,
      [toons.Rare.exclusive.id]: 55, [toons.Rare.cmart.id]: 45,
      [toons.Uncommon.exclusive.id]: 53, [toons.Uncommon.cmart.id]: 47,
      [toons.Common.exclusive.id]: 52, [toons.Common.cmart.id]: 48
    },
    chances: { 'Very Rare': 34, Rare: 50, Uncommon: 66, Common: 100 }
  }
  return { toons, all, odds }
}
const ONE_EACH = ['Very Rare', 'Rare', 'Uncommon', 'Common']

/** A pack straight in the database. `options` are cToons or { ctoon, weight }; every rarity chance starts at 100. */
function mkPack (options, counts, over = {}) {
  return prisma.pack.create({
    data: {
      name: `Auto odds ${tag()}`, inCmart: false, imagePath: '/test/pack.png', autoOdds: true, ...over,
      rarityConfigs: { create: Object.entries(counts).map(([rarity, count]) => ({ rarity, count, probabilityPercent: 100 })) },
      ctoonOptions: { create: options.map(o => (o.ctoon ? { ctoonId: o.ctoon.id, weight: o.weight } : { ctoonId: o.id, weight: 1 })) }
    }
  })
}

/** The odds stored for a pack right now. */
async function oddsOf (packId) {
  const pack = await prisma.pack.findUnique({ where: { id: packId }, include: { rarityConfigs: true, ctoonOptions: true } })
  return {
    weights: Object.fromEntries(pack.ctoonOptions.map(o => [o.ctoonId, o.weight])),
    chances: Object.fromEntries(pack.rarityConfigs.map(r => [r.rarity, r.probabilityPercent]))
  }
}

/** POST/PATCH the admin pack form (multipart: a JSON `meta` field plus the thumbnail). */
async function savePack (method, path, adminId, meta, { image = true } = {}) {
  const fd = new FormData()
  fd.append('meta', JSON.stringify(meta))
  if (image) fd.append('image', new Blob([TINY_PNG], { type: 'image/png' }), UPLOAD_NAME)
  const res = await fetch(api.base + path, { method, headers: { cookie: `testUser=${adminId}` }, body: fd })
  const text = await res.text()
  let body; try { body = JSON.parse(text) } catch { body = text }
  return { status: res.status, body }
}
/** What the form sends: counts per rarity, plus whatever odds were typed (junk here, to prove auto ignores them). */
const formMeta = (ctoons, { chance = 7, weight = 3, ...over } = {}) => ({
  name: `Form pack ${tag()}`, price: 100, inCmart: false,
  rarityConfigs: ONE_EACH.map(rarity => ({ rarity, count: 1, probabilityPercent: chance })),
  ctoonOptions: ctoons.map(c => ({ ctoonId: c.id, weight })),
  ...over
})

/* ── 1. when the pack is saved ─────────────────────────────────────────────────────────────────────────────────── */

run('creating an auto-balanced pack stores the formula\'s odds, whatever the form sent', async () => {
  const admin = await mkAdmin()
  const { all, odds } = await mkRelease()

  const res = await savePack('POST', '/api/admin/packs', admin.id, formMeta(all, { autoOdds: true }))
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal((await prisma.pack.findUnique({ where: { id: res.body.id } })).autoOdds, true)
  assert.deepEqual(await oddsOf(res.body.id), odds)
})

run('a pack created without auto-balance keeps exactly the odds that were typed', async () => {
  const admin = await mkAdmin()
  const { all } = await mkRelease()
  const meta = formMeta(all, { weight: 50 })
  meta.rarityConfigs[3].probabilityPercent = 100 // the form's own rule: one rarity at 100%

  const res = await savePack('POST', '/api/admin/packs', admin.id, meta)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal((await prisma.pack.findUnique({ where: { id: res.body.id } })).autoOdds, false)
  assert.deepEqual(await oddsOf(res.body.id), {
    weights: Object.fromEntries(all.map(c => [c.id, 50])),
    chances: { 'Very Rare': 7, Rare: 7, Uncommon: 7, Common: 100 }
  })
})

run('an auto-balanced pack with an unlimited cToon is refused, naming the cToon, and nothing is created', async () => {
  const admin = await mkAdmin()
  const { all } = await mkRelease()
  const endless = await mkCtoon(prisma, { rarity: 'Common', quantity: null, name: `Endless ${tag()}` })
  const meta = formMeta([...all, endless], { autoOdds: true })

  const res = await savePack('POST', '/api/admin/packs', admin.id, meta)
  assert.equal(res.status, 400, JSON.stringify(res.body))
  assert.match(res.body.statusMessage, new RegExp(`"${endless.name}" is unlimited`))
  assert.equal(await prisma.pack.count({ where: { name: meta.name } }), 0)
})

run('editing an auto-balanced pack recalculates from what has sold since; switching it off stores the typed odds', async () => {
  const admin = await mkAdmin()
  const { toons, all, odds } = await mkRelease()
  const pack = await mkPack(all, { 'Very Rare': 1, Rare: 1, Uncommon: 1, Common: 1 })
  const edit = (meta) => savePack('PATCH', `/api/admin/packs/${pack.id}`, admin.id, { ...meta, name: pack.name }, { image: false })

  // The cMart Very Rare sells 4 more: 12 : 4 left, and Very Rares now need 16 opens next to the Commons' 58.
  await sell(toons['Very Rare'].cmart, 4)
  const expected = {
    weights: { ...odds.weights, [toons['Very Rare'].exclusive.id]: 75, [toons['Very Rare'].cmart.id]: 25 },
    chances: { ...odds.chances, 'Very Rare': 28 }
  }
  let res = await edit(formMeta(all, { autoOdds: true }))
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.deepEqual(await oddsOf(pack.id), expected)

  // A form that predates the switch (no autoOdds in the payload) must not turn it off.
  const legacyForm = formMeta(all, { weight: 50 })
  legacyForm.rarityConfigs[3].probabilityPercent = 100
  res = await edit(legacyForm)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal((await prisma.pack.findUnique({ where: { id: pack.id } })).autoOdds, true)
  assert.deepEqual(await oddsOf(pack.id), expected)

  res = await edit({ ...legacyForm, autoOdds: false })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal((await prisma.pack.findUnique({ where: { id: pack.id } })).autoOdds, false)
  assert.deepEqual(await oddsOf(pack.id), {
    weights: Object.fromEntries(all.map(c => [c.id, 50])),
    chances: { 'Very Rare': 7, Rare: 7, Uncommon: 7, Common: 100 }
  })
})

/* ── 2. when the pack goes live ────────────────────────────────────────────────────────────────────────────────── */

run('a scheduled auto-balanced pack gets fresh odds as it goes live; a hand-set pack going live keeps its own', async () => {
  const { all, odds } = await mkRelease()
  const due = { scheduledAt: new Date(Date.now() - 60_000), sentAt: null, inCmart: false }
  const typed = all.map(ctoon => ({ ctoon, weight: 50 }))
  const auto = await mkPack(typed, { 'Very Rare': 1, Rare: 1, Uncommon: 1, Common: 1 }, due)
  const manual = await mkPack(typed, { 'Very Rare': 1, Rare: 1, Uncommon: 1, Common: 1 }, { ...due, autoOdds: false })
  const stale = await oddsOf(manual.id)

  for (const pack of [auto, manual]) {
    await SCHEDULED_EVENT_HANDLERS.packOn({ packId: pack.id })
    const live = await prisma.pack.findUnique({ where: { id: pack.id } })
    assert.equal(live.inCmart, true)
    assert.ok(live.sentAt)
  }
  assert.deepEqual(await oddsOf(auto.id), odds)
  assert.deepEqual(await oddsOf(manual.id), stale)
})

run('rebalancePackOdds: a hand-set pack is left alone, and a pack it cannot balance is reported without touching it', async () => {
  const { all } = await mkRelease()
  const typed = all.map(ctoon => ({ ctoon, weight: 50 }))
  const manual = await mkPack(typed, { 'Very Rare': 1, Rare: 1, Uncommon: 1, Common: 1 }, { autoOdds: false })
  const before = await oddsOf(manual.id)
  assert.deepEqual(await rebalancePackOdds(prisma, manual.id), { applied: false, reason: 'AUTO_ODDS_OFF', message: 'This pack is not auto-balanced.' })
  assert.deepEqual(await oddsOf(manual.id), before)

  const endless = await mkCtoon(prisma, { rarity: 'Common', quantity: null })
  const stuck = await mkPack([...typed, { ctoon: endless, weight: 50 }], { 'Very Rare': 1, Rare: 1, Uncommon: 1, Common: 1 })
  const stuckBefore = await oddsOf(stuck.id)
  const res = await rebalancePackOdds(prisma, stuck.id)
  assert.equal(res.applied, false)
  assert.equal(res.reason, 'UNLIMITED_CTOON')
  assert.equal(autoOddsBlocksSave(res), true, 'an admin save of this pack would be refused')
  assert.deepEqual(await oddsOf(stuck.id), stuckBefore)

  // A pack with nothing left to mint is spent, not broken: it stays saveable.
  const gone = await capped('Common', 1)
  await sell(gone, 1)
  const spent = await mkPack([gone], { Common: 1 })
  const spentRes = await applyAutoOdds(prisma, spent.id)
  assert.equal(spentRes.reason, 'NOTHING_LEFT')
  assert.equal(autoOddsBlocksSave(spentRes), false)
})

/* ── 3. when a cToon sells out of the pack ─────────────────────────────────────────────────────────────────────── */

/**
 * A pack whose first Common (2 of 2 already sold elsewhere) is about to fall out, saved long ago at odds that no
 * longer match anything: Commons at 20 / 70 / 10, both rarities at 100%. Opens it once with every slot firing.
 */
async function openPackWithADepartingCtoon ({ autoOdds }) {
  const owner = await mkUser(prisma)
  const departing = await capped('Common', 2)
  await sell(departing, 2)
  const [b, c] = [await capped('Common', 3), await capped('Common', 3)]
  const rare = await capped('Rare', 40)
  const pack = await mkPack(
    [{ ctoon: departing, weight: 20 }, { ctoon: b, weight: 70 }, { ctoon: c, weight: 10 }, { ctoon: rare, weight: 100 }],
    { Common: 1, Rare: 1 },
    { autoOdds, inCmart: true }
  )
  const userPack = await mkUserPack(prisma, owner.id, { packId: pack.id })
  const queued = []
  const cards = await openUserPack({
    db: prisma, mintQueue: { addBulk: async (jobs) => { queued.push(...jobs) } },
    userId: owner.id, userPackId: userPack.id,
    rng: () => 0 // every slot fires and takes the first cToon of its pool
  })
  assert.deepEqual(cards.map(card => card.rarity).sort(), ['Common', 'Rare'])
  assert.equal(queued.length, 2)
  const pulled = cards.find(card => card.rarity === 'Common').id
  assert.notEqual(pulled, departing.id, 'a sold-out cToon is never pulled')
  return { pack, departing, b, c, rare, pulled, other: pulled === b.id ? c.id : b.id }
}

run('when a cToon sells out of an auto-balanced pack, every weight and rarity chance is recalculated from what is left', async () => {
  const { pack, rare, pulled, other } = await openPackWithADepartingCtoon({ autoOdds: true })
  // This open's own pulls count as minted: the pulled Common has 2 of 3 left, the other all 3, the Rare 39 of 40.
  // Commons now need 5 opens to the Rares' 39.
  assert.deepEqual(await oddsOf(pack.id), {
    weights: { [pulled]: 40, [other]: 60, [rare.id]: 100 },
    chances: { Common: 13, Rare: 100 }
  })
})

run('a hand-set pack still just shares the departed cToon\'s weight among the survivors, as before', async () => {
  const { pack, b, c, rare } = await openPackWithADepartingCtoon({ autoOdds: false })
  assert.deepEqual(await oddsOf(pack.id), {
    weights: { [b.id]: 80, [c.id]: 20, [rare.id]: 100 },
    chances: { Common: 100, Rare: 100 }
  })
})

run('opening an auto-balanced pack that nothing sells out of leaves its odds alone: no recalculation per pull', async () => {
  const owner = await mkUser(prisma)
  const [a, b] = [await capped('Common', 50), await capped('Common', 10)]
  const pack = await mkPack([{ ctoon: a, weight: 30 }, { ctoon: b, weight: 70 }], { Common: 1 }, { inCmart: true })
  const before = await oddsOf(pack.id)

  for (let i = 0; i < 3; i++) {
    const userPack = await mkUserPack(prisma, owner.id, { packId: pack.id })
    await openUserPack({ db: prisma, mintQueue: { addBulk: async () => {} }, userId: owner.id, userPackId: userPack.id })
  }
  assert.deepEqual(await oddsOf(pack.id), before)
})
