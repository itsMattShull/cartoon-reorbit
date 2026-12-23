-- AlterTable
ALTER TABLE "GameConfig" ADD COLUMN     "classicEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "classicRewards" JSONB;

-- AlterTable
ALTER TABLE "GlobalGameConfig" ADD COLUMN     "gameTileCloneadoodledooImagePath" TEXT,
ADD COLUMN     "gameTileFoodbashImagePath" TEXT,
ADD COLUMN     "gameTileGhostchaserImagePath" TEXT,
ADD COLUMN     "gameTileMinigolfImagePath" TEXT,
ADD COLUMN     "gameTileOperationstartupImagePath" TEXT;

-- CreateTable
CREATE TABLE "ClassicGameClaim" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "gameName" TEXT NOT NULL,
    "milestoneKey" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "points" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClassicGameClaim_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ClassicGameClaim_userId_gameName_windowStart_milestoneKey_key" ON "ClassicGameClaim"("userId", "gameName", "windowStart", "milestoneKey");

-- AddForeignKey
ALTER TABLE "ClassicGameClaim" ADD CONSTRAINT "ClassicGameClaim_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
