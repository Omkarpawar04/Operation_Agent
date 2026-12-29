import express from "express";
import { authenticate } from "../../middleware/auth.middleware.js";
import { requirePermission } from "../../middleware/permission.middleware.js";
import {
  getDistribution,
  updateDistribution,
  getRules,
  createRule,
  updateRule,
  toggleRule,
  removeRule,
  getExecutions,
  runFollowUpReminderSweep,
  getNotifications,
  readNotification,
} from "./automation.controller.js";

const router = express.Router();

router.use(authenticate);

// Lead distribution settings (managers/admins)
router.get(
  "/distribution",
  requirePermission("settings.manage"),
  getDistribution
);
router.patch(
  "/distribution",
  requirePermission("settings.manage"),
  updateDistribution
);

// Automation rules
router.get("/rules", requirePermission("settings.manage"), getRules);
router.post("/rules", requirePermission("settings.manage"), createRule);
router.patch("/rules/:ruleId", requirePermission("settings.manage"), updateRule);
router.patch(
  "/rules/:ruleId/toggle",
  requirePermission("settings.manage"),
  toggleRule
);
router.delete(
  "/rules/:ruleId",
  requirePermission("settings.manage"),
  removeRule
);

// Execution history (ADMIN/MANAGER org-wide; TEAM_LEADER team-scoped via leads.assign)
router.get(
  "/executions",
  requirePermission("leads.assign"),
  getExecutions
);

// Follow-up reminder sweep
router.post(
  "/followups/process",
  requirePermission("followups.manage"),
  runFollowUpReminderSweep
);

// In-app notifications for current authenticated user
router.get("/notifications", getNotifications);
router.patch("/notifications/:id/read", readNotification);

export default router;
