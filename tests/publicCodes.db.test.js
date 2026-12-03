// The site-wide code marquee: which codes it shows (server/utils/publicCodes.js) and the admin "Public code" flag
// that opts a code into it (server/api/admin/codes.post.js / codes.put.js). The rule that matters most is the default:
// a code is private unless an admin ticks the box, and no request can make one public by leaving the field out.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, admin, nobody, listPublicCodes, isCodeCurrent

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  ;({ listPublicCodes, isCodeCurrent } = await import('../server/utils/publicCodes.js'))
  const post = (await import('../server/api/admin/codes.post.js')).default
  const put = (await import('../server/api/admin/codes.put.js')).default
  const get = (await import('../server/api/admin/codes.get.js')).default
  const pub = (await import('../server/api/codes/public.get.js')).default
  api = await startApi([
    { method: 'get', path: '/api/codes/public', handler: pub },
    { method: 'post', path: '/api/admin/codes', handler: post },
    { method: 'put', path: '/api/admin/codes', handler: put },
    { method: 'get', path: '/api/admin/codes', handler: get }
  ])
  admin = await mkUser(prisma); await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })
  nobody = await mkUser(prisma)
})
after(async () => { await api?.close(); if (!skipUnlessDb) await prisma.$disconnect() })

const rand = () => randomUUID().slice(0, 8)
const HOUR = 3_600_000
const body = (code, extra = {}) => ({ code, maxClaims: 5, rewards: [{ points: 10, ctoons: [] }], ...extra })
const create = (b, userId = admin.id) => api.call('post', '/api/admin/codes', { userId, body: b })
const edit = (b, userId = admin.id) => api.call('put', '/api/admin/codes', { userId, body: b })
// Other tests (and a shared local database) may hold public codes of their own, so every assertion looks only at
// the codes this test made. `useCache: false` reads straight through to the database.
const shown = async (now) => (await listPublicCodes(prisma, { now, useCache: false })).map(c => c.code)
const mk = (data) => prisma.claimCode.create({ data: { code: `M${rand()}`, maxClaims: 5, ...data } })

run('a new code is private unless "Public code" is ticked', async () => {
  const hidden = `P${rand()}`
  const res = await create(body(hidden))
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal((await prisma.claimCode.findUnique({ where: { code: hidden } })).isPublic, false)

  const open = `P${rand()}`
  assert.equal((await create(body(open, { isPublic: true }))).status, 200)
  assert.equal((await prisma.claimCode.findUnique({ where: { code: open } })).isPublic, true)

  const codes = await shown()
  assert.ok(codes.includes(open), 'the ticked code is shown')
  assert.ok(!codes.includes(hidden), 'the unticked code is not')
})

run('isPublic must be a real boolean, and non-admins cannot set it', async () => {
  assert.equal((await create(body(`P${rand()}`, { isPublic: 'yes' }))).status, 400)
  assert.equal((await create(body(`P${rand()}`, { isPublic: true }), nobody.id)).status, 403)
})

run('editing can tick and untick it, logs the change, and leaving it out keeps the stored value', async () => {
  const code = `P${rand()}`
  await create(body(code))

  assert.equal((await edit(body(code, { isPublic: true }))).status, 200)
  assert.equal((await prisma.claimCode.findUnique({ where: { code } })).isPublic, true)
  const log = await prisma.adminChangeLog.findFirst({ where: { area: `ClaimCode:${code}`, key: 'isPublic' } })
  assert.ok(log, 'the flip is written to the admin change log')

  // An edit that does not mention the flag (an older client, a script) must not hide a public code...
  assert.equal((await edit(body(code))).status, 200)
  assert.equal((await prisma.claimCode.findUnique({ where: { code } })).isPublic, true)

  assert.equal((await edit(body(code, { isPublic: false }))).status, 200)
  assert.equal((await prisma.claimCode.findUnique({ where: { code } })).isPublic, false)
  // ...and must not publish a private one either.
  assert.equal((await edit(body(code))).status, 200)
  assert.equal((await prisma.claimCode.findUnique({ where: { code } })).isPublic, false)

  assert.equal((await edit(body(code, { isPublic: 'true' }))).status, 400)
})

