import prisma from "../../config/database.js";
import {
  createNotificationIfAllowed,
  processSmartFollowUpReminders,
} from "../notifications/notifications.service.js";
import { recordAuditEvent } from "../audit/audit.service.js";

const createAutomationError = (message, statusCode = 400) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

export const listAutomationRules = async (user) => {
  return prisma.automationRule.findMany({
    where: { organizationId: user.organizationId },
    orderBy: { createdAt: "desc" },
    include: {
      createdBy: { select: { id: true, fullName: true, email: true } },
    },
  });
};

export const createAutomationRule = async (data, user) => {
  const created = await prisma.automationRule.create({
    data: {
      organizationId: user.organizationId,
      createdById: user.id,
      name: data.name,
      description: data.description || null,
      trigger: data.trigger,
      conditions: data.conditions || {},
      actions: data.actions,
      isActive: data.isActive ?? true,
    },
    include: {
      createdBy: { select: { id: true, fullName: true, email: true } },
    },
  });

  await recordAuditEvent({
    organizationId: user.organizationId,
    actorUserId: user.id,
    module: "AUTOMATION",
    action: "AUTOMATION_RULE_CREATED",
    entityType: "AutomationRule",
    entityId: created.id,
    newValues: { name: created.name, trigger: created.trigger, isActive: created.isActive },
  });

  return created;
};

export const updateAutomationRule = async (ruleId, data, user) => {
  const existing = await prisma.automationRule.findFirst({
    where: { id: ruleId, organizationId: user.organizationId },
  });
  if (!existing) {
    throw createAutomationError("Automation rule not found.", 404);
  }

  return prisma.automationRule.update({
    where: { id: existing.id },
    data: {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.description !== undefined
        ? { description: data.description || null }
        : {}),
      ...(data.trigger !== undefined ? { trigger: data.trigger } : {}),
      ...(data.conditions !== undefined ? { conditions: data.conditions } : {}),
      ...(data.actions !== undefined ? { actions: data.actions } : {}),
      ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
    },
    include: {
      createdBy: { select: { id: true, fullName: true, email: true } },
    },
  });
};

export const toggleAutomationRule = async (ruleId, isActive, user) => {
  const existing = await prisma.automationRule.findFirst({
    where: { id: ruleId, organizationId: user.organizationId },
  });
  if (!existing) {
    throw createAutomationError("Automation rule not found.", 404);
  }

  const updated = await prisma.automationRule.update({
    where: { id: existing.id },
    data: { isActive: Boolean(isActive) },
  });

  await recordAuditEvent({
    organizationId: user.organizationId,
    actorUserId: user.id,
    module: "AUTOMATION",
    action: updated.isActive ? "AUTOMATION_RULE_ENABLED" : "AUTOMATION_RULE_DISABLED",
    entityType: "AutomationRule",
    entityId: updated.id,
    previousValues: { isActive: existing.isActive },
    newValues: { isActive: updated.isActive },
  });

  return updated;
};

export const deleteAutomationRule = async (ruleId, user) => {
  const existing = await prisma.automationRule.findFirst({
    where: { id: ruleId, organizationId: user.organizationId },
  });
  if (!existing) {
    throw createAutomationError("Automation rule not found.", 404);
  }

  await prisma.automationRule.delete({ where: { id: existing.id } });
  return { id: existing.id, deleted: true };
};

