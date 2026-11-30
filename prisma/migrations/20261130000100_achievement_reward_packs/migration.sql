-- CreateTable
CREATE TABLE "AchievementRewardPack" (
    "id" TEXT NOT NULL,
    "rewardId" TEXT NOT NULL,
    "packId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "AchievementRewardPack_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AchievementRewardPack_packId_idx" ON "AchievementRewardPack"("packId");

-- CreateIndex
CREATE UNIQUE INDEX "AchievementRewardPack_rewardId_packId_key" ON "AchievementRewardPack"("rewardId", "packId");

-- AddForeignKey
ALTER TABLE "AchievementRewardPack" ADD CONSTRAINT "AchievementRewardPack_rewardId_fkey" FOREIGN KEY ("rewardId") REFERENCES "AchievementReward"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AchievementRewardPack" ADD CONSTRAINT "AchievementRewardPack_packId_fkey" FOREIGN KEY ("packId") REFERENCES "Pack"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
