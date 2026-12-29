import { z } from "zod";
import { globalSearch } from "./search.service.js";

const searchQuerySchema = z.object({
  q: z
    .string({ required_error: "Search query 'q' is required." })
    .trim()
    .min(1, "Search query 'q' must not be empty.")
    .max(100, "Search query 'q' must be at most 100 characters."),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export const searchAll = async (req, res) => {
  try {
    const parsed = searchQuerySchema.parse(req.query);
    const data = await globalSearch(parsed, req.user);
    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    const status = error.name === "ZodError" ? 400 : error.statusCode || 500;
    return res.status(status).json({
      success: false,
      message:
        error.name === "ZodError"
          ? error.issues[0]?.message || "Invalid search parameters."
          : error.message || "Unable to execute global search.",
    });
  }
};
