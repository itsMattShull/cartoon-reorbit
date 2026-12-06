import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const read = (p) => readFileSync(join(__dirname, '..', p), 'utf8')

// server/utils/achievements.js pulls in BullMQ queues and Discord transitively, so it is read as
// text rather than imported — same approach as tests/ogGtoonsWinsAchievement.test.js.

test('Achievement has a recyclonDonationsGte column with a migration', () => {
  const schema = read('prisma/schema.prisma')
  const model = schema.slice(schema.indexOf('model Achievement {'), schema.indexOf('model AchievementClaimOption'))
  assert.match(model, /recyclonDonationsGte\s+Int\?/)
  const migration = read('prisma/migrations/20261201030000_reorbit_recyclon/migration.sql')
  assert.match(migration, /ALTER TABLE "Achievement" ADD COLUMN\s+"recyclonDonationsGte" INTEGER;/)
})

test('evaluateUserAgainstAchievement checks recyclonDonationsGte against the lifetime recycle count', () => {
  const src = read('server/utils/achievements.js')
  const start = src.indexOf('export async function evaluateUserAgainstAchievement')
  const body = src.slice(start, src.indexOf('\nexport ', start + 1))
  assert.match(body, /if \(ach\.recyclonDonationsGte != null\)/)
  assert.match(body, /db\.recyclonRecycle\.count\(\{ where: \{ userId \} \}\)/)
  assert.match(body, /donations < ach\.recyclonDonationsGte\) return false/)
})

test('admin create, update and list endpoints carry recyclonDonationsGte', () => {
  for (const p of ['server/api/admin/achievements.post.js', 'server/api/admin/achievements/[id].put.js']) {
    assert.match(read(p), /recyclonDonationsGte: criteria\?\.recyclonDonationsGte \?\? null/, p)
  }
  assert.match(read('server/api/admin/achievements.get.js'), /recyclonDonationsGte: a\.recyclonDonationsGte/)
})

test("the admin achievement form has a Henry Orbit's Recyclon Donations field", () => {
  const vue = read('components/newsite/admin/legacy/AdminLegacyAchievements.vue')
  assert.match(vue, /Henry Orbit's Recyclon Donations ≥/)
  assert.match(vue, /v-model\.number="form\.criteria\.recyclonDonationsGte"/)
  assert.match(vue, /recyclonDonationsGte: null/)                    // blank form
  assert.match(vue, /recyclonDonationsGte: a\.recyclonDonationsGte \?\? null/) // editing an existing one
})
