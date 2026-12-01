// server/api/cmoon/[id]/poll-nominate.post.js
// A member of this cMoon submits a free-text nomination for this cMoon's NOMINATION-mode poll
// during its submission window (e.g. "nominate a cartoon character"). One nomination per user per
// poll (CMoonPollNomination.@@unique([pollId, userId])) — the insert is the guard, same convention
// as poll-vote.post.js's one-vote-per-user constraint. A nomination whose (case-insensitive,
// whitespace-collapsed) text matches an existing option's merges into that option instead of
// creating a near-duplicate — guarded by CMoonPollOption.@@unique([pollId, normalizedLabel]), not
// just a pre-read check, so two members submitting "SpongeBob" at the same instant can never both
// win a create race and end up as two separate options.
//
// Deliberately NOT wrapped in a single db.$transaction: Postgres marks a transaction aborted the
// moment any statement inside it errors, so recovering from the option-create's P2002 by running
// a follow-up query in the SAME transaction would itself fail ("current transaction is aborted").
// Each step below is its own independent statement instead — safe here because the final
// nomination insert has its own unique-constraint guard against a double-submit by this user, so
// nothing can be double-counted even without one wrapping transaction.
import { defineEventHandler, readBody, createError } from 'h3'
import { prisma as db } from '@/server/prisma'
import { assertSameOrigin } from '@/server/utils/requireAdmin'
import { isCMoonMember, resolveNominationPollPhase, sanitizeNominationText, normalizeNominationKey, isValidNominationText } from '@/server/utils/cmoonPoll'

// A big, active cMoon could otherwise grow an unbounded number of distinct nominated options —
// CMoonPage.vue renders every option as a voting button once voting opens, so an uncapped list
// would make that UI unusably long. This is a soft cap (a race between two concurrent brand-new
// nominations can push the count slightly past it), which is fine: it only needs to keep the list
// from growing without bound, not enforce an exact ceiling.
const MAX_NOMINATION_OPTIONS = 40

export default defineEventHandler(async (event) => {
  const userId = event.context.userId
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  assertSameOrigin(event)

  const cMoonId = event.context.params?.id
  if (!cMoonId) throw createError({ statusCode: 400, statusMessage: 'Missing cMoon id' })

  const body = await readBody(event)
  const text = sanitizeNominationText(body?.text)
  if (!isValidNominationText(text)) throw createError({ statusCode: 400, statusMessage: 'A nomination is required' })

  const [me, poll] = await Promise.all([
    db.user.findUnique({ where: { id: userId }, select: { banned: true, active: true, cMoonId: true } }),
    db.cMoonPoll.findUnique({
      where: { cMoonId },
      select: {
        id: true,
        mode: true,
        submissionOpensAt: true,
        submissionClosesAt: true,
        votingOpensAt: true,
        votingClosesAt: true,
      },
    }),
  ])
  if (!me || me.banned || me.active === false) throw createError({ statusCode: 403, statusMessage: 'Account not eligible' })
  if (!poll) throw createError({ statusCode: 404, statusMessage: 'This cMoon has no active poll' })
  if (poll.mode !== 'NOMINATION') throw createError({ statusCode: 400, statusMessage: 'This poll does not accept nominations' })
  if (!isCMoonMember(me, cMoonId)) throw createError({ statusCode: 403, statusMessage: 'Only members of this cMoon can submit a nomination' })

  const phase = resolveNominationPollPhase(poll)
  if (phase !== 'nominating') {
    const message = {
      not_configured: 'Nominations are not open yet',
      not_started: 'Nominations haven’t opened yet',
      voting_pending: 'Nominations have closed — voting hasn’t started yet',
      voting: 'Nominations have closed — voting is open',
      ended: 'This poll has ended',
    }[phase] || 'Nominations are not currently open for this poll'
    throw createError({ statusCode: 400, statusMessage: message })
  }

  const normalizedLabel = normalizeNominationKey(text)

  let option = await db.cMoonPollOption.findUnique({
    where: { pollId_normalizedLabel: { pollId: poll.id, normalizedLabel } },
    select: { id: true, label: true },
  })

  if (!option) {
    const optionCount = await db.cMoonPollOption.count({ where: { pollId: poll.id } })
    if (optionCount >= MAX_NOMINATION_OPTIONS) {
      throw createError({ statusCode: 400, statusMessage: `This poll has reached its limit of ${MAX_NOMINATION_OPTIONS} nominations` })
    }
    try {
      option = await db.cMoonPollOption.create({
        data: { pollId: poll.id, label: text, normalizedLabel, submittedByUserId: userId },
        select: { id: true, label: true },
      })
    } catch (err) {
      if (err?.code !== 'P2002') throw err
      // Someone else's nomination with the same normalized text won the create race (between our
      // lookup above and this insert) — merge into their option instead of failing this submission.
      option = await db.cMoonPollOption.findUniqueOrThrow({
        where: { pollId_normalizedLabel: { pollId: poll.id, normalizedLabel } },
        select: { id: true, label: true },
      })
    }
  }

  try {
    const nomination = await db.cMoonPollNomination.create({
      data: { pollId: poll.id, optionId: option.id, userId, text },
      select: { id: true, text: true, optionId: true },
    })
    return { ok: true, nomination: { ...nomination, option } }
  } catch (err) {
    if (err?.code === 'P2002') {
      throw createError({ statusCode: 409, statusMessage: 'You’ve already submitted a nomination for this poll' })
    }
    throw err
  }
})
