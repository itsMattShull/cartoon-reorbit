// Real-Postgres coverage for the per-player Daily Streak admin tools:
// server/api/admin/daily-streak-player.{get,post}.js (look up / manually set one player's
// dailyStreakCount) and server/api/admin/daily-streak-grant-day.post.js (credit every active,
// non-banned player with one streak day for an admin-chosen date). Mirrors the shape/cleanup
// discipline of tests/dailyStreakAdminEndpoints.db.test.js — the one DailyStreakReward row this
// file creates is deleted again in `after`, since processDailyStreaks/grantDailyStreakCreditForBoundary
// resolve their reward cycle off MAX(day) across the WHOLE table with no per-test scoping.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { DateTime } from 'luxon'
import { skipUnlessDb, boot, mkUser, pointsOf, startApi } from './helpers/dbKit.js'
import { getChicagoDailyBoundary } from '../server/utils/dailyTaskWindows.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api, createdRewardId

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  const playerGet = (await import('../server/api/admin/daily-streak-player.get.js')).default
  const playerPost = (await import('../server/api/admin/daily-streak-player.post.js')).default
  const grantDayPost = (await import('../server/api/admin/daily-streak-grant-day.post.js')).default
  const changesGet = (await import('../server/api/admin/daily-streak-changes.get.js')).default
  api = await startApi([
    { method: 'get', path: '/api/admin/daily-streak-player', handler: playerGet },
    { method: 'post', path: '/api/admin/daily-streak-player', handler: playerPost },
    { method: 'post', path: '/api/admin/daily-streak-grant-day', handler: grantDayPost },
    { method: 'get', path: '/api/admin/daily-streak-changes', handler: changesGet }
  ])
})
after(async () => {
  if (!skipUnlessDb) {
    if (createdRewardId) await prisma.dailyStreakReward.delete({ where: { id: createdRewardId } }).catch(() => {})
  }
  await api?.close()
  if (!skipUnlessDb) await prisma.$disconnect()
})

const mkAdmin = (p) => mkUser(p, { username: `admin_${Math.random().toString(36).slice(2, 8)}` }).then(u =>
  prisma.user.update({ where: { id: u.id }, data: { isAdmin: true } })
)

const todayChicagoStr = () => DateTime.now().setZone('America/Chicago').toISODate()

// ── daily-streak-player GET ─────────────────────────────────────────────────────────────────
run('GET requires admin', async () => {
  const notAdmin = await mkUser(prisma)
  const res = await api.call('get', `/api/admin/daily-streak-player?userId=${notAdmin.id}`, { userId: notAdmin.id })
  assert.equal(res.status, 403)
})

run('GET 400s with no userId', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('get', '/api/admin/daily-streak-player', { userId: admin.id })
  assert.equal(res.status, 400)
})

run('GET 404s for an unknown user', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('get', '/api/admin/daily-streak-player?userId=nope', { userId: admin.id })
  assert.equal(res.status, 404)
})

