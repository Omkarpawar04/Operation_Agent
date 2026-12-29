
import bcrypt from "bcryptjs";
import prisma from "../../config/database.js";
import { recordAuditEvent } from "../audit/audit.service.js";

export const createEmployee = async (data, user) => {
  const email = data.email.toLowerCase().trim();

  const existingEmployee = await prisma.user.findUnique({
    where: {
      organizationId_email: {
        organizationId: user.organizationId,
        email,
      },
    },
  });

  if (existingEmployee) {
    throw new Error("EMAIL_ALREADY_EXISTS");
  }

  const role = await prisma.role.findFirst({
    where: {
      id: data.roleId,
      organizationId: user.organizationId,
    },
  });

  if (!role) {
    throw new Error("ROLE_NOT_FOUND");
  }

  const passwordHash = await bcrypt.hash(data.password, 12);

  const created = await prisma.user.create({
    data: {
      organizationId: user.organizationId,
      roleId: role.id,
      fullName: data.fullName,
      email,
      phone: data.phone || null,
      passwordHash,
    },
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      status: true,
      role: {
        select: {
          id: true,
          name: true,
        },
      },
      createdAt: true,
    },
  });

  await recordAuditEvent({
    organizationId: user.organizationId,
    actorUserId: user.id,
    module: "EMPLOYEE",
    action: "EMPLOYEE_CREATED",
    entityType: "User",
    entityId: created.id,
    newValues: { fullName: created.fullName, email: created.email, role: role.name },
  });

  return created;
};

export const getAllEmployees = async (user, filters) => {
  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(filters.limit) || 10));

  const where = {
    organizationId: user.organizationId,
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.roleId ? { roleId: filters.roleId } : {}),
  };

  if (filters.search) {
    where.OR = [
      {
        fullName: {
          contains: filters.search,
          mode: "insensitive",
        },
      },
      {
        email: {
          contains: filters.search,
          mode: "insensitive",
        },
      },
    ];
  }

  const [employees, total] = await prisma.$transaction([
    prisma.user.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        status: true,
        role: {
          select: {
            id: true,
            name: true,
          },
        },
        teamMemberships: {
          include: {
            team: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
        createdAt: true,
      },
    }),
    prisma.user.count({ where }),
  ]);

  return {
    employees,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const getEmployeeById = async (employeeId, user) => {
  return prisma.user.findFirst({
    where: {
      id: employeeId,
      organizationId: user.organizationId,
    },
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      status: true,
      role: {
        select: {
          id: true,
          name: true,
        },
      },
      teamMemberships: {
        include: {
          team: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      },
      createdAt: true,
      lastLoginAt: true,
    },
  });
};

export const updateEmployee = async (employeeId, data, user) => {
  const employee = await prisma.user.findFirst({
    where: {
      id: employeeId,
      organizationId: user.organizationId,
    },
    include: {
      role: { select: { id: true, name: true } },
    },
  });

  if (!employee) {
    throw new Error("EMPLOYEE_NOT_FOUND");
  }

  let nextRole = employee.role;
  if (data.roleId) {
    const role = await prisma.role.findFirst({
      where: {
        id: data.roleId,
        organizationId: user.organizationId,
      },
      select: { id: true, name: true },
    });

    if (!role) {
      throw new Error("ROLE_NOT_FOUND");
    }
    nextRole = role;
  }

  // Protect the last active organization administrator
  const isCurrentlyActiveAdmin =
    employee.role?.name === "ADMIN" && employee.status === "ACTIVE";
  const willDeactivate =
    data.status !== undefined && data.status !== "ACTIVE";
  const willDemote =
    data.roleId !== undefined && nextRole.name !== "ADMIN";

  if (isCurrentlyActiveAdmin && (willDeactivate || willDemote)) {
    const activeAdminCount = await prisma.user.count({
      where: {
        organizationId: user.organizationId,
        status: "ACTIVE",
        role: { name: "ADMIN" },
      },
    });
    if (activeAdminCount <= 1) {
      throw new Error("LAST_ADMIN_PROTECTED");
    }
  }

  const updated = await prisma.user.update({
    where: { id: employeeId },
    data,
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      status: true,
      role: {
        select: {
          id: true,
          name: true,
        },
      },
      updatedAt: true,
    },
  });

  await prisma.organizationSettingsAuditLog.create({
    data: {
      organizationId: user.organizationId,
      actorId: user.id,
      section: "EMPLOYEES",
      action: "EMPLOYEE_UPDATED",
      details: {
        targetUserId: employeeId,
        changedFields: Object.keys(data),
      },
    },
  });

  const actionName =
    data.status === "ACTIVE" && employee.status !== "ACTIVE"
      ? "EMPLOYEE_ACTIVATED"
      : data.status && data.status !== "ACTIVE" && employee.status === "ACTIVE"
      ? "EMPLOYEE_DEACTIVATED"
      : "EMPLOYEE_UPDATED";

  await recordAuditEvent({
    organizationId: user.organizationId,
    actorUserId: user.id,
    module: "EMPLOYEE",
    action: actionName,
    entityType: "User",
    entityId: employeeId,
    previousValues: {
      fullName: employee.fullName,
      status: employee.status,
      roleId: employee.roleId,
    },
    newValues: {
      fullName: updated.fullName,
      status: updated.status,
      roleId: nextRole.id,
    },
  });

  return updated;
};

export const resetEmployeePassword = async (employeeId, newPassword, user) => {
  const employee = await prisma.user.findFirst({
    where: {
      id: employeeId,
      organizationId: user.organizationId,
    },
    select: { id: true, fullName: true, email: true },
  });

  if (!employee) {
    throw new Error("EMPLOYEE_NOT_FOUND");
  }

  const passwordHash = await bcrypt.hash(newPassword, 12);
  await prisma.user.update({
    where: { id: employee.id },
    data: { passwordHash },
  });

  await prisma.organizationSettingsAuditLog.create({
    data: {
      organizationId: user.organizationId,
      actorId: user.id,
      section: "EMPLOYEES",
      action: "EMPLOYEE_PASSWORD_RESET",
      details: { targetUserId: employee.id },
    },
  });

  await recordAuditEvent({
    organizationId: user.organizationId,
    actorUserId: user.id,
    module: "AUTH",
    action: "PASSWORD_RESET",
    entityType: "User",
    entityId: employee.id,
    metadata: { targetEmail: employee.email },
  });

  return { id: employee.id, reset: true };
};
