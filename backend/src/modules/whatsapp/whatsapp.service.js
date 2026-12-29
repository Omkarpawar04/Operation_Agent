import crypto from "crypto";
import prisma from "../../config/database.js";
import { normalizePhone } from "../lead-import/leadImport.service.js";
import { metaWhatsAppProvider } from "./providers/metaWhatsapp.provider.js";
import { processVerifiedMetaWebhook } from "./whatsappWebhook.service.js";

const createWhatsAppError = (
  message,
  statusCode = 400,
  code = "BAD_REQUEST"
) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
};

/**
 * Encrypts sensitive provider credentials using AES-256-GCM when
 * WHATSAPP_TOKEN_ENCRYPTION_KEY is configured, or falls back to
 * explicit secret-reference validation without storing plain text in logs.
 */
const getEncryptionKey = () => {
  const rawKey = String(process.env.WHATSAPP_TOKEN_ENCRYPTION_KEY || "").trim();
  if (!rawKey || rawKey.length < 16) {
    throw createWhatsAppError(
      "WHATSAPP_TOKEN_ENCRYPTION_KEY must be configured (at least 16 characters).",
      500,
      "ENCRYPTION_NOT_CONFIGURED"
    );
  }
  return crypto.createHash("sha256").update(rawKey).digest();
};

export const encryptCredential = (plainText) => {
  if (!plainText) return null;
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(String(plainText), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
};

export const decryptCredential = (encryptedPayload) => {
  if (!encryptedPayload) return null;
  const parts = String(encryptedPayload).split(":");
  if (parts.length !== 3) {
    throw createWhatsAppError(
      "Stored WhatsApp credential format is invalid.",
      500,
      "INVALID_ENCRYPTED_CREDENTIAL"
    );
  }

  try {
    const key = getEncryptionKey();
    const iv = Buffer.from(parts[0], "hex");
    const tag = Buffer.from(parts[1], "hex");
    const encrypted = Buffer.from(parts[2], "hex");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]).toString("utf8");
  } catch (err) {
    if (err.statusCode) throw err;
    throw createWhatsAppError(
      "Unable to decrypt stored WhatsApp credential. Check encryption key configuration.",
      500,
      "DECRYPTION_FAILED"
    );
  }
};

export const hashVerifyToken = (plainToken) => {
  if (!plainToken) return null;
  return crypto.createHash("sha256").update(String(plainToken)).digest("hex");
};

const ACCOUNT_SAFE_SELECT = {
  id: true,
  organizationId: true,
  phoneNumber: true,
  phoneNumberId: true,
  businessAccountId: true,
  displayName: true,
  status: true,
  lastVerifiedAt: true,
  verificationError: true,
  accessTokenEncrypted: true,
  webhookVerifyTokenHash: true,
  createdAt: true,
  updatedAt: true,
  webhookEvents: {
    take: 1,
    orderBy: { receivedAt: "desc" },
    select: { receivedAt: true },
  },
};

const serializeSafeAccount = (account) => {
  const {
    accessTokenEncrypted,
    webhookVerifyTokenHash,
    webhookEvents,
    ...safeFields
  } = account;

  return {
    ...safeFields,
    hasAccessToken: Boolean(accessTokenEncrypted),
    hasWebhookVerifyToken: Boolean(webhookVerifyTokenHash),
    lastWebhookAt: webhookEvents?.[0]?.receivedAt ?? null,
  };
};

const canViewAllOrgConversations = (user) => {
  return ["ADMIN", "MANAGER"].includes(user?.role);
};

const canManageTeamInbox = (user) => {
  return (
    ["ADMIN", "MANAGER", "TEAM_LEADER"].includes(user?.role) ||
    user?.permissions?.includes("whatsapp.conversations.assign")
  );
};

const resolveTeamMemberIdsForUser = async (user, teamId) => {
  if (teamId) {
    const team = await prisma.team.findFirst({
      where: { id: teamId, organizationId: user.organizationId },
      select: {
        id: true,
        members: { select: { userId: true, role: true } },
      },
    });
    if (!team) {
      throw createWhatsAppError("Team not found.", 404, "TEAM_NOT_FOUND");
    }
    if (!canViewAllOrgConversations(user)) {
      const isLeader = team.members.some(
        (m) => m.userId === user.id && m.role === "LEADER"
      );
      if (!isLeader) {
        throw createWhatsAppError(
          "You are not authorized to view this team's conversations.",
          403,
          "FORBIDDEN_TEAM_SCOPE"
        );
      }
    }
    return team.members.map((m) => m.userId);
  }

  if (canViewAllOrgConversations(user)) {
    return null; // All org conversations
  }

  const leaderTeams = await prisma.teamMember.findMany({
    where: {
      organizationId: user.organizationId,
      userId: user.id,
      role: "LEADER",
    },
    select: { teamId: true },
  });

  if (leaderTeams.length === 0) {
    return [user.id];
  }

  const members = await prisma.teamMember.findMany({
    where: {
      organizationId: user.organizationId,
      teamId: { in: leaderTeams.map((t) => t.teamId) },
    },
    select: { userId: true },
  });

  return Array.from(new Set([user.id, ...members.map((m) => m.userId)]));
};

