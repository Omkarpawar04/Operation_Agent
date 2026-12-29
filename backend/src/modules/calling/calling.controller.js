import { z } from "zod";
import {
  CALL_DIRECTIONS,
  CALL_STATUSES,
  CALL_OUTCOMES,
  CALL_HISTORY_FILTERS,
  CALL_RECORDING_SOURCES,
  CALL_RECORDING_CONSENT_STATUSES,
  getOrganizationProviderConfigs,
  initiateSimCall,
  getCallHistory as fetchCallHistory,
  getCallById as fetchCallById,
  updateCallOutcome as saveCallOutcome,
  updateCallNotes as saveCallNotes,
  attachCallRecording,
  getCallRecordingMetadata,
  prepareCallRecordingStream,
  deleteCallRecording as removeCallRecording,
} from "./calling.service.js";
import {
  TREND_INTERVALS,
  getCallingStatistics as fetchCallingStatistics,
  getEmployeePerformanceStats as fetchEmployeePerformanceStats,
  getCallingTrends as fetchCallingTrends,
  getOutcomeAnalytics as fetchOutcomeAnalytics,
} from "./callingAnalytics.service.js";
import {
  getCallingSettingsForUser,
  updateOrganizationCallingSettings,
  getEmployeeCallingSettingsList,
  updateEmployeeCallingSettings as saveEmployeeCallingSettings,
} from "./callingSettings.service.js";
import { deleteUploadedTempFile } from "./recordingStorage.service.js";

const callIdParamSchema = z.object({
  callId: z.string().uuid("Invalid call ID format."),
});

const initiateCallSchema = z.object({
  leadId: z.string().uuid("A valid leadId is required."),
  phoneNumber: z.string().trim().max(30).optional(),
  fromNumber: z.string().trim().max(30).optional(),
  direction: z.enum(CALL_DIRECTIONS).default("OUTGOING"),
  followUpId: z.string().uuid().optional(),
  notes: z.string().trim().max(2000).optional(),
});

const isoDateOrDateTimeSchema = z
  .string()
  .trim()
  .refine(
    (val) =>
      /^\d{4}-\d{2}-\d{2}$/.test(val) || !Number.isNaN(Date.parse(val)),
    "Must be a valid ISO date (YYYY-MM-DD) or datetime."
  );

const callHistoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  leadId: z.string().uuid().optional(),
  employeeId: z.string().uuid().optional(),
  status: z.enum(CALL_STATUSES).optional(),
  outcome: z.enum(CALL_OUTCOMES).optional(),
  direction: z.enum(CALL_DIRECTIONS).optional(),
  filter: z.enum(CALL_HISTORY_FILTERS).optional(),
  fromDate: isoDateOrDateTimeSchema.optional(),
  toDate: isoDateOrDateTimeSchema.optional(),
  search: z.string().trim().max(150).optional(),
});

const followUpScheduleSchema = z.object({
  type: z.enum(["CALL", "WHATSAPP", "EMAIL", "MEETING", "TASK"]).default("CALL"),
  title: z.string().trim().min(2).max(150),
  description: z.string().trim().max(2000).optional(),
  dueAt: z.string().datetime("dueAt must be a valid ISO datetime string."),
});

const updateOutcomeSchema = z.object({
  outcome: z.enum(CALL_OUTCOMES),
  status: z.enum(CALL_STATUSES).optional(),
  duration: z.coerce.number().int().min(0).max(86400).optional(),
  answeredAt: z.string().datetime().optional(),
  endedAt: z.string().datetime().optional(),
  notes: z.string().trim().max(2000).optional(),
  confirmLost: z.boolean().optional(),
  leadStatus: z
    .enum(["NEW", "CONTACTED", "INTERESTED", "QUALIFIED", "CONVERTED", "LOST"])
    .optional(),
  followUp: followUpScheduleSchema.optional(),
});

const updateNotesSchema = z.object({
  notes: z.string().trim().max(2000),
});

const uploadRecordingMetaSchema = z.object({
  source: z.enum(CALL_RECORDING_SOURCES).optional(),
  duration: z.coerce.number().int().min(0).max(86400).optional(),
  consentStatus: z.enum(CALL_RECORDING_CONSENT_STATUSES).optional(),
  consentAt: z.string().datetime().optional(),
  consentNotes: z.string().trim().max(1000).optional(),
});

