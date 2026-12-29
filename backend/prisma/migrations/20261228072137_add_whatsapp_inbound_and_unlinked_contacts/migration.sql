-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "WhatsAppMessageType" ADD VALUE 'CONTACTS';
ALTER TYPE "WhatsAppMessageType" ADD VALUE 'STICKER';
ALTER TYPE "WhatsAppMessageType" ADD VALUE 'UNSUPPORTED';

-- DropForeignKey
ALTER TABLE "WhatsAppConversation" DROP CONSTRAINT "WhatsAppConversation_leadId_fkey";

-- AlterTable
ALTER TABLE "WhatsAppConversation" ADD COLUMN     "contactName" TEXT,
ADD COLUMN     "contactPhone" TEXT,
ALTER COLUMN "leadId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "WhatsAppMedia" ALTER COLUMN "fileSize" DROP NOT NULL,
ALTER COLUMN "storageKey" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "WhatsAppConversation_organizationId_whatsappAccountId_conta_idx" ON "WhatsAppConversation"("organizationId", "whatsappAccountId", "contactPhone");

-- AddForeignKey
ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;
