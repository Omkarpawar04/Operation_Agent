
import prisma from "../../config/database.js";

export const createTeam = async (data, user) => {
  const existingTeam = await prisma.team.findFirst({
    where: {
      organizationId: user.organizationId,
      name: data.name,
    },
  });

  if (existingTeam) {
    throw new Error("A team with this name already exists.");
  }

  return prisma.team.create({
    data: {
      name: data.name,
      description: data.description || null,
      organizationId: user.organizationId,
    },
    include: {
      _count: {
        select: { members: true },
      },
    },
  });
};

export const getAllTeams = async (user) => {
  return prisma.team.findMany({
    where: {
      organizationId: user.organizationId,
    },
    include: {
      members: {
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              phone: true,
              status: true,
            },
          },
        },
      },
      _count: {
        select: { members: true },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
  });
};

export const getTeamById = async (teamId, user) => {
  const team = await prisma.team.findFirst({
    where: {
      id: teamId,
      organizationId: user.organizationId,
    },
    include: {
      members: {
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              phone: true,
              status: true,
            },
          },
        },
      },
      _count: {
        select: { members: true },
      },
    },
  });

  if (!team) {
    throw new Error("Team not found.");
  }

  return team;
};

export const addTeamMember = async (teamId, employeeId, user) => {
  const team = await prisma.team.findFirst({
    where: {
      id: teamId,
      organizationId: user.organizationId,
    },
  });

  if (!team) {
    throw new Error("Team not found.");
  }

  const employee = await prisma.user.findFirst({
    where: {
      id: employeeId,
      organizationId: user.organizationId,
      status: "ACTIVE",
    },
  });

  if (!employee) {
    throw new Error("Active employee not found in your organization.");
  }

  const existingMembership = await prisma.teamMember.findUnique({
    where: {
      teamId_userId: {
        teamId,
        userId: employeeId,
      },
    },
  });

  if (existingMembership) {
    throw new Error("Employee is already a member of this team.");
  }

  return prisma.teamMember.create({
    data: {
      teamId,
      userId: employeeId,
      organizationId: user.organizationId,
      role: "MEMBER",
    },
    include: {
      user: {
        select: {
          id: true,
          fullName: true,
          email: true,
        },
      },
    },
  });
};

export const removeTeamMember = async (teamId, employeeId, user) => {
  const membership = await prisma.teamMember.findFirst({
    where: {
      teamId,
      userId: employeeId,
      organizationId: user.organizationId,
    },
  });

  if (!membership) {
    throw new Error("Team member not found.");
  }

  if (membership.role === "LEADER") {
    throw new Error("Transfer team leadership before removing this member.");
  }

  await prisma.teamMember.delete({
    where: {
      teamId_userId: {
        teamId,
        userId: employeeId,
      },
    },
  });

  return { message: "Team member removed successfully." };
};

export const assignTeamLeader = async (teamId, employeeId, user) => {
  const team = await prisma.team.findFirst({
    where: {
      id: teamId,
      organizationId: user.organizationId,
    },
  });

  if (!team) {
    throw new Error("Team not found.");
  }

  const employee = await prisma.user.findFirst({
    where: {
      id: employeeId,
      organizationId: user.organizationId,
      status: "ACTIVE",
    },
  });

  if (!employee) {
    throw new Error("Active employee not found in your organization.");
  }

  return prisma.$transaction(async (tx) => {
    await tx.teamMember.updateMany({
      where: {
        teamId,
        organizationId: user.organizationId,
        role: "LEADER",
      },
      data: {
        role: "MEMBER",
      },
    });

    return tx.teamMember.upsert({
      where: {
        teamId_userId: {
          teamId,
          userId: employeeId,
        },
      },
      update: {
        role: "LEADER",
      },
      create: {
        teamId,
        userId: employeeId,
        organizationId: user.organizationId,
        role: "LEADER",
      },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
    });
  });
};
