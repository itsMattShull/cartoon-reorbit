-- Captain-only quick-chat messages: a message can additionally require the sender be a current
-- CMoonCaptain (of one of its assignedCMoons, or of any cMoon if unrestricted) on top of its
-- existing cMoon restriction.
ALTER TABLE "CMoonQuickChatMessage" ADD COLUMN "captainOnly" BOOLEAN NOT NULL DEFAULT false;
