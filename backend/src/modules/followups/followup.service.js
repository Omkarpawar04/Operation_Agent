
import prisma from "../../config/database.js";
import { createNotificationIfAllowed } from "../notifications/notifications.service.js";
import { recordAuditEvent } from "../audit/audit.service.js";

export const createFollowUp = async (data, user) => {
  const lead = await prisma.lead.findFirst({
    where: {
      id: data.leadId,
      organizationId: user.organizationId,
    },
  });

  if (!lead) {
    throw new Error("LEAD_NOT_FOUND");
  }

  const employee = await prisma.user.findFirst({
    where: {
      id: data.assignedToId,
      organizationId: user.organizationId,
      status: "ACTIVE",
    },
  });

  if (!employee) {
    throw new Error("EMPLOYEE_NOT_FOUND");
  }

  const dueAtDate = new Date(data.dueAt);

  // Prevent duplicate pending follow-ups when a client retries the same request
  const existingDuplicate = await prisma.followUp.findFirst({
    where: {
      organizationId: user.organizationId,
      leadId: data.leadId,
      status: "PENDING",
      title: data.title,
      dueAt: dueAtDate,
    },
    include: {
      lead: {
        select: {
          id: true,
          fullName: true,
          phone: true,
        },
      },
      assignedTo: {
        select: {
          id: true,
          fullName: true,
          email: true,
        },
      },
    },
  });

  if (existingDuplicate) {
    return existingDuplicate;
  }

  const created = await prisma.followUp.create({
    data: {
      organizationId: user.organizationId,
      leadId: data.leadId,
      assignedToId: data.assignedToId,
      createdById: user.id,
      type: data.type,
      title: data.title,
      description: data.description || null,
      dueAt: dueAtDate,
    },
    include: {
      lead: {
        select: {
          id: true,
          fullName: true,
          phone: true,
        },
      },
      assignedTo: {
        select: {
          id: true,
          fullName: true,
          email: true,
        },
      },
    },
  });

  await recordAuditEvent({
    organizationId: user.organizationId,
    actorUserId: user.id,
    module: "FOLLOW_UP",
    action: "FOLLOW_UP_CREATED",
    entityType: "FollowUp",
    entityId: created.id,
    newValues: { title: created.title, dueAt: created.dueAt, assignedToId: created.assignedToId },
  });

  return created;
};

