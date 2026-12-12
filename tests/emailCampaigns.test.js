// Pure-logic tests for the automated emails (Manage Emails): campaign rules + validation, the email
// templates, the SMTP/env helpers, and the login round-trip. The database half is covered by
// tests/emailCampaigns.db.test.js.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = p => readFileSync(join(root, p), 'utf8')
const R = await import(join(root, 'server/utils/emailCampaignRules.js'))
const { buildCampaignEmail, escapeHtml } = await import(join(root, 'server/utils/emailTemplates.js'))
const { getSmtpConfig, publicBaseUrl, absoluteLogoUrl, dailyEmailLimit } = await import(join(root, 'server/utils/mailer.js'))
const { safePostLoginPath, postLoginCookieOptions } = await import(join(root, 'server/utils/postLoginRedirect.js'))

const PACK = '3b241101-e2bb-4255-8caf-4136c63b0e00'
const goodRewards = () => ({ points: 100, ctoons: [{ ctoonId: 'c1', quantity: 2 }], packs: [{ packId: PACK, quantity: 1 }], backgrounds: [{ backgroundId: 'b1' }] })
const input = (over = {}) => ({ enabled: true, delayValue: 1, codeValidDays: 30, rewards: goodRewards(), ...over })
const rejects400 = (fn, re) => assert.throws(fn, e => e.statusCode === 400 && re.test(e.statusMessage), String(re))

// ── campaigns + validation ───────────────────────────────────────────────────────────────
test('three campaigns with the units the admin asked for: hours after joining, days not in Discord, days inactive', () => {
  assert.deepEqual(R.EMAIL_CAMPAIGN_TYPES, ['WELCOME', 'DISCORD_REMINDER', 'WINBACK'])
  assert.equal(R.CAMPAIGN_META.WELCOME.delayUnit, 'hours')
  assert.equal(R.CAMPAIGN_META.DISCORD_REMINDER.delayUnit, 'days')
  assert.equal(R.CAMPAIGN_META.WINBACK.delayUnit, 'days')
  // Discord CTA on the welcome + reminder emails only.
  assert.deepEqual(R.EMAIL_CAMPAIGN_TYPES.filter(t => R.CAMPAIGN_META[t].discordCta), ['WELCOME', 'DISCORD_REMINDER'])
  for (const t of R.EMAIL_CAMPAIGN_TYPES) {
    const d = R.defaultCampaign(t)
    assert.equal(d.enabled, false, 'every campaign starts off')
    assert.ok(d.delayValue >= R.CAMPAIGN_META[t].delayMin && d.delayValue <= R.CAMPAIGN_META[t].delayMax)
  }
  // The come-back limit stays under the 240-day inactivity warning / 9-month account disabling.
  assert.ok(R.CAMPAIGN_META.WINBACK.delayMax < 270)
})

test('validateCampaignInput: bounds, whole numbers, and rewards required before a campaign can be switched on', () => {
  assert.deepEqual(R.validateCampaignInput('WELCOME', input()).delayValue, 1)
  assert.equal(R.validateCampaignInput('WELCOME', input({ delayValue: 0 })).delayValue, 0, 'welcome may be immediate')
  rejects400(() => R.validateCampaignInput('DISCORD_REMINDER', input({ delayValue: 0 })), /whole number of days from 1 to 90/)
  rejects400(() => R.validateCampaignInput('WINBACK', input({ delayValue: 3 })), /from 7 to/)
  rejects400(() => R.validateCampaignInput('WELCOME', input({ delayValue: 1.5 })), /whole number/)
  rejects400(() => R.validateCampaignInput('WELCOME', input({ delayValue: 'abc' })), /whole number/)
  rejects400(() => R.validateCampaignInput('WELCOME', input({ codeValidDays: 0 })), /Code validity/)
  rejects400(() => R.validateCampaignInput('WELCOME', input({ codeValidDays: 366 })), /Code validity/)
  assert.throws(() => R.validateCampaignInput('NOPE', input()), e => e.statusCode === 404)

  const empty = { points: 0, ctoons: [], packs: [], backgrounds: [] }
  rejects400(() => R.validateCampaignInput('WELCOME', input({ rewards: empty })), /at least one reward/i)
  // …but a switched-off campaign may be saved empty while the admin is still setting it up.
  assert.equal(R.validateCampaignInput('WELCOME', input({ enabled: false, rewards: empty })).enabled, false)
  // Only a real `true` switches it on.
  assert.equal(R.validateCampaignInput('WELCOME', input({ enabled: 'true' })).enabled, false)
})

