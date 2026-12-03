-- Optional "Public After" time for public codes: the marquee holds a code back until this moment.
-- Nullable with no default, so existing public codes keep showing exactly as they do now.
ALTER TABLE "ClaimCode" ADD COLUMN "publicAfter" TIMESTAMP(3);
