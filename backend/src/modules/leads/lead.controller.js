
import { z } from "zod";

import {
  createLead,
  getAllLeads,
  getLeadById,
  updateLead,
  deleteLead,
} from "./lead.service.js";

import {
  assignLead,
  getAssignedLeads,
  getUnassignedLeads,
  getLeadActivities,
} from "./lead.service.js";

const leadSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().email().optional().or(z.literal("")),
  phone: z.string().trim().min(7).max(20),
  alternatePhone: z.string().trim().max(20).optional(),
  company: z.string().trim().max(150).optional(),
  designation: z.string().trim().max(100).optional(),
  source: z.enum([
    "WEBSITE",
    "FACEBOOK",
    "INSTAGRAM",
    "GOOGLE",
    "WHATSAPP",
    "PHONE_CALL",
    "REFERRAL",
    "WALK_IN",
    "OTHER",
  ]).optional(),
  status: z.enum([
    "NEW",
    "CONTACTED",
    "INTERESTED",
    "QUALIFIED",
    "CONVERTED",
    "LOST",
  ]).optional(),
  notes: z.string().max(2000).optional(),
});

const updateLeadSchema = leadSchema.partial();

export const create = async (req, res) => {
  try {
    const data = leadSchema.parse(req.body);
    const lead = await createLead(data, req.user);

    res.status(201).json({
      success: true,
      message: "Lead created successfully.",
      data: lead,
    });
  } catch (error) {
    res.status(error.name === "ZodError" ? 400 : 500).json({
      success: false,
      message: error.message,
    });
  }
};

const isoDateOrDateTimeSchema = z
  .string()
  .trim()
  .refine(
    (val) =>
      /^\d{4}-\d{2}-\d{2}$/.test(val) || !Number.isNaN(Date.parse(val)),
    "Must be a valid ISO date (YYYY-MM-DD) or datetime."
  );

const leadListQuerySchema = z.object({
  search: z.string().trim().max(150).optional(),
  fullName: z.string().trim().max(100).optional(),
  phone: z.string().trim().max(30).optional(),
  email: z.string().trim().max(150).optional(),
  company: z.string().trim().max(150).optional(),
  status: z
    .enum(["NEW", "CONTACTED", "INTERESTED", "QUALIFIED", "CONVERTED", "LOST"])
    .optional(),
  source: z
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
  assignedToId: z.string().uuid().optional(),
  teamId: z.string().uuid().optional(),
  createdFrom: isoDateOrDateTimeSchema.optional(),
  createdTo: isoDateOrDateTimeSchema.optional(),
  updatedFrom: isoDateOrDateTimeSchema.optional(),
  updatedTo: isoDateOrDateTimeSchema.optional(),
  sort: z
    .enum(["newest", "oldest", "recently_updated", "name_asc", "name_desc"])
    .optional(),
  sortBy: z.enum(["createdAt", "updatedAt", "fullName"]).optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

export const getAll = async (req, res) => {
  try {
    const parsedQuery = leadListQuerySchema.parse(req.query);
    const result = await getAllLeads(req.user, parsedQuery);

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    const status = error.name === "ZodError" ? 400 : error.statusCode || 500;
    res.status(status).json({
      success: false,
      message:
        error.name === "ZodError"
          ? error.issues[0]?.message || "Invalid lead filter parameters."
          : error.message,
    });
  }
};

export const getById = async (req, res) => {
  try {
    const lead = await getLeadById(req.params.id, req.user);

    if (!lead) {
      return res.status(404).json({
        success: false,
        message: "Lead not found.",
      });
    }

    res.status(200).json({
      success: true,
      data: lead,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const update = async (req, res) => {
  try {
    const data = updateLeadSchema.parse(req.body);

    if (Object.keys(data).length === 0) {
      return res.status(400).json({
        success: false,
        message: "Provide at least one field to update.",
      });
    }

    const lead = await updateLead(req.params.id, data, req.user);

    if (!lead) {
      return res.status(404).json({
        success: false,
        message: "Lead not found.",
      });
    }

    res.status(200).json({
      success: true,
      message: "Lead updated successfully.",
      data: lead,
    });
  } catch (error) {
    res.status(error.name === "ZodError" ? 400 : 500).json({
      success: false,
      message: error.message,
    });
  }
};

export const remove = async (req, res) => {
  try {
    const lead = await deleteLead(req.params.id, req.user);

    if (!lead) {
      return res.status(404).json({
        success: false,
        message: "Lead not found.",
      });
    }

    res.status(200).json({
      success: true,
      message: "Lead deleted successfully.",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


export const assign = async (req, res) => {
  try {
    const schema = z.object({
      employeeId: z.string().uuid(),
    });

    const { employeeId } = schema.parse(req.body);

    const lead = await assignLead(
      req.params.id,
      employeeId,
      req.user
    );

    res.status(200).json({
      success: true,
      message: "Lead assigned successfully.",
      data: lead,
    });
  } catch (error) {
    const status =
      error.name === "ZodError" ? 400 :
      error.message === "LEAD_NOT_FOUND" ? 404 :
      error.message === "EMPLOYEE_NOT_FOUND" ? 404 : 500;

    res.status(status).json({
      success: false,
      message:
        error.message === "LEAD_NOT_FOUND"
          ? "Lead not found."
          : error.message === "EMPLOYEE_NOT_FOUND"
          ? "Active employee not found in your organization."
          : error.message,
    });
  }
};

export const getAssigned = async (req, res) => {
  try {
    const employeeId = req.params.employeeId;

    const leads = await getAssignedLeads(req.user, employeeId);

    res.status(200).json({
      success: true,
      data: leads,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

const leadIdParamSchema = z.object({
  leadId: z.string().uuid("Invalid lead ID format."),
});

const leadActivitiesQuerySchema = z.object({
  type: z
    .enum([
      "ALL",
      "CALLS",
      "WHATSAPP",
      "FOLLOW_UPS",
      "LEAD_UPDATES",
      "ASSIGNMENTS",
    ])
    .optional()
    .default("ALL"),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  sortOrder: z.enum(["asc", "desc"]).optional().default("desc"),
});

export const getUnassigned = async (req, res) => {
  try {
    const leads = await getUnassignedLeads(req.user);

    res.status(200).json({
      success: true,
      data: leads,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getActivities = async (req, res) => {
  const parsedParams = leadIdParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message || "Invalid lead ID format.",
    });
  }

  const parsedQuery = leadActivitiesQuerySchema.safeParse(req.query);
  if (!parsedQuery.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedQuery.error.issues[0]?.message || "Invalid query parameters.",
    });
  }

  try {
    const result = await getLeadActivities(
      parsedParams.data.leadId,
      parsedQuery.data,
      req.user
    );

    return res.status(200).json({
      success: true,
      message: "Lead activity timeline retrieved successfully.",
      data: result,
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "Unable to retrieve lead activities.",
    });
  }
};
