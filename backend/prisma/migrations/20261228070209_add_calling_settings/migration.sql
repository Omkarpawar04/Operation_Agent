-- CreateEnum
CREATE TYPE "CallingSettingsAuditAction" AS ENUM ('ORG_SETTINGS_UPDATED', 'EMPLOYEE_SETTINGS_UPDATED', 'RECORDING_PERMISSION_CHANGED', 'CALL_HISTORY_SYNC_CHANGED');

-- CreateTable
CREATE TABLE "CallingSettings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "simCallingEnabled" BOOLEAN NOT NULL DEFAULT true,
    "requireOutcomeAfterCall" BOOLEAN NOT NULL DEFAULT false,
    "requireNotesForOutcomes" "CallOutcome"[] DEFAULT ARRAY[]::"CallOutcome"[],
    "recordingUploadsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "allowRecordingDeletion" BOOLEAN NOT NULL DEFAULT true,
    "callHistorySyncEnabled" BOOLEAN NOT NULL DEFAULT false,
    "allowedOutcomes" "CallOutcome"[] DEFAULT ARRAY['INTERESTED', 'NOT_INTERESTED', 'FOLLOW_UP_REQUIRED', 'NO_ANSWER', 'WRONG_NUMBER', 'CONVERTED', 'OTHER']::"CallOutcome"[],
    "defaultFollowUpEnabled" BOOLEAN NOT NULL DEFAULT false,
    "defaultFollowUpDelayHours" INTEGER NOT NULL DEFAULT 24,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CallingSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeCallingSettings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "canInitiateCalls" BOOLEAN,
    "canUploadRecordings" BOOLEAN,
    "canDeleteRecordings" BOOLEAN,
    "canViewOwnCallHistory" BOOLEAN NOT NULL DEFAULT true,
    "canViewTeamCallHistory" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployeeCallingSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallingSettingsAuditLog" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "targetUserId" UUID,
    "action" "CallingSettingsAuditAction" NOT NULL,
    "changedFields" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CallingSettingsAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CallingSettings_organizationId_key" ON "CallingSettings"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeCallingSettings_userId_key" ON "EmployeeCallingSettings"("userId");

-- CreateIndex
CREATE INDEX "EmployeeCallingSettings_organizationId_idx" ON "EmployeeCallingSettings"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeCallingSettings_userId_organizationId_key" ON "EmployeeCallingSettings"("userId", "organizationId");

-- CreateIndex
CREATE INDEX "CallingSettingsAuditLog_organizationId_createdAt_idx" ON "CallingSettingsAuditLog"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "CallingSettingsAuditLog_targetUserId_idx" ON "CallingSettingsAuditLog"("targetUserId");

-- AddForeignKey
ALTER TABLE "CallingSettings" ADD CONSTRAINT "CallingSettings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeCallingSettings" ADD CONSTRAINT "EmployeeCallingSettings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeCallingSettings" ADD CONSTRAINT "EmployeeCallingSettings_userId_organizationId_fkey" FOREIGN KEY ("userId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallingSettingsAuditLog" ADD CONSTRAINT "CallingSettingsAuditLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallingSettingsAuditLog" ADD CONSTRAINT "CallingSettingsAuditLog_actorId_organizationId_fkey" FOREIGN KEY ("actorId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallingSettingsAuditLog" ADD CONSTRAINT "CallingSettingsAuditLog_targetUserId_organizationId_fkey" FOREIGN KEY ("targetUserId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