export const createWhatsAppAccount = async (data, user) => {
  if (!user?.organizationId) {
    throw createWhatsAppError("Authenticated organization is required.", 401);
  }

  const normalizedPhone = normalizePhone(data.phoneNumber);
  if (!normalizedPhone.valid) {
    throw createWhatsAppError(
      normalizedPhone.error || "Invalid WhatsApp phone number.",
      400,
      "INVALID_PHONE"
    );
  }

  const existing = await prisma.whatsAppAccount.findUnique({
    where: { phoneNumberId: data.phoneNumberId },
    select: { id: true },
  });

  if (existing) {
    throw createWhatsAppError(
      "A WhatsApp Business account with this phoneNumberId is already registered.",
      409,
      "DUPLICATE_PHONE_NUMBER_ID"
    );
  }

  const created = await prisma.whatsAppAccount.create({
    data: {
      organizationId: user.organizationId,
      phoneNumber: normalizedPhone.normalized,
      phoneNumberId: data.phoneNumberId,
      businessAccountId: data.businessAccountId,
      displayName: data.displayName || null,
      accessTokenEncrypted: data.accessToken
        ? encryptCredential(data.accessToken)
        : null,
      webhookVerifyTokenHash: data.webhookVerifyToken
        ? hashVerifyToken(data.webhookVerifyToken)
        : null,
      appSecretRef: data.appSecretRef || null,
      status: data.status || "PENDING_VERIFICATION",
    },
    select: ACCOUNT_SAFE_SELECT,
  });

  return serializeSafeAccount(created);
};

export const listWhatsAppAccounts = async (user) => {
  if (!user?.organizationId) {
    throw createWhatsAppError("Authenticated organization is required.", 401);
  }

  const accounts = await prisma.whatsAppAccount.findMany({
    where: { organizationId: user.organizationId },
    orderBy: { createdAt: "desc" },
    select: ACCOUNT_SAFE_SELECT,
  });

  return accounts.map(serializeSafeAccount);
};

export const getWhatsAppAccountById = async (accountId, user) => {
  if (!user?.organizationId) {
    throw createWhatsAppError("Authenticated organization is required.", 401);
  }

  const account = await prisma.whatsAppAccount.findFirst({
    where: {
      id: accountId,
      organizationId: user.organizationId,
    },
    select: ACCOUNT_SAFE_SELECT,
  });

  if (!account) {
    throw createWhatsAppError(
      "WhatsApp account not found.",
      404,
      "ACCOUNT_NOT_FOUND"
    );
  }

  return serializeSafeAccount(account);
};

export const updateWhatsAppAccount = async (accountId, data, user) => {
  if (!user?.organizationId) {
    throw createWhatsAppError("Authenticated organization is required.", 401);
  }

  const existing = await prisma.whatsAppAccount.findFirst({
    where: {
      id: accountId,
      organizationId: user.organizationId,
    },
    select: { id: true },
  });

  if (!existing) {
    throw createWhatsAppError(
      "WhatsApp account not found.",
      404,
      "ACCOUNT_NOT_FOUND"
    );
  }

  const updateData = {};
  if (data.phoneNumber !== undefined) {
    const normalizedPhone = normalizePhone(data.phoneNumber);
    if (!normalizedPhone.valid) {
      throw createWhatsAppError(
        normalizedPhone.error || "Invalid WhatsApp phone number.",
        400,
        "INVALID_PHONE"
      );
    }
    updateData.phoneNumber = normalizedPhone.normalized;
  }
  if (data.displayName !== undefined) {
    updateData.displayName = data.displayName || null;
  }
  if (data.accessToken !== undefined) {
    updateData.accessTokenEncrypted = encryptCredential(data.accessToken);
  }
  if (data.webhookVerifyToken !== undefined) {
    updateData.webhookVerifyTokenHash = hashVerifyToken(data.webhookVerifyToken);
  }
  if (data.appSecretRef !== undefined) {
    updateData.appSecretRef = data.appSecretRef || null;
  }
  if (data.status !== undefined) {
    updateData.status = data.status;
  }

  const updated = await prisma.whatsAppAccount.update({
    where: { id: existing.id },
    data: updateData,
    select: ACCOUNT_SAFE_SELECT,
  });

  return serializeSafeAccount(updated);
};

