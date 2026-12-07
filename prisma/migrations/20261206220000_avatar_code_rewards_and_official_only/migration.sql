-- CreateEnum
CREATE TYPE "AvatarVisibility" AS ENUM ('NORMAL', 'CODE_ONLY', 'OFFICIAL_ONLY');

-- AlterTable
ALTER TABLE "Avatar" ADD COLUMN     "visibility" "AvatarVisibility" NOT NULL DEFAULT 'NORMAL';

-- AlterTable
ALTER TABLE "UserAvatar" ADD COLUMN     "sourceCodeId" TEXT;

-- CreateTable
CREATE TABLE "RewardAvatar" (
    "id" TEXT NOT NULL,
    "rewardId" TEXT NOT NULL,
    "avatarId" TEXT NOT NULL,

    CONSTRAINT "RewardAvatar_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RewardAvatar_rewardId_avatarId_key" ON "RewardAvatar"("rewardId", "avatarId");

-- AddForeignKey
ALTER TABLE "RewardAvatar" ADD CONSTRAINT "RewardAvatar_rewardId_fkey" FOREIGN KEY ("rewardId") REFERENCES "ClaimCodeReward"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RewardAvatar" ADD CONSTRAINT "RewardAvatar_avatarId_fkey" FOREIGN KEY ("avatarId") REFERENCES "Avatar"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserAvatar" ADD CONSTRAINT "UserAvatar_sourceCodeId_fkey" FOREIGN KEY ("sourceCodeId") REFERENCES "ClaimCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;
