import express from "express";

import { authenticate } from "../../middleware/auth.middleware.js";
import { requirePermission } from "../../middleware/permission.middleware.js";
import {
  createAccount,
  getAccounts,
  getAccountById,
  updateAccount,
  removeAccount,
  verifyAccount,
  getConversations,
  getConversation,
  openConversation,
  getMessages,
  postTextMessage,
  postTemplateMessage,
  readConversation,
  assignConversationHandler,
  getAssignmentHistory,
  linkLeadToConversation,
  changeConversationStatus,
  getTemplates,
  verifyWebhook,
  receiveWebhook,
} from "./whatsapp.controller.js";

const router = express.Router();

// Public Meta webhook endpoints (guarded by verify token & HMAC-SHA256 signature)
router.get("/webhook", verifyWebhook);
router.post("/webhook", receiveWebhook);

// Protected CRM APIs
router.use(authenticate);

// WhatsApp Business account configuration
router.post(
  "/accounts",
  requirePermission("whatsapp.manage"),
  createAccount
);
router.get(
  "/accounts",
  requirePermission("whatsapp.view"),
  getAccounts
);
router.get(
  "/accounts/:accountId",
  requirePermission("whatsapp.view"),
  getAccountById
);
router.patch(
  "/accounts/:accountId",
  requirePermission("whatsapp.manage"),
  updateAccount
);
router.delete(
  "/accounts/:accountId",
  requirePermission("whatsapp.manage"),
  removeAccount
);
router.post(
  "/accounts/:accountId/verify",
  requirePermission("whatsapp.manage"),
  verifyAccount
);

// Conversations & messages
router.post(
  "/conversations",
  requirePermission("whatsapp.send"),
  openConversation
);
router.get(
  "/conversations",
  requirePermission("whatsapp.view"),
  getConversations
);
router.get(
  "/conversations/:conversationId",
  requirePermission("whatsapp.view"),
  getConversation
);
router.get(
  "/conversations/:conversationId/messages",
  requirePermission("whatsapp.view"),
  getMessages
);
router.post(
  "/conversations/:conversationId/messages",
  requirePermission("whatsapp.send"),
  postTextMessage
);
router.post(
  "/conversations/:conversationId/template",
  requirePermission("whatsapp.send"),
  postTemplateMessage
);
router.post(
  "/conversations/:conversationId/read",
  requirePermission("whatsapp.view"),
  readConversation
);
router.patch(
  "/conversations/:conversationId/assign",
  requirePermission("whatsapp.conversations.assign"),
  assignConversationHandler
);
router.get(
  "/conversations/:conversationId/assignments",
  requirePermission("whatsapp.view"),
  getAssignmentHistory
);
router.post(
  "/conversations/:conversationId/link-lead",
  requirePermission("whatsapp.conversations.assign"),
  linkLeadToConversation
);
router.patch(
  "/conversations/:conversationId/status",
  requirePermission("whatsapp.send"),
  changeConversationStatus
);

// Templates
router.get(
  "/templates",
  requirePermission("whatsapp.view"),
  getTemplates
);

export default router;
