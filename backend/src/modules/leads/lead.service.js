
import prisma from "../../config/database.js";
import { distributeLeadIfEnabled } from "../automation/leadDistribution.service.js";
import { triggerAutomation } from "../automation/automation.service.js";
import { createNotificationIfAllowed } from "../notifications/notifications.service.js";
import { recordAuditEvent } from "../audit/audit.service.js";

const createLeadError = (message, statusCode = 400) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

export const createLead = async (data, user) => {
  const lead = await prisma.$transaction(async (tx) => {
    const created = await tx.lead.create({
      data: {
        organizationId: user.organizationId,
        fullName: data.fullName,
        email: data.email || null,
        phone: data.phone,
        alternatePhone: data.alternatePhone || null,
        company: data.company || null,
        designation: data.designation || null,
        source: data.source || "OTHER",
        status: data.status || "NEW",
        notes: data.notes || null,
      },
    });

    await tx.leadAuditLog.create({
      data: {
        organizationId: user.organizationId,
        leadId: created.id,
        actorId: user?.id || null,
        action: "CREATED",
        description: `Lead "${created.fullName}" created (${created.source}, ${created.status}).`,
        metadata: {
          source: created.source,
          status: created.status,
        },
      },
    });

    await recordAuditEvent(
      {
        organizationId: user.organizationId,
        actorUserId: user?.id || null,
        module: "LEAD",
        action: "LEAD_CREATED",
        entityType: "Lead",
        entityId: created.id,
        newValues: {
          fullName: created.fullName,
          phone: created.phone,
          source: created.source,
          status: created.status,
        },
      },
      tx
    );

    return created;
  });

  // Automatic lead distribution (serialized per organization)
  let effectiveLead = lead;
  const distResult = await distributeLeadIfEnabled(lead.id, user);
  if (distResult?.assigned && distResult.lead) {
    effectiveLead = distResult.lead;
  }

  await triggerAutomation("LEAD_CREATED", {
    organizationId: user.organizationId,
    eventKey: `lead-created:${lead.id}`,
    lead: effectiveLead,
    actorId: user?.id || null,
  });

  if (distResult?.assigned) {
    await createNotificationIfAllowed({
      organizationId: user.organizationId,
      userId: effectiveLead.assignedToId,
      type: "LEAD_ASSIGNED",
      title: "New Lead Assigned",
      message: `Lead "${effectiveLead.fullName}" was automatically assigned to you.`,
      leadId: effectiveLead.id,
      relatedEmployeeId: user?.id || null,
      dedupeKey: `lead-auto-assigned:${effectiveLead.id}:${effectiveLead.assignedToId}`,
    });

    await triggerAutomation("LEAD_ASSIGNED", {
      organizationId: user.organizationId,
      eventKey: `lead-assigned:${lead.id}:${effectiveLead.assignedToId}`,
      lead: effectiveLead,
      actorId: user?.id || null,
    });
  }

  return effectiveLead;
};

const parseFilterDate = (val, isEnd = false) => {
  if (!val) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
    return new Date(`${val}T${isEnd ? "23:59:59.999" : "00:00:00.000"}Z`);
  }
  return new Date(val);
};