const analyticsFilterQuerySchema = z.object({
  employeeId: z.string().uuid().optional(),
  teamId: z.string().uuid().optional(),
  status: z.enum(CALL_STATUSES).optional(),
  outcome: z.enum(CALL_OUTCOMES).optional(),
  fromDate: isoDateOrDateTimeSchema.optional(),
  toDate: isoDateOrDateTimeSchema.optional(),
});

const employeeAnalyticsQuerySchema = analyticsFilterQuerySchema.extend({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  search: z.string().trim().max(150).optional(),
});

const trendsAnalyticsQuerySchema = analyticsFilterQuerySchema.extend({
  interval: z.enum(TREND_INTERVALS).default("daily"),
  tzOffsetMinutes: z.coerce.number().int().min(-720).max(840).default(0),
});

const employeeIdParamSchema = z.object({
  employeeId: z.string().uuid("Invalid employee ID format."),
});

const updateOrgCallingSettingsSchema = z
  .object({
    simCallingEnabled: z.boolean().optional(),
    requireOutcomeAfterCall: z.boolean().optional(),
    requireNotesForOutcomes: z.array(z.enum(CALL_OUTCOMES)).optional(),
    recordingUploadsEnabled: z.boolean().optional(),
    allowRecordingDeletion: z.boolean().optional(),
    callHistorySyncEnabled: z.boolean().optional(),
    allowedOutcomes: z.array(z.enum(CALL_OUTCOMES)).min(1).optional(),
    defaultFollowUpEnabled: z.boolean().optional(),
    defaultFollowUpDelayHours: z.coerce.number().int().min(1).max(720).optional(),
  })
  .strict()
  .refine(
    (obj) => Object.keys(obj).length > 0,
    "Provide at least one setting to update."
  );

const employeeSettingsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(150).optional(),
});

const updateEmployeeCallingSettingsSchema = z
  .object({
    canInitiateCalls: z.boolean().nullable().optional(),
    canUploadRecordings: z.boolean().nullable().optional(),
    canDeleteRecordings: z.boolean().nullable().optional(),
    canViewOwnCallHistory: z.boolean().optional(),
    canViewTeamCallHistory: z.boolean().optional(),
  })
  .strict()
  .refine(
    (obj) => Object.keys(obj).length > 0,
    "Provide at least one employee setting to update."
  );

const handleControllerError = (res, error, logLabel, fallbackMessage) => {
  if (error.statusCode) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
  }

  console.error(logLabel, error.message);

  return res.status(500).json({
    success: false,
    message: fallbackMessage,
  });
};

export const getProviderStatus = async (req, res) => {
  try {
    const data = await getOrganizationProviderConfigs(req.user);

    return res.status(200).json({
      success: true,
      message: "Telephony provider configuration retrieved successfully.",
      data,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Calling provider status error:",
      "Unable to retrieve telephony provider configuration."
    );
  }
};

export const initiateCall = async (req, res) => {
  const parsedBody = initiateCallSchema.safeParse(req.body);

  if (!parsedBody.success) {
    return res.status(400).json({
      success: false,
      message: parsedBody.error.issues[0]?.message || "Invalid request body.",
    });
  }

  try {
    const call = await initiateSimCall(parsedBody.data, req.user);

    return res.status(201).json({
      success: true,
      message: "Call tracking record initiated successfully.",
      data: call,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Call initiation error:",
      "Unable to initiate call tracking record."
    );
  }
};

export const getCallHistory = async (req, res) => {
  const parsedQuery = callHistoryQuerySchema.safeParse(req.query);

  if (!parsedQuery.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedQuery.error.issues[0]?.message || "Invalid query parameters.",
    });
  }

  try {
    const result = await fetchCallHistory(parsedQuery.data, req.user);

    return res.status(200).json({
      success: true,
      message: "Call history retrieved successfully.",
      data: result,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Call history error:",
      "Unable to retrieve call history."
    );
  }
};

export const getCallById = async (req, res) => {
  const parsedParams = callIdParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message || "Invalid call ID format.",
    });
  }

  try {
    const call = await fetchCallById(parsedParams.data.callId, req.user);

    return res.status(200).json({
      success: true,
      message: "Call details retrieved successfully.",
      data: call,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Call detail error:",
      "Unable to retrieve call details."
    );
  }
};

