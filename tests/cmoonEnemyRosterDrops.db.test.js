// Covers two additions to the player-facing enemy roster feature (pages/cmoon-enemies.vue):
// 1. server/api/cmoon/enemies.get.js now reports per-member timesLost/timesCaptured alongside the
//    existing timesDefeated, for both a normal member and a raid boss (whose tally must include a
//    raid's own synthetic per-participant WIN row, not just solo battles — see that endpoint's own
//    comment on why its win/loss/capture groupBy is never raidId-filtered).
// 2. The new server/api/cmoon/enemies/[id]/drops.get.js read-only "possible drops" endpoint:
//    resolves win/capture reward rows to a display-ready shape for an unlocked member, and 404s
//    for a member this viewer hasn't unlocked yet (same gate enemies.get.js's own roster list
//    enforces) exactly as it would for a nonexistent id.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  const enemiesGet = (await import('../server/api/cmoon/enemies.get.js')).default
  const dropsGet = (await import('../server/api/cmoon/enemies/[id]/drops.get.js')).default
  api = await startApi([
    { method: 'get', path: '/api/cmoon/enemies', handler: enemiesGet },
    { method: 'get', path: '/api/cmoon/enemies/:id/drops', handler: dropsGet },
  ])
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

async function mkFaction(p) {
  return p.cMoonEnemyFaction.create({ data: { name: `Faction ${Math.random().toString(36).slice(2, 8)}` } })
}

// A real CMoonEnemyRaid row — CMoonEnemyBattle.raidId has an FK to it, so a raid-credited battle
// row can't just carry an arbitrary string.
async function mkRaid(p, enemyMemberId) {
  const cMoon = await p.cMoon.create({ data: { name: `cMoon ${Math.random().toString(36).slice(2, 8)}`, color: '#ffffff' } })
  return p.cMoonEnemyRaid.create({
    data: { enemyMemberId, cMoonId: cMoon.id, enemyHpRemaining: 10, joinDeadlineAt: new Date() },
  })
}

async function mkMember(p, factionId, overrides = {}) {
  return p.cMoonEnemyMember.create({
    data: { factionId, name: `Enemy ${Math.random().toString(36).slice(2, 8)}`, ...overrides },
  })
}

function mkBattle(overrides) {
  return { status: 'RESOLVED', playerHpRemaining: 0, enemyHpRemaining: 0, roundNumber: 1, ...overrides }
}

run('enemies.get.js: per-member timesDefeated/timesLost/timesCaptured, including a raid boss\'s shared raid win', async () => {
  const user = await mkUser(prisma)
  const faction = await mkFaction(prisma)
  const member = await mkMember(prisma, faction.id)
  const raidBoss = await mkMember(prisma, faction.id, { isRaidBoss: true })
  const raid1 = await mkRaid(prisma, raidBoss.id)
  const raid2 = await mkRaid(prisma, raidBoss.id)

  await prisma.cMoonEnemyBattle.createMany({
    data: [
      mkBattle({ userId: user.id, enemyMemberId: member.id, outcome: 'WIN' }),
      mkBattle({ userId: user.id, enemyMemberId: member.id, outcome: 'WIN' }),
      mkBattle({ userId: user.id, enemyMemberId: member.id, outcome: 'LOSS' }),
      mkBattle({ userId: user.id, enemyMemberId: member.id, outcome: 'CAPTURED' }),
      // A raid boss's tally must include a shared raid win (raidId set) alongside any solo win.
      mkBattle({ userId: user.id, enemyMemberId: raidBoss.id, outcome: 'WIN', raidId: raid1.id }),
      mkBattle({ userId: user.id, enemyMemberId: raidBoss.id, outcome: 'LOSS', raidId: raid2.id }),
    ],
  })

  const res = await api.call('get', '/api/cmoon/enemies', { userId: user.id })
  assert.equal(res.status, 200)
  const allMembers = res.body.factions.flatMap(f => f.members)
  const m = allMembers.find(x => x.id === member.id)
  assert.equal(m.timesDefeated, 2)
  assert.equal(m.timesLost, 1)
  assert.equal(m.timesCaptured, 1)

  const boss = allMembers.find(x => x.id === raidBoss.id)
  assert.equal(boss.timesDefeated, 1)
  assert.equal(boss.timesLost, 1)
  assert.equal(boss.timesCaptured, 0)
})

