import { z } from "zod";
import {
  getOrganizationSettings,
  updateOrganizationProfile,
  updateCrmOperationalSettings,
  listRolesAndPermissions,
  createCustomRole,
  updateRolePermissions,
  getSettingsAuditLogs,
} from "./settings.service.js";

const uuidSchema = z.string().uuid("Invalid ID format.");

const orgProfileSchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  email: z.string().trim().email().optional().or(z.literal("")),
  phone: z.string().trim().max(30).optional().or(z.literal("")),
  logoUrl: z.string().trim().url().optional().or(z.literal("")),
  address: z.string().trim().max(500).optional().or(z.literal("")),
  timezone: z.string().trim().min(2).max(80).optional(),
  dateFormat: z
    .enum(["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY", "DD-MMM-YYYY"])
    .optional(),
  timeFormat: z.enum(["12h", "24h"]).optional(),
  defaultLanguage: z.enum(["en", "hi", "es", "fr"]).optional(),
});

const operationalSchema = z.object({
  leadManagement: z
    .object({
      defaultStatus: z
        .enum(["NEW", "CONTACTED", "INTERESTED", "QUALIFIED", "CONVERTED", "LOST"])
        .optional(),
      defaultSource: z
        .enum([
          "WEBSITE",
          "FACEBOOK",
          "INSTAGRAM",
          "GOOGLE",
          "WHATSAPP",
          "PHONE_CALL",
          "REFERRAL",
          "WALK_IN",
          "OTHER",
        ])
        .optional(),
      duplicateHandling: z.enum(["ALLOW", "FLAG", "REJECT"]).optional(),
    })
    .optional(),
  followUps: z
    .object({
      defaultReminderMinutes: z
        .coerce
        .number()
        .int()
        .refine((v) => [15, 30, 60, 1440].includes(v), {
          message: "defaultReminderMinutes must be 15, 30, 60, or 1440.",
        })
        .optional(),
      overdueBehavior: z
        .enum(["NOTIFY_EMPLOYEE", "NOTIFY_EMPLOYEE_AND_MANAGER"])
        .optional(),
      defaultAssignment: z.enum(["LEAD_OWNER", "CREATOR"]).optional(),
    })
    .optional(),
  notifications: z
    .object({
      leadAssignments: z.boolean().optional(),
      followUpReminders: z.boolean().optional(),
      overdueFollowUps: z.boolean().optional(),
      teamUpdates: z.boolean().optional(),
      automationAlerts: z.boolean().optional(),
      reminderLeadMinutes: z
        .coerce
        .number()
        .int()
        .refine((v) => [15, 30, 60, 1440].includes(v), {
          message: "reminderLeadMinutes must be 15, 30, 60, or 1440.",
        })
        .optional(),
    })
    .optional(),
  automation: z
    .object({
      automationEnabled: z.boolean().optional(),
      defaultAssignmentBehavior: z
        .enum(["RESPECT_EXISTING", "ALLOW_REASSIGN"])
        .optional(),
    })
    .optional(),
});

const createRoleSchema = z.object({
  name: z.string().trim().min(2).max(50),
  description: z.string().trim().max(300).optional(),
  permissionKeys: z.array(z.string().trim().min(1)).default([]),
});

const updateRolePermissionsSchema = z.object({
  permissionKeys: z.array(z.string().trim().min(1)),
});

const handleError = (res, error, fallback) => {
  const status = error.name === "ZodError" ? 400 : error.statusCode || 500;
  return res.status(status).json({
    success: false,
    message:
      error.name === "ZodError"
        ? error.issues[0]?.message || "Invalid settings payload."
        : error.message || fallback,
  });
};

export const getOrgSettings = async (req, res) => {
  try {
    const data = await getOrganizationSettings(req.user);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Unable to fetch organization settings.");
  }
};

export const patchOrgProfile = async (req, res) => {
  try {
    const parsed = orgProfileSchema.parse(req.body);
    const data = await updateOrganizationProfile(parsed, req.user);
    return res.status(200).json({
      success: true,
      message: "Organization profile updated.",
      data,
    });
  } catch (error) {
    return handleError(res, error, "Unable to update organization profile.");
  }
};

export const patchOperationalSettings = async (req, res) => {
  try {
    const parsed = operationalSchema.parse(req.body);
    const data = await updateCrmOperationalSettings(parsed, req.user);
    return res.status(200).json({
      success: true,
      message: "CRM operational settings updated.",
      data,
    });
  } catch (error) {
    return handleError(res, error, "Unable to update operational settings.");
  }
};

export const getRoles = async (req, res) => {
  try {
    const data = await listRolesAndPermissions(req.user);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Unable to fetch roles and permissions.");
  }
};

export const createRole = async (req, res) => {
  try {
    const parsed = createRoleSchema.parse(req.body);
    const data = await createCustomRole(parsed, req.user);
    return res.status(201).json({
      success: true,
      message: "Custom role created.",
      data,
    });
  } catch (error) {
    return handleError(res, error, "Unable to create custom role.");
  }
};

export const patchRolePermissions = async (req, res) => {
  try {
    const roleId = uuidSchema.parse(req.params.roleId);
    const parsed = updateRolePermissionsSchema.parse(req.body);
    const data = await updateRolePermissions(
      roleId,
      parsed.permissionKeys,
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "Role permissions updated.",
      data,
    });
  } catch (error) {
    return handleError(res, error, "Unable to update role permissions.");
  }
};

export const getAuditLogs = async (req, res) => {
  try {
    const data = await getSettingsAuditLogs(req.user, req.query);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Unable to fetch settings audit logs.");
  }
};
