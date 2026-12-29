
import express from "express";

import { getDashboard } from "./dashboard.controller.js";
import { authenticate } from "../../middleware/auth.middleware.js";
import { requirePermission } from "../../middleware/permission.middleware.js";

const router = express.Router();

router.use(authenticate);

router.get(
  "/",
  requirePermission("dashboard.view"),
  getDashboard
);

export default router;
