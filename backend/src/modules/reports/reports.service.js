import { Prisma } from "@prisma/client";
import prisma from "../../config/database.js";

const createReportError = (message, statusCode = 400) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

const parseDateRange = (startDateStr, endDateStr) => {
  let start = null;
  let end = null;

  if (startDateStr) {
    start = /^\d{4}-\d{2}-\d{2}$/.test(startDateStr)
      ? new Date(`${startDateStr}T00:00:00.000Z`)
      : new Date(startDateStr);
    if (Number.isNaN(start.getTime())) {
      throw createReportError("Invalid startDate.", 400);
    }
  }

  if (endDateStr) {
    end = /^\d{4}-\d{2}-\d{2}$/.test(endDateStr)
      ? new Date(`${endDateStr}T23:59:59.999Z`)
      : new Date(endDateStr);
    if (Number.isNaN(end.getTime())) {
      throw createReportError("Invalid endDate.", 400);
    }
  }

  if (start && end && start > end) {
    throw createReportError("startDate cannot be after endDate.", 400);
  }

  return { start, end };
};

const resolveReportScope = async (user, { employeeId, teamId }) => {
  if (!user?.organizationId) {
    throw createReportError("Authenticated organization is required.", 401);
  }

  const orgId = user.organizationId;
  const isOrgWideRole = ["ADMIN", "MANAGER"].includes(user.role);

  if (teamId) {
    const team = await prisma.team.findFirst({
      where: { id: teamId, organizationId: orgId },
      include: {
        members: { select: { userId: true, role: true } },
      },
    });
    if (!team) {
      throw createReportError("Team not found in your organization.", 404);
    }

    if (!isOrgWideRole) {
      const isLeader =
        user.role === "TEAM_LEADER" &&
        team.members.some((m) => m.userId === user.id && m.role === "LEADER");
      if (!isLeader) {
        throw createReportError("You are not authorized to view this team's reports.", 403);
      }
    }

    const teamMemberIds = team.members.map((m) => m.userId);
    if (employeeId) {
      if (!teamMemberIds.includes(employeeId)) {
        return []; // Employee is not in the selected team -> empty dataset
      }
      return [employeeId];
    }
    return teamMemberIds;
  }

  if (isOrgWideRole) {
    if (employeeId) {
      const emp = await prisma.user.findFirst({
        where: { id: employeeId, organizationId: orgId },
        select: { id: true },
      });
      if (!emp) {
        throw createReportError("Employee not found in your organization.", 404);
      }
      return [emp.id];
    }
    return null; // All organization records
  }

  if (user.role === "TEAM_LEADER") {
    const leaderTeams = await prisma.team.findMany({
      where: {
        organizationId: orgId,
        members: { some: { userId: user.id, role: "LEADER" } },
      },
      select: { members: { select: { userId: true } } },
    });
    const allowedIds = new Set([user.id]);
    for (const t of leaderTeams) {
      for (const m of t.members) allowedIds.add(m.userId);
    }
    if (employeeId) {
      if (!allowedIds.has(employeeId)) {
        throw createReportError(
          "You are not authorized to view reports for employees outside your team.",
          403
        );
      }
      return [employeeId];
    }
    return [...allowedIds];
  }

  // AGENT or other non-manager role: self-only
  if (employeeId && employeeId !== user.id) {
    throw createReportError("You can only view your own report data.", 403);
  }
  return [user.id];
};

const buildDateCondition = (start, end) => {
  if (!start && !end) return undefined;
  return {
    ...(start ? { gte: start } : {}),
    ...(end ? { lte: end } : {}),
  };
};

