-- AlterTable
ALTER TABLE "UserCtoon" ADD COLUMN     "isFlushed" BOOLEAN,
ADD COLUMN     "isRecycled" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "UserCtoon_userId_isRecycled_isFlushed_idx" ON "UserCtoon"("userId", "isRecycled", "isFlushed");