export const deleteWhatsAppAccount = async (accountId, user) => {
  if (!user?.organizationId) {
    throw createWhatsAppError("Authenticated organization is required.", 401);
  }

  const existing = await prisma.whatsAppAccount.findFirst({
    where: {
      id: accountId,
      organizationId: user.organizationId,
    },
    select: { id: true },
  });

  if (!existing) {
    throw createWhatsAppError(
      "WhatsApp account not found.",
      404,
      "ACCOUNT_NOT_FOUND"
    );
  }

  const activeConversations = await prisma.whatsAppConversation.count({
    where: {
      organizationId: user.organizationId,
      whatsappAccountId: existing.id,
      status: { in: ["OPEN", "PENDING"] },
    },
  });

  if (activeConversations > 0) {
    throw createWhatsAppError(
      "Cannot delete WhatsApp account while active conversations exist. Disconnect the account or close active conversations first.",
      409,
      "ACTIVE_CONVERSATIONS_EXIST"
    );
  }

  await prisma.whatsAppAccount.delete({
    where: { id: existing.id },
  });

  return { id: existing.id, deleted: true };
};

export const verifyWhatsAppAccountConnection = async (accountId, user) => {
  if (!user?.organizationId) {
    throw createWhatsAppError("Authenticated organization is required.", 401);
  }

  const account = await prisma.whatsAppAccount.findFirst({
    where: {
      id: accountId,
      organizationId: user.organizationId,
    },
    select: {
      id: true,
      phoneNumberId: true,
      businessAccountId: true,
      displayName: true,
      accessTokenEncrypted: true,
    },
  });

  if (!account) {
    throw createWhatsAppError(
      "WhatsApp account not found.",
      404,
      "ACCOUNT_NOT_FOUND"
    );
  }

  if (!account.accessTokenEncrypted) {
    throw createWhatsAppError(
      "Configure a Meta access token before verifying this account.",
      400,
      "ACCESS_TOKEN_REQUIRED"
    );
  }

  const accessToken = decryptCredential(account.accessTokenEncrypted);

  try {
    const verification = await metaWhatsAppProvider.verifyAccountConnection({
      phoneNumberId: account.phoneNumberId,
      businessAccountId: account.businessAccountId,
      accessToken,
    });

    const updated = await prisma.whatsAppAccount.update({
      where: { id: account.id },
      data: {
        status: "ACTIVE",
        lastVerifiedAt: new Date(),
        verificationError: null,
        displayName: account.displayName || verification.verifiedName || null,
      },
      select: ACCOUNT_SAFE_SELECT,
    });

    return {
      account: serializeSafeAccount(updated),
      verification,
    };
  } catch (error) {
    // Never mark an account ACTIVE when verification fails
    await prisma.whatsAppAccount
      .update({
        where: { id: account.id },
        data: {
          status: "DISCONNECTED",
          verificationError: error.message || "Verification failed.",
        },
      })
      .catch(() => {});

    throw error;
  }
};

export const listConversations = async (query, user) => {
  if (!user?.id || !user?.organizationId) {
    throw createWhatsAppError("Authenticated organization is required.", 401);
  }

  const {
    page = 1,
    limit = 20,
    scope,
    teamId,
    status,
    assignedToId,
    leadId,
    whatsappAccountId,
    unreadOnly,
    search,
  } = query;

  const where = {
    organizationId: user.organizationId,
  };

  const effectiveScope =
    scope ||
    (canViewAllOrgConversations(user)
      ? "all"
      : canManageTeamInbox(user)
      ? "team"
      : "mine");

  if (effectiveScope === "mine") {
    where.assignedToId = user.id;
  } else if (effectiveScope === "unassigned") {
    if (!canManageTeamInbox(user)) {
      throw createWhatsAppError(
        "You are not authorized to view unassigned conversations.",
        403,
        "FORBIDDEN_INBOX_SCOPE"
      );
    }
    where.assignedToId = null;
  } else if (effectiveScope === "team") {
    if (!canManageTeamInbox(user)) {
      throw createWhatsAppError(
        "You are not authorized to view team conversations.",
        403,
        "FORBIDDEN_INBOX_SCOPE"
      );
    }
    const memberIds = await resolveTeamMemberIdsForUser(user, teamId);
    if (memberIds !== null) {
      where.assignedToId = assignedToId
        ? memberIds.includes(assignedToId)
          ? assignedToId
          : "__none__"
        : { in: memberIds };
    } else if (assignedToId) {
      where.assignedToId = assignedToId;
    }
  } else {
    // "all"
    if (canViewAllOrgConversations(user)) {
      if (assignedToId) where.assignedToId = assignedToId;
    } else if (canManageTeamInbox(user)) {
      const memberIds = await resolveTeamMemberIdsForUser(user, teamId);
      where.OR = [
        { assignedToId: null },
        { assignedToId: { in: memberIds || [user.id] } },
      ];
    } else {
      where.assignedToId = user.id;
    }
  }

  if (status) where.status = status;
  if (leadId) where.leadId = leadId;
  if (whatsappAccountId) where.whatsappAccountId = whatsappAccountId;
  if (unreadOnly === "true") where.unreadCount = { gt: 0 };

  if (search) {
    const searchCond = {
      OR: [
        { lastMessagePreview: { contains: search, mode: "insensitive" } },
        { contactPhone: { contains: search } },
        { contactName: { contains: search, mode: "insensitive" } },
        { lead: { fullName: { contains: search, mode: "insensitive" } } },
        { lead: { phone: { contains: search } } },
      ],
    };
    if (where.OR) {
      where.AND = [{ OR: where.OR }, searchCond];
      delete where.OR;
    } else {
      where.OR = searchCond.OR;
    }
  }

  const skip = (page - 1) * limit;

  const [conversations, totalRecords] = await prisma.$transaction([
    prisma.whatsAppConversation.findMany({
      where,
      skip,
      take: limit,
      orderBy: [{ lastMessageAt: "desc" }, { createdAt: "desc" }],
      include: {
        lead: {
          select: { id: true, fullName: true, phone: true, company: true },
        },
        assignedTo: {
          select: { id: true, fullName: true, email: true },
        },
        whatsappAccount: {
          select: {
            id: true,
            phoneNumber: true,
            displayName: true,
            status: true,
          },
        },
      },
    }),
    prisma.whatsAppConversation.count({ where }),
  ]);

  return {
    conversations,
    pagination: {
      page,
      limit,
      totalRecords,
      totalPages: Math.ceil(totalRecords / limit),
    },
  };
};

