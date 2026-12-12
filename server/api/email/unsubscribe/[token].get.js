// server/api/email/unsubscribe/[token].get.js
// The "Unsubscribe" link in the automated emails. Shows a confirmation button instead of opting the
// player out on GET, because mail scanners and link previews follow links automatically.
import { defineEventHandler, getRouterParam, setResponseHeader } from 'h3'
import { unsubscribePage } from '../../../utils/unsubscribePage.js'

export default defineEventHandler((event) => {
  setResponseHeader(event, 'Content-Type', 'text/html; charset=utf-8')
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const token = getRouterParam(event, 'token') || ''
  return unsubscribePage('confirm', token)
})
