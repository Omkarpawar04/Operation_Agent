-- CreateEnum
CREATE TYPE "CallDirection" AS ENUM ('INCOMING', 'OUTGOING');

-- CreateEnum
CREATE TYPE "CallStatus" AS ENUM ('INITIATED', 'RINGING', 'ANSWERED', 'COMPLETED', 'MISSED', 'BUSY', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CallOutcome" AS ENUM ('INTERESTED', 'NOT_INTERESTED', 'FOLLOW_UP_REQUIRED', 'NO_ANSWER', 'WRONG_NUMBER', 'CONVERTED', 'OTHER');

-- CreateEnum
CREATE TYPE "TelephonyProvider" AS ENUM ('EXOTEL', 'KNOWLARITY', 'TWILIO', 'PLIVO');

-- CreateTable
CREATE TABLE "TelephonyProviderConfig" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "provider" "TelephonyProvider" NOT NULL,
    "accountId" TEXT,
    "defaultFromNumber" TEXT,
    "apiKeyRef" TEXT,
    "apiSecretRef" TEXT,
    "webhookSecretRef" TEXT,
    "isEnabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TelephonyProviderConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Call" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "leadId" UUID,
    "employeeId" UUID NOT NULL,
    "followUpId" UUID,
    "provider" "TelephonyProvider",
    "providerCallId" TEXT,
    "direction" "CallDirection" NOT NULL,
    "fromNumber" TEXT NOT NULL,
    "toNumber" TEXT NOT NULL,
    "status" "CallStatus" NOT NULL DEFAULT 'INITIATED',
    "outcome" "CallOutcome",
    "duration" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3),
    "answeredAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "notes" TEXT,
    "recordingUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Call_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TelephonyProviderConfig_organizationId_isEnabled_idx" ON "TelephonyProviderConfig"("organizationId", "isEnabled");

-- CreateIndex
CREATE UNIQUE INDEX "TelephonyProviderConfig_organizationId_provider_key" ON "TelephonyProviderConfig"("organizationId", "provider");

-- CreateIndex
CREATE INDEX "Call_organizationId_createdAt_idx" ON "Call"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "Call_organizationId_status_idx" ON "Call"("organizationId", "status");

-- CreateIndex
CREATE INDEX "Call_organizationId_employeeId_createdAt_idx" ON "Call"("organizationId", "employeeId", "createdAt");

-- CreateIndex
CREATE INDEX "Call_organizationId_leadId_idx" ON "Call"("organizationId", "leadId");

-- CreateIndex
CREATE INDEX "Call_followUpId_idx" ON "Call"("followUpId");

-- CreateIndex
CREATE UNIQUE INDEX "Call_organizationId_provider_providerCallId_key" ON "Call"("organizationId", "provider", "providerCallId");

-- AddForeignKey
ALTER TABLE "TelephonyProviderConfig" ADD CONSTRAINT "TelephonyProviderConfig_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Call" ADD CONSTRAINT "Call_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Call" ADD CONSTRAINT "Call_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Call" ADD CONSTRAINT "Call_employeeId_organizationId_fkey" FOREIGN KEY ("employeeId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Call" ADD CONSTRAINT "Call_followUpId_fkey" FOREIGN KEY ("followUpId") REFERENCES "FollowUp"("id") ON DELETE SET NULL ON UPDATE CASCADE;
