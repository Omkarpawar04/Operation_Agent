import crypto from "crypto";
import { WhatsAppProvider } from "./whatsappProvider.interface.js";

const DEFAULT_META_GRAPH_API_VERSION = "v21.0";

const createMetaProviderError = (
  message,
  statusCode = 400,
  code = "META_API_ERROR"
) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
};

/**
 * Official Meta WhatsApp Business Cloud API adapter.
 *
 * Step 2 implements:
 * - Webhook `X-Hub-Signature-256` HMAC-SHA256 verification
 * - Account connection verification against Meta Graph API
 *
 * Live message sending, media transfer, and template sync remain
 * unimplemented (501) until later Phase 10 steps.
 */
export class MetaWhatsAppProvider extends WhatsAppProvider {
  constructor() {
    super("META_CLOUD_API");
  }

  getGraphApiVersion() {
    const configured = String(
      process.env.META_GRAPH_API_VERSION || DEFAULT_META_GRAPH_API_VERSION
    ).trim();
    return /^v\d+\.\d+$/.test(configured)
      ? configured
      : DEFAULT_META_GRAPH_API_VERSION;
  }

  /**
   * Verifies Meta's `X-Hub-Signature-256` HMAC-SHA256 webhook signature
   * using constant-time comparison against the raw request buffer.
   */
  verifyWebhookSignature(rawBody, signatureHeader, appSecret) {
    if (!rawBody || !signatureHeader || !appSecret) {
      return false;
    }

    const headerStr = String(signatureHeader).trim();
    if (!headerStr.startsWith("sha256=")) {
      return false;
    }

    const providedHex = headerStr.slice("sha256=".length);
    const expectedHex = crypto
      .createHmac("sha256", appSecret)
      .update(rawBody)
      .digest("hex");

    const providedBuf = Buffer.from(providedHex, "hex");
    const expectedBuf = Buffer.from(expectedHex, "hex");

    if (
      providedBuf.length === 0 ||
      providedBuf.length !== expectedBuf.length
    ) {
      return false;
    }

    return crypto.timingSafeEqual(providedBuf, expectedBuf);
  }

  /**
   * Calls Meta Graph API to verify the configured Phone Number ID, access token,
   * and (where permitted) WhatsApp Business Account association.
   */
  async verifyAccountConnection({
    phoneNumberId,
    businessAccountId,
    accessToken,
  }) {
    if (!phoneNumberId || !accessToken) {
      throw createMetaProviderError(
        "Phone Number ID and access token are required for verification.",
        400,
        "MISSING_CREDENTIALS"
      );
    }

    const version = this.getGraphApiVersion();
    const baseUrl = `https://graph.facebook.com/${version}`;
    const phoneUrl = `${baseUrl}/${encodeURIComponent(phoneNumberId)}?fields=id,display_phone_number,verified_name,quality_rating,code_verification_status`;

    let phoneResponse;
    let phoneJson;

    try {
      phoneResponse = await fetch(phoneUrl, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(15000),
      });
      phoneJson = await phoneResponse.json().catch(() => ({}));
    } catch {
      throw createMetaProviderError(
        "Unable to reach Meta WhatsApp Cloud API. Check network connectivity.",
        502,
        "META_NETWORK_ERROR"
      );
    }

    if (!phoneResponse.ok) {
      throw this._mapMetaError(phoneResponse.status, phoneJson?.error);
    }

