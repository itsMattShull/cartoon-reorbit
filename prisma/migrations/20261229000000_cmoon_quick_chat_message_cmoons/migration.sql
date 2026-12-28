-- CreateTable
CREATE TABLE "CMoonQuickChatMessageCMoon" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "cMoonId" TEXT NOT NULL,

    CONSTRAINT "CMoonQuickChatMessageCMoon_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CMoonQuickChatMessageCMoon_cMoonId_idx" ON "CMoonQuickChatMessageCMoon"("cMoonId");

-- CreateIndex
CREATE UNIQUE INDEX "CMoonQuickChatMessageCMoon_messageId_cMoonId_key" ON "CMoonQuickChatMessageCMoon"("messageId", "cMoonId");

-- AddForeignKey
ALTER TABLE "CMoonQuickChatMessageCMoon" ADD CONSTRAINT "CMoonQuickChatMessageCMoon_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "CMoonQuickChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CMoonQuickChatMessageCMoon" ADD CONSTRAINT "CMoonQuickChatMessageCMoon_cMoonId_fkey" FOREIGN KEY ("cMoonId") REFERENCES "CMoon"("id") ON DELETE CASCADE ON UPDATE CASCADE;
