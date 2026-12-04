// GET /api/codes/public
// The codes shown in the site-wide marquee. No sign-in needed: these are codes an admin chose to
// advertise, and the marquee renders for visitors too. See server/utils/publicCodes.js for
// exactly which codes qualify.
import { defineEventHandler } from 'h3'
import { prisma } from '@/server/prisma'
import { listPublicCodes } from '@/server/utils/publicCodes'

export default defineEventHandler(async () => {
  try {
    return await listPublicCodes(prisma)
  } catch (err) {
    // The marquee is decoration on every page; a database hiccup here must never take a page
    // render down with it. An empty list simply hides the strip.
    console.warn('[public-codes] could not load the marquee codes:', err?.message || err)
    return []
  }
})
