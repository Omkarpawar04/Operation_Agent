import prisma from "../../config/database.js";

const ALL_CALL_OUTCOMES = [
  "INTERESTED",
  "NOT_INTERESTED",
  "FOLLOW_UP_REQUIRED",
  "NO_ANSWER",
  "BUSY",
  "WRONG_NUMBER",
  "CONVERTED",
  "OTHER",
];

export const DEFAULT_CALLING_SETTINGS = {
  simCallingEnabled: true,
  requireOutcomeAfterCall: false,
  requireNotesForOutcomes: [],
  recordingUploadsEnabled: true,
  allowRecordingDeletion: true,
  callHistorySyncEnabled: false,
  allowedOutcomes: ALL_CALL_OUTCOMES,
  defaultFollowUpEnabled: false,
  defaultFollowUpDelayHours: 24,
};

const createSettingsError = (
  message,
  statusCode = 400,
  code = "BAD_REQUEST"
) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
};

/**
 * Returns organization calling settings, falling back to safe defaults
 * if the organization has never customized them yet.
 */
export const getOrDefaultOrgCallingSettings = async (organizationId) => {
  const record = await prisma.callingSettings.findUnique({
    where: { organizationId },
    select: {
      id: true,
      organizationId: true,
      simCallingEnabled: true,
      requireOutcomeAfterCall: true,
      requireNotesForOutcomes: true,
      recordingUploadsEnabled: true,
      allowRecordingDeletion: true,
      callHistorySyncEnabled: true,
      allowedOutcomes: true,
      defaultFollowUpEnabled: true,
      defaultFollowUpDelayHours: true,
      updatedAt: true,
    },
  });

  if (!record) {
    return {
      ...DEFAULT_CALLING_SETTINGS,
      organizationId,
      isDefault: true,
      updatedAt: null,
    };
  }

  return {
    ...record,
    isDefault: false,
  };
};

/**
 * Computes effective calling capabilities for a specific user by combining
 * organization defaults with any employee-level override.
 */
export const getEffectiveCallingPermissions = async (user) => {
  const [orgSettings, empSettings] = await Promise.all([
    getOrDefaultOrgCallingSettings(user.organizationId),
    prisma.employeeCallingSettings.findUnique({
      where: { userId: user.id },
      select: {
        canInitiateCalls: true,
        canUploadRecordings: true,
        canDeleteRecordings: true,
        canViewOwnCallHistory: true,
        canViewTeamCallHistory: true,
      },
    }),
  ]);

  const canInitiateCalls =
    orgSettings.simCallingEnabled &&
    (empSettings?.canInitiateCalls ?? true);

  const canUploadRecordings =
    orgSettings.recordingUploadsEnabled &&
    (empSettings?.canUploadRecordings ?? true);

  const canDeleteRecordings =
    orgSettings.allowRecordingDeletion &&
    (empSettings?.canDeleteRecordings ?? true);

  const canViewOwnCallHistory = empSettings?.canViewOwnCallHistory ?? true;
  const canViewTeamCallHistory =
    ["ADMIN", "MANAGER"].includes(user.role) ||
    (user.role === "TEAM_LEADER" &&
      (empSettings?.canViewTeamCallHistory ?? true));

  return {
    orgSettings,
    employeeOverrides: empSettings,
    effective: {
      canInitiateCalls,
      canUploadRecordings,
      canDeleteRecordings,
      canViewOwnCallHistory,
      canViewTeamCallHistory,
    },
  };
};

export const getCallingSettingsForUser = async (user) => {
  if (!user?.id || !user?.organizationId) {
    throw createSettingsError("Authenticated organization is required.", 401);
  }

  const { orgSettings, effective } = await getEffectiveCallingPermissions(user);

  return {
    organizationSettings: {
      simCallingEnabled: orgSettings.simCallingEnabled,
      requireOutcomeAfterCall: orgSettings.requireOutcomeAfterCall,
      requireNotesForOutcomes: orgSettings.requireNotesForOutcomes,
      recordingUploadsEnabled: orgSettings.recordingUploadsEnabled,
      allowRecordingDeletion: orgSettings.allowRecordingDeletion,
      callHistorySyncEnabled: orgSettings.callHistorySyncEnabled,
      allowedOutcomes: orgSettings.allowedOutcomes,
      defaultFollowUpEnabled: orgSettings.defaultFollowUpEnabled,
      defaultFollowUpDelayHours: orgSettings.defaultFollowUpDelayHours,
      isDefault: orgSettings.isDefault,
      updatedAt: orgSettings.updatedAt,
    },
    effectivePermissions: effective,
  };
};

export const updateOrganizationCallingSettings = async (data, user) => {
  if (!user?.id || !user?.organizationId) {
    throw createSettingsError("Authenticated organization is required.", 401);
  }

  const auditActions = new Set(["ORG_SETTINGS_UPDATED"]);
  if (
    data.recordingUploadsEnabled !== undefined ||
    data.allowRecordingDeletion !== undefined
  ) {
    auditActions.add("RECORDING_PERMISSION_CHANGED");
  }
  if (data.callHistorySyncEnabled !== undefined) {
    auditActions.add("CALL_HISTORY_SYNC_CHANGED");
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.callingSettings.upsert({
      where: { organizationId: user.organizationId },
      update: data,
      create: {
        organizationId: user.organizationId,
        ...DEFAULT_CALLING_SETTINGS,
        ...data,
      },
      select: {
        id: true,
        organizationId: true,
        simCallingEnabled: true,
        requireOutcomeAfterCall: true,
        requireNotesForOutcomes: true,
        recordingUploadsEnabled: true,
        allowRecordingDeletion: true,
        callHistorySyncEnabled: true,
        allowedOutcomes: true,
        defaultFollowUpEnabled: true,
        defaultFollowUpDelayHours: true,
        updatedAt: true,
      },
    });

    await tx.callingSettingsAuditLog.createMany({
      data: Array.from(auditActions).map((action) => ({
        organizationId: user.organizationId,
        actorId: user.id,
        action,
        changedFields: data,
      })),
    });

    return {
      ...updated,
      isDefault: false,
    };
  });
};

