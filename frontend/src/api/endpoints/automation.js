import { apiRequest } from "../client.js";

export const automationApi = {
  getDistribution: () => apiRequest("/automation/distribution"),
  updateDistribution: (payload) =>
    apiRequest("/automation/distribution", { method: "PATCH", body: payload }),
  listRules: () => apiRequest("/automation/rules"),
  createRule: (payload) =>
    apiRequest("/automation/rules", { method: "POST", body: payload }),
  updateRule: (ruleId, payload) =>
    apiRequest(`/automation/rules/${ruleId}`, { method: "PATCH", body: payload }),
  toggleRule: (ruleId, isActive) =>
    apiRequest(`/automation/rules/${ruleId}/toggle`, {
      method: "PATCH",
      body: { isActive },
    }),
  deleteRule: (ruleId) =>
    apiRequest(`/automation/rules/${ruleId}`, { method: "DELETE" }),
  listExecutions: (query = {}) =>
    apiRequest("/automation/executions", { query }),
  processFollowUpReminders: () =>
    apiRequest("/automation/followups/process", { method: "POST" }),
};
