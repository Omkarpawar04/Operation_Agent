-- CreateEnum
CREATE TYPE "CallRecordingSource" AS ENUM ('DEVICE_NATIVE', 'USER_UPLOAD', 'CONSENT_BASED_RECORDER');

-- CreateEnum
CREATE TYPE "CallRecordingUploadStatus" AS ENUM ('PENDING', 'UPLOADED', 'FAILED', 'DELETED');

-- CreateEnum
CREATE TYPE "CallRecordingConsentStatus" AS ENUM ('UNKNOWN', 'GRANTED', 'DENIED', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "CallRecordingAuditAction" AS ENUM ('UPLOADED', 'ACCESSED', 'DELETED');

-- CreateTable
CREATE TABLE "CallRecording" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "callId" UUID NOT NULL,
    "uploadedById" UUID NOT NULL,
    "fileName" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "duration" INTEGER,
    "source" "CallRecordingSource" NOT NULL DEFAULT 'USER_UPLOAD',
    "uploadStatus" "CallRecordingUploadStatus" NOT NULL DEFAULT 'UPLOADED',
    "consentStatus" "CallRecordingConsentStatus" NOT NULL DEFAULT 'UNKNOWN',
    "consentAt" TIMESTAMP(3),
    "consentNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CallRecording_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallRecordingAuditLog" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "recordingId" UUID,
    "callId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "action" "CallRecordingAuditAction" NOT NULL,
    "details" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CallRecordingAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CallRecording_callId_key" ON "CallRecording"("callId");

-- CreateIndex
CREATE UNIQUE INDEX "CallRecording_storageKey_key" ON "CallRecording"("storageKey");

-- CreateIndex
CREATE INDEX "CallRecording_organizationId_createdAt_idx" ON "CallRecording"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "CallRecording_organizationId_callId_idx" ON "CallRecording"("organizationId", "callId");

-- CreateIndex
CREATE INDEX "CallRecording_uploadedById_idx" ON "CallRecording"("uploadedById");

-- CreateIndex
CREATE INDEX "CallRecordingAuditLog_organizationId_callId_createdAt_idx" ON "CallRecordingAuditLog"("organizationId", "callId", "createdAt");

-- CreateIndex
CREATE INDEX "CallRecordingAuditLog_recordingId_createdAt_idx" ON "CallRecordingAuditLog"("recordingId", "createdAt");

-- CreateIndex
CREATE INDEX "CallRecordingAuditLog_actorId_idx" ON "CallRecordingAuditLog"("actorId");

-- AddForeignKey
ALTER TABLE "CallRecording" ADD CONSTRAINT "CallRecording_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallRecording" ADD CONSTRAINT "CallRecording_callId_fkey" FOREIGN KEY ("callId") REFERENCES "Call"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallRecording" ADD CONSTRAINT "CallRecording_uploadedById_organizationId_fkey" FOREIGN KEY ("uploadedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallRecordingAuditLog" ADD CONSTRAINT "CallRecordingAuditLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallRecordingAuditLog" ADD CONSTRAINT "CallRecordingAuditLog_recordingId_fkey" FOREIGN KEY ("recordingId") REFERENCES "CallRecording"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallRecordingAuditLog" ADD CONSTRAINT "CallRecordingAuditLog_callId_fkey" FOREIGN KEY ("callId") REFERENCES "Call"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallRecordingAuditLog" ADD CONSTRAINT "CallRecordingAuditLog_actorId_organizationId_fkey" FOREIGN KEY ("actorId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
