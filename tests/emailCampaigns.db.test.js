// Manage Emails (automated welcome / join-Discord / come-back emails), end to end against a real
// Postgres: who is due, the one-off code each player gets, delivery + retries over a real SMTP
// conversation (a tiny in-process server), the tracked links, unsubscribe, stats, and the admin API.
// Skipped unless OWNERSHIP_TEST_DB is set (see tests/helpers/dbKit.js); needs Redis for the redeem step.
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import { randomUUID } from 'node:crypto'
import { skipUnlessDb, boot, startApi, mkUser, mkBarePack } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, smtp
let M // server/utils/emailCampaigns.js
let redeemClaimCode

const HOUR = 3_600_000
const DAY = 24 * HOUR
const ago = ms => new Date(Date.now() - ms)

// ── fake SMTP ────────────────────────────────────────────────────────────────────────────
function decodePart(headers, body) {
  const enc = /content-transfer-encoding:\s*(\S+)/i.exec(headers)?.[1]?.toLowerCase()
  if (enc === 'quoted-printable') {
    const bytes = body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    return Buffer.from(bytes, 'latin1').toString('utf8') // QP escapes are UTF-8 bytes
  }
  if (enc === 'base64') return Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8')
  return body
}
/** Headers + every MIME part's decoded text, so assertions can match plain strings. */
function decodeMessage(raw) {
  const [head, ...rest] = raw.split(/\r?\n\r?\n/)
  const body = rest.join('\n\n')
  const boundary = /boundary="?([^"\r\n;]+)"?/i.exec(head)?.[1]
  if (!boundary) return `${head}\n\n${decodePart(head, body)}`
  const parts = body.split(`--${boundary}`).slice(1).filter(p => !p.startsWith('--'))
  return `${head}\n\n` + parts.map((p) => {
    const [ph, ...pb] = p.replace(/^\r?\n/, '').split(/\r?\n\r?\n/)
    return decodePart(ph, pb.join('\n\n'))
  }).join('\n---\n')
}

async function startSmtp() {
  const s = { messages: [], rejectRcpt: false, quota: false }
  s.server = net.createServer((sock) => {
    sock.write('220 fake ESMTP\r\n')
    let data = false, buf = '', cur = null
    sock.on('data', (d) => {
      buf += d.toString('utf8')
      let i
      while ((i = buf.indexOf('\r\n')) !== -1) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2)
        if (data) {
          if (line === '.') { data = false; cur.raw = cur.lines.join('\r\n'); delete cur.lines; s.messages.push(cur); sock.write('250 queued\r\n') }
          else cur.lines.push(line.startsWith('..') ? line.slice(1) : line)
          continue
        }
        if (/^EHLO/i.test(line)) sock.write('250-fake\r\n250 AUTH PLAIN LOGIN\r\n')
        else if (/^AUTH PLAIN/i.test(line)) sock.write('235 ok\r\n')
        else if (/^MAIL FROM/i.test(line)) { cur = { to: null, lines: [] }; sock.write('250 ok\r\n') }
        else if (/^RCPT TO/i.test(line)) {
          if (s.quota) sock.write('550-5.4.5 Daily user sending quota exceeded.\r\n550 5.4.5 Learn more\r\n')
          else if (s.rejectRcpt) sock.write('550 no such user\r\n')
          else { cur.to = /<([^>]+)>/.exec(line)[1]; sock.write('250 ok\r\n') }
        } else if (/^DATA/i.test(line)) { data = true; sock.write('354 go\r\n') }
        else if (/^QUIT/i.test(line)) { sock.write('221 bye\r\n'); sock.end() }
        else sock.write('250 ok\r\n')
      }
    })
    sock.on('error', () => {})
  })
  await new Promise(r => s.server.listen(0, '127.0.0.1', r))
  s.port = s.server.address().port
  s.reset = () => { s.messages.length = 0; s.rejectRcpt = false; s.quota = false }
  s.sentTo = () => s.messages.map(m => m.to).sort()
  s.forUser = u => s.messages.find(m => m.to === u.email)
  s.text = u => decodeMessage(s.forUser(u).raw)
  return s
}

// ── fixtures ─────────────────────────────────────────────────────────────────────────────
const tag = () => randomUUID().slice(0, 8)
const mkPlayer = (over = {}) => {
  const t = tag()
  return prisma.user.create({ data: { discordId: `d-${t}-${randomUUID()}`, username: `P${t}`, email: `${t}@test.invalid`, ...over } })
}
let REWARDS, PACK
const rewards = () => ({ points: 250, ctoons: [], packs: [{ packId: PACK.id, quantity: 1 }], backgrounds: [] })

