import { apiRequest } from "../client.js";

export const notificationsApi = {
  list: (query = {}) => apiRequest("/notifications", { query }),
  getUnreadCount: () => apiRequest("/notifications/unread-count"),
  markRead: (id) => apiRequest(`/notifications/${id}/read`, { method: "PATCH" }),
  markAllRead: () => apiRequest("/notifications/read-all", { method: "PATCH" }),
  dismiss: (id) => apiRequest(`/notifications/${id}`, { method: "DELETE" }),
  getPreferences: () => apiRequest("/notifications/preferences"),
  updatePreferences: (payload) =>
    apiRequest("/notifications/preferences", { method: "PATCH", body: payload }),
};
