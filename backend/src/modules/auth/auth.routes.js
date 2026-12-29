
import express from "express";

import {
  register,
  login,
  getCurrentUser,
} from "./auth.controller.js";

import { authenticate } from "../../middleware/auth.middleware.js";

const router = express.Router();

router.post("/register", register);
router.post("/login", login);

// Protected route
router.get("/me", authenticate, getCurrentUser);

export default router;
