import crypto from "crypto";
import prisma from "../../config/database.js";
import { normalizePhone } from "../lead-import/leadImport.service.js";
import { metaWhatsAppProvider } from "./providers/metaWhatsapp.provider.js";

const STATUS_RANK = {
  PENDING: 1,
  SENT: 2,
  DELIVERED: 3,
  READ: 4,
};

const parseMetaTimestamp = (unixSecondsStr) => {
  const sec = Number.parseInt(String(unixSecondsStr || ""), 10);
  if (Number.isNaN(sec) || sec <= 0) {
    return new Date();
  }
  return new Date(sec * 1000);
};

const buildPreview = (text) => {
  const clean = String(text || "").trim().replace(/\s+/g, " ");
  if (clean.length <= 120) return clean;
  return `${clean.slice(0, 117)}...`;
};

const normalizeIncomingSenderPhone = (rawFrom) => {
  const digits = String(rawFrom || "").replace(/\D/g, "");
  if (!digits) return null;
  const check = normalizePhone(`+${digits}`);
  if (!check.valid) return null;
  return {
    e164: check.normalized,
    digits: check.comparisonKey,
  };
};

const findMatchingLead = async (organizationId, normalizedPhone) => {
  // Fast indexed lookup first
  const direct = await prisma.lead.findFirst({
    where: {
      organizationId,
      phone: { in: [normalizedPhone.e164, normalizedPhone.digits] },
    },
    select: { id: true, fullName: true, assignedToId: true },
  });

  if (direct) return direct;

  // Fallback for formatted legacy phone strings (e.g. "+91 98765-43210")
  const candidates = await prisma.lead.findMany({
    where: { organizationId },
    select: { id: true, fullName: true, phone: true, assignedToId: true },
  });

  for (const lead of candidates) {
    const check = normalizePhone(lead.phone);
    if (check.valid && check.comparisonKey === normalizedPhone.digits) {
      return lead;
    }
  }

  return null;
};

const resolveOrCreateInboundConversation = async (
  tx,
  { organizationId, whatsappAccountId, lead, contactPhone, contactName }
) => {
  if (lead) {
    const byLead = await tx.whatsAppConversation.findUnique({
      where: {
        organizationId_whatsappAccountId_leadId: {
          organizationId,
          whatsappAccountId,
          leadId: lead.id,
        },
      },
    });
    if (byLead) return byLead;

    // If an unlinked conversation already exists for this phone, link it cleanly
    const byPhone = await tx.whatsAppConversation.findFirst({
      where: {
        organizationId,
        whatsappAccountId,
        contactPhone,
      },
    });
    if (byPhone) {
      return tx.whatsAppConversation.update({
        where: { id: byPhone.id },
        data: {
          leadId: lead.id,
          contactName: byPhone.contactName || contactName || lead.fullName,
          assignedToId: byPhone.assignedToId || lead.assignedToId || null,
        },
      });
    }

    return tx.whatsAppConversation.create({
      data: {
        organizationId,
        whatsappAccountId,
        leadId: lead.id,
        contactPhone,
        contactName: contactName || lead.fullName,
        assignedToId: lead.assignedToId || null,
        status: "OPEN",
      },
    });
  }

  // Unknown customer — never create a fake Lead; store unlinked conversation
  const existingUnlinked = await tx.whatsAppConversation.findFirst({
    where: {
      organizationId,
      whatsappAccountId,
      contactPhone,
    },
  });

  if (existingUnlinked) {
    if (contactName && !existingUnlinked.contactName) {
      return tx.whatsAppConversation.update({
        where: { id: existingUnlinked.id },
        data: { contactName },
      });
    }
    return existingUnlinked;
  }

  return tx.whatsAppConversation.create({
    data: {
      organizationId,
      whatsappAccountId,
      leadId: null,
      contactPhone,
      contactName: contactName || null,
      status: "OPEN",
    },
  });
};

