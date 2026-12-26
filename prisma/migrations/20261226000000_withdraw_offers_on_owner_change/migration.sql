-- A pending trade offer holding a cToon can never be accepted once that cToon changes hands, but it kept
-- counting as "in a pending trade" for the new owner (no opening, auctioning or recycling), who isn't a party
-- to it and can't cancel it. A trigger covers every way a cToon moves (trades, auctions, admin tools, workers,
-- one-off scripts). Note: LockedPoints lives in the table "loackedPoints".
CREATE OR REPLACE FUNCTION withdraw_trade_offers_on_owner_change() RETURNS trigger AS $$
BEGIN
  WITH withdrawn AS (
    UPDATE "TradeOffer" o
    SET "status" = 'WITHDRAWN', "updatedAt" = now() AT TIME ZONE 'UTC'
    WHERE o."status" = 'PENDING'
      AND o."id" IN (SELECT t."tradeOfferId" FROM "TradeOfferCtoon" t WHERE t."userCtoonId" = NEW."id")
    RETURNING o."id"
  )
  UPDATE "loackedPoints" l
  SET "status" = 'RELEASED', "updatedAt" = now() AT TIME ZONE 'UTC'
  FROM withdrawn w
  WHERE l."contextType" = 'TRADE' AND l."contextId" = w."id" AND l."status" = 'ACTIVE';
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "UserCtoon_withdraw_trade_offers"
AFTER UPDATE OF "userId" ON "UserCtoon"
FOR EACH ROW
WHEN (OLD."userId" IS DISTINCT FROM NEW."userId")
EXECUTE FUNCTION withdraw_trade_offers_on_owner_change();

-- One-time cleanup of offers already left behind: pending, with a cToon the giving side no longer owns.
WITH withdrawn AS (
  UPDATE "TradeOffer" o
  SET "status" = 'WITHDRAWN', "updatedAt" = now() AT TIME ZONE 'UTC'
  WHERE o."status" = 'PENDING'
    AND EXISTS (
      SELECT 1
      FROM "TradeOfferCtoon" t
      JOIN "UserCtoon" u ON u."id" = t."userCtoonId"
      WHERE t."tradeOfferId" = o."id"
        AND u."userId" <> CASE WHEN t."role" = 'OFFERED' THEN o."initiatorId" ELSE o."recipientId" END
    )
  RETURNING o."id"
)
UPDATE "loackedPoints" l
SET "status" = 'RELEASED', "updatedAt" = now() AT TIME ZONE 'UTC'
FROM withdrawn w
WHERE l."contextType" = 'TRADE' AND l."contextId" = w."id" AND l."status" = 'ACTIVE';
