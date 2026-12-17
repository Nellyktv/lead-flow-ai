BEGIN;

ALTER TABLE "Conversation" ADD COLUMN "activeFor" TEXT,
    ADD COLUMN "closedByUpdateId" BIGINT;
CREATE UNIQUE INDEX "Conversation_closedByUpdateId_key" ON "Conversation"("closedByUpdateId");
UPDATE "Conversation" SET "activeFor" = "clientId";
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_activeFor_matches_client"
    CHECK ("activeFor" IS NULL OR "activeFor" = "clientId");
CREATE UNIQUE INDEX "Conversation_activeFor_key" ON "Conversation"("activeFor");

DROP INDEX "Conversation_clientId_key";
CREATE INDEX "Conversation_clientId_idx" ON "Conversation"("clientId");

COMMIT;
