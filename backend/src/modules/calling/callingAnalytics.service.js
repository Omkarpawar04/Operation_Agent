import prisma from "../../config/database.js";
import { CALL_OUTCOMES } from "./calling.service.js";
import { getEffectiveCallingPermissions } from "./callingSettings.service.js";

export const TREND_INTERVALS = ["daily", "weekly", "monthly"];

const createAnalyticsError = (
  message,
  statusCode = 400,
  code = "BAD_REQUEST"
) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
};

const parseDateBounds = (fromDate, toDate) => {
  const createdAt = {};

  if (fromDate) {
    createdAt.gte = /^\d{4}-\d{2}-\d{2}$/.test(fromDate)
      ? new Date(`${fromDate}T00:00:00.000Z`)
      : new Date(fromDate);
  }

  if (toDate) {
    createdAt.lte = /^\d{4}-\d{2}-\d{2}$/.test(toDate)
      ? new Date(`${toDate}T23:59:59.999Z`)
      : new Date(toDate);
  }

  if (createdAt.gte && createdAt.lte && createdAt.gte > createdAt.lte) {
    throw createAnalyticsError(
      "fromDate cannot be later than toDate.",
      400,
      "INVALID_DATE_RANGE"
    );
  }

  return Object.keys(createdAt).length > 0 ? createdAt : null;
};

const isOrgWideAnalyticsRole = (user) => {
  return ["ADMIN", "MANAGER"].includes(user?.role);
};

/**
 * Resolves the exact list of employee IDs the authenticated user is allowed
 * to inspect, based on role and team leadership.
 * - ADMIN / MANAGER: null (meaning all employees in the organization)
 * - TEAM_LEADER: members of teams where this user has role LEADER (plus self)
 * - AGENT (or any other role): strictly [user.id]
 */
const resolveAuthorizedEmployeeIds = async (user) => {
  if (isOrgWideAnalyticsRole(user)) {
    return null;
  }

  if (user.role === "TEAM_LEADER") {
    const { effective } = await getEffectiveCallingPermissions(user);
    if (!effective.canViewTeamCallHistory) {
      return [user.id];
    }

    const leaderTeams = await prisma.teamMember.findMany({
      where: {
        organizationId: user.organizationId,
        userId: user.id,
        role: "LEADER",
      },
      select: { teamId: true },
    });

    const teamIds = leaderTeams.map((t) => t.teamId);
    if (teamIds.length === 0) {
      return [user.id];
    }

    const members = await prisma.teamMember.findMany({
      where: {
        organizationId: user.organizationId,
        teamId: { in: teamIds },
      },
      select: { userId: true },
    });

    const allowed = new Set([user.id, ...members.map((m) => m.userId)]);
    return Array.from(allowed);
  }

  return [user.id];
};

const buildScopedCallWhere = async (query, user) => {
  if (!user?.id || !user?.organizationId) {
    throw createAnalyticsError(
      "Authenticated user and organization are required.",
      401,
      "UNAUTHORIZED"
    );
  }

  const authorizedIds = await resolveAuthorizedEmployeeIds(user);
  let targetEmployeeIds = authorizedIds;

  if (query.teamId) {
    const team = await prisma.team.findFirst({
      where: {
        id: query.teamId,
        organizationId: user.organizationId,
      },
      select: {
        id: true,
        members: { select: { userId: true } },
      },
    });

    if (!team) {
      throw createAnalyticsError("Team not found.", 404, "TEAM_NOT_FOUND");
    }

    const teamMemberIds = team.members.map((m) => m.userId);

    if (authorizedIds !== null) {
      const allowedSet = new Set(authorizedIds);
      const unauthorizedAccess = !teamMemberIds.some((id) => allowedSet.has(id));
      if (unauthorizedAccess && !allowedSet.has(user.id)) {
        throw createAnalyticsError(
          "You are not authorized to view analytics for this team.",
          403,
          "FORBIDDEN_TEAM_SCOPE"
        );
      }
      targetEmployeeIds = teamMemberIds.filter((id) => allowedSet.has(id));
    } else {
      targetEmployeeIds = teamMemberIds;
    }
  }

  if (query.employeeId) {
    if (authorizedIds !== null && !authorizedIds.includes(query.employeeId)) {
      throw createAnalyticsError(
        "You are not authorized to view analytics for this employee.",
        403,
        "FORBIDDEN_EMPLOYEE_SCOPE"
      );
    }

    if (targetEmployeeIds !== null && !targetEmployeeIds.includes(query.employeeId)) {
      targetEmployeeIds = [];
    } else {
      targetEmployeeIds = [query.employeeId];
    }
  }

  const where = {
    organizationId: user.organizationId,
  };

  if (targetEmployeeIds !== null) {
    where.employeeId = { in: targetEmployeeIds };
  }

  if (query.status) where.status = query.status;
  if (query.outcome) where.outcome = query.outcome;

  const createdAtRange = parseDateBounds(query.fromDate, query.toDate);
  if (createdAtRange) {
    where.createdAt = createdAtRange;
  }

  return {
    where,
    authorizedIds,
    targetEmployeeIds,
    createdAtRange,
  };
};

