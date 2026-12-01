-- AlterTable
ALTER TABLE "CMoonPollOption" ADD COLUMN     "normalizedLabel" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "CMoonPollOption_pollId_normalizedLabel_key" ON "CMoonPollOption"("pollId", "normalizedLabel");
