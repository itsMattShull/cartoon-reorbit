-- DailyStreakClaim's idempotency key moves from (userId, streakDay) to (userId, boundary): a
-- player who breaks and rebuilds a streak legitimately passes through the same cumulative
-- streakDay more than once, and the old key permanently blocked the counter from ever advancing
-- past that day again (see dailyStreak.js's own comment on advanceOneUserStreak).

-- Backfill: the real grant boundary was never stored before this migration, so existing rows are
-- approximated from their own createdAt. This only affects historical display; going forward
-- every new row carries the actual boundary from application code.
ALTER TABLE "DailyStreakClaim" ADD COLUMN "boundary" TIMESTAMP(3);
UPDATE "DailyStreakClaim" SET "boundary" = "createdAt" WHERE "boundary" IS NULL;
ALTER TABLE "DailyStreakClaim" ALTER COLUMN "boundary" SET NOT NULL;

DROP INDEX IF EXISTS "DailyStreakClaim_userId_streakDay_key";
CREATE UNIQUE INDEX "DailyStreakClaim_userId_boundary_key" ON "DailyStreakClaim"("userId", "boundary");