export const listAutomationExecutions = async (query, user) => {
  const page = Number(query.page || 1);
  const limit = Math.min(100, Number(query.limit || 20));
  const skip = (page - 1) * limit;

  const where = { organizationId: user.organizationId };
  if (query.ruleId) where.ruleId = query.ruleId;
  if (query.status) where.status = query.status;

  // TEAM_LEADER sees executions for their team members' leads
  if (user.role === "TEAM_LEADER") {
    const leaderTeams = await prisma.team.findMany({
      where: {
        organizationId: user.organizationId,
        members: { some: { userId: user.id, role: "LEADER" } },
      },
      select: { members: { select: { userId: true } } },
    });
    const memberIds = new Set([user.id]);
    for (const t of leaderTeams) {
      for (const m of t.members) memberIds.add(m.userId);
    }
    where.lead = { assignedToId: { in: [...memberIds] } };
  }

  const [executions, totalRecords] = await prisma.$transaction([
    prisma.automationExecutionLog.findMany({
      where,
      skip,
      take: limit,
      orderBy: { executedAt: "desc" },
      include: {
        rule: { select: { id: true, name: true, trigger: true } },
        lead: { select: { id: true, fullName: true, phone: true } },
      },
    }),
    prisma.automationExecutionLog.count({ where }),
  ]);

  return {
    executions,
    pagination: {
      page,
      limit,
      totalRecords,
      totalPages: Math.max(1, Math.ceil(totalRecords / limit)),
    },
  };
};

const evaluateConditions = async (conditions = {}, context, organizationId) => {
  if (!conditions || typeof conditions !== "object") return true;
  const { lead, call } = context;

  if (conditions.source && lead?.source !== conditions.source) {
    return false;
  }
  if (conditions.status && lead?.status !== conditions.status) {
    return false;
  }
  if (conditions.assignedToId && lead?.assignedToId !== conditions.assignedToId) {
    return false;
  }
  if (conditions.callOutcome && call?.outcome !== conditions.callOutcome) {
    return false;
  }
  if (conditions.teamId) {
    if (!lead?.assignedToId) return false;
    const member = await prisma.teamMember.findFirst({
      where: {
        teamId: conditions.teamId,
        userId: lead.assignedToId,
        organizationId,
      },
      select: { userId: true },
    });
    if (!member) return false;
  }

  return true;
};

