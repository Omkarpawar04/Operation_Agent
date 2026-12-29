import { apiRequest } from "../client.js";

export const auditApi = {
  list: (query = {}) => apiRequest("/audit-logs", { query }),
  getById: (id) => apiRequest(`/audit-logs/${id}`),
};
