import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const { buildWelcomeEmail, absoluteLogoUrl, escapeHtml, getSmtpConfig, publicBaseUrl } =
  await import(join(root, 'server/utils/welcomeEmail.js'))
const { adminApiAccess, adminScopeDenial } = await import(join(root, 'utils/adminPermissions.js'))

test('email has the logo centred at the top, the code, and the tracked button', () => {
  const { html, text, subject } = buildWelcomeEmail({
    username: 'AwesomeAlienAce',
    code: 'SPRING2026',
    logoUrl: 'https://x.test/images/newlogo.gif',
    buttonUrl: 'https://x.test/api/welcome-email/open/abc'
  })
  assert.equal(subject, 'Welcome to Cartoon ReOrbit!')
  assert.match(html, /name="viewport"/) // mobile friendly
  assert.ok(html.indexOf('newlogo.gif') < html.indexOf('SPRING2026'), 'logo comes before the code')
  assert.match(html, /<td align="center"[^>]*>\s*<img src="https:\/\/x\.test\/images\/newlogo\.gif"/)
  assert.match(html, /href="https:\/\/x\.test\/api\/welcome-email\/open\/abc"/)
  assert.match(text, /SPRING2026/)
  assert.match(text, /open\/abc/)
})

test('user-controlled text is HTML-escaped', () => {
  const { html } = buildWelcomeEmail({
    username: '<script>alert(1)</script>', code: '"><img src=x>', logoUrl: 'https://x/l.png', buttonUrl: 'https://x/o'
  })
  assert.ok(!html.includes('<script>alert'))
  assert.ok(!html.includes('"><img src=x>'))
  assert.equal(escapeHtml(`<&>"'`), '&lt;&amp;&gt;&quot;&#39;')
})

test('logo urls become absolute', () => {
  assert.equal(absoluteLogoUrl(null, 'https://s.test'), 'https://s.test/images/newlogo.gif')
  assert.equal(absoluteLogoUrl('/images/global/logo-1.png', 'https://s.test'), 'https://s.test/images/global/logo-1.png')
  assert.equal(absoluteLogoUrl('https://cdn.test/a.png', 'https://s.test'), 'https://cdn.test/a.png')
})

test('SMTP config reads env, strips spaces from app passwords, and is off until user+pass are set', () => {
  const keys = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM_EMAIL', 'PUBLIC_BASE_URL']
  const saved = Object.fromEntries(keys.map(k => [k, process.env[k]]))
  try {
    for (const k of keys) delete process.env[k]
    let c = getSmtpConfig()
    assert.deepEqual([c.host, c.port, c.secure, c.configured], ['smtp.gmail.com', 465, true, false])
    process.env.SMTP_USER = 'me@gmail.com'
    process.env.SMTP_PASS = 'abcd efgh ijkl mnop'
    process.env.SMTP_PORT = '587'
    c = getSmtpConfig()
    assert.equal(c.pass, 'abcdefghijklmnop')
    assert.equal(c.secure, false)
    assert.equal(c.fromEmail, 'me@gmail.com')
    assert.equal(c.configured, true)
    process.env.PUBLIC_BASE_URL = 'https://dev.example.com/'
    assert.equal(publicBaseUrl('http://ignored'), 'https://dev.example.com')
  } finally {
    for (const k of keys) saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k])
  }
})

test('welcome-email admin routes need the Manage Users permission', () => {
  const sub = p => ({ full: false, permissions: p })
  for (const path of [
    '/api/admin/users/welcome-email-codes',
    '/api/admin/users/welcome-email-stats',
    '/api/admin/users/abc/welcome-email'
  ]) {
    assert.deepEqual(adminApiAccess(path, 'POST'), { type: 'perms', perms: ['manageUsers'] }, path)
    assert.equal(adminScopeDenial(sub(['manageUsers']), path, 'POST'), null, path)
    assert.ok(adminScopeDenial(sub(['analytics']), path, 'POST'), path)
  }
})