    // Best-effort WABA association check when businessAccountId is supplied
    if (businessAccountId) {
      const wabaUrl = `${baseUrl}/${encodeURIComponent(businessAccountId)}/phone_numbers?fields=id`;
      try {
        const wabaResponse = await fetch(wabaUrl, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(15000),
        });

        if (wabaResponse.ok) {
          const wabaJson = await wabaResponse.json().catch(() => ({}));
          const numbers = Array.isArray(wabaJson?.data) ? wabaJson.data : [];
          if (
            numbers.length > 0 &&
            !numbers.some((item) => String(item.id) === String(phoneNumberId))
          ) {
            throw createMetaProviderError(
              "Phone Number ID does not belong to the configured WhatsApp Business Account ID.",
              400,
              "WABA_MISMATCH"
            );
          }
        } else if (wabaResponse.status === 429) {
          throw createMetaProviderError(
            "Meta API rate limit exceeded. Please try again shortly.",
            429,
            "META_RATE_LIMIT"
          );
        }
      } catch (err) {
        if (err.statusCode) throw err;
        // Do not fail on transient secondary WABA check if phone endpoint succeeded
      }
    }

    return {
      graphApiVersion: version,
      phoneNumberId: String(phoneJson.id || phoneNumberId),
      verifiedPhoneNumber: phoneJson.display_phone_number || null,
      verifiedName: phoneJson.verified_name || null,
      qualityRating: phoneJson.quality_rating || null,
      codeVerificationStatus: phoneJson.code_verification_status || null,
    };
  }

  /**
   * Sends a free-form text message via Meta WhatsApp Cloud API.
   * Returns provider-assigned message ID with status SENT (never DELIVERED/READ).
   */
  async sendMessage({ phoneNumberId, accessToken, toPhoneNumber, content }) {
    return this._postMessage({
      phoneNumberId,
      accessToken,
      body: {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: String(toPhoneNumber).replace(/\D/g, ""),
        type: "text",
        text: {
          preview_url: false,
          body: content,
        },
      },
    });
  }

  /**
   * Sends an approved template message via Meta WhatsApp Cloud API.
   */
  async sendTemplateMessage({
    phoneNumberId,
    accessToken,
    toPhoneNumber,
    templateName,
    languageCode,
    components,
  }) {
    const templatePayload = {
      name: templateName,
      language: { code: languageCode },
    };

    if (Array.isArray(components) && components.length > 0) {
      templatePayload.components = components;
    }

    return this._postMessage({
      phoneNumberId,
      accessToken,
      body: {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: String(toPhoneNumber).replace(/\D/g, ""),
        type: "template",
        template: templatePayload,
      },
    });
  }

  async _postMessage({ phoneNumberId, accessToken, body }) {
    if (!phoneNumberId || !accessToken) {
      throw createMetaProviderError(
        "WhatsApp Phone Number ID and access token are required.",
        400,
        "MISSING_CREDENTIALS"
      );
    }

    const version = this.getGraphApiVersion();
    const url = `https://graph.facebook.com/${version}/${encodeURIComponent(phoneNumberId)}/messages`;

    let response;
    let json;

    try {
      response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
      json = await response.json().catch(() => ({}));
    } catch {
      throw createMetaProviderError(
        "Unable to reach Meta WhatsApp Cloud API. Check network connectivity.",
        502,
        "META_NETWORK_ERROR"
      );
    }

    if (!response.ok) {
      throw this._mapMetaError(response.status, json?.error);
    }

    const providerMessageId = json?.messages?.[0]?.id;
    if (!providerMessageId) {
      throw createMetaProviderError(
        "Meta Cloud API did not return a WhatsApp message ID.",
        502,
        "META_INVALID_RESPONSE"
      );
    }

    return {
      providerMessageId: String(providerMessageId),
      recipientWaId: json?.contacts?.[0]?.wa_id || null,
      status: "SENT",
    };
  }

  _mapMetaError(httpStatus, metaError) {
    const code = metaError?.code;

    if (httpStatus === 429 || code === 4 || code === 17 || code === 80007) {
      return createMetaProviderError(
        "Meta API rate limit exceeded. Please try again shortly.",
        429,
        "META_RATE_LIMIT"
      );
    }

    if (httpStatus === 401 || code === 190) {
      return createMetaProviderError(
        "Meta access token is invalid or expired.",
        400,
        "META_INVALID_TOKEN"
      );
    }

    if (httpStatus === 403 || code === 10 || code === 200) {
      return createMetaProviderError(
        "Meta access token lacks required WhatsApp Cloud API permissions.",
        400,
        "META_INSUFFICIENT_PERMISSIONS"
      );
    }

    if (code === 131047) {
      return createMetaProviderError(
        "24-hour customer-service window has expired on Meta. Send an approved template message.",
        400,
        "META_WINDOW_EXPIRED"
      );
    }

    if (code === 131026) {
      return createMetaProviderError(
        "Recipient phone number is not reachable on WhatsApp.",
        400,
        "META_RECIPIENT_UNREACHABLE"
      );
    }

    if (code === 132000 || code === 132001 || code === 132012) {
      return createMetaProviderError(
        "WhatsApp template mismatch or unapproved template on Meta.",
        400,
        "META_TEMPLATE_ERROR"
      );
    }

    if (httpStatus === 404 || code === 100) {
      return createMetaProviderError(
        "Invalid Meta Phone Number ID or inaccessible WhatsApp resource.",
        400,
        "META_INVALID_RESOURCE"
      );
    }

    return createMetaProviderError(
      metaError?.message || "Meta WhatsApp Cloud API request failed.",
      400,
      "META_VERIFICATION_FAILED"
    );
  }
}

export const metaWhatsAppProvider = new MetaWhatsAppProvider();