run('GET returns the current streak picture', async () => {
  const admin = await mkAdmin(prisma)
  const target = await mkUser(prisma)
  await prisma.user.update({ where: { id: target.id }, data: { dailyStreakCount: 7 } })

  const res = await api.call('get', `/api/admin/daily-streak-player?userId=${target.id}`, { userId: admin.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.id, target.id)
  assert.equal(res.body.username, target.username)
  assert.equal(res.body.dailyStreakCount, 7)
  assert.equal(res.body.banned, false)
  assert.equal(res.body.active, true)
  assert.equal(res.body.dailyStreakLastBoundary, null)
})

// ── daily-streak-player POST ────────────────────────────────────────────────────────────────
run('POST requires admin', async () => {
  const notAdmin = await mkUser(prisma)
  const target = await mkUser(prisma)
  const res = await api.call('post', '/api/admin/daily-streak-player', { userId: notAdmin.id, body: { userId: target.id, streakCount: 3 } })
  assert.equal(res.status, 403)
})

run('POST 404s for an unknown user', async () => {
  const admin = await mkAdmin(prisma)
  const res = await api.call('post', '/api/admin/daily-streak-player', { userId: admin.id, body: { userId: 'nope', streakCount: 3 } })
  assert.equal(res.status, 404)
})

run('POST rejects a negative, non-integer, or over-max streakCount', async () => {
  const admin = await mkAdmin(prisma)
  const target = await mkUser(prisma)
  for (const streakCount of [-1, 1.5, 3651]) {
    const res = await api.call('post', '/api/admin/daily-streak-player', { userId: admin.id, body: { userId: target.id, streakCount } })
    assert.equal(res.status, 400, `streakCount ${streakCount} should 400`)
  }
})

run('POST sets the streak and writes an AdminChangeLog row', async () => {
  const admin = await mkAdmin(prisma)
  const target = await mkUser(prisma)
  await prisma.user.update({ where: { id: target.id }, data: { dailyStreakCount: 2 } })

  const res = await api.call('post', '/api/admin/daily-streak-player', { userId: admin.id, body: { userId: target.id, streakCount: 15 } })
  assert.equal(res.status, 200)
  assert.equal(res.body.dailyStreakCount, 15)

  const fresh = await prisma.user.findUnique({ where: { id: target.id }, select: { dailyStreakCount: true } })
  assert.equal(fresh.dailyStreakCount, 15)

  const logRow = await prisma.adminChangeLog.findFirst({
    where: { area: 'DailyStreak', key: 'dailyStreakCount', targetUserId: target.id },
    orderBy: { createdAt: 'desc' }
  })
  assert.ok(logRow, 'expected an AdminChangeLog row for this edit')
  assert.equal(logRow.userId, admin.id)
  assert.equal(logRow.targetUsername, target.username)
  assert.equal(JSON.parse(logRow.prevValue), 2)
  assert.equal(JSON.parse(logRow.newValue), 15)
})

// ── daily-streak-changes ─────────────────────────────────────────────────────────────────────
run('daily-streak-changes requires admin and only ever returns DailyStreak-area rows', async () => {
  const notAdmin = await mkUser(prisma)
  const denied = await api.call('get', '/api/admin/daily-streak-changes', { userId: notAdmin.id })
  assert.equal(denied.status, 403)

  const admin = await mkAdmin(prisma)
  const target = await mkUser(prisma)
  await api.call('post', '/api/admin/daily-streak-player', { userId: admin.id, body: { userId: target.id, streakCount: 9 } })
  // A row logged under a DIFFERENT area must never surface from this endpoint, even though
  // AdminChangeLog has no other filtering of its own — this is the whole reason
  // daily-streak-changes exists instead of reusing the generic /api/admin/admin-changes (which a
  // dailyStreak-only sub-admin has no permission to call at all).
  await prisma.adminChangeLog.create({ data: { userId: admin.id, area: 'SomeOtherArea', key: 'x', newValue: 'y' } })

  const res = await api.call('get', '/api/admin/daily-streak-changes', { userId: admin.id })
  assert.equal(res.status, 200)
  assert.ok(res.body.some(r => r.targetUsername === target.username && r.key === 'dailyStreakCount'))
  assert.ok(!res.body.some(r => r.key === 'x'))
})

// ── daily-streak-grant-day ──────────────────────────────────────────────────────────────────
run('grant-day requires admin', async () => {
  const notAdmin = await mkUser(prisma)
  const res = await api.call('post', '/api/admin/daily-streak-grant-day', { userId: notAdmin.id, body: { date: todayChicagoStr() } })
  assert.equal(res.status, 403)
})

run('grant-day rejects a malformed, future, or too-old date', async () => {
  const admin = await mkAdmin(prisma)
  const future = DateTime.now().setZone('America/Chicago').plus({ days: 1 }).toISODate()
  const tooOld = DateTime.now().setZone('America/Chicago').minus({ days: 31 }).toISODate()
  for (const date of ['not-a-date', '2026-13-40', future, tooOld]) {
    const res = await api.call('post', '/api/admin/daily-streak-grant-day', { userId: admin.id, body: { date } })
    assert.equal(res.status, 400, `date ${date} should 400`)
  }
})

run('grant-day credits active/non-banned players, grants the landing milestone, skips banned/inactive, and is a no-op on a second run for the same date', async () => {
  const admin = await mkAdmin(prisma)
  const active = await mkUser(prisma)
  const banned = await mkUser(prisma)
  const inactive = await mkUser(prisma)
  await Promise.all([
    prisma.user.update({ where: { id: active.id }, data: { dailyStreakCount: 0, dailyStreakLastBoundary: null } }),
    prisma.user.update({ where: { id: banned.id }, data: { dailyStreakCount: 0, dailyStreakLastBoundary: null, banned: true } }),
    prisma.user.update({ where: { id: inactive.id }, data: { dailyStreakCount: 0, dailyStreakLastBoundary: null, active: false } })
  ])

  // Day 1 is guaranteed to be this user's effective day the moment ANY DailyStreakReward row
  // exists at day 1 (streakDay(1) <= maxDay always holds once maxDay >= 1), regardless of
  // whatever other rows other test files may have left configured elsewhere.
  const reward = await prisma.dailyStreakReward.create({ data: { day: 1, rewardType: 'POINTS', amount: 42 } })
  createdRewardId = reward.id

  const date = todayChicagoStr()
  const res1 = await api.call('post', '/api/admin/daily-streak-grant-day', { userId: admin.id, body: { date } })
  assert.equal(res1.status, 200)
  assert.equal(res1.body.ok, true)
  assert.ok(res1.body.credited >= 1)

  const [activeAfter, bannedAfter, inactiveAfter] = await Promise.all([
    prisma.user.findUnique({ where: { id: active.id }, select: { dailyStreakCount: true, dailyStreakLastBoundary: true } }),
    prisma.user.findUnique({ where: { id: banned.id }, select: { dailyStreakCount: true, dailyStreakLastBoundary: true } }),
    prisma.user.findUnique({ where: { id: inactive.id }, select: { dailyStreakCount: true, dailyStreakLastBoundary: true } })
  ])
  assert.equal(activeAfter.dailyStreakCount, 1)
  assert.ok(activeAfter.dailyStreakLastBoundary)
  assert.equal(bannedAfter.dailyStreakCount, 0)
  assert.equal(bannedAfter.dailyStreakLastBoundary, null)
  assert.equal(inactiveAfter.dailyStreakCount, 0)
  assert.equal(inactiveAfter.dailyStreakLastBoundary, null)

  // The day-1 POINTS reward should have granted to the credited active player.
  const points = await pointsOf(prisma, active.id)
  assert.equal(points, 42)

  const logRow = await prisma.adminChangeLog.findFirst({
    where: { area: 'DailyStreak', key: 'grantDayCredit' },
    orderBy: { createdAt: 'desc' }
  })
  assert.ok(logRow)
  assert.equal(logRow.userId, admin.id)
  assert.equal(JSON.parse(logRow.newValue).date, date)

  // Pin the exact boundary `date` resolved to — 8pm Chicago on `date` itself, never the day
  // before. Computed independently here (not by importing getChicagoDailyBoundary and feeding it
  // noon, which is the exact bug this guards against) so a regression that goes back to resolving
  // the wrong day can't silently pass by reusing the same mistake on both sides.
  const expectedBoundary = DateTime.fromISO(date, { zone: 'America/Chicago' }).set({ hour: 20, minute: 0, second: 0, millisecond: 0 }).toUTC().toJSDate()
  assert.equal(new Date(JSON.parse(logRow.newValue).boundary).getTime(), expectedBoundary.getTime())

  // Re-running for the SAME date must not double-credit the same player again.
  const res2 = await api.call('post', '/api/admin/daily-streak-grant-day', { userId: admin.id, body: { date } })
  assert.equal(res2.status, 200)
  const activeAfterSecond = await prisma.user.findUnique({ where: { id: active.id }, select: { dailyStreakCount: true } })
  assert.equal(activeAfterSecond.dailyStreakCount, 1)
  const pointsAfterSecond = await pointsOf(prisma, active.id)
  assert.equal(pointsAfterSecond, 42)
})

run('grant-day never rewinds a player who has already progressed past the chosen (historical) boundary', async () => {
  const admin = await mkAdmin(prisma)
  const player = await mkUser(prisma)
  const todayBoundary = getChicagoDailyBoundary(new Date())
  // Simulate a player already settled for TODAY (count 5, lastBoundary = tonight's real
  // boundary) before an admin reaches for the bulk tool to credit a day further in the past —
  // e.g. an outage noticed a few days late. That historical day must be a no-op for this
  // player: crediting it would otherwise derive streakDay from their CURRENT count (6) and
  // stamp dailyStreakLastBoundary backward to the older date, corrupting both.
  await prisma.user.update({ where: { id: player.id }, data: { dailyStreakCount: 5, dailyStreakLastBoundary: todayBoundary } })

  const yesterday = DateTime.now().setZone('America/Chicago').minus({ days: 1 }).toISODate()
  const res = await api.call('post', '/api/admin/daily-streak-grant-day', { userId: admin.id, body: { date: yesterday } })
  assert.equal(res.status, 200)

  const after = await prisma.user.findUnique({ where: { id: player.id }, select: { dailyStreakCount: true, dailyStreakLastBoundary: true } })
  assert.equal(after.dailyStreakCount, 5)
  assert.equal(after.dailyStreakLastBoundary.getTime(), todayBoundary.getTime())
})
