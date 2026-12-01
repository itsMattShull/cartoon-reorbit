// Pure message-builder test for the OG gToons queue-join Discord announcement — see
// server/utils/discord.js#buildOgGtoonsQueueJoinMessage and its caller, announceOgGtoonsQueueJoin
// (used by server/utils/ogGtoonsSocket.js's queueJoin handler). Mirrors tests/cmoonDiscordEvents.test.js's
// split: the network-calling announce function isn't tested here, just the pure text it builds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildOgGtoonsQueueJoinMessage } from '../server/utils/discord.js'

test('buildOgGtoonsQueueJoinMessage: names the joining player and never pings them', () => {
  const msg = buildOgGtoonsQueueJoinMessage('alice')
  assert.match(msg, /alice/)
  assert.doesNotMatch(msg, /<@/)
})

test('buildOgGtoonsQueueJoinMessage: a missing/blank username falls back to a safe placeholder, never throws', () => {
  assert.match(buildOgGtoonsQueueJoinMessage(undefined), /A player/)
  assert.match(buildOgGtoonsQueueJoinMessage(null), /A player/)
  assert.match(buildOgGtoonsQueueJoinMessage(''), /A player/)
  assert.match(buildOgGtoonsQueueJoinMessage('   '), /A player/)
})