test('normalizeRewards: same limits as a hand-made code, duplicates merged, junk dropped', () => {
  const r = R.normalizeRewards({
    points: 99.9, ctoons: [{ ctoonId: 'c1', quantity: 2 }, { ctoonId: 'c1', quantity: 5 }, { nope: 1 }],
    packs: [{ packId: PACK, quantity: 2 }, { packId: PACK, quantity: 3 }], backgrounds: [{ backgroundId: 'b1' }, { backgroundId: 'b1' }]
  })
  assert.equal(r.points, 99)
  assert.deepEqual(r.ctoons, [{ ctoonId: 'c1', quantity: 2 }])
  assert.deepEqual(r.packs, [{ packId: PACK, quantity: 5 }], 'same pack merged')
  assert.deepEqual(r.backgrounds, [{ backgroundId: 'b1' }])
  assert.deepEqual(R.normalizeRewards(null), { points: 0, ctoons: [], packs: [], backgrounds: [] })

  rejects400(() => R.normalizeRewards({ points: R.MAX_REWARD_POINTS + 1 }), /Points can be at most/)
  rejects400(() => R.normalizeRewards({ ctoons: [{ ctoonId: 'c', quantity: R.MAX_REWARD_CTOON_QTY + 1 }] }), /quantity/)
  rejects400(() => R.normalizeRewards({ packs: [{ packId: PACK, quantity: 26 }] }), /1 to 25/)
  rejects400(() => R.normalizeRewards({ packs: [{ packId: 'not-a-uuid', quantity: 1 }] }), /Invalid packId/)
})

test('summarizeRewards reads like the email line', () => {
  assert.equal(R.summarizeRewards(goodRewards()), '100 points · 2 cToons · 1 pack · 1 background')
  assert.equal(R.summarizeRewards({ points: 1, ctoons: [], packs: [{ packId: PACK, quantity: 3 }], backgrounds: [] }), '1 point · 3 packs')
  assert.equal(R.summarizeRewards({ points: 1500, ctoons: [], packs: [], backgrounds: [] }), '1,500 points')
  assert.equal(R.summarizeRewards({ points: 0, ctoons: [], packs: [], backgrounds: [] }), '')
  assert.equal(R.rewardsAreEmpty(R.emptyRewards()), true)
})

test('one-off codes: per-campaign prefix, unambiguous alphabet, effectively unique; tokens are unguessable', () => {
  const seen = new Set()
  for (let i = 0; i < 2000; i++) {
    const c = R.generateCode('WELCOME')
    assert.match(c, /^WELCOME-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/)
    seen.add(c)
  }
  assert.equal(seen.size, 2000)
  assert.match(R.generateCode('DISCORD_REMINDER'), /^DISCORD-/)
  assert.match(R.generateCode('WINBACK'), /^COMEBACK-/)
  const t = R.newEmailToken()
  assert.match(t, R.EMAIL_TOKEN_RE)
  assert.notEqual(t, R.newEmailToken())
})

test('campaignWindow: welcome/discord are due after createdAt+delay but only if that is after switch-on; winback by last activity', () => {
  const now = new Date('2026-12-12T12:00:00Z')
  const w = R.campaignWindow('WELCOME', { delayValue: 2, enabledAt: new Date('2026-12-12T09:00:00Z') }, now)
  assert.equal(w.dueBefore.toISOString(), '2026-12-12T10:00:00.000Z')
  assert.equal(w.dueAfter.toISOString(), '2026-12-12T07:00:00.000Z')
  const d = R.campaignWindow('DISCORD_REMINDER', { delayValue: 3, enabledAt: new Date('2026-12-01T00:00:00Z') }, now)
  assert.equal(d.dueBefore.toISOString(), '2026-12-09T12:00:00.000Z')
  assert.equal(d.dueAfter.toISOString(), '2026-11-28T00:00:00.000Z')
  // Never switched on: previewed as if switched on right now.
  assert.equal(R.campaignWindow('WELCOME', { delayValue: 1, enabledAt: null }, now).dueAfter.toISOString(), '2026-12-12T11:00:00.000Z')
  assert.equal(R.campaignWindow('WINBACK', { delayValue: 30 }, now).cutoff.toISOString(), '2026-11-12T12:00:00.000Z')
  assert.equal(R.codeExpiry({ codeValidDays: 30 }, now).toISOString(), '2027-01-11T12:00:00.000Z')
})

