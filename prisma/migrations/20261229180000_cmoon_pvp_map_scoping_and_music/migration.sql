-- AlterTable
ALTER TABLE "CMoonEnemyMap" ADD COLUMN     "usableInRaids" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "CMoonEnemyMap" ADD COLUMN     "usableInPvp" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "CMoonEnemyMap" ADD COLUMN     "pvpMusicPath" TEXT;

-- AlterTable
ALTER TABLE "GlobalGameConfig" ADD COLUMN     "cMoonPvpDefaultMusicPath" TEXT;
