const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api/v1"
).replace(/\/$/, "");

const TOKEN_STORAGE_KEY = "crm_jwt_token";
const USER_STORAGE_KEY = "crm_auth_user";

export const getStoredAuth = () => {
  try {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    const rawUser = localStorage.getItem(USER_STORAGE_KEY);
    if (!token || !rawUser) return null;
    return { token, user: JSON.parse(rawUser) };
  } catch {
    return null;
  }
};

export const setStoredAuth = (token, user) => {
  localStorage.setItem(TOKEN_STORAGE_KEY, token);
  localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
};

export const clearStoredAuth = () => {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  localStorage.removeItem(USER_STORAGE_KEY);
};

async function request(path, { method = "GET", body, query } = {}) {
  const token = localStorage.getItem(TOKEN_STORAGE_KEY);
  const url = new URL(`${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`);
  if (query) {
    Object.entries(query).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v).trim() !== "") {
        url.searchParams.set(k, String(v));
      }
    });
  }

  const res = await fetch(url.toString(), {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(json.message || "Request failed.");
    err.status = res.status;
    throw err;
  }
  return json;
}

export const crmApi = {
  async login({ organizationSlug, email, password }) {
    const res = await request("/auth/login", {
      method: "POST",
      body: { organizationSlug, email, password },
    });
    setStoredAuth(res.data.token, res.data.user);
    return res.data;
  },

  fetchUsers() {
    return request("/users", { query: { limit: 100 } });
  },

  fetchConversations(query) {
    return request("/whatsapp/conversations", { query });
  },

  fetchMessages(conversationId, query) {
    return request(`/whatsapp/conversations/${conversationId}/messages`, {
      query,
    });
  },

  markConversationRead(conversationId) {
    return request(`/whatsapp/conversations/${conversationId}/read`, {
      method: "POST",
    });
  },

  sendTextMessage(conversationId, { content, clientMessageId }) {
    return request(`/whatsapp/conversations/${conversationId}/messages`, {
      method: "POST",
      body: { type: "TEXT", content, clientMessageId },
    });
  },

  sendTemplateMessage(conversationId, { templateId, parameters, clientMessageId }) {
    return request(`/whatsapp/conversations/${conversationId}/template`, {
      method: "POST",
      body: { templateId, parameters, clientMessageId },
    });
  },

  fetchApprovedTemplates(whatsappAccountId) {
    return request("/whatsapp/templates", {
      query: { approvalStatus: "APPROVED", whatsappAccountId, limit: 50 },
    });
  },

  assignConversation(conversationId, assignedToId, note) {
    return request(`/whatsapp/conversations/${conversationId}/assign`, {
      method: "PATCH",
      body: { assignedToId, ...(note ? { note } : {}) },
    });
  },

  fetchAssignmentHistory(conversationId) {
    return request(`/whatsapp/conversations/${conversationId}/assignments`);
  },

  linkLeadToConversation(conversationId) {
    return request(`/whatsapp/conversations/${conversationId}/link-lead`, {
      method: "POST",
    });
  },

  updateConversationStatus(conversationId, status) {
    return request(`/whatsapp/conversations/${conversationId}/status`, {
      method: "PATCH",
      body: { status },
    });
  },

  updateLead(leadId, patch) {
    return request(`/leads/${leadId}`, { method: "PATCH", body: patch });
  },

  fetchLeadFollowUps(leadId) {
    return request("/followups", { query: { leadId, limit: 20 } });
  },

  createFollowUp(payload) {
    return request("/followups", { method: "POST", body: payload });
  },

  fetchLeadActivities(leadId, query = {}) {
    return request(`/leads/${leadId}/activities`, { query });
  },

  initiateCall(payload) {
    return request("/calling/initiate", { method: "POST", body: payload });
  },

  updateCallOutcome(callId, payload) {
    return request(`/calling/${callId}/outcome`, {
      method: "PATCH",
      body: payload,
    });
  },

  fetchLeadCalls(leadId, limit = 15) {
    return request("/calling", { query: { leadId, limit } });
  },

  updateFollowUp(followUpId, payload) {
    return request(`/followups/${followUpId}`, {
      method: "PATCH",
      body: payload,
    });
  },

  completeFollowUp(followUpId, outcome) {
    return request(`/followups/${followUpId}/complete`, {
      method: "PATCH",
      body: { outcome },
    });
  },

  cancelFollowUp(followUpId) {
    return request(`/followups/${followUpId}/cancel`, { method: "PATCH" });
  },

  fetchDashboardStats() {
    return request("/dashboard");
  },

  fetchTeams() {
    return request("/teams");
  },

  fetchDistributionSettings() {
    return request("/automation/distribution");
  },

  updateDistributionSettings(payload) {
    return request("/automation/distribution", {
      method: "PATCH",
      body: payload,
    });
  },

  fetchAutomationRules() {
    return request("/automation/rules");
  },

  createAutomationRule(payload) {
    return request("/automation/rules", { method: "POST", body: payload });
  },

  updateAutomationRule(ruleId, payload) {
    return request(`/automation/rules/${ruleId}`, {
      method: "PATCH",
      body: payload,
    });
  },

  toggleAutomationRule(ruleId, isActive) {
    return request(`/automation/rules/${ruleId}/toggle`, {
      method: "PATCH",
      body: { isActive },
    });
  },

  deleteAutomationRule(ruleId) {
    return request(`/automation/rules/${ruleId}`, { method: "DELETE" });
  },

  fetchAutomationExecutions(query = {}) {
    return request("/automation/executions", { query });
  },

  processFollowUpReminders() {
    return request("/automation/followups/process", { method: "POST" });
  },

  fetchNotifications(query = {}) {
    return request("/notifications", { query });
  },

  fetchUnreadNotificationCount() {
    return request("/notifications/unread-count");
  },

  markNotificationRead(id) {
    return request(`/notifications/${id}/read`, { method: "PATCH" });
  },

  markAllNotificationsRead() {
    return request("/notifications/read-all", { method: "PATCH" });
  },

  dismissNotification(id) {
    return request(`/notifications/${id}`, { method: "DELETE" });
  },

  fetchNotificationPreferences() {
    return request("/notifications/preferences");
  },

  updateNotificationPreferences(payload) {
    return request("/notifications/preferences", {
      method: "PATCH",
      body: payload,
    });
  },

  fetchReportsOverview(query = {}) {
    return request("/reports/overview", { query });
  },

  async downloadReportCsv(type, query = {}) {
    const token = getStoredToken();
    const url = buildUrl("/reports/export", { ...query, type });
    const res = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new Error(`Export failed (${res.status})`);
    }
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = `${type}-report.csv`;
    a.click();
    URL.revokeObjectURL(objectUrl);
  },

  fetchOrganizationSettings() {
    return request("/settings/organization");
  },

  updateOrganizationProfile(payload) {
    return request("/settings/organization", { method: "PATCH", body: payload });
  },

  updateOperationalSettings(payload) {
    return request("/settings/operational", { method: "PATCH", body: payload });
  },

  fetchRolesAndPermissions() {
    return request("/settings/roles");
  },

  createCustomRole(payload) {
    return request("/settings/roles", { method: "POST", body: payload });
  },

  updateRolePermissions(roleId, permissionKeys) {
    return request(`/settings/roles/${roleId}/permissions`, {
      method: "PATCH",
      body: { permissionKeys },
    });
  },

  fetchSettingsAuditLogs() {
    return request("/settings/audit-logs");
  },

  createEmployee(payload) {
    return request("/users", { method: "POST", body: payload });
  },

  updateEmployee(employeeId, payload) {
    return request(`/users/${employeeId}`, { method: "PATCH", body: payload });
  },

  resetEmployeePassword(employeeId, newPassword) {
    return request(`/users/${employeeId}/reset-password`, {
      method: "PATCH",
      body: { newPassword },
    });
  },

  fetchCallingSettings() {
    return request("/calling/settings");
  },

  updateCallingSettings(payload) {
    return request("/calling/settings", { method: "PATCH", body: payload });
  },

  fetchAuditLogs(query = {}) {
    return request("/audit-logs", { query });
  },

  fetchAuditLogById(id) {
    return request(`/audit-logs/${id}`);
  },

  async globalSearch(q, { page = 1, limit = 10, signal } = {}) {
    const token = getStoredToken();
    const url = buildUrl("/search", { q, page, limit });
    const res = await fetch(url, {
      signal,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.message || `Search failed (${res.status})`);
    }
    return payload;
  },
};
