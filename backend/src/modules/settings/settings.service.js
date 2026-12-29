import prisma from "../../config/database.js";
import { recordAuditEvent } from "../audit/audit.service.js";

const createSettingsError = (message, statusCode = 400) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

export const DEFAULT_CRM_SETTINGS = {
  leadManagement: {
    defaultStatus: "NEW",
    defaultSource: "OTHER",
    duplicateHandling: "ALLOW", // ALLOW | FLAG | REJECT
  },
  followUps: {
    defaultReminderMinutes: 15,
    overdueBehavior: "NOTIFY_EMPLOYEE_AND_MANAGER",
    defaultAssignment: "LEAD_OWNER", // LEAD_OWNER | CREATOR
  },
  notifications: {
    leadAssignments: true,
    followUpReminders: true,
    overdueFollowUps: true,
    teamUpdates: true,
    automationAlerts: true,
    reminderLeadMinutes: 15,
  },
  automation: {
    automationEnabled: true,
    defaultAssignmentBehavior: "RESPECT_EXISTING",
  },
};

const mergeCrmSettings = (stored = {}) => {
  const raw = stored && typeof stored === "object" ? stored : {};
  return {
    leadManagement: {
      ...DEFAULT_CRM_SETTINGS.leadManagement,
      ...(raw.leadManagement || {}),
    },
    followUps: {
      ...DEFAULT_CRM_SETTINGS.followUps,
      ...(raw.followUps || {}),
    },
    notifications: {
      ...DEFAULT_CRM_SETTINGS.notifications,
      ...(raw.notifications || {}),
    },
    automation: {
      ...DEFAULT_CRM_SETTINGS.automation,
      ...(raw.automation || {}),
    },
  };
};

const PERMISSION_CATEGORY_MAP = {
  "dashboard.view": "Dashboard",
  "leads.view": "Leads",
  "leads.create": "Leads",
  "leads.update": "Leads",
  "leads.delete": "Leads",
  "leads.assign": "Leads",
  "calls.view": "Calling",
  "calls.manage": "Calling",
  "followups.manage": "Follow-ups",
  "whatsapp.view": "WhatsApp",
  "whatsapp.send": "WhatsApp",
  "whatsapp.manage": "WhatsApp",
  "whatsapp.templates.manage": "WhatsApp",
  "whatsapp.conversations.assign": "WhatsApp",
  "teams.view": "Teams",
  "teams.manage": "Teams",
  "users.view": "Employees",
  "users.manage": "Employees",
  "reports.view": "Reports",
  "automation.manage": "Automation",
  "settings.manage": "Settings",
};

const getPermissionCategory = (key) => {
  if (PERMISSION_CATEGORY_MAP[key]) return PERMISSION_CATEGORY_MAP[key];
  const prefix = String(key).split(".")[0];
  return prefix.charAt(0).toUpperCase() + prefix.slice(1);
};

