import express from "express";
import { authenticate } from "../../middleware/auth.middleware.js";
import { requirePermission } from "../../middleware/permission.middleware.js";
import { getOverview, exportCsv } from "./reports.controller.js";

const router = express.Router();

router.use(authenticate);

router.get("/overview", requirePermission("reports.view"), getOverview);
router.get("/export", requirePermission("reports.view"), exportCsv);

export default router;