const extractIncomingMessageData = (rawMsg) => {
  const rawType = String(rawMsg?.type || "").toLowerCase();

  switch (rawType) {
    case "text": {
      const body = String(rawMsg?.text?.body || "");
      return {
        messageType: "TEXT",
        content: body,
        preview: buildPreview(body || "[Text message]"),
        mediaMeta: null,
      };
    }
    case "image":
      return {
        messageType: "IMAGE",
        content: rawMsg?.image?.caption || null,
        preview: buildPreview(rawMsg?.image?.caption || "[Image]"),
        mediaMeta: rawMsg?.image?.id
          ? {
              providerMediaId: String(rawMsg.image.id),
              mimeType: String(rawMsg.image.mime_type || "image/jpeg"),
              originalFileName: `image-${rawMsg.image.id}`,
              mediaType: "IMAGE",
            }
          : null,
      };
    case "document":
      return {
        messageType: "DOCUMENT",
        content: rawMsg?.document?.caption || rawMsg?.document?.filename || null,
        preview: buildPreview(
          rawMsg?.document?.filename
            ? `[Document: ${rawMsg.document.filename}]`
            : "[Document]"
        ),
        mediaMeta: rawMsg?.document?.id
          ? {
              providerMediaId: String(rawMsg.document.id),
              mimeType: String(
                rawMsg.document.mime_type || "application/octet-stream"
              ),
              originalFileName: String(
                rawMsg.document.filename || `document-${rawMsg.document.id}`
              ),
              mediaType: "DOCUMENT",
            }
          : null,
      };
    case "audio":
      return {
        messageType: "AUDIO",
        content: null,
        preview: "[Audio message]",
        mediaMeta: rawMsg?.audio?.id
          ? {
              providerMediaId: String(rawMsg.audio.id),
              mimeType: String(rawMsg.audio.mime_type || "audio/ogg"),
              originalFileName: `audio-${rawMsg.audio.id}`,
              mediaType: "AUDIO",
            }
          : null,
      };
    case "video":
      return {
        messageType: "VIDEO",
        content: rawMsg?.video?.caption || null,
        preview: buildPreview(rawMsg?.video?.caption || "[Video]"),
        mediaMeta: rawMsg?.video?.id
          ? {
              providerMediaId: String(rawMsg.video.id),
              mimeType: String(rawMsg.video.mime_type || "video/mp4"),
              originalFileName: `video-${rawMsg.video.id}`,
              mediaType: "VIDEO",
            }
          : null,
      };
    case "location": {
      const loc = rawMsg?.location || {};
      const label = [loc.name, loc.address].filter(Boolean).join(" - ");
      const coords =
        loc.latitude !== undefined && loc.longitude !== undefined
          ? `${loc.latitude}, ${loc.longitude}`
          : "";
      const text = [label, coords].filter(Boolean).join(" (") + (label && coords ? ")" : "");
      return {
        messageType: "LOCATION",
        content: text || "[Location]",
        preview: buildPreview(text ? `[Location: ${text}]` : "[Location]"),
        mediaMeta: null,
      };
    }
    case "contacts": {
      const firstName =
        rawMsg?.contacts?.[0]?.name?.formatted_name || "Contact card";
      return {
        messageType: "CONTACTS",
        content: `Shared contact: ${firstName}`,
        preview: buildPreview(`[Contact: ${firstName}]`),
        mediaMeta: null,
      };
    }
    case "sticker":
      return {
        messageType: "STICKER",
        content: null,
        preview: "[Sticker]",
        mediaMeta: rawMsg?.sticker?.id
          ? {
              providerMediaId: String(rawMsg.sticker.id),
              mimeType: String(rawMsg.sticker.mime_type || "image/webp"),
              originalFileName: `sticker-${rawMsg.sticker.id}`,
              mediaType: "IMAGE",
            }
          : null,
      };
    default:
      return {
        messageType: "UNSUPPORTED",
        content: `[Unsupported message type: ${rawType || "unknown"}]`,
        preview: "[Unsupported message]",
        mediaMeta: null,
      };
  }
};

