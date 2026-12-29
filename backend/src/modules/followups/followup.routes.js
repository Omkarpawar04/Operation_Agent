
import express from "express";

import {
  create,
  getAll,
  getById,
  update,
  complete,
  cancel,
  getOverdue,
} from "./followup.controller.js";

import { authenticate } from "../../middleware/auth.middleware.js";
import { requirePermission } from "../../middleware/permission.middleware.js";

const router = express.Router();

router.use(authenticate);

router.post("/", requirePermission("followups.manage"), create);
router.get("/", requirePermission("followups.manage"), getAll);
router.get("/overdue", requirePermission("followups.manage"), getOverdue);
router.get("/:id", requirePermission("followups.manage"), getById);
router.patch("/:id", requirePermission("followups.manage"), update);
router.patch("/:id/complete", requirePermission("followups.manage"), complete);
router.patch("/:id/cancel", requirePermission("followups.manage"), cancel);

export default router;
