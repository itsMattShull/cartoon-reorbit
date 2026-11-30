// Source-text wiring checks for the ReOrbit Round-Up feature — same style as
// tests/dailyStreakContract.test.js. No live server or database needed: catches drift between
// the schema, the nav dropdown entry, the admin section/permission registration, and the
// homepage "link to" integration. The admin CRUD/upload endpoints and the public issues/[slug]
// endpoints are instead covered end-to-end by tests/roundUpAdminEndpoints.db.test.js.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')

test('schema has RoundUpIssue, RoundUpPage, and RoundUpTextBox with the expected cascades', () => {
  const schema = read('prisma/schema.prisma')
  assert.match(schema, /model RoundUpIssue \{[\s\S]*?@@index\(\[active, issueDate\]\)/)
  assert.match(schema, /model RoundUpPage \{[\s\S]*?onDelete: Cascade[\s\S]*?@@index\(\[issueId, sortOrder\]\)/)
  assert.match(schema, /model RoundUpTextBox \{[\s\S]*?onDelete: Cascade[\s\S]*?@@index\(\[pageId, sortOrder\]\)/)
})

test('the Encyclopedia nav dropdown links to /reorbit-round-up, with a matching navSoundSlots entry', () => {
  const dropdown = read('components/newsite/NavEncyclopediaDropdown.vue')
  assert.match(dropdown, /to="\/reorbit-round-up"[^>]*data-nav-sound="reorbit-round-up"/)

  const slots = read('utils/navSoundSlots.js')
  assert.match(slots, /\{ key: 'reorbit-round-up', label: '[^']+' \}/)
})

test('both public Round-Up pages exist and hit the expected API routes', () => {
  assert.ok(existsSync(join(root, 'pages/reorbit-round-up/index.vue')), 'index page missing')
  assert.ok(existsSync(join(root, 'pages/reorbit-round-up/[slug].vue')), 'slug page missing')

  const index = read('pages/reorbit-round-up/index.vue')
  assert.match(index, /useFetch\('\/api\/reorbit-round-up\/issues'\)/)

  const detail = read('pages/reorbit-round-up/[slug].vue')
  assert.match(detail, /`\/api\/reorbit-round-up\/\$\{slug\.value\}`/)
})

test('the admin section is registered under the content group, pointing at AdminReorbitRoundUp.vue', () => {
  const sections = read('utils/adminSections.js')
  assert.match(sections, /S\('reorbitRoundUp', 'Manage ReOrbit Round-Up', 'content', nu\('AdminReorbitRoundUp'\)\)/)
  assert.ok(existsSync(join(root, 'components/newsite/AdminReorbitRoundUp.vue')), 'AdminReorbitRoundUp.vue missing')
})

test('reorbitRoundUp is a real permission key, mapped from every round-up admin API segment', () => {
  const perms = read('utils/adminPermissions.js')
  assert.match(perms, /'reorbitRoundUp'/)
  for (const segment of ['round-up-issues', 'round-up-pages', 'round-up-text-boxes']) {
    assert.match(perms, new RegExp(`'${segment}': \\['reorbitRoundUp'\\]`))
  }
})

test('every admin Round-Up server endpoint file exists on disk', () => {
  const files = [
    'server/api/admin/round-up-issues.get.js',
    'server/api/admin/round-up-issues.post.js',
    'server/api/admin/round-up-issues/[id].get.js',
    'server/api/admin/round-up-issues/[id].put.js',
    'server/api/admin/round-up-issues/[id].delete.js',
    'server/api/admin/round-up-issues/[id]/pages.post.js',
    'server/api/admin/round-up-pages/[id].put.js',
    'server/api/admin/round-up-pages/[id].delete.js',
    'server/api/admin/round-up-pages/[id]/image.post.js',
    'server/api/admin/round-up-pages/[id]/swap-order.post.js',
    'server/api/admin/round-up-pages/[id]/text-boxes.post.js',
    'server/api/admin/round-up-text-boxes/[id].put.js',
    'server/api/admin/round-up-text-boxes/[id].delete.js',
    'server/api/reorbit-round-up/issues.get.js',
    'server/api/reorbit-round-up/[slug].get.js',
  ]
  for (const f of files) assert.ok(existsSync(join(root, f)), `${f} missing`)
})

test('the "Manage Homepage" admin UI offers ReOrbit Round-Up as a link preset on every image slot that has one', () => {
  const homepage = read('components/newsite/admin/legacy/AdminLegacyHomepage.vue')
  assert.match(homepage, /'reorbit-round-up':\s*'\/reorbit-round-up'/)
  const optionCount = (homepage.match(/<option value="reorbit-round-up">ReOrbit Round-Up<\/option>/g) || []).length
  // Home Page Images (x4, one shared select per image), Bottom Spotlight, and Middle Sidebar
  // (x3, one shared select per image) are 3 distinct <select> blocks in the template source —
  // not 8, since v-for renders the same block once per image at runtime.
  assert.equal(optionCount, 3)
})
