import express from "express";
import { authenticate } from "../../middleware/auth.middleware.js";
import {
  getNotifications,
  getUnread,
  readOne,
  readAll,
  removeNotification,
  getPreferences,
  updatePreferences,
} from "./notifications.controller.js";

const router = express.Router();

router.use(authenticate);

router.get("/unread-count", getUnread);
router.get("/preferences", getPreferences);
router.patch("/preferences", updatePreferences);
router.patch("/read-all", readAll);
router.get("/", getNotifications);
router.patch("/:id/read", readOne);
router.delete("/:id", removeNotification);

export default router;