const executeSingleAction = async (action, context, organizationId, rule) => {
  const { lead, followUp, actorId } = context;

  switch (action.type) {
    case "ASSIGN_EMPLOYEE": {
      if (!lead) throw new Error("Lead context is required for ASSIGN_EMPLOYEE.");
      if (lead.assignedToId && !action.allowReassign) {
        return "Skipped ASSIGN_EMPLOYEE (lead already assigned)";
      }
      const emp = await prisma.user.findFirst({
        where: {
          id: action.employeeId,
          organizationId,
          status: "ACTIVE",
        },
        select: { id: true, fullName: true },
      });
      if (!emp) {
        throw new Error(`Target employee ${action.employeeId} not found or inactive.`);
      }
      await prisma.lead.update({
        where: { id: lead.id },
        data: { assignedToId: emp.id },
      });
      await prisma.leadAuditLog.create({
        data: {
          organizationId,
          leadId: lead.id,
          actorId: actorId || null,
          action: lead.assignedToId ? "REASSIGNED" : "ASSIGNED",
          description: `Automation "${rule.name}" assigned lead to ${emp.fullName}.`,
          metadata: { ruleId: rule.id, newAssigneeId: emp.id },
        },
      });
      lead.assignedToId = emp.id;
      return `Assigned lead to ${emp.fullName}`;
    }

    case "ASSIGN_TEAM": {
      if (!lead) throw new Error("Lead context is required for ASSIGN_TEAM.");
      if (lead.assignedToId && !action.allowReassign) {
        return "Skipped ASSIGN_TEAM (lead already assigned)";
      }
      const members = await prisma.teamMember.findMany({
        where: {
          teamId: action.teamId,
          organizationId,
          user: { status: "ACTIVE" },
        },
        include: { user: { select: { id: true, fullName: true } } },
        orderBy: { userId: "asc" },
      });
      if (members.length === 0) {
        throw new Error(`No active members in team ${action.teamId}.`);
      }
      const counts = await prisma.lead.groupBy({
        by: ["assignedToId"],
        where: {
          organizationId,
          assignedToId: { in: members.map((m) => m.userId) },
          status: { notIn: ["CONVERTED", "LOST"] },
        },
        _count: { _all: true },
      });
      const countMap = new Map(members.map((m) => [m.userId, 0]));
      for (const row of counts) {
        if (row.assignedToId) countMap.set(row.assignedToId, row._count._all);
      }
      const chosen = [...members].sort(
        (a, b) => (countMap.get(a.userId) || 0) - (countMap.get(b.userId) || 0)
      )[0].user;

      await prisma.lead.update({
        where: { id: lead.id },
        data: { assignedToId: chosen.id },
      });
      await prisma.leadAuditLog.create({
        data: {
          organizationId,
          leadId: lead.id,
          actorId: actorId || null,
          action: lead.assignedToId ? "REASSIGNED" : "ASSIGNED",
          description: `Automation "${rule.name}" assigned lead to ${chosen.fullName} (team).`,
          metadata: { ruleId: rule.id, teamId: action.teamId, newAssigneeId: chosen.id },
        },
      });
      lead.assignedToId = chosen.id;
      return `Assigned lead to team member ${chosen.fullName}`;
    }

    case "CREATE_FOLLOWUP": {
      if (!lead) throw new Error("Lead context is required for CREATE_FOLLOWUP.");
      const assigneeId = action.assignedToId || lead.assignedToId || actorId;
      if (!assigneeId) {
        throw new Error("No active employee available to assign automated follow-up.");
      }
      const delayHours = Number(action.delayHours ?? 24);
      const dueAt = new Date(Date.now() + delayHours * 3600 * 1000);
      const title = action.title || `Automated follow-up: ${lead.fullName}`;

      const existing = await prisma.followUp.findFirst({
        where: {
          organizationId,
          leadId: lead.id,
          status: "PENDING",
          title,
        },
      });
      if (existing) {
        return `Follow-up already pending (${existing.id})`;
      }

      const created = await prisma.followUp.create({
        data: {
          organizationId,
          leadId: lead.id,
          assignedToId: assigneeId,
          createdById: actorId || assigneeId,
          type: action.followUpType || "CALL",
          title,
          description: action.description || `Created by automation "${rule.name}"`,
          dueAt,
        },
      });
      return `Created follow-up ${created.id}`;
    }

    case "SEND_NOTIFICATION": {
      const targetUserId =
        action.userId || lead?.assignedToId || followUp?.assignedToId || actorId;
      if (!targetUserId) {
        return "Skipped notification (no target user)";
      }
      const dedupeKey = `auto:${rule.id}:${context.eventKey}`;
      await prisma.notification.upsert({
        where: {
          organizationId_userId_dedupeKey: {
            organizationId,
            userId: targetUserId,
            dedupeKey,
          },
        },
        create: {
          organizationId,
          userId: targetUserId,
          leadId: lead?.id || null,
          followUpId: followUp?.id || null,
          type: "AUTOMATION",
          title: action.title || `Automation: ${rule.name}`,
          message:
            action.message ||
            `Rule "${rule.name}" triggered for ${lead?.fullName || "CRM record"}.`,
          dedupeKey,
        },
        update: {},
      });
      return `Sent notification to user ${targetUserId}`;
    }

    case "UPDATE_LEAD_STATUS": {
      if (!lead) throw new Error("Lead context is required for UPDATE_LEAD_STATUS.");
      if (!action.allowStatusUpdate) {
        return "Skipped status update (allowStatusUpdate not enabled)";
      }
      if (lead.status === action.status) {
        return `Lead already in status ${action.status}`;
      }
      await prisma.lead.update({
        where: { id: lead.id },
        data: { status: action.status },
      });
      await prisma.leadAuditLog.create({
        data: {
          organizationId,
          leadId: lead.id,
          actorId: actorId || null,
          action: "STATUS_CHANGED",
          description: `Automation "${rule.name}" updated status from ${lead.status} to ${action.status}.`,
          metadata: { ruleId: rule.id, fromStatus: lead.status, toStatus: action.status },
        },
      });
      lead.status = action.status;
      return `Updated lead status to ${action.status}`;
    }

    default:
      throw new Error(`Unsupported automation action type: ${action.type}`);
  }
};

