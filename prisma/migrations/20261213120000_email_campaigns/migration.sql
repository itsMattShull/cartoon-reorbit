-- CreateEnum
CREATE TYPE "EmailCampaignType" AS ENUM ('WELCOME', 'DISCORD_REMINDER', 'WINBACK');

-- AlterTable
ALTER TABLE "User" ADD COLUMN "emailOptOut" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "EmailCampaign" (
    "type" "EmailCampaignType" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "enabledAt" TIMESTAMP(3),
    "delayValue" INTEGER NOT NULL,
    "codeValidDays" INTEGER NOT NULL DEFAULT 30,
    "rewards" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailCampaign_pkey" PRIMARY KEY ("type")
);

-- WelcomeEmail (manual per-user sends) becomes AutomatedEmail. Existing rows are kept and count as
-- already-sent WELCOME emails, so those players are never sent the automated welcome as well.
ALTER TABLE "WelcomeEmail" RENAME TO "AutomatedEmail";
ALTER TABLE "AutomatedEmail" RENAME CONSTRAINT "WelcomeEmail_pkey" TO "AutomatedEmail_pkey";
ALTER TABLE "AutomatedEmail" RENAME CONSTRAINT "WelcomeEmail_userId_fkey" TO "AutomatedEmail_userId_fkey";
ALTER TABLE "AutomatedEmail" RENAME CONSTRAINT "WelcomeEmail_codeId_fkey" TO "AutomatedEmail_codeId_fkey";
ALTER INDEX "WelcomeEmail_token_key" RENAME TO "AutomatedEmail_token_key";
ALTER INDEX "WelcomeEmail_sentAt_idx" RENAME TO "AutomatedEmail_sentAt_idx";
DROP INDEX "WelcomeEmail_userId_codeId_idx";

-- Sends are automatic now, so there is no sending admin.
ALTER TABLE "AutomatedEmail" DROP CONSTRAINT "WelcomeEmail_sentById_fkey";
ALTER TABLE "AutomatedEmail" DROP COLUMN "sentById";

ALTER TABLE "AutomatedEmail"
    ADD COLUMN "type" "EmailCampaignType" NOT NULL DEFAULT 'WELCOME',
    ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "failedAt" TIMESTAMP(3),
    ADD COLUMN "failureReason" TEXT,
    ADD COLUMN "discordClickedAt" TIMESTAMP(3);

-- sentAt is now null until SMTP has accepted the message.
ALTER TABLE "AutomatedEmail" ALTER COLUMN "sentAt" DROP NOT NULL;
ALTER TABLE "AutomatedEmail" ALTER COLUMN "sentAt" DROP DEFAULT;

-- Rows that already existed were sent when they were created.
UPDATE "AutomatedEmail" SET "createdAt" = "sentAt", "attempts" = 1 WHERE "sentAt" IS NOT NULL;

-- CreateIndex
CREATE INDEX "AutomatedEmail_type_sentAt_idx" ON "AutomatedEmail"("type", "sentAt");

-- CreateIndex
CREATE INDEX "AutomatedEmail_userId_type_idx" ON "AutomatedEmail"("userId", "type");