export const getConversationById = async (conversationId, user) => {
  if (!user?.id || !user?.organizationId) {
    throw createWhatsAppError("Authenticated organization is required.", 401);
  }

  const where = {
    id: conversationId,
    organizationId: user.organizationId,
  };

  if (!canViewAllOrgConversations(user)) {
    if (canManageTeamInbox(user)) {
      const memberIds = await resolveTeamMemberIdsForUser(user, null);
      where.OR = [
        { assignedToId: null },
        { assignedToId: { in: memberIds || [user.id] } },
      ];
    } else {
      where.assignedToId = user.id;
    }
  }

  const conversation = await prisma.whatsAppConversation.findFirst({
    where,
    include: {
      lead: {
        select: { id: true, fullName: true, phone: true, company: true },
      },
      assignedTo: {
        select: { id: true, fullName: true, email: true },
      },
      whatsappAccount: {
        select: {
          id: true,
          phoneNumber: true,
          displayName: true,
          status: true,
        },
      },
    },
  });

  if (!conversation) {
    throw createWhatsAppError(
      "WhatsApp conversation not found.",
      404,
      "CONVERSATION_NOT_FOUND"
    );
  }

  return conversation;
};

export const listConversationMessages = async (conversationId, query, user) => {
  await getConversationById(conversationId, user);

  const { page = 1, limit = 30 } = query;
  const skip = (page - 1) * limit;

  const where = {
    conversationId,
    organizationId: user.organizationId,
  };

  const [messages, totalRecords] = await prisma.$transaction([
    prisma.whatsAppMessage.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "asc" },
      include: {
        sender: {
          select: { id: true, fullName: true, email: true },
        },
        media: {
          select: {
            id: true,
            originalFileName: true,
            mimeType: true,
            fileSize: true,
            mediaType: true,
            providerMediaId: true,
          },
        },
      },
    }),
    prisma.whatsAppMessage.count({ where }),
  ]);

  return {
    conversationId,
    messages,
    pagination: {
      page,
      limit,
      totalRecords,
      totalPages: Math.ceil(totalRecords / limit),
    },
  };
};

const CUSTOMER_SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

const CONVERSATION_INCLUDE = {
  lead: {
    select: {
      id: true,
      fullName: true,
      phone: true,
      email: true,
      company: true,
      designation: true,
      source: true,
      status: true,
      notes: true,
    },
  },
  assignedTo: {
    select: { id: true, fullName: true, email: true },
  },
  whatsappAccount: {
    select: {
      id: true,
      phoneNumber: true,
      displayName: true,
      status: true,
    },
  },
};

const MESSAGE_INCLUDE = {
  sender: {
    select: { id: true, fullName: true, email: true },
  },
  media: {
    select: {
      id: true,
      originalFileName: true,
      mimeType: true,
      fileSize: true,
      mediaType: true,
      providerMediaId: true,
    },
  },
};

const buildMessagePreview = (text) => {
  const clean = String(text || "").trim().replace(/\s+/g, " ");
  if (clean.length <= 120) return clean;
  return `${clean.slice(0, 117)}...`;
};

