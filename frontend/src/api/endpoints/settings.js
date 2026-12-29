import { apiRequest } from "../client.js";

export const settingsApi = {
  getOrganization: () => apiRequest("/settings/organization"),
  updateOrganization: (payload) =>
    apiRequest("/settings/organization", { method: "PATCH", body: payload }),
  updateOperational: (payload) =>
    apiRequest("/settings/operational", { method: "PATCH", body: payload }),
  listRoles: () => apiRequest("/settings/roles"),
  createRole: (payload) =>
    apiRequest("/settings/roles", { method: "POST", body: payload }),
  updateRolePermissions: (roleId, permissionKeys) =>
    apiRequest(`/settings/roles/${roleId}/permissions`, {
      method: "PATCH",
      body: { permissionKeys },
    }),
  getAuditLogs: (query = {}) => apiRequest("/settings/audit-logs", { query }),
};
