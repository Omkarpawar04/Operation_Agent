export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api/v1";

const TOKEN_KEY = "crm_auth_token";
const USER_KEY = "crm_auth_user";
const DEFAULT_TIMEOUT_MS = 15000;

let unauthorizedListener = null;

export const setUnauthorizedListener = (listener) => {
  unauthorizedListener = typeof listener === "function" ? listener : null;
};

export class ApiError extends Error {
  constructor(message, status = 500, code = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export const getStoredToken = () => localStorage.getItem(TOKEN_KEY);

export const getStoredAuth = () => {
  const token = getStoredToken();
  const rawUser = localStorage.getItem(USER_KEY);
  if (!token || !rawUser) return null;
  try {
    return { token, user: JSON.parse(rawUser) };
  } catch {
    return null;
  }
};

export const setStoredAuth = (token, user) => {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
};

export const clearStoredAuth = () => {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
};

export const buildUrl = (path, query = {}) => {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = new URL(`${API_BASE_URL}${normalizedPath}`);
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  });
  return url.toString();
};

export const apiRequest = async (
  path,
  {
    method = "GET",
    body,
    query,
    headers: customHeaders = {},
    signal: externalSignal,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    skipAuth = false,
  } = {}
) => {
  const token = skipAuth ? null : getStoredToken();
  const headers = { ...customHeaders };

  const isFormData =
    typeof FormData !== "undefined" && body instanceof FormData;
  if (body !== undefined && !isFormData && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId);
      throw new DOMException("Aborted", "AbortError");
    }
    externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  try {
    const response = await fetch(buildUrl(path, query), {
      method,
      headers,
      signal: controller.signal,
      body:
        body === undefined
          ? undefined
          : isFormData
          ? body
          : JSON.stringify(body),
    });

    const payload = await response.json().catch(() => ({}));

    if (response.status === 401 && !skipAuth) {
      clearStoredAuth();
      unauthorizedListener?.(payload?.message || "Session expired. Please sign in again.");
      throw new ApiError(
        payload?.message || "Authentication required.",
        401,
        "UNAUTHORIZED"
      );
    }

    if (response.status === 403) {
      throw new ApiError(
        payload?.message || "You do not have permission to perform this action.",
        403,
        "FORBIDDEN"
      );
    }

    if (!response.ok || payload?.success === false) {
      throw new ApiError(
        payload?.message || `Request failed (${response.status})`,
        response.status
      );
    }

    return payload;
  } catch (error) {
    if (error.name === "AbortError") {
      if (timedOut) {
        throw new ApiError("Request timed out. Please try again.", 408, "TIMEOUT");
      }
      throw error;
    }
    if (error instanceof ApiError) throw error;
    throw new ApiError(error.message || "Network error.", 0, "NETWORK_ERROR");
  } finally {
    clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
};

export const downloadAuthorizedFile = async (path, query = {}, fallbackFilename = "download") => {
  const token = getStoredToken();
  const res = await fetch(buildUrl(path, query), {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (res.status === 401) {
    clearStoredAuth();
    unauthorizedListener?.("Session expired. Please sign in again.");
    throw new ApiError("Authentication required.", 401, "UNAUTHORIZED");
  }
  if (!res.ok) {
    throw new ApiError(`Download failed (${res.status})`, res.status);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = fallbackFilename;
  a.click();
  URL.revokeObjectURL(objectUrl);
};