export const createOrGetConversation = async (data, user) => {
  if (!user?.id || !user?.organizationId) {
    throw createWhatsAppError("Authenticated organization is required.", 401);
  }

  const lead = await prisma.lead.findFirst({
    where: {
      id: data.leadId,
      organizationId: user.organizationId,
    },
    select: {
      id: true,
      fullName: true,
      phone: true,
      assignedToId: true,
    },
  });

  if (!lead) {
    throw createWhatsAppError(
      "Lead not found in your organization.",
      404,
      "LEAD_NOT_FOUND"
    );
  }

  let account;
  if (data.whatsappAccountId) {
    account = await prisma.whatsAppAccount.findFirst({
      where: {
        id: data.whatsappAccountId,
        organizationId: user.organizationId,
      },
      select: { id: true, status: true },
    });
  } else {
    account = await prisma.whatsAppAccount.findFirst({
      where: {
        organizationId: user.organizationId,
        status: "ACTIVE",
      },
      orderBy: { createdAt: "asc" },
      select: { id: true, status: true },
    });
  }

  if (!account) {
    throw createWhatsAppError(
      "No connected WhatsApp Business account found for this organization.",
      404,
      "WHATSAPP_ACCOUNT_NOT_FOUND"
    );
  }

  const existing = await prisma.whatsAppConversation.findUnique({
    where: {
      organizationId_whatsappAccountId_leadId: {
        organizationId: user.organizationId,
        whatsappAccountId: account.id,
        leadId: lead.id,
      },
    },
    include: CONVERSATION_INCLUDE,
  });

  if (existing) {
    if (
      !canViewAllOrgConversations(user) &&
      existing.assignedToId &&
      existing.assignedToId !== user.id
    ) {
      throw createWhatsAppError(
        "This WhatsApp conversation is assigned to another employee.",
        403,
        "CONVERSATION_ASSIGNED_TO_OTHER"
      );
    }
    return existing;
  }

  let assignedToId = user.id;
  if (data.assignedToId && canViewAllOrgConversations(user)) {
    const assignee = await prisma.user.findFirst({
      where: {
        id: data.assignedToId,
        organizationId: user.organizationId,
        status: "ACTIVE",
      },
      select: { id: true },
    });
    if (!assignee) {
      throw createWhatsAppError(
        "Assigned employee not found in your organization.",
        404,
        "ASSIGNEE_NOT_FOUND"
      );
    }
    assignedToId = assignee.id;
  }

  return prisma.whatsAppConversation.create({
    data: {
      organizationId: user.organizationId,
      whatsappAccountId: account.id,
      leadId: lead.id,
      assignedToId,
      status: "OPEN",
    },
    include: CONVERSATION_INCLUDE,
  });
};

const prepareOutboundContext = async (conversationId, clientMessageId, user) => {
  const conversation = await getConversationById(conversationId, user);

  if (conversation.optInStatus === "OPTED_OUT") {
    throw createWhatsAppError(
      "This lead has opted out of WhatsApp messages.",
      403,
      "RECIPIENT_OPTED_OUT"
    );
  }

  const account = await prisma.whatsAppAccount.findFirst({
    where: {
      id: conversation.whatsappAccountId,
      organizationId: user.organizationId,
    },
    select: {
      id: true,
      phoneNumberId: true,
      status: true,
      accessTokenEncrypted: true,
    },
  });

  if (!account || account.status !== "ACTIVE" || !account.accessTokenEncrypted) {
    throw createWhatsAppError(
      "The WhatsApp Business account is not connected or verified.",
      400,
      "WHATSAPP_ACCOUNT_NOT_CONNECTED"
    );
  }

  const phoneCheck = normalizePhone(conversation.lead?.phone);
  if (!phoneCheck.valid) {
    throw createWhatsAppError(
      phoneCheck.error || "Lead does not have a valid WhatsApp phone number.",
      400,
      "INVALID_RECIPIENT_PHONE"
    );
  }

  if (clientMessageId) {
    const existingByClientKey = await prisma.whatsAppMessage.findFirst({
      where: {
        organizationId: user.organizationId,
        conversationId: conversation.id,
        clientMessageId,
      },
      orderBy: { createdAt: "desc" },
      include: MESSAGE_INCLUDE,
    });

    if (existingByClientKey && existingByClientKey.status !== "FAILED") {
      return {
        idempotentReplay: existingByClientKey,
      };
    }

    return {
      conversation,
      account,
      recipientPhone: phoneCheck.normalized,
      retryFailedMessageId:
        existingByClientKey?.status === "FAILED" ? existingByClientKey.id : null,
    };
  }

  return {
    conversation,
    account,
    recipientPhone: phoneCheck.normalized,
    retryFailedMessageId: null,
  };
};

const finalizeOutboundSuccess = async ({
  messageId,
  conversationId,
  providerMessageId,
  previewText,
}) => {
  const sentAt = new Date();

  const [updatedMessage] = await prisma.$transaction([
    prisma.whatsAppMessage.update({
      where: { id: messageId },
      data: {
        status: "SENT",
        whatsappMessageId: providerMessageId,
        sentAt,
        failedAt: null,
        errorCode: null,
        errorMessage: null,
      },
      include: MESSAGE_INCLUDE,
    }),
    prisma.whatsAppConversation.update({
      where: { id: conversationId },
      data: {
        lastMessageAt: sentAt,
        lastMessagePreview: buildMessagePreview(previewText),
      },
    }),
  ]);

  return updatedMessage;
};

