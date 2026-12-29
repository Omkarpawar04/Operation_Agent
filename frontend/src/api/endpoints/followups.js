import { apiRequest } from "../client.js";

export const followupsApi = {
  create: (payload) => apiRequest("/followups", { method: "POST", body: payload }),
  list: (query = {}) => apiRequest("/followups", { query }),
  listOverdue: () => apiRequest("/followups/overdue"),
  getById: (id) => apiRequest(`/followups/${id}`),
  update: (id, payload) =>
    apiRequest(`/followups/${id}`, { method: "PATCH", body: payload }),
  complete: (id, outcome) =>
    apiRequest(`/followups/${id}/complete`, {
      method: "PATCH",
      body: { outcome },
    }),
  cancel: (id) => apiRequest(`/followups/${id}/cancel`, { method: "PATCH" }),
};
