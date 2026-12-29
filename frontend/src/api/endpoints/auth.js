import { apiRequest } from "../client.js";

export const authApi = {
  register: (payload) =>
    apiRequest("/auth/register", { method: "POST", body: payload, skipAuth: true }),
  login: (payload) =>
    apiRequest("/auth/login", { method: "POST", body: payload, skipAuth: true }),
  me: () => apiRequest("/auth/me"),
};