const finalizeOutboundFailure = async ({ messageId, error }) => {
  await prisma.whatsAppMessage
    .update({
      where: { id: messageId },
      data: {
        status: "FAILED",
        failedAt: new Date(),
        errorCode: error.code || "SEND_FAILED",
        errorMessage: String(error.message || "WhatsApp send failed.").slice(
          0,
          500
        ),
      },
    })
    .catch(() => {});
};

export const sendTextMessage = async (conversationId, data, user) => {
  if (!user?.id || !user?.organizationId) {
    throw createWhatsAppError("Authenticated organization is required.", 401);
  }

  const ctx = await prepareOutboundContext(
    conversationId,
    data.clientMessageId,
    user
  );
  if (ctx.idempotentReplay) {
    return ctx.idempotentReplay;
  }

  const { conversation, account, recipientPhone, retryFailedMessageId } = ctx;

  // Enforce 24-hour customer-service window for free-form text messages
  let lastInboundAt = conversation.lastInboundMessageAt;
  if (!lastInboundAt) {
    const lastInbound = await prisma.whatsAppMessage.findFirst({
      where: {
        conversationId: conversation.id,
        organizationId: user.organizationId,
        direction: "INBOUND",
      },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    lastInboundAt = lastInbound?.createdAt || null;
  }

  if (
    !lastInboundAt ||
    Date.now() - new Date(lastInboundAt).getTime() > CUSTOMER_SERVICE_WINDOW_MS
  ) {
    throw createWhatsAppError(
      "24-hour customer-service window is not active for this lead. Send an approved template message instead.",
      400,
      "CUSTOMER_SERVICE_WINDOW_CLOSED"
    );
  }

  if (data.replyToMessageId) {
    const replyTarget = await prisma.whatsAppMessage.findFirst({
      where: {
        id: data.replyToMessageId,
        conversationId: conversation.id,
        organizationId: user.organizationId,
      },
      select: { id: true },
    });
    if (!replyTarget) {
      throw createWhatsAppError(
        "Referenced replyToMessageId not found in this conversation.",
        404,
        "REPLY_MESSAGE_NOT_FOUND"
      );
    }
  }

  const pendingMessage = retryFailedMessageId
    ? await prisma.whatsAppMessage.update({
        where: { id: retryFailedMessageId },
        data: {
          status: "PENDING",
          content: data.content,
          failedAt: null,
          errorCode: null,
          errorMessage: null,
        },
      })
    : await prisma.whatsAppMessage.create({
        data: {
          organizationId: user.organizationId,
          conversationId: conversation.id,
          senderId: user.id,
          clientMessageId: data.clientMessageId || null,
          direction: "OUTBOUND",
          messageType: "TEXT",
          content: data.content,
          replyToMessageId: data.replyToMessageId || null,
          status: "PENDING",
        },
      });

  const accessToken = decryptCredential(account.accessTokenEncrypted);

  try {
    const providerResult = await metaWhatsAppProvider.sendMessage({
      phoneNumberId: account.phoneNumberId,
      accessToken,
      toPhoneNumber: recipientPhone,
      content: data.content,
    });

    return await finalizeOutboundSuccess({
      messageId: pendingMessage.id,
      conversationId: conversation.id,
      providerMessageId: providerResult.providerMessageId,
      previewText: data.content,
    });
  } catch (error) {
    await finalizeOutboundFailure({ messageId: pendingMessage.id, error });
    throw error;
  }
};

const countTemplatePlaceholders = (components) => {
  if (!Array.isArray(components)) return 0;
  let maxIndex = 0;

  for (const comp of components) {
    if (String(comp?.type || "").toUpperCase() === "BODY" && comp?.text) {
      const matches = String(comp.text).matchAll(/\{\{(\d+)\}\}/g);
      for (const match of matches) {
        const idx = Number.parseInt(match[1], 10);
        if (idx > maxIndex) maxIndex = idx;
      }
    }
  }

  return maxIndex;
};

const renderTemplateBodyPreview = (templateName, components, parameters) => {
  if (Array.isArray(components)) {
    const bodyComp = components.find(
      (c) => String(c?.type || "").toUpperCase() === "BODY" && c?.text
    );
    if (bodyComp?.text) {
      let text = String(bodyComp.text);
      (parameters || []).forEach((val, idx) => {
        text = text.replaceAll(`{{${idx + 1}}}`, val);
      });
      return text;
    }
  }
  return `[Template: ${templateName}]`;
};

export const sendTemplateMessage = async (conversationId, data, user) => {
  if (!user?.id || !user?.organizationId) {
    throw createWhatsAppError("Authenticated organization is required.", 401);
  }

  const ctx = await prepareOutboundContext(
    conversationId,
    data.clientMessageId,
    user
  );
  if (ctx.idempotentReplay) {
    return ctx.idempotentReplay;
  }

  const { conversation, account, recipientPhone, retryFailedMessageId } = ctx;

  const templateWhere = data.templateId
    ? {
        id: data.templateId,
        organizationId: user.organizationId,
        whatsappAccountId: account.id,
      }
    : {
        organizationId: user.organizationId,
        whatsappAccountId: account.id,
        templateName: data.templateName,
        ...(data.language ? { language: data.language } : {}),
      };

  const template = await prisma.whatsAppTemplate.findFirst({
    where: templateWhere,
  });

  if (!template) {
    throw createWhatsAppError(
      "WhatsApp template not found for this Business account.",
      404,
      "TEMPLATE_NOT_FOUND"
    );
  }

  if (data.language && template.language !== data.language) {
    throw createWhatsAppError(
      `Template language mismatch: expected "${template.language}".`,
      400,
      "TEMPLATE_LANGUAGE_MISMATCH"
    );
  }

  if (template.approvalStatus !== "APPROVED") {
    throw createWhatsAppError(
      `Template "${template.templateName}" cannot be sent because its status is ${template.approvalStatus}.`,
      400,
      "TEMPLATE_NOT_APPROVED"
    );
  }

  const requiredParamCount = countTemplatePlaceholders(template.components);
  let metaComponents = data.components || [];

  if (requiredParamCount > 0 && metaComponents.length === 0) {
    const providedParams = data.parameters || [];
    if (providedParams.length < requiredParamCount) {
      throw createWhatsAppError(
        `Template "${template.templateName}" requires ${requiredParamCount} body parameter(s).`,
        400,
        "MISSING_TEMPLATE_PARAMETERS"
      );
    }

    metaComponents = [
      {
        type: "body",
        parameters: providedParams
          .slice(0, requiredParamCount)
          .map((value) => ({ type: "text", text: value })),
      },
    ];
  }

  const renderedPreview = renderTemplateBodyPreview(
    template.templateName,
    template.components,
    data.parameters
  );

  const pendingMessage = retryFailedMessageId
    ? await prisma.whatsAppMessage.update({
        where: { id: retryFailedMessageId },
        data: {
          status: "PENDING",
          content: renderedPreview,
          failedAt: null,
          errorCode: null,
          errorMessage: null,
        },
      })
    : await prisma.whatsAppMessage.create({
        data: {
          organizationId: user.organizationId,
          conversationId: conversation.id,
          senderId: user.id,
          clientMessageId: data.clientMessageId || null,
          direction: "OUTBOUND",
          messageType: "TEMPLATE",
          content: renderedPreview,
          status: "PENDING",
        },
      });

  const accessToken = decryptCredential(account.accessTokenEncrypted);

  try {
    const providerResult = await metaWhatsAppProvider.sendTemplateMessage({
      phoneNumberId: account.phoneNumberId,
      accessToken,
      toPhoneNumber: recipientPhone,
      templateName: template.templateName,
      languageCode: template.language,
      components: metaComponents,
    });

    return await finalizeOutboundSuccess({
      messageId: pendingMessage.id,
      conversationId: conversation.id,
      providerMessageId: providerResult.providerMessageId,
      previewText: renderedPreview,
    });
  } catch (error) {
    await finalizeOutboundFailure({ messageId: pendingMessage.id, error });
    throw error;
  }
};

/**
 * Prepared for Step 4 webhook delivery/read status updates.
 */
export const applyWebhookMessageStatus = async ({
  organizationId,
  whatsappMessageId,
  status,
  timestamp,
  errorCode,
  errorMessage,
}) => {
  const existing = await prisma.whatsAppMessage.findFirst({
    where: { organizationId, whatsappMessageId },
    select: { id: true },
  });
  if (!existing) return null;

  const data = { status };
  const eventTime = timestamp ? new Date(timestamp) : new Date();
  if (status === "SENT") data.sentAt = eventTime;
  if (status === "DELIVERED") data.deliveredAt = eventTime;
  if (status === "READ") data.readAt = eventTime;
  if (status === "FAILED") {
    data.failedAt = eventTime;
    data.errorCode = errorCode || null;
    data.errorMessage = errorMessage || null;
  }

  return prisma.whatsAppMessage.update({
    where: { id: existing.id },
    data,
  });
};

export const markConversationAsRead = async (conversationId, user) => {
  await getConversationById(conversationId, user);

  return prisma.whatsAppConversation.update({
    where: { id: conversationId },
    data: { unreadCount: 0 },
    include: CONVERSATION_INCLUDE,
  });
};

export const assignConversation = async (
  conversationId,
  assignedToId,
  note,
  user
) => {
  const existing = await getConversationById(conversationId, user);

  if (assignedToId !== null) {
    const assignee = await prisma.user.findFirst({
      where: {
        id: assignedToId,
        organizationId: user.organizationId,
        status: "ACTIVE",
      },
      select: { id: true },
    });

    if (!assignee) {
      throw createWhatsAppError(
        "Active employee not found in your organization.",
        404,
        "ASSIGNEE_NOT_FOUND"
      );
    }
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.whatsAppConversation.update({
      where: { id: conversationId },
      data: { assignedToId },
      include: CONVERSATION_INCLUDE,
    });

    await tx.whatsAppConversationAssignment.create({
      data: {
        organizationId: user.organizationId,
        conversationId: existing.id,
        assignedById: user.id,
        previousAssigneeId: existing.assignedToId || null,
        newAssigneeId: assignedToId,
        note: note || null,
      },
    });

    return updated;
  });
};

export const getConversationAssignmentHistory = async (
  conversationId,
  user
) => {
  await getConversationById(conversationId, user);

  return prisma.whatsAppConversationAssignment.findMany({
    where: {
      conversationId,
      organizationId: user.organizationId,
    },
    orderBy: { createdAt: "desc" },
    include: {
      assignedBy: { select: { id: true, fullName: true, email: true } },
      previousAssignee: { select: { id: true, fullName: true, email: true } },
      newAssignee: { select: { id: true, fullName: true, email: true } },
    },
  });
};

export const linkConversationToLead = async (conversationId, user) => {
  const conv = await getConversationById(conversationId, user);
  if (conv.leadId) return conv;
  if (!conv.contactPhone) {
    throw createWhatsAppError(
      "Conversation has no phone number to match against CRM leads.",
      400,
      "NO_CONTACT_PHONE"
    );
  }

  const digits = String(conv.contactPhone).replace(/\D/g, "");
  const matchedLead = await prisma.lead.findFirst({
    where: {
      organizationId: user.organizationId,
      phone: { in: [conv.contactPhone, digits] },
    },
    select: { id: true, fullName: true, assignedToId: true },
  });

  if (!matchedLead) {
    throw createWhatsAppError(
      "No matching lead found for this phone number.",
      404,
      "MATCHING_LEAD_NOT_FOUND"
    );
  }

  return prisma.whatsAppConversation.update({
    where: { id: conv.id },
    data: {
      leadId: matchedLead.id,
      contactName: conv.contactName || matchedLead.fullName,
      assignedToId: conv.assignedToId || matchedLead.assignedToId || null,
    },
    include: CONVERSATION_INCLUDE,
  });
};

export const updateConversationStatus = async (
  conversationId,
  status,
  user
) => {
  await getConversationById(conversationId, user);

  return prisma.whatsAppConversation.update({
    where: { id: conversationId },
    data: { status },
    include: CONVERSATION_INCLUDE,
  });
};

export const listWhatsAppTemplates = async (query, user) => {
  if (!user?.organizationId) {
    throw createWhatsAppError("Authenticated organization is required.", 401);
  }

  const {
    page = 1,
    limit = 20,
    whatsappAccountId,
    approvalStatus,
    search,
  } = query;

  const where = {
    organizationId: user.organizationId,
  };

  if (whatsappAccountId) where.whatsappAccountId = whatsappAccountId;
  if (approvalStatus) where.approvalStatus = approvalStatus;
  if (search) {
    where.templateName = { contains: search, mode: "insensitive" };
  }

  const skip = (page - 1) * limit;

  const [templates, totalRecords] = await prisma.$transaction([
    prisma.whatsAppTemplate.findMany({
      where,
      skip,
      take: limit,
      orderBy: { updatedAt: "desc" },
    }),
    prisma.whatsAppTemplate.count({ where }),
  ]);

  return {
    templates,
    pagination: {
      page,
      limit,
      totalRecords,
      totalPages: Math.ceil(totalRecords / limit),
    },
  };
};

export const verifyMetaWebhookChallenge = async (mode, token, challenge) => {
  if (mode !== "subscribe" || !token || !challenge) {
    throw createWhatsAppError(
      "Invalid webhook verification request.",
      403,
      "WEBHOOK_VERIFICATION_FAILED"
    );
  }

  const tokenHash = hashVerifyToken(token);
  const matchingAccount = await prisma.whatsAppAccount.findFirst({
    where: { webhookVerifyTokenHash: tokenHash },
    select: { id: true },
  });

  if (!matchingAccount) {
    throw createWhatsAppError(
      "Webhook verify token did not match any configured account.",
      403,
      "WEBHOOK_VERIFICATION_FAILED"
    );
  }

  return String(challenge);
};

export const recordIncomingWebhookEvent = async (
  rawBody,
  payload,
  signatureHeader
) => {
  return processVerifiedMetaWebhook(rawBody, payload, signatureHeader);
};
