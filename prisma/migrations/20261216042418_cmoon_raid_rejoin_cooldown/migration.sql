-- AlterTable
ALTER TABLE "GlobalGameConfig" ADD COLUMN     "cMoonRaidRejoinCooldownEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "cMoonRaidRejoinCooldownSeconds" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "lastCMoonRaidEndedAt" TIMESTAMP(3);
