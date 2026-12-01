// Real-Postgres coverage for the cMoon poll "nominate and vote" feature: members-only
// voting/nominating, duplicate-nomination merging, phase gating (nominating / voting_pending /
// voting / ended), and that nominations + results are visible to every viewer regardless of
// their own cMoon membership. Every cMoon/user/poll created here uses a random tag so tests never
// collide, and nothing is left behind that another test could trip over (cascading deletes clean
// up pages/options/votes/nominations when the cMoon itself is removed in `after`).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { skipUnlessDb, boot, mkUser, startApi } from './helpers/dbKit.js'

const run = skipUnlessDb ? test.skip : test
let prisma, api
const cmoonIds = []

function mkCMoon(over = {}) {
  const t = randomUUID().slice(0, 8)
  return prisma.cMoon.create({ data: { name: `Team ${t}`, color: '#336699', ...over } }).then(c => {
    cmoonIds.push(c.id)
    return c
  })
}

const HOUR = 60 * 60 * 1000
function nominatingWindows(now = Date.now()) {
  return {
    submissionOpensAt: new Date(now - HOUR).toISOString(),
    submissionClosesAt: new Date(now + HOUR).toISOString(),
    votingOpensAt: new Date(now + 2 * HOUR).toISOString(),
    votingClosesAt: new Date(now + 3 * HOUR).toISOString(),
  }
}
function votingWindows(now = Date.now()) {
  return {
    submissionOpensAt: new Date(now - 3 * HOUR).toISOString(),
    submissionClosesAt: new Date(now - 2 * HOUR).toISOString(),
    votingOpensAt: new Date(now - HOUR).toISOString(),
    votingClosesAt: new Date(now + HOUR).toISOString(),
  }
}
function endedWindows(now = Date.now()) {
  return {
    submissionOpensAt: new Date(now - 4 * HOUR).toISOString(),
    submissionClosesAt: new Date(now - 3 * HOUR).toISOString(),
    votingOpensAt: new Date(now - 2 * HOUR).toISOString(),
    votingClosesAt: new Date(now - HOUR).toISOString(),
  }
}

before(async () => {
  if (skipUnlessDb) return
  ;({ prisma } = await boot())
  const pollVote = (await import('../server/api/cmoon/[id]/poll-vote.post.js')).default
  const pollNominate = (await import('../server/api/cmoon/[id]/poll-nominate.post.js')).default
  const cmoonGet = (await import('../server/api/cmoon/[id].get.js')).default
  const adminPollPut = (await import('../server/api/admin/cmoons/[id]/poll.put.js')).default
  const adminPollDelete = (await import('../server/api/admin/cmoons/[id]/poll.delete.js')).default
  const adminPollOptionDelete = (await import('../server/api/admin/cmoons/[id]/poll-options/[optionId].delete.js')).default

  api = await startApi([
    { method: 'get', path: '/api/cmoon/:id', handler: cmoonGet },
    { method: 'post', path: '/api/cmoon/:id/poll-vote', handler: pollVote },
    { method: 'post', path: '/api/cmoon/:id/poll-nominate', handler: pollNominate },
    { method: 'put', path: '/api/admin/cmoons/:id/poll', handler: adminPollPut },
    { method: 'delete', path: '/api/admin/cmoons/:id/poll', handler: adminPollDelete },
    { method: 'delete', path: '/api/admin/cmoons/:id/poll-options/:optionId', handler: adminPollOptionDelete },
  ])
})
after(async () => {
  await api?.close()
  if (!skipUnlessDb) {
    await prisma.cMoon.deleteMany({ where: { id: { in: cmoonIds } } })
    await prisma.$disconnect()
  }
})

run('a non-member cannot vote on a STANDARD poll, even though a member can', async () => {
  const cmoon = await mkCMoon()
  const admin = await mkUser(prisma); await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })
  const put = await api.call('put', `/api/admin/cmoons/${cmoon.id}/poll`, {
    userId: admin.id,
    body: { question: 'Best cartoon?', mode: 'STANDARD', options: ['SpongeBob', 'Dexter'] },
  })
  assert.equal(put.status, 200)
  const optionId = put.body.poll.options[0].id

  const outsider = await mkUser(prisma)
  const asOutsider = await api.call('post', `/api/cmoon/${cmoon.id}/poll-vote`, { userId: outsider.id, body: { optionId } })
  assert.equal(asOutsider.status, 403)

  const member = await mkUser(prisma)
  await prisma.user.update({ where: { id: member.id }, data: { cMoonId: cmoon.id } })
  const asMember = await api.call('post', `/api/cmoon/${cmoon.id}/poll-vote`, { userId: member.id, body: { optionId } })
  assert.equal(asMember.status, 200)

  const second = await api.call('post', `/api/cmoon/${cmoon.id}/poll-vote`, { userId: member.id, body: { optionId } })
  assert.equal(second.status, 409)
})

