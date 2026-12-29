import { z } from "zod";
import { getReportsOverview, exportReportCsv } from "./reports.service.js";

const isoDateOrDateTimeSchema = z
  .string()
  .trim()
  .refine(
    (val) =>
      /^\d{4}-\d{2}-\d{2}$/.test(val) || !Number.isNaN(Date.parse(val)),
    "Must be a valid ISO date (YYYY-MM-DD) or datetime."
  );

const reportQuerySchema = z.object({
  startDate: isoDateOrDateTimeSchema.optional(),
  endDate: isoDateOrDateTimeSchema.optional(),
  employeeId: z.string().uuid().optional(),
  teamId: z.string().uuid().optional(),
  leadSource: z
    .enum([
      "WEBSITE",
      "FACEBOOK",
      "INSTAGRAM",
      "GOOGLE",
      "WHATSAPP",
      "PHONE_CALL",
      "REFERRAL",
      "WALK_IN",
      "OTHER",
    ])
    .optional(),
  leadStatus: z
    .enum(["NEW", "CONTACTED", "INTERESTED", "QUALIFIED", "CONVERTED", "LOST"])
    .optional(),
});

const exportQuerySchema = reportQuerySchema.extend({
  type: z.enum(["leads", "calling", "followups", "employees"]),
});

const handleReportError = (res, error, fallback) => {
  const status = error.name === "ZodError" ? 400 : error.statusCode || 500;
  return res.status(status).json({
    success: false,
    message:
      error.name === "ZodError"
        ? error.issues[0]?.message || "Invalid report query parameters."
        : error.message || fallback,
  });
};

export const getOverview = async (req, res) => {
  try {
    const query = reportQuerySchema.parse(req.query);
    const data = await getReportsOverview(query, req.user);
    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleReportError(res, error, "Unable to generate reports overview.");
  }
};

export const exportCsv = async (req, res) => {
  try {
    const query = exportQuerySchema.parse(req.query);
    const csv = await exportReportCsv(query.type, query, req.user);

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${query.type}-report.csv"`
    );
    return res.status(200).send(csv);
  } catch (error) {
    return handleReportError(res, error, "Unable to export CSV report.");
  }
};
