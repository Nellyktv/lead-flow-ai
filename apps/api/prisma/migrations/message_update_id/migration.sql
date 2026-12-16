-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "replyLeadId" TEXT,
ADD COLUMN     "replyToId" INTEGER,
ADD COLUMN     "updateId" BIGINT;

-- CreateIndex
CREATE UNIQUE INDEX "Message_updateId_key" ON "Message"("updateId");

-- CreateIndex
CREATE UNIQUE INDEX "Message_replyToId_key" ON "Message"("replyToId");

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_replyToId_fkey" FOREIGN KEY ("replyToId") REFERENCES "Message"("id") ON DELETE SET NULL ON UPDATE CASCADE;
