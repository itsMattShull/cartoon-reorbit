-- Opt-in flag for the site-wide code marquee. Existing codes stay private.
ALTER TABLE "ClaimCode" ADD COLUMN "isPublic" BOOLEAN NOT NULL DEFAULT false;