const processSingleInboundMessage = async ({
  organizationId,
  whatsappAccountId,
  rawMsg,
  contactName,
}) => {
  const providerMessageId = rawMsg?.id ? String(rawMsg.id) : null;
  const senderPhone = normalizeIncomingSenderPhone(rawMsg?.from);

  if (!providerMessageId || !senderPhone) {
    return { skipped: true };
  }

  // Fast duplicate check before opening transaction
  const alreadyExists = await prisma.whatsAppMessage.findUnique({
    where: {
      organizationId_whatsappMessageId: {
        organizationId,
        whatsappMessageId: providerMessageId,
      },
    },
    select: { id: true },
  });

  if (alreadyExists) {
    return { duplicate: true, messageId: alreadyExists.id };
  }

  const matchedLead = await findMatchingLead(organizationId, senderPhone);
  const extracted = extractIncomingMessageData(rawMsg);
  const messageTime = parseMetaTimestamp(rawMsg.timestamp);

  try {
    return await prisma.$transaction(async (tx) => {
      const conversation = await resolveOrCreateInboundConversation(tx, {
        organizationId,
        whatsappAccountId,
        lead: matchedLead,
        contactPhone: senderPhone.e164,
        contactName,
      });

      let mediaRecordId = null;
      if (extracted.mediaMeta) {
        const media = await tx.whatsAppMedia.create({
          data: {
            organizationId,
            conversationId: conversation.id,
            originalFileName: extracted.mediaMeta.originalFileName,
            mimeType: extracted.mediaMeta.mimeType,
            providerMediaId: extracted.mediaMeta.providerMediaId,
            mediaType: extracted.mediaMeta.mediaType,
          },
          select: { id: true },
        });
        mediaRecordId = media.id;
      }

      const message = await tx.whatsAppMessage.create({
        data: {
          organizationId,
          conversationId: conversation.id,
          whatsappMessageId: providerMessageId,
          direction: "INBOUND",
          messageType: extracted.messageType,
          content: extracted.content,
          mediaId: mediaRecordId,
          status: "DELIVERED",
          sentAt: messageTime,
          deliveredAt: messageTime,
          createdAt: messageTime,
        },
        select: { id: true },
      });

      const shouldUpdateLatest =
        !conversation.lastMessageAt ||
        messageTime >= new Date(conversation.lastMessageAt);
      const shouldUpdateInboundWindow =
        !conversation.lastInboundMessageAt ||
        messageTime >= new Date(conversation.lastInboundMessageAt);

      await tx.whatsAppConversation.update({
        where: { id: conversation.id },
        data: {
          status: "OPEN",
          unreadCount: { increment: 1 },
          ...(shouldUpdateLatest
            ? {
                lastMessageAt: messageTime,
                lastMessagePreview: extracted.preview,
              }
            : {}),
          ...(shouldUpdateInboundWindow
            ? { lastInboundMessageAt: messageTime }
            : {}),
        },
      });

      return { duplicate: false, messageId: message.id };
    });
  } catch (error) {
    // Handle concurrent duplicate webhook delivery for the same wamid safely
    if (error.code === "P2002") {
      return { duplicate: true };
    }
    throw error;
  }
};

const processSingleStatusUpdate = async ({ organizationId, rawStatus }) => {
  const providerMessageId = rawStatus?.id ? String(rawStatus.id) : null;
  const rawState = String(rawStatus?.status || "").toLowerCase();

  const statusMap = {
    sent: "SENT",
    delivered: "DELIVERED",
    read: "READ",
    failed: "FAILED",
  };

  const targetStatus = statusMap[rawState];
  if (!providerMessageId || !targetStatus) {
    return { ignored: true };
  }

  const existing = await prisma.whatsAppMessage.findUnique({
    where: {
      organizationId_whatsappMessageId: {
        organizationId,
        whatsappMessageId: providerMessageId,
      },
    },
    select: {
      id: true,
      status: true,
      sentAt: true,
      deliveredAt: true,
      readAt: true,
    },
  });

  if (!existing) {
    return { ignored: true };
  }

  const currentRank = STATUS_RANK[existing.status] ?? 0;

  if (targetStatus === "FAILED") {
    // Never downgrade already DELIVERED or READ messages to FAILED
    if (currentRank >= STATUS_RANK.DELIVERED) {
      return { downgradedPrevented: true };
    }

    const firstError = rawStatus?.errors?.[0] || {};
    await prisma.whatsAppMessage.update({
      where: { id: existing.id },
      data: {
        status: "FAILED",
        failedAt: parseMetaTimestamp(rawStatus.timestamp),
        errorCode: firstError.code ? String(firstError.code) : null,
        errorMessage: firstError.title
          ? String(firstError.title).slice(0, 500)
          : firstError.message
          ? String(firstError.message).slice(0, 500)
          : "Delivery failed on Meta.",
      },
    });
    return { updated: true, status: "FAILED" };
  }

  const targetRank = STATUS_RANK[targetStatus] ?? 0;
  const eventTime = parseMetaTimestamp(rawStatus.timestamp);

  // Never downgrade READ -> DELIVERED or DELIVERED -> SENT
  if (targetRank <= currentRank) {
    return { downgradedPrevented: true };
  }

  const updateData = { status: targetStatus };
  if (targetStatus === "SENT" && !existing.sentAt) updateData.sentAt = eventTime;
  if (targetStatus === "DELIVERED" && !existing.deliveredAt) {
    updateData.deliveredAt = eventTime;
  }
  if (targetStatus === "READ") {
    if (!existing.deliveredAt) updateData.deliveredAt = eventTime;
    if (!existing.readAt) updateData.readAt = eventTime;
  }

  await prisma.whatsAppMessage.update({
    where: { id: existing.id },
    data: updateData,
  });

  return { updated: true, status: targetStatus };
};

