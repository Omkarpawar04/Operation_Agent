import express from "express";
import { authenticate } from "../../middleware/auth.middleware.js";
import { requirePermission } from "../../middleware/permission.middleware.js";
import {
  getOrgSettings,
  patchOrgProfile,
  patchOperationalSettings,
  getRoles,
  createRole,
  patchRolePermissions,
  getAuditLogs,
} from "./settings.controller.js";

const router = express.Router();

router.use(authenticate);

// Organization & operational settings
router.get("/organization", getOrgSettings);
router.patch(
  "/organization",
  requirePermission("settings.manage"),
  patchOrgProfile
);
router.patch(
  "/operational",
  requirePermission("settings.manage"),
  patchOperationalSettings
);

// Roles & permissions
router.get("/roles", requirePermission("settings.manage"), getRoles);
router.post("/roles", requirePermission("settings.manage"), createRole);
router.patch(
  "/roles/:roleId/permissions",
  requirePermission("settings.manage"),
  patchRolePermissions
);

// Settings audit log
router.get("/audit-logs", requirePermission("settings.manage"), getAuditLogs);

export default router;
