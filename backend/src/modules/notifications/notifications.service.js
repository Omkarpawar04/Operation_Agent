import prisma from "../../config/database.js";

const createNotifError = (message, statusCode = 400) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

export const NOTIFICATION_TYPES = [
  "LEAD_ASSIGNED",
  "LEAD_REASSIGNED",
  "LEAD_TRANSFERRED",
  "LEAD_CREATED",
  "FOLLOW_UP_UPCOMING",
  "FOLLOW_UP_DUE",
  "FOLLOW_UP_OVERDUE",
  "FOLLOW_UP_COMPLETED",
  "FOLLOW_UP_CANCELLED",
  "CALL_MISSED",
  "CALL_FOLLOW_UP_REQUIRED",
  "TEAM_UPDATE",
  "MANAGER_OVERDUE_ALERT",
  "AUTOMATION",
  "AUTOMATION_COMPLETED",
  "AUTOMATION_FAILED",
];

const PREFERENCE_FIELD_BY_TYPE = {
  LEAD_ASSIGNED: "leadAssignments",
  LEAD_REASSIGNED: "leadAssignments",
  LEAD_TRANSFERRED: "leadAssignments",
  LEAD_CREATED: "leadAssignments",
  FOLLOW_UP_UPCOMING: "followUpReminders",
  FOLLOW_UP_DUE: "followUpReminders",
  FOLLOW_UP_COMPLETED: "followUpReminders",
  FOLLOW_UP_CANCELLED: "followUpReminders",
  CALL_MISSED: "followUpReminders",
  CALL_FOLLOW_UP_REQUIRED: "followUpReminders",
  FOLLOW_UP_OVERDUE: "overdueFollowUps",
  MANAGER_OVERDUE_ALERT: "overdueFollowUps",
  TEAM_UPDATE: "teamUpdates",
  AUTOMATION: "automationAlerts",
  AUTOMATION_COMPLETED: "automationAlerts",
  AUTOMATION_FAILED: "automationAlerts",
};

export const getNotificationPreferences = async (user) => {
  if (!user?.id || !user?.organizationId) {
    throw createNotifError("Authenticated user and organization are required.", 401);
  }

  let prefs = await prisma.notificationPreference.findUnique({
    where: { userId: user.id },
  });

  if (!prefs) {
    prefs = await prisma.notificationPreference.create({
      data: {
        organizationId: user.organizationId,
        userId: user.id,
      },
    });
  }

  return prefs;
};

export const updateNotificationPreferences = async (data, user) => {
  if (!user?.id || !user?.organizationId) {
    throw createNotifError("Authenticated user and organization are required.", 401);
  }

  return prisma.notificationPreference.upsert({
    where: { userId: user.id },
    create: {
      organizationId: user.organizationId,
      userId: user.id,
      ...(data.leadAssignments !== undefined ? { leadAssignments: data.leadAssignments } : {}),
      ...(data.followUpReminders !== undefined ? { followUpReminders: data.followUpReminders } : {}),
      ...(data.overdueFollowUps !== undefined ? { overdueFollowUps: data.overdueFollowUps } : {}),
      ...(data.teamUpdates !== undefined ? { teamUpdates: data.teamUpdates } : {}),
      ...(data.automationAlerts !== undefined ? { automationAlerts: data.automationAlerts } : {}),
      ...(data.reminderLeadMinutes !== undefined ? { reminderLeadMinutes: data.reminderLeadMinutes } : {}),
    },
    update: {
      ...(data.leadAssignments !== undefined ? { leadAssignments: data.leadAssignments } : {}),
      ...(data.followUpReminders !== undefined ? { followUpReminders: data.followUpReminders } : {}),
      ...(data.overdueFollowUps !== undefined ? { overdueFollowUps: data.overdueFollowUps } : {}),
      ...(data.teamUpdates !== undefined ? { teamUpdates: data.teamUpdates } : {}),
      ...(data.automationAlerts !== undefined ? { automationAlerts: data.automationAlerts } : {}),
      ...(data.reminderLeadMinutes !== undefined ? { reminderLeadMinutes: data.reminderLeadMinutes } : {}),
    },
  });
};

export const createNotificationIfAllowed = async ({
  organizationId,
  userId,
  type,
  title,
  message,
  leadId = null,
  followUpId = null,
  relatedEmployeeId = null,
  metadata = null,
  dedupeKey = null,
}) => {
  if (!organizationId || !userId) return { created: false, reason: "MISSING_TARGET" };

  const prefField = PREFERENCE_FIELD_BY_TYPE[type];
  if (prefField) {
    const prefs = await prisma.notificationPreference.findUnique({
      where: { userId },
      select: { [prefField]: true },
    });
    if (prefs && prefs[prefField] === false) {
      return { created: false, reason: "PREFERENCE_DISABLED" };
    }
  }

  try {
    const notification = await prisma.notification.create({
      data: {
        organizationId,
        userId,
        type,
        title,
        message,
        leadId,
        followUpId,
        relatedEmployeeId,
        metadata: metadata || undefined,
        dedupeKey,
      },
    });
    return { created: true, notification };
  } catch (err) {
    if (err.code === "P2002") {
      return { created: false, reason: "DUPLICATE" };
    }
    throw err;
  }
};

