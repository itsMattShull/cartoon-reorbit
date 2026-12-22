// prisma/restoreDailyStreaks.js
// One-off: restores Daily Streaks wiped by the 8:05pm CST run on 2026-12-21.
//
// Why they were wiped: for almost the whole streak day the two game points pools were merged into one, then
// were split again about 75 minutes before the run. Players who had filled the single pool were judged against
// two, and reset.
//
// Who is restored: players reset by that run who had logged in, done their cZone visits and earned at least one
// pool's cap in game points in total (what the checklist asked for while the pools were merged).
//
// The lost count isn't stored anywhere, so it is rebuilt from the activity logs (and DailyStreakClaim rows,
// which record the real count on reward days). Restored players are put in the normal "waiting on
// Winwheel/Lotto" state, so the usual cron adds the Dec 21 day and grants any reward, or resets them if they
// miss those two tasks.
//
// Run before 8:05pm CST on 2026-12-22. After that run it finds nobody.
//
// Usage:
//   node prisma/restoreDailyStreaks.js          # preview, changes nothing
//   node prisma/restoreDailyStreaks.js --apply  # restore

import { Prisma } from '@prisma/client'
import { pathToFileURL } from 'node:url'
import { prisma } from '../server/prisma.js'
import { getChicagoDailyBoundary, getChicagoMorningWindowStart, addOneChicagoDay } from '../server/utils/dailyTaskWindows.js'
import { fetchTaskConfig, computeBatchMorningCompleteness } from '../server/utils/dailyTaskStatus.js'
import { COMBAT_POOL_GAME_NAMES } from '../server/utils/gamePoints.js'

const RESET_BOUNDARY = new Date('2026-12-22T02:00:00Z') // 8pm CST Dec 21
const MERGE_STARTED = new Date('2026-12-21T02:00:00Z')  // 8pm CST Dec 20
const FEATURE_LIVE = new Date('2026-11-24T02:00:00Z')   // no streak day can end before this

const previousBoundary = (b) => getChicagoDailyBoundary(new Date(b.getTime() - 1))

/** Ids from `userIds` whose 8pm tasks were done for the day ending at `end`. */
async function eveningComplete(db, userIds, end, config) {
  const start = previousBoundary(end)
  const rows = await db.$queryRaw`
    SELECT u.id,
      EXISTS (SELECT 1 FROM "PointsLog" p WHERE p."userId" = u.id AND p."method" = 'Daily Login'
        AND p."createdAt" >= ${start} AND p."createdAt" < ${end}) AS login,
      (SELECT COUNT(*)::int FROM "PointsLog" p WHERE p."userId" = u.id AND p."method" = 'cZone Visit'
        AND p."createdAt" >= ${start} AND p."createdAt" < ${end}) AS czone,
      (SELECT COALESCE(SUM(g."points"), 0)::int FROM "GamePointLog" g WHERE g."userId" = u.id
        AND g."createdAt" >= ${start} AND g."createdAt" < ${end}
        AND (g."gameName" IS NULL OR g."gameName" NOT IN (${Prisma.join(COMBAT_POOL_GAME_NAMES)}))) AS arcade,
      (SELECT COALESCE(SUM(g."points"), 0)::int FROM "GamePointLog" g WHERE g."userId" = u.id
        AND g."createdAt" >= ${start} AND g."createdAt" < ${end}
        AND g."gameName" IN (${Prisma.join(COMBAT_POOL_GAME_NAMES)})) AS combat
    FROM "User" u WHERE u.id IN (${Prisma.join(userIds)})
  `
  const { czoneVisitMaxPerDay: czone, dailyPointLimit: arcadeCap, tkoDailyPointLimit: combatCap } = config
  const separate = (r) => (arcadeCap <= 0 || r.arcade >= arcadeCap) && (combatCap <= 0 || r.combat >= combatCap)
  const merged = (r) => arcadeCap <= 0 || r.arcade + r.combat >= arcadeCap
  // The reset day was played with one pool. The day before may have been judged either way, so accept either.
  const gamesDone =
    end.getTime() === RESET_BOUNDARY.getTime() ? merged
    : end.getTime() === MERGE_STARTED.getTime() ? (r) => separate(r) || merged(r)
    : separate
  return new Set(rows.filter(r => r.login && (czone <= 0 || r.czone >= czone) && gamesDone(r)).map(r => r.id))
}

/** Returns [{ id, username, streak }] — `streak` is the count each player had going into Dec 21. */
export async function findStreaksToRestore(db) {
  const config = await fetchTaskConfig(db)
  const reset = await db.user.findMany({
    where: { dailyStreakCount: 0, dailyStreakLastBoundary: RESET_BOUNDARY, dailyStreakPendingBoundary: null },
    select: { id: true, username: true }
  })
  if (!reset.length) return []

  const eligible = await eveningComplete(db, reset.map(u => u.id), RESET_BOUNDARY, config)
  const streaks = new Map([...eligible].map(id => [id, 0]))
  let open = [...eligible]

  for (let end = previousBoundary(RESET_BOUNDARY); open.length && end >= FEATURE_LIVE; end = previousBoundary(end)) {
    // A reward claim on this day is the real stored count: use it and stop walking back.
    const claims = await db.dailyStreakClaim.findMany({ where: { userId: { in: open }, boundary: end } })
    for (const c of claims) streaks.set(c.userId, streaks.get(c.userId) + c.streakDay)
    const claimed = new Set(claims.map(c => c.userId))
    open = open.filter(id => !claimed.has(id))
    if (!open.length) break

    const morningStart = getChicagoMorningWindowStart(new Date(end.getTime() - 1))
    const [evening, morning] = await Promise.all([
      eveningComplete(db, open, end, config),
      computeBatchMorningCompleteness(db, open, { morningWindowStart: morningStart, morningWindowEnd: addOneChicagoDay(morningStart), config })
    ])
    open = open.filter(id => evening.has(id) && morning.get(id))
    for (const id of open) streaks.set(id, streaks.get(id) + 1)
  }

  return reset.filter(u => eligible.has(u.id)).map(u => ({ ...u, streak: streaks.get(u.id) }))
}

export async function restoreStreaks(db, list) {
  let restored = 0
  for (const { id, streak } of list) {
    const res = await db.user.updateMany({
      // Re-checked so a player the cron has since touched is left alone.
      where: { id, dailyStreakCount: 0, dailyStreakLastBoundary: RESET_BOUNDARY, dailyStreakPendingBoundary: null },
      data: {
        dailyStreakCount: streak,
        dailyStreakLastBoundary: previousBoundary(RESET_BOUNDARY),
        dailyStreakPendingBoundary: RESET_BOUNDARY
      }
    })
    restored += res.count
  }
  return restored
}

async function main() {
  const apply = process.argv.includes('--apply')
  const totalReset = await prisma.user.count({ where: { dailyStreakCount: 0, dailyStreakLastBoundary: RESET_BOUNDARY } })
  const list = await findStreaksToRestore(prisma)
  console.log(`${totalReset} player(s) were at 0 after the Dec 21 run; ${list.length} of them qualify for a restore.`)
  console.table(list.sort((a, b) => b.streak - a.streak).map(u => ({ username: u.username, streakBeforeDec21: u.streak })))
  if (!apply) return console.log('Preview only. Run again with --apply to restore.')
  console.log(`Restored ${await restoreStreaks(prisma, list)} player(s).`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main()
    .catch(err => { console.error(err); process.exitCode = 1 })
    .finally(() => prisma.$disconnect())
}
