-- AlterTable
ALTER TABLE "CMoonEnemyMember" ADD COLUMN     "raidSizeScalingEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "raidSizeScalingMinPercent" INTEGER NOT NULL DEFAULT 50;

-- AlterTable
ALTER TABLE "CMoonEnemyReward" ADD COLUMN     "requiresFullParty" BOOLEAN NOT NULL DEFAULT false;
