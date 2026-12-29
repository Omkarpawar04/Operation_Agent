import prisma from "../../config/database.js";

const createDistError = (message, statusCode = 400) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

export const getDistributionSettings = async (user) => {
  if (!user?.organizationId) {
    throw createDistError("Authenticated organization is required.", 401);
  }

  let settings = await prisma.leadDistributionSettings.findUnique({
    where: { organizationId: user.organizationId },
    include: {
      destinationTeam: { select: { id: true, name: true } },
      fallbackEmployee: { select: { id: true, fullName: true, email: true } },
    },
  });

  if (!settings) {
    settings = await prisma.leadDistributionSettings.create({
      data: {
        organizationId: user.organizationId,
        autoAssignEnabled: false,
        strategy: "MANUAL",
        eligibleEmployeeIds: [],
        noEmployeeBehavior: "LEAVE_UNASSIGNED",
      },
      include: {
        destinationTeam: { select: { id: true, name: true } },
        fallbackEmployee: { select: { id: true, fullName: true, email: true } },
      },
    });
  }

  return settings;
};

export const updateDistributionSettings = async (data, user) => {
  if (!user?.organizationId) {
    throw createDistError("Authenticated organization is required.", 401);
  }

  if (data.destinationTeamId) {
    const team = await prisma.team.findFirst({
      where: {
        id: data.destinationTeamId,
        organizationId: user.organizationId,
      },
      select: { id: true },
    });
    if (!team) {
      throw createDistError("Destination team not found in your organization.", 404);
    }
  }

  if (data.strategy === "TEAM_BASED" && !data.destinationTeamId) {
    throw createDistError(
      "A destination team is required for TEAM_BASED distribution.",
      400
    );
  }

  if (data.fallbackEmployeeId) {
    const fallback = await prisma.user.findFirst({
      where: {
        id: data.fallbackEmployeeId,
        organizationId: user.organizationId,
        status: "ACTIVE",
      },
      select: { id: true },
    });
    if (!fallback) {
      throw createDistError(
        "Fallback employee must be an active user in your organization.",
        400
      );
    }
  }

  if (Array.isArray(data.eligibleEmployeeIds) && data.eligibleEmployeeIds.length > 0) {
    const validUsers = await prisma.user.findMany({
      where: {
        id: { in: data.eligibleEmployeeIds },
        organizationId: user.organizationId,
        status: "ACTIVE",
      },
      select: { id: true },
    });
    if (validUsers.length !== data.eligibleEmployeeIds.length) {
      throw createDistError(
        "All eligible employees must be active users in your organization.",
        400
      );
    }
  }

  return prisma.leadDistributionSettings.upsert({
    where: { organizationId: user.organizationId },
    create: {
      organizationId: user.organizationId,
      autoAssignEnabled: data.autoAssignEnabled ?? false,
      strategy: data.strategy ?? "MANUAL",
      destinationTeamId: data.destinationTeamId ?? null,
      eligibleEmployeeIds: data.eligibleEmployeeIds ?? [],
      fallbackEmployeeId: data.fallbackEmployeeId ?? null,
      noEmployeeBehavior: data.noEmployeeBehavior ?? "LEAVE_UNASSIGNED",
    },
    update: {
      ...(data.autoAssignEnabled !== undefined
        ? { autoAssignEnabled: data.autoAssignEnabled }
        : {}),
      ...(data.strategy !== undefined ? { strategy: data.strategy } : {}),
      ...(data.destinationTeamId !== undefined
        ? { destinationTeamId: data.destinationTeamId }
        : {}),
      ...(data.eligibleEmployeeIds !== undefined
        ? { eligibleEmployeeIds: data.eligibleEmployeeIds }
        : {}),
      ...(data.fallbackEmployeeId !== undefined
        ? { fallbackEmployeeId: data.fallbackEmployeeId }
        : {}),
      ...(data.noEmployeeBehavior !== undefined
        ? { noEmployeeBehavior: data.noEmployeeBehavior }
        : {}),
    },
    include: {
      destinationTeam: { select: { id: true, name: true } },
      fallbackEmployee: { select: { id: true, fullName: true, email: true } },
    },
  });
};

