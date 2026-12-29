import {
  accountIdParamSchema,
  conversationIdParamSchema,
  createWhatsAppAccountSchema,
  updateWhatsAppAccountSchema,
  conversationListQuerySchema,
  messageListQuerySchema,
  templateListQuerySchema,
  createConversationSchema,
  sendTextMessageSchema,
  sendTemplateMessageSchema,
  assignConversationSchema,
  updateConversationStatusSchema,
} from "./whatsapp.validation.js";
import {
  createWhatsAppAccount,
  listWhatsAppAccounts,
  getWhatsAppAccountById,
  updateWhatsAppAccount,
  deleteWhatsAppAccount,
  verifyWhatsAppAccountConnection,
  listConversations,
  getConversationById,
  createOrGetConversation,
  markConversationAsRead,
  assignConversation,
  getConversationAssignmentHistory,
  linkConversationToLead,
  updateConversationStatus,
  listConversationMessages,
  sendTextMessage,
  sendTemplateMessage,
  listWhatsAppTemplates,
  verifyMetaWebhookChallenge,
  recordIncomingWebhookEvent,
} from "./whatsapp.service.js";

const handleWhatsAppError = (res, error, label, fallbackMessage) => {
  if (error.statusCode) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
  }

  console.error(label, error.message);

  return res.status(500).json({
    success: false,
    message: fallbackMessage,
  });
};

export const createAccount = async (req, res) => {
  const parsed = createWhatsAppAccountSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || "Invalid account payload.",
    });
  }

  try {
    const account = await createWhatsAppAccount(parsed.data, req.user);
    return res.status(201).json({
      success: true,
      message: "WhatsApp Business account configured successfully.",
      data: account,
    });
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "Create WhatsApp account error:",
      "Unable to configure WhatsApp Business account."
    );
  }
};

export const getAccounts = async (req, res) => {
  try {
    const accounts = await listWhatsAppAccounts(req.user);
    return res.status(200).json({
      success: true,
      message: "WhatsApp Business accounts retrieved successfully.",
      data: accounts,
    });
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "List WhatsApp accounts error:",
      "Unable to retrieve WhatsApp Business accounts."
    );
  }
};

export const getAccountById = async (req, res) => {
  const parsedParams = accountIdParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message || "Invalid account ID format.",
    });
  }

  try {
    const account = await getWhatsAppAccountById(
      parsedParams.data.accountId,
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "WhatsApp Business account retrieved successfully.",
      data: account,
    });
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "Get WhatsApp account error:",
      "Unable to retrieve WhatsApp Business account."
    );
  }
};

export const updateAccount = async (req, res) => {
  const parsedParams = accountIdParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message || "Invalid account ID format.",
    });
  }

  const parsedBody = updateWhatsAppAccountSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({
      success: false,
      message: parsedBody.error.issues[0]?.message || "Invalid update payload.",
    });
  }

  try {
    const account = await updateWhatsAppAccount(
      parsedParams.data.accountId,
      parsedBody.data,
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "WhatsApp Business account updated successfully.",
      data: account,
    });
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "Update WhatsApp account error:",
      "Unable to update WhatsApp Business account."
    );
  }
};

export const removeAccount = async (req, res) => {
  const parsedParams = accountIdParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message || "Invalid account ID format.",
    });
  }

  try {
    const result = await deleteWhatsAppAccount(
      parsedParams.data.accountId,
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "WhatsApp Business account deleted successfully.",
      data: result,
    });
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "Delete WhatsApp account error:",
      "Unable to delete WhatsApp Business account."
    );
  }
};

export const verifyAccount = async (req, res) => {
  const parsedParams = accountIdParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message || "Invalid account ID format.",
    });
  }

  try {
    const result = await verifyWhatsAppAccountConnection(
      parsedParams.data.accountId,
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "WhatsApp Business account verified successfully.",
      data: result,
    });
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "Verify WhatsApp account error:",
      "Unable to verify WhatsApp Business account."
    );
  }
};

export const getConversations = async (req, res) => {
  const parsedQuery = conversationListQuerySchema.safeParse(req.query);
  if (!parsedQuery.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedQuery.error.issues[0]?.message || "Invalid query parameters.",
    });
  }

  try {
    const data = await listConversations(parsedQuery.data, req.user);
    return res.status(200).json({
      success: true,
      message: "WhatsApp conversations retrieved successfully.",
      data,
    });
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "List WhatsApp conversations error:",
      "Unable to retrieve WhatsApp conversations."
    );
  }
};

export const getConversation = async (req, res) => {
  const parsedParams = conversationIdParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message ||
        "Invalid conversation ID format.",
    });
  }

  try {
    const conversation = await getConversationById(
      parsedParams.data.conversationId,
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "WhatsApp conversation retrieved successfully.",
      data: conversation,
    });
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "Get WhatsApp conversation error:",
      "Unable to retrieve WhatsApp conversation."
    );
  }
};

export const getMessages = async (req, res) => {
  const parsedParams = conversationIdParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message ||
        "Invalid conversation ID format.",
    });
  }

  const parsedQuery = messageListQuerySchema.safeParse(req.query);
  if (!parsedQuery.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedQuery.error.issues[0]?.message || "Invalid query parameters.",
    });
  }

  try {
    const data = await listConversationMessages(
      parsedParams.data.conversationId,
      parsedQuery.data,
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "WhatsApp messages retrieved successfully.",
      data,
    });
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "List WhatsApp messages error:",
      "Unable to retrieve WhatsApp messages."
    );
  }
};

