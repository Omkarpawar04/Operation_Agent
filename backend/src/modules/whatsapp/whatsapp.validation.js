import { z } from "zod";
import {
  WHATSAPP_ACCOUNT_STATUSES,
  WHATSAPP_CONVERSATION_STATUSES,
  WHATSAPP_TEMPLATE_APPROVAL_STATUSES,
} from "./whatsapp.constants.js";

export const accountIdParamSchema = z.object({
  accountId: z.string().uuid("Invalid WhatsApp account ID format."),
});

export const conversationIdParamSchema = z.object({
  conversationId: z.string().uuid("Invalid conversation ID format."),
});

export const createWhatsAppAccountSchema = z
  .object({
    phoneNumber: z.string().trim().min(7).max(25),
    phoneNumberId: z.string().trim().min(3).max(100),
    businessAccountId: z.string().trim().min(3).max(100),
    displayName: z.string().trim().max(150).optional(),
    accessToken: z.string().trim().min(10).max(2048).optional(),
    webhookVerifyToken: z.string().trim().min(6).max(256).optional(),
    appSecretRef: z.string().trim().max(256).optional(),
    status: z.enum(WHATSAPP_ACCOUNT_STATUSES).optional(),
  })
  .strict();

export const updateWhatsAppAccountSchema = z
  .object({
    phoneNumber: z.string().trim().min(7).max(25).optional(),
    displayName: z.string().trim().max(150).nullable().optional(),
    accessToken: z.string().trim().min(10).max(2048).optional(),
    webhookVerifyToken: z.string().trim().min(6).max(256).optional(),
    appSecretRef: z.string().trim().max(256).nullable().optional(),
    status: z.enum(WHATSAPP_ACCOUNT_STATUSES).optional(),
  })
  .strict()
  .refine(
    (obj) => Object.keys(obj).length > 0,
    "Provide at least one field to update."
  );

export const conversationListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  scope: z.enum(["mine", "unassigned", "team", "all"]).optional(),
  teamId: z.string().uuid().optional(),
  status: z.enum(WHATSAPP_CONVERSATION_STATUSES).optional(),
  assignedToId: z.string().uuid().optional(),
  leadId: z.string().uuid().optional(),
  whatsappAccountId: z.string().uuid().optional(),
  unreadOnly: z.enum(["true", "false"]).optional(),
  search: z.string().trim().max(150).optional(),
});

export const assignConversationSchema = z
  .object({
    assignedToId: z.string().uuid().nullable(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const updateConversationStatusSchema = z
  .object({
    status: z.enum(WHATSAPP_CONVERSATION_STATUSES),
  })
  .strict();

export const messageListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const templateListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  whatsappAccountId: z.string().uuid().optional(),
  approvalStatus: z.enum(WHATSAPP_TEMPLATE_APPROVAL_STATUSES).optional(),
  search: z.string().trim().max(150).optional(),
});

export const createConversationSchema = z
  .object({
    leadId: z.string().uuid("A valid leadId is required."),
    whatsappAccountId: z.string().uuid().optional(),
    assignedToId: z.string().uuid().optional(),
  })
  .strict();

export const sendTextMessageSchema = z
  .object({
    type: z.literal("TEXT").default("TEXT"),
    content: z
      .string()
      .trim()
      .min(1, "Message content cannot be empty.")
      .max(4096, "Message content cannot exceed 4096 characters."),
    replyToMessageId: z.string().uuid().optional(),
    clientMessageId: z.string().trim().min(4).max(120).optional(),
  })
  .strict();

export const sendTemplateMessageSchema = z
  .object({
    templateId: z.string().uuid().optional(),
    templateName: z.string().trim().min(1).max(150).optional(),
    language: z.string().trim().min(2).max(20).optional(),
    parameters: z.array(z.string().trim().min(1).max(1000)).optional(),
    components: z.array(z.record(z.string(), z.any())).optional(),
    clientMessageId: z.string().trim().min(4).max(120).optional(),
  })
  .strict()
  .refine(
    (obj) => Boolean(obj.templateId || obj.templateName),
    "Provide either templateId or templateName."
  );
