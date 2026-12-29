
import fs from "fs/promises";
import { z } from "zod";
import prisma from "../../config/database.js";
import {
  IMPORT_STATUSES,
  ERROR_REPORT_FORMATS,
  previewLeadFile,
  getImportPreview as fetchImportPreview,
  saveColumnMapping as saveImportColumnMapping,
  validateLeadImport as runLeadImportValidation,
  executeLeadImport as runLeadImportExecution,
  getImportHistory as fetchImportHistory,
  getImportDetails as fetchImportDetails,
  getImportErrors as fetchImportErrors,
  getImportStatistics as fetchImportStatistics,
  generateImportErrorReport as buildImportErrorReport,
} from "./leadImport.service.js";

const importIdParamSchema = z.object({
  importId: z.string().uuid("Invalid import ID format."),
});

const importHistoryQuerySchema = z.object({
  page: z.coerce
    .number()
    .int("Page must be a whole number.")
    .min(1, "Page must be at least 1.")
    .default(1),
  limit: z.coerce
    .number()
    .int("Limit must be a whole number.")
    .min(1, "Limit must be at least 1.")
    .max(100, "Limit cannot exceed 100.")
    .default(10),
  search: z.string().trim().max(200).optional(),
  status: z.enum(IMPORT_STATUSES).optional(),
  sortBy: z.enum(["createdAt", "completedAt", "fileName"]).default("createdAt"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

const importErrorsQuerySchema = z.object({
  page: z.coerce
    .number()
    .int("Page must be a whole number.")
    .min(1, "Page must be at least 1.")
    .default(1),
  limit: z.coerce
    .number()
    .int("Limit must be a whole number.")
    .min(1, "Limit must be at least 1.")
    .max(100, "Limit cannot exceed 100.")
    .default(10),
  rowNumber: z.coerce
    .number()
    .int("Row number must be a whole number.")
    .min(1, "Row number must be at least 1.")
    .optional(),
  search: z.string().trim().max(200).optional(),
  sortOrder: z.enum(["asc", "desc"]).default("asc"),
});

const removeUploadedFile = async (filePath) => {
  if (!filePath) return;

  try {
    await fs.unlink(filePath);
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("File cleanup failed:", error.message);
    }
  }
};

export const uploadAndPreview = async (req, res) => {
  let importRecord;

  if (!req.file) {
    return res.status(400).json({
      success: false,
      message: "Please upload a CSV or Excel file.",
    });
  }

  try {
    const file = req.file;

    // Create import history record.
    importRecord = await prisma.leadImport.create({
      data: {
        organizationId: req.user.organizationId,
        createdById: req.user.id,
        fileName: file.originalname,
        fileType: file.originalname.split(".").pop().toLowerCase(),
        fileSize: file.size,
        filePath: file.path,
        status: "PENDING",
      },
    });

    // Parse the uploaded spreadsheet.
    const preview = await previewLeadFile(file);

    // Update import statistics.
    await prisma.leadImport.update({
      where: { id: importRecord.id },
      data: {
        totalRows: preview.totalRows,
      },
    });

    return res.status(200).json({
      success: true,
      message: "File uploaded and preview generated successfully.",
      data: {
        importId: importRecord.id,
        status: "PENDING",
        ...preview,
      },
    });
  } catch (error) {
    console.error("Lead import preview error:", error.message);

    await removeUploadedFile(req.file.path);

    if (importRecord) {
      await prisma.leadImport.update({
        where: { id: importRecord.id },
        data: {
          status: "FAILED",
          filePath: null,
          failedRows: 1,
          completedAt: new Date(),
        },
      }).catch((dbError) => {
        console.error("Import history update failed:", dbError.message);
      });
    }

    return res.status(400).json({
      success: false,
      message: error.message || "Unable to preview uploaded file.",
    });
  }
};

export const getImportPreview = async (req, res) => {
  const parsedParams = importIdParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message || "Invalid import ID format.",
    });
  }

  try {
    const preview = await fetchImportPreview(
      parsedParams.data.importId,
      req.user
    );

    return res.status(200).json({
      success: true,
      message: "Import preview retrieved successfully.",
      data: preview,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Lead import preview retrieval error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve import preview.",
    });
  }
};