test('Gmail quota / rate-limit errors are recognised, per-recipient rejections are not', () => {
  const e = (response, message = '') => ({ response, message })
  assert.ok(R.isSendQuotaError(e('550-5.4.5 Daily user sending quota exceeded. Learn more')))
  assert.ok(R.isSendQuotaError(e('', 'Daily user sending limit exceeded')))
  assert.ok(R.isSendQuotaError(e('421 4.7.0 Try again later, closing connection.')))
  assert.ok(R.isSendQuotaError(e('550 5.7.0 Our system has detected an unusual rate of unsolicited mail')))
  assert.ok(!R.isSendQuotaError(e('550 5.1.1 The email account that you tried to reach does not exist')))
  assert.ok(!R.isSendQuotaError(e('550 no such user')))
  assert.ok(!R.isSendQuotaError(new Error('boom')))
  assert.ok(!R.isSendQuotaError(null))
})

// ── templates ────────────────────────────────────────────────────────────────────────────
const msg = (type, over = {}) => buildCampaignEmail(type, {
  username: 'AwesomeAlienAce', code: 'WELCOME-K7X2M9QD', logoUrl: 'https://x.test/images/newlogo.gif',
  redeemUrl: 'https://x.test/open/abc', discordUrl: 'https://x.test/open/abc?go=discord',
  unsubscribeUrl: 'https://x.test/unsub/abc', rewardSummary: '250 points · 1 pack', expiresAt: '2027-01-11T00:00:00Z', ...over
})

test('button labels and the plain-text version are escaped exactly once', () => {
  const w = msg('WINBACK')
  assert.ok(w.html.includes('Come Back &amp; Redeem'), 'the ampersand is escaped once in the HTML')
  assert.ok(!w.html.includes('&amp;amp;'))
  assert.ok(!/&amp;|&#39;|&quot;/.test(w.text), 'the plain-text version carries no HTML entities')
})

test('every email is mobile friendly, with the logo centred at the top, then the code and the redeem button', () => {
  for (const type of R.EMAIL_CAMPAIGN_TYPES) {
    const { html, text, subject } = msg(type)
    assert.ok(subject.length > 5)
    assert.match(html, /name="viewport"/)
    assert.match(html, /@media only screen and \(max-width: 480px\)/)
    assert.match(html, /<td align="center"[^>]*>\s*<img src="https:\/\/x\.test\/images\/newlogo\.gif"/)
    assert.ok(html.indexOf('newlogo.gif') < html.indexOf('WELCOME-K7X2M9QD'), 'logo comes before the code')
    assert.ok(html.includes('href="https://x.test/open/abc"'))
    assert.ok(html.includes('250 points · 1 pack') && html.includes('January 11, 2027'))
    assert.ok(html.includes('href="https://x.test/unsub/abc"'))
    for (const s of ['WELCOME-K7X2M9QD', 'https://x.test/open/abc', '250 points', 'https://x.test/unsub/abc']) assert.ok(text.includes(s), `${type} text has ${s}`)
  }
})

test('welcome and reminder emails carry a Discord CTA; the come-back email does not', () => {
  const welcome = msg('WELCOME')
  assert.ok(welcome.html.includes('href="https://x.test/open/abc?go=discord"'))
  assert.match(welcome.text, /Join our Discord: https:\/\/x\.test\/open\/abc\?go=discord/)
  // Redeem stays the primary (blue, filled) button; Discord is the outlined secondary.
  assert.ok(welcome.html.indexOf('Redeem Your Code') < welcome.html.indexOf('Join our Discord'))

  const reminder = msg('DISCORD_REMINDER')
  assert.ok(reminder.html.includes('href="https://x.test/open/abc?go=discord"'))
  assert.match(reminder.text, /Step 1 - Join the Discord server.*\n.*Step 2 - Redeem your code/)

  const winback = msg('WINBACK')
  assert.ok(!winback.html.includes('go=discord') && !/discord/i.test(winback.text))
  // No invite configured → the Discord button is simply left out.
  assert.ok(!msg('WELCOME', { discordUrl: null }).html.includes('go=discord'))
  const noInvite = msg('DISCORD_REMINDER', { discordUrl: null })
  assert.ok(!noInvite.html.includes('go=discord') && !/Step 1/.test(noInvite.text))
})

test('user-controlled text is HTML-escaped and absent pieces are omitted', () => {
  const { html } = msg('WELCOME', { username: '<script>alert(1)</script>', code: '"><img src=x>' })
  assert.ok(!html.includes('<script>alert') && !html.includes('"><img src=x>'))
  assert.equal(escapeHtml(`<&>"'`), '&lt;&amp;&gt;&quot;&#39;')
  const bare = msg('WELCOME', { rewardSummary: '', expiresAt: null, unsubscribeUrl: null })
  assert.ok(!bare.html.includes('Your gift:') && !bare.html.includes('Valid until') && !bare.html.includes('Unsubscribe'))
  assert.match(msg('WELCOME', { username: '' }).html, /Welcome to Cartoon ReOrbit, there!/)
})

// ── mailer helpers ───────────────────────────────────────────────────────────────────────
test('SMTP config reads env, strips spaces from app passwords, and is off until user+pass are set', () => {
  const keys = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM_EMAIL', 'PUBLIC_BASE_URL', 'EMAIL_DAILY_LIMIT']
  const saved = Object.fromEntries(keys.map(k => [k, process.env[k]]))
  try {
    for (const k of keys) delete process.env[k]
    let c = getSmtpConfig()
    assert.deepEqual([c.host, c.port, c.secure, c.configured], ['smtp.gmail.com', 465, true, false])
    assert.equal(dailyEmailLimit(), 400)
    process.env.SMTP_USER = 'me@gmail.com'; process.env.SMTP_PASS = 'abcd efgh ijkl mnop'; process.env.SMTP_PORT = '587'
    c = getSmtpConfig()
    assert.deepEqual([c.pass, c.secure, c.fromEmail, c.configured], ['abcdefghijklmnop', false, 'me@gmail.com', true])
    process.env.PUBLIC_BASE_URL = 'https://dev.example.com/'
    assert.equal(publicBaseUrl('http://ignored'), 'https://dev.example.com')
    process.env.EMAIL_DAILY_LIMIT = '50'
    assert.equal(dailyEmailLimit(), 50)
    process.env.EMAIL_DAILY_LIMIT = 'x'
    assert.equal(dailyEmailLimit(), 400)
  } finally {
    for (const k of keys) saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k])
  }
  assert.equal(absoluteLogoUrl(null, 'https://s.test'), 'https://s.test/images/newlogo.gif')
  assert.equal(absoluteLogoUrl('/images/global/logo-1.png', 'https://s.test'), 'https://s.test/images/global/logo-1.png')
  assert.equal(absoluteLogoUrl('https://cdn.test/a.png', 'https://s.test'), 'https://cdn.test/a.png')
})