export const getReportsOverview = async (query, user) => {
  const { start, end } = parseDateRange(query.startDate, query.endDate);
  const scopedIds = await resolveReportScope(user, {
    employeeId: query.employeeId,
    teamId: query.teamId,
  });

  const orgId = user.organizationId;
  const createdRange = buildDateCondition(start, end);

  const leadWhere = {
    organizationId: orgId,
    ...(createdRange ? { createdAt: createdRange } : {}),
    ...(scopedIds ? { assignedToId: { in: scopedIds } } : {}),
    ...(query.leadSource ? { source: query.leadSource } : {}),
    ...(query.leadStatus ? { status: query.leadStatus } : {}),
  };

  const callWhere = {
    organizationId: orgId,
    ...(createdRange ? { createdAt: createdRange } : {}),
    ...(scopedIds ? { employeeId: { in: scopedIds } } : {}),
    ...(query.leadSource || query.leadStatus
      ? {
          lead: {
            ...(query.leadSource ? { source: query.leadSource } : {}),
            ...(query.leadStatus ? { status: query.leadStatus } : {}),
          },
        }
      : {}),
  };

  const followUpWhere = {
    organizationId: orgId,
    ...(createdRange ? { createdAt: createdRange } : {}),
    ...(scopedIds ? { assignedToId: { in: scopedIds } } : {}),
    ...(query.leadSource || query.leadStatus
      ? {
          lead: {
            ...(query.leadSource ? { source: query.leadSource } : {}),
            ...(query.leadStatus ? { status: query.leadStatus } : {}),
          },
        }
      : {}),
  };

  const now = new Date();

  const [
    leadsByStatusRaw,
    leadsBySourceRaw,
    callsByDirectionRaw,
    callsByOutcomeRaw,
    callsByEmployeeRaw,
    followUpsByStatusRaw,
    overdueFollowUpsCount,
    followUpsByEmployeeRaw,
    leadsAssignedByEmpRaw,
    leadsConvertedByEmpRaw,
    leadsContactedByEmpRaw,
    employeesList,
    leadTrendRaw,
    callTrendRaw,
  ] = await Promise.all([
    prisma.lead.groupBy({
      by: ["status"],
      where: leadWhere,
      _count: { _all: true },
    }),
    prisma.lead.groupBy({
      by: ["source"],
      where: leadWhere,
      _count: { _all: true },
    }),
    prisma.call.groupBy({
      by: ["direction"],
      where: callWhere,
      _count: { _all: true },
    }),
    prisma.call.groupBy({
      by: ["outcome"],
      where: callWhere,
      _count: { _all: true },
    }),
    prisma.call.groupBy({
      by: ["employeeId"],
      where: callWhere,
      _count: { _all: true },
    }),
    prisma.followUp.groupBy({
      by: ["status"],
      where: followUpWhere,
      _count: { _all: true },
    }),
    prisma.followUp.count({
      where: {
        ...followUpWhere,
        status: "PENDING",
        dueAt: { lt: now },
      },
    }),
    prisma.followUp.groupBy({
      by: ["assignedToId", "status"],
      where: followUpWhere,
      _count: { _all: true },
    }),
    prisma.lead.groupBy({
      by: ["assignedToId"],
      where: { ...leadWhere, assignedToId: { not: null } },
      _count: { _all: true },
    }),
    prisma.lead.groupBy({
      by: ["assignedToId"],
      where: { ...leadWhere, assignedToId: { not: null }, status: "CONVERTED" },
      _count: { _all: true },
    }),
    prisma.lead.groupBy({
      by: ["assignedToId"],
      where: { ...leadWhere, assignedToId: { not: null }, status: { not: "NEW" } },
      _count: { _all: true },
    }),
    prisma.user.findMany({
      where: {
        organizationId: orgId,
        ...(scopedIds ? { id: { in: scopedIds } } : {}),
      },
      select: { id: true, fullName: true, email: true, status: true },
      orderBy: { fullName: "asc" },
    }),
    // Daily lead & conversion trends using SQL aggregation
    prisma.$queryRaw`
      SELECT
        TO_CHAR(DATE_TRUNC('day', "createdAt"), 'YYYY-MM-DD') AS day,
        COUNT(*)::int AS "totalLeads",
        COUNT(*) FILTER (WHERE "status" = 'CONVERTED')::int AS "convertedLeads"
      FROM "Lead"
      WHERE "organizationId" = ${orgId}::uuid
        ${start ? Prisma.sql`AND "createdAt" >= ${start}` : Prisma.empty}
        ${end ? Prisma.sql`AND "createdAt" <= ${end}` : Prisma.empty}
        ${
          scopedIds
            ? scopedIds.length > 0
              ? Prisma.sql`AND "assignedToId" IN (${Prisma.join(scopedIds.map((id) => Prisma.sql`${id}::uuid`))})`
              : Prisma.sql`AND 1 = 0`
            : Prisma.empty
        }
        ${query.leadSource ? Prisma.sql`AND "source" = ${query.leadSource}::"LeadSource"` : Prisma.empty}
        ${query.leadStatus ? Prisma.sql`AND "status" = ${query.leadStatus}::"LeadStatus"` : Prisma.empty}
      GROUP BY DATE_TRUNC('day', "createdAt")
      ORDER BY day ASC
    `,
    // Daily call activity trends using SQL aggregation
    prisma.$queryRaw`
      SELECT
        TO_CHAR(DATE_TRUNC('day', COALESCE("startedAt", "createdAt")), 'YYYY-MM-DD') AS day,
        COUNT(*)::int AS "totalCalls",
        COUNT(*) FILTER (WHERE "outcome" IS NOT NULL)::int AS "callsWithOutcome"
      FROM "Call"
      WHERE "organizationId" = ${orgId}::uuid
        ${start ? Prisma.sql`AND "createdAt" >= ${start}` : Prisma.empty}
        ${end ? Prisma.sql`AND "createdAt" <= ${end}` : Prisma.empty}
        ${
          scopedIds
            ? scopedIds.length > 0
              ? Prisma.sql`AND "employeeId" IN (${Prisma.join(scopedIds.map((id) => Prisma.sql`${id}::uuid`))})`
              : Prisma.sql`AND 1 = 0`
            : Prisma.empty
        }
      GROUP BY DATE_TRUNC('day', COALESCE("startedAt", "createdAt"))
      ORDER BY day ASC
    `,
  ]);

  // Lead metrics
  const byStatus = {
    NEW: 0,
    CONTACTED: 0,
    INTERESTED: 0,
    QUALIFIED: 0,
    CONVERTED: 0,
    LOST: 0,
  };
  let totalLeads = 0;
  for (const row of leadsByStatusRaw) {
    byStatus[row.status] = row._count._all;
    totalLeads += row._count._all;
  }

  const bySource = {};
  for (const row of leadsBySourceRaw) {
    bySource[row.source] = row._count._all;
  }

  const conversionPercentage =
    totalLeads > 0
      ? Number(((byStatus.CONVERTED / totalLeads) * 100).toFixed(2))
      : 0;

  // Calling metrics
  let incomingCalls = 0;
  let outgoingCalls = 0;
  for (const row of callsByDirectionRaw) {
    if (row.direction === "INCOMING") incomingCalls = row._count._all;
    if (row.direction === "OUTGOING") outgoingCalls = row._count._all;
  }
  const totalCallsInitiated = incomingCalls + outgoingCalls;

  const byOutcome = {};
  let callsWithOutcome = 0;
  for (const row of callsByOutcomeRaw) {
    if (row.outcome) {
      byOutcome[row.outcome] = row._count._all;
      callsWithOutcome += row._count._all;
    }
  }

  // Follow-up metrics
  const fuStatusCounts = {
    PENDING: 0,
    COMPLETED: 0,
    CANCELLED: 0,
    MISSED: 0,
  };
  let totalScheduled = 0;
  for (const row of followUpsByStatusRaw) {
    fuStatusCounts[row.status] = row._count._all;
    totalScheduled += row._count._all;
  }
  const followUpCompletionPercentage =
    totalScheduled > 0
      ? Number(((fuStatusCounts.COMPLETED / totalScheduled) * 100).toFixed(2))
      : 0;

  // Employee lookup & performance aggregation
  const empNameMap = new Map(employeesList.map((e) => [e.id, e]));
  const callsByEmpMap = new Map(
    callsByEmployeeRaw.map((r) => [r.employeeId, r._count._all])
  );
  const leadsAssignedMap = new Map(
    leadsAssignedByEmpRaw.map((r) => [r.assignedToId, r._count._all])
  );
  const leadsConvertedMap = new Map(
    leadsConvertedByEmpRaw.map((r) => [r.assignedToId, r._count._all])
  );
  const leadsContactedMap = new Map(
    leadsContactedByEmpRaw.map((r) => [r.assignedToId, r._count._all])
  );
  const fuCompletedMap = new Map();
  const fuTotalMap = new Map();
  for (const row of followUpsByEmployeeRaw) {
    fuTotalMap.set(
      row.assignedToId,
      (fuTotalMap.get(row.assignedToId) || 0) + row._count._all
    );
    if (row.status === "COMPLETED") {
      fuCompletedMap.set(
        row.assignedToId,
        (fuCompletedMap.get(row.assignedToId) || 0) + row._count._all
      );
    }
  }

  const employeePerformance = employeesList.map((emp) => {
    const leadsAssigned = leadsAssignedMap.get(emp.id) || 0;
    const leadsContacted = leadsContactedMap.get(emp.id) || 0;
    const callsRecorded = callsByEmpMap.get(emp.id) || 0;
    const followUpsCompleted = fuCompletedMap.get(emp.id) || 0;
    const leadsConverted = leadsConvertedMap.get(emp.id) || 0;
    const empConvPct =
      leadsAssigned > 0
        ? Number(((leadsConverted / leadsAssigned) * 100).toFixed(2))
        : 0;

    return {
      employeeId: emp.id,
      fullName: emp.fullName,
      email: emp.email,
      leadsAssigned,
      leadsContacted,
      callsRecorded,
      followUpsScheduled: fuTotalMap.get(emp.id) || 0,
      followUpsCompleted,
      leadsConverted,
      conversionPercentage: empConvPct,
    };
  });

  const callsByEmployee = callsByEmployeeRaw.map((r) => ({
    employeeId: r.employeeId,
    fullName: empNameMap.get(r.employeeId)?.fullName || "Unknown",
    calls: r._count._all,
  }));

  const followUpsByEmployee = employeesList.map((emp) => ({
    employeeId: emp.id,
    fullName: emp.fullName,
    scheduled: fuTotalMap.get(emp.id) || 0,
    completed: fuCompletedMap.get(emp.id) || 0,
  }));

  return {
    scope: scopedIds ? user.role : "ORGANIZATION",
    filters: {
      startDate: start ? start.toISOString() : null,
      endDate: end ? end.toISOString() : null,
      employeeId: query.employeeId || null,
      teamId: query.teamId || null,
      leadSource: query.leadSource || null,
      leadStatus: query.leadStatus || null,
    },
    leadAnalytics: {
      totalLeads,
      newLeads: byStatus.NEW,
      contactedLeads: byStatus.CONTACTED,
      interestedLeads: byStatus.INTERESTED,
      qualifiedLeads: byStatus.QUALIFIED,
      convertedLeads: byStatus.CONVERTED,
      lostLeads: byStatus.LOST,
      conversionPercentage,
      byStatus,
      bySource,
      conversionTrends: leadTrendRaw,
    },
    callingAnalytics: {
      totalCallsInitiated,
      incomingCalls,
      outgoingCalls,
      callsWithOutcome,
      byOutcome,
      byEmployee: callsByEmployee,
      activityTrends: callTrendRaw,
    },
    followUpAnalytics: {
      totalScheduled,
      completed: fuStatusCounts.COMPLETED,
      pending: fuStatusCounts.PENDING,
      cancelled: fuStatusCounts.CANCELLED,
      missed: fuStatusCounts.MISSED,
      overdue: overdueFollowUpsCount,
      completionPercentage: followUpCompletionPercentage,
      byEmployee: followUpsByEmployee,
    },
    employeePerformance,
    definitions: {
      conversionPercentage:
        "(convertedLeads / totalLeads) * 100 within selected date & scope filters",
      followUpCompletionPercentage:
        "(completedFollowUps / totalScheduledFollowUps) * 100 within selected date & scope filters",
      leadsContacted:
        "Assigned leads whose status progressed beyond NEW within selected filters",
    },
  };
};