async function enable(type, { delayValue, enabledAt, codeValidDays = 30, rw = rewards() } = {}) {
  // `saveCampaign` stamps enabledAt with the `now` it is given — pass the moment it was "switched on".
  await M.getCampaigns(prisma)
  await prisma.emailCampaign.update({ where: { type }, data: { enabled: false } })
  await M.saveCampaign(prisma, type, { enabled: true, delayValue, codeValidDays, rewards: rw }, enabledAt ?? new Date())
}
const runAll = opts => M.runEmailCampaigns({ db: prisma, ...opts })

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  smtp = await startSmtp()
  Object.assign(process.env, {
    SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.port), SMTP_SECURE: 'false',
    SMTP_USER: 'bot@test.invalid', SMTP_PASS: 'abcd efgh', SMTP_FROM_NAME: 'Cartoon ReOrbit',
    DISCORD_INVITE: 'https://discord.gg/testinvite', PUBLIC_BASE_URL: 'https://site.test', EMAIL_DAILY_LIMIT: '400'
  })
  M = await import('../server/utils/emailCampaigns.js')
  ;({ redeemClaimCode } = await import('../server/utils/codeRedemption.js'))
  const h = async p => (await import(p)).default
  api = await startApi([
    { method: 'get', path: '/api/email/open/:token', handler: await h('../server/api/email/open/[token].get.js') },
    { method: 'head', path: '/api/email/open/:token', handler: await h('../server/api/email/open/[token].get.js') },
    { method: 'get', path: '/api/email/unsubscribe/:token', handler: await h('../server/api/email/unsubscribe/[token].get.js') },
    { method: 'post', path: '/api/email/unsubscribe/:token', handler: await h('../server/api/email/unsubscribe/[token].post.js') },
    { method: 'get', path: '/api/admin/email-campaigns', handler: await h('../server/api/admin/email-campaigns/index.get.js') },
    { method: 'get', path: '/api/admin/email-campaigns/stats', handler: await h('../server/api/admin/email-campaigns/stats.get.js') },
    { method: 'put', path: '/api/admin/email-campaigns/:type', handler: await h('../server/api/admin/email-campaigns/[type].put.js') },
    { method: 'post', path: '/api/admin/email-campaigns/:type/test', handler: await h('../server/api/admin/email-campaigns/[type]/test.post.js') },
    { method: 'get', path: '/api/admin/email-campaigns/queue', handler: await h('../server/api/admin/email-campaigns/queue.get.js') },
    { method: 'get', path: '/api/admin/email-campaigns/users', handler: await h('../server/api/admin/email-campaigns/users.get.js') }
  ])
  await prisma.globalGameConfig.upsert({ where: { id: 'singleton' }, create: { id: 'singleton', logoPath: '/images/global/logo-test.png' }, update: { logoPath: '/images/global/logo-test.png' } })
})

after(async () => {
  await api?.close()
  await new Promise(r => smtp?.server.close(r))
})

beforeEach(async () => {
  if (skipUnlessDb) return
  // Every test starts from a clean slate: nobody left over from another test is emailable, and the
  // sent-email history (which the daily limit and "already emailed" rules read) is empty.
  await prisma.user.updateMany({ data: { emailOptOut: true } })
  await prisma.automatedEmail.deleteMany()
  await prisma.emailCampaign.deleteMany()
  smtp.reset()
  process.env.SMTP_PORT = String(smtp.port)
  process.env.EMAIL_DAILY_LIMIT = '400'
  PACK = await mkBarePack(prisma)
})

