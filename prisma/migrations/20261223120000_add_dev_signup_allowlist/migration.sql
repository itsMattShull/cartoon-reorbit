-- CreateTable
CREATE TABLE "DevSignupAllowlist" (
    "id" TEXT NOT NULL,
    "discordUsername" TEXT NOT NULL,
    "addedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DevSignupAllowlist_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DevSignupAllowlist_discordUsername_key" ON "DevSignupAllowlist"("discordUsername");