const escapeCsvCell = (value) => {
  if (value === null || value === undefined) return "";
  let str = String(value);
  // Prevent CSV formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

const toCsv = (headers, rows) => {
  const headerLine = headers.map(escapeCsvCell).join(",");
  const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(","));
  return [headerLine, ...bodyLines].join("\r\n");
};

export const exportReportCsv = async (type, query, user) => {
  const { start, end } = parseDateRange(query.startDate, query.endDate);
  const scopedIds = await resolveReportScope(user, {
    employeeId: query.employeeId,
    teamId: query.teamId,
  });

  const orgId = user.organizationId;
  const createdRange = buildDateCondition(start, end);

  if (type === "employees") {
    const overview = await getReportsOverview(query, user);
    return toCsv(
      [
        "Employee Name",
        "Email",
        "Leads Assigned",
        "Leads Contacted",
        "Calls Recorded",
        "Follow-ups Scheduled",
        "Follow-ups Completed",
        "Leads Converted",
        "Conversion %",
      ],
      overview.employeePerformance.map((e) => [
        e.fullName,
        e.email,
        e.leadsAssigned,
        e.leadsContacted,
        e.callsRecorded,
        e.followUpsScheduled,
        e.followUpsCompleted,
        e.leadsConverted,
        e.conversionPercentage,
      ])
    );
  }

  if (type === "leads") {
    const leads = await prisma.lead.findMany({
      where: {
        organizationId: orgId,
        ...(createdRange ? { createdAt: createdRange } : {}),
        ...(scopedIds ? { assignedToId: { in: scopedIds } } : {}),
        ...(query.leadSource ? { source: query.leadSource } : {}),
        ...(query.leadStatus ? { status: query.leadStatus } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 5000,
      select: {
        fullName: true,
        phone: true,
        company: true,
        source: true,
        status: true,
        createdAt: true,
        assignedTo: { select: { fullName: true } },
      },
    });
    return toCsv(
      ["Full Name", "Phone", "Company", "Source", "Status", "Assigned Employee", "Created At"],
      leads.map((l) => [
        l.fullName,
        l.phone,
        l.company || "",
        l.source,
        l.status,
        l.assignedTo?.fullName || "Unassigned",
        l.createdAt.toISOString(),
      ])
    );
  }

  if (type === "calling") {
    const calls = await prisma.call.findMany({
      where: {
        organizationId: orgId,
        ...(createdRange ? { createdAt: createdRange } : {}),
        ...(scopedIds ? { employeeId: { in: scopedIds } } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 5000,
      select: {
        direction: true,
        status: true,
        outcome: true,
        fromNumber: true,
        toNumber: true,
        createdAt: true,
        lead: { select: { fullName: true } },
        employee: { select: { fullName: true } },
      },
    });
    return toCsv(
      ["Lead Name", "Employee", "Direction", "Status", "Outcome", "From", "To", "Timestamp"],
      calls.map((c) => [
        c.lead?.fullName || "",
        c.employee?.fullName || "",
        c.direction,
        c.status,
        c.outcome || "",
        c.fromNumber,
        c.toNumber,
        c.createdAt.toISOString(),
      ])
    );
  }

  if (type === "followups") {
    const followUps = await prisma.followUp.findMany({
      where: {
        organizationId: orgId,
        ...(createdRange ? { createdAt: createdRange } : {}),
        ...(scopedIds ? { assignedToId: { in: scopedIds } } : {}),
      },
      orderBy: { dueAt: "desc" },
      take: 5000,
      select: {
        title: true,
        type: true,
        status: true,
        dueAt: true,
        completedAt: true,
        lead: { select: { fullName: true } },
        assignedTo: { select: { fullName: true } },
      },
    });
    return toCsv(
      ["Title", "Lead Name", "Assigned Employee", "Type", "Status", "Due At", "Completed At"],
      followUps.map((f) => [
        f.title,
        f.lead?.fullName || "",
        f.assignedTo?.fullName || "",
        f.type,
        f.status,
        f.dueAt.toISOString(),
        f.completedAt ? f.completedAt.toISOString() : "",
      ])
    );
  }

  throw createReportError(
    "Invalid export type. Supported: leads, calling, followups, employees.",
    400
  );
};
