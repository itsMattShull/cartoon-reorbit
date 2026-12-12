-- CreateTable
CREATE TABLE "WelcomeEmail" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeId" TEXT,
    "codeText" TEXT NOT NULL,
    "sentById" TEXT,
    "token" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openedAt" TIMESTAMP(3),

    CONSTRAINT "WelcomeEmail_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WelcomeEmail_token_key" ON "WelcomeEmail"("token");

-- CreateIndex
CREATE INDEX "WelcomeEmail_sentAt_idx" ON "WelcomeEmail"("sentAt");

-- CreateIndex
CREATE INDEX "WelcomeEmail_userId_codeId_idx" ON "WelcomeEmail"("userId", "codeId");

-- AddForeignKey
ALTER TABLE "WelcomeEmail" ADD CONSTRAINT "WelcomeEmail_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WelcomeEmail" ADD CONSTRAINT "WelcomeEmail_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WelcomeEmail" ADD CONSTRAINT "WelcomeEmail_codeId_fkey" FOREIGN KEY ("codeId") REFERENCES "ClaimCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;