export const getAllLeads = async (user, filters = {}) => {
  const {
    search,
    fullName,
    phone,
    email,
    company,
    status,
    source,
    assignedToId,
    teamId,
    createdFrom,
    createdTo,
    updatedFrom,
    updatedTo,
    sort,
    sortBy = "createdAt",
    sortOrder = "desc",
    page = 1,
    limit = 10,
  } = filters;

  const where = {
    organizationId: user.organizationId,
  };

  // Role-based visibility
  if (user.role === "AGENT") {
    where.assignedToId = user.id;
  } else if (teamId) {
    const team = await prisma.team.findFirst({
      where: { id: teamId, organizationId: user.organizationId },
      select: { members: { select: { userId: true } } },
    });
    if (!team) {
      throw createLeadError("Team not found in your organization.", 404);
    }
    const memberIds = team.members.map((m) => m.userId);
    if (assignedToId) {
      where.assignedToId = memberIds.includes(assignedToId)
        ? assignedToId
        : "__none__";
    } else {
      where.assignedToId = { in: memberIds };
    }
  } else if (assignedToId) {
    where.assignedToId = assignedToId;
  }

  if (status) where.status = status;
  if (source) where.source = source;
  if (fullName) where.fullName = { contains: fullName, mode: "insensitive" };
  if (phone) where.phone = { contains: phone };
  if (email) where.email = { contains: email, mode: "insensitive" };
  if (company) where.company = { contains: company, mode: "insensitive" };

  if (createdFrom || createdTo) {
    where.createdAt = {
      ...(createdFrom ? { gte: parseFilterDate(createdFrom, false) } : {}),
      ...(createdTo ? { lte: parseFilterDate(createdTo, true) } : {}),
    };
  }

  if (updatedFrom || updatedTo) {
    where.updatedAt = {
      ...(updatedFrom ? { gte: parseFilterDate(updatedFrom, false) } : {}),
      ...(updatedTo ? { lte: parseFilterDate(updatedTo, true) } : {}),
    };
  }

  if (search) {
    where.OR = [
      { fullName: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
      { phone: { contains: search } },
      { company: { contains: search, mode: "insensitive" } },
    ];
  }

  let orderBy = { createdAt: "desc" };
  if (sort === "oldest") {
    orderBy = { createdAt: "asc" };
  } else if (sort === "recently_updated") {
    orderBy = { updatedAt: "desc" };
  } else if (sort === "name_asc") {
    orderBy = { fullName: "asc" };
  } else if (sort === "name_desc") {
    orderBy = { fullName: "desc" };
  } else if (sort === "newest") {
    orderBy = { createdAt: "desc" };
  } else if (["createdAt", "updatedAt", "fullName"].includes(sortBy)) {
    orderBy = { [sortBy]: sortOrder === "asc" ? "asc" : "desc" };
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 10));
  const skip = (pageNum - 1) * limitNum;

  const [leads, total] = await prisma.$transaction([
    prisma.lead.findMany({
      where,
      skip,
      take: limitNum,
      orderBy,
      include: {
        assignedTo: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
    }),
    prisma.lead.count({ where }),
  ]);

  return {
    leads,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum),
    },
  };
};

export const getLeadById = async (leadId, user) => {
  return prisma.lead.findFirst({
    where: {
      id: leadId,
      organizationId: user.organizationId,
    },
    include: {
      assignedTo: {
        select: {
          id: true,
          fullName: true,
          email: true,
        },
      },
    },
  });
};