export const listNotifications = async (user, query = {}) => {
  const page = Number(query.page || 1);
  const limit = Math.min(50, Number(query.limit || 20));
  const skip = (page - 1) * limit;

  const where = {
    organizationId: user.organizationId,
    userId: user.id,
    ...(query.type ? { type: query.type } : {}),
    ...(query.unreadOnly === "true" || query.unreadOnly === true
      ? { isRead: false }
      : {}),
  };

  const [notifications, totalRecords, unreadCount] = await prisma.$transaction([
    prisma.notification.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        lead: { select: { id: true, fullName: true, phone: true, status: true } },
        followUp: { select: { id: true, title: true, dueAt: true, status: true } },
        relatedEmployee: { select: { id: true, fullName: true, email: true } },
      },
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({
      where: {
        organizationId: user.organizationId,
        userId: user.id,
        isRead: false,
      },
    }),
  ]);

  return {
    notifications,
    unreadCount,
    pagination: {
      page,
      limit,
      totalRecords,
      totalPages: Math.max(1, Math.ceil(totalRecords / limit)),
    },
  };
};

export const getUnreadCount = async (user) => {
  const unreadCount = await prisma.notification.count({
    where: {
      organizationId: user.organizationId,
      userId: user.id,
      isRead: false,
    },
  });
  return { unreadCount };
};

export const markNotificationRead = async (notificationId, user) => {
  const existing = await prisma.notification.findFirst({
    where: {
      id: notificationId,
      organizationId: user.organizationId,
      userId: user.id,
    },
  });

  if (!existing) {
    throw createNotifError("Notification not found.", 404);
  }

  if (existing.isRead) return existing;

  return prisma.notification.update({
    where: { id: existing.id },
    data: { isRead: true, readAt: new Date() },
  });
};

export const markAllNotificationsRead = async (user) => {
  const result = await prisma.notification.updateMany({
    where: {
      organizationId: user.organizationId,
      userId: user.id,
      isRead: false,
    },
    data: { isRead: true, readAt: new Date() },
  });
  return { updatedCount: result.count };
};

export const dismissNotification = async (notificationId, user) => {
  const existing = await prisma.notification.findFirst({
    where: {
      id: notificationId,
      organizationId: user.organizationId,
      userId: user.id,
    },
  });

  if (!existing) {
    throw createNotifError("Notification not found.", 404);
  }

  await prisma.notification.delete({ where: { id: existing.id } });
  return { id: existing.id, deleted: true };
};

export const processSmartFollowUpReminders = async (organizationId = null) => {
  const now = new Date();
  // Look ahead up to 24 hours (1440 min) to support configurable reminderLeadMinutes
  const maxLookahead = new Date(now.getTime() + 1440 * 60 * 1000);

  const pendingFollowUps = await prisma.followUp.findMany({
    where: {
      ...(organizationId ? { organizationId } : {}),
      status: "PENDING",
      dueAt: { lte: maxLookahead },
    },
    include: {
      lead: true,
      assignedTo: {
        select: {
          id: true,
          fullName: true,
          notificationPreference: {
            select: { reminderLeadMinutes: true },
          },
        },
      },
    },
  });

  let notificationsCreated = 0;

  for (const fu of pendingFollowUps) {
    const dueMs = fu.dueAt.getTime();
    const nowMs = now.getTime();
    const leadMinutes = fu.assignedTo?.notificationPreference?.reminderLeadMinutes ?? 15;
    const dueVersion = dueMs; // Rescheduling changes dueAt -> new dedupeKey!

    if (dueMs > nowMs) {
      // Upcoming reminder window
      const triggerWindowMs = leadMinutes * 60 * 1000;
      if (dueMs - nowMs <= triggerWindowMs) {
        const res = await createNotificationIfAllowed({
          organizationId: fu.organizationId,
          userId: fu.assignedToId,
          type: "FOLLOW_UP_UPCOMING",
          title: `Upcoming Follow-up (in ${leadMinutes}m window)`,
          message: `${fu.title} for ${fu.lead?.fullName || "lead"} at ${fu.dueAt.toISOString()}`,
          leadId: fu.leadId,
          followUpId: fu.id,
          relatedEmployeeId: fu.assignedToId,
          dedupeKey: `fu-upcoming:${fu.id}:${dueVersion}`,
        });
        if (res.created) notificationsCreated += 1;
      }
      continue;
    }

    // Overdue (> 15 min past dueAt) vs Due (0..15 min past dueAt)
    const isOverdue = nowMs - dueMs > 15 * 60 * 1000;
    const type = isOverdue ? "FOLLOW_UP_OVERDUE" : "FOLLOW_UP_DUE";

    const res = await createNotificationIfAllowed({
      organizationId: fu.organizationId,
      userId: fu.assignedToId,
      type,
      title: isOverdue ? "Overdue Follow-up" : "Follow-up Due Now",
      message: `${fu.title} for ${fu.lead?.fullName || "lead"} (${fu.dueAt.toISOString()})`,
      leadId: fu.leadId,
      followUpId: fu.id,
      relatedEmployeeId: fu.assignedToId,
      dedupeKey: `${type.toLowerCase()}:${fu.id}:${dueVersion}`,
    });
    if (res.created) notificationsCreated += 1;

    if (isOverdue) {
      const managers = await prisma.user.findMany({
        where: {
          organizationId: fu.organizationId,
          status: "ACTIVE",
          id: { not: fu.assignedToId },
          role: { name: { in: ["ADMIN", "MANAGER"] } },
        },
        select: { id: true },
      });
      for (const mgr of managers) {
        const mgrRes = await createNotificationIfAllowed({
          organizationId: fu.organizationId,
          userId: mgr.id,
          type: "MANAGER_OVERDUE_ALERT",
          title: "Team Overdue Follow-up",
          message: `${fu.assignedTo?.fullName || "Employee"} has an overdue follow-up: ${fu.title}`,
          leadId: fu.leadId,
          followUpId: fu.id,
          relatedEmployeeId: fu.assignedToId,
          dedupeKey: `mgr-overdue:${fu.id}:${dueVersion}`,
        });
        if (mgrRes.created) notificationsCreated += 1;
      }
    }
  }

  return {
    processedCount: pendingFollowUps.length,
    notificationsCreated,
  };
};
