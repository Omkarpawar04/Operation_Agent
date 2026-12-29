import { apiRequest } from "../client.js";

export const dashboardApi = {
  getStats: () => apiRequest("/dashboard"),
};