// ── login round-trip ─────────────────────────────────────────────────────────────────────
test('post-login destination is allowlisted to /redeem so it cannot become an open redirect', () => {
  assert.equal(safePostLoginPath('/redeem'), '/redeem')
  assert.equal(safePostLoginPath('/redeem?code=WELCOME-2026'), '/redeem?code=WELCOME-2026')
  for (const bad of ['https://evil.test', '//evil.test', '/\\evil.test', '/home', '/redeem/../admin', '/redeem?code=a&next=//evil.test',
    '/redeem?code=<script>', '/redeemx', '/redeem?code=', '', null, undefined, 42]) assert.equal(safePostLoginPath(bad), null, String(bad))
  assert.equal(postLoginCookieOptions().sameSite, 'lax')
  assert.equal(postLoginCookieOptions().httpOnly, true)
})

test('logged-out opens go through Discord sign-in and the callback returns them to /redeem', () => {
  const open = read('server/api/email/open/[token].get.js')
  assert.match(open, /if \(!event\.context\.userId\)[\s\S]*setCookie\(event, POST_LOGIN_COOKIE[\s\S]*'\/api\/auth\/discord'/)
  const cb = read('server/api/auth/discord/callback.get.js')
  assert.match(cb, /safePostLoginPath\(getCookie\(event, POST_LOGIN_COOKIE\)\)/)
  assert.match(cb, /sendRedirect\(event, parked \|\| '\/home'\)/)
  assert.ok(cb.indexOf("if (result.isNew) return sendRedirect(event, '/setup-username')") < cb.indexOf('parked ||'))
  // Links in welcome emails sent before the rework keep working.
  assert.match(read('server/api/welcome-email/open/[token].get.js'), /export \{ default \} from '\.\.\/\.\.\/email\/open\/\[token\]\.get\.js'/)
})

test('redemption stays unaware of the email tables; every send path is guarded', () => {
  assert.ok(!/automatedEmail/i.test(read('server/utils/codeRedemption.js')))
  const src = read('server/utils/emailCampaigns.js')
  // The one place mail is sent for a player re-checks eligibility first on retries, and new sends only come from the due query.
  assert.match(src, /u\.active = true AND u\.banned = false AND u\."emailOptOut" = false/)
  assert.match(src, /u\."suspendedUntil" IS NULL OR u\."suspendedUntil" <= /)
  assert.match(src, /"HandicapRedeemer"/)
  assert.match(src, /canStillEmail\(db, row\.userId, now\)/)
})