export const updateLead = async (leadId, data, user) => {
  const existingLead = await prisma.lead.findFirst({
    where: {
      id: leadId,
      organizationId: user.organizationId,
    },
  });

  if (!existingLead) return null;

  const updatedLead = await prisma.$transaction(async (tx) => {
    const saved = await tx.lead.update({
      where: { id: leadId },
      data,
    });

    if (data.status && existingLead.status !== saved.status) {
      await tx.leadAuditLog.create({
        data: {
          organizationId: user.organizationId,
          leadId,
          actorId: user?.id || null,
          action: "STATUS_CHANGED",
          description: `Status changed from ${existingLead.status} to ${saved.status}.`,
          metadata: {
            fromStatus: existingLead.status,
            toStatus: saved.status,
          },
        },
      });

      await recordAuditEvent(
        {
          organizationId: user.organizationId,
          actorUserId: user?.id || null,
          module: "LEAD",
          action: "LEAD_STATUS_CHANGED",
          entityType: "Lead",
          entityId: leadId,
          previousValues: { status: existingLead.status },
          newValues: { status: saved.status },
        },
        tx
      );
    }

    const trackedFields = [
      "fullName",
      "email",
      "phone",
      "alternatePhone",
      "company",
      "designation",
      "source",
      "notes",
    ];
    const changedFields = trackedFields.filter(
      (field) =>
        Object.prototype.hasOwnProperty.call(data, field) &&
        (existingLead[field] ?? null) !== (saved[field] ?? null)
    );

    if (changedFields.length > 0) {
      const prevSnapshot = {};
      const newSnapshot = {};
      for (const f of changedFields) {
        prevSnapshot[f] = existingLead[f] ?? null;
        newSnapshot[f] = saved[f] ?? null;
      }

      await tx.leadAuditLog.create({
        data: {
          organizationId: user.organizationId,
          leadId,
          actorId: user?.id || null,
          action: "UPDATED",
          description: `Lead details updated (${changedFields.join(", ")}).`,
          metadata: {
            changedFields,
          },
        },
      });

      await recordAuditEvent(
        {
          organizationId: user.organizationId,
          actorUserId: user?.id || null,
          module: "LEAD",
          action: "LEAD_UPDATED",
          entityType: "Lead",
          entityId: leadId,
          previousValues: prevSnapshot,
          newValues: newSnapshot,
        },
        tx
      );
    }

    return saved;
  });

  if (data.status && existingLead.status !== updatedLead.status) {
    await triggerAutomation("LEAD_STATUS_CHANGED", {
      organizationId: user.organizationId,
      eventKey: `lead-status:${leadId}:${existingLead.status}->${updatedLead.status}:${updatedLead.updatedAt.getTime()}`,
      lead: updatedLead,
      actorId: user?.id || null,
    });
  }

  return updatedLead;
};

export const deleteLead = async (leadId, user) => {
  const existingLead = await prisma.lead.findFirst({
    where: {
      id: leadId,
      organizationId: user.organizationId,
    },
  });

  if (!existingLead) return null;

  return prisma.$transaction(async (tx) => {
    const deleted = await tx.lead.delete({
      where: { id: leadId },
    });

    await recordAuditEvent(
      {
        organizationId: user.organizationId,
        actorUserId: user?.id || null,
        module: "LEAD",
        action: "LEAD_DELETED",
        entityType: "Lead",
        entityId: leadId,
        previousValues: {
          fullName: existingLead.fullName,
          phone: existingLead.phone,
          status: existingLead.status,
        },
      },
      tx
    );

    return deleted;
  });
};


