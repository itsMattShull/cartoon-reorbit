// prisma/SeedRecyclonAccount.js
// Bootstrap the Henry Orbit's Recyclon system account (see server/utils/recyclonRecycle.js's own
// header comment for the feature). Idempotent: re-running when the account already exists is a
// no-op.
//
// Usage: node prisma/SeedRecyclonAccount.js
//
// Unlike prisma/SeedOfficialAccount.js, this account starts with nothing — it only ever
// receives recycled cToons (server/api/czone/recyclon/recycle.post.js), never mints or purchases
// anything on its own, and is deliberately NOT an admin. It also must never belong to a cMoon —
// left unset here (User.cMoonId defaults to null), and permanently enforced going forward by the
// guards in server/utils/cmoon.js (selectCMoonForUser/reassignUserCMoon both refuse to place this
// account into any cMoon).

import 'dotenv/config'
import { prisma } from '../server/prisma.js'
import { getRecyclonUsername } from '../server/utils/recyclonRecycle.js'

const RECYCLON_USERNAME = getRecyclonUsername()

async function main() {
  const existing = await prisma.user.findUnique({
    where: { username: RECYCLON_USERNAME },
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
      username: RECYCLON_USERNAME,
      discordId: `seed-recyclon-${RECYCLON_USERNAME}`,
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