export const openConversation = async (req, res) => {
  const parsedBody = createConversationSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedBody.error.issues[0]?.message ||
        "Invalid conversation payload.",
    });
  }

  try {
    const conversation = await createOrGetConversation(
      parsedBody.data,
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "WhatsApp conversation ready.",
      data: conversation,
    });
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "Open WhatsApp conversation error:",
      "Unable to open WhatsApp conversation."
    );
  }
};

export const postTextMessage = async (req, res) => {
  const parsedParams = conversationIdParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message ||
        "Invalid conversation ID format.",
    });
  }

  const parsedBody = sendTextMessageSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedBody.error.issues[0]?.message || "Invalid message payload.",
    });
  }

  try {
    const message = await sendTextMessage(
      parsedParams.data.conversationId,
      parsedBody.data,
      req.user
    );
    return res.status(201).json({
      success: true,
      message: "WhatsApp message sent successfully.",
      data: message,
    });
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "Send WhatsApp text message error:",
      "Unable to send WhatsApp message."
    );
  }
};

export const postTemplateMessage = async (req, res) => {
  const parsedParams = conversationIdParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message ||
        "Invalid conversation ID format.",
    });
  }

  const parsedBody = sendTemplateMessageSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedBody.error.issues[0]?.message || "Invalid template payload.",
    });
  }

  try {
    const message = await sendTemplateMessage(
      parsedParams.data.conversationId,
      parsedBody.data,
      req.user
    );
    return res.status(201).json({
      success: true,
      message: "WhatsApp template message sent successfully.",
      data: message,
    });
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "Send WhatsApp template error:",
      "Unable to send WhatsApp template message."
    );
  }
};

export const getTemplates = async (req, res) => {
  const parsedQuery = templateListQuerySchema.safeParse(req.query);
  if (!parsedQuery.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedQuery.error.issues[0]?.message || "Invalid query parameters.",
    });
  }

  try {
    const data = await listWhatsAppTemplates(parsedQuery.data, req.user);
    return res.status(200).json({
      success: true,
      message: "WhatsApp templates retrieved successfully.",
      data,
    });
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "List WhatsApp templates error:",
      "Unable to retrieve WhatsApp templates."
    );
  }
};

export const verifyWebhook = async (req, res) => {
  try {
    const challenge = await verifyMetaWebhookChallenge(
      req.query["hub.mode"],
      req.query["hub.verify_token"],
      req.query["hub.challenge"]
    );
    return res.status(200).send(challenge);
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "Meta webhook verification error:",
      "Webhook verification failed."
    );
  }
};

export const receiveWebhook = async (req, res) => {
  try {
    const rawBody = req.rawBody || JSON.stringify(req.body || {});
    const result = await recordIncomingWebhookEvent(
      rawBody,
      req.body,
      req.headers["x-hub-signature-256"]
    );
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "Meta webhook receive error:",
      "Unable to process webhook event."
    );
  }
};

export const readConversation = async (req, res) => {
  const parsedParams = conversationIdParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message ||
        "Invalid conversation ID format.",
    });
  }

  try {
    const data = await markConversationAsRead(
      parsedParams.data.conversationId,
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "Conversation marked as read.",
      data,
    });
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "Mark conversation read error:",
      "Unable to mark conversation as read."
    );
  }
};

export const assignConversationHandler = async (req, res) => {
  const parsedParams = conversationIdParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message ||
        "Invalid conversation ID format.",
    });
  }

  const parsedBody = assignConversationSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedBody.error.issues[0]?.message || "Invalid assignment payload.",
    });
  }

  try {
    const data = await assignConversation(
      parsedParams.data.conversationId,
      parsedBody.data.assignedToId,
      parsedBody.data.note,
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "Conversation assigned successfully.",
      data,
    });
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "Assign conversation error:",
      "Unable to assign conversation."
    );
  }
};

export const getAssignmentHistory = async (req, res) => {
  const parsedParams = conversationIdParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message ||
        "Invalid conversation ID format.",
    });
  }

  try {
    const data = await getConversationAssignmentHistory(
      parsedParams.data.conversationId,
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "Conversation assignment history retrieved successfully.",
      data,
    });
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "Get conversation assignment history error:",
      "Unable to retrieve assignment history."
    );
  }
};

export const linkLeadToConversation = async (req, res) => {
  const parsedParams = conversationIdParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message ||
        "Invalid conversation ID format.",
    });
  }

  try {
    const data = await linkConversationToLead(
      parsedParams.data.conversationId,
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "Conversation linked to matching lead.",
      data,
    });
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "Link conversation to lead error:",
      "Unable to link conversation to lead."
    );
  }
};

export const changeConversationStatus = async (req, res) => {
  const parsedParams = conversationIdParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    return res.status(400).json({
      success: false,
      message:
        parsedParams.error.issues[0]?.message ||
        "Invalid conversation ID format.",
    });
  }

  const parsedBody = updateConversationStatusSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({
      success: false,
      message: parsedBody.error.issues[0]?.message || "Invalid status payload.",
    });
  }

  try {
    const data = await updateConversationStatus(
      parsedParams.data.conversationId,
      parsedBody.data.status,
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "Conversation status updated successfully.",
      data,
    });
  } catch (error) {
    return handleWhatsAppError(
      res,
      error,
      "Update conversation status error:",
      "Unable to update conversation status."
    );
  }
};
