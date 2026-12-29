import { apiRequest } from "../client.js";

export const searchApi = {
  global: (q, { page = 1, limit = 10, signal } = {}) =>
    apiRequest("/search", {
      query: { q, page, limit },
      signal,
    }),
};
