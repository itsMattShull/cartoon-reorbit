-- CreateEnum
CREATE TYPE "CMoonEnemyElementShiftTrigger" AS ENUM ('ROUND', 'HP_PERCENT');

-- AlterTable
ALTER TABLE "CMoonEnemyBattle" ADD COLUMN     "currentElementId" TEXT,
ADD COLUMN     "firedElementShiftIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "CMoonEnemyElementShift" (
    "id" TEXT NOT NULL,
    "enemyMemberId" TEXT NOT NULL,
    "trigger" "CMoonEnemyElementShiftTrigger" NOT NULL,
    "value" INTEGER NOT NULL,
    "toElementId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CMoonEnemyElementShift_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CMoonEnemyElementShift_enemyMemberId_idx" ON "CMoonEnemyElementShift"("enemyMemberId");

-- CreateIndex
CREATE INDEX "CMoonEnemyElementShift_toElementId_idx" ON "CMoonEnemyElementShift"("toElementId");

-- AddForeignKey
ALTER TABLE "CMoonEnemyElementShift" ADD CONSTRAINT "CMoonEnemyElementShift_enemyMemberId_fkey" FOREIGN KEY ("enemyMemberId") REFERENCES "CMoonEnemyMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CMoonEnemyElementShift" ADD CONSTRAINT "CMoonEnemyElementShift_toElementId_fkey" FOREIGN KEY ("toElementId") REFERENCES "CMoonElement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CMoonEnemyBattle" ADD CONSTRAINT "CMoonEnemyBattle_currentElementId_fkey" FOREIGN KEY ("currentElementId") REFERENCES "CMoonElement"("id") ON DELETE SET NULL ON UPDATE CASCADE;
