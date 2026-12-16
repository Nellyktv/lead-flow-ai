ALTER TABLE "Client" ADD COLUMN "trialMode" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "DemoTrial" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "clientId" TEXT UNIQUE REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "activeFor" TEXT UNIQUE REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "activationUpdateId" BIGINT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DemoTrial_separate_clients" CHECK ("clientId" IS DISTINCT FROM "activeFor" OR "clientId" IS NULL)
);
CREATE INDEX "DemoTrial_expiresAt_idx" ON "DemoTrial"("expiresAt");
