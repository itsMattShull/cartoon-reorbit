// Regression coverage for CMoonEnemyReward.requiresFullParty — the "full party only" reward
// gate added alongside raid party-size HP/reward scaling (see cmoonEnemyRaid.js's
// filterAndScaleRaidRewardRows and cmoonRaidSocket.js's resolveCMoonRaidOutcome). Covers:
// the admin POST endpoint persisting it (and rejecting a non-boolean), and the list GET
// actually returning it — a prior version of the GET response's explicit per-field reward
// mapping omitted it entirely, which would have silently broken the admin UI's "full party
// only" badge even though the column itself saved correctly.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  const rewardsPost = (await import('../server/api/admin/cmoon-enemy-members/[id]/rewards.post.js')).default
  const membersGet = (await import('../server/api/admin/cmoon-enemy-members.get.js')).default
  api = await startApi([
    { method: 'post', path: '/api/admin/cmoon-enemy-members/:id/rewards', handler: rewardsPost },
    { method: 'get', path: '/api/admin/cmoon-enemy-members', handler: membersGet },
  ])
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

const mkAdmin = (p) => mkUser(p, { username: `admin_${Math.random().toString(36).slice(2, 8)}` }).then(u =>
  prisma.user.update({ where: { id: u.id }, data: { isAdmin: true } })
)

async function mkMember(p) {
  const faction = await p.cMoonEnemyFaction.create({ data: { name: `Faction ${Math.random().toString(36).slice(2, 8)}` } })
  return p.cMoonEnemyMember.create({ data: { factionId: faction.id, name: `Boss ${Math.random().toString(36).slice(2, 8)}`, isRaidBoss: true } })
}

run('POST persists requiresFullParty true, and GET\'s list response includes it on the right row', async () => {
  const admin = await mkAdmin(prisma)
  const member = await mkMember(prisma)
  const pack = await prisma.pack.create({ data: { name: `Pack ${Math.random().toString(36).slice(2, 8)}`, price: 0 } })

  const post = await api.call('post', `/api/admin/cmoon-enemy-members/${member.id}/rewards`, {
    userId: admin.id,
    body: { rewardType: 'PACK', packId: pack.id, dropChancePercent: 15, requiresFullParty: true },
  })
  assert.equal(post.status, 200)

  const list = await api.call('get', '/api/admin/cmoon-enemy-members', { userId: admin.id })
  assert.equal(list.status, 200)
  const row = list.body.members.find(m => m.id === member.id)
  const reward = row.rewards.find(r => r.id === post.body.id)
  assert.ok(reward, 'the created reward must be in the GET response')
  assert.equal(reward.requiresFullParty, true)
})

run('POST defaults requiresFullParty to false when omitted', async () => {
  const admin = await mkAdmin(prisma)
  const member = await mkMember(prisma)
  const pack = await prisma.pack.create({ data: { name: `Pack ${Math.random().toString(36).slice(2, 8)}`, price: 0 } })

  const post = await api.call('post', `/api/admin/cmoon-enemy-members/${member.id}/rewards`, {
    userId: admin.id,
    body: { rewardType: 'PACK', packId: pack.id, dropChancePercent: 15 },
  })
  assert.equal(post.status, 200)

  const list = await api.call('get', '/api/admin/cmoon-enemy-members', { userId: admin.id })
  const row = list.body.members.find(m => m.id === member.id)
  const reward = row.rewards.find(r => r.id === post.body.id)
  assert.equal(reward.requiresFullParty, false)
})

run('POST rejects a non-boolean requiresFullParty', async () => {
  const admin = await mkAdmin(prisma)
  const member = await mkMember(prisma)
  const pack = await prisma.pack.create({ data: { name: `Pack ${Math.random().toString(36).slice(2, 8)}`, price: 0 } })

  const post = await api.call('post', `/api/admin/cmoon-enemy-members/${member.id}/rewards`, {
    userId: admin.id,
    body: { rewardType: 'PACK', packId: pack.id, dropChancePercent: 15, requiresFullParty: 'yes' },
  })
  assert.equal(post.status, 400)
})