run('the admin list reports the flag', async () => {
  const code = `P${rand()}`
  await create(body(code, { isPublic: true }))
  const res = await api.call('get', `/api/admin/codes?code=${code}`, { userId: admin.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.items[0].isPublic, true)
})

run('expired, not-yet-started, used-up and hidden codes are never shown', async () => {
  const now = Date.now()
  const live = await mk({ isPublic: true, startsAt: new Date(now - HOUR), expiresAt: new Date(now + HOUR) })
  const noLimits = await mk({ isPublic: true })
  const expired = await mk({ isPublic: true, expiresAt: new Date(now - 1000) })
  const future = await mk({ isPublic: true, startsAt: new Date(now + HOUR) })
  const privateCode = await mk({ isPublic: false })
  const system = await mk({ isPublic: true, showInFrontend: false })
  const usedUp = await mk({ isPublic: true, maxClaims: 1 })
  await prisma.claim.create({ data: { userId: nobody.id, codeId: usedUp.id } })

  const codes = await shown(now)
  assert.ok(codes.includes(live.code))
  assert.ok(codes.includes(noLimits.code))
  for (const [label, row] of Object.entries({ expired, future, privateCode, system, usedUp })) {
    assert.ok(!codes.includes(row.code), `${label} code must not be shown`)
  }

  // The same rows, read at other moments: the future code appears once it starts, the live one goes at its expiry.
  const later = await shown(now + 2 * HOUR)
  assert.ok(later.includes(future.code), 'a scheduled code appears once its start time passes')
  assert.ok(!later.includes(live.code), 'a code disappears at its expiry time')
  assert.ok(!(await shown(live.expiresAt.getTime())).includes(live.code), 'the expiry instant itself counts as expired')
})

run('"Public After" holds a public code out of the marquee until that moment', async () => {
  const now = Date.now()
  const held = await mk({ isPublic: true, publicAfter: new Date(now + HOUR) })
  const released = await mk({ isPublic: true, publicAfter: new Date(now - HOUR) })
  // Public After has passed but the code itself has not started: still hidden.
  const notStarted = await mk({ isPublic: true, publicAfter: new Date(now - HOUR), startsAt: new Date(now + HOUR) })
  // A Public After time never publishes a code whose box is not ticked.
  const privateCode = await mk({ isPublic: false, publicAfter: new Date(now - HOUR) })

  const codes = await shown(now)
  assert.ok(codes.includes(released.code))
  for (const [label, row] of Object.entries({ held, notStarted, privateCode })) {
    assert.ok(!codes.includes(row.code), `${label} code must not be shown`)
  }
  assert.ok((await shown(held.publicAfter.getTime())).includes(held.code), 'it appears at the Public After instant')
  assert.ok(!(await shown(held.publicAfter.getTime() - 1)).includes(held.code), 'and not a moment before')
})

run('admins can set, change and clear Public After; leaving it out keeps the stored value', async () => {
  const code = `P${rand()}`
  const when = new Date(Date.now() + HOUR)
  assert.equal((await create(body(code, { isPublic: true, publicAfter: when.toISOString() }))).status, 200)
  const stored = async () => (await prisma.claimCode.findUnique({ where: { code } })).publicAfter
  assert.equal((await stored()).getTime(), when.getTime())
  assert.ok(!(await shown()).includes(code), 'held back until then')

  const list = await api.call('get', `/api/admin/codes?code=${code}`, { userId: admin.id })
  assert.equal(new Date(list.body.items[0].publicAfter).getTime(), when.getTime())

  // An edit that does not mention the field must not release the code early.
  assert.equal((await edit(body(code))).status, 200)
  assert.equal((await stored()).getTime(), when.getTime())

  const later = new Date(Date.now() + 2 * HOUR)
  assert.equal((await edit(body(code, { publicAfter: later.toISOString() }))).status, 200)
  assert.equal((await stored()).getTime(), later.getTime())
  assert.ok(await prisma.adminChangeLog.findFirst({ where: { area: `ClaimCode:${code}`, key: 'publicAfter' } }), 'the change is logged')

  assert.equal((await edit(body(code, { publicAfter: null }))).status, 200)
  assert.equal(await stored(), null)
  assert.ok((await shown()).includes(code), 'cleared, so it shows straight away')

  assert.equal((await edit(body(code, { publicAfter: 'not a date' }))).status, 400)
  assert.equal((await create(body(`P${rand()}`, { publicAfter: 'not a date' }))).status, 400)
  assert.equal((await prisma.claimCode.findUnique({ where: { code: (await mk({})).code } })).publicAfter, null, 'no Public After by default')
})

run('codes come back oldest first, with nothing but the code and its expiry', async () => {
  const base = Date.now() - 10 * HOUR
  const second = await mk({ isPublic: true, createdAt: new Date(base + 2000) })
  const first = await mk({ isPublic: true, createdAt: new Date(base + 1000) })
  const third = await mk({ isPublic: true, createdAt: new Date(base + 3000), expiresAt: new Date(Date.now() + HOUR) })

  const list = await listPublicCodes(prisma, { useCache: false })
  const mine = list.filter(c => [first.code, second.code, third.code].includes(c.code))
  assert.deepEqual(mine.map(c => c.code), [first.code, second.code, third.code])
  assert.deepEqual(Object.keys(mine[2]).sort(), ['code', 'expiresAt'])
  assert.equal(mine[2].expiresAt, third.expiresAt.toISOString())
  assert.equal(mine[0].expiresAt, null)
})

run('the public endpoint needs no sign-in and applies the same rules', async () => {
  const { clearPublicCodesCache } = await import('../server/utils/publicCodes.js')
  const open = await mk({ isPublic: true })
  const closed = await mk({ isPublic: false })
  clearPublicCodesCache()
  const res = await api.call('get', '/api/codes/public', {})
  assert.equal(res.status, 200)
  const codes = res.body.map(c => c.code)
  assert.ok(codes.includes(open.code))
  assert.ok(!codes.includes(closed.code))
})

test('isCodeCurrent: the pure rule', () => {
  if (!isCodeCurrent) return // no database configured, so the module was never loaded
  const now = 1_000_000
  const ok = { isPublic: true, maxClaims: 2, _count: { claims: 1 } }
  assert.equal(isCodeCurrent(ok, now), true)
  assert.equal(isCodeCurrent({ ...ok, isPublic: false }, now), false)
  assert.equal(isCodeCurrent({ ...ok, _count: { claims: 2 } }, now), false)
  assert.equal(isCodeCurrent({ ...ok, expiresAt: new Date(now) }, now), false)
  assert.equal(isCodeCurrent({ ...ok, expiresAt: new Date(now + 1) }, now), true)
  assert.equal(isCodeCurrent({ ...ok, startsAt: new Date(now + 1) }, now), false)
  assert.equal(isCodeCurrent({ ...ok, startsAt: new Date(now) }, now), true)
  assert.equal(isCodeCurrent({ ...ok, publicAfter: new Date(now + 1) }, now), false)
  assert.equal(isCodeCurrent({ ...ok, publicAfter: new Date(now) }, now), true)
  assert.equal(isCodeCurrent({ ...ok, publicAfter: null }, now), true)
  assert.equal(isCodeCurrent(null, now), false)
})
