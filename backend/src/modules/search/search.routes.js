import express from "express";
import { authenticate } from "../../middleware/auth.middleware.js";
import { searchAll } from "./search.controller.js";

const router = express.Router();

router.use(authenticate);

router.get("/", searchAll);

export default router;
