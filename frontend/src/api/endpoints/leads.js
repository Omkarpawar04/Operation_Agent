import { apiRequest } from "../client.js";

export const leadsApi = {
  create: (payload) => apiRequest("/leads", { method: "POST", body: payload }),
  list: (query = {}) => apiRequest("/leads", { query }),
  listUnassigned: () => apiRequest("/leads/unassigned"),
  listByEmployee: (employeeId) => apiRequest(`/leads/assigned/${employeeId}`),
  getById: (leadId) => apiRequest(`/leads/${leadId}`),
  update: (leadId, payload) =>
    apiRequest(`/leads/${leadId}`, { method: "PATCH", body: payload }),
  remove: (leadId) => apiRequest(`/leads/${leadId}`, { method: "DELETE" }),
  assign: (leadId, employeeId) =>
    apiRequest(`/leads/${leadId}/assign`, {
      method: "POST",
      body: { employeeId },
    }),
  getActivities: (leadId, query = {}) =>
    apiRequest(`/leads/${leadId}/activities`, { query }),
};
