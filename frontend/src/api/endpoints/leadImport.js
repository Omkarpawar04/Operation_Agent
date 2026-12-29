import { apiRequest, downloadAuthorizedFile } from "../client.js";

export const leadImportApi = {
  upload: (formData) =>
    apiRequest("/lead-import/upload", {
      method: "POST",
      body: formData,
      timeoutMs: 60000,
    }),
  list: (query = {}) => apiRequest("/lead-import", { query }),
  getStatistics: () => apiRequest("/lead-import/statistics"),
  getById: (importId) => apiRequest(`/lead-import/${importId}`),
  getPreview: (importId) => apiRequest(`/lead-import/${importId}/preview`),
  saveMapping: (importId, columnMapping) =>
    apiRequest(`/lead-import/${importId}/mapping`, {
      method: "PATCH",
      body: { columnMapping },
    }),
  validate: (importId) =>
    apiRequest(`/lead-import/${importId}/validate`, { method: "POST" }),
  execute: (importId) =>
    apiRequest(`/lead-import/${importId}/execute`, {
      method: "POST",
      timeoutMs: 60000,
    }),
  getErrors: (importId, query = {}) =>
    apiRequest(`/lead-import/${importId}/errors`, { query }),
  downloadErrorReport: (importId, format = "xlsx") =>
    downloadAuthorizedFile(
      `/lead-import/${importId}/errors/download`,
      { format },
      `import-errors-${importId}.${format}`
    ),
};
