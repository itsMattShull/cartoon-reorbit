-- Universal "raid countdown starting" sound, played for every participant the instant the join
-- window transitions into the final full-party grace period (see
-- GlobalGameConfig.cMoonRaidCountdownStartSoundPath's own schema comment).
ALTER TABLE "GlobalGameConfig" ADD COLUMN "cMoonRaidCountdownStartSoundPath" TEXT;
