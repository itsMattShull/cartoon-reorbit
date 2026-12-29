// Real-Postgres coverage for getPrestigeEligiblePoints' Prestige-cMoon scoping in
// server/utils/cmoonPrestige.js: ReOrbitRecyclonConfig.recyclonCMoonPointsCountTowardPrestige
// (off) only ever subtracts a player's Recyclon-sourced points from the PRESTIGE-eligibility
// check while that player is CURRENTLY standing in a Prestige cMoon — a backstop for points
// already granted (e.g. before an admin flips the toggle off mid-tenure), since
// server/api/czone/recyclon/recycle.post.js itself now refuses to grant any such points going
// forward under the same condition (covered by tests/recyclonRecycleEndpoint.db.test.js). A
// player in an ordinary cMoon must see their Recyclon points count fully either way.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, getPrestigeStatus

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  ;({ getPrestigeStatus } = await import('../server/utils/cmoonPrestige.js'))
  await prisma.globalGameConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', cMoonPrestigeEnabled: true },
    update: { cMoonPrestigeEnabled: true }
  })
  const { invalidateGlobalConfigCache } = await import('../server/utils/cmoon.js')
  invalidateGlobalConfigCache()
})
after(async () => {
  if (!skipUnlessDb) await prisma.$disconnect()
})

const tag = () => Math.random().toString(36).slice(2, 8)
const mkCMoon = (over = {}) => prisma.cMoon.create({ data: { name: `cMoon ${tag()}`, color: '#336699', ...over } })

async function setupPlayer(cMoonId, { cMoonPoints, recycledPoints }) {
  const user = await mkUser(prisma)
  const cMoonSelectedAt = new Date(Date.now() - 60_000)
  await prisma.user.update({ where: { id: user.id }, data: { cMoonId, cMoonPoints, cMoonSelectedAt } })
  await prisma.cMoonScoreLog.create({
    data: { cMoonId, userId: user.id, category: 'RECYCLON_RECYCLE', weekStart: new Date(), detail: 'test', points: recycledPoints, createdAt: cMoonSelectedAt }
  })
  return user
}

run('toggle off: a player currently IN a Prestige cMoon has Recyclon points subtracted from prestige eligibility', async () => {
  const prestigeCMoon = await mkCMoon({ isPrestigeCMoon: true })
  const level = await prisma.cMoonPrestigeLevel.create({ data: { level: 1, pointThreshold: 100 } })
  await prisma.reOrbitRecyclonConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', recyclonCMoonPointsCountTowardPrestige: false },
    update: { recyclonCMoonPointsCountTowardPrestige: false }
  })
  try {
    // 100 total points, 30 of them from Recyclon -> only 70 should count toward the 100 threshold.
    const player = await setupPlayer(prestigeCMoon.id, { cMoonPoints: 100, recycledPoints: 30 })

    const status = await getPrestigeStatus(player.id)
    assert.equal(status.currentPoints, 70, 'Recyclon points must be subtracted while standing in a Prestige cMoon')
    assert.equal(status.eligible, false, 'below the 100 threshold once the Recyclon points are excluded')
  } finally {
    await prisma.cMoonPrestigeLevel.delete({ where: { id: level.id } })
    await prisma.reOrbitRecyclonConfig.update({ where: { id: 'singleton' }, data: { recyclonCMoonPointsCountTowardPrestige: true } })
  }
})

run('toggle off: a player in an ORDINARY cMoon is unaffected — Recyclon points still count in full', async () => {
  const ordinaryCMoon = await mkCMoon()
  const level = await prisma.cMoonPrestigeLevel.create({ data: { level: 1, pointThreshold: 100 } })
  await prisma.reOrbitRecyclonConfig.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', recyclonCMoonPointsCountTowardPrestige: false },
    update: { recyclonCMoonPointsCountTowardPrestige: false }
  })
  try {
    const player = await setupPlayer(ordinaryCMoon.id, { cMoonPoints: 100, recycledPoints: 30 })

    const status = await getPrestigeStatus(player.id)
    assert.equal(status.currentPoints, 100, 'an ordinary cMoon must never have Recyclon points subtracted, regardless of the toggle')
    assert.equal(status.eligible, true)
  } finally {
    await prisma.cMoonPrestigeLevel.delete({ where: { id: level.id } })
    await prisma.reOrbitRecyclonConfig.update({ where: { id: 'singleton' }, data: { recyclonCMoonPointsCountTowardPrestige: true } })
  }
})
