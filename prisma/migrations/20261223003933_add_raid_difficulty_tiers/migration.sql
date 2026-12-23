-- CreateEnum
CREATE TYPE "CMoonRaidDifficultyTier" AS ENUM ('EASY', 'MEDIUM', 'HARD');

-- AlterTable
ALTER TABLE "CMoonEnemyMember" ADD COLUMN     "raidDifficultyEasyPercent" INTEGER NOT NULL DEFAULT 50,
ADD COLUMN     "raidDifficultyHardPercent" INTEGER NOT NULL DEFAULT 100,
ADD COLUMN     "raidDifficultyMediumPercent" INTEGER NOT NULL DEFAULT 75,
ADD COLUMN     "raidDifficultyTiersEnabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "CMoonEnemyRaid" ADD COLUMN     "difficultyTier" "CMoonRaidDifficultyTier";

-- AlterTable
ALTER TABLE "CMoonEnemyReward" ADD COLUMN     "requiresMinDifficulty" "CMoonRaidDifficultyTier";