const ANSWERED_CALL_CONDITION = {
  OR: [
    { status: "ANSWERED" },
    {
      status: "COMPLETED",
      OR: [{ answeredAt: { not: null } }, { duration: { gt: 0 } }],
    },
  ],
};

export const getCallingStatistics = async (query, user) => {
  const { where } = await buildScopedCallWhere(query, user);

  const [
    statusGroups,
    answeredCalls,
    missedOrUnansweredCalls,
    durationAggregate,
    followUpsRequired,
    followUpsCreated,
    interestedOutcomes,
    convertedLeadGroups,
    uniqueLeadGroups,
  ] = await Promise.all([
    prisma.call.groupBy({
      by: ["status"],
      where,
      _count: { _all: true },
    }),
    prisma.call.count({
      where: {
        AND: [where, ANSWERED_CALL_CONDITION],
      },
    }),
    prisma.call.count({
      where: {
        AND: [
          where,
          {
            OR: [
              { status: { in: ["MISSED", "BUSY"] } },
              { outcome: "NO_ANSWER" },
            ],
          },
        ],
      },
    }),
    prisma.call.aggregate({
      where: {
        AND: [where, { duration: { gt: 0 } }],
      },
      _count: { _all: true },
      _sum: { duration: true },
    }),
    prisma.call.count({
      where: {
        AND: [where, { outcome: "FOLLOW_UP_REQUIRED" }],
      },
    }),
    prisma.call.count({
      where: {
        AND: [where, { followUpId: { not: null } }],
      },
    }),
    prisma.call.count({
      where: {
        AND: [where, { outcome: "INTERESTED" }],
      },
    }),
    prisma.call.groupBy({
      by: ["leadId"],
      where: {
        AND: [where, { outcome: "CONVERTED", leadId: { not: null } }],
      },
    }),
    prisma.call.groupBy({
      by: ["leadId"],
      where: {
        AND: [where, { leadId: { not: null } }],
      },
    }),
  ]);

  const statusMap = {
    INITIATED: 0,
    RINGING: 0,
    ANSWERED: 0,
    COMPLETED: 0,
    MISSED: 0,
    BUSY: 0,
    FAILED: 0,
    CANCELLED: 0,
  };

  let totalCallAttempts = 0;
  for (const group of statusGroups) {
    statusMap[group.status] = group._count._all;
    totalCallAttempts += group._count._all;
  }

  const totalConnectedDurationSeconds = durationAggregate._sum.duration ?? 0;
  const callsWithConnectedDuration = durationAggregate._count._all;
  const averageConnectedDurationSeconds =
    callsWithConnectedDuration > 0
      ? Math.round(totalConnectedDurationSeconds / callsWithConnectedDuration)
      : 0;

  return {
    totalCallAttempts,
    completedCalls: statusMap.COMPLETED,
    answeredCalls,
    missedOrUnansweredCalls,
    failedCalls: statusMap.FAILED,
    cancelledCalls: statusMap.CANCELLED,
    totalConnectedDurationSeconds,
    averageConnectedDurationSeconds,
    callsWithConnectedDuration,
    followUpsRequired,
    followUpsCreated,
    interestedOutcomes,
    convertedLeads: convertedLeadGroups.length,
    uniqueLeadsContacted: uniqueLeadGroups.length,
    callsByStatus: statusMap,
  };
};

