// Source-text regression test. Neither server/api/auth/me.get.js nor server/api/ctoon/modal.get.js
// set Cache-Control: no-store, unlike every other per-user dynamic GET in this codebase (see
// server/api/collection/self/summary.get.js and friends). Both responses depend entirely on who's
// asking (isAdmin/points/isOwner/canRecycle/...), so without the header a browser's HTTP disk cache
// is free to replay an old response — even a stale 401 from before login — on a later identical
// GET instead of hitting the network. Android Chrome leans on exactly that cache when
// fast-restoring a tab it froze or discarded under memory pressure (routine on lower-RAM devices),
// which is what made composables/useAuth.js's `user.value` go stale/null right after backgrounding
// and returning to the app, hiding owner-only UI (Lock Copy/Recycle on a cToon info card) until the
// player logged out and back in — even after the fetchSelf() error-handling fix in
// tests/useAuthFetchSelf.test.js, because a stale cached 401 has a real status code, not a network
// error. This test only proves the header is present and ordered before the response is built; it
// is not a substitute for exercising the endpoints against a real browser cache.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')

for (const file of ['server/api/auth/me.get.js', 'server/api/ctoon/modal.get.js']) {
  test(`${file} sets Cache-Control: no-store before every return of per-viewer data`, () => {
    const src = read(file)
    assert.match(src, /setHeader\(event,\s*['"]Cache-Control['"],\s*['"]no-store['"]\)/)
    const headerIdx = src.indexOf("setHeader(event, 'Cache-Control', 'no-store')")
    const lastReturnIdx = src.lastIndexOf('\n  return {')
    assert.ok(headerIdx > 0 && lastReturnIdx > 0, 'expected both the header call and a final return block')
    assert.ok(headerIdx < lastReturnIdx, 'the no-store header must be set before the final response is returned')
  })
}
