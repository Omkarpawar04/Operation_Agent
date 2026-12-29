import express from "express";

import { authenticate } from "../../middleware/auth.middleware.js";
import { requirePermission } from "../../middleware/permission.middleware.js";
import { uploadCallRecording } from "../../middleware/upload.middleware.js";
import {
  getProviderStatus,
  initiateCall,
  getCallHistory,
  getCallById,
  updateCallOutcome,
  updateCallNotes,
  uploadRecording,
  getRecording,
  deleteRecording,
  getStatistics,
  getEmployeeStatistics,
  getTrendsStatistics,
  getOutcomeStatistics,
  getCallingSettings,
  updateCallingSettings,
  listEmployeeCallingSettings,
  updateEmployeeSettings,
} from "./calling.controller.js";

const router = express.Router();

router.use(authenticate);

// Retrieve non-sensitive telephony provider configuration status for the organization
router.get(
  "/providers",
  requirePermission("calls.view"),
  getProviderStatus
);

// Initiate a SIM-based call tracking record (before opening the native device dialer)
router.post(
  "/initiate",
  requirePermission("calls.manage"),
  initiateCall
);

// Calling settings endpoints (must be before /:callId)
router.get(
  "/settings/employees",
  requirePermission("settings.manage"),
  listEmployeeCallingSettings
);

router.patch(
  "/settings/employees/:employeeId",
  requirePermission("settings.manage"),
  updateEmployeeSettings
);

router.get(
  "/settings",
  requirePermission("calls.view"),
  getCallingSettings
);

router.patch(
  "/settings",
  requirePermission("settings.manage"),
  updateCallingSettings
);

// Calling analytics endpoints (must be before /:callId)
router.get(
  "/statistics/employees",
  requirePermission("calls.view"),
  getEmployeeStatistics
);

router.get(
  "/statistics/trends",
  requirePermission("calls.view"),
  getTrendsStatistics
);

router.get(
  "/statistics/outcomes",
  requirePermission("calls.view"),
  getOutcomeStatistics
);

router.get(
  "/statistics",
  requirePermission("calls.view"),
  getStatistics
);

// Retrieve paginated call history
router.get(
  "/",
  requirePermission("calls.view"),
  getCallHistory
);

// Retrieve a single call record
router.get(
  "/:callId",
  requirePermission("calls.view"),
  getCallById
);

// Update call outcome (with optional status, duration, notes, and follow-up)
router.patch(
  "/:callId/outcome",
  requirePermission("calls.manage"),
  updateCallOutcome
);

// Update call notes
router.patch(
  "/:callId/notes",
  requirePermission("calls.manage"),
  updateCallNotes
);

// Upload or replace a call recording (authenticated, org & ownership scoped)
router.post(
  "/:callId/recording",
  requirePermission("calls.manage"),
  (req, res, next) => {
    uploadCallRecording(req, res, (error) => {
      if (error) {
        const message =
          error.code === "LIMIT_FILE_SIZE"
            ? "Recording file size cannot exceed 25 MB."
            : error.message;

        return res.status(400).json({
          success: false,
          message,
        });
      }

      next();
    });
  },
  uploadRecording
);

// Stream an authorized call recording (supports HTTP Range) or fetch metadata (?meta=true)
router.get(
  "/:callId/recording",
  requirePermission("calls.view"),
  getRecording
);

// Delete an authorized call recording and remove its physical file
router.delete(
  "/:callId/recording",
  requirePermission("calls.manage"),
  deleteRecording
);

// Planned endpoints for later stages:
// - POST   /webhook/:provider

export default router;