export const getOrganizationSettings = async (user) => {
  if (!user?.organizationId) {
    throw createSettingsError("Authenticated organization is required.", 401);
  }

  const org = await prisma.organization.findUnique({
    where: { id: user.organizationId },
    select: {
      id: true,
      name: true,
      slug: true,
      email: true,
      phone: true,
      logoUrl: true,
      address: true,
      timezone: true,
      dateFormat: true,
      timeFormat: true,
      defaultLanguage: true,
      crmSettings: true,
      status: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!org) {
    throw createSettingsError("Organization not found.", 404);
  }

  return {
    ...org,
    crmSettings: mergeCrmSettings(org.crmSettings),
  };
};

export const updateOrganizationProfile = async (data, user) => {
  if (data.timezone) {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: data.timezone });
    } catch {
      throw createSettingsError(`Invalid timezone: "${data.timezone}".`, 400);
    }
  }

  const updated = await prisma.organization.update({
    where: { id: user.organizationId },
    data: {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.email !== undefined ? { email: data.email || null } : {}),
      ...(data.phone !== undefined ? { phone: data.phone || null } : {}),
      ...(data.logoUrl !== undefined ? { logoUrl: data.logoUrl || null } : {}),
      ...(data.address !== undefined ? { address: data.address || null } : {}),
      ...(data.timezone !== undefined ? { timezone: data.timezone } : {}),
      ...(data.dateFormat !== undefined ? { dateFormat: data.dateFormat } : {}),
      ...(data.timeFormat !== undefined ? { timeFormat: data.timeFormat } : {}),
      ...(data.defaultLanguage !== undefined
        ? { defaultLanguage: data.defaultLanguage }
        : {}),
    },
    select: {
      id: true,
      name: true,
      slug: true,
      email: true,
      phone: true,
      logoUrl: true,
      address: true,
      timezone: true,
      dateFormat: true,
      timeFormat: true,
      defaultLanguage: true,
      crmSettings: true,
      status: true,
      updatedAt: true,
    },
  });

  await prisma.organizationSettingsAuditLog.create({
    data: {
      organizationId: user.organizationId,
      actorId: user.id,
      section: "ORGANIZATION",
      action: "PROFILE_UPDATED",
      details: { changedFields: Object.keys(data) },
    },
  });

  await recordAuditEvent({
    organizationId: user.organizationId,
    actorUserId: user.id,
    module: "SETTINGS",
    action: "ORGANIZATION_SETTINGS_UPDATED",
    entityType: "Organization",
    entityId: user.organizationId,
    newValues: data,
  });

  return {
    ...updated,
    crmSettings: mergeCrmSettings(updated.crmSettings),
  };
};

export const updateCrmOperationalSettings = async (data, user) => {
  const existing = await prisma.organization.findUnique({
    where: { id: user.organizationId },
    select: { crmSettings: true },
  });
  if (!existing) {
    throw createSettingsError("Organization not found.", 404);
  }

  const current = mergeCrmSettings(existing.crmSettings);
  const next = {
    leadManagement: {
      ...current.leadManagement,
      ...(data.leadManagement || {}),
    },
    followUps: {
      ...current.followUps,
      ...(data.followUps || {}),
    },
    notifications: {
      ...current.notifications,
      ...(data.notifications || {}),
    },
    automation: {
      ...current.automation,
      ...(data.automation || {}),
    },
  };

  const updated = await prisma.organization.update({
    where: { id: user.organizationId },
    data: { crmSettings: next },
    select: { id: true, crmSettings: true, updatedAt: true },
  });

  await prisma.organizationSettingsAuditLog.create({
    data: {
      organizationId: user.organizationId,
      actorId: user.id,
      section: "OPERATIONAL",
      action: "CRM_SETTINGS_UPDATED",
      details: { updatedSections: Object.keys(data) },
    },
  });

  await recordAuditEvent({
    organizationId: user.organizationId,
    actorUserId: user.id,
    module: "SETTINGS",
    action: "OPERATIONAL_SETTINGS_UPDATED",
    entityType: "Organization",
    entityId: user.organizationId,
    previousValues: current,
    newValues: next,
  });

  return mergeCrmSettings(updated.crmSettings);
};

export const listRolesAndPermissions = async (user) => {
  const [roles, permissions] = await Promise.all([
    prisma.role.findMany({
      where: { organizationId: user.organizationId },
      orderBy: [{ isSystem: "desc" }, { name: "asc" }],
      include: {
        rolePermissions: {
          include: {
            permission: { select: { id: true, key: true, description: true } },
          },
        },
        users: {
          select: { id: true, fullName: true, email: true, status: true },
        },
      },
    }),
    prisma.permission.findMany({
      orderBy: { key: "asc" },
    }),
  ]);

  const groupedPermissions = {};
  for (const perm of permissions) {
    const category = getPermissionCategory(perm.key);
    if (!groupedPermissions[category]) groupedPermissions[category] = [];
    groupedPermissions[category].push({
      id: perm.id,
      key: perm.key,
      description: perm.description,
      category,
    });
  }

  return {
    roles: roles.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      isSystem: r.isSystem,
      permissionKeys: r.rolePermissions.map((rp) => rp.permission.key),
      users: r.users,
      userCount: r.users.length,
    })),
    permissions: permissions.map((p) => ({
      ...p,
      category: getPermissionCategory(p.key),
    })),
    groupedPermissions,
  };
};

