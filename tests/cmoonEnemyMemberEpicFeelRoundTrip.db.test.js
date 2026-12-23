// Regression coverage for a bug where saving a cMoon Enemy Member's "Epic feel — long-fight
// escalation" settings (server/utils/cmoonEnemy.js's parseMemberBody, PUT'd via
// server/api/admin/cmoon-enemy-members/[id].put.js) appeared to be silently cleared the next
// time the admin reopened that member for editing. The save path was never the bug — PUT
// persists every one of these fields correctly — but the list GET
// (server/api/admin/cmoon-enemy-members.get.js), the ONLY source components/newsite/
// AdminCMoonEnemies.vue's startEditMember() reads from to repopulate the edit form, never
// included any of them in its response shape. This asserts the full round trip: PUT, then GET,
// then every epic-feel field comes back exactly as saved.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  const membersPut = (await import('../server/api/admin/cmoon-enemy-members/[id].put.js')).default
  const membersGet = (await import('../server/api/admin/cmoon-enemy-members.get.js')).default
  api = await startApi([
    { method: 'put', path: '/api/admin/cmoon-enemy-members/:id', handler: membersPut },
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
  return p.cMoonEnemyMember.create({ data: { factionId: faction.id, name: `Goon ${Math.random().toString(36).slice(2, 8)}` } })
}

const EPIC_FEEL_BODY = {
  raidPhasesEnabled: true, raidPhaseAttackChanceStep: 22, raidPhaseBaseDamageStep: 3, raidPhaseStaggerRounds: 4, raidPhaseStaggerDamageBonus: 5,
  raidMomentumEnabled: true, raidMomentumHitsToCharge: 30, raidMomentumDamageBonus: 7, raidMomentumDurationRounds: 6,
  raidEnrageEnabled: true, raidEnrageAfterRounds: 40, raidEnrageAttackChanceStep: 18, raidEnrageBaseDamageStep: 9,
  raidUltimateEnabled: true, raidUltimateEveryRounds: 15, raidUltimateBaseDamage: 11, raidUltimateTelegraphRounds: 2,
  raidTeamComboEnabled: true, raidTeamComboMinHitters: 5, raidTeamComboBonusDamage: 13,
  raidDamageBonus: 8, raidMilestonesEnabled: true,
  // Party-size HP/reward scaling — same "snapshotted admin toggle+value, round-trips through
  // PUT/GET unchanged" shape as every epic-feel field above, just added after they shipped.
  raidSizeScalingEnabled: false, raidSizeScalingMinPercent: 35,
}

run('PUT persists every epic-feel field, and GET\'s list response includes all of them unchanged', async () => {
  const admin = await mkAdmin(prisma)
  const member = await mkMember(prisma)

  const put = await api.call('put', `/api/admin/cmoon-enemy-members/${member.id}`, {
    userId: admin.id,
    body: { factionId: member.factionId, name: member.name, maxHp: member.maxHp, battleMode: 'PER_PLAYER', ...EPIC_FEEL_BODY },
  })
  assert.equal(put.status, 200)

  const list = await api.call('get', '/api/admin/cmoon-enemy-members', { userId: admin.id })
  assert.equal(list.status, 200)
  const row = list.body.members.find(m => m.id === member.id)
  assert.ok(row, 'saved member must be in the list')

  for (const [key, expected] of Object.entries(EPIC_FEEL_BODY)) {
    assert.equal(row[key], expected, `GET response field "${key}" should round-trip what PUT just saved`)
  }
})

run('a second, unrelated PUT (e.g. just a rename) never resets the epic-feel fields already saved', async () => {
  const admin = await mkAdmin(prisma)
  const member = await mkMember(prisma)

  await api.call('put', `/api/admin/cmoon-enemy-members/${member.id}`, {
    userId: admin.id,
    body: { factionId: member.factionId, name: member.name, maxHp: member.maxHp, battleMode: 'PER_PLAYER', ...EPIC_FEEL_BODY },
  })

  // Mirrors a real edit-and-resave cycle from the admin form: every OTHER field is resent
  // (parseMemberBody's own `field()` helper only falls back to the existing DB value when a key
  // is missing from the body entirely, not when the whole epic-feel block is simply absent from
  // a differently-shaped caller), but this body omits the epic-feel keys, same as any caller that
  // doesn't send them.
  const rename = await api.call('put', `/api/admin/cmoon-enemy-members/${member.id}`, {
    userId: admin.id,
    body: { factionId: member.factionId, name: `${member.name} renamed`, maxHp: member.maxHp, battleMode: 'PER_PLAYER' },
  })
  assert.equal(rename.status, 200)

  const list = await api.call('get', '/api/admin/cmoon-enemy-members', { userId: admin.id })
  const row = list.body.members.find(m => m.id === member.id)
  assert.equal(row.name, `${member.name} renamed`)
  for (const [key, expected] of Object.entries(EPIC_FEEL_BODY)) {
    assert.equal(row[key], expected, `field "${key}" must survive an unrelated resave`)
  }
})
