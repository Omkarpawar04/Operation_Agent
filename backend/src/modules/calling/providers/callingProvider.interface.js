export const SUPPORTED_TELEPHONY_PROVIDERS = [
  "EXOTEL",
  "KNOWLARITY",
  "TWILIO",
  "PLIVO",
];

export const createProviderNotImplementedError = (
  providerName,
  operation = "calling operation"
) => {
  const error = new Error(
    `Telephony provider "${providerName}" does not implement "${operation}" yet.`
  );
  error.statusCode = 501;
  error.code = "PROVIDER_NOT_IMPLEMENTED";
  return error;
};

/**
 * Provider-independent contract that telephony adapters
 * (Exotel, Knowlarity, Twilio, Plivo) must implement in later stages.
 */
export class CallingProvider {
  constructor(providerName) {
    this.providerName = providerName;
  }

  async initiateCall(_params) {
    throw createProviderNotImplementedError(this.providerName, "initiateCall");
  }

  async getCallStatus(_providerCallId, _config) {
    throw createProviderNotImplementedError(this.providerName, "getCallStatus");
  }

  async handleWebhook(_payload, _config) {
    throw createProviderNotImplementedError(this.providerName, "handleWebhook");
  }

  validateWebhook(_request, _config) {
    throw createProviderNotImplementedError(
      this.providerName,
      "validateWebhook"
    );
  }
}

const providerRegistry = new Map();

export const registerCallingProvider = (providerName, providerInstance) => {
  const normalized = String(providerName || "").trim().toUpperCase();

  if (!SUPPORTED_TELEPHONY_PROVIDERS.includes(normalized)) {
    throw new Error(`Unsupported telephony provider: "${providerName}".`);
  }

  if (!(providerInstance instanceof CallingProvider)) {
    throw new Error(
      `Provider "${normalized}" must extend CallingProvider.`
    );
  }

  providerRegistry.set(normalized, providerInstance);
};

export const getCallingProvider = (providerName) => {
  const normalized = String(providerName || "").trim().toUpperCase();
  const provider = providerRegistry.get(normalized);

  if (!provider) {
    const error = new Error(
      `Telephony provider "${normalized || providerName}" is not configured or implemented yet.`
    );
    error.statusCode = 501;
    error.code = "PROVIDER_NOT_CONFIGURED";
    throw error;
  }

  return provider;
};
