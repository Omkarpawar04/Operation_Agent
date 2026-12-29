import { apiRequest } from "../client.js";

export const teamsApi = {
  create: (payload) => apiRequest("/teams", { method: "POST", body: payload }),
  list: () => apiRequest("/teams"),
  getById: (id) => apiRequest(`/teams/${id}`),
  addMember: (teamId, employeeId) =>
    apiRequest(`/teams/${teamId}/members`, {
      method: "POST",
      body: { employeeId },
    }),
  removeMember: (teamId, employeeId) =>
    apiRequest(`/teams/${teamId}/members/${employeeId}`, { method: "DELETE" }),
  assignLeader: (teamId, employeeId) =>
    apiRequest(`/teams/${teamId}/leader`, {
      method: "PATCH",
      body: { employeeId },
    }),
};