export const saveColumnMapping = async (req, res) => {
  const parsedParams = importIdParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message || "Invalid import ID format.",
    });
  }

  if (
    !req.body ||
    typeof req.body !== "object" ||
    Array.isArray(req.body) ||
    !Object.prototype.hasOwnProperty.call(req.body, "columnMapping")
  ) {
    return res.status(400).json({
      success: false,
      message: "columnMapping is required and must be a JSON object.",
    });
  }

  try {
    const result = await saveImportColumnMapping(
      parsedParams.data.importId,
      req.body.columnMapping,
      req.user
    );

    return res.status(200).json({
      success: true,
      message: "Column mapping saved successfully.",
      data: result,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Lead import mapping save error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to save column mapping.",
    });
  }
};

export const validateImport = async (req, res) => {
  const parsedParams = importIdParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message || "Invalid import ID format.",
    });
  }

  try {
    const result = await runLeadImportValidation(
      parsedParams.data.importId,
      req.user
    );

    return res.status(200).json({
      success: true,
      message: "Import validation completed successfully.",
      data: result,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Lead import validation error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to validate import rows.",
    });
  }
};

export const executeImport = async (req, res) => {
  const parsedParams = importIdParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message || "Invalid import ID format.",
    });
  }

  try {
    const result = await runLeadImportExecution(
      parsedParams.data.importId,
      req.user
    );

    const message =
      result.status === "PARTIALLY_COMPLETED"
        ? "Lead import partially completed."
        : "Lead import completed successfully.";

    return res.status(200).json({
      success: true,
      message,
      data: result,
    });
  } catch (error) {
    if (error.statusCode) {
      const payload = {
        success: false,
        message: error.message,
      };

      if (error.data) {
        payload.data = error.data;
      }

      return res.status(error.statusCode).json(payload);
    }

    console.error("Lead import execution error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to execute lead import.",
    });
  }
};

const importErrorReportQuerySchema = z.object({
  format: z
    .string()
    .trim()
    .transform((val) => val.toLowerCase())
    .pipe(
      z.enum(ERROR_REPORT_FORMATS, {
        message: `Unsupported format. Allowed formats: ${ERROR_REPORT_FORMATS.join(", ")}.`,
      })
    )
    .default("xlsx"),
});

export const getImportHistory = async (req, res) => {
  const parsedQuery = importHistoryQuerySchema.safeParse(req.query);

  if (!parsedQuery.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedQuery.error.issues[0]?.message || "Invalid query parameters.",
    });
  }

  try {
    const result = await fetchImportHistory(parsedQuery.data, req.user);

    return res.status(200).json({
      success: true,
      message: "Import history retrieved successfully.",
      data: result,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Lead import history error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve import history.",
    });
  }
};

export const getImportDetails = async (req, res) => {
  const parsedParams = importIdParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message || "Invalid import ID format.",
    });
  }

  try {
    const result = await fetchImportDetails(
      parsedParams.data.importId,
      req.user
    );

    return res.status(200).json({
      success: true,
      message: "Import details retrieved successfully.",
      data: result,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Lead import details error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve import details.",
    });
  }
};

export const getImportErrors = async (req, res) => {
  const parsedParams = importIdParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message || "Invalid import ID format.",
    });
  }

  const parsedQuery = importErrorsQuerySchema.safeParse(req.query);

  if (!parsedQuery.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedQuery.error.issues[0]?.message || "Invalid query parameters.",
    });
  }

  try {
    const result = await fetchImportErrors(
      parsedParams.data.importId,
      parsedQuery.data,
      req.user
    );

    return res.status(200).json({
      success: true,
      message: "Import errors retrieved successfully.",
      data: result,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Lead import errors retrieval error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve import errors.",
    });
  }
};

export const getImportStatistics = async (req, res) => {
  try {
    const result = await fetchImportStatistics(req.user);

    return res.status(200).json({
      success: true,
      message: "Import statistics retrieved successfully.",
      data: result,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Lead import statistics error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve import statistics.",
    });
  }
};

export const downloadImportErrorReport = async (req, res) => {
  const parsedParams = importIdParamSchema.safeParse(req.params);

  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message || "Invalid import ID format.",
    });
  }

  const parsedQuery = importErrorReportQuerySchema.safeParse(req.query);

  if (!parsedQuery.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedQuery.error.issues[0]?.message || "Invalid report format.",
    });
  }

  try {
    const report = await buildImportErrorReport(
      parsedParams.data.importId,
      parsedQuery.data.format,
      req.user
    );

    res.setHeader("Content-Type", report.contentType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${report.fileName}"`
    );
    res.setHeader("X-Content-Type-Options", "nosniff");

    return res.status(200).send(report.buffer);
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Lead import error report generation error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to generate import error report.",
    });
  }
};
