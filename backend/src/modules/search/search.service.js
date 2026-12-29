import prisma from "../../config/database.js";

const createSearchError = (message, statusCode = 400) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

const hasPermission = (user, key) => {
  if (user?.role === "ADMIN") return true;
  if (!Array.isArray(user?.permissions)) return true;
  return user.permissions.includes(key);
};

const resolveTeamMemberScope = async (user) => {
  if (["ADMIN", "MANAGER"].includes(user?.role)) {
    return null; // organization-wide
  }

  if (user?.role === "TEAM_LEADER") {
    const leaderTeams = await prisma.team.findMany({
      where: {
        organizationId: user.organizationId,
        members: { some: { userId: user.id, role: "LEADER" } },
      },
      select: { members: { select: { userId: true } } },
    });
    const ids = new Set([user.id]);
    for (const t of leaderTeams) {
      for (const m of t.members) ids.add(m.userId);
    }
    return [...ids];
  }

  return [user.id];
};

export const globalSearch = async ({ q, page = 1, limit = 10 }, user) => {
  if (!user?.organizationId) {
    throw createSearchError("Authenticated organization is required.", 401);
  }

  const query = String(q || "").trim();
  if (!query) {
    throw createSearchError("Search query parameter 'q' is required.", 400);
  }

  const orgId = user.organizationId;
  const skip = (page - 1) * limit;
  const scopedEmployeeIds = await resolveTeamMemberScope(user);

  const canLeads = hasPermission(user, "leads.view");
  const canUsers = hasPermission(user, "users.view");
  const canFollowUps = hasPermission(user, "followups.manage");
  const canCalls = hasPermission(user, "calls.view");
  const canTeams = hasPermission(user, "teams.view") || canLeads;

  const leadWhere = {
    organizationId: orgId,
    ...(scopedEmployeeIds ? { assignedToId: { in: scopedEmployeeIds } } : {}),
    OR: [
      { fullName: { contains: query, mode: "insensitive" } },
      { phone: { contains: query } },
      { alternatePhone: { contains: query } },
      { email: { contains: query, mode: "insensitive" } },
      { company: { contains: query, mode: "insensitive" } },
    ],
  };

  const employeeWhere = {
    organizationId: orgId,
    ...(user.role === "AGENT" ? { id: user.id } : {}),
    OR: [
      { fullName: { contains: query, mode: "insensitive" } },
      { email: { contains: query, mode: "insensitive" } },
      { phone: { contains: query } },
    ],
  };

  const companyWhere = {
    organizationId: orgId,
    ...(scopedEmployeeIds ? { assignedToId: { in: scopedEmployeeIds } } : {}),
    company: { contains: query, mode: "insensitive" },
  };

  const followUpWhere = {
    organizationId: orgId,
    ...(scopedEmployeeIds ? { assignedToId: { in: scopedEmployeeIds } } : {}),
    OR: [
      { title: { contains: query, mode: "insensitive" } },
      { description: { contains: query, mode: "insensitive" } },
      { outcome: { contains: query, mode: "insensitive" } },
    ],
  };

  const callWhere = {
    organizationId: orgId,
    ...(scopedEmployeeIds ? { employeeId: { in: scopedEmployeeIds } } : {}),
    OR: [
      { fromNumber: { contains: query } },
      { toNumber: { contains: query } },
      { notes: { contains: query, mode: "insensitive" } },
      { lead: { fullName: { contains: query, mode: "insensitive" } } },
    ],
  };

  const teamWhere = {
    organizationId: orgId,
    ...(scopedEmployeeIds
      ? { members: { some: { userId: { in: scopedEmployeeIds } } } }
      : {}),
    OR: [
      { name: { contains: query, mode: "insensitive" } },
      { description: { contains: query, mode: "insensitive" } },
    ],
  };

  const [
    leads,
    leadsCount,
    employees,
    employeesCount,
    companyGroups,
    followups,
    followupsCount,
    calls,
    callsCount,
    teams,
    teamsCount,
  ] = await Promise.all([
    canLeads
      ? prisma.lead.findMany({
          where: leadWhere,
          skip,
          take: limit,
          orderBy: { updatedAt: "desc" },
          select: {
            id: true,
            fullName: true,
            phone: true,
            email: true,
            company: true,
            status: true,
            source: true,
            assignedTo: { select: { id: true, fullName: true } },
          },
        })
      : Promise.resolve([]),
    canLeads ? prisma.lead.count({ where: leadWhere }) : Promise.resolve(0),

    canUsers
      ? prisma.user.findMany({
          where: employeeWhere,
          skip,
          take: limit,
          orderBy: { fullName: "asc" },
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            status: true,
            role: { select: { id: true, name: true } },
          },
        })
      : Promise.resolve([]),
    canUsers ? prisma.user.count({ where: employeeWhere }) : Promise.resolve(0),

    canLeads
      ? prisma.lead.groupBy({
          by: ["company"],
          where: companyWhere,
          _count: { _all: true },
          orderBy: { company: "asc" },
        })
      : Promise.resolve([]),

    canFollowUps
      ? prisma.followUp.findMany({
          where: followUpWhere,
          skip,
          take: limit,
          orderBy: { dueAt: "asc" },
          select: {
            id: true,
            title: true,
            type: true,
            status: true,
            dueAt: true,
            leadId: true,
            lead: { select: { id: true, fullName: true, phone: true } },
            assignedTo: { select: { id: true, fullName: true } },
          },
        })
      : Promise.resolve([]),
    canFollowUps
      ? prisma.followUp.count({ where: followUpWhere })
      : Promise.resolve(0),

    canCalls
      ? prisma.call.findMany({
          where: callWhere,
          skip,
          take: limit,
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            direction: true,
            status: true,
            outcome: true,
            fromNumber: true,
            toNumber: true,
            notes: true,
            createdAt: true,
            leadId: true,
            lead: { select: { id: true, fullName: true, phone: true } },
            employee: { select: { id: true, fullName: true } },
          },
        })
      : Promise.resolve([]),
    canCalls ? prisma.call.count({ where: callWhere }) : Promise.resolve(0),

    canTeams
      ? prisma.team.findMany({
          where: teamWhere,
          skip,
          take: limit,
          orderBy: { name: "asc" },
          select: {
            id: true,
            name: true,
            description: true,
            _count: { select: { members: true } },
          },
        })
      : Promise.resolve([]),
    canTeams ? prisma.team.count({ where: teamWhere }) : Promise.resolve(0),
  ]);

  const nonNullCompanies = companyGroups
    .filter((c) => Boolean(c.company && c.company.trim()))
    .map((c) => ({
      id: c.company,
      name: c.company,
      leadCount: c._count._all,
      entityType: "Company",
    }));
  const companies = nonNullCompanies.slice(skip, skip + limit);
  const companiesCount = nonNullCompanies.length;

  const formattedLeads = leads.map((l) => ({
    ...l,
    entityType: "Lead",
    displayName: l.fullName,
    subtitle: [l.phone, l.company, l.status].filter(Boolean).join(" · "),
  }));

  const formattedEmployees = employees.map((e) => ({
    ...e,
    entityType: "Employee",
    displayName: e.fullName,
    subtitle: [e.email, e.role?.name, e.status].filter(Boolean).join(" · "),
  }));

  const formattedFollowUps = followups.map((f) => ({
    ...f,
    entityType: "FollowUp",
    displayName: f.title,
    subtitle: [f.lead?.fullName, f.type, f.status].filter(Boolean).join(" · "),
  }));

  const formattedCalls = calls.map((c) => ({
    ...c,
    entityType: "Call",
    displayName: c.lead?.fullName || c.toNumber,
    subtitle: [c.direction, c.status, c.outcome, c.toNumber]
      .filter(Boolean)
      .join(" · "),
  }));

  const formattedTeams = teams.map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    memberCount: t._count.members,
    entityType: "Team",
    displayName: t.name,
    subtitle: `${t._count.members} member(s)${t.description ? ` · ${t.description}` : ""}`,
  }));

  return {
    query,
    results: {
      leads: formattedLeads,
      employees: formattedEmployees,
      companies,
      followups: formattedFollowUps,
      calls: formattedCalls,
      teams: formattedTeams,
    },
    counts: {
      leads: leadsCount,
      employees: employeesCount,
      companies: companiesCount,
      followups: followupsCount,
      calls: callsCount,
      teams: teamsCount,
      total:
        leadsCount +
        employeesCount +
        companiesCount +
        followupsCount +
        callsCount +
        teamsCount,
    },
    pagination: {
      page,
      limit,
    },
  };
};
