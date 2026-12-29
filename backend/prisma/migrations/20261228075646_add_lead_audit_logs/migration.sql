-- CreateEnum
CREATE TYPE "LeadAuditAction" AS ENUM ('CREATED', 'UPDATED', 'STATUS_CHANGED', 'ASSIGNED', 'REASSIGNED');

-- CreateTable
CREATE TABLE "LeadAuditLog" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "actorId" UUID,
    "action" "LeadAuditAction" NOT NULL,
    "description" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LeadAuditLog_organizationId_leadId_createdAt_idx" ON "LeadAuditLog"("organizationId", "leadId", "createdAt");

-- CreateIndex
CREATE INDEX "LeadAuditLog_leadId_createdAt_idx" ON "LeadAuditLog"("leadId", "createdAt");

-- AddForeignKey
ALTER TABLE "LeadAuditLog" ADD CONSTRAINT "LeadAuditLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadAuditLog" ADD CONSTRAINT "LeadAuditLog_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadAuditLog" ADD CONSTRAINT "LeadAuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
