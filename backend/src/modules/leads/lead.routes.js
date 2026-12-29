
import express from "express";

import {
  create,
  getAll,
  getById,
  update,
  remove,
  assign,
  getAssigned,
  getUnassigned,
  getActivities,
} from "./lead.controller.js";

import { authenticate } from "../../middleware/auth.middleware.js";
import { requirePermission } from "../../middleware/permission.middleware.js";

const router = express.Router();

router.use(authenticate);

router.post(
  "/",
  requirePermission("leads.create"),
  create
);

router.get(
  "/",
  requirePermission("leads.view"),
  getAll
);

router.get(
  "/unassigned",
  requirePermission("leads.view"),
  getUnassigned
);

router.get(
  "/assigned/:employeeId",
  requirePermission("leads.view"),
  getAssigned
);

router.post(
  "/:id/assign",
  requirePermission("leads.assign"),
  assign
);

router.get(
  "/:leadId/activities",
  requirePermission("leads.view"),
  getActivities
);

router.get(
  "/:id",
  requirePermission("leads.view"),
  getById
);

router.patch(
  "/:id",
  requirePermission("leads.update"),
  update
);

router.delete(
  "/:id",
  requirePermission("leads.delete"),
  remove
);

export default router;
