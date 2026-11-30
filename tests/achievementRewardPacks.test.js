import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

// Packs as achievement prizes. server/utils/achievements.js pulls in BullMQ queues + discord
// transitively, so the wiring is asserted as text (same approach as the other achievement tests);
// the reward-bundle parser is pure and is imported directly.
const __dirname = dirname(fileURLToPath(import.meta.url))
const read = (rel) => readFileSync(join(__dirname, '..', rel), 'utf8')

import { parseRewardBundle, validateRewardBundleRefs, MAX_PACK_QUANTITY } from '../server/utils/achievementRewardBundle.js'

test('schema: AchievementRewardPack exists, cascades from its reward, and PackSource has ACHIEVEMENT', () => {
  const schema = read('prisma/schema.prisma')
  assert.match(schema, /model AchievementRewardPack \{[\s\S]*?@@unique\(\[rewardId, packId\]\)[\s\S]*?\}/)
  assert.match(schema, /model AchievementRewardPack \{[\s\S]*?reward AchievementReward @relation\([^)]*onDelete: Cascade\)/)
  assert.match(schema, /model AchievementReward \{[\s\S]*?packs\s+AchievementRewardPack\[\]/)
  assert.match(schema, /enum PackSource \{[\s\S]*?ACHIEVEMENT[\s\S]*?\}/)
  assert.match(read('prisma/migrations/20261130000000_achievement_pack_source/migration.sql'), /ADD VALUE 'ACHIEVEMENT'/)
  assert.match(read('prisma/migrations/20261130000100_achievement_reward_packs/migration.sql'), /CREATE TABLE "AchievementRewardPack"/)
})

test('parseRewardBundle keeps packs, dedupes by packId, clamps quantity', () => {
  const b = parseRewardBundle({
    packs: [
      { packId: 'a', quantity: 2 },
      { packId: 'b' },
      { packId: 'a', quantity: 5 },
      { quantity: 3 },
      { packId: 'c', quantity: 0 },
      { packId: 'd', quantity: 99999 },
      { packId: 'e', quantity: 2.9 },
    ],
  })
  assert.deepEqual(b.packs, [
    { packId: 'a', quantity: 5 },
    { packId: 'b', quantity: 1 },
    { packId: 'c', quantity: 1 },
    { packId: 'd', quantity: MAX_PACK_QUANTITY },
    { packId: 'e', quantity: 2 },
  ])
  assert.deepEqual(parseRewardBundle({}).packs, [])
  assert.deepEqual(parseRewardBundle(undefined).packs, [])
})

test('validateRewardBundleRefs rejects unknown pack ids', async () => {
  const db = {
    ctoon: { count: async () => 0 },
    background: { count: async () => 0 },
    pack: { count: async ({ where }) => where.id.in.filter(id => id === 'real').length },
  }
  const mk = (packIds) => ({ ctoons: [], backgrounds: [], packs: packIds.map(packId => ({ packId, quantity: 1 })) })
  await validateRewardBundleRefs(db, [mk(['real']), mk(['real'])])
  await assert.rejects(() => validateRewardBundleRefs(db, [mk(['real', 'ghost'])]), /reward packs do not exist/)
  await validateRewardBundleRefs(db, [mk([])]) // no packs → no pack lookup needed
})

test('award and claim paths load packs and tag them with the ACHIEVEMENT pack source', () => {
  const src = read('server/utils/achievements.js')
  assert.match(src, /packs:\s+\{ select: \{ packId: true, quantity: true \} \}/g)
  assert.equal((src.match(/packs:\s+\{ select: \{ packId: true, quantity: true \} \}/g) || []).length, 2)
  assert.match(src, /grantRewardInTx\(tx, userId, reward, `achievement:\$\{achievement\.slug\}`, 'ACHIEVEMENT'\)/)
  assert.match(src, /grantRewardInTx\(tx, userId, option\.reward, `achievementClaim:\$\{achievementId\}`, 'ACHIEVEMENT'\)/)
})

test('admin create/update persist packs for the own reward and for claim options', () => {
  const post = read('server/api/admin/achievements.post.js')
  assert.match(post, /packs: \{ create: rewardBundle\.packs \}/)
  assert.match(post, /packs: \{ create: opt\.packs \}/)
  const put = read('server/api/admin/achievements/[id].put.js')
  assert.match(put, /packs: \{ create: opt\.packs \}/)
  assert.match(put, /achievementRewardPack\.deleteMany\(\{ where: \{ rewardId: reward\.id \} \}\)/)
  assert.match(put, /achievementRewardPack\.createMany/)
})
