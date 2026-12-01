-- CreateEnum
CREATE TYPE "CMoonPollMode" AS ENUM ('STANDARD', 'NOMINATION');

-- AlterTable
ALTER TABLE "CMoonPoll" ADD COLUMN     "mode" "CMoonPollMode" NOT NULL DEFAULT 'STANDARD',
ADD COLUMN     "submissionClosesAt" TIMESTAMP(3),
ADD COLUMN     "submissionOpensAt" TIMESTAMP(3),
ADD COLUMN     "votingClosesAt" TIMESTAMP(3),
ADD COLUMN     "votingOpensAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "CMoonPollOption" ADD COLUMN     "submittedByUserId" TEXT;

-- CreateTable
CREATE TABLE "CMoonPollNomination" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CMoonPollNomination_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CMoonPollNomination_pollId_optionId_idx" ON "CMoonPollNomination"("pollId", "optionId");

-- CreateIndex
CREATE UNIQUE INDEX "CMoonPollNomination_pollId_userId_key" ON "CMoonPollNomination"("pollId", "userId");

-- AddForeignKey
ALTER TABLE "CMoonPollOption" ADD CONSTRAINT "CMoonPollOption_submittedByUserId_fkey" FOREIGN KEY ("submittedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CMoonPollNomination" ADD CONSTRAINT "CMoonPollNomination_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "CMoonPoll"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CMoonPollNomination" ADD CONSTRAINT "CMoonPollNomination_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "CMoonPollOption"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CMoonPollNomination" ADD CONSTRAINT "CMoonPollNomination_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