export const triggerAutomation = async (trigger, context) => {
  const { organizationId, eventKey, lead, followUp, call } = context;
  if (!organizationId || !eventKey) return [];

  const rules = await prisma.automationRule.findMany({
    where: {
      organizationId,
      trigger,
      isActive: true,
    },
    orderBy: { createdAt: "asc" },
  });

  const results = [];

  for (const rule of rules) {
    // Idempotency check: never execute the same rule twice for the same eventKey
    const existingLog = await prisma.automationExecutionLog.findUnique({
      where: {
        organizationId_ruleId_eventKey: {
          organizationId,
          ruleId: rule.id,
          eventKey,
        },
      },
    });
    if (existingLog) {
      results.push({ ruleId: rule.id, status: "SKIPPED", reason: "DUPLICATE_EVENT" });
      continue;
    }

    try {
      const matched = await evaluateConditions(
        rule.conditions,
        context,
        organizationId
      );
      if (!matched) {
        await prisma.automationExecutionLog.create({
          data: {
            organizationId,
            ruleId: rule.id,
            eventKey,
            trigger,
            leadId: lead?.id || null,
            followUpId: followUp?.id || null,
            callId: call?.id || null,
            status: "SKIPPED",
            summary: "Conditions did not match.",
          },
        });
        results.push({ ruleId: rule.id, status: "SKIPPED" });
        continue;
      }

      const actions = Array.isArray(rule.actions) ? rule.actions : [];
      const summaries = [];
      for (const action of actions) {
        const resSummary = await executeSingleAction(
          action,
          context,
          organizationId,
          rule
        );
        summaries.push(resSummary);
      }

      await prisma.$transaction([
        prisma.automationExecutionLog.create({
          data: {
            organizationId,
            ruleId: rule.id,
            eventKey,
            trigger,
            leadId: lead?.id || null,
            followUpId: followUp?.id || null,
            callId: call?.id || null,
            status: "SUCCESS",
            summary: summaries.join("; "),
          },
        }),
        prisma.automationRule.update({
          where: { id: rule.id },
          data: {
            executionCount: { increment: 1 },
            lastExecutedAt: new Date(),
            lastError: null,
          },
        }),
      ]);

      results.push({ ruleId: rule.id, status: "SUCCESS", summary: summaries.join("; ") });
    } catch (error) {
      await prisma.$transaction([
        prisma.automationExecutionLog.create({
          data: {
            organizationId,
            ruleId: rule.id,
            eventKey,
            trigger,
            leadId: lead?.id || null,
            followUpId: followUp?.id || null,
            callId: call?.id || null,
            status: "FAILED",
            errorMessage: error.message,
          },
        }),
        prisma.automationRule.update({
          where: { id: rule.id },
          data: {
            lastExecutedAt: new Date(),
            lastError: error.message,
          },
        }),
      ]);

      if (rule.createdById) {
        await createNotificationIfAllowed({
          organizationId,
          userId: rule.createdById,
          type: "AUTOMATION_FAILED",
          title: `Automation Failed: ${rule.name}`,
          message: error.message,
          leadId: lead?.id || null,
          followUpId: followUp?.id || null,
          dedupeKey: `auto-fail:${rule.id}:${eventKey}`,
        });
      }

      results.push({ ruleId: rule.id, status: "FAILED", error: error.message });
    }
  }

  return results;
};

export const processFollowUpReminders = async (organizationId = null) => {
  return processSmartFollowUpReminders(organizationId);
};

export const listNotifications = async (user, query = {}) => {
  const limit = Math.min(50, Number(query.limit || 20));
  const where = {
    organizationId: user.organizationId,
    userId: user.id,
    ...(query.unreadOnly === "true" ? { isRead: false } : {}),
  };

  const [notifications, unreadCount] = await prisma.$transaction([
    prisma.notification.findMany({
      where,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        lead: { select: { id: true, fullName: true, phone: true } },
      },
    }),
    prisma.notification.count({
      where: {
        organizationId: user.organizationId,
        userId: user.id,
        isRead: false,
      },
    }),
  ]);

  return { notifications, unreadCount };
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
    throw createAutomationError("Notification not found.", 404);
  }

  return prisma.notification.update({
    where: { id: existing.id },
    data: { isRead: true, readAt: new Date() },
  });
};
