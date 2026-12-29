-- CreateEnum
CREATE TYPE "WhatsAppAccountStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'DISCONNECTED', 'PENDING_VERIFICATION');

-- CreateEnum
CREATE TYPE "WhatsAppConversationStatus" AS ENUM ('OPEN', 'PENDING', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "WhatsAppMessageDirection" AS ENUM ('INBOUND', 'OUTBOUND');

-- CreateEnum
CREATE TYPE "WhatsAppMessageType" AS ENUM ('TEXT', 'IMAGE', 'VIDEO', 'AUDIO', 'DOCUMENT', 'LOCATION', 'TEMPLATE', 'INTERACTIVE');

-- CreateEnum
CREATE TYPE "WhatsAppMessageStatus" AS ENUM ('PENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED');

-- CreateEnum
CREATE TYPE "WhatsAppMediaType" AS ENUM ('IMAGE', 'VIDEO', 'AUDIO', 'DOCUMENT');

-- CreateEnum
CREATE TYPE "WhatsAppTemplateApprovalStatus" AS ENUM ('APPROVED', 'PENDING', 'REJECTED', 'PAUSED');

-- CreateEnum
CREATE TYPE "WhatsAppWebhookProcessingStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'FAILED', 'IGNORED');

-- CreateTable
CREATE TABLE "WhatsAppAccount" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "phoneNumberId" TEXT NOT NULL,
    "businessAccountId" TEXT NOT NULL,
    "displayName" TEXT,
    "accessTokenEncrypted" TEXT,
    "webhookVerifyTokenHash" TEXT,
    "appSecretRef" TEXT,
    "status" "WhatsAppAccountStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppConversation" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "whatsappAccountId" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "assignedToId" UUID,
    "status" "WhatsAppConversationStatus" NOT NULL DEFAULT 'OPEN',
    "lastMessageAt" TIMESTAMP(3),
    "lastMessagePreview" TEXT,
    "unreadCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppMessage" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "senderId" UUID,
    "whatsappMessageId" TEXT,
    "direction" "WhatsAppMessageDirection" NOT NULL,
    "messageType" "WhatsAppMessageType" NOT NULL,
    "content" TEXT,
    "mediaId" UUID,
    "replyToMessageId" UUID,
    "status" "WhatsAppMessageStatus" NOT NULL DEFAULT 'PENDING',
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppMedia" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "conversationId" UUID,
    "originalFileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "providerMediaId" TEXT,
    "mediaType" "WhatsAppMediaType" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppMedia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppTemplate" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "whatsappAccountId" UUID NOT NULL,
    "templateName" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "components" JSONB NOT NULL,
    "approvalStatus" "WhatsAppTemplateApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "providerTemplateId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppWebhookEvent" (
    "id" UUID NOT NULL,
    "organizationId" UUID,
    "whatsappAccountId" UUID,
    "deduplicationKey" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "processingStatus" "WhatsAppWebhookProcessingStatus" NOT NULL DEFAULT 'RECEIVED',
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "errorMessage" TEXT,

    CONSTRAINT "WhatsAppWebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppAccount_phoneNumberId_key" ON "WhatsAppAccount"("phoneNumberId");

-- CreateIndex
CREATE INDEX "WhatsAppAccount_organizationId_status_idx" ON "WhatsAppAccount"("organizationId", "status");

-- CreateIndex
CREATE INDEX "WhatsAppAccount_businessAccountId_idx" ON "WhatsAppAccount"("businessAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppAccount_organizationId_phoneNumberId_key" ON "WhatsAppAccount"("organizationId", "phoneNumberId");

-- CreateIndex
CREATE INDEX "WhatsAppConversation_organizationId_status_lastMessageAt_idx" ON "WhatsAppConversation"("organizationId", "status", "lastMessageAt");

-- CreateIndex
CREATE INDEX "WhatsAppConversation_organizationId_assignedToId_status_idx" ON "WhatsAppConversation"("organizationId", "assignedToId", "status");

-- CreateIndex
CREATE INDEX "WhatsAppConversation_leadId_idx" ON "WhatsAppConversation"("leadId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppConversation_organizationId_whatsappAccountId_leadI_key" ON "WhatsAppConversation"("organizationId", "whatsappAccountId", "leadId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMessage_mediaId_key" ON "WhatsAppMessage"("mediaId");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_organizationId_conversationId_createdAt_idx" ON "WhatsAppMessage"("organizationId", "conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_conversationId_status_idx" ON "WhatsAppMessage"("conversationId", "status");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_senderId_idx" ON "WhatsAppMessage"("senderId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMessage_organizationId_whatsappMessageId_key" ON "WhatsAppMessage"("organizationId", "whatsappMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMedia_storageKey_key" ON "WhatsAppMedia"("storageKey");

-- CreateIndex
CREATE INDEX "WhatsAppMedia_organizationId_createdAt_idx" ON "WhatsAppMedia"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "WhatsAppMedia_conversationId_idx" ON "WhatsAppMedia"("conversationId");

-- CreateIndex
CREATE INDEX "WhatsAppMedia_providerMediaId_idx" ON "WhatsAppMedia"("providerMediaId");

-- CreateIndex
CREATE INDEX "WhatsAppTemplate_organizationId_approvalStatus_idx" ON "WhatsAppTemplate"("organizationId", "approvalStatus");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppTemplate_organizationId_whatsappAccountId_templateN_key" ON "WhatsAppTemplate"("organizationId", "whatsappAccountId", "templateName", "language");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppWebhookEvent_deduplicationKey_key" ON "WhatsAppWebhookEvent"("deduplicationKey");

-- CreateIndex
CREATE INDEX "WhatsAppWebhookEvent_organizationId_processingStatus_receiv_idx" ON "WhatsAppWebhookEvent"("organizationId", "processingStatus", "receivedAt");

-- CreateIndex
CREATE INDEX "WhatsAppWebhookEvent_whatsappAccountId_receivedAt_idx" ON "WhatsAppWebhookEvent"("whatsappAccountId", "receivedAt");

-- AddForeignKey
ALTER TABLE "WhatsAppAccount" ADD CONSTRAINT "WhatsAppAccount_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_whatsappAccountId_fkey" FOREIGN KEY ("whatsappAccountId") REFERENCES "WhatsAppAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "WhatsAppConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "WhatsAppMedia"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_replyToMessageId_fkey" FOREIGN KEY ("replyToMessageId") REFERENCES "WhatsAppMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMedia" ADD CONSTRAINT "WhatsAppMedia_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMedia" ADD CONSTRAINT "WhatsAppMedia_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "WhatsAppConversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppTemplate" ADD CONSTRAINT "WhatsAppTemplate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppTemplate" ADD CONSTRAINT "WhatsAppTemplate_whatsappAccountId_fkey" FOREIGN KEY ("whatsappAccountId") REFERENCES "WhatsAppAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppWebhookEvent" ADD CONSTRAINT "WhatsAppWebhookEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppWebhookEvent" ADD CONSTRAINT "WhatsAppWebhookEvent_whatsappAccountId_fkey" FOREIGN KEY ("whatsappAccountId") REFERENCES "WhatsAppAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