export const getEmployeeCallingSettingsList = async (query, user) => {
  if (!user?.id || !user?.organizationId) {
    throw createSettingsError("Authenticated organization is required.", 401);
  }

  const { page = 1, limit = 20, search } = query;
  const skip = (page - 1) * limit;

  const userWhere = {
    organizationId: user.organizationId,
  };

  if (search) {
    userWhere.OR = [
      { fullName: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
    ];
  }

  const [orgSettings, employees, totalRecords] = await prisma.$transaction([
    prisma.callingSettings.findUnique({
      where: { organizationId: user.organizationId },
    }),
    prisma.user.findMany({
      where: userWhere,
      skip,
      take: limit,
      orderBy: { fullName: "asc" },
      select: {
        id: true,
        fullName: true,
        email: true,
        status: true,
        role: { select: { name: true } },
        teamMemberships: {
          select: { team: { select: { id: true, name: true } } },
        },
        callingSettings: {
          select: {
            canInitiateCalls: true,
            canUploadRecordings: true,
            canDeleteRecordings: true,
            canViewOwnCallHistory: true,
            canViewTeamCallHistory: true,
            updatedAt: true,
          },
        },
      },
    }),
    prisma.user.count({ where: userWhere }),
  ]);

  const effectiveOrg = orgSettings ?? DEFAULT_CALLING_SETTINGS;

  const rows = employees.map((emp) => {
    const ov = emp.callingSettings;
    return {
      employeeId: emp.id,
      fullName: emp.fullName,
      email: emp.email,
      role: emp.role.name,
      status: emp.status,
      teams: emp.teamMemberships.map((m) => m.team),
      overrides: {
        canInitiateCalls: ov?.canInitiateCalls ?? null,
        canUploadRecordings: ov?.canUploadRecordings ?? null,
        canDeleteRecordings: ov?.canDeleteRecordings ?? null,
        canViewOwnCallHistory: ov?.canViewOwnCallHistory ?? true,
        canViewTeamCallHistory: ov?.canViewTeamCallHistory ?? false,
      },
      effective: {
        canInitiateCalls:
          effectiveOrg.simCallingEnabled && (ov?.canInitiateCalls ?? true),
        canUploadRecordings:
          effectiveOrg.recordingUploadsEnabled &&
          (ov?.canUploadRecordings ?? true),
        canDeleteRecordings:
          effectiveOrg.allowRecordingDeletion &&
          (ov?.canDeleteRecordings ?? true),
        canViewOwnCallHistory: ov?.canViewOwnCallHistory ?? true,
        canViewTeamCallHistory:
          ["ADMIN", "MANAGER"].includes(emp.role.name) ||
          (emp.role.name === "TEAM_LEADER" &&
            (ov?.canViewTeamCallHistory ?? true)),
      },
      updatedAt: ov?.updatedAt ?? null,
    };
  });

  return {
    employees: rows,
    pagination: {
      page,
      limit,
      totalRecords,
      totalPages: Math.ceil(totalRecords / limit),
    },
  };
};

export const updateEmployeeCallingSettings = async (employeeId, data, user) => {
  if (!user?.id || !user?.organizationId) {
    throw createSettingsError("Authenticated organization is required.", 401);
  }

  const targetEmployee = await prisma.user.findFirst({
    where: {
      id: employeeId,
      organizationId: user.organizationId,
    },
    select: {
      id: true,
      fullName: true,
      email: true,
      role: { select: { name: true } },
    },
  });

  if (!targetEmployee) {
    throw createSettingsError(
      "Employee not found in your organization.",
      404,
      "EMPLOYEE_NOT_FOUND"
    );
  }

  const auditActions = new Set(["EMPLOYEE_SETTINGS_UPDATED"]);
  if (
    data.canUploadRecordings !== undefined ||
    data.canDeleteRecordings !== undefined
  ) {
    auditActions.add("RECORDING_PERMISSION_CHANGED");
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.employeeCallingSettings.upsert({
      where: { userId: targetEmployee.id },
      update: data,
      create: {
        organizationId: user.organizationId,
        userId: targetEmployee.id,
        ...data,
      },
      select: {
        userId: true,
        canInitiateCalls: true,
        canUploadRecordings: true,
        canDeleteRecordings: true,
        canViewOwnCallHistory: true,
        canViewTeamCallHistory: true,
        updatedAt: true,
      },
    });

    await tx.callingSettingsAuditLog.createMany({
      data: Array.from(auditActions).map((action) => ({
        organizationId: user.organizationId,
        actorId: user.id,
        targetUserId: targetEmployee.id,
        action,
        changedFields: data,
      })),
    });

    return {
      employeeId: targetEmployee.id,
      fullName: targetEmployee.fullName,
      email: targetEmployee.email,
      overrides: {
        canInitiateCalls: updated.canInitiateCalls,
        canUploadRecordings: updated.canUploadRecordings,
        canDeleteRecordings: updated.canDeleteRecordings,
        canViewOwnCallHistory: updated.canViewOwnCallHistory,
        canViewTeamCallHistory: updated.canViewTeamCallHistory,
      },
      updatedAt: updated.updatedAt,
    };
  });
};
