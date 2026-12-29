import prisma from "../../config/database.js";
import path from "path";
import { normalizePhone } from "../lead-import/leadImport.service.js";
import {
  SUPPORTED_TELEPHONY_PROVIDERS,
  getCallingProvider,
} from "./providers/callingProvider.interface.js";
import {
  detectAudioMimeType,
  deleteRecordingFile,
  deleteUploadedTempFile,
  getRecordingFileStat,
  createRecordingReadStream,
} from "./recordingStorage.service.js";
import { getEffectiveCallingPermissions } from "./callingSettings.service.js";
import { triggerAutomation } from "../automation/automation.service.js";
import { createNotificationIfAllowed } from "../notifications/notifications.service.js";
import { recordAuditEvent } from "../audit/audit.service.js";

export const CALL_DIRECTIONS = ["INCOMING", "OUTGOING"];

export const CALL_STATUSES = [
  "INITIATED",
  "RINGING",
  "ANSWERED",
  "COMPLETED",
  "MISSED",
  "BUSY",
  "FAILED",
  "CANCELLED",
];

export const CALL_OUTCOMES = [
  "INTERESTED",
  "NOT_INTERESTED",
  "FOLLOW_UP_REQUIRED",
  "NO_ANSWER",
  "BUSY",
  "WRONG_NUMBER",
  "CONVERTED",
  "OTHER",
];

export const CALL_HISTORY_FILTERS = [
  "ALL",
  "ANSWERED_COMPLETED",
  "MISSED_UNANSWERED",
  "FOLLOW_UP_REQUIRED",
];

export const CALL_RECORDING_SOURCES = [
  "DEVICE_NATIVE",
  "USER_UPLOAD",
  "CONSENT_BASED_RECORDER",
];

export const CALL_RECORDING_CONSENT_STATUSES = [
  "UNKNOWN",
  "GRANTED",
  "DENIED",
  "NOT_APPLICABLE",
];

export { SUPPORTED_TELEPHONY_PROVIDERS };

const createCallingError = (message, statusCode = 400, code = "BAD_REQUEST") => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
};

/**
 * Returns non-sensitive telephony provider configuration metadata
 * for the authenticated user's organization.
 * Secret reference keys (apiKeyRef, apiSecretRef, webhookSecretRef) are never returned.
 */
