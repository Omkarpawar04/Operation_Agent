export const createProviderNotImplementedError = (
  providerName,
  operation = "WhatsApp operation"
) => {
  const error = new Error(
    `WhatsApp provider "${providerName}" does not implement "${operation}" in this stage.`
  );
  error.statusCode = 501;
  error.code = "WHATSAPP_PROVIDER_NOT_IMPLEMENTED";
  return error;
};

/**
 * Provider-independent contract for WhatsApp Business messaging adapters.
 * Business logic in whatsapp.service.js depends on this abstraction rather than
 * vendor-specific HTTP payloads.
 */
export class WhatsAppProvider {
  constructor(providerName) {
    this.providerName = providerName;
  }

  async sendMessage(_params) {
    throw createProviderNotImplementedError(this.providerName, "sendMessage");
  }

  async sendTemplateMessage(_params) {
    throw createProviderNotImplementedError(
      this.providerName,
      "sendTemplateMessage"
    );
  }

  async uploadMedia(_params) {
    throw createProviderNotImplementedError(this.providerName, "uploadMedia");
  }

  async downloadMedia(_providerMediaId, _accountConfig) {
    throw createProviderNotImplementedError(
      this.providerName,
      "downloadMedia"
    );
  }

  async syncTemplates(_accountConfig) {
    throw createProviderNotImplementedError(
      this.providerName,
      "syncTemplates"
    );
  }

  verifyWebhookSignature(_rawBody, _signatureHeader, _appSecret) {
    throw createProviderNotImplementedError(
      this.providerName,
      "verifyWebhookSignature"
    );
  }
}
