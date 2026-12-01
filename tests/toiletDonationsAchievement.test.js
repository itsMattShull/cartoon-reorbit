import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const read = (p) => readFileSync(join(__dirname, '..', p), 'utf8')

// server/utils/achievements.js pulls in BullMQ queues and Discord transitively, so it is read as
// text rather than imported — same approach as tests/ogGtoonsWinsAchievement.test.js.

test('Achievement has a toiletDonationsGte column with a migration', () => {
  const schema = read('prisma/schema.prisma')
  const model = schema.slice(schema.indexOf('model Achievement {'), schema.indexOf('model AchievementClaimOption'))
  assert.match(model, /toiletDonationsGte\s+Int\?/)
  const migration = read('prisma/migrations/20261201030000_reorbit_toilet/migration.sql')
  assert.match(migration, /ALTER TABLE "Achievement" ADD COLUMN\s+"toiletDonationsGte" INTEGER;/)
})

test('evaluateUserAgainstAchievement checks toiletDonationsGte against the lifetime flush count', () => {
  const src = read('server/utils/achievements.js')
  const start = src.indexOf('export async function evaluateUserAgainstAchievement')
  const body = src.slice(start, src.indexOf('\nexport ', start + 1))
  assert.match(body, /if \(ach\.toiletDonationsGte != null\)/)
  assert.match(body, /db\.toiletFlush\.count\(\{ where: \{ userId \} \}\)/)
  assert.match(body, /donations < ach\.toiletDonationsGte\) return false/)
})

test('admin create, update and list endpoints carry toiletDonationsGte', () => {
  for (const p of ['server/api/admin/achievements.post.js', 'server/api/admin/achievements/[id].put.js']) {
    assert.match(read(p), /toiletDonationsGte: criteria\?\.toiletDonationsGte \?\? null/, p)
  }
  assert.match(read('server/api/admin/achievements.get.js'), /toiletDonationsGte: a\.toiletDonationsGte/)
})

test('the admin achievement form has a ReOrbit Toilet Donations field', () => {
  const vue = read('components/newsite/admin/legacy/AdminLegacyAchievements.vue')
  assert.match(vue, /ReOrbit Toilet Donations ≥/)
  assert.match(vue, /v-model\.number="form\.criteria\.toiletDonationsGte"/)
  assert.match(vue, /toiletDonationsGte: null/)                    // blank form
  assert.match(vue, /toiletDonationsGte: a\.toiletDonationsGte \?\? null/) // editing an existing one
})