const resolveEligibleEmployees = async (tx, organizationId, settings) => {
  const configuredIds = Array.isArray(settings.eligibleEmployeeIds)
    ? settings.eligibleEmployeeIds
    : [];

  if (settings.strategy === "TEAM_BASED") {
    if (!settings.destinationTeamId) return [];
    const members = await tx.teamMember.findMany({
      where: {
        teamId: settings.destinationTeamId,
        organizationId,
        user: { status: "ACTIVE" },
        ...(configuredIds.length > 0 ? { userId: { in: configuredIds } } : {}),
      },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
      },
      orderBy: { userId: "asc" },
    });
    return members.map((m) => m.user);
  }

  if (configuredIds.length === 0) {
    return [];
  }

  return tx.user.findMany({
    where: {
      organizationId,
      id: { in: configuredIds },
      status: "ACTIVE",
    },
    select: { id: true, fullName: true, email: true },
    orderBy: { id: "asc" },
  });
};

export const distributeLeadIfEnabled = async (leadId, user) => {
  if (!user?.organizationId) return { assigned: false, reason: "NO_ORG" };

  return prisma.$transaction(async (tx) => {
    // Serialize distribution per organization to prevent concurrent race conditions
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.organizationId}))`;

    const lead = await tx.lead.findFirst({
      where: { id: leadId, organizationId: user.organizationId },
      select: { id: true, assignedToId: true, fullName: true },
    });

    if (!lead) return { assigned: false, reason: "LEAD_NOT_FOUND" };
    if (lead.assignedToId) return { assigned: false, reason: "ALREADY_ASSIGNED" };

    const settings = await tx.leadDistributionSettings.findUnique({
      where: { organizationId: user.organizationId },
    });

    if (!settings || !settings.autoAssignEnabled || settings.strategy === "MANUAL") {
      return { assigned: false, reason: "MANUAL_OR_DISABLED" };
    }

    const eligible = await resolveEligibleEmployees(
      tx,
      user.organizationId,
      settings
    );

    let chosenEmployee = null;
    let usedFallback = false;

    if (eligible.length === 0) {
      if (
        settings.noEmployeeBehavior === "ASSIGN_FALLBACK" &&
        settings.fallbackEmployeeId
      ) {
        chosenEmployee = await tx.user.findFirst({
          where: {
            id: settings.fallbackEmployeeId,
            organizationId: user.organizationId,
            status: "ACTIVE",
          },
          select: { id: true, fullName: true, email: true },
        });
        usedFallback = Boolean(chosenEmployee);
      }

      if (!chosenEmployee) {
        return { assigned: false, reason: "NO_ELIGIBLE_EMPLOYEE" };
      }
    } else if (settings.strategy === "LEAST_ASSIGNED") {
      const counts = await tx.lead.groupBy({
        by: ["assignedToId"],
        where: {
          organizationId: user.organizationId,
          assignedToId: { in: eligible.map((e) => e.id) },
          status: { notIn: ["CONVERTED", "LOST"] },
        },
        _count: { _all: true },
      });

      const countMap = new Map();
      for (const e of eligible) countMap.set(e.id, 0);
      for (const row of counts) {
        if (row.assignedToId) countMap.set(row.assignedToId, row._count._all);
      }

      const sorted = [...eligible].sort((a, b) => {
        const diff = (countMap.get(a.id) || 0) - (countMap.get(b.id) || 0);
        return diff !== 0 ? diff : a.id.localeCompare(b.id);
      });
      chosenEmployee = sorted[0];
    } else {
      // ROUND_ROBIN or TEAM_BASED (sequential round-robin within team)
      const updatedSettings = await tx.leadDistributionSettings.update({
        where: { id: settings.id },
        data: { roundRobinCursor: { increment: 1 } },
        select: { roundRobinCursor: true },
      });
      const index = (updatedSettings.roundRobinCursor - 1) % eligible.length;
      chosenEmployee = eligible[index];
    }

    const updatedLead = await tx.lead.update({
      where: { id: lead.id },
      data: { assignedToId: chosenEmployee.id },
      include: {
        assignedTo: { select: { id: true, fullName: true, email: true } },
      },
    });

    await tx.leadAuditLog.create({
      data: {
        organizationId: user.organizationId,
        leadId: lead.id,
        actorId: user?.id || null,
        action: "ASSIGNED",
        description: usedFallback
          ? `Auto-assigned to fallback employee ${chosenEmployee.fullName}.`
          : `Auto-assigned via ${settings.strategy} to ${chosenEmployee.fullName}.`,
        metadata: {
          strategy: settings.strategy,
          usedFallback,
          newAssigneeId: chosenEmployee.id,
          newAssigneeName: chosenEmployee.fullName,
        },
      },
    });

    return {
      assigned: true,
      strategy: settings.strategy,
      usedFallback,
      lead: updatedLead,
      employee: chosenEmployee,
    };
  });
};
