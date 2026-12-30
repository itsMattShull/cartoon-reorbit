// Real-Postgres coverage for notifyRaidStartingByUserIds (server/utils/discord.js) — the Discord
// DM telling every still-present raid participant that their lobby just moved into live combat
// (cmoonRaidSocket.js's startCombat calls this directly; this file tests the notifier in
// isolation rather than driving the full socket lifecycle). Mocking pattern copied from
// tests/ogGtoonAsyncGames.db.test.js's own withDiscord helper.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test

let prisma, notifyRaidStartingByUserIds
const prevOfficialUsername = process.env.OFFICIAL_USERNAME

before(async () => {
  if (skipUnlessDb) return
  // Randomized per file, same reasoning as tests/recyclonEmptyEndpoint.db.test.js's own
  // before() comment: OFFICIAL_USERNAME's default resolves to one fixed username, and
  // User.username is globally unique — a literal shared value would collide with every other
  // test file's own "official account" fixture when files run concurrently against one DB.
  process.env.OFFICIAL_USERNAME = `official_${Math.random().toString(36).slice(2, 8)}`
  ;({ prisma } = await boot())
  ;({ notifyRaidStartingByUserIds } = await import('../server/utils/discord.js'))
})
after(async () => {
  if (!skipUnlessDb) await prisma.$disconnect()
  process.env.OFFICIAL_USERNAME = prevOfficialUsername
})

/** Replaces fetch for the duration of `fn`: records every DM (by recipient discord id). */
async function withDiscord(fn) {
  const real = globalThis.fetch
  const oldToken = process.env.BOT_TOKEN
  const dms = []
  process.env.BOT_TOKEN = 'test-token'
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url)
    if (u.endsWith('/users/@me/channels')) return { ok: true, status: 200, json: async () => ({ id: `dm-${JSON.parse(opts.body).recipient_id}` }) }
    if (u.includes('/messages')) {
      dms.push({ to: u.split('/channels/')[1].split('/')[0].replace('dm-', ''), text: JSON.parse(opts.body).content })
      return { ok: true, status: 200, json: async () => ({}) }
    }
    return real(url, opts)
  }
  try { return await fn({ dms }) } finally {
    globalThis.fetch = real
    if (oldToken === undefined) delete process.env.BOT_TOKEN; else process.env.BOT_TOKEN = oldToken
  }
}
const textsTo = (dms, user) => dms.filter(d => d.to === user.discordId).map(d => d.text)

run('DMs every participant with the enemy name and a link to the raid', async () => {
  const a = await mkUser(prisma)
  const b = await mkUser(prisma)
  await withDiscord(async ({ dms }) => {
    await notifyRaidStartingByUserIds(prisma, { raidId: 'raid-123', enemyName: 'Grumpy Bear', userIds: [a.id, b.id] })
    for (const u of [a, b]) {
      const [text] = textsTo(dms, u)
      assert.ok(text, `${u.username} was messaged`)
      assert.match(text, /Grumpy Bear/)
      assert.match(text, /\/cmoon-raid\/raid-123/)
      assert.match(text, /auto-kicked/i)
    }
    assert.equal(dms.length, 2)
  })
})

run('skips a participant who has muted raid notifications', async () => {
  const muted = await mkUser(prisma)
  await prisma.user.update({ where: { id: muted.id }, data: { muteRaidNotifications: true } })
  const notMuted = await mkUser(prisma)
  await withDiscord(async ({ dms }) => {
    await notifyRaidStartingByUserIds(prisma, { raidId: 'raid-456', enemyName: 'Boss', userIds: [muted.id, notMuted.id] })
    assert.equal(textsTo(dms, muted).length, 0)
    assert.equal(textsTo(dms, notMuted).length, 1)
  })
})

run('skips the official system account', async () => {
  const official = await mkUser(prisma, { username: process.env.OFFICIAL_USERNAME })
  const player = await mkUser(prisma)
  await withDiscord(async ({ dms }) => {
    await notifyRaidStartingByUserIds(prisma, { raidId: 'raid-789', enemyName: 'Boss', userIds: [official.id, player.id] })
    assert.equal(textsTo(dms, official).length, 0)
    assert.equal(textsTo(dms, player).length, 1)
  })
})

run('dedupes a repeated userId into a single DM', async () => {
  const a = await mkUser(prisma)
  await withDiscord(async ({ dms }) => {
    await notifyRaidStartingByUserIds(prisma, { raidId: 'raid-dup', enemyName: 'Boss', userIds: [a.id, a.id] })
    assert.equal(textsTo(dms, a).length, 1)
  })
})

run('no userIds is a no-op, never throws', async () => {
  await withDiscord(async ({ dms }) => {
    await notifyRaidStartingByUserIds(prisma, { raidId: 'raid-empty', enemyName: 'Boss', userIds: [] })
    assert.equal(dms.length, 0)
  })
})
