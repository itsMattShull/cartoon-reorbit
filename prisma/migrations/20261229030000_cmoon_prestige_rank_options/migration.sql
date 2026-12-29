-- CreateTable
CREATE TABLE "CMoonPrestigeRankOption" (
    "id" TEXT NOT NULL,
    "tierId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "points" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CMoonPrestigeRankOption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CMoonPrestigeRankOptionCtoon" (
    "id" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,
    "ctoonId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "CMoonPrestigeRankOptionCtoon_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CMoonPrestigeRankOptionAvatar" (
    "id" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,
    "avatarId" TEXT NOT NULL,

    CONSTRAINT "CMoonPrestigeRankOptionAvatar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CMoonPrestigeRankOptionBackground" (
    "id" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,
    "backgroundId" TEXT NOT NULL,

    CONSTRAINT "CMoonPrestigeRankOptionBackground_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CMoonPrestigeRankOptionPack" (
    "id" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,
    "packId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "CMoonPrestigeRankOptionPack_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CMoonPrestigeRankClaim" (
    "id" TEXT NOT NULL,
    "tierId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reachedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "optionId" TEXT,
    "claimedAt" TIMESTAMP(3),

    CONSTRAINT "CMoonPrestigeRankClaim_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CMoonPrestigeRankOptionCtoon_optionId_ctoonId_key" ON "CMoonPrestigeRankOptionCtoon"("optionId", "ctoonId");
CREATE INDEX "CMoonPrestigeRankOptionCtoon_ctoonId_idx" ON "CMoonPrestigeRankOptionCtoon"("ctoonId");

-- CreateIndex
CREATE UNIQUE INDEX "CMoonPrestigeRankOptionAvatar_optionId_avatarId_key" ON "CMoonPrestigeRankOptionAvatar"("optionId", "avatarId");
CREATE INDEX "CMoonPrestigeRankOptionAvatar_avatarId_idx" ON "CMoonPrestigeRankOptionAvatar"("avatarId");

-- CreateIndex
CREATE UNIQUE INDEX "CMoonPrestigeRankOptionBackground_optionId_backgroundId_key" ON "CMoonPrestigeRankOptionBackground"("optionId", "backgroundId");
CREATE INDEX "CMoonPrestigeRankOptionBackground_backgroundId_idx" ON "CMoonPrestigeRankOptionBackground"("backgroundId");

-- CreateIndex
CREATE UNIQUE INDEX "CMoonPrestigeRankOptionPack_optionId_packId_key" ON "CMoonPrestigeRankOptionPack"("optionId", "packId");
CREATE INDEX "CMoonPrestigeRankOptionPack_packId_idx" ON "CMoonPrestigeRankOptionPack"("packId");

-- CreateIndex
CREATE INDEX "CMoonPrestigeRankOption_tierId_sortOrder_idx" ON "CMoonPrestigeRankOption"("tierId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "CMoonPrestigeRankClaim_tierId_userId_key" ON "CMoonPrestigeRankClaim"("tierId", "userId");
CREATE INDEX "CMoonPrestigeRankClaim_userId_claimedAt_idx" ON "CMoonPrestigeRankClaim"("userId", "claimedAt");
CREATE INDEX "CMoonPrestigeRankClaim_optionId_idx" ON "CMoonPrestigeRankClaim"("optionId");

-- AddForeignKey
ALTER TABLE "CMoonPrestigeRankOption" ADD CONSTRAINT "CMoonPrestigeRankOption_tierId_fkey" FOREIGN KEY ("tierId") REFERENCES "CMoonPrestigeRankTier"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CMoonPrestigeRankOptionCtoon" ADD CONSTRAINT "CMoonPrestigeRankOptionCtoon_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "CMoonPrestigeRankOption"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CMoonPrestigeRankOptionCtoon" ADD CONSTRAINT "CMoonPrestigeRankOptionCtoon_ctoonId_fkey" FOREIGN KEY ("ctoonId") REFERENCES "Ctoon"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CMoonPrestigeRankOptionAvatar" ADD CONSTRAINT "CMoonPrestigeRankOptionAvatar_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "CMoonPrestigeRankOption"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CMoonPrestigeRankOptionAvatar" ADD CONSTRAINT "CMoonPrestigeRankOptionAvatar_avatarId_fkey" FOREIGN KEY ("avatarId") REFERENCES "Avatar"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CMoonPrestigeRankOptionBackground" ADD CONSTRAINT "CMoonPrestigeRankOptionBackground_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "CMoonPrestigeRankOption"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CMoonPrestigeRankOptionBackground" ADD CONSTRAINT "CMoonPrestigeRankOptionBackground_backgroundId_fkey" FOREIGN KEY ("backgroundId") REFERENCES "Background"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CMoonPrestigeRankOptionPack" ADD CONSTRAINT "CMoonPrestigeRankOptionPack_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "CMoonPrestigeRankOption"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CMoonPrestigeRankOptionPack" ADD CONSTRAINT "CMoonPrestigeRankOptionPack_packId_fkey" FOREIGN KEY ("packId") REFERENCES "Pack"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CMoonPrestigeRankClaim" ADD CONSTRAINT "CMoonPrestigeRankClaim_tierId_fkey" FOREIGN KEY ("tierId") REFERENCES "CMoonPrestigeRankTier"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CMoonPrestigeRankClaim" ADD CONSTRAINT "CMoonPrestigeRankClaim_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CMoonPrestigeRankClaim" ADD CONSTRAINT "CMoonPrestigeRankClaim_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "CMoonPrestigeRankOption"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- DataMigration: every existing CMoonPrestigeRankTier had exactly one reward (rewardType +
-- whichever id field + quantity); carry that over as that tier's own first (and, until an admin
-- adds more, only) option so nothing an admin already configured disappears. Reuses the tier's
-- own id as the option's id (a different table's primary key, so no collision) purely so the
-- follow-up inserts below can join straight back to "CMoonPrestigeRankTier" without a temp table.
INSERT INTO "CMoonPrestigeRankOption" ("id", "tierId", "label", "points", "sortOrder", "createdAt", "updatedAt")
SELECT "id", "id", "name", CASE WHEN "rewardType" = 'POINTS' THEN "quantity" ELSE NULL END, 0, "createdAt", "updatedAt"
FROM "CMoonPrestigeRankTier";

INSERT INTO "CMoonPrestigeRankOptionCtoon" ("id", "optionId", "ctoonId", "quantity")
SELECT gen_random_uuid(), "id", "ctoonId", "quantity" FROM "CMoonPrestigeRankTier" WHERE "rewardType" = 'CTOON' AND "ctoonId" IS NOT NULL;

INSERT INTO "CMoonPrestigeRankOptionAvatar" ("id", "optionId", "avatarId")
SELECT gen_random_uuid(), "id", "avatarId" FROM "CMoonPrestigeRankTier" WHERE "rewardType" = 'AVATAR' AND "avatarId" IS NOT NULL;

INSERT INTO "CMoonPrestigeRankOptionBackground" ("id", "optionId", "backgroundId")
SELECT gen_random_uuid(), "id", "backgroundId" FROM "CMoonPrestigeRankTier" WHERE "rewardType" = 'BACKGROUND' AND "backgroundId" IS NOT NULL;

INSERT INTO "CMoonPrestigeRankOptionPack" ("id", "optionId", "packId", "quantity")
SELECT gen_random_uuid(), "id", "packId", "quantity" FROM "CMoonPrestigeRankTier" WHERE "rewardType" = 'PACK' AND "packId" IS NOT NULL;

-- DataMigration: grandfather in every (user, tier) pair already qualified for under the OLD
-- auto-grant system (tier mirrored into the user's current cMoon, and its threshold already met
-- by the user's current cMoonPoints) as already reached-and-claimed via that tier's just-migrated
-- single option. Without this, flipping on the new claim-based flow would make every prestige
-- member suddenly see "new reward available!" for every rank they'd already long since passed —
-- including ranks below whichever single one the old system actually granted them, which the old
-- system never separately rewarded and must not start rewarding retroactively now.
INSERT INTO "CMoonPrestigeRankClaim" ("id", "tierId", "userId", "reachedAt", "optionId", "claimedAt")
SELECT gen_random_uuid(), t."id", u."id", NOW(), t."id", NOW()
FROM "User" u
JOIN "CMoonPrestigeRank" r ON r."cMoonId" = u."cMoonId"
JOIN "CMoonPrestigeRankTier" t ON t."id" = r."tierId"
WHERE t."pointThreshold" <= u."cMoonPoints"
ON CONFLICT ("tierId", "userId") DO NOTHING;

-- DropForeignKey
ALTER TABLE "CMoonPrestigeRankTier" DROP CONSTRAINT "CMoonPrestigeRankTier_ctoonId_fkey";
ALTER TABLE "CMoonPrestigeRankTier" DROP CONSTRAINT "CMoonPrestigeRankTier_avatarId_fkey";
ALTER TABLE "CMoonPrestigeRankTier" DROP CONSTRAINT "CMoonPrestigeRankTier_backgroundId_fkey";
ALTER TABLE "CMoonPrestigeRankTier" DROP CONSTRAINT "CMoonPrestigeRankTier_packId_fkey";

-- AlterTable
ALTER TABLE "CMoonPrestigeRankTier" DROP COLUMN "rewardType",
DROP COLUMN "ctoonId",
DROP COLUMN "avatarId",
DROP COLUMN "backgroundId",
DROP COLUMN "packId",
DROP COLUMN "quantity";

-- DropEnum
DROP TYPE "CMoonPrestigeRankRewardType";
