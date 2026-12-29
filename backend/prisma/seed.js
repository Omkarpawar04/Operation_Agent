
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const permissions = [
  ["dashboard.view", "View CRM dashboard"],
  ["leads.view", "View leads"],
  ["leads.create", "Create leads"],
  ["leads.update", "Update leads"],
  ["leads.delete", "Delete leads"],
  ["leads.assign", "Assign leads"],
  ["users.view", "View users"],
  ["users.manage", "Manage users"],
  ["roles.manage", "Manage roles and permissions"],
  ["teams.manage", "Manage teams"],
  ["calls.view", "View call records"],
  ["calls.manage", "Manage calls"],
  ["whatsapp.view", "View WhatsApp conversations"],
  ["whatsapp.send", "Send WhatsApp messages"],
  ["whatsapp.manage", "Manage WhatsApp accounts and settings"],
  ["whatsapp.templates.manage", "Manage WhatsApp templates"],
  ["whatsapp.conversations.assign", "Assign WhatsApp conversations"],
  ["followups.manage", "Manage follow-ups"],
  ["reports.view", "View reports"],
  ["settings.manage", "Manage CRM settings"],
  ["automation.manage", "Manage automation"],
];

const defaultRoles = [
  {
    name: "ADMIN",
    description: "Full organization access",
    permissions: permissions.map(([key]) => key),
  },
  {
    name: "MANAGER",
    description: "Manage teams, leads and reports",
    permissions: [
      "dashboard.view",
      "leads.view",
      "leads.create",
      "leads.update",
      "leads.assign",
      "users.view",
      "teams.manage",
      "calls.view",
      "calls.manage",
      "whatsapp.view",
      "whatsapp.send",
      "whatsapp.manage",
      "whatsapp.conversations.assign",
      "followups.manage",
      "reports.view",
    ],
  },
  {
    name: "TEAM_LEADER",
    description: "Manage assigned team operations",
    permissions: [
      "dashboard.view",
      "leads.view",
      "leads.create",
      "leads.update",
      "leads.assign",
      "users.view",
      "calls.view",
      "calls.manage",
      "whatsapp.view",
      "whatsapp.send",
      "whatsapp.conversations.assign",
      "followups.manage",
      "reports.view",
    ],
  },
  {
    name: "AGENT",
    description: "Manage assigned leads and follow-ups",
    permissions: [
      "dashboard.view",
      "leads.view",
      "leads.create",
      "leads.update",
      "calls.view",
      "calls.manage",
      "whatsapp.view",
      "whatsapp.send",
      "followups.manage",
    ],
  },
];

async function main() {
  console.log("Starting CRM seed...");

  for (const [key, description] of permissions) {
    await prisma.permission.upsert({
      where: { key },
      update: { description },
      create: { key, description },
    });
  }

  // Create a development organization.
  const organization = await prisma.organization.upsert({
    where: { slug: "demo-crm" },
    update: {},
    create: {
      name: "Demo CRM Organization",
      slug: "demo-crm",
      email: "admin@demo-crm.local",
    },
  });

  for (const roleData of defaultRoles) {
    const role = await prisma.role.upsert({
      where: {
        organizationId_name: {
          organizationId: organization.id,
          name: roleData.name,
        },
      },
      update: {
        description: roleData.description,
        isSystem: true,
      },
      create: {
        organizationId: organization.id,
        name: roleData.name,
        description: roleData.description,
        isSystem: true,
      },
    });

    for (const permissionKey of roleData.permissions) {
      const permission = await prisma.permission.findUnique({
        where: { key: permissionKey },
      });

      await prisma.rolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: role.id,
            permissionId: permission.id,
          },
        },
        update: {},
        create: {
          roleId: role.id,
          permissionId: permission.id,
        },
      });
    }

    console.log(`Created role: ${role.name}`);
  }

  console.log("CRM seed completed successfully!");
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