test('redemption status is derived, not written by the redeem flow', () => {
  const stats = readFileSync(join(root, 'server/api/admin/users/welcome-email-stats.get.js'), 'utf8')
  assert.match(stats, /"claimedAt" >= w\."sentAt"/)
  assert.ok(!/welcomeEmail/i.test(readFileSync(join(root, 'server/utils/codeRedemption.js'), 'utf8')))
})

// ── Login round-trip ─────────────────────────────────────────────────────────────────────
const { safePostLoginPath, postLoginCookieOptions } = await import(join(root, 'server/utils/postLoginRedirect.js'))

test('post-login destination is allowlisted to /redeem so it cannot become an open redirect', () => {
  assert.equal(safePostLoginPath('/redeem'), '/redeem')
  assert.equal(safePostLoginPath('/redeem?code=WELCOME-2026'), '/redeem?code=WELCOME-2026')
  assert.equal(safePostLoginPath(`/redeem?code=${encodeURIComponent('A B')}`), '/redeem?code=A%20B')
  for (const bad of [
    'https://evil.test', '//evil.test', '/\\evil.test', '/home', '/redeem/../admin', '/redeem?code=a&next=//evil.test',
    '/redeem?code=<script>', '/redeemx', '/redeem?code=', '', null, undefined, 42
  ]) assert.equal(safePostLoginPath(bad), null, String(bad))
  assert.equal(postLoginCookieOptions().sameSite, 'lax') // must survive the redirect back from discord.com
  assert.equal(postLoginCookieOptions().httpOnly, true)
})

test('logged-out opens go through Discord sign-in and the callback returns them to /redeem', () => {
  const open = readFileSync(join(root, 'server/api/welcome-email/open/[token].get.js'), 'utf8')
  assert.match(open, /if \(!event\.context\.userId\)[\s\S]*setCookie\(event, POST_LOGIN_COOKIE[\s\S]*'\/api\/auth\/discord'/)
  const cb = readFileSync(join(root, 'server/api/auth/discord/callback.get.js'), 'utf8')
  assert.match(cb, /safePostLoginPath\(getCookie\(event, POST_LOGIN_COOKIE\)\)/)
  assert.match(cb, /sendRedirect\(event, parked \|\| '\/home'\)/)
  // brand-new accounts must still finish username setup first
  assert.ok(cb.indexOf("if (result.isNew) return sendRedirect(event, '/setup-username')") < cb.indexOf('parked ||'))
})

test('never emails banned, suspended or deactivated accounts — refused before anything is recorded or sent', () => {
  const src = readFileSync(join(root, 'server/api/admin/users/[id]/welcome-email.post.js'), 'utf8')
  const at = re => { const m = src.search(re); assert.ok(m >= 0, String(re)); return m }
  const banned = at(/if \(target\.banned\)/)
  const suspended = at(/target\.suspendedUntil && target\.suspendedUntil > new Date\(\)/)
  const inactive = at(/if \(!target\.active\)/)
  const firstSideEffect = Math.min(at(/welcomeEmail\.create/), at(/await sendMail\(/))
  assert.match(src, /suspendedUntil: true/) // actually selected, not just referenced
  for (const idx of [banned, suspended, inactive]) assert.ok(idx < firstSideEffect)
  // each refusal is a 400 that throws
  for (const word of ['banned', 'suspended', 'deactivated']) {
    assert.match(src, new RegExp(`throw createError\\(\\{ statusCode: 400, statusMessage: 'This account is ${word}`))
  }
  // and the modal blocks it up front too
  const ui = readFileSync(join(root, 'components/newsite/AdminManageUsers.vue'), 'utf8')
  assert.match(ui, /welcomeBlockedReason[\s\S]{0,300}u\.banned[\s\S]{0,80}isSuspended\(u\)[\s\S]{0,80}u\.active === false/)
  assert.match(ui, /!welcomeBlockedReason\.value && !!welcomeTarget\.value\?\.hasEmail/)
})
