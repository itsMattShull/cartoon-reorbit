-- AlterTable
ALTER TABLE "GlobalGameConfig" ADD COLUMN     "cMoonRaidRoundTimeoutSeconds" INTEGER NOT NULL DEFAULT 15;
ALTER TABLE "GlobalGameConfig" ADD COLUMN     "cMoonRaidAfkKickRounds" INTEGER NOT NULL DEFAULT 4;