export const createCustomRole = async (data, user) => {
  const normalizedName = data.name.trim().toUpperCase().replace(/\s+/g, "_");
  const existing = await prisma.role.findUnique({
    where: {
      organizationId_name: {
        organizationId: user.organizationId,
        name: normalizedName,
      },
    },
  });
  if (existing) {
    throw createSettingsError(`Role "${normalizedName}" already exists.`, 409);
  }

  const perms = data.permissionKeys?.length
    ? await prisma.permission.findMany({
        where: { key: { in: data.permissionKeys } },
        select: { id: true, key: true },
      })
    : [];

  const created = await prisma.role.create({
    data: {
      organizationId: user.organizationId,
      name: normalizedName,
      description: data.description || null,
      isSystem: false,
      rolePermissions: {
        create: perms.map((p) => ({ permissionId: p.id })),
      },
    },
    include: {
      rolePermissions: { include: { permission: true } },
    },
  });

  await prisma.organizationSettingsAuditLog.create({
    data: {
      organizationId: user.organizationId,
      actorId: user.id,
      section: "ROLES",
      action: "ROLE_CREATED",
      details: { roleId: created.id, name: created.name },
    },
  });

  await recordAuditEvent({
    organizationId: user.organizationId,
    actorUserId: user.id,
    module: "ROLE",
    action: "ROLE_CREATED",
    entityType: "Role",
    entityId: created.id,
    newValues: {
      name: created.name,
      permissionKeys: created.rolePermissions.map((rp) => rp.permission.key),
    },
  });

  return {
    id: created.id,
    name: created.name,
    description: created.description,
    isSystem: created.isSystem,
    permissionKeys: created.rolePermissions.map((rp) => rp.permission.key),
  };
};

export const updateRolePermissions = async (roleId, permissionKeys, user) => {
  const role = await prisma.role.findFirst({
    where: { id: roleId, organizationId: user.organizationId },
    select: { id: true, name: true },
  });
  if (!role) {
    throw createSettingsError("Role not found in your organization.", 404);
  }

  // Prevent removing core admin permissions from ADMIN role
  if (
    role.name === "ADMIN" &&
    (!permissionKeys.includes("settings.manage") ||
      !permissionKeys.includes("users.manage"))
  ) {
    throw createSettingsError(
      "Cannot remove settings.manage or users.manage from the ADMIN role.",
      400
    );
  }

  const perms = permissionKeys.length
    ? await prisma.permission.findMany({
        where: { key: { in: permissionKeys } },
        select: { id: true, key: true },
      })
    : [];

  if (perms.length !== permissionKeys.length) {
    throw createSettingsError("One or more permission keys are invalid.", 400);
  }

  await prisma.$transaction([
    prisma.rolePermission.deleteMany({ where: { roleId: role.id } }),
    ...(perms.length > 0
      ? [
          prisma.rolePermission.createMany({
            data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })),
          }),
        ]
      : []),
    prisma.organizationSettingsAuditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        section: "ROLES",
        action: "ROLE_PERMISSIONS_UPDATED",
        details: { roleId: role.id, roleName: role.name, permissionKeys },
      },
    }),
  ]);

  await recordAuditEvent({
    organizationId: user.organizationId,
    actorUserId: user.id,
    module: "ROLE",
    action: "ROLE_PERMISSIONS_UPDATED",
    entityType: "Role",
    entityId: role.id,
    newValues: { roleName: role.name, permissionKeys },
  });

  return {
    id: role.id,
    name: role.name,
    permissionKeys: perms.map((p) => p.key),
  };
};

export const getSettingsAuditLogs = async (user, query = {}) => {
  const limit = Math.min(100, Number(query.limit || 25));
  return prisma.organizationSettingsAuditLog.findMany({
    where: { organizationId: user.organizationId },
    take: limit,
    orderBy: { createdAt: "desc" },
    include: {
      actor: { select: { id: true, fullName: true, email: true } },
    },
  });
};