// ── WELCOME ──────────────────────────────────────────────────────────────────────────────
run('welcome: emails only players whose send time is after switch-on and who may be emailed, each with their own one-off code', async () => {
  const admin = await mkPlayer()
  const due = await mkPlayer({ createdAt: ago(2 * HOUR) })
  const suspendedPast = await mkPlayer({ createdAt: ago(2 * HOUR), suspendedUntil: ago(HOUR) })
  // Not due / not allowed:
  await mkPlayer({ createdAt: ago(30 * 60_000) })                                   // not yet 1h
  await mkPlayer({ createdAt: ago(10 * HOUR) })                                     // joined well before switch-on
  await mkPlayer({ createdAt: ago(2 * HOUR), banned: true })
  await mkPlayer({ createdAt: ago(2 * HOUR), suspendedUntil: new Date(Date.now() + DAY) })
  await mkPlayer({ createdAt: ago(2 * HOUR), active: false })
  await mkPlayer({ createdAt: ago(2 * HOUR), email: null })
  const flagged = await mkPlayer({ createdAt: ago(2 * HOUR) })
  await prisma.handicapRedeemer.create({ data: { userId: flagged.id, flaggedById: admin.id } })

  await enable('WELCOME', { delayValue: 1, enabledAt: ago(3 * HOUR) })
  // Opted-out is applied by beforeEach to everyone created earlier; the players above are new.
  const res = await runAll()
  assert.equal(res.sent, 2)
  assert.deepEqual(smtp.sentTo(), [due.email, suspendedPast.email].sort())

  const rows = await prisma.automatedEmail.findMany({ include: { code: { include: { rewards: { include: { packs: true } } } } } })
  assert.equal(rows.length, 2)
  assert.equal(new Set(rows.map(r => r.codeText)).size, 2, 'every player gets a different code')
  for (const r of rows) {
    assert.equal(r.type, 'WELCOME')
    assert.match(r.codeText, /^WELCOME-[A-Z2-9]{8}$/)
    assert.ok(r.sentAt && r.attempts === 1)
    assert.equal(r.code.maxClaims, 1)
    assert.equal(r.code.showInFrontend, false)
    assert.ok(Math.abs(r.code.expiresAt - (Date.now() + 30 * DAY)) < 60_000)
    assert.equal(r.code.rewards.length, 1)
    assert.equal(r.code.rewards[0].points, 250)
    assert.deepEqual(r.code.rewards[0].packs.map(p => [p.packId, p.quantity]), [[PACK.id, 1]])
  }

  const row = rows.find(r => r.userId === due.id)
  const text = smtp.text(due)
  assert.match(text, /Subject: Welcome to Cartoon ReOrbit!/)
  assert.ok(text.includes(row.codeText), 'the code is in the email')
  assert.ok(text.includes(`https://site.test/api/email/open/${row.token}`), 'tracked Redeem link')
  assert.ok(text.includes(`https://site.test/api/email/open/${row.token}?go=discord`), 'tracked Join Discord link (secondary CTA)')
  assert.ok(text.includes(`https://site.test/api/email/unsubscribe/${row.token}`))
  assert.ok(text.includes('https://site.test/images/global/logo-test.png'), "the admin's logo is at the top")
  assert.match(text, /List-Unsubscribe:\s*<https:\/\/site\.test\/api\/email\/unsubscribe\//)
  assert.match(text, /250 points · 1 pack/)

  // A second pass finds nobody new.
  smtp.reset()
  assert.equal((await runAll()).sent, 0)
  assert.equal(smtp.messages.length, 0)
  assert.equal(await prisma.automatedEmail.count(), 2)
})

run('nothing is sent or minted while the campaign is off, before SMTP is configured, or with no rewards', async () => {
  await mkPlayer({ createdAt: ago(2 * HOUR) })
  const cfg = await M.getCampaigns(prisma)
  assert.equal(cfg.WELCOME.enabled, false)
  assert.deepEqual(await runAll(), { skipped: 'no email is switched on' })

  await enable('WELCOME', { delayValue: 1, enabledAt: ago(3 * HOUR) })
  const codesBefore = await prisma.claimCode.count()
  const pass = process.env.SMTP_PASS
  delete process.env.SMTP_PASS
  assert.deepEqual(await runAll(), { skipped: 'SMTP not configured' })
  process.env.SMTP_PASS = pass
  assert.equal(await prisma.automatedEmail.count(), 0)
  assert.equal(await prisma.claimCode.count(), codesBefore, 'no code minted for an email that could not be sent')
})

run('a generated code redeems for real, and the stats go Sent -> Opened -> Redeemed', async () => {
  const p = await mkPlayer({ createdAt: ago(2 * HOUR) })
  await enable('WELCOME', { delayValue: 1, enabledAt: ago(3 * HOUR) })
  await runAll()
  const row = await prisma.automatedEmail.findFirst({ where: { userId: p.id } })

  let stats = await M.getEmailStats(prisma)
  assert.deepEqual([stats.total.sent, stats.total.opened, stats.total.redeemed], [1, 0, 0])
  assert.equal((await M.getRecentEmails(prisma))[0].status, 'Sent')

  const r = await fetch(`${api.base}/api/email/open/${row.token}`, { redirect: 'manual', headers: { cookie: `testUser=${p.id}` } })
  assert.equal(r.status, 302)
  assert.equal(r.headers.get('location'), `/redeem?code=${encodeURIComponent(row.codeText)}`)
  stats = await M.getEmailStats(prisma)
  assert.deepEqual([stats.total.sent, stats.total.opened, stats.total.redeemed], [1, 1, 0])
  assert.equal((await M.getRecentEmails(prisma))[0].status, 'Opened')

  const result = await redeemClaimCode(p.id, row.codeText)
  assert.equal(result.points, 250)
  assert.equal(result.packs.length, 1)
  assert.equal((await prisma.userPoints.findUnique({ where: { userId: p.id } })).points, 250)

  stats = await M.getEmailStats(prisma)
  assert.deepEqual([stats.byType.WELCOME.sent, stats.byType.WELCOME.opened, stats.byType.WELCOME.redeemed], [1, 1, 1])
  assert.equal(stats.byType.DISCORD_REMINDER.sent, 0)
  assert.equal((await M.getRecentEmails(prisma))[0].status, 'Redeemed')

  // One-off: nobody else can use it.
  const other = await mkUser(prisma)
  await assert.rejects(() => redeemClaimCode(other.id, row.codeText), /fully redeemed/i)
})

// ── Tracked links + unsubscribe ──────────────────────────────────────────────────────────
run('tracked links: logged-out players go through Discord login and come back to /redeem; Discord button is counted; HEAD is not an open', async () => {
  const p = await mkPlayer({ createdAt: ago(2 * HOUR) })
  await enable('WELCOME', { delayValue: 1, enabledAt: ago(3 * HOUR) })
  await runAll()
  const row = await prisma.automatedEmail.findFirst({ where: { userId: p.id } })
  const get = (path, init = {}) => fetch(api.base + path, { redirect: 'manual', ...init })

  const head = await get(`/api/email/open/${row.token}`, { method: 'HEAD' })
  assert.equal(head.status, 302)
  assert.equal((await prisma.automatedEmail.findUnique({ where: { id: row.id } })).openedAt, null, 'HEAD is not an open')

  const out = await get(`/api/email/open/${row.token}`)
  assert.equal(out.status, 302)
  assert.equal(out.headers.get('location'), '/api/auth/discord')
  assert.match(out.headers.getSetCookie().join(';'), new RegExp(`post_login_redirect=${encodeURIComponent(`/redeem?code=${encodeURIComponent(row.codeText)}`)}`))
  const opened = (await prisma.automatedEmail.findUnique({ where: { id: row.id } }))
  assert.ok(opened.openedAt)
  assert.equal(opened.discordClickedAt, null)

  const disc = await get(`/api/email/open/${row.token}?go=discord`)
  assert.equal(disc.status, 302)
  assert.equal(disc.headers.get('location'), 'https://discord.gg/testinvite')
  assert.ok((await prisma.automatedEmail.findUnique({ where: { id: row.id } })).discordClickedAt)

  const bogus = await get(`/api/email/open/${'0'.repeat(48)}`, { headers: { cookie: `testUser=${p.id}` } })
  assert.equal(bogus.headers.get('location'), '/redeem')
  const junk = await get('/api/email/open/not-a-token', { headers: { cookie: `testUser=${p.id}` } })
  assert.equal(junk.headers.get('location'), '/redeem')

  const stats = await M.getEmailStats(prisma)
  assert.equal(stats.byType.WELCOME.discordClicks, 1)
})

run('unsubscribe: GET only asks; POST opts the player out of every campaign', async () => {
  const p = await mkPlayer({ createdAt: ago(2 * HOUR) })
  await enable('WELCOME', { delayValue: 1, enabledAt: ago(3 * HOUR) })
  await runAll()
  const row = await prisma.automatedEmail.findFirst({ where: { userId: p.id } })

  const page = await fetch(`${api.base}/api/email/unsubscribe/${row.token}`)
  assert.equal(page.status, 200)
  assert.match(await page.text(), /<form method="POST"/)
  assert.equal((await prisma.user.findUnique({ where: { id: p.id } })).emailOptOut, false, 'scanners following the link must not opt anyone out')

  const post = await fetch(`${api.base}/api/email/unsubscribe/${row.token}`, { method: 'POST' })
  assert.equal(post.status, 200)
  assert.equal((await prisma.user.findUnique({ where: { id: p.id } })).emailOptOut, true)
  assert.equal((await fetch(`${api.base}/api/email/unsubscribe/${'1'.repeat(48)}`, { method: 'POST' })).status, 404)

  // Opted-out players are never due, whatever the campaign.
  await enable('WINBACK', { delayValue: 30 })
  await prisma.user.update({ where: { id: p.id }, data: { lastActivity: ago(60 * DAY) } })
  smtp.reset()
  await runAll()
  assert.equal(smtp.messages.length, 0)
})

// ── DISCORD_REMINDER ─────────────────────────────────────────────────────────────────────
run('discord reminder: only players still outside the server, Y days after joining, with join-first copy', async () => {
  const lurker = await mkPlayer({ createdAt: ago(4 * DAY), inGuild: false })
  await mkPlayer({ createdAt: ago(4 * DAY), inGuild: true })      // joined the server
  await mkPlayer({ createdAt: ago(1 * DAY), inGuild: false })     // too soon
  await mkPlayer({ createdAt: ago(20 * DAY), inGuild: false })    // joined before switch-on
  await enable('DISCORD_REMINDER', { delayValue: 3, enabledAt: ago(10 * DAY) })

  const res = await runAll()
  assert.equal(res.byType.DISCORD_REMINDER.sent, 1)
  assert.deepEqual(smtp.sentTo(), [lurker.email])
  const row = await prisma.automatedEmail.findFirst({ where: { userId: lurker.id } })
  assert.equal(row.type, 'DISCORD_REMINDER')
  assert.match(row.codeText, /^DISCORD-/)
  const text = smtp.text(lurker)
  assert.match(text, /Step 1 - Join the Discord server: https:\/\/site\.test\/api\/email\/open\/[a-f0-9]{48}\?go=discord/)
  assert.match(text, /Step 2 - Redeem your code: https:\/\/site\.test\/api\/email\/open\//)

  // Once they are in the server, the stats show it.
  await prisma.user.update({ where: { id: lurker.id }, data: { inGuild: true } })
  const stats = await M.getEmailStats(prisma)
  assert.equal(stats.byType.DISCORD_REMINDER.inDiscord, 1)
})

// ── WINBACK ──────────────────────────────────────────────────────────────────────────────
run('come-back: inactive in-server players, most recently active first, once per stretch of inactivity', async () => {
  const a = await mkPlayer({ createdAt: ago(200 * DAY), lastActivity: ago(31 * DAY) })
  const b = await mkPlayer({ createdAt: ago(200 * DAY), lastActivity: ago(90 * DAY) })
  const e = await mkPlayer({ createdAt: ago(40 * DAY) })                       // never active: falls back to createdAt
  await mkPlayer({ createdAt: ago(200 * DAY), lastActivity: ago(5 * DAY) })    // active
  await mkPlayer({ createdAt: ago(200 * DAY), lastActivity: ago(60 * DAY), inGuild: false }) // not in the server
  await enable('WINBACK', { delayValue: 30 })

  // Throttled to one: the most recently active of the lapsed players goes first.
  process.env.EMAIL_DAILY_LIMIT = '1'
  await runAll()
  assert.deepEqual(smtp.sentTo(), [a.email])
  assert.match(smtp.text(a), /Subject: We miss you at Cartoon ReOrbit!/)
  assert.ok(!smtp.text(a).includes('go=discord'), 'no Discord CTA in the come-back email')
  assert.match((await prisma.automatedEmail.findFirst({ where: { userId: a.id } })).codeText, /^COMEBACK-/)

  process.env.EMAIL_DAILY_LIMIT = '400'
  smtp.reset()
  await runAll()
  assert.deepEqual(smtp.sentTo(), [b.email, e.email].sort(), 'a is not emailed twice for the same stretch of inactivity')

  // 40 days on, a/b/e are still inactive — the same stretch, so none of them is emailed again.
  // (The player who was active 5 days ago has lapsed by then, and rightly is.)
  smtp.reset()
  const later = new Date(Date.now() + 40 * DAY)
  await runAll({ now: later })
  assert.ok(!smtp.sentTo().some(to => [a, b, e].some(u => u.email === to)))
  assert.equal(smtp.messages.length, 1)

  // a comes back, then lapses again: a new stretch, so a new email.
  await prisma.user.update({ where: { id: a.id }, data: { lastActivity: new Date(Date.now() + 5 * DAY) } })
  smtp.reset()
  await runAll({ now: later })
  assert.deepEqual(smtp.sentTo(), [a.email])
  assert.equal(await prisma.automatedEmail.count({ where: { userId: a.id } }), 2)
})

// ── limits, failures, retries ────────────────────────────────────────────────────────────
run('the rolling 24h limit caps how many are sent', async () => {
  for (let i = 0; i < 3; i++) await mkPlayer({ createdAt: ago(2 * HOUR) })
  await enable('WELCOME', { delayValue: 1, enabledAt: ago(3 * HOUR) })
  process.env.EMAIL_DAILY_LIMIT = '2'
  assert.equal((await runAll()).sent, 2)
  assert.deepEqual(await runAll(), { skipped: 'daily email limit reached' })
  assert.equal(smtp.messages.length, 2)
  // Tomorrow the third goes out.
  assert.equal((await runAll({ now: new Date(Date.now() + 25 * HOUR) })).sent, 1)
})

run('a rejected send is retried an hour later with the same code, and gives up after 3 attempts', async () => {
  const p = await mkPlayer({ createdAt: ago(2 * HOUR) })
  await enable('WELCOME', { delayValue: 1, enabledAt: ago(3 * HOUR) })

  smtp.rejectRcpt = true
  const first = await runAll()
  assert.equal(first.failed, 1)
  let row = await prisma.automatedEmail.findFirst({ where: { userId: p.id } })
  assert.equal(row.sentAt, null); assert.equal(row.attempts, 1); assert.ok(row.failedAt); assert.match(row.failureReason, /550|no such user/i)
  assert.equal((await M.getRecentEmails(prisma))[0].status, 'Pending')

  // Not retried straight away…
  await runAll({ now: new Date(Date.now() + 30 * 60_000) })
  assert.equal((await prisma.automatedEmail.findUnique({ where: { id: row.id } })).attempts, 1)

  // …but an hour on, with SMTP healthy again, it goes out using the SAME code (no second code minted).
  smtp.rejectRcpt = false
  const codeBefore = row.codeText
  assert.equal((await runAll({ now: new Date(Date.now() + 61 * 60_000) })).sent, 1)
  row = await prisma.automatedEmail.findUnique({ where: { id: row.id } })
  assert.ok(row.sentAt); assert.equal(row.attempts, 2); assert.equal(row.codeText, codeBefore)
  assert.equal(await prisma.claimCode.count({ where: { code: { startsWith: 'WELCOME-' }, claims: { none: {} } } }) >= 1, true)
  assert.equal(await prisma.automatedEmail.count({ where: { userId: p.id } }), 1)

  // A different player whose address always bounces is abandoned after 3 attempts.
  const bad = await mkPlayer({ createdAt: ago(2 * HOUR) })
  smtp.rejectRcpt = true
  const base = Date.now()
  for (let i = 0; i < 4; i++) await runAll({ now: new Date(base + (i * 2 + 5) * HOUR) })
  const badRow = await prisma.automatedEmail.findFirst({ where: { userId: bad.id } })
  assert.equal(badRow.attempts, 3)
  assert.equal((await M.getRecentEmails(prisma, { limit: 5 })).find(r => r.id === badRow.id).status, 'Failed')
  assert.equal((await M.getEmailStats(prisma)).total.failed, 1)
})

run('if SMTP itself is down the run stops and players are not penalised', async () => {
  const p = await mkPlayer({ createdAt: ago(2 * HOUR) })
  await mkPlayer({ createdAt: ago(2 * HOUR) })
  await enable('WELCOME', { delayValue: 1, enabledAt: ago(3 * HOUR) })
  process.env.SMTP_PORT = '1' // nothing listens here
  const res = await runAll()
  assert.equal(res.aborted, 'SMTP unavailable')
  assert.equal(await prisma.automatedEmail.count({ where: { attempts: { gt: 0 } } }), 0, 'no player used up an attempt')

  process.env.SMTP_PORT = String(smtp.port)
  const later = await runAll({ now: new Date(Date.now() + 2 * HOUR) })
  assert.equal(later.sent, 2)
  assert.ok((await prisma.automatedEmail.findFirst({ where: { userId: p.id } })).sentAt)
})

run("if Gmail's own daily quota is hit the run pauses, nobody is penalised, and everyone goes out once it clears", async () => {
  const ps = [await mkPlayer({ createdAt: ago(2 * HOUR) }), await mkPlayer({ createdAt: ago(2 * HOUR) }), await mkPlayer({ createdAt: ago(2 * HOUR) })]
  await enable('WELCOME', { delayValue: 1, enabledAt: ago(3 * HOUR) })
  const codesBefore = await prisma.claimCode.count()
  smtp.quota = true
  const first = await runAll()
  assert.equal(first.aborted, 'SMTP unavailable')
  assert.equal(await prisma.automatedEmail.count({ where: { attempts: { gt: 0 } } }), 0, 'no player used up an attempt')
  assert.equal(await prisma.automatedEmail.count(), 1, 'only the email that hit the quota was queued')

  // Runs every few minutes while the quota is still exhausted queue nothing more.
  for (let i = 1; i <= 3; i++) await runAll({ now: new Date(Date.now() + i * 5 * 60 * 1000) })
  assert.equal(await prisma.automatedEmail.count(), 1, 'no extra codes or rows while paused')
  assert.equal(await prisma.claimCode.count() - codesBefore, 1, 'and only one code was minted')

  // Still out of quota an hour later: the one waiting email is retried, fails again, still no penalty.
  const retry = await runAll({ now: new Date(Date.now() + 70 * 60 * 1000) })
  assert.equal(retry.aborted, 'SMTP unavailable')
  assert.equal(await prisma.automatedEmail.count({ where: { attempts: { gt: 0 } } }), 0)

  // Quota back: the waiting email and the other players all go out.
  smtp.quota = false
  const later = await runAll({ now: new Date(Date.now() + 3 * HOUR) })
  assert.equal(later.sent, 3)
  assert.deepEqual(smtp.sentTo(), ps.map(p => p.email).sort())
  assert.equal(await prisma.automatedEmail.count({ where: { sentAt: null } }), 0)
})

run('the held queue shows who is waiting, retrying or failed, and why the run is paused or capped', async () => {
  const admin = await mkPlayer({ isAdmin: true })
  const queueOf = async () => (await api.call('get', '/api/admin/email-campaigns/queue', { userId: admin.id })).body

  // Nothing switched on.
  assert.equal((await queueOf()).state.kind, 'idle')
  assert.equal((await api.call('get', '/api/admin/email-campaigns/queue', { userId: (await mkPlayer()).id })).status, 403)

  // Daily limit: two sent, three still waiting, with the time sending resumes.
  const names = []
  for (let i = 0; i < 5; i++) names.push((await mkPlayer({ createdAt: ago((3 + i) * HOUR) })).username)
  await enable('WELCOME', { delayValue: 1, enabledAt: ago(10 * HOUR) })
  process.env.EMAIL_DAILY_LIMIT = '2'
  assert.equal((await runAll()).sent, 2)
  let q = await queueOf()
  assert.equal(q.state.kind, 'limit')
  assert.ok(q.state.resumesAt)
  assert.equal(q.waiting.WELCOME, 3)
  assert.equal(q.counts.waiting, 3)
  assert.equal(q.items.filter(i => i.status === 'Waiting').length, 3)
  assert.match(q.items[0].detail, /daily limit/i)
  assert.ok(q.items.every(i => names.includes(i.username)))

  // Missing rewards: the waiting players are listed as Held, with the reason.
  process.env.EMAIL_DAILY_LIMIT = '400'
  await prisma.emailCampaign.update({ where: { type: 'WELCOME' }, data: { rewards: {} } })
  q = await queueOf()
  assert.ok(q.items.length >= 3 && q.items.every(i => i.status === 'Held'))
  assert.match(q.items[0].detail, /No rewards/)
  await prisma.emailCampaign.update({ where: { type: 'WELCOME' }, data: { rewards: rewards() } })

  // A rejected address is "Retrying" with its next attempt time, then "Failed" once it gives up.
  smtp.rejectRcpt = true
  await runAll({ now: new Date(Date.now() + 25 * HOUR) })
  q = await queueOf()
  const retrying = q.items.find(i => i.status === 'Retrying')
  assert.ok(retrying, 'a bounced email is shown as retrying')
  assert.equal(retrying.attempts, 1)
  assert.ok(retrying.nextAttemptAt)
  assert.match(retrying.detail, /550|no such user/i)
  const base = Date.now()
  for (let i = 0; i < 6; i++) await runAll({ now: new Date(base + (i * 2 + 30) * HOUR) })
  q = await queueOf()
  assert.ok(q.counts.failed >= 1)
  assert.match(q.items.find(i => i.status === 'Failed').detail, /Gave up after 3 attempts/)
  smtp.rejectRcpt = false

  // Gmail quota: the run is paused and the page says why.
  await prisma.automatedEmail.deleteMany()
  await prisma.user.updateMany({ data: { createdAt: ago(5 * HOUR) } })
  smtp.quota = true
  await runAll()
  q = await queueOf()
  assert.equal(q.state.kind, 'paused')
  assert.match(q.state.reason, /quota/i)
  assert.ok(q.state.resumesAt)
  assert.ok(q.items.some(i => i.status === 'Retrying'))
  assert.ok(q.items.some(i => /paused/i.test(i.detail)), 'waiting players are marked as paused')
})

run('a player who gets banned between claiming a slot and the retry is never emailed', async () => {
  const p = await mkPlayer({ createdAt: ago(2 * HOUR) })
  await enable('WELCOME', { delayValue: 1, enabledAt: ago(3 * HOUR) })
  smtp.rejectRcpt = true
  await runAll()
  smtp.rejectRcpt = false
  await prisma.user.update({ where: { id: p.id }, data: { banned: true } })
  smtp.reset()
  await runAll({ now: new Date(Date.now() + 2 * HOUR) })
  assert.equal(smtp.messages.length, 0)
  const row = await prisma.automatedEmail.findFirst({ where: { userId: p.id } })
  assert.equal(row.sentAt, null)
  assert.equal(row.failureReason, 'No longer eligible')
})

run('the Discord reminder is held (not sent without a way to join) when DISCORD_INVITE is missing', async () => {
  await mkPlayer({ createdAt: ago(4 * DAY), inGuild: false })
  await enable('DISCORD_REMINDER', { delayValue: 3, enabledAt: ago(10 * DAY) })
  const invite = process.env.DISCORD_INVITE
  delete process.env.DISCORD_INVITE
  const res = await runAll()
  process.env.DISCORD_INVITE = invite
  assert.equal(res.byType.DISCORD_REMINDER.error, 'DISCORD_INVITE is not set')
  assert.equal(smtp.messages.length, 0)
  assert.equal(await prisma.automatedEmail.count(), 0)
  assert.equal((await runAll()).byType.DISCORD_REMINDER.sent, 1, 'goes out once the invite is configured')
})

run('rewards that no longer exist pause the campaign instead of sending a broken code', async () => {
  await mkPlayer({ createdAt: ago(2 * HOUR) })
  await enable('WELCOME', { delayValue: 1, enabledAt: ago(3 * HOUR) })
  const codesBefore = await prisma.claimCode.count()
  await prisma.pack.delete({ where: { id: PACK.id } })
  const res = await runAll()
  assert.match(res.byType.WELCOME.error, /pack/i)
  assert.equal(smtp.messages.length, 0)
  assert.equal(await prisma.automatedEmail.count(), 0)
  assert.equal(await prisma.claimCode.count(), codesBefore)
})

run('switching a campaign on stamps enabledAt once; later saves keep it', async () => {
  const t0 = new Date('2026-12-01T10:00:00Z')
  await M.getCampaigns(prisma)
  const on = await M.saveCampaign(prisma, 'WELCOME', { enabled: true, delayValue: 1, codeValidDays: 30, rewards: rewards() }, t0)
  assert.equal(on.after.enabledAt.toISOString(), t0.toISOString())
  const again = await M.saveCampaign(prisma, 'WELCOME', { enabled: true, delayValue: 2, codeValidDays: 30, rewards: rewards() }, new Date('2026-12-05T00:00:00Z'))
  assert.equal(again.after.enabledAt.toISOString(), t0.toISOString())
  assert.equal(again.after.delayValue, 2)
})

// ── Admin API ────────────────────────────────────────────────────────────────────────────
run('admin API: settings, validation, a harmless test send, and stats — admins only', async () => {
  const admin = await mkPlayer({ isAdmin: true })
  const nobody = await mkPlayer()

  assert.equal((await api.call('get', '/api/admin/email-campaigns', { userId: nobody.id })).status, 403)
  assert.equal((await api.call('get', '/api/admin/email-campaigns')).status, 401)

  const idx = await api.call('get', '/api/admin/email-campaigns', { userId: admin.id })
  assert.equal(idx.status, 200)
  assert.equal(idx.body.smtp.configured, true)
  assert.deepEqual(idx.body.campaigns.map(c => c.type), ['WELCOME', 'DISCORD_REMINDER', 'WINBACK'])
  assert.equal(idx.body.campaigns.every(c => c.enabled === false), true)

  const bad = await api.call('put', '/api/admin/email-campaigns/WELCOME', { userId: admin.id, body: { enabled: true, delayValue: 1, codeValidDays: 30, rewards: {} } })
  assert.equal(bad.status, 400)
  assert.match(bad.body.statusMessage, /at least one reward/i)
  assert.equal((await api.call('put', '/api/admin/email-campaigns/WELCOME', { userId: admin.id, body: { enabled: false, delayValue: 99999, codeValidDays: 30, rewards: rewards() } })).status, 400)
  assert.equal((await api.call('put', '/api/admin/email-campaigns/NOPE', { userId: admin.id, body: {} })).status, 404)
  assert.equal((await api.call('put', '/api/admin/email-campaigns/WELCOME', { userId: admin.id, body: { enabled: false, delayValue: 1, codeValidDays: 30, rewards: { points: 5, packs: [{ packId: randomUUID(), quantity: 1 }] } } })).status, 400, 'unknown pack')
  assert.equal((await api.call('put', '/api/admin/email-campaigns/WELCOME', { userId: nobody.id, body: {} })).status, 403)

  const ok = await api.call('put', '/api/admin/email-campaigns/DISCORD_REMINDER', { userId: admin.id, body: { enabled: true, delayValue: 5, codeValidDays: 14, rewards: rewards() } })
  assert.equal(ok.status, 200)
  const after = (await api.call('get', '/api/admin/email-campaigns', { userId: admin.id })).body.campaigns.find(c => c.type === 'DISCORD_REMINDER')
  assert.deepEqual([after.enabled, after.delayValue, after.codeValidDays, after.rewards.points], [true, 5, 14, 250])
  assert.ok(after.enabledAt)
  assert.ok(await prisma.adminChangeLog.findFirst({ where: { userId: admin.id, area: 'Admin:EmailCampaign', key: 'DISCORD_REMINDER' } }))

  // A test send goes to the admin only, mints nothing, and leaves the stats untouched.
  smtp.reset()
  const t = await api.call('post', '/api/admin/email-campaigns/WINBACK/test', { userId: admin.id })
  assert.equal(t.status, 200)
  assert.deepEqual(smtp.sentTo(), [admin.email])
  assert.match(decodeMessage(smtp.messages[0].raw), /Subject: \[TEST\] We miss you/)
  assert.equal(await prisma.automatedEmail.count(), 0)
  const noEmail = await mkPlayer({ isAdmin: true, email: null })
  assert.equal((await api.call('post', '/api/admin/email-campaigns/WINBACK/test', { userId: noEmail.id })).status, 400)

  const st = await api.call('get', '/api/admin/email-campaigns/stats?type=WELCOME', { userId: admin.id })
  assert.equal(st.status, 200)
  assert.deepEqual(st.body.total, { sent: 0, opened: 0, redeemed: 0, discordClicks: 0, inDiscord: 0, failed: 0, pending: 0 })
  assert.deepEqual(st.body.recent, [])
})

run('admin test-send to a chosen player: goes to them with their name, never to blocked accounts, mints nothing', async () => {
  const admin = await mkPlayer({ isAdmin: true })
  const tname = `TargetTina${randomUUID().slice(0, 6)}`
  const target = await mkPlayer({ username: tname })
  const call = (body, userId = admin.id) => api.call('post', '/api/admin/email-campaigns/WELCOME/test', { userId, body })

  smtp.reset()
  const ok = await call({ targetUserId: target.id })
  assert.equal(ok.status, 200)
  assert.deepEqual(smtp.sentTo(), [target.email])
  assert.ok(decodeMessage(smtp.messages[0].raw).includes(tname))
  assert.equal(await prisma.automatedEmail.count(), 0)

  smtp.reset()
  const blocked = {
    banned: await mkPlayer({ banned: true }),
    deactivated: await mkPlayer({ active: false }),
    suspended: await mkPlayer({ suspendedUntil: new Date(Date.now() + DAY) }),
    optedOut: await mkPlayer({ emailOptOut: true }),
    noEmail: await mkPlayer({ email: null })
  }
  for (const [k, u] of Object.entries(blocked)) {
    assert.equal((await call({ targetUserId: u.id })).status, 400, k)
  }
  assert.equal((await call({ targetUserId: 'nope' })).status, 404)
  assert.equal(smtp.messages.length, 0, 'nothing sent to a blocked account')

  // Search: usernames only, with the reason a player can't be tested.
  const found = await api.call('get', `/api/admin/email-campaigns/users?q=${tname}`, { userId: admin.id })
  assert.equal(found.status, 200)
  assert.deepEqual(found.body.items.map(i => ({ u: i.username, b: i.blockedReason })), [{ u: tname, b: null }])
  assert.ok(!JSON.stringify(found.body).includes(target.email), 'never exposes the address')
  const ban = await api.call('get', `/api/admin/email-campaigns/users?q=${blocked.banned.username}`, { userId: admin.id })
  assert.match(ban.body.items[0].blockedReason, /banned/)
  const plain = await mkPlayer()
  assert.equal((await api.call('get', '/api/admin/email-campaigns/users?q=x', { userId: plain.id })).status, 403)
})

run('the "due now" preview counts without sending anything', async () => {
  await mkPlayer({ createdAt: ago(5 * DAY), inGuild: false })
  await mkPlayer({ createdAt: ago(5 * DAY), inGuild: false })
  const campaigns = await M.getCampaigns(prisma)
  // Switched off, so previewed as if switched on right now: nobody's send time is after "now" yet.
  assert.equal(await M.countDue(prisma, 'DISCORD_REMINDER', { ...campaigns.DISCORD_REMINDER, delayValue: 3, enabledAt: ago(10 * DAY) }), 2)
  assert.equal(smtp.messages.length, 0)
  assert.equal(await prisma.automatedEmail.count(), 0)
})
