// server/api/trade/offers.post.js
// Creates a plain (non-counter) trade offer. Countering an existing offer goes
// through server/api/trade/offers/[id]/counter.post.js, which shares the
// validation and creation helpers in server/utils/tradeOffer.js but keeps its
// own authorization checks structurally unavoidable.
import {
  defineEventHandler,
  readBody,
  getRequestHeader,
  createError
} from 'h3'
import { prisma } from '@/server/prisma'
import {
  resolveOfferCtoons,
  resolveOfferPacks,
  validateTradeOfferInputs,
  createTradeOfferTx,
  assertOfferHasContent,
  sendTradeOfferDM,
  captureRequestMeta,
  parseTradeMessage,
  containsBannedWord,
  getBannedWords
} from '@/server/utils/tradeOffer'
import { notifyTradeOfferReceived } from '@/server/utils/notifications'

export default defineEventHandler(async (event) => {
  // 1) Authenticate user
  const cookie = getRequestHeader(event, 'cookie') || ''
  let me
  try {
    me = await $fetch('/api/auth/me', { headers: { cookie } })
  } catch {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }
  const initiatorId = me?.id
  if (!initiatorId) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }

  // 2) Parse & validate body
  const {
    recipientUsername,
    ctoonIdsRequested = [],
    ctoonIdsOffered = [],
    // Sealed packs, by TYPE and quantity: [{ packId, quantity }]. The server picks the actual copies.
    packsOffered: packsOfferedRaw = [],
    packsRequested: packsRequestedRaw = [],
    pointsOffered = 0,
    message: messageRaw
  } = await readBody(event)

  if (!recipientUsername || typeof recipientUsername !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'recipientUsername is required' })
  }

  const parsedMessage = parseTradeMessage(messageRaw)
  if (!parsedMessage.ok) {
    throw createError({ statusCode: 400, statusMessage: 'Message is too long.' })
  }
  if (parsedMessage.message && containsBannedWord(parsedMessage.message, await getBannedWords())) {
    throw createError({ statusCode: 400, statusMessage: 'Message contains a banned word or phrase.' })
  }

  const { resolvedOffered, resolvedRequested } = await resolveOfferCtoons({
    ctoonIdsOffered,
    ctoonIdsRequested
  })
  const { packsOffered, packsRequested } = resolveOfferPacks({ packsOffered: packsOfferedRaw, packsRequested: packsRequestedRaw })
  assertOfferHasContent({ resolvedOffered, resolvedRequested, pointsOffered, packsOffered, packsRequested })

  // 3) Lookup recipient
  const recipient = await prisma.user.findUnique({
    where: { username: recipientUsername },
    select: { id: true, username: true, discordId: true }
  })
  if (!recipient) {
    throw createError({ statusCode: 404, statusMessage: 'Recipient not found' })
  }

  // 4) Ownership, availability and funding
  await validateTradeOfferInputs({
    initiatorId,
    recipient,
    resolvedOffered,
    resolvedRequested,
    pointsOffered
  })

  // 5) Create the offer and lock the offered points
  const { ip: initiatorIp, userAgent: initiatorUserAgent } = captureRequestMeta(event)
  const offer = await prisma.$transaction(async (tx) => createTradeOfferTx(tx, {
    initiatorId,
    recipientId: recipient.id,
    pointsOffered,
    resolvedOffered,
    resolvedRequested,
    packsOffered,
    packsRequested,
    message: parsedMessage.message,
    initiatorIp,
    initiatorUserAgent
  }))

  // 6) Notify the recipient. Not awaited — the offer is already committed and
  // Discord's DM rate limits would otherwise stall the response for seconds.
  sendTradeOfferDM({
    recipientDiscordId: recipient.discordId,
    fromUsername: me.username,
    pointsOffered,
    offeredCount: resolvedOffered.length,
    requestedCount: resolvedRequested.length,
    offeredPackCount: offer.packsOffered,
    requestedPackCount: offer.packsRequested,
    isCounter: false
  }).catch(() => {})

  // In-app notification, same placement and same reasoning as the DM above:
  // after the commit, not awaited.
  notifyTradeOfferReceived(prisma, {
    userId: recipient.id,
    fromUserId: initiatorId,
    fromUsername: me.username,
    isCounter: false
  }).catch(() => {})

  return { success: true, offer }
})
