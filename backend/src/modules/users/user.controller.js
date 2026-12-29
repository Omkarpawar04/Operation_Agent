
import { z } from "zod";

import {
  createEmployee,
  getAllEmployees,
  getEmployeeById,
  updateEmployee,
  resetEmployeePassword,
} from "./user.service.js";

const createEmployeeSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().email(),
  password: z.string().min(8).max(72),
  phone: z.string().trim().max(20).optional(),
  roleId: z.string().uuid(),
});

const updateEmployeeSchema = z.object({
  fullName: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  roleId: z.string().uuid().optional(),
  status: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED"]).optional(),
}).strict();

export const create = async (req, res) => {
  try {
    const data = createEmployeeSchema.parse(req.body);
    const employee = await createEmployee(data, req.user);

    res.status(201).json({
      success: true,
      message: "Employee created successfully.",
      data: employee,
    });
  } catch (error) {
    const status =
      error.name === "ZodError" ? 400 :
      error.message === "EMAIL_ALREADY_EXISTS" ? 409 :
      error.message === "ROLE_NOT_FOUND" ? 404 : 500;

    res.status(status).json({
      success: false,
      message:
        error.message === "EMAIL_ALREADY_EXISTS"
          ? "An employee with this email already exists."
          : error.message === "ROLE_NOT_FOUND"
          ? "Role not found in your organization."
          : error.message,
    });
  }
};

export const getAll = async (req, res) => {
  try {
    const result = await getAllEmployees(req.user, req.query);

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
    const employee = await getEmployeeById(
      req.params.id,
      req.user
    );

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found.",
      });
    }

    res.status(200).json({
      success: true,
      data: employee,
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
    const data = updateEmployeeSchema.parse(req.body);

    if (Object.keys(data).length === 0) {
      return res.status(400).json({
        success: false,
        message: "Provide at least one field to update.",
      });
    }

    const employee = await updateEmployee(
      req.params.id,
      data,
      req.user
    );

    res.status(200).json({
      success: true,
      message: "Employee updated successfully.",
      data: employee,
    });
  } catch (error) {
    const status =
      error.name === "ZodError" ? 400 :
      error.message === "LAST_ADMIN_PROTECTED" ? 400 :
      error.message === "EMPLOYEE_NOT_FOUND" ? 404 :
      error.message === "ROLE_NOT_FOUND" ? 404 : 500;

    res.status(status).json({
      success: false,
      message:
        error.message === "LAST_ADMIN_PROTECTED"
          ? "Cannot deactivate or demote the last active organization administrator."
          : error.message,
    });
  }
};

export const resetPassword = async (req, res) => {
  try {
    const { newPassword } = z
      .object({
        newPassword: z
          .string()
          .min(8, "Password must be at least 8 characters.")
          .max(100),
      })
      .parse(req.body);

    const data = await resetEmployeePassword(
      req.params.id,
      newPassword,
      req.user
    );

    res.status(200).json({
      success: true,
      message: "Employee password reset successfully.",
      data,
    });
  } catch (error) {
    const status =
      error.name === "ZodError"
        ? 400
        : error.message === "EMPLOYEE_NOT_FOUND"
        ? 404
        : 500;

    res.status(status).json({
      success: false,
      message: error.message,
    });
  }
};