export const getOrganizationProviderConfigs = async (user) => {
  if (!user?.organizationId) {
    throw createCallingError("Authenticated organization is required.", 400);
  }

  const configs = await prisma.telephonyProviderConfig.findMany({
    where: {
      organizationId: user.organizationId,
    },
    orderBy: { provider: "asc" },
    select: {
      id: true,
      provider: true,
      accountId: true,
      defaultFromNumber: true,
      isEnabled: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  return {
    supportedProviders: SUPPORTED_TELEPHONY_PROVIDERS,
    configuredProviders: configs,
  };
};

/**
 * Verifies a provider is enabled for the organization and has a registered adapter.
 * Intended for future calling execution stages; never fakes a call when unconfigured.
 */
export const resolveEnabledProvider = async (providerName, organizationId) => {
  const normalized = String(providerName || "").trim().toUpperCase();

  if (!SUPPORTED_TELEPHONY_PROVIDERS.includes(normalized)) {
    throw createCallingError(
      `Unsupported telephony provider "${providerName}".`,
      400,
      "UNSUPPORTED_PROVIDER"
    );
  }

  const config = await prisma.telephonyProviderConfig.findUnique({
    where: {
      organizationId_provider: {
        organizationId,
        provider: normalized,
      },
    },
  });

  if (!config || !config.isEnabled) {
    throw createCallingError(
      `Telephony provider "${normalized}" is not enabled for this organization.`,
      400,
      "PROVIDER_DISABLED"
    );
  }

  const adapter = getCallingProvider(normalized);

  return {
    config,
    adapter,
  };
};

const CALL_RESPONSE_INCLUDE = {
  lead: {
    select: {
      id: true,
      fullName: true,
      phone: true,
      company: true,
      status: true,
    },
  },
  employee: {
    select: {
      id: true,
      fullName: true,
      email: true,
    },
  },
  followUp: {
    select: {
      id: true,
      title: true,
      type: true,
      status: true,
      dueAt: true,
    },
  },
  recording: {
    select: {
      id: true,
      fileName: true,
      mimeType: true,
      fileSize: true,
      duration: true,
      source: true,
      uploadStatus: true,
      consentStatus: true,
      consentAt: true,
      consentNotes: true,
      createdAt: true,
      updatedAt: true,
    },
  },
};

const canAccessAllOrgCalls = (user) => {
  const permissions = user?.permissions || [];
  return (
    permissions.includes("reports.view") ||
    ["ADMIN", "MANAGER", "TEAM_LEADER"].includes(user?.role)
  );
};

const buildCallOwnershipWhere = (callId, user) => {
  const where = {
    id: callId,
    organizationId: user.organizationId,
  };

  if (!canAccessAllOrgCalls(user)) {
    where.employeeId = user.id;
  }

  return where;
};

/**
 * Creates an INITIATED SIM call-tracking record before opening the native dialer.
 * Never marks a call as COMPLETED and never fabricates call duration.
 */
export const initiateSimCall = async (data, user) => {
  if (!user?.id || !user?.organizationId) {
    throw createCallingError(
      "Authenticated user and organization are required.",
      401,
      "UNAUTHORIZED"
    );
  }

  // Enforce org-level & employee-level calling permissions server-side
  const { orgSettings, effective } = await getEffectiveCallingPermissions(user);
  if (!orgSettings.simCallingEnabled) {
    throw createCallingError(
      "SIM-based calling is currently disabled for your organization.",
      403,
      "CALLING_DISABLED"
    );
  }
  if (!effective.canInitiateCalls) {
    throw createCallingError(
      "You are not permitted to initiate CRM calls.",
      403,
      "EMPLOYEE_CALLING_DISABLED"
    );
  }

  const lead = await prisma.lead.findFirst({
    where: {
      id: data.leadId,
      organizationId: user.organizationId,
    },
    select: {
      id: true,
      fullName: true,
      phone: true,
    },
  });

  if (!lead) {
    throw createCallingError(
      "Lead not found in your organization.",
      404,
      "LEAD_NOT_FOUND"
    );
  }

  if (data.followUpId) {
    const followUp = await prisma.followUp.findFirst({
      where: {
        id: data.followUpId,
        organizationId: user.organizationId,
        leadId: lead.id,
      },
      select: { id: true },
    });

    if (!followUp) {
      throw createCallingError(
        "Follow-up not found for this lead in your organization.",
        404,
        "FOLLOWUP_NOT_FOUND"
      );
    }
  }

  const targetPhoneInput = data.phoneNumber || lead.phone;
  const normalizedTarget = normalizePhone(targetPhoneInput);

  if (!normalizedTarget.valid) {
    throw createCallingError(
      normalizedTarget.error || "Invalid phone number.",
      400,
      "INVALID_PHONE"
    );
  }

  let fromNumber = "DEVICE_SIM";
  if (data.fromNumber) {
    const normalizedFrom = normalizePhone(data.fromNumber);
    if (!normalizedFrom.valid) {
      throw createCallingError(
        normalizedFrom.error.replace("Phone number", "From phone number"),
        400,
        "INVALID_FROM_PHONE"
      );
    }
    fromNumber = normalizedFrom.normalized;
  } else {
    const employeeRecord = await prisma.user.findFirst({
      where: {
        id: user.id,
        organizationId: user.organizationId,
      },
      select: { phone: true },
    });
    if (employeeRecord?.phone?.trim()) {
      fromNumber = employeeRecord.phone.trim();
    }
  }

  return prisma.call.create({
    data: {
      organizationId: user.organizationId,
      leadId: lead.id,
      employeeId: user.id,
      followUpId: data.followUpId || null,
      provider: null,
      providerCallId: null,
      direction: data.direction || "OUTGOING",
      fromNumber,
      toNumber: normalizedTarget.normalized,
      status: "INITIATED",
      duration: 0,
      startedAt: new Date(),
      notes: data.notes || null,
    },
    include: CALL_RESPONSE_INCLUDE,
  });
};

export const getCallHistory = async (query, user) => {
  if (!user?.id || !user?.organizationId) {
    throw createCallingError(
      "Authenticated user and organization are required.",
      401,
      "UNAUTHORIZED"
    );
  }

  const {
    page = 1,
    limit = 10,
    leadId,
    employeeId,
    status,
    outcome,
    direction,
    filter,
    fromDate,
    toDate,
    search,
  } = query;

  const where = {
    organizationId: user.organizationId,
  };

  if (canAccessAllOrgCalls(user)) {
    if (employeeId) where.employeeId = employeeId;
  } else {
    const { effective } = await getEffectiveCallingPermissions(user);
    if (!effective.canViewOwnCallHistory) {
      throw createCallingError(
        "You do not have permission to view call history.",
        403,
        "CALL_HISTORY_FORBIDDEN"
      );
    }
    where.employeeId = user.id;
  }

  if (leadId) where.leadId = leadId;
  if (status) where.status = status;
  if (outcome) where.outcome = outcome;
  if (direction) where.direction = direction;

  const andConditions = [];

  if (filter === "ANSWERED_COMPLETED") {
    andConditions.push({
      status: { in: ["ANSWERED", "COMPLETED"] },
    });
  } else if (filter === "MISSED_UNANSWERED") {
    andConditions.push({
      OR: [
        { status: { in: ["MISSED", "BUSY", "FAILED", "CANCELLED"] } },
        { outcome: "NO_ANSWER" },
      ],
    });
  } else if (filter === "FOLLOW_UP_REQUIRED") {
    andConditions.push({
      outcome: "FOLLOW_UP_REQUIRED",
    });
  }

  if (fromDate || toDate) {
    const createdAtFilter = {};
    if (fromDate) {
      createdAtFilter.gte = new Date(fromDate);
    }
    if (toDate) {
      const endDate = /^\d{4}-\d{2}-\d{2}$/.test(toDate)
        ? new Date(`${toDate}T23:59:59.999Z`)
        : new Date(toDate);
      createdAtFilter.lte = endDate;
    }
    if (
      createdAtFilter.gte &&
      createdAtFilter.lte &&
      createdAtFilter.gte > createdAtFilter.lte
    ) {
      throw createCallingError(
        "fromDate cannot be later than toDate.",
        400,
        "INVALID_DATE_RANGE"
      );
    }
    andConditions.push({ createdAt: createdAtFilter });
  }

  if (search) {
    andConditions.push({
      OR: [
        { toNumber: { contains: search } },
        { fromNumber: { contains: search } },
        { notes: { contains: search, mode: "insensitive" } },
        { lead: { fullName: { contains: search, mode: "insensitive" } } },
      ],
    });
  }

  if (andConditions.length > 0) {
    where.AND = andConditions;
  }

  const skip = (page - 1) * limit;

  const [calls, totalRecords] = await prisma.$transaction([
    prisma.call.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: CALL_RESPONSE_INCLUDE,
    }),
    prisma.call.count({ where }),
  ]);

  return {
    calls,
    pagination: {
      page,
      limit,
      totalRecords,
      totalPages: Math.ceil(totalRecords / limit),
    },
  };
};

export const getCallById = async (callId, user) => {
  if (!user?.id || !user?.organizationId) {
    throw createCallingError(
      "Authenticated user and organization are required.",
      401,
      "UNAUTHORIZED"
    );
  }

  if (!canAccessAllOrgCalls(user)) {
    const { effective } = await getEffectiveCallingPermissions(user);
    if (!effective.canViewOwnCallHistory) {
      throw createCallingError(
        "You do not have permission to view call history.",
        403,
        "CALL_HISTORY_FORBIDDEN"
      );
    }
  }

  const call = await prisma.call.findFirst({
    where: buildCallOwnershipWhere(callId, user),
    include: CALL_RESPONSE_INCLUDE,
  });

  if (!call) {
    throw createCallingError("Call record not found.", 404, "CALL_NOT_FOUND");
  }

  return call;
};

export const updateCallOutcome = async (callId, data, user) => {
  if (!user?.id || !user?.organizationId) {
    throw createCallingError(
      "Authenticated user and organization are required.",
      401,
      "UNAUTHORIZED"
    );
  }

  // Enforce allowedOutcomes and requireNotesForOutcomes from organization settings
  const { orgSettings } = await getEffectiveCallingPermissions(user);
  if (
    Array.isArray(orgSettings.allowedOutcomes) &&
    orgSettings.allowedOutcomes.length > 0 &&
    !orgSettings.allowedOutcomes.includes(data.outcome)
  ) {
    throw createCallingError(
      `Call outcome "${data.outcome}" is not enabled for your organization.`,
      400,
      "OUTCOME_NOT_ALLOWED"
    );
  }

  if (
    Array.isArray(orgSettings.requireNotesForOutcomes) &&
    orgSettings.requireNotesForOutcomes.includes(data.outcome) &&
    data.notes !== undefined &&
    !data.notes.trim()
  ) {
    throw createCallingError(
      `Call notes are required when selecting outcome "${data.outcome}".`,
      400,
      "NOTES_REQUIRED"
    );
  }

  const updatedCall = await prisma.$transaction(async (tx) => {
    const existing = await tx.call.findFirst({
      where: buildCallOwnershipWhere(callId, user),
      select: {
        id: true,
        leadId: true,
        followUpId: true,
        notes: true,
        organizationId: true,
      },
    });

    if (!existing) {
      throw createCallingError("Call record not found.", 404, "CALL_NOT_FOUND");
    }

    const effectiveNotes = data.notes !== undefined ? data.notes : existing.notes;
    if (
      Array.isArray(orgSettings.requireNotesForOutcomes) &&
      orgSettings.requireNotesForOutcomes.includes(data.outcome) &&
      (!effectiveNotes || !effectiveNotes.trim())
    ) {
      throw createCallingError(
        `Call notes are required when selecting outcome "${data.outcome}".`,
        400,
        "NOTES_REQUIRED"
      );
    }

    // Validate reliable lifecycle timestamps if supplied
    const answeredAtDate =
      data.answeredAt !== undefined ? new Date(data.answeredAt) : undefined;
    const endedAtDate =
      data.endedAt !== undefined ? new Date(data.endedAt) : undefined;

    if (answeredAtDate && endedAtDate && endedAtDate < answeredAtDate) {
      throw createCallingError(
        "endedAt cannot be earlier than answeredAt.",
        400,
        "INVALID_CALL_TIMESTAMPS"
      );
    }

    let createdFollowUp = null;
    // Prevent duplicate follow-up creation on retried/duplicate post-call submissions
    if (data.followUp && !existing.followUpId) {
      if (!existing.leadId) {
        throw createCallingError(
          "Cannot schedule a follow-up for a call without an associated lead.",
          400,
          "LEAD_REQUIRED_FOR_FOLLOWUP"
        );
      }

      createdFollowUp = await tx.followUp.create({
        data: {
          organizationId: user.organizationId,
          leadId: existing.leadId,
          assignedToId: user.id,
          createdById: user.id,
          type: data.followUp.type || "CALL",
          title: data.followUp.title,
          description: data.followUp.description || null,
          dueAt: new Date(data.followUp.dueAt),
        },
        select: { id: true },
      });
    }

    const updateData = {
      outcome: data.outcome,
    };

    if (data.status !== undefined) updateData.status = data.status;
    if (answeredAtDate !== undefined) updateData.answeredAt = answeredAtDate;
    if (endedAtDate !== undefined) updateData.endedAt = endedAtDate;

    if (data.duration !== undefined) {
      updateData.duration = data.duration;
    } else if (answeredAtDate && endedAtDate) {
      // Compute duration only when BOTH reliable OS timestamps are provided
      updateData.duration = Math.max(
        0,
        Math.round((endedAtDate.getTime() - answeredAtDate.getTime()) / 1000)
      );
    }

    if (data.notes !== undefined) updateData.notes = data.notes || null;
    if (createdFollowUp) updateData.followUpId = createdFollowUp.id;

    // Business rules for updating Lead.status without overwriting a more advanced status
    if (existing.leadId) {
      const lead = await tx.lead.findFirst({
        where: { id: existing.leadId, organizationId: user.organizationId },
        select: { id: true, status: true },
      });

      if (lead) {
        const statusRank = {
          NEW: 1,
          CONTACTED: 2,
          INTERESTED: 3,
          QUALIFIED: 4,
          CONVERTED: 5,
        };

        let targetStatus = null;
        if (data.leadStatus === "LOST") {
          if (data.confirmLost === true) {
            targetStatus = "LOST";
          }
        } else if (data.leadStatus && statusRank[data.leadStatus]) {
          targetStatus = data.leadStatus;
        } else if (data.outcome === "CONVERTED") {
          targetStatus = "CONVERTED";
        } else if (data.outcome === "INTERESTED") {
          targetStatus = "INTERESTED";
        } else if (
          data.outcome === "FOLLOW_UP_REQUIRED" ||
          data.outcome === "OTHER"
        ) {
          targetStatus = "CONTACTED";
        } else if (data.outcome === "NOT_INTERESTED" && data.confirmLost === true) {
          targetStatus = "LOST";
        }

        const shouldUpdate =
          targetStatus &&
          lead.status !== targetStatus &&
          (targetStatus === "LOST"
            ? data.confirmLost === true && lead.status !== "CONVERTED"
            : lead.status !== "LOST" &&
              (statusRank[targetStatus] || 0) > (statusRank[lead.status] || 0));

        if (shouldUpdate) {
          await tx.lead.update({
            where: { id: lead.id },
            data: { status: targetStatus },
          });

          await tx.leadAuditLog.create({
            data: {
              organizationId: user.organizationId,
              leadId: lead.id,
              actorId: user.id,
              action: "STATUS_CHANGED",
              description: `Lead status updated from ${lead.status} to ${targetStatus} after call (${data.outcome}).`,
              metadata: {
                fromStatus: lead.status,
                toStatus: targetStatus,
                callId: existing.id,
                callOutcome: data.outcome,
              },
            },
          });
        }
      }
    }

    return tx.call.update({
      where: { id: existing.id },
      data: updateData,
      include: CALL_RESPONSE_INCLUDE,
    });
  });

  if (updatedCall?.lead) {
    await recordAuditEvent({
      organizationId: user.organizationId,
      actorUserId: user.id,
      module: "CALLING",
      action: "CALL_OUTCOME_RECORDED",
      entityType: "Call",
      entityId: updatedCall.id,
      newValues: {
        outcome: updatedCall.outcome,
        status: updatedCall.status,
        leadId: updatedCall.lead.id,
      },
    });
    if (updatedCall.outcome === "FOLLOW_UP_REQUIRED" && !updatedCall.followUpId) {
      await createNotificationIfAllowed({
        organizationId: user.organizationId,
        userId: user.id,
        type: "CALL_FOLLOW_UP_REQUIRED",
        title: "Call Follow-up Required",
        message: `Call with "${updatedCall.lead.fullName}" requires a follow-up.`,
        leadId: updatedCall.lead.id,
        relatedEmployeeId: user.id,
        dedupeKey: `call-fu-req:${updatedCall.id}`,
      });
    } else if (updatedCall.status === "MISSED") {
      await createNotificationIfAllowed({
        organizationId: user.organizationId,
        userId: user.id,
        type: "CALL_MISSED",
        title: "Missed Call Reminder",
        message: `Missed call with "${updatedCall.lead.fullName}".`,
        leadId: updatedCall.lead.id,
        relatedEmployeeId: user.id,
        dedupeKey: `call-missed:${updatedCall.id}`,
      });
    }

    await triggerAutomation("CALL_OUTCOME_RECORDED", {
      organizationId: user.organizationId,
      eventKey: `call-outcome:${updatedCall.id}:${updatedCall.outcome}`,
      lead: updatedCall.lead,
      call: updatedCall,
      actorId: user.id,
    });
  }

  return updatedCall;
};

export const updateCallNotes = async (callId, notes, user) => {
  if (!user?.id || !user?.organizationId) {
    throw createCallingError(
      "Authenticated user and organization are required.",
      401,
      "UNAUTHORIZED"
    );
  }

  const existing = await prisma.call.findFirst({
    where: buildCallOwnershipWhere(callId, user),
    select: { id: true },
  });

  if (!existing) {
    throw createCallingError("Call record not found.", 404, "CALL_NOT_FOUND");
  }

  return prisma.call.update({
    where: { id: existing.id },
    data: {
      notes: notes || null,
    },
    include: CALL_RESPONSE_INCLUDE,
  });
};

const RECORDING_SAFE_SELECT = {
  id: true,
  callId: true,
  fileName: true,
  mimeType: true,
  fileSize: true,
  duration: true,
  source: true,
  uploadStatus: true,
  consentStatus: true,
  consentAt: true,
  consentNotes: true,
  createdAt: true,
  updatedAt: true,
  uploadedBy: {
    select: {
      id: true,
      fullName: true,
      email: true,
    },
  },
};

const sanitizeDisplayFileName = (originalName) => {
  const base = path.basename(String(originalName || "recording"));
  return base.replace(/[\r\n"\\/<>:*?|]/g, "_").slice(0, 180) || "recording";
};

export const attachCallRecording = async (callId, file, metadata, user) => {
  if (!file || !file.path) {
    throw createCallingError(
      "Please attach an audio recording file.",
      400,
      "RECORDING_FILE_REQUIRED"
    );
  }

  let savedToDb = false;

  try {
    if (!user?.id || !user?.organizationId) {
      throw createCallingError(
        "Authenticated user and organization are required.",
        401,
        "UNAUTHORIZED"
      );
    }

    const { orgSettings, effective } =
      await getEffectiveCallingPermissions(user);
    if (!orgSettings.recordingUploadsEnabled || !effective.canUploadRecordings) {
      throw createCallingError(
        "Call recording uploads are disabled for your account or organization.",
        403,
        "RECORDING_UPLOAD_DISABLED"
      );
    }

    const call = await prisma.call.findFirst({
      where: buildCallOwnershipWhere(callId, user),
      select: { id: true, organizationId: true },
    });

    if (!call) {
      throw createCallingError("Call record not found.", 404, "CALL_NOT_FOUND");
    }

    // Validate actual file content using magic bytes, not just extension
    const detectedMimeType = await detectAudioMimeType(file.path);
    if (!detectedMimeType) {
      throw createCallingError(
        "Invalid audio file content. Upload a genuine audio recording.",
        400,
        "INVALID_AUDIO_CONTENT"
      );
    }

    const storageKey = path.basename(file.path);
    const displayFileName = sanitizeDisplayFileName(file.originalname);

    // Never assume consent simply because an audio file was uploaded
    const consentStatus = metadata.consentStatus || "UNKNOWN";
    let consentAt = null;
    if (metadata.consentAt) {
      consentAt = new Date(metadata.consentAt);
    } else if (consentStatus === "GRANTED" || consentStatus === "DENIED") {
      consentAt = new Date();
    }

    let previousStorageKey = null;

    const recording = await prisma.$transaction(async (tx) => {
      const existing = await tx.callRecording.findUnique({
        where: { callId: call.id },
        select: { id: true, storageKey: true },
      });

      let upserted;
      if (existing) {
        previousStorageKey = existing.storageKey;
        upserted = await tx.callRecording.update({
          where: { id: existing.id },
          data: {
            uploadedById: user.id,
            fileName: displayFileName,
            storageKey,
            mimeType: detectedMimeType,
            fileSize: file.size,
            duration:
              metadata.duration !== undefined ? metadata.duration : null,
            source: metadata.source || "USER_UPLOAD",
            uploadStatus: "UPLOADED",
            consentStatus,
            consentAt,
            consentNotes: metadata.consentNotes || null,
          },
          select: RECORDING_SAFE_SELECT,
        });
      } else {
        upserted = await tx.callRecording.create({
          data: {
            organizationId: user.organizationId,
            callId: call.id,
            uploadedById: user.id,
            fileName: displayFileName,
            storageKey,
            mimeType: detectedMimeType,
            fileSize: file.size,
            duration:
              metadata.duration !== undefined ? metadata.duration : null,
            source: metadata.source || "USER_UPLOAD",
            uploadStatus: "UPLOADED",
            consentStatus,
            consentAt,
            consentNotes: metadata.consentNotes || null,
          },
          select: RECORDING_SAFE_SELECT,
        });
      }

      await tx.callRecordingAuditLog.create({
        data: {
          organizationId: user.organizationId,
          recordingId: upserted.id,
          callId: call.id,
          actorId: user.id,
          action: "UPLOADED",
          details: `${existing ? "Replaced" : "Uploaded"} ${displayFileName} (${file.size} bytes, ${detectedMimeType}, consent=${consentStatus}).`,
        },
      });

      return upserted;
    });

    savedToDb = true;

    // Delete replaced physical file only AFTER the DB transaction succeeds
    if (previousStorageKey && previousStorageKey !== storageKey) {
      await deleteRecordingFile(previousStorageKey);
    }

    return recording;
  } finally {
    if (!savedToDb) {
      await deleteUploadedTempFile(file.path);
    }
  }
};

export const getCallRecordingMetadata = async (callId, user) => {
  if (!user?.id || !user?.organizationId) {
    throw createCallingError(
      "Authenticated user and organization are required.",
      401,
      "UNAUTHORIZED"
    );
  }

  if (!canAccessAllOrgCalls(user)) {
    const { effective } = await getEffectiveCallingPermissions(user);
    if (!effective.canViewOwnCallHistory) {
      throw createCallingError(
        "You do not have permission to view call recordings.",
        403,
        "CALL_HISTORY_FORBIDDEN"
      );
    }
  }

  const call = await prisma.call.findFirst({
    where: buildCallOwnershipWhere(callId, user),
    select: { id: true },
  });

  if (!call) {
    throw createCallingError("Call record not found.", 404, "CALL_NOT_FOUND");
  }

  const recording = await prisma.callRecording.findFirst({
    where: {
      callId: call.id,
      organizationId: user.organizationId,
    },
    select: RECORDING_SAFE_SELECT,
  });

  if (!recording) {
    throw createCallingError(
      "No recording found for this call.",
      404,
      "RECORDING_NOT_FOUND"
    );
  }

  await prisma.callRecordingAuditLog.create({
    data: {
      organizationId: user.organizationId,
      recordingId: recording.id,
      callId: call.id,
      actorId: user.id,
      action: "ACCESSED",
      details: "Retrieved recording metadata.",
    },
  });

  return recording;
};

export const prepareCallRecordingStream = async (
  callId,
  rangeHeader,
  user
) => {
  if (!user?.id || !user?.organizationId) {
    throw createCallingError(
      "Authenticated user and organization are required.",
      401,
      "UNAUTHORIZED"
    );
  }

  if (!canAccessAllOrgCalls(user)) {
    const { effective } = await getEffectiveCallingPermissions(user);
    if (!effective.canViewOwnCallHistory) {
      throw createCallingError(
        "You do not have permission to access call recordings.",
        403,
        "CALL_HISTORY_FORBIDDEN"
      );
    }
  }

  const call = await prisma.call.findFirst({
    where: buildCallOwnershipWhere(callId, user),
    select: { id: true },
  });

  if (!call) {
    throw createCallingError("Call record not found.", 404, "CALL_NOT_FOUND");
  }

  const recording = await prisma.callRecording.findFirst({
    where: {
      callId: call.id,
      organizationId: user.organizationId,
    },
    select: {
      id: true,
      fileName: true,
      storageKey: true,
      mimeType: true,
      fileSize: true,
    },
  });

  if (!recording) {
    throw createCallingError(
      "No recording found for this call.",
      404,
      "RECORDING_NOT_FOUND"
    );
  }

  const stat = await getRecordingFileStat(recording.storageKey);
  if (!stat || !stat.isFile()) {
    throw createCallingError(
      "Recording file is unavailable.",
      404,
      "RECORDING_FILE_MISSING"
    );
  }

  const totalSize = stat.size;
  let start = 0;
  let end = totalSize - 1;
  let isPartial = false;

  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
    if (!match) {
      throw createCallingError(
        "Invalid Range header.",
        416,
        "RANGE_NOT_SATISFIABLE"
      );
    }

    const startStr = match[1];
    const endStr = match[2];

    if (startStr === "" && endStr === "") {
      throw createCallingError(
        "Invalid Range header.",
        416,
        "RANGE_NOT_SATISFIABLE"
      );
    }

    if (startStr === "") {
      const suffixLength = Number.parseInt(endStr, 10);
      start = Math.max(totalSize - suffixLength, 0);
      end = totalSize - 1;
    } else {
      start = Number.parseInt(startStr, 10);
      end = endStr ? Number.parseInt(endStr, 10) : totalSize - 1;
    }

    if (
      Number.isNaN(start) ||
      Number.isNaN(end) ||
      start < 0 ||
      start >= totalSize ||
      end < start
    ) {
      throw createCallingError(
        "Requested range is not satisfiable.",
        416,
        "RANGE_NOT_SATISFIABLE"
      );
    }

    end = Math.min(end, totalSize - 1);
    isPartial = true;
  }

  // Record audit entry once on initial request / byte 0 so seeking doesn't flood logs
  if (!isPartial || start === 0) {
    await prisma.callRecordingAuditLog
      .create({
        data: {
          organizationId: user.organizationId,
          recordingId: recording.id,
          callId: call.id,
          actorId: user.id,
          action: "ACCESSED",
          details: "Streamed call recording.",
        },
      })
      .catch((auditError) => {
        console.error("Recording access audit log error:", auditError.message);
      });
  }

  return {
    stream: createRecordingReadStream(recording.storageKey, { start, end }),
    mimeType: recording.mimeType,
    fileName: recording.fileName,
    totalSize,
    start,
    end,
    chunkSize: end - start + 1,
    isPartial,
  };
};

export const deleteCallRecording = async (callId, user) => {
  if (!user?.id || !user?.organizationId) {
    throw createCallingError(
      "Authenticated user and organization are required.",
      401,
      "UNAUTHORIZED"
    );
  }

  const { orgSettings, effective } = await getEffectiveCallingPermissions(user);
  if (!orgSettings.allowRecordingDeletion || !effective.canDeleteRecordings) {
    throw createCallingError(
      "Deleting call recordings is disabled for your account or organization.",
      403,
      "RECORDING_DELETE_DISABLED"
    );
  }

  const call = await prisma.call.findFirst({
    where: buildCallOwnershipWhere(callId, user),
    select: { id: true },
  });

  if (!call) {
    throw createCallingError("Call record not found.", 404, "CALL_NOT_FOUND");
  }

  const deleted = await prisma.$transaction(async (tx) => {
    const existing = await tx.callRecording.findFirst({
      where: {
        callId: call.id,
        organizationId: user.organizationId,
      },
      select: {
        id: true,
        fileName: true,
        fileSize: true,
        storageKey: true,
      },
    });

    if (!existing) {
      throw createCallingError(
        "No recording found for this call.",
        404,
        "RECORDING_NOT_FOUND"
      );
    }

    // Write audit log before deleting recording (recordingId becomes null via SetNull)
    await tx.callRecordingAuditLog.create({
      data: {
        organizationId: user.organizationId,
        recordingId: existing.id,
        callId: call.id,
        actorId: user.id,
        action: "DELETED",
        details: `Deleted ${existing.fileName} (${existing.fileSize} bytes).`,
      },
    });

    await tx.callRecording.delete({
      where: { id: existing.id },
    });

    return existing;
  });

  await deleteRecordingFile(deleted.storageKey);

  return {
    callId: call.id,
    recordingId: deleted.id,
    fileName: deleted.fileName,
    deleted: true,
  };
};