export const getFollowUps = async (user, filters) => {
  const {
    status,
    type,
    leadId,
    assignedToId,
    page = 1,
    limit = 10,
  } = filters;

  const pageNumber = Math.max(1, Number(page) || 1);
  const limitNumber = Math.min(100, Math.max(1, Number(limit) || 10));

  const where = {
    organizationId: user.organizationId,
    ...(status ? { status } : {}),
    ...(type ? { type } : {}),
    ...(leadId ? { leadId } : {}),
    ...(assignedToId ? { assignedToId } : {}),
  };

  const [followUps, total] = await prisma.$transaction([
    prisma.followUp.findMany({
      where,
      skip: (pageNumber - 1) * limitNumber,
      take: limitNumber,
      orderBy: { dueAt: "asc" },
      include: {
        lead: {
          select: {
            id: true,
            fullName: true,
            phone: true,
          },
        },
        assignedTo: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
    }),
    prisma.followUp.count({ where }),
  ]);

  return {
    followUps,
    pagination: {
      total,
      page: pageNumber,
      limit: limitNumber,
      totalPages: Math.ceil(total / limitNumber),
    },
  };
};

export const getFollowUpById = async (id, user) => {
  return prisma.followUp.findFirst({
    where: {
      id,
      organizationId: user.organizationId,
    },
    include: {
      lead: true,
      assignedTo: {
        select: {
          id: true,
          fullName: true,
          email: true,
        },
      },
      createdBy: {
        select: {
          id: true,
          fullName: true,
        },
      },
    },
  });
};

export const completeFollowUp = async (id, data, user) => {
  const existing = await prisma.followUp.findFirst({
    where: {
      id,
      organizationId: user.organizationId,
    },
  });

  if (!existing) throw new Error("FOLLOWUP_NOT_FOUND");

  if (existing.status !== "PENDING") {
    throw new Error("FOLLOWUP_NOT_PENDING");
  }

  const updated = await prisma.followUp.update({
    where: { id },
    data: {
      status: "COMPLETED",
      completedAt: new Date(),
      outcome: data.outcome || null,
    },
  });

  if (existing.createdById && existing.createdById !== user.id) {
    await createNotificationIfAllowed({
      organizationId: user.organizationId,
      userId: existing.createdById,
      type: "FOLLOW_UP_COMPLETED",
      title: "Follow-up Completed",
      message: `Follow-up "${existing.title}" was completed.`,
      leadId: existing.leadId,
      followUpId: existing.id,
      relatedEmployeeId: user.id,
      dedupeKey: `fu-completed:${existing.id}`,
    });
  }

  await recordAuditEvent({
    organizationId: user.organizationId,
    actorUserId: user.id,
    module: "FOLLOW_UP",
    action: "FOLLOW_UP_COMPLETED",
    entityType: "FollowUp",
    entityId: existing.id,
    previousValues: { status: existing.status },
    newValues: { status: "COMPLETED", outcome: data.outcome || null },
  });

  return updated;
};

export const cancelFollowUp = async (id, user) => {
  const existing = await prisma.followUp.findFirst({
    where: {
      id,
      organizationId: user.organizationId,
    },
  });

  if (!existing) throw new Error("FOLLOWUP_NOT_FOUND");

  if (existing.status !== "PENDING") {
    throw new Error("FOLLOWUP_NOT_PENDING");
  }

  const updated = await prisma.followUp.update({
    where: { id },
    data: {
      status: "CANCELLED",
    },
  });

  if (existing.assignedToId && existing.assignedToId !== user.id) {
    await createNotificationIfAllowed({
      organizationId: user.organizationId,
      userId: existing.assignedToId,
      type: "FOLLOW_UP_CANCELLED",
      title: "Follow-up Cancelled",
      message: `Follow-up "${existing.title}" was cancelled.`,
      leadId: existing.leadId,
      followUpId: existing.id,
      relatedEmployeeId: user.id,
      dedupeKey: `fu-cancelled:${existing.id}`,
    });
  }

  await recordAuditEvent({
    organizationId: user.organizationId,
    actorUserId: user.id,
    module: "FOLLOW_UP",
    action: "FOLLOW_UP_CANCELLED",
    entityType: "FollowUp",
    entityId: existing.id,
    previousValues: { status: existing.status },
    newValues: { status: "CANCELLED" },
  });

  return updated;
};

export const updateFollowUp = async (id, data, user) => {
  const existing = await prisma.followUp.findFirst({
    where: {
      id,
      organizationId: user.organizationId,
    },
  });

  if (!existing) throw new Error("FOLLOWUP_NOT_FOUND");

  if (existing.status !== "PENDING") {
    throw new Error("FOLLOWUP_NOT_PENDING");
  }

  const updateData = {};
  if (data.type !== undefined) updateData.type = data.type;
  if (data.title !== undefined) updateData.title = data.title;
  if (data.description !== undefined) {
    updateData.description = data.description || null;
  }
  if (data.dueAt !== undefined) updateData.dueAt = new Date(data.dueAt);

  const updated = await prisma.followUp.update({
    where: { id },
    data: updateData,
    include: {
      lead: {
        select: {
          id: true,
          fullName: true,
          phone: true,
        },
      },
      assignedTo: {
        select: {
          id: true,
          fullName: true,
          email: true,
        },
      },
    },
  });

  await recordAuditEvent({
    organizationId: user.organizationId,
    actorUserId: user.id,
    module: "FOLLOW_UP",
    action: data.dueAt ? "FOLLOW_UP_RESCHEDULED" : "FOLLOW_UP_UPDATED",
    entityType: "FollowUp",
    entityId: existing.id,
    previousValues: { title: existing.title, dueAt: existing.dueAt },
    newValues: { title: updated.title, dueAt: updated.dueAt },
  });

  return updated;
};

export const getOverdueFollowUps = async (user) => {
  return prisma.followUp.findMany({
    where: {
      organizationId: user.organizationId,
      status: "PENDING",
      dueAt: { lt: new Date() },
    },
    orderBy: { dueAt: "asc" },
    include: {
      lead: {
        select: {
          id: true,
          fullName: true,
          phone: true,
        },
      },
      assignedTo: {
        select: {
          id: true,
          fullName: true,
        },
      },
    },
  });
};
