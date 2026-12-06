-- CreateEnum
CREATE TYPE "RecyclonPerDonationRewardType" AS ENUM ('NONE', 'POINTS', 'CMOON_POINTS');

-- CreateEnum
CREATE TYPE "RecyclonDonationRewardType" AS ENUM ('CTOON', 'PACK', 'POINTS', 'CMOON_POINTS', 'BACKGROUND', 'AVATAR');

-- AlterTable
ALTER TABLE "Achievement" ADD COLUMN     "recyclonDonationsGte" INTEGER;

-- AlterTable
ALTER TABLE "Ctoon" ADD COLUMN     "recyclonRecycledCount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "RecyclonRecycle" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ctoonId" TEXT NOT NULL,
    "userCtoonId" TEXT NOT NULL,
    "mintNumber" INTEGER NOT NULL,
    "recycledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecyclonRecycle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReOrbitRecyclonConfig" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "perDonationRewardType" "RecyclonPerDonationRewardType" NOT NULL DEFAULT 'NONE',
    "perDonationRewardAmount" INTEGER,
    "emptyCooldownSeconds" INTEGER NOT NULL DEFAULT 60,
    "recycleSoundPath" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReOrbitRecyclonConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReOrbitRecyclonDonationReward" (
    "id" TEXT NOT NULL,
    "threshold" INTEGER NOT NULL,
    "rewardType" "RecyclonDonationRewardType" NOT NULL,
    "ctoonId" TEXT,
    "packId" TEXT,
    "amount" INTEGER,
    "backgroundId" TEXT,
    "avatarId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReOrbitRecyclonDonationReward_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReOrbitRecyclonDonationClaim" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "threshold" INTEGER NOT NULL,
    "donationCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReOrbitRecyclonDonationClaim_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RecyclonRecycle_userCtoonId_key" ON "RecyclonRecycle"("userCtoonId");

-- CreateIndex
CREATE INDEX "RecyclonRecycle_userId_idx" ON "RecyclonRecycle"("userId");

-- CreateIndex
CREATE INDEX "RecyclonRecycle_ctoonId_idx" ON "RecyclonRecycle"("ctoonId");

-- CreateIndex
CREATE INDEX "ReOrbitRecyclonDonationReward_threshold_idx" ON "ReOrbitRecyclonDonationReward"("threshold");

-- CreateIndex
CREATE UNIQUE INDEX "ReOrbitRecyclonDonationClaim_userId_threshold_donationCount_key" ON "ReOrbitRecyclonDonationClaim"("userId", "threshold", "donationCount");

-- AddForeignKey
ALTER TABLE "RecyclonRecycle" ADD CONSTRAINT "RecyclonRecycle_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecyclonRecycle" ADD CONSTRAINT "RecyclonRecycle_ctoonId_fkey" FOREIGN KEY ("ctoonId") REFERENCES "Ctoon"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReOrbitRecyclonDonationReward" ADD CONSTRAINT "ReOrbitRecyclonDonationReward_ctoonId_fkey" FOREIGN KEY ("ctoonId") REFERENCES "Ctoon"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReOrbitRecyclonDonationReward" ADD CONSTRAINT "ReOrbitRecyclonDonationReward_packId_fkey" FOREIGN KEY ("packId") REFERENCES "Pack"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReOrbitRecyclonDonationReward" ADD CONSTRAINT "ReOrbitRecyclonDonationReward_backgroundId_fkey" FOREIGN KEY ("backgroundId") REFERENCES "Background"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReOrbitRecyclonDonationReward" ADD CONSTRAINT "ReOrbitRecyclonDonationReward_avatarId_fkey" FOREIGN KEY ("avatarId") REFERENCES "Avatar"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReOrbitRecyclonDonationClaim" ADD CONSTRAINT "ReOrbitRecyclonDonationClaim_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
