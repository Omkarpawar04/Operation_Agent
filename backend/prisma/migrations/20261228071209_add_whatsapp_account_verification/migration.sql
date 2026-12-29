-- AlterTable
ALTER TABLE "WhatsAppAccount" ADD COLUMN     "lastVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "verificationError" TEXT;