export const getEmployeePerformanceStats = async (query, user) => {
  const { page = 1, limit = 10, search } = query;
  const { where, targetEmployeeIds } = await buildScopedCallWhere(query, user);

  const userWhere = {
    organizationId: user.organizationId,
  };

  if (targetEmployeeIds !== null) {
    userWhere.id = { in: targetEmployeeIds };
  }

  if (search) {
    userWhere.OR = [
      { fullName: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
    ];
  }

  const skip = (page - 1) * limit;

  const [employees, totalRecords] = await prisma.$transaction([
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
        teamMemberships: {
          select: {
            team: {
              select: { id: true, name: true },
            },
          },
        },
      },
    }),
    prisma.user.count({ where: userWhere }),
  ]);

  const pageUserIds = employees.map((e) => e.id);

  if (pageUserIds.length === 0) {
    return {
      employees: [],
      pagination: {
        page,
        limit,
        totalRecords,
        totalPages: Math.ceil(totalRecords / limit),
      },
    };
  }

  const callWhere = {
    AND: [where, { employeeId: { in: pageUserIds } }],
  };

  const [
    totalGroups,
    completedGroups,
    answeredGroups,
    durationGroups,
    followUpGroups,
    interestedGroups,
    convertedLeadGroups,
  ] = await Promise.all([
    prisma.call.groupBy({
      by: ["employeeId"],
      where: callWhere,
      _count: { _all: true },
      _max: { createdAt: true },
    }),
    prisma.call.groupBy({
      by: ["employeeId"],
      where: { AND: [callWhere, { status: "COMPLETED" }] },
      _count: { _all: true },
    }),
    prisma.call.groupBy({
      by: ["employeeId"],
      where: { AND: [callWhere, ANSWERED_CALL_CONDITION] },
      _count: { _all: true },
    }),
    prisma.call.groupBy({
      by: ["employeeId"],
      where: { AND: [callWhere, { duration: { gt: 0 } }] },
      _count: { _all: true },
      _sum: { duration: true },
    }),
    prisma.call.groupBy({
      by: ["employeeId"],
      where: { AND: [callWhere, { followUpId: { not: null } }] },
      _count: { _all: true },
    }),
    prisma.call.groupBy({
      by: ["employeeId"],
      where: { AND: [callWhere, { outcome: "INTERESTED" }] },
      _count: { _all: true },
    }),
    prisma.call.groupBy({
      by: ["employeeId", "leadId"],
      where: { AND: [callWhere, { outcome: "CONVERTED", leadId: { not: null } }] },
    }),
  ]);

  const toCountMap = (groups) =>
    new Map(groups.map((g) => [g.employeeId, g._count._all]));

  const totalMap = new Map(
    totalGroups.map((g) => [
      g.employeeId,
      { count: g._count._all, lastActivity: g._max.createdAt },
    ])
  );
  const completedMap = toCountMap(completedGroups);
  const answeredMap = toCountMap(answeredGroups);
  const durationMap = new Map(
    durationGroups.map((g) => [
      g.employeeId,
      { count: g._count._all, sum: g._sum.duration ?? 0 },
    ])
  );
  const followUpMap = toCountMap(followUpGroups);
  const interestedMap = toCountMap(interestedGroups);
  const convertedMap = new Map();
  for (const row of convertedLeadGroups) {
    convertedMap.set(row.employeeId, (convertedMap.get(row.employeeId) ?? 0) + 1);
  }

  const rows = employees.map((emp) => {
    const totals = totalMap.get(emp.id) ?? { count: 0, lastActivity: null };
    const dur = durationMap.get(emp.id) ?? { count: 0, sum: 0 };
    const avgDuration = dur.count > 0 ? Math.round(dur.sum / dur.count) : 0;

    return {
      employeeId: emp.id,
      employeeName: emp.fullName,
      email: emp.email,
      teams: emp.teamMemberships.map((m) => m.team),
      totalCallAttempts: totals.count,
      completedCalls: completedMap.get(emp.id) ?? 0,
      connectedCalls: answeredMap.get(emp.id) ?? 0,
      totalConnectedDurationSeconds: dur.sum,
      averageConnectedDurationSeconds: avgDuration,
      followUpsCreated: followUpMap.get(emp.id) ?? 0,
      interestedOutcomes: interestedMap.get(emp.id) ?? 0,
      convertedLeads: convertedMap.get(emp.id) ?? 0,
      lastCallingActivity: totals.lastActivity,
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

const toShiftedDateKey = (date, interval, tzOffsetMinutes = 0) => {
  const shifted = new Date(date.getTime() + tzOffsetMinutes * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");

  if (interval === "monthly") {
    return `${year}-${month}`;
  }

  if (interval === "weekly") {
    // ISO week start (Monday) in shifted timezone
    const utcDay = shifted.getUTCDay();
    const diffToMonday = utcDay === 0 ? -6 : 1 - utcDay;
    const monday = new Date(shifted);
    monday.setUTCDate(shifted.getUTCDate() + diffToMonday);
    const wy = monday.getUTCFullYear();
    const wm = String(monday.getUTCMonth() + 1).padStart(2, "0");
    const wd = String(monday.getUTCDate()).padStart(2, "0");
    return `${wy}-${wm}-${wd}`;
  }

  return `${year}-${month}-${day}`;
};

export const getCallingTrends = async (query, user) => {
  const interval = query.interval || "daily";
  const tzOffsetMinutes = query.tzOffsetMinutes ?? 0;

  // Apply safe default date window when omitted to avoid unbounded scans
  let effectiveFrom = query.fromDate;
  if (!effectiveFrom) {
    const start = new Date();
    if (interval === "monthly") start.setUTCMonth(start.getUTCMonth() - 12);
    else if (interval === "weekly") start.setUTCDate(start.getUTCDate() - 84);
    else start.setUTCDate(start.getUTCDate() - 30);
    effectiveFrom = start.toISOString();
  }

  const { where } = await buildScopedCallWhere(
    { ...query, fromDate: effectiveFrom },
    user
  );

  const calls = await prisma.call.findMany({
    where,
    orderBy: { createdAt: "asc" },
    select: {
      createdAt: true,
      status: true,
      answeredAt: true,
      duration: true,
      followUpId: true,
    },
  });

  const buckets = new Map();

  for (const call of calls) {
    const key = toShiftedDateKey(call.createdAt, interval, tzOffsetMinutes);
    let bucket = buckets.get(key);

    if (!bucket) {
      bucket = {
        period: key,
        totalCallAttempts: 0,
        completedCalls: 0,
        answeredCalls: 0,
        connectedDurationSeconds: 0,
        followUpsCreated: 0,
      };
      buckets.set(key, bucket);
    }

    bucket.totalCallAttempts += 1;
    if (call.status === "COMPLETED") bucket.completedCalls += 1;
    const isAnswered =
      call.status === "ANSWERED" ||
      (call.status === "COMPLETED" &&
        (call.answeredAt !== null || call.duration > 0));
    if (isAnswered) bucket.answeredCalls += 1;
    if (call.duration > 0) bucket.connectedDurationSeconds += call.duration;
    if (call.followUpId !== null) bucket.followUpsCreated += 1;
  }

  return {
    interval,
    tzOffsetMinutes,
    trends: Array.from(buckets.values()),
  };
};

export const getOutcomeAnalytics = async (query, user) => {
  const { where } = await buildScopedCallWhere(query, user);

  const [outcomeGroups, callsWithoutOutcome] = await Promise.all([
    prisma.call.groupBy({
      by: ["outcome"],
      where: {
        AND: [where, { outcome: { not: null } }],
      },
      _count: { _all: true },
    }),
    prisma.call.count({
      where: {
        AND: [where, { outcome: null }],
      },
    }),
  ]);

  const countMap = Object.fromEntries(CALL_OUTCOMES.map((o) => [o, 0]));
  let totalWithOutcome = 0;

  for (const group of outcomeGroups) {
    if (group.outcome) {
      countMap[group.outcome] = group._count._all;
      totalWithOutcome += group._count._all;
    }
  }

  const outcomes = CALL_OUTCOMES.map((outcome) => {
    const count = countMap[outcome];
    const percentage =
      totalWithOutcome > 0
        ? Number(((count / totalWithOutcome) * 100).toFixed(2))
        : 0;

    return {
      outcome,
      count,
      percentage,
    };
  });

  return {
    totalWithOutcome,
    callsWithoutOutcome,
    outcomes,
  };
};
