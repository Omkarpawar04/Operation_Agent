import { apiRequest, downloadAuthorizedFile } from "../client.js";

export const reportsApi = {
  getOverview: (query = {}) => apiRequest("/reports/overview", { query }),
  exportCsv: (type, query = {}) =>
    downloadAuthorizedFile(
      "/reports/export",
      { ...query, type },
      `${type}-report.csv`
    ),
};