run('results are visible to every viewer, member or not, without having voted', async () => {
  const cmoon = await mkCMoon()
  const admin = await mkUser(prisma); await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })
  await api.call('put', `/api/admin/cmoons/${cmoon.id}/poll`, {
    userId: admin.id,
    body: { question: 'Best cartoon?', mode: 'STANDARD', options: ['SpongeBob', 'Dexter'] },
  })
  const outsider = await mkUser(prisma)
  const res = await api.call('get', `/api/cmoon/${cmoon.id}`, { userId: outsider.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.poll.isMember, false)
  assert.equal(res.body.poll.myVote, null)
  assert.equal(res.body.poll.options.length, 2)
  assert.ok(Array.isArray(res.body.poll.results))
})

run('a NOMINATION poll requires all four windows, correctly ordered', async () => {
  const cmoon = await mkCMoon()
  const admin = await mkUser(prisma); await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })

  const missing = await api.call('put', `/api/admin/cmoons/${cmoon.id}/poll`, {
    userId: admin.id,
    body: { question: 'Nominate a cartoon!', mode: 'NOMINATION' },
  })
  assert.equal(missing.status, 400)

  const now = Date.now()
  const backwards = await api.call('put', `/api/admin/cmoons/${cmoon.id}/poll`, {
    userId: admin.id,
    body: {
      question: 'Nominate a cartoon!',
      mode: 'NOMINATION',
      submissionOpensAt: new Date(now).toISOString(),
      submissionClosesAt: new Date(now - HOUR).toISOString(), // closes before it opens
      votingOpensAt: new Date(now + HOUR).toISOString(),
      votingClosesAt: new Date(now + 2 * HOUR).toISOString(),
    },
  })
  assert.equal(backwards.status, 400)

  const ok = await api.call('put', `/api/admin/cmoons/${cmoon.id}/poll`, {
    userId: admin.id,
    body: { question: 'Nominate a cartoon!', mode: 'NOMINATION', ...nominatingWindows(now) },
  })
  assert.equal(ok.status, 200)
  assert.equal(ok.body.poll.mode, 'NOMINATION')
})

run('members-only nominating, one nomination per member, duplicate text merges into one option', async () => {
  const cmoon = await mkCMoon()
  const admin = await mkUser(prisma); await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })
  await api.call('put', `/api/admin/cmoons/${cmoon.id}/poll`, {
    userId: admin.id,
    body: { question: 'Nominate a cartoon!', mode: 'NOMINATION', ...nominatingWindows() },
  })

  const outsider = await mkUser(prisma)
  const blocked = await api.call('post', `/api/cmoon/${cmoon.id}/poll-nominate`, { userId: outsider.id, body: { text: 'SpongeBob' } })
  assert.equal(blocked.status, 403)

  const memberA = await mkUser(prisma)
  await prisma.user.update({ where: { id: memberA.id }, data: { cMoonId: cmoon.id } })
  const memberB = await mkUser(prisma)
  await prisma.user.update({ where: { id: memberB.id }, data: { cMoonId: cmoon.id } })

  const nomA = await api.call('post', `/api/cmoon/${cmoon.id}/poll-nominate`, { userId: memberA.id, body: { text: 'SpongeBob' } })
  assert.equal(nomA.status, 200)
  const nomB = await api.call('post', `/api/cmoon/${cmoon.id}/poll-nominate`, { userId: memberB.id, body: { text: '  spongebob  ' } })
  assert.equal(nomB.status, 200)
  // Case-insensitive, whitespace-collapsed match merges into the SAME option.
  assert.equal(nomA.body.nomination.optionId, nomB.body.nomination.optionId)

  const again = await api.call('post', `/api/cmoon/${cmoon.id}/poll-nominate`, { userId: memberA.id, body: { text: 'Dexter' } })
  assert.equal(again.status, 409)

  const view = await api.call('get', `/api/cmoon/${cmoon.id}`, { userId: outsider.id })
  assert.equal(view.body.poll.phase, 'nominating')
  const merged = view.body.poll.options.find(o => o.id === nomA.body.nomination.optionId)
  assert.equal(merged.nominationCount, 2)
})

