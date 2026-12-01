// prisma/SeedToiletAccount.js
// Bootstrap the ReOrbit Toilet system account (see server/utils/toiletFlush.js's own header
// comment for the feature). Idempotent: re-running when the account already exists is a no-op.
//
// Usage: node prisma/SeedToiletAccount.js
//
// Unlike prisma/SeedOfficialAccount.js, this account starts with nothing — it only ever
// receives flushed cToons (server/api/czone/toilet/flush.post.js), never mints or purchases
// anything on its own, and is deliberately NOT an admin. It also must never belong to a cMoon —
// left unset here (User.cMoonId defaults to null), and permanently enforced going forward by the
// guards in server/utils/cmoon.js (selectCMoonForUser/reassignUserCMoon both refuse to place this
// account into any cMoon).

import 'dotenv/config'
import { prisma } from '../server/prisma.js'
import { getToiletUsername } from '../server/utils/toiletFlush.js'

const TOILET_USERNAME = getToiletUsername()

async function main() {
  const existing = await prisma.user.findUnique({
    where: { username: TOILET_USERNAME },
    select: { id: true, username: true, cMoonId: true }
  })
  if (existing) {
    console.log(`User "${existing.username}" already exists (${existing.id})`)
    if (existing.cMoonId) {
      console.warn(`⚠️  This account currently belongs to cMoon ${existing.cMoonId} — clearing it.`)
      await prisma.user.update({ where: { id: existing.id }, data: { cMoonId: null } })
    }
    return
  }
  const user = await prisma.user.create({
    data: {
      username: TOILET_USERNAME,
      discordId: `seed-toilet-${TOILET_USERNAME}`,
      isAdmin: false,
      isVerified: true,
      inGuild: true,
      active: true,
      lastLogin: new Date()
    },
    select: { id: true, username: true }
  })
  console.log(`✅ Created user "${user.username}" (${user.id})`)
}

main()
  .catch((e) => {
    console.error('❌ Error:', e)
    process.exit(1)
  })
  .finally(() => {})