export const processVerifiedMetaWebhook = async (
  rawBody,
  payload,
  signatureHeader
) => {
  const appSecret =
    process.env.META_APP_SECRET || process.env.WHATSAPP_APP_SECRET;
  if (!appSecret) {
    const err = new Error("Meta webhook app secret is not configured.");
    err.statusCode = 501;
    throw err;
  }

  const isValid = metaWhatsAppProvider.verifyWebhookSignature(
    rawBody,
    signatureHeader,
    appSecret
  );
  if (!isValid) {
    const err = new Error("Invalid Meta webhook signature.");
    err.statusCode = 401;
    throw err;
  }

  const dedupKey = crypto
    .createHash("sha256")
    .update(rawBody || JSON.stringify(payload || {}))
    .digest("hex");

  const entries = Array.isArray(payload?.entry) ? payload.entry : [];
  const firstPhoneNumberId =
    entries[0]?.changes?.[0]?.value?.metadata?.phone_number_id || null;

  let resolvedAccount = null;
  if (firstPhoneNumberId) {
    resolvedAccount = await prisma.whatsAppAccount.findUnique({
      where: { phoneNumberId: String(firstPhoneNumberId) },
      select: { id: true, organizationId: true },
    });
  }

  // Persist raw event first for reliability & deduplication
  let webhookEvent;
  try {
    webhookEvent = await prisma.whatsAppWebhookEvent.create({
      data: {
        organizationId: resolvedAccount?.organizationId || null,
        whatsappAccountId: resolvedAccount?.id || null,
        deduplicationKey: dedupKey,
        eventType: String(entries[0]?.changes?.[0]?.field || "unknown"),
        payload: payload || {},
        processingStatus: "RECEIVED",
      },
      select: { id: true },
    });
  } catch (error) {
    if (error.code === "P2002") {
      const existing = await prisma.whatsAppWebhookEvent.findUnique({
        where: { deduplicationKey: dedupKey },
        select: { id: true },
      });
      return { duplicate: true, eventId: existing?.id || null };
    }
    throw error;
  }

  if (entries.length === 0) {
    await prisma.whatsAppWebhookEvent.update({
      where: { id: webhookEvent.id },
      data: {
        processingStatus: "IGNORED",
        processedAt: new Date(),
        errorMessage: "Empty or unsupported Meta webhook payload.",
      },
    });
    return { duplicate: false, eventId: webhookEvent.id, status: "IGNORED" };
  }

  let processedMessages = 0;
  let processedStatuses = 0;

  try {
    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        if (change?.field !== "messages") continue;
        const value = change?.value || {};
        const phoneNumberId = value?.metadata?.phone_number_id
          ? String(value.metadata.phone_number_id)
          : null;

        if (!phoneNumberId) continue;

        const account =
          resolvedAccount && String(firstPhoneNumberId) === phoneNumberId
            ? resolvedAccount
            : await prisma.whatsAppAccount.findUnique({
                where: { phoneNumberId },
                select: { id: true, organizationId: true },
              });

        if (!account) {
          continue;
        }

        const contacts = Array.isArray(value.contacts) ? value.contacts : [];
        const contactNameMap = new Map();
        for (const c of contacts) {
          if (c?.wa_id && c?.profile?.name) {
            contactNameMap.set(String(c.wa_id), String(c.profile.name));
          }
        }

        const messages = Array.isArray(value.messages) ? value.messages : [];
        for (const rawMsg of messages) {
          const contactName =
            contactNameMap.get(String(rawMsg?.from || "")) || null;
          const res = await processSingleInboundMessage({
            organizationId: account.organizationId,
            whatsappAccountId: account.id,
            rawMsg,
            contactName,
          });
          if (!res.duplicate && !res.skipped) processedMessages += 1;
        }

        const statuses = Array.isArray(value.statuses) ? value.statuses : [];
        for (const rawStatus of statuses) {
          const res = await processSingleStatusUpdate({
            organizationId: account.organizationId,
            rawStatus,
          });
          if (res.updated) processedStatuses += 1;
        }
      }
    }

    const finalStatus =
      resolvedAccount || processedMessages > 0 || processedStatuses > 0
        ? "PROCESSED"
        : "IGNORED";

    await prisma.whatsAppWebhookEvent.update({
      where: { id: webhookEvent.id },
      data: {
        processingStatus: finalStatus,
        processedAt: new Date(),
        ...(finalStatus === "IGNORED"
          ? { errorMessage: "Unknown phone_number_id or no actionable events." }
          : {}),
      },
    });

    return {
      duplicate: false,
      eventId: webhookEvent.id,
      status: finalStatus,
      processedMessages,
      processedStatuses,
    };
  } catch (error) {
    await prisma.whatsAppWebhookEvent
      .update({
        where: { id: webhookEvent.id },
        data: {
          processingStatus: "FAILED",
          processedAt: new Date(),
          errorMessage: String(error.message || "Processing failed.").slice(
            0,
            500
          ),
        },
      })
      .catch(() => {});
    throw error;
  }
};
