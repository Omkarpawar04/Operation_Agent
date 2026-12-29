
import { z } from "zod";

import {
  createFollowUp,
  getFollowUps,
  getFollowUpById,
  updateFollowUp,
  completeFollowUp,
  cancelFollowUp,
  getOverdueFollowUps,
} from "./followup.service.js";

const createSchema = z.object({
  leadId: z.string().uuid(),
  assignedToId: z.string().uuid(),
  type: z.enum(["CALL", "WHATSAPP", "EMAIL", "MEETING", "TASK"]),
  title: z.string().trim().min(2).max(150),
  description: z.string().max(2000).optional(),
  dueAt: z.string().datetime(),
});

export const create = async (req, res) => {
  try {
    const data = createSchema.parse(req.body);
    const followUp = await createFollowUp(data, req.user);

    res.status(201).json({
      success: true,
      message: "Follow-up scheduled successfully.",
      data: followUp,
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
          ? "Lead not found in your organization."
          : error.message === "EMPLOYEE_NOT_FOUND"
          ? "Active employee not found in your organization."
          : error.message,
    });
  }
};

export const getAll = async (req, res) => {
  try {
    const result = await getFollowUps(req.user, req.query);

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getById = async (req, res) => {
  try {
    const followUp = await getFollowUpById(req.params.id, req.user);

    if (!followUp) {
      return res.status(404).json({
        success: false,
        message: "Follow-up not found.",
      });
    }

    res.status(200).json({
      success: true,
      data: followUp,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const complete = async (req, res) => {
  try {
    const schema = z.object({
      outcome: z.string().trim().max(2000).optional(),
    });

    const data = schema.parse(req.body);
    const followUp = await completeFollowUp(
      req.params.id,
      data,
      req.user
    );

    res.status(200).json({
      success: true,
      message: "Follow-up completed successfully.",
      data: followUp,
    });
  } catch (error) {
    const status =
      error.name === "ZodError" ? 400 :
      error.message === "FOLLOWUP_NOT_FOUND" ? 404 :
      error.message === "FOLLOWUP_NOT_PENDING" ? 409 : 500;

    res.status(status).json({
      success: false,
      message: error.message,
    });
  }
};

export const cancel = async (req, res) => {
  try {
    const followUp = await cancelFollowUp(req.params.id, req.user);

    res.status(200).json({
      success: true,
      message: "Follow-up cancelled successfully.",
      data: followUp,
    });
  } catch (error) {
    const status =
      error.message === "FOLLOWUP_NOT_FOUND" ? 404 :
      error.message === "FOLLOWUP_NOT_PENDING" ? 409 : 500;

    res.status(status).json({
      success: false,
      message: error.message,
    });
  }
};

export const update = async (req, res) => {
  try {
    const schema = z.object({
      type: z.enum(["CALL", "WHATSAPP", "EMAIL", "MEETING", "TASK"]).optional(),
      title: z.string().trim().min(2).max(150).optional(),
      description: z.string().trim().max(2000).optional().nullable(),
      dueAt: z.string().datetime().optional(),
    });

    const data = schema.parse(req.body);
    const followUp = await updateFollowUp(req.params.id, data, req.user);

    res.status(200).json({
      success: true,
      message: "Follow-up updated successfully.",
      data: followUp,
    });
  } catch (error) {
    const status =
      error.name === "ZodError" ? 400 :
      error.message === "FOLLOWUP_NOT_FOUND" ? 404 :
      error.message === "FOLLOWUP_NOT_PENDING" ? 409 : 500;

    res.status(status).json({
      success: false,
      message: error.message,
    });
  }
};

export const getOverdue = async (req, res) => {
  try {
    const followUps = await getOverdueFollowUps(req.user);

    res.status(200).json({
      success: true,
      data: followUps,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};
