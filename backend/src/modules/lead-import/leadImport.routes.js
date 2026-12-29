
import express from "express";

import { authenticate } from "../../middleware/auth.middleware.js";
import { requirePermission } from "../../middleware/permission.middleware.js";
import { uploadLeadFile } from "../../middleware/upload.middleware.js";
import {
  uploadAndPreview,
  getImportPreview,
  saveColumnMapping,
  validateImport,
  executeImport,
  getImportHistory,
  getImportDetails,
  getImportErrors,
  getImportStatistics,
  downloadImportErrorReport,
} from "./leadImport.controller.js";

const router = express.Router();

router.use(authenticate);

// Upload and preview CSV/Excel files
router.post(
  "/upload",
  requirePermission("leads.create"),
  (req, res, next) => {
    uploadLeadFile(req, res, (error) => {
      if (error) {
        const message =
          error.code === "LIMIT_FILE_SIZE"
            ? "File size cannot exceed 10 MB."
            : error.message;

        return res.status(400).json({
          success: false,
          message,
        });
      }

      next();
    });
  },
  uploadAndPreview
);

// Organization-level lead import statistics (must be before /:importId)
router.get(
  "/statistics",
  requirePermission("leads.view"),
  getImportStatistics
);

// Retrieve paginated import history for the organization
router.get(
  "/",
  requirePermission("leads.view"),
  getImportHistory
);

// Retrieve preview for an existing uploaded import
router.get(
  "/:importId/preview",
  requirePermission("leads.create"),
  getImportPreview
);

// Save manual column mapping for a pending import
router.patch(
  "/:importId/mapping",
  requirePermission("leads.create"),
  saveColumnMapping
);

// Validate rows for a pending import using saved column mapping
router.post(
  "/:importId/validate",
  requirePermission("leads.create"),
  validateImport
);

// Execute a validated pending import and insert valid leads
router.post(
  "/:importId/execute",
  requirePermission("leads.create"),
  executeImport
);

// Download import error report as XLSX or CSV (must be before /:importId/errors)
router.get(
  "/:importId/errors/download",
  requirePermission("leads.view"),
  downloadImportErrorReport
);

// Retrieve paginated error details for an import
router.get(
  "/:importId/errors",
  requirePermission("leads.view"),
  getImportErrors
);

// Retrieve details for a single import record
router.get(
  "/:importId",
  requirePermission("leads.view"),
  getImportDetails
);

export default router;
