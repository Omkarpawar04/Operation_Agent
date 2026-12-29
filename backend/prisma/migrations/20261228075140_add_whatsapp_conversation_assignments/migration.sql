-- CreateTable
CREATE TABLE "WhatsAppConversationAssignment" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "assignedById" UUID NOT NULL,
    "previousAssigneeId" UUID,
    "newAssigneeId" UUID,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppConversationAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WhatsAppConversationAssignment_organizationId_conversationI_idx" ON "WhatsAppConversationAssignment"("organizationId", "conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "WhatsAppConversationAssignment_assignedById_idx" ON "WhatsAppConversationAssignment"("assignedById");

-- CreateIndex
CREATE INDEX "WhatsAppConversationAssignment_newAssigneeId_idx" ON "WhatsAppConversationAssignment"("newAssigneeId");

-- AddForeignKey
ALTER TABLE "WhatsAppConversationAssignment" ADD CONSTRAINT "WhatsAppConversationAssignment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConversationAssignment" ADD CONSTRAINT "WhatsAppConversationAssignment_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "WhatsAppConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConversationAssignment" ADD CONSTRAINT "WhatsAppConversationAssignment_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConversationAssignment" ADD CONSTRAINT "WhatsAppConversationAssignment_previousAssigneeId_fkey" FOREIGN KEY ("previousAssigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConversationAssignment" ADD CONSTRAINT "WhatsAppConversationAssignment_newAssigneeId_fkey" FOREIGN KEY ("newAssigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
