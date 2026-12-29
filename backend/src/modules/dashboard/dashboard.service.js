import prisma from "../../config/database.js";

const resolveDashboardEmployeeScope = async (user) => {
  if (["ADMIN", "MANAGER"].includes(user.role)) {
    return null; // organization-wide
  }

  if (user.role === "TEAM_LEADER") {
    const leaderTeams = await prisma.team.findMany({
      where: {
        organizationId: user.organizationId,
        members: {
          some: { userId: user.id, role: "LEADER" },
        },
      },
      select: {
        members: { select: { userId: true } },
      },
    });
    const ids = new Set([user.id]);
    for (const t of leaderTeams) {
      for (const m of t.members) {
        ids.add(m.userId);
      }
    }
    return [...ids];
  }

  return [user.id];
};

export const getDashboardStats = async (user) => {
  const organizationId = user.organizationId;
  const scopedEmployeeIds = await resolveDashboardEmployeeScope(user);

  const now = new Date();

  // Start and end of the current UTC day
  const startOfDay = new Date(now);
  startOfDay.setUTCHours(0, 0, 0, 0);

  const endOfDay = new Date(startOfDay);
  endOfDay.setUTCDate(endOfDay.getUTCDate() + 1);

  const leadWhere = scopedEmployeeIds
    ? { organizationId, assignedToId: { in: scopedEmployeeIds } }
    : { organizationId };

  const followUpWhere = scopedEmployeeIds
    ? { organizationId, assignedToId: { in: scopedEmployeeIds } }
    : { organizationId };

  const callWhere = scopedEmployeeIds
    ? { organizationId, employeeId: { in: scopedEmployeeIds } }
    : { organizationId };

  const [
    totalLeads,
    assignedLeads,
    unassignedLeads,
    leadsByStatus,
    pendingFollowUps,
    completedFollowUps,
    totalFollowUpsScheduled,
    overdueFollowUps,
    todayFollowUps,
    callsInitiated,
    callsWithOutcome,
    contactedLeadGroups,
    recentLeads,
  ] = await Promise.all([
    prisma.lead.count({ where: leadWhere }),

    prisma.lead.count({
      where: {
        ...leadWhere,
        assignedToId: scopedEmployeeIds ? { in: scopedEmployeeIds } : { not: null },
      },
    }),

    scopedEmployeeIds
      ? Promise.resolve(0)
      : prisma.lead.count({
          where: {
            organizationId,
            assignedToId: null,
          },
        }),

    prisma.lead.groupBy({
      by: ["status"],
      where: leadWhere,
      _count: { _all: true },
    }),

    prisma.followUp.count({
      where: { ...followUpWhere, status: "PENDING" },
    }),

    prisma.followUp.count({
      where: { ...followUpWhere, status: "COMPLETED" },
    }),

    prisma.followUp.count({
      where: followUpWhere,
    }),

    prisma.followUp.count({
      where: {
        ...followUpWhere,
        status: "PENDING",
        dueAt: { lt: now },
      },
    }),

    prisma.followUp.count({
      where: {
        ...followUpWhere,
        status: "PENDING",
        dueAt: {
          gte: startOfDay,
          lt: endOfDay,
        },
      },
    }),

    prisma.call.count({ where: callWhere }),

    prisma.call.count({
      where: { ...callWhere, outcome: { not: null } },
    }),

    prisma.call.groupBy({
      by: ["leadId"],
      where: {
        ...callWhere,
        leadId: { not: null },
      },
    }),

    prisma.lead.findMany({
      where: leadWhere,
      take: 5,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        company: true,
        status: true,
        source: true,
        createdAt: true,
        assignedTo: {
          select: {
            id: true,
            fullName: true,
          },
        },
      },
    }),
  ]);

  const statusCounts = {
    NEW: 0,
    CONTACTED: 0,
    INTERESTED: 0,
    QUALIFIED: 0,
    CONVERTED: 0,
    LOST: 0,
  };

  for (const item of leadsByStatus) {
    statusCounts[item.status] = item._count._all;
  }

  return {
    scope: scopedEmployeeIds ? user.role : "ORGANIZATION",
    overview: {
      totalLeads,
      assignedLeads,
      unassignedLeads,
      convertedLeads: statusCounts.CONVERTED,
      lostLeads: statusCounts.LOST,
      newLeads: statusCounts.NEW,
    },

    leadsByStatus: statusCounts,

    calling: {
      callsInitiated,
      callsWithOutcome,
      leadsContacted: contactedLeadGroups.length,
    },

    followUps: {
      pending: pendingFollowUps,
      completed: completedFollowUps,
      totalScheduled: totalFollowUpsScheduled,
      overdue: overdueFollowUps,
      dueToday: todayFollowUps,
    },

    recentLeads,
  };
};
