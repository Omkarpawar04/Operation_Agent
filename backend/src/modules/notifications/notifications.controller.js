import { z } from "zod";
import {
  NOTIFICATION_TYPES,
  listNotifications,
  getUnreadCount,
  markNotificationRead,
  markAllNotificationsRead,
  dismissNotification,
  getNotificationPreferences,
  updateNotificationPreferences,
} from "./notifications.service.js";

const uuidSchema = z.string().uuid("Invalid notification ID format.");

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  type: z.enum(NOTIFICATION_TYPES).optional(),
  unreadOnly: z.enum(["true", "false"]).optional(),
});

const preferencesSchema = z.object({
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
});

const handleError = (res, error, fallback) => {
  const status = error.name === "ZodError" ? 400 : error.statusCode || 500;
  return res.status(status).json({
    success: false,
    message:
      error.name === "ZodError"
        ? error.issues[0]?.message || "Invalid request."
        : error.message || fallback,
  });
};

export const getNotifications = async (req, res) => {
  try {
    const query = listQuerySchema.parse(req.query);
    const data = await listNotifications(req.user, query);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Unable to fetch notifications.");
  }
};

export const getUnread = async (req, res) => {
  try {
    const data = await getUnreadCount(req.user);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Unable to fetch unread count.");
  }
};

export const readOne = async (req, res) => {
  try {
    const id = uuidSchema.parse(req.params.id);
    const data = await markNotificationRead(id, req.user);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Unable to mark notification as read.");
  }
};

export const readAll = async (req, res) => {
  try {
    const data = await markAllNotificationsRead(req.user);
    return res.status(200).json({
      success: true,
      message: "All notifications marked as read.",
      data,
    });
  } catch (error) {
    return handleError(res, error, "Unable to mark all notifications as read.");
  }
};

export const removeNotification = async (req, res) => {
  try {
    const id = uuidSchema.parse(req.params.id);
    const data = await dismissNotification(id, req.user);
    return res.status(200).json({
      success: true,
      message: "Notification dismissed.",
      data,
    });
  } catch (error) {
    return handleError(res, error, "Unable to dismiss notification.");
  }
};

export const getPreferences = async (req, res) => {
  try {
    const data = await getNotificationPreferences(req.user);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Unable to fetch notification preferences.");
  }
};

export const updatePreferences = async (req, res) => {
  try {
    const parsed = preferencesSchema.parse(req.body);
    const data = await updateNotificationPreferences(parsed, req.user);
    return res.status(200).json({
      success: true,
      message: "Notification preferences updated.",
      data,
    });
  } catch (error) {
    return handleError(res, error, "Unable to update notification preferences.");
  }
};
