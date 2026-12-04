-- CreateEnum
CREATE TYPE "CMoonElementMatchupKind" AS ENUM ('WEAK_TO', 'STRONG_AGAINST');

-- AlterTable
ALTER TABLE "CMoonEnemyMember" ADD COLUMN     "elementId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "chosenElementId" TEXT;

-- CreateTable
CREATE TABLE "CMoonElement" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "playerChoice" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CMoonElement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CMoonElementMatchup" (
    "id" TEXT NOT NULL,
    "elementId" TEXT NOT NULL,
    "otherElementId" TEXT NOT NULL,
    "kind" "CMoonElementMatchupKind" NOT NULL,
    "value" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CMoonElementMatchup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CMoonElement_name_key" ON "CMoonElement"("name");

-- CreateIndex
CREATE INDEX "CMoonElement_sortOrder_idx" ON "CMoonElement"("sortOrder");

-- CreateIndex
CREATE INDEX "CMoonElementMatchup_otherElementId_idx" ON "CMoonElementMatchup"("otherElementId");

-- CreateIndex
CREATE UNIQUE INDEX "CMoonElementMatchup_elementId_otherElementId_kind_key" ON "CMoonElementMatchup"("elementId", "otherElementId", "kind");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_chosenElementId_fkey" FOREIGN KEY ("chosenElementId") REFERENCES "CMoonElement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CMoonElementMatchup" ADD CONSTRAINT "CMoonElementMatchup_elementId_fkey" FOREIGN KEY ("elementId") REFERENCES "CMoonElement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CMoonElementMatchup" ADD CONSTRAINT "CMoonElementMatchup_otherElementId_fkey" FOREIGN KEY ("otherElementId") REFERENCES "CMoonElement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CMoonEnemyMember" ADD CONSTRAINT "CMoonEnemyMember_elementId_fkey" FOREIGN KEY ("elementId") REFERENCES "CMoonElement"("id") ON DELETE SET NULL ON UPDATE CASCADE;
