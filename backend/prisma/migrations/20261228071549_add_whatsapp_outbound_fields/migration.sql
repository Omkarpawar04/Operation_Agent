-- CreateEnum
CREATE TYPE "WhatsAppOptInStatus" AS ENUM ('UNKNOWN', 'OPTED_IN', 'OPTED_OUT');

-- AlterTable
ALTER TABLE "WhatsAppConversation" ADD COLUMN     "lastInboundMessageAt" TIMESTAMP(3),
ADD COLUMN     "optInAt" TIMESTAMP(3),
ADD COLUMN     "optInStatus" "WhatsAppOptInStatus" NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "optedOutAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "WhatsAppMessage" ADD COLUMN     "clientMessageId" TEXT;

-- CreateIndex
CREATE INDEX "WhatsAppMessage_organizationId_conversationId_clientMessage_idx" ON "WhatsAppMessage"("organizationId", "conversationId", "clientMessageId");
