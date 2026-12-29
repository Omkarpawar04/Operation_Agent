import { apiRequest } from "../client.js";

export const whatsappApi = {
  listAccounts: () => apiRequest("/whatsapp/accounts"),
  listConversations: (query = {}) =>
    apiRequest("/whatsapp/conversations", { query }),
  getConversation: (conversationId) =>
    apiRequest(`/whatsapp/conversations/${conversationId}`),
  createOrGetConversation: (payload) =>
    apiRequest("/whatsapp/conversations", { method: "POST", body: payload }),
  listMessages: (conversationId, query = {}) =>
    apiRequest(`/whatsapp/conversations/${conversationId}/messages`, { query }),
  sendText: (conversationId, content, clientMessageId) =>
    apiRequest(`/whatsapp/conversations/${conversationId}/messages`, {
      method: "POST",
      body: { type: "TEXT", content, clientMessageId },
    }),
  sendTemplate: (conversationId, payload) =>
    apiRequest(`/whatsapp/conversations/${conversationId}/template`, {
      method: "POST",
      body: payload,
    }),
  markRead: (conversationId) =>
    apiRequest(`/whatsapp/conversations/${conversationId}/read`, {
      method: "POST",
    }),
  assignConversation: (conversationId, assignedToId, note) =>
    apiRequest(`/whatsapp/conversations/${conversationId}/assign`, {
      method: "PATCH",
      body: { assignedToId, ...(note ? { note } : {}) },
    }),
  getAssignmentHistory: (conversationId) =>
    apiRequest(`/whatsapp/conversations/${conversationId}/assignments`),
  linkLead: (conversationId) =>
    apiRequest(`/whatsapp/conversations/${conversationId}/link-lead`, {
      method: "POST",
    }),
  updateStatus: (conversationId, status) =>
    apiRequest(`/whatsapp/conversations/${conversationId}/status`, {
      method: "PATCH",
      body: { status },
    }),
  listTemplates: (query = {}) => apiRequest("/whatsapp/templates", { query }),
};
