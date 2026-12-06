// Regression test for composables/useAuth.js's fetchSelf(). A plain network failure of
// /api/auth/me (no status code — a dropped connection, a timeout, a fetch aborted because the
// tab was being frozen) used to be treated identically to a real 401/403 rejection: both wiped
// `user.value` to null. That is wrong for the opportunistic, visibilitychange-triggered refresh
// in Nav.vue (`fetchSelf({ ttlMs: 30_000 })` on tab-visible) — resuming a backgrounded Android
// Chrome tab routinely hits a brief network hiccup while the connection re-establishes, and
// wiping a known-good `user.value` on that blip (while the session cookie was still perfectly
// valid server-side) made owner-only UI gated on `user.value` — e.g. MyCzone.vue's `isOwnZone`,
// which drives whether the Lock Copy / Recycle buttons on a cToon info card show at all — go
// dark until the player logged out and back in. Only a genuine 401/403 auth rejection should
// clear `user.value`; any other failure must leave it untouched so a later successful refresh
// (never suppressed by the TTL, since a failed attempt never bumps the last-fetched timestamp)
// can correct it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'

// useAuth.js imports `scopeAllows` from '~/utils/adminPermissions' — resolve that the same way
// the other composable/db tests do (see tests/ogGtoonAsyncClient.db.test.js).
register('./helpers/aliasLoader.mjs', import.meta.url)

const stateStore = new Map()
globalThis.useState = (key, init) => {
  if (!stateStore.has(key)) stateStore.set(key, { value: typeof init === 'function' ? init() : init })
  return stateStore.get(key)
}
globalThis.useRequestHeaders = () => ({})
globalThis.useCookie = () => ({ value: null })
globalThis.computed = (fn) => ({ get value() { return fn() } })
globalThis.process = { ...globalThis.process, client: false, server: false }

let fetchImpl = async () => { throw new Error('unset') }
globalThis.$fetch = (...args) => fetchImpl(...args)

const { useAuth } = await import('../composables/useAuth.js')

function freshState () {
  stateStore.clear()
}

test('a genuine 401 clears user.value', async () => {
  freshState()
  const { user, fetchSelf } = useAuth()
  user.value = { id: 'u1', username: 'bob' }
  fetchImpl = async () => { const e = new Error('Unauthorized'); e.statusCode = 401; throw e }
  const result = await fetchSelf({ force: true })
  assert.equal(result, null)
  assert.equal(user.value, null)
})

test('a 403 banned rejection clears user.value and sets blockedRedirect', async () => {
  freshState()
  const { user, fetchSelf, blockedRedirect } = useAuth()
  user.value = { id: 'u1', username: 'bob' }
  fetchImpl = async () => { const e = new Error('banned'); e.statusCode = 403; e.data = { statusMessage: 'banned' }; throw e }
  const result = await fetchSelf({ force: true })
  assert.equal(result, null)
  assert.equal(user.value, null)
  assert.equal(blockedRedirect.value, '/join-discord?banned=1')
})

test('a plain network failure (no status code) leaves a known-good user.value untouched', async () => {
  freshState()
  const { user, fetchSelf } = useAuth()
  user.value = { id: 'u1', username: 'bob' }
  fetchImpl = async () => { throw new Error('fetch failed') }
  const result = await fetchSelf({ force: true })
  assert.deepEqual(user.value, { id: 'u1', username: 'bob' }, 'user must survive a transient network error')
  assert.deepEqual(result, { id: 'u1', username: 'bob' })
})

test('a 500 from the server also leaves user.value untouched', async () => {
  freshState()
  const { user, fetchSelf } = useAuth()
  user.value = { id: 'u1', username: 'bob' }
  fetchImpl = async () => { const e = new Error('boom'); e.statusCode = 500; throw e }
  await fetchSelf({ force: true })
  assert.deepEqual(user.value, { id: 'u1', username: 'bob' })
})

test('a failed attempt never updates the TTL clock, so the next call retries instead of serving a stale cache', async () => {
  freshState()
  const { user, fetchSelf } = useAuth()
  user.value = { id: 'u1', username: 'bob' }
  fetchImpl = async () => { throw new Error('fetch failed') }
  await fetchSelf({ ttlMs: 30_000 })

  let calls = 0
  fetchImpl = async () => { calls += 1; return { id: 'u1', username: 'bob', fresh: true } }
  const result = await fetchSelf({ ttlMs: 30_000 })
  assert.equal(calls, 1, 'the failed attempt must not have been cached by the TTL')
  assert.equal(result.fresh, true)
  assert.equal(user.value.fresh, true)
})
