
import express from "express";

import {
  create,
  getAll,
  getById,
  update,
  resetPassword,
} from "./user.controller.js";

import { authenticate } from "../../middleware/auth.middleware.js";
import { requirePermission } from "../../middleware/permission.middleware.js";

const router = express.Router();

router.use(authenticate);

router.post(
  "/",
  requirePermission("users.manage"),
  create
);

router.get(
  "/",
  requirePermission("users.view"),
  getAll
);

router.get(
  "/:id",
  requirePermission("users.view"),
  getById
);

router.patch(
  "/:id",
  requirePermission("users.manage"),
  update
);

router.patch(
  "/:id/reset-password",
  requirePermission("users.manage"),
  resetPassword
);

export default router;
