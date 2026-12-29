
import express from "express";

import {
  create,
  getAll,
  getById,
  addMember,
  removeMember,
  assignLeader,
} from "./team.controller.js";

import { authenticate } from "../../middleware/auth.middleware.js";
import { requirePermission } from "../../middleware/permission.middleware.js";

const router = express.Router();

router.use(authenticate);

// Team management
router.post("/", requirePermission("teams.manage"), create);
router.get("/", requirePermission("teams.manage"), getAll);
router.get("/:id", requirePermission("teams.manage"), getById);

// Team members
router.post("/:id/members", requirePermission("teams.manage"), addMember);
router.delete(
  "/:id/members/:employeeId",
  requirePermission("teams.manage"),
  removeMember
);

// Team leader
router.patch("/:id/leader", requirePermission("teams.manage"), assignLeader);

export default router;