export const updateCallOutcome = async (req, res) => {
  const parsedParams = callIdParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message || "Invalid call ID format.",
    });
  }

  const parsedBody = updateOutcomeSchema.safeParse(req.body);

  if (!parsedBody.success) {
    return res.status(400).json({
      success: false,
      message: parsedBody.error.issues[0]?.message || "Invalid request body.",
    });
  }

  try {
    const call = await saveCallOutcome(
      parsedParams.data.callId,
      parsedBody.data,
      req.user
    );

    return res.status(200).json({
      success: true,
      message: "Call outcome updated successfully.",
      data: call,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Call outcome update error:",
      "Unable to update call outcome."
    );
  }
};

export const updateCallNotes = async (req, res) => {
  const parsedParams = callIdParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message || "Invalid call ID format.",
    });
  }

  const parsedBody = updateNotesSchema.safeParse(req.body);

  if (!parsedBody.success) {
    return res.status(400).json({
      success: false,
      message: parsedBody.error.issues[0]?.message || "Invalid request body.",
    });
  }

  try {
    const call = await saveCallNotes(
      parsedParams.data.callId,
      parsedBody.data.notes,
      req.user
    );

    return res.status(200).json({
      success: true,
      message: "Call notes updated successfully.",
      data: call,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Call notes update error:",
      "Unable to update call notes."
    );
  }
};

export const uploadRecording = async (req, res) => {
  const parsedParams = callIdParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    if (req.file?.path) await deleteUploadedTempFile(req.file.path);
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message || "Invalid call ID format.",
    });
  }

  if (!req.file) {
    return res.status(400).json({
      success: false,
      message: "Please attach an audio recording file under field 'recording'.",
    });
  }

  const parsedMeta = uploadRecordingMetaSchema.safeParse(req.body || {});
  if (!parsedMeta.success) {
    await deleteUploadedTempFile(req.file.path);
    return res.status(400).json({
      success: false,
      message:
        parsedMeta.error.issues[0]?.message || "Invalid recording metadata.",
    });
  }

  try {
    const recording = await attachCallRecording(
      parsedParams.data.callId,
      req.file,
      parsedMeta.data,
      req.user
    );

    return res.status(201).json({
      success: true,
      message: "Call recording uploaded successfully.",
      data: recording,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Call recording upload error:",
      "Unable to upload call recording."
    );
  }
};

export const getRecording = async (req, res) => {
  const parsedParams = callIdParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message || "Invalid call ID format.",
    });
  }

  try {
    if (req.query.meta === "true") {
      const metadata = await getCallRecordingMetadata(
        parsedParams.data.callId,
        req.user
      );

      return res.status(200).json({
        success: true,
        message: "Call recording metadata retrieved successfully.",
        data: metadata,
      });
    }

    const playback = await prepareCallRecordingStream(
      parsedParams.data.callId,
      req.headers.range,
      req.user
    );

    res.setHeader("Content-Type", playback.mimeType);
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Length", playback.chunkSize);

    if (playback.isPartial) {
      res.setHeader(
        "Content-Range",
        `bytes ${playback.start}-${playback.end}/${playback.totalSize}`
      );
      res.status(206);
    } else {
      res.status(200);
    }

    playback.stream.on("error", (streamErr) => {
      console.error("Recording stream error:", streamErr.message);
      if (!res.headersSent) {
        res.status(500).json({
          success: false,
          message: "Unable to stream call recording.",
        });
      } else {
        res.destroy(streamErr);
      }
    });

    return playback.stream.pipe(res);
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Call recording retrieval error:",
      "Unable to retrieve call recording."
    );
  }
};

