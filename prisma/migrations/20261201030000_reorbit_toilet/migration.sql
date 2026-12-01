-- CreateEnum
CREATE TYPE "ToiletPerDonationRewardType" AS ENUM ('NONE', 'POINTS', 'CMOON_POINTS');

-- CreateEnum
CREATE TYPE "ToiletDonationRewardType" AS ENUM ('CTOON', 'PACK', 'POINTS', 'CMOON_POINTS', 'BACKGROUND', 'AVATAR');

-- AlterTable
ALTER TABLE "Achievement" ADD COLUMN     "toiletDonationsGte" INTEGER;

-- AlterTable
ALTER TABLE "Ctoon" ADD COLUMN     "toiletFlushedCount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "ToiletFlush" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ctoonId" TEXT NOT NULL,
    "userCtoonId" TEXT NOT NULL,
    "mintNumber" INTEGER NOT NULL,
    "flushedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ToiletFlush_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReOrbitToiletConfig" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "perDonationRewardType" "ToiletPerDonationRewardType" NOT NULL DEFAULT 'NONE',
    "perDonationRewardAmount" INTEGER,
    "plungeCooldownSeconds" INTEGER NOT NULL DEFAULT 60,
    "flushSoundPath" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReOrbitToiletConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReOrbitToiletDonationReward" (
    "id" TEXT NOT NULL,
    "threshold" INTEGER NOT NULL,
    "rewardType" "ToiletDonationRewardType" NOT NULL,
    "ctoonId" TEXT,
    "packId" TEXT,
    "amount" INTEGER,
    "backgroundId" TEXT,
    "avatarId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReOrbitToiletDonationReward_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReOrbitToiletDonationClaim" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "threshold" INTEGER NOT NULL,
    "donationCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReOrbitToiletDonationClaim_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ToiletFlush_userCtoonId_key" ON "ToiletFlush"("userCtoonId");

-- CreateIndex
CREATE INDEX "ToiletFlush_userId_idx" ON "ToiletFlush"("userId");

-- CreateIndex
CREATE INDEX "ToiletFlush_ctoonId_idx" ON "ToiletFlush"("ctoonId");

-- CreateIndex
CREATE INDEX "ReOrbitToiletDonationReward_threshold_idx" ON "ReOrbitToiletDonationReward"("threshold");

-- CreateIndex
CREATE UNIQUE INDEX "ReOrbitToiletDonationClaim_userId_threshold_donationCount_key" ON "ReOrbitToiletDonationClaim"("userId", "threshold", "donationCount");

-- AddForeignKey
ALTER TABLE "ToiletFlush" ADD CONSTRAINT "ToiletFlush_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToiletFlush" ADD CONSTRAINT "ToiletFlush_ctoonId_fkey" FOREIGN KEY ("ctoonId") REFERENCES "Ctoon"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReOrbitToiletDonationReward" ADD CONSTRAINT "ReOrbitToiletDonationReward_ctoonId_fkey" FOREIGN KEY ("ctoonId") REFERENCES "Ctoon"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReOrbitToiletDonationReward" ADD CONSTRAINT "ReOrbitToiletDonationReward_packId_fkey" FOREIGN KEY ("packId") REFERENCES "Pack"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReOrbitToiletDonationReward" ADD CONSTRAINT "ReOrbitToiletDonationReward_backgroundId_fkey" FOREIGN KEY ("backgroundId") REFERENCES "Background"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReOrbitToiletDonationReward" ADD CONSTRAINT "ReOrbitToiletDonationReward_avatarId_fkey" FOREIGN KEY ("avatarId") REFERENCES "Avatar"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReOrbitToiletDonationClaim" ADD CONSTRAINT "ReOrbitToiletDonationClaim_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
