import { z } from "zod";
import { listAuditLogs, getAuditLogById } from "./audit.service.js";

const uuidSchema = z.string().uuid("Invalid audit log ID format.");

const isoDateOrDateTimeSchema = z
  .string()
  .trim()
  .refine(
    (val) =>
      /^\d{4}-\d{2}-\d{2}$/.test(val) || !Number.isNaN(Date.parse(val)),
    "Must be a valid ISO date (YYYY-MM-DD) or datetime."
  );

const listAuditQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  startDate: isoDateOrDateTimeSchema.optional(),
  endDate: isoDateOrDateTimeSchema.optional(),
  actorUserId: z.string().uuid().optional(),
  module: z.string().trim().max(40).optional(),
  action: z.string().trim().max(80).optional(),
  entityType: z.string().trim().max(60).optional(),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

const handleError = (res, error, fallback) => {
  const status = error.name === "ZodError" ? 400 : error.statusCode || 500;
  return res.status(status).json({
    success: false,
    message:
      error.name === "ZodError"
        ? error.issues[0]?.message || "Invalid audit query."
        : error.message || fallback,
  });
};

export const getAll = async (req, res) => {
  try {
    const query = listAuditQuerySchema.parse(req.query);
    const data = await listAuditLogs(query, req.user);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Unable to retrieve audit logs.");
  }
};

export const getById = async (req, res) => {
  try {
    const id = uuidSchema.parse(req.params.id);
    const data = await getAuditLogById(id, req.user);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Unable to retrieve audit log entry.");
  }
};
