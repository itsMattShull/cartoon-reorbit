-- AlterTable
ALTER TABLE "GlobalGameConfig" ADD COLUMN     "cMoonRaidBattlePopupCooldownMinutes" INTEGER NOT NULL DEFAULT 20;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "lastCMoonRaidPopupAt" TIMESTAMP(3);
