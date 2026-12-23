// The dev.cartoonreorbit.com sign-up allowlist, run through the real Discord login callback
// (with Discord itself stubbed) and the real admin endpoints.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import * as h3 from 'h3'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
const DEV = 'https://dev.cartoonreorbit.com/api/auth/discord/callback'
const PROD = 'https://www.cartoonreorbit.com/api/auth/discord/callback'

let prisma, api, discordUser, discordCalls
let redirectUri = DEV

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  // The callback relies on Nitro's auto-imports.
  for (const name of ['defineEventHandler', 'getQuery', 'createError', 'sendRedirect', 'setCookie']) globalThis[name] = h3[name]
  globalThis.useRuntimeConfig = () => ({ jwtSecret: 'test-secret', botToken: 'bot', discord: { redirectUri, guildId: 'g' } })
  globalThis.$fetch = async (url) => {
    discordCalls.push(url)
    if (url.endsWith('/oauth2/token')) return { access_token: 'a', refresh_token: 'r', expires_in: 3600 }
    if (url.endsWith('/users/@me')) return discordUser
    if (url.endsWith('/roles')) return []
    return {}
  }
  const load = async p => (await import(p)).default
  api = await startApi([
    { method: 'get', path: '/api/auth/discord/callback', handler: await load('../server/api/auth/discord/callback.get.js') },
    { method: 'get', path: '/api/admin/dev-signup-allowlist', handler: await load('../server/api/admin/dev-signup-allowlist/index.get.js') },
    { method: 'post', path: '/api/admin/dev-signup-allowlist', handler: await load('../server/api/admin/dev-signup-allowlist/index.post.js') },
    { method: 'delete', path: '/api/admin/dev-signup-allowlist/:id', handler: await load('../server/api/admin/dev-signup-allowlist/[id].delete.js') }
  ])
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

const newDiscordUser = () => {
  const t = randomUUID().slice(0, 8)
  return { id: String(BigInt(Date.now()) << 22n) + String(Math.floor(Math.random() * 1000)), username: `tester_${t}` }
}

async function login(user) {
  discordUser = user
  discordCalls = []
  const res = await fetch(`${api.base}/api/auth/discord/callback?code=x`, { redirect: 'manual' })
  return { location: res.headers.get('location'), cookie: res.headers.get('set-cookie') || '' }
}

const rowFor = user => prisma.user.findFirst({ where: { discordId: user.id } })

async function mkAdmin() {
  const u = await mkUser(prisma)
  return prisma.user.update({ where: { id: u.id }, data: { isAdmin: true } })
}

run('dev: an unlisted username gets the homepage, with no account, session or guild join', async () => {
  redirectUri = DEV
  const user = newDiscordUser()
  const res = await login(user)
  assert.equal(res.location, '/')
  assert.ok(!res.cookie.includes('session='))
  assert.equal(await rowFor(user), null)
  assert.ok(!discordCalls.some(u => u.includes('/guilds/')))
})

run('dev: a username added in admin can sign up; removing it closes sign-up but not the account', async () => {
  redirectUri = DEV
  const admin = await mkAdmin()
  const user = newDiscordUser()
  const added = await api.call('post', '/api/admin/dev-signup-allowlist', { userId: admin.id, body: { discordUsername: ` @${user.username.toUpperCase()} ` } })
  assert.equal(added.status, 200)
  assert.equal(added.body.discordUsername, user.username)
  const dup = await api.call('post', '/api/admin/dev-signup-allowlist', { userId: admin.id, body: { discordUsername: user.username } })
  assert.equal(dup.status, 409)

  const res = await login(user)
  assert.equal(res.location, '/setup-username')
  assert.ok(res.cookie.includes('session='))
  assert.ok(await rowFor(user))

  const removed = await api.call('delete', `/api/admin/dev-signup-allowlist/${added.body.id}`, { userId: admin.id })
  assert.equal(removed.status, 200)
  const list = await api.call('get', '/api/admin/dev-signup-allowlist', { userId: admin.id })
  assert.ok(!list.body.entries.some(e => e.id === added.body.id))
  assert.equal((await login(user)).location, '/home')
})

run('other hosts are unrestricted', async () => {
  redirectUri = PROD
  const user = newDiscordUser()
  assert.equal((await login(user)).location, '/setup-username')
  assert.ok(await rowFor(user))
})

run('a dev Host header restricts sign-up even if the redirect URI is not the dev one', async () => {
  redirectUri = PROD
  discordUser = newDiscordUser()
  discordCalls = []
  const res = await fetch(`${api.base}/api/auth/discord/callback?code=x`, {
    redirect: 'manual', headers: { 'x-forwarded-host': 'DEV.cartoonreorbit.com:443' }
  })
  assert.equal(res.headers.get('location'), '/')
  assert.equal(await rowFor(discordUser), null)
})

run('admin endpoints refuse non-admins and junk names', async () => {
  const plain = await mkUser(prisma)
  assert.equal((await api.call('get', '/api/admin/dev-signup-allowlist', { userId: plain.id })).status, 403)
  assert.equal((await api.call('post', '/api/admin/dev-signup-allowlist', { userId: plain.id, body: { discordUsername: 'abc' } })).status, 403)
  const admin = await mkAdmin()
  for (const bad of ['', 'a', 'has space', 'name#1234', 'x'.repeat(33), 42]) {
    const res = await api.call('post', '/api/admin/dev-signup-allowlist', { userId: admin.id, body: { discordUsername: bad } })
    assert.equal(res.status, 400, String(bad))
  }
})
