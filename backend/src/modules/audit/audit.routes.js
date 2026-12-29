import express from "express";
import { authenticate } from "../../middleware/auth.middleware.js";
import { requirePermission } from "../../middleware/permission.middleware.js";
import { getAll, getById } from "./audit.controller.js";

const router = express.Router();

router.use(authenticate);

// Audit logs are strictly read-only (no POST, PATCH, PUT, or DELETE routes)
router.get("/", requirePermission("settings.manage"), getAll);
router.get("/:id", requirePermission("settings.manage"), getById);

export default router;