export const assignLead = async (leadId, employeeId, user) => {
  const lead = await prisma.lead.findFirst({
    where: {
      id: leadId,
      organizationId: user.organizationId,
    },
    include: {
      assignedTo: {
        select: { id: true, fullName: true },
      },
    },
  });

  if (!lead) {
    throw new Error("LEAD_NOT_FOUND");
  }

  const employee = await prisma.user.findFirst({
    where: {
      id: employeeId,
      organizationId: user.organizationId,
      status: "ACTIVE",
    },
    select: {
      id: true,
      fullName: true,
      email: true,
    },
  });

  if (!employee) {
    throw new Error("EMPLOYEE_NOT_FOUND");
  }

  const updatedLead = await prisma.$transaction(async (tx) => {
    const saved = await tx.lead.update({
      where: {
        id: leadId,
      },
      data: {
        assignedToId: employeeId,
      },
      include: {
        assignedTo: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
    });

    const isReassignment = Boolean(lead.assignedToId);
    if (lead.assignedToId !== employeeId) {
      await tx.leadAuditLog.create({
        data: {
          organizationId: user.organizationId,
          leadId,
          actorId: user?.id || null,
          action: isReassignment ? "REASSIGNED" : "ASSIGNED",
          description: isReassignment
            ? `Reassigned from ${lead.assignedTo?.fullName || "previous employee"} to ${employee.fullName}.`
            : `Assigned to ${employee.fullName}.`,
          metadata: {
            previousAssigneeId: lead.assignedToId || null,
            previousAssigneeName: lead.assignedTo?.fullName || null,
            newAssigneeId: employee.id,
            newAssigneeName: employee.fullName,
          },
        },
      });

      await recordAuditEvent(
        {
          organizationId: user.organizationId,
          actorUserId: user?.id || null,
          module: "LEAD",
          action: isReassignment ? "LEAD_REASSIGNED" : "LEAD_ASSIGNED",
          entityType: "Lead",
          entityId: leadId,
          previousValues: { assignedToId: lead.assignedToId || null },
          newValues: { assignedToId: employee.id, assigneeName: employee.fullName },
        },
        tx
      );
    }

    return saved;
  });

  if (lead.assignedToId !== employeeId) {
    const isReassignment = Boolean(lead.assignedToId);
    await createNotificationIfAllowed({
      organizationId: user.organizationId,
      userId: employeeId,
      type: isReassignment ? "LEAD_REASSIGNED" : "LEAD_ASSIGNED",
      title: isReassignment ? "Lead Reassigned to You" : "New Lead Assigned",
      message: `Lead "${updatedLead.fullName}" was ${isReassignment ? "reassigned" : "assigned"} to you.`,
      leadId: updatedLead.id,
      relatedEmployeeId: user?.id || null,
      dedupeKey: `lead-assign:${leadId}:${employeeId}:${updatedLead.updatedAt.getTime()}`,
    });

    await triggerAutomation("LEAD_ASSIGNED", {
      organizationId: user.organizationId,
      eventKey: `lead-assigned:${leadId}:${employeeId}:${updatedLead.updatedAt.getTime()}`,
      lead: updatedLead,
      actorId: user?.id || null,
    });
  }

  return updatedLead;
};

export const getAssignedLeads = async (user, employeeId) => {
  return prisma.lead.findMany({
    where: {
      organizationId: user.organizationId,
      assignedToId: employeeId,
    },
    orderBy: {
      updatedAt: "desc",
    },
  });
};

export const getUnassignedLeads = async (user) => {
  return prisma.lead.findMany({
    where: {
      organizationId: user.organizationId,
      assignedToId: null,
    },
    orderBy: {
      createdAt: "desc",
    },
  });
};

export const getLeadActivities = async (leadId, filters = {}, user) => {
  if (!user?.organizationId) {
    throw createLeadError("Authenticated organization is required.", 401);
  }

  const lead = await prisma.lead.findFirst({
    where: {
      id: leadId,
      organizationId: user.organizationId,
    },
    include: {
      assignedTo: {
        select: { id: true, fullName: true, email: true },
      },
    },
  });

  if (!lead) {
    throw createLeadError("Lead not found.", 404);
  }

  if (
    user.role === "AGENT" &&
    lead.assignedToId &&
    lead.assignedToId !== user.id
  ) {
    throw createLeadError(
      "You are not authorized to view activities for a lead assigned to another employee.",
      403
    );
  }

  const { type = "ALL", page = 1, limit = 20, sortOrder = "desc" } = filters;

  const canViewWhatsApp =
    !Array.isArray(user.permissions) ||
    user.permissions.includes("whatsapp.view");

  const needCalls = type === "ALL" || type === "CALLS";
  const needWhatsApp =
    canViewWhatsApp && (type === "ALL" || type === "WHATSAPP");
  const needFollowUps = type === "ALL" || type === "FOLLOW_UPS";
  const needLeadUpdates = type === "ALL" || type === "LEAD_UPDATES";
  const needAssignments = type === "ALL" || type === "ASSIGNMENTS";

  const [calls, whatsappMessages, followUps, leadAudits, waAssignments] =
    await Promise.all([
      needCalls
        ? prisma.call.findMany({
            where: {
              organizationId: user.organizationId,
              leadId: lead.id,
            },
            include: {
              employee: {
                select: { id: true, fullName: true, email: true },
              },
            },
          })
        : Promise.resolve([]),
      needWhatsApp
        ? prisma.whatsAppMessage.findMany({
            where: {
              organizationId: user.organizationId,
              conversation: {
                organizationId: user.organizationId,
                leadId: lead.id,
              },
            },
            include: {
              sender: {
                select: { id: true, fullName: true, email: true },
              },
              conversation: {
                select: { id: true, contactPhone: true, contactName: true },
              },
            },
          })
        : Promise.resolve([]),
      needFollowUps
        ? prisma.followUp.findMany({
            where: {
              organizationId: user.organizationId,
              leadId: lead.id,
            },
            include: {
              createdBy: {
                select: { id: true, fullName: true, email: true },
              },
              assignedTo: {
                select: { id: true, fullName: true, email: true },
              },
            },
          })
        : Promise.resolve([]),
      needLeadUpdates || needAssignments
        ? prisma.leadAuditLog.findMany({
            where: {
              organizationId: user.organizationId,
              leadId: lead.id,
              action: {
                in: [
                  ...(needLeadUpdates ? ["CREATED", "UPDATED", "STATUS_CHANGED"] : []),
                  ...(needAssignments ? ["ASSIGNED", "REASSIGNED"] : []),
                ],
              },
            },
            include: {
              actor: {
                select: { id: true, fullName: true, email: true },
              },
            },
          })
        : Promise.resolve([]),
      needAssignments && canViewWhatsApp
        ? prisma.whatsAppConversationAssignment.findMany({
            where: {
              organizationId: user.organizationId,
              conversation: {
                organizationId: user.organizationId,
                leadId: lead.id,
              },
            },
            include: {
              assignedBy: {
                select: { id: true, fullName: true, email: true },
              },
              previousAssignee: {
                select: { id: true, fullName: true },
              },
              newAssignee: {
                select: { id: true, fullName: true },
              },
            },
          })
        : Promise.resolve([]),
    ]);

  const activities = [];

  for (const call of calls) {
    const isIncoming = call.direction === "INCOMING";
    const outcomePart = call.outcome ? ` · Outcome: ${call.outcome}` : "";
    const durationPart =
      call.duration > 0 ? ` · ${call.duration}s` : "";
    activities.push({
      id: `call:${call.id}`,
      category: "CALLS",
      activityType: isIncoming ? "CALL_INCOMING" : "CALL_OUTGOING",
      title: `${isIncoming ? "Incoming" : "Outgoing"} Call (${call.status})`,
      description: `${isIncoming ? `From ${call.fromNumber}` : `To ${call.toNumber}`}${outcomePart}${durationPart}`,
      timestamp: (call.startedAt || call.createdAt).toISOString(),
      employee: call.employee || null,
      details: {
        callId: call.id,
        direction: call.direction,
        status: call.status,
        outcome: call.outcome,
        duration: call.duration,
        fromNumber: call.fromNumber,
        toNumber: call.toNumber,
        notes: call.notes,
      },
    });
  }

  for (const msg of whatsappMessages) {
    const isInbound = msg.direction === "INBOUND";
    const preview =
      msg.content && msg.content.trim().length > 0
        ? msg.content.trim()
        : `[${msg.messageType}]`;
    activities.push({
      id: `wa-msg:${msg.id}`,
      category: "WHATSAPP",
      activityType: isInbound ? "WHATSAPP_RECEIVED" : "WHATSAPP_SENT",
      title: isInbound
        ? "WhatsApp Message Received"
        : `WhatsApp Message Sent (${msg.status})`,
      description: preview,
      timestamp: (msg.sentAt || msg.createdAt).toISOString(),
      employee: msg.sender || null,
      details: {
        messageId: msg.id,
        conversationId: msg.conversationId,
        direction: msg.direction,
        messageType: msg.messageType,
        status: msg.status,
        content: msg.content,
        sentAt: msg.sentAt,
        deliveredAt: msg.deliveredAt,
        readAt: msg.readAt,
        errorMessage: msg.errorMessage,
      },
    });
  }

  for (const f of followUps) {
    activities.push({
      id: `followup-created:${f.id}`,
      category: "FOLLOW_UPS",
      activityType: "FOLLOW_UP_CREATED",
      title: `Follow-up Scheduled (${f.type})`,
      description: `${f.title} · Due ${new Date(f.dueAt).toLocaleString()}`,
      timestamp: f.createdAt.toISOString(),
      employee: f.createdBy || null,
      details: {
        followUpId: f.id,
        type: f.type,
        status: f.status,
        title: f.title,
        description: f.description,
        dueAt: f.dueAt,
        assignedTo: f.assignedTo,
      },
    });

    if (f.status === "COMPLETED" || f.status === "CANCELLED") {
      activities.push({
        id: `followup-status:${f.id}:${f.status}`,
        category: "FOLLOW_UPS",
        activityType:
          f.status === "COMPLETED"
            ? "FOLLOW_UP_COMPLETED"
            : "FOLLOW_UP_CANCELLED",
        title:
          f.status === "COMPLETED"
            ? "Follow-up Completed"
            : "Follow-up Cancelled",
        description: `${f.title}${f.outcome ? ` · ${f.outcome}` : ""}`,
        timestamp: (f.completedAt || f.updatedAt).toISOString(),
        employee: f.assignedTo || null,
        details: {
          followUpId: f.id,
          type: f.type,
          status: f.status,
          title: f.title,
          outcome: f.outcome,
          completedAt: f.completedAt,
        },
      });
    }
  }

  let hasCreatedAudit = false;
  for (const audit of leadAudits) {
    if (audit.action === "CREATED") {
      hasCreatedAudit = true;
    }
    const isAssignment =
      audit.action === "ASSIGNED" || audit.action === "REASSIGNED";
    const titleMap = {
      CREATED: "Lead Created",
      UPDATED: "Lead Updated",
      STATUS_CHANGED: "Lead Status Changed",
      ASSIGNED: "Lead Assigned",
      REASSIGNED: "Lead Reassigned",
    };

    activities.push({
      id: `lead-audit:${audit.id}`,
      category: isAssignment ? "ASSIGNMENTS" : "LEAD_UPDATES",
      activityType: `LEAD_${audit.action}`,
      title: titleMap[audit.action] || "Lead Update",
      description: audit.description,
      timestamp: audit.createdAt.toISOString(),
      employee: audit.actor || null,
      details: audit.metadata || {},
    });
  }

  if (needLeadUpdates && !hasCreatedAudit) {
    activities.push({
      id: `lead-created:${lead.id}`,
      category: "LEAD_UPDATES",
      activityType: "LEAD_CREATED",
      title: "Lead Created",
      description: `Lead "${lead.fullName}" created (${lead.source}).`,
      timestamp: lead.createdAt.toISOString(),
      employee: null,
      details: {
        source: lead.source,
        status: lead.status,
      },
    });
  }

  for (const waAssign of waAssignments) {
    const desc = waAssign.newAssignee
      ? waAssign.previousAssignee
        ? `WhatsApp conversation reassigned from ${waAssign.previousAssignee.fullName} to ${waAssign.newAssignee.fullName}.`
        : `WhatsApp conversation assigned to ${waAssign.newAssignee.fullName}.`
      : "WhatsApp conversation unassigned.";
    activities.push({
      id: `wa-assign:${waAssign.id}`,
      category: "ASSIGNMENTS",
      activityType: "CONVERSATION_ASSIGNED",
      title: "WhatsApp Conversation Assignment",
      description: waAssign.note ? `${desc} Note: ${waAssign.note}` : desc,
      timestamp: waAssign.createdAt.toISOString(),
      employee: waAssign.assignedBy || null,
      details: {
        conversationId: waAssign.conversationId,
        previousAssignee: waAssign.previousAssignee,
        newAssignee: waAssign.newAssignee,
        note: waAssign.note,
      },
    });
  }

  activities.sort((a, b) => {
    const diff = new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
    return sortOrder === "asc" ? diff : -diff;
  });

  const totalRecords = activities.length;
  const totalPages = Math.max(1, Math.ceil(totalRecords / limit));
  const start = (page - 1) * limit;
  const paginated = activities.slice(start, start + limit);

  return {
    leadId: lead.id,
    activities: paginated,
    pagination: {
      page,
      limit,
      totalRecords,
      totalPages,
    },
  };
};
