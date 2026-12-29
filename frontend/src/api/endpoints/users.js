import { apiRequest } from "../client.js";

export const usersApi = {
  create: (payload) => apiRequest("/users", { method: "POST", body: payload }),
  list: (query = { limit: 100 }) => apiRequest("/users", { query }),
  getById: (id) => apiRequest(`/users/${id}`),
  update: (id, payload) =>
    apiRequest(`/users/${id}`, { method: "PATCH", body: payload }),
  resetPassword: (id, newPassword) =>
    apiRequest(`/users/${id}/reset-password`, {
      method: "PATCH",
      body: { newPassword },
    }),
};
