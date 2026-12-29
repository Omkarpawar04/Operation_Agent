import { z } from "zod";
import {
  getDistributionSettings,
  updateDistributionSettings,
} from "./leadDistribution.service.js";
import {
  listAutomationRules,
  createAutomationRule,
  updateAutomationRule,
  toggleAutomationRule,
  deleteAutomationRule,
  listAutomationExecutions,
  processFollowUpReminders,
  listNotifications,
  markNotificationRead,
} from "./automation.service.js";

const uuidSchema = z.string().uuid();

const distributionSchema = z.object({
  autoAssignEnabled: z.boolean().optional(),
  strategy: z
    .enum(["ROUND_ROBIN", "LEAST_ASSIGNED", "MANUAL", "TEAM_BASED"])
    .optional(),
  destinationTeamId: z.string().uuid().nullable().optional(),
  eligibleEmployeeIds: z.array(z.string().uuid()).optional(),
  fallbackEmployeeId: z.string().uuid().nullable().optional(),
  noEmployeeBehavior: z
    .enum(["LEAVE_UNASSIGNED", "ASSIGN_FALLBACK"])
    .optional(),
});

const actionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("ASSIGN_EMPLOYEE"),
    employeeId: z.string().uuid(),
    allowReassign: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("ASSIGN_TEAM"),
    teamId: z.string().uuid(),
    allowReassign: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("CREATE_FOLLOWUP"),
    assignedToId: z.string().uuid().optional(),
    followUpType: z
      .enum(["CALL", "WHATSAPP", "EMAIL", "MEETING", "TASK"])
      .optional(),
    title: z.string().trim().min(2).max(150).optional(),
    description: z.string().trim().max(500).optional(),
    delayHours: z.coerce.number().min(0).max(720).optional(),
  }),
  z.object({
    type: z.literal("SEND_NOTIFICATION"),
    userId: z.string().uuid().optional(),
    title: z.string().trim().min(2).max(150).optional(),
    message: z.string().trim().min(2).max(500).optional(),
  }),
  z.object({
    type: z.literal("UPDATE_LEAD_STATUS"),
    status: z.enum([
      "NEW",
      "CONTACTED",
      "INTERESTED",
      "QUALIFIED",
      "CONVERTED",
      "LOST",
    ]),
    allowStatusUpdate: z.boolean().default(false),
  }),
]);

const ruleSchema = z.object({
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(500).optional(),
  trigger: z.enum([
    "LEAD_CREATED",
    "LEAD_ASSIGNED",
    "LEAD_STATUS_CHANGED",
    "FOLLOW_UP_DUE",
    "FOLLOW_UP_OVERDUE",
    "CALL_OUTCOME_RECORDED",
  ]),
  conditions: z
    .object({
      source: z.string().optional(),
      status: z.string().optional(),
      teamId: z.string().uuid().optional(),
      assignedToId: z.string().uuid().optional(),
      callOutcome: z.string().optional(),
    })
    .optional()
    .default({}),
  actions: z.array(actionSchema).min(1).max(5),
  isActive: z.boolean().optional(),
});

const handleError = (res, error, fallback) => {
  const status = error.name === "ZodError" ? 400 : error.statusCode || 500;
  return res.status(status).json({
    success: false,
    message:
      error.name === "ZodError"
        ? error.issues[0]?.message || "Validation error."
        : error.message || fallback,
  });
};

export const getDistribution = async (req, res) => {
  try {
    const data = await getDistributionSettings(req.user);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Unable to fetch distribution settings.");
  }
};

export const updateDistribution = async (req, res) => {
  try {
    const parsed = distributionSchema.parse(req.body);
    const data = await updateDistributionSettings(parsed, req.user);
    return res.status(200).json({
      success: true,
      message: "Lead distribution settings updated.",
      data,
    });
  } catch (error) {
    return handleError(res, error, "Unable to update distribution settings.");
  }
};

export const getRules = async (req, res) => {
  try {
    const data = await listAutomationRules(req.user);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Unable to fetch automation rules.");
  }
};

export const createRule = async (req, res) => {
  try {
    const parsed = ruleSchema.parse(req.body);
    const data = await createAutomationRule(parsed, req.user);
    return res.status(201).json({
      success: true,
      message: "Automation rule created.",
      data,
    });
  } catch (error) {
    return handleError(res, error, "Unable to create automation rule.");
  }
};

export const updateRule = async (req, res) => {
  try {
    const ruleId = uuidSchema.parse(req.params.ruleId);
    const parsed = ruleSchema.partial().parse(req.body);
    const data = await updateAutomationRule(ruleId, parsed, req.user);
    return res.status(200).json({
      success: true,
      message: "Automation rule updated.",
      data,
    });
  } catch (error) {
    return handleError(res, error, "Unable to update automation rule.");
  }
};

export const toggleRule = async (req, res) => {
  try {
    const ruleId = uuidSchema.parse(req.params.ruleId);
    const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
    const data = await toggleAutomationRule(ruleId, isActive, req.user);
    return res.status(200).json({
      success: true,
      message: `Automation rule ${data.isActive ? "enabled" : "disabled"}.`,
      data,
    });
  } catch (error) {
    return handleError(res, error, "Unable to toggle automation rule.");
  }
};

export const removeRule = async (req, res) => {
  try {
    const ruleId = uuidSchema.parse(req.params.ruleId);
    const data = await deleteAutomationRule(ruleId, req.user);
    return res.status(200).json({
      success: true,
      message: "Automation rule deleted.",
      data,
    });
  } catch (error) {
    return handleError(res, error, "Unable to delete automation rule.");
  }
};

export const getExecutions = async (req, res) => {
  try {
    const data = await listAutomationExecutions(req.query, req.user);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Unable to fetch automation executions.");
  }
};

export const runFollowUpReminderSweep = async (req, res) => {
  try {
    const data = await processFollowUpReminders(req.user.organizationId);
    return res.status(200).json({
      success: true,
      message: "Follow-up reminders processed.",
      data,
    });
  } catch (error) {
    return handleError(res, error, "Unable to process follow-up reminders.");
  }
};

export const getNotifications = async (req, res) => {
  try {
    const data = await listNotifications(req.user, req.query);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Unable to fetch notifications.");
  }
};

export const readNotification = async (req, res) => {
  try {
    const id = uuidSchema.parse(req.params.id);
    const data = await markNotificationRead(id, req.user);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Unable to mark notification as read.");
  }
};
