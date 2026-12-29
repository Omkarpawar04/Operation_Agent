
import { z } from "zod";
import {
  registerOrganization,
  loginUser,
} from "./auth.service.js";
import { extractRequestContext } from "../audit/audit.service.js";

const registerSchema = z.object({
  organizationName: z.string().trim().min(2).max(100),
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().email(),
  password: z.string().min(8).max(72),
});

const loginSchema = z.object({
  organizationSlug: z.string().trim().min(1),
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export const register = async (req, res) => {
  try {
    const data = registerSchema.parse(req.body);

    const result = await registerOrganization(data);

    res.status(201).json({
      success: true,
      message: "Organization registered successfully.",
      data: result,
    });
  } catch (error) {
    res.status(error.name === "ZodError" ? 400 : 409).json({
      success: false,
      message: error.message,
    });
  }
};

export const login = async (req, res) => {
  try {
    const data = loginSchema.parse(req.body);

    const result = await loginUser(data, extractRequestContext(req));

    res.status(200).json({
      success: true,
      message: "Login successful.",
      data: result,
    });
  } catch (error) {
    const status = error.name === "ZodError" ? 400 : 401;

    res.status(status).json({
      success: false,
      message: error.message,
    });
  }
};



export const getCurrentUser = (req, res) => {
  res.status(200).json({
    success: true,
    message: "User profile retrieved successfully.",
    data: {
      user: req.user,
    },
  });
};