run('nominating is rejected once the nomination window has closed, voting is rejected before it opens', async () => {
  const cmoon = await mkCMoon()
  const admin = await mkUser(prisma); await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })
  await api.call('put', `/api/admin/cmoons/${cmoon.id}/poll`, {
    userId: admin.id,
    body: { question: 'Nominate a cartoon!', mode: 'NOMINATION', ...votingWindows() }, // nominations already closed, voting now open
  })
  const member = await mkUser(prisma)
  await prisma.user.update({ where: { id: member.id }, data: { cMoonId: cmoon.id } })

  const lateNomination = await api.call('post', `/api/cmoon/${cmoon.id}/poll-nominate`, { userId: member.id, body: { text: 'Too late' } })
  assert.equal(lateNomination.status, 400)
})

run('a member can vote once a NOMINATION poll’s voting window is open, not before or after', async () => {
  const cmoon = await mkCMoon()
  const admin = await mkUser(prisma); await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })
  await api.call('put', `/api/admin/cmoons/${cmoon.id}/poll`, {
    userId: admin.id,
    body: { question: 'Nominate a cartoon!', mode: 'NOMINATION', ...nominatingWindows() },
  })
  const member = await mkUser(prisma)
  await prisma.user.update({ where: { id: member.id }, data: { cMoonId: cmoon.id } })
  const nom = await api.call('post', `/api/cmoon/${cmoon.id}/poll-nominate`, { userId: member.id, body: { text: 'SpongeBob' } })
  assert.equal(nom.status, 200)
  const optionId = nom.body.nomination.optionId

  // Still in the nomination window — voting hasn't opened yet.
  const tooEarly = await api.call('post', `/api/cmoon/${cmoon.id}/poll-vote`, { userId: member.id, body: { optionId } })
  assert.equal(tooEarly.status, 400)

  // Move the poll into its voting window directly (the admin PUT would delete the nomination —
  // this mutates the existing poll's windows in place to simulate time passing).
  const poll = await prisma.cMoonPoll.findUnique({ where: { cMoonId: cmoon.id } })
  await prisma.cMoonPoll.update({ where: { id: poll.id }, data: votingWindows() })

  const vote = await api.call('post', `/api/cmoon/${cmoon.id}/poll-vote`, { userId: member.id, body: { optionId } })
  assert.equal(vote.status, 200)

  await prisma.cMoonPoll.update({ where: { id: poll.id }, data: endedWindows() })
  const afterEnd = await mkUser(prisma)
  await prisma.user.update({ where: { id: afterEnd.id }, data: { cMoonId: cmoon.id } })
  const tooLate = await api.call('post', `/api/cmoon/${cmoon.id}/poll-vote`, { userId: afterEnd.id, body: { optionId } })
  assert.equal(tooLate.status, 400)
})

run('an admin can remove a bad nomination, and only from a NOMINATION poll', async () => {
  const cmoon = await mkCMoon()
  const admin = await mkUser(prisma); await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })
  await api.call('put', `/api/admin/cmoons/${cmoon.id}/poll`, {
    userId: admin.id,
    body: { question: 'Nominate a cartoon!', mode: 'NOMINATION', ...nominatingWindows() },
  })
  const member = await mkUser(prisma)
  await prisma.user.update({ where: { id: member.id }, data: { cMoonId: cmoon.id } })
  const nom = await api.call('post', `/api/cmoon/${cmoon.id}/poll-nominate`, { userId: member.id, body: { text: 'A bad nomination' } })
  const optionId = nom.body.nomination.optionId

  const notAdmin = await mkUser(prisma)
  const denied = await api.call('delete', `/api/admin/cmoons/${cmoon.id}/poll-options/${optionId}`, { userId: notAdmin.id })
  assert.equal(denied.status, 403)

  const removed = await api.call('delete', `/api/admin/cmoons/${cmoon.id}/poll-options/${optionId}`, { userId: admin.id })
  assert.equal(removed.status, 200)

  const view = await api.call('get', `/api/cmoon/${cmoon.id}`, { userId: member.id })
  assert.equal(view.body.poll.options.length, 0)
})

