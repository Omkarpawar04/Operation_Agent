
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomUUID } from "crypto";
import prisma from "../../config/database.js";
import { recordAuditEvent } from "../audit/audit.service.js";

const generateToken = (user) => {
  return jwt.sign(
    {
      sub: user.id,
      organizationId: user.organizationId,
      roleId: user.roleId,
    },
    process.env.JWT_SECRET,
    {
      expiresIn: process.env.JWT_EXPIRES_IN || "1d",
    }
  );
};

export const registerOrganization = async ({
  organizationName,
  fullName,
  email,
  password,
}) => {
  const normalizedEmail = email.toLowerCase().trim();

  const existingUser = await prisma.user.findFirst({
    where: { email: normalizedEmail },
  });

  if (existingUser) {
    throw new Error("An account with this email already exists.");
  }

  const slugBase = organizationName
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  const slug = `${slugBase}-${randomUUID().slice(0, 8)}`;

  const passwordHash = await bcrypt.hash(password, 12);

  const result = await prisma.$transaction(async (tx) => {
    const organization = await tx.organization.create({
      data: {
        name: organizationName,
        slug,
        email: normalizedEmail,
      },
    });

    const role = await tx.role.create({
      data: {
        organizationId: organization.id,
        name: "ADMIN",
        description: "Organization administrator",
        isSystem: true,
      },
    });

    const allPermissions = await tx.permission.findMany();

    await tx.rolePermission.createMany({
      data: allPermissions.map((permission) => ({
        roleId: role.id,
        permissionId: permission.id,
      })),
    });

    const user = await tx.user.create({
      data: {
        organizationId: organization.id,
        roleId: role.id,
        fullName,
        email: normalizedEmail,
        passwordHash,
      },
      include: {
        role: true,
        organization: true,
      },
    });

    return user;
  });

  return {
    user: {
      id: result.id,
      fullName: result.fullName,
      email: result.email,
      organizationId: result.organizationId,
      organizationName: result.organization.name,
      role: result.role.name,
    },
    token: generateToken(result),
  };
};

export const loginUser = async (
  { organizationSlug, email, password },
  reqContext = {}
) => {
  const normalizedSlug = organizationSlug.toLowerCase().trim();
  const normalizedEmail = email.toLowerCase().trim();

  const user = await prisma.user.findFirst({
    where: {
      email: normalizedEmail,
      organization: {
        slug: normalizedSlug,
      },
    },
    include: {
      role: {
        include: {
          rolePermissions: {
            include: {
              permission: true,
            },
          },
        },
      },
      organization: true,
    },
  });

  if (!user) {
    const org = await prisma.organization.findUnique({
      where: { slug: normalizedSlug },
      select: { id: true },
    });
    if (org) {
      await recordAuditEvent({
        organizationId: org.id,
        actorUserId: null,
        module: "AUTH",
        action: "LOGIN_FAILED",
        entityType: "User",
        ipAddress: reqContext.ipAddress,
        userAgent: reqContext.userAgent,
        metadata: { email: normalizedEmail, reason: "USER_NOT_FOUND" },
      });
    }
    throw new Error("Invalid email, organization or password.");
  }

  if (user.status !== "ACTIVE") {
    await recordAuditEvent({
      organizationId: user.organizationId,
      actorUserId: user.id,
      module: "AUTH",
      action: "LOGIN_FAILED",
      entityType: "User",
      entityId: user.id,
      ipAddress: reqContext.ipAddress,
      userAgent: reqContext.userAgent,
      metadata: { reason: "ACCOUNT_INACTIVE" },
    });
    throw new Error("Your account is not active.");
  }

  const passwordMatches = await bcrypt.compare(
    password,
    user.passwordHash
  );

  if (!passwordMatches) {
    await recordAuditEvent({
      organizationId: user.organizationId,
      actorUserId: user.id,
      module: "AUTH",
      action: "LOGIN_FAILED",
      entityType: "User",
      entityId: user.id,
      ipAddress: reqContext.ipAddress,
      userAgent: reqContext.userAgent,
      metadata: { reason: "INVALID_PASSWORD" },
    });
    throw new Error("Invalid email, organization or password.");
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  await recordAuditEvent({
    organizationId: user.organizationId,
    actorUserId: user.id,
    module: "AUTH",
    action: "LOGIN_SUCCESS",
    entityType: "User",
    entityId: user.id,
    ipAddress: reqContext.ipAddress,
    userAgent: reqContext.userAgent,
    metadata: { role: user.role.name },
  });

  const permissions = user.role.rolePermissions.map(
    (item) => item.permission.key
  );

  return {
    user: {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      organizationId: user.organizationId,
      organizationName: user.organization.name,
      role: user.role.name,
      permissions,
    },
    token: generateToken(user),
  };
};