run('enemies.get.js: raidRespawnAt is set for a raid boss on a timed cooldown, null otherwise', async () => {
  const user = await mkUser(prisma)
  const faction = await mkFaction(prisma)
  const onCooldown = await mkMember(prisma, faction.id, {
    isRaidBoss: true, raidCooldownMinutes: 30, raidDefeatedAt: new Date(),
  })
  // A one-time raid boss has no `availableAt` to count down to (it's locked until an admin
  // revives it, not a timer) — raidRespawnAt must stay null rather than showing a bogus countdown.
  const oneTime = await mkMember(prisma, faction.id, {
    isRaidBoss: true, raidOneTime: true, raidDefeatedAt: new Date(),
  })
  // Never defeated yet — no cooldown to speak of.
  const fresh = await mkMember(prisma, faction.id, { isRaidBoss: true, raidCooldownMinutes: 30 })

  const res = await api.call('get', '/api/cmoon/enemies', { userId: user.id })
  assert.equal(res.status, 200)
  const allMembers = res.body.factions.flatMap(f => f.members)

  const cooldownMember = allMembers.find(x => x.id === onCooldown.id)
  assert.ok(cooldownMember.raidRespawnAt)
  assert.ok(new Date(cooldownMember.raidRespawnAt).getTime() > Date.now())

  assert.equal(allMembers.find(x => x.id === oneTime.id).raidRespawnAt, null)
  assert.equal(allMembers.find(x => x.id === fresh.id).raidRespawnAt, null)
})

run('drops.get.js: an unlocked member returns resolved win/capture reward rows and guaranteed points', async () => {
  const user = await mkUser(prisma)
  const faction = await mkFaction(prisma)
  const member = await mkMember(prisma, faction.id, { cMoonPointsReward: 42 })

  const ctoon = await prisma.ctoon.create({ data: { name: 'Prize Toon', assetPath: '/test/prize.png', rarity: 'Common', type: 'Character' } })
  await prisma.cMoonEnemyReward.create({
    data: { enemyMemberId: member.id, rewardType: 'CTOON', ctoonId: ctoon.id, dropChancePercent: 15, quantity: 2 },
  })
  await prisma.cMoonEnemyCaptureReward.create({
    data: { enemyMemberId: member.id, rewardType: 'POINTS', dropChancePercent: 100, quantity: 500 },
  })

  const res = await api.call('get', `/api/cmoon/enemies/${member.id}/drops`, { userId: user.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.name, member.name)
  assert.equal(res.body.cMoonPointsReward, 42)
  assert.equal(res.body.winRewards.length, 1)
  assert.equal(res.body.winRewards[0].name, 'Prize Toon')
  assert.equal(res.body.winRewards[0].dropChancePercent, 15)
  assert.equal(res.body.winRewards[0].quantity, 2)
  assert.equal(res.body.captureRewards.length, 1)
  assert.equal(res.body.captureRewards[0].rewardType, 'POINTS')
  assert.equal(res.body.captureRewards[0].quantity, 500)
})

run('drops.get.js: 404s for a member the viewer hasn\'t unlocked yet, same as a nonexistent id', async () => {
  const user = await mkUser(prisma)
  const faction = await mkFaction(prisma)
  const locked = await mkMember(prisma, faction.id, { minPriorDefeats: 3 })

  const res = await api.call('get', `/api/cmoon/enemies/${locked.id}/drops`, { userId: user.id })
  assert.equal(res.status, 404)

  const missing = await api.call('get', '/api/cmoon/enemies/00000000-0000-0000-0000-000000000000/drops', { userId: user.id })
  assert.equal(missing.status, 404)
})

run('drops.get.js: a raid boss\'s lock gate is solo-win-only, not the combined count', async () => {
  const user = await mkUser(prisma)
  const faction = await mkFaction(prisma)
  const raidBoss = await mkMember(prisma, faction.id, { isRaidBoss: true, minPriorDefeats: 2 })
  const other = await mkMember(prisma, faction.id)
  const raid1 = await mkRaid(prisma, other.id)
  const raid2 = await mkRaid(prisma, other.id)

  // Two WINs, but both are raid (shared) wins — a raid boss must stay locked on these alone.
  await prisma.cMoonEnemyBattle.createMany({
    data: [
      mkBattle({ userId: user.id, enemyMemberId: other.id, outcome: 'WIN', raidId: raid1.id }),
      mkBattle({ userId: user.id, enemyMemberId: other.id, outcome: 'WIN', raidId: raid2.id }),
    ],
  })
  const stillLocked = await api.call('get', `/api/cmoon/enemies/${raidBoss.id}/drops`, { userId: user.id })
  assert.equal(stillLocked.status, 404)

  // Two SOLO wins unlock it.
  await prisma.cMoonEnemyBattle.createMany({
    data: [
      mkBattle({ userId: user.id, enemyMemberId: other.id, outcome: 'WIN' }),
      mkBattle({ userId: user.id, enemyMemberId: other.id, outcome: 'WIN' }),
    ],
  })
  const unlocked = await api.call('get', `/api/cmoon/enemies/${raidBoss.id}/drops`, { userId: user.id })
  assert.equal(unlocked.status, 200)
  assert.equal(unlocked.body.id, raidBoss.id)
})