export const deleteRecording = async (req, res) => {
  const parsedParams = callIdParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message || "Invalid call ID format.",
    });
  }

  try {
    const result = await removeCallRecording(
      parsedParams.data.callId,
      req.user
    );

    return res.status(200).json({
      success: true,
      message: "Call recording deleted successfully.",
      data: result,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Call recording deletion error:",
      "Unable to delete call recording."
    );
  }
};

export const getStatistics = async (req, res) => {
  const parsedQuery = analyticsFilterQuerySchema.safeParse(req.query);
  if (!parsedQuery.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedQuery.error.issues[0]?.message || "Invalid query parameters.",
    });
  }

  try {
    const data = await fetchCallingStatistics(parsedQuery.data, req.user);
    return res.status(200).json({
      success: true,
      message: "Calling statistics retrieved successfully.",
      data,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Calling statistics error:",
      "Unable to retrieve calling statistics."
    );
  }
};

export const getEmployeeStatistics = async (req, res) => {
  const parsedQuery = employeeAnalyticsQuerySchema.safeParse(req.query);
  if (!parsedQuery.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedQuery.error.issues[0]?.message || "Invalid query parameters.",
    });
  }

  try {
    const data = await fetchEmployeePerformanceStats(
      parsedQuery.data,
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "Employee calling performance retrieved successfully.",
      data,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Employee calling analytics error:",
      "Unable to retrieve employee calling performance."
    );
  }
};

export const getTrendsStatistics = async (req, res) => {
  const parsedQuery = trendsAnalyticsQuerySchema.safeParse(req.query);
  if (!parsedQuery.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedQuery.error.issues[0]?.message || "Invalid query parameters.",
    });
  }

  try {
    const data = await fetchCallingTrends(parsedQuery.data, req.user);
    return res.status(200).json({
      success: true,
      message: "Calling trends retrieved successfully.",
      data,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Calling trends analytics error:",
      "Unable to retrieve calling trends."
    );
  }
};

export const getOutcomeStatistics = async (req, res) => {
  const parsedQuery = analyticsFilterQuerySchema.safeParse(req.query);
  if (!parsedQuery.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedQuery.error.issues[0]?.message || "Invalid query parameters.",
    });
  }

  try {
    const data = await fetchOutcomeAnalytics(parsedQuery.data, req.user);
    return res.status(200).json({
      success: true,
      message: "Call outcome analytics retrieved successfully.",
      data,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Call outcome analytics error:",
      "Unable to retrieve call outcome analytics."
    );
  }
};

export const getCallingSettings = async (req, res) => {
  try {
    const data = await getCallingSettingsForUser(req.user);
    return res.status(200).json({
      success: true,
      message: "Calling settings retrieved successfully.",
      data,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Get calling settings error:",
      "Unable to retrieve calling settings."
    );
  }
};

export const updateCallingSettings = async (req, res) => {
  const parsedBody = updateOrgCallingSettingsSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({
      success: false,
      message: parsedBody.error.issues[0]?.message || "Invalid settings payload.",
    });
  }

  try {
    const data = await updateOrganizationCallingSettings(
      parsedBody.data,
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "Calling settings updated successfully.",
      data,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Update calling settings error:",
      "Unable to update calling settings."
    );
  }
};

export const listEmployeeCallingSettings = async (req, res) => {
  const parsedQuery = employeeSettingsQuerySchema.safeParse(req.query);
  if (!parsedQuery.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedQuery.error.issues[0]?.message || "Invalid query parameters.",
    });
  }

  try {
    const data = await getEmployeeCallingSettingsList(
      parsedQuery.data,
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "Employee calling settings retrieved successfully.",
      data,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "List employee calling settings error:",
      "Unable to retrieve employee calling settings."
    );
  }
};

export const updateEmployeeSettings = async (req, res) => {
  const parsedParams = employeeIdParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message || "Invalid employee ID format.",
    });
  }

  const parsedBody = updateEmployeeCallingSettingsSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedBody.error.issues[0]?.message ||
        "Invalid employee calling settings payload.",
    });
  }

  try {
    const data = await saveEmployeeCallingSettings(
      parsedParams.data.employeeId,
      parsedBody.data,
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "Employee calling settings updated successfully.",
      data,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Update employee calling settings error:",
      "Unable to update employee calling settings."
    );
  }
};
