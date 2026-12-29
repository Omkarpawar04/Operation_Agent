import { apiRequest } from "../client.js";

export const callingApi = {
  getProviders: () => apiRequest("/calling/providers"),
  initiate: (payload) =>
    apiRequest("/calling/initiate", { method: "POST", body: payload }),
  list: (query = {}) => apiRequest("/calling", { query }),
  getById: (callId) => apiRequest(`/calling/${callId}`),
  updateOutcome: (callId, payload) =>
    apiRequest(`/calling/${callId}/outcome`, { method: "PATCH", body: payload }),
  updateNotes: (callId, notes) =>
    apiRequest(`/calling/${callId}/notes`, {
      method: "PATCH",
      body: { notes },
    }),
  getStatistics: (query = {}) => apiRequest("/calling/statistics", { query }),
  getEmployeeStatistics: (query = {}) =>
    apiRequest("/calling/statistics/employees", { query }),
  getTrends: (query = {}) => apiRequest("/calling/statistics/trends", { query }),
  getOutcomes: (query = {}) =>
    apiRequest("/calling/statistics/outcomes", { query }),
  getSettings: () => apiRequest("/calling/settings"),
  updateSettings: (payload) =>
    apiRequest("/calling/settings", { method: "PATCH", body: payload }),
  listEmployeeSettings: (query = {}) =>
    apiRequest("/calling/settings/employees", { query }),
  updateEmployeeSettings: (employeeId, payload) =>
    apiRequest(`/calling/settings/employees/${employeeId}`, {
      method: "PATCH",
      body: payload,
    }),
};
