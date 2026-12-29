import prisma from "../../config/database.js";

const createAuditError = (message, statusCode = 400) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

const SENSITIVE_KEY_PATTERN =
  /password|hash|token|secret|authorization|cookie|apikey|credential/i;

export const sanitizeAuditData = (value, depth = 0) => {
  if (value === null || value === undefined) return null;
  if (depth > 6) return "[TRUNCATED]";
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAuditData(item, depth + 1));
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === "object") {
    const cleaned = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        cleaned[k] = "[REDACTED]";
      } else {
        cleaned[k] = sanitizeAuditData(v, depth + 1);
      }
    }
    return cleaned;
  }
  return value;
};

export const extractRequestContext = (req) => {
  if (!req) return { ipAddress: null, userAgent: null };
  const forwarded = req.headers?.["x-forwarded-for"];
  const ipAddress =
    (typeof forwarded === "string" ? forwarded.split(",")[0].trim() : null) ||
    req.ip ||
    req.socket?.remoteAddress ||
    null;
  const userAgent =
    typeof req.headers?.["user-agent"] === "string"
      ? req.headers["user-agent"].slice(0, 300)
      : null;
  return { ipAddress, userAgent };
};

export const recordAuditEvent = async (
  {
    organizationId,
    actorUserId = null,
    module,
    action,
    entityType,
    entityId = null,
    previousValues = null,
    newValues = null,
    ipAddress = null,
    userAgent = null,
    metadata = null,
  },
  tx = null
) => {
  if (!organizationId || !module || !action || !entityType) {
    throw new Error("Missing required audit log fields.");
  }

  const client = tx || prisma;

  return client.auditLog.create({
    data: {
      organizationId,
      actorUserId: actorUserId || null,
      module: String(module).toUpperCase(),
      action: String(action).toUpperCase(),
      entityType: String(entityType),
      entityId: entityId ? String(entityId) : null,
      previousValues: previousValues ? sanitizeAuditData(previousValues) : undefined,
      newValues: newValues ? sanitizeAuditData(newValues) : undefined,
      ipAddress: ipAddress ? String(ipAddress).slice(0, 100) : null,
      userAgent: userAgent ? String(userAgent).slice(0, 300) : null,
      metadata: metadata ? sanitizeAuditData(metadata) : undefined,
    },
  });
};

const assertAuditAccess = (user) => {
  if (!user?.organizationId) {
    throw createAuditError("Authenticated organization is required.", 401);
  }
  if (!["ADMIN", "MANAGER"].includes(user.role)) {
    throw createAuditError(
      "Only authorized administrators and managers can view audit logs.",
      403
    );
  }
};

export const listAuditLogs = async (query, user) => {
  assertAuditAccess(user);

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const skip = (page - 1) * limit;
  const sortOrder = query.sortOrder === "asc" ? "asc" : "desc";

  let start = null;
  let end = null;
  if (query.startDate) {
    start = /^\d{4}-\d{2}-\d{2}$/.test(query.startDate)
      ? new Date(`${query.startDate}T00:00:00.000Z`)
      : new Date(query.startDate);
    if (Number.isNaN(start.getTime())) {
      throw createAuditError("Invalid startDate.", 400);
    }
  }
  if (query.endDate) {
    end = /^\d{4}-\d{2}-\d{2}$/.test(query.endDate)
      ? new Date(`${query.endDate}T23:59:59.999Z`)
      : new Date(query.endDate);
    if (Number.isNaN(end.getTime())) {
      throw createAuditError("Invalid endDate.", 400);
    }
  }
  if (start && end && start > end) {
    throw createAuditError("startDate cannot be after endDate.", 400);
  }

  const where = {
    organizationId: user.organizationId,
    ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
    ...(query.module ? { module: query.module.toUpperCase() } : {}),
    ...(query.action ? { action: query.action.toUpperCase() } : {}),
    ...(query.entityType ? { entityType: query.entityType } : {}),
    ...(start || end
      ? {
          createdAt: {
            ...(start ? { gte: start } : {}),
            ...(end ? { lte: end } : {}),
          },
        }
      : {}),
  };

  const [logs, totalRecords] = await prisma.$transaction([
    prisma.auditLog.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: sortOrder },
      include: {
        actor: {
          select: { id: true, fullName: true, email: true },
        },
      },
    }),
    prisma.auditLog.count({ where }),
  ]);

  return {
    logs,
    pagination: {
      page,
      limit,
      totalRecords,
      totalPages: Math.max(1, Math.ceil(totalRecords / limit)),
    },
  };
};

export const getAuditLogById = async (auditId, user) => {
  assertAuditAccess(user);

  const log = await prisma.auditLog.findFirst({
    where: {
      id: auditId,
      organizationId: user.organizationId,
    },
    include: {
      actor: {
        select: { id: true, fullName: true, email: true },
      },
    },
  });

  if (!log) {
    throw createAuditError("Audit log entry not found.", 404);
  }

  return log;
};