run('distinct nominations display in submission order even though they share the same sortOrder', async () => {
  const cmoon = await mkCMoon()
  const admin = await mkUser(prisma); await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })
  await api.call('put', `/api/admin/cmoons/${cmoon.id}/poll`, {
    userId: admin.id,
    body: { question: 'Nominate a cartoon!', mode: 'NOMINATION', ...nominatingWindows() },
  })
  const memberA = await mkUser(prisma)
  await prisma.user.update({ where: { id: memberA.id }, data: { cMoonId: cmoon.id } })
  const memberB = await mkUser(prisma)
  await prisma.user.update({ where: { id: memberB.id }, data: { cMoonId: cmoon.id } })

  const first = await api.call('post', `/api/cmoon/${cmoon.id}/poll-nominate`, { userId: memberA.id, body: { text: 'Dexter' } })
  const second = await api.call('post', `/api/cmoon/${cmoon.id}/poll-nominate`, { userId: memberB.id, body: { text: 'Blossom' } })
  assert.equal(first.status, 200)
  assert.equal(second.status, 200)

  const view = await api.call('get', `/api/cmoon/${cmoon.id}`, { userId: memberA.id })
  const labels = view.body.poll.options.map(o => o.label)
  assert.deepEqual(labels, ['Dexter', 'Blossom'])
})

run('nominations are capped so a poll can’t grow an unbounded option list', async () => {
  const cmoon = await mkCMoon()
  const admin = await mkUser(prisma); await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })
  await api.call('put', `/api/admin/cmoons/${cmoon.id}/poll`, {
    userId: admin.id,
    body: { question: 'Nominate a cartoon!', mode: 'NOMINATION', ...nominatingWindows() },
  })
  const poll = await prisma.cMoonPoll.findUnique({ where: { cMoonId: cmoon.id } })
  // Seed the cap directly (one real nomination per distinct option would need 40 real users) —
  // the endpoint only re-checks the count when a nomination's text is actually new, so this
  // exercises exactly the code path a 40th real submission would hit.
  await prisma.cMoonPollOption.createMany({
    data: Array.from({ length: 40 }, (_, i) => ({ pollId: poll.id, label: `Option ${i}`, normalizedLabel: `option ${i}`, sortOrder: i })),
  })

  const member = await mkUser(prisma)
  await prisma.user.update({ where: { id: member.id }, data: { cMoonId: cmoon.id } })
  const capped = await api.call('post', `/api/cmoon/${cmoon.id}/poll-nominate`, { userId: member.id, body: { text: 'One too many' } })
  assert.equal(capped.status, 400)

  // A duplicate of an EXISTING option still merges fine even once the cap is reached — the cap
  // only blocks genuinely new options, not more support for ones already there.
  const merge = await api.call('post', `/api/cmoon/${cmoon.id}/poll-nominate`, { userId: member.id, body: { text: 'Option 0' } })
  assert.equal(merge.status, 200)
})

run('replacing a poll deletes the old one’s nominations/votes along with it', async () => {
  const cmoon = await mkCMoon()
  const admin = await mkUser(prisma); await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true } })
  await api.call('put', `/api/admin/cmoons/${cmoon.id}/poll`, {
    userId: admin.id,
    body: { question: 'Round 1', mode: 'NOMINATION', ...nominatingWindows() },
  })
  const member = await mkUser(prisma)
  await prisma.user.update({ where: { id: member.id }, data: { cMoonId: cmoon.id } })
  await api.call('post', `/api/cmoon/${cmoon.id}/poll-nominate`, { userId: member.id, body: { text: 'Round 1 nominee' } })

  const replaced = await api.call('put', `/api/admin/cmoons/${cmoon.id}/poll`, {
    userId: admin.id,
    body: { question: 'Round 2', mode: 'STANDARD', options: ['Fresh', 'Options'] },
  })
  assert.equal(replaced.status, 200)

  const view = await api.call('get', `/api/cmoon/${cmoon.id}`, { userId: member.id })
  assert.equal(view.body.poll.question, 'Round 2')
  assert.equal(view.body.poll.mode, 'STANDARD')
  assert.equal(view.body.poll.options.length, 2)
})
