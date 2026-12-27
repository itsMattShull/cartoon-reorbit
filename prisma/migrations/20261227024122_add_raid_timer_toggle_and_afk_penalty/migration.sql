-- AlterTable
ALTER TABLE "GlobalGameConfig" ADD COLUMN     "cMoonRaidAfkKickPenaltyEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "cMoonRaidAfkKickPenaltySeconds" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "cMoonRaidJoinWindowAutoStartEnabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "lastCMoonRaidAfkKickAt" TIMESTAMP(3);
