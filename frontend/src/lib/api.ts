import { z } from "zod";
import {
  resumeDetailSchema,
  resumeSummarySchema,
  resumeDataSchema,
  type ResumeDetail,
  type ResumeSummary,
} from "./schemas";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const ALLOWED_EXTENSIONS = [".pdf", ".docx"] as const;

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, init);
  } catch {
    throw new ApiError("Could not reach the server. Is the backend running?", 0, "network_error");
  }
  if (!res.ok) {
    let message = `Request failed (${res.status}).`;
    let code = "http_error";
    try {
      const body = (await res.json()) as { code?: string; message?: string };
      if (body.message) message = body.message;
      if (body.code) code = body.code;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(message, res.status, code);
  }
  return schema.parse(await res.json());
}

export const listResumes = (): Promise<ResumeSummary[]> =>
  request("/resumes", z.array(resumeSummarySchema));

export const getResume = (id: string): Promise<ResumeDetail> =>
  request(`/resumes/${encodeURIComponent(id)}`, resumeDetailSchema);

export const saveResume = (id: string, data: ResumeDetail["data"], row_version: number): Promise<ResumeDetail> =>
  request(`/resumes/${encodeURIComponent(id)}`, resumeDetailSchema, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data, row_version }) });

export const suggestText = async (original: string, instruction?: string): Promise<{ original: string; suggestion: string }> => {
  const schema = z.object({ original: z.string(), suggestion: z.string() });
  return request("/resumes/suggest", schema, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ original, ...(instruction ? { instruction } : {}) }) });
};

export const optimizationRecommendationSchema = z.object({
  id: z.string(), requirement: z.string(), section: z.enum(["summary", "experience", "projects"]),
  field: z.enum(["summary", "bullet", "description"]), entry_id: z.string().nullable(),
  item_id: z.string().nullable(), evidence: z.string(),
});
export type OptimizationRecommendation = z.infer<typeof optimizationRecommendationSchema>;
export function applyOptimizationRecommendation(jobId: string, resumeId: string, recommendation: OptimizationRecommendation, rowVersion: number, proposedText: string): Promise<ResumeDetail> {
  return request(`/jobs/${encodeURIComponent(jobId)}/optimize/${encodeURIComponent(resumeId)}/recommendations/apply`, resumeDetailSchema, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ row_version: rowVersion, section: recommendation.section, field: recommendation.field,
      entry_id: recommendation.entry_id, item_id: recommendation.item_id,
      expected_evidence: recommendation.evidence, proposed_text: proposedText }),
  });
}

export const getVersions = (id: string) => request(`/resumes/${encodeURIComponent(id)}/versions`, z.array(z.object({ version_number: z.number(), kind: z.string(), created_at: z.string() })));
export const getVersion = (id: string, version: number) => request(`/resumes/${encodeURIComponent(id)}/versions/${version}`, z.object({ version_number: z.number(), kind: z.string(), created_at: z.string(), data: resumeDataSchema }));
export const restoreVersion = (id: string, version: number) => request(`/resumes/${encodeURIComponent(id)}/versions/${version}/restore`, resumeDetailSchema, { method: "POST" });

export function importResume(file: File, title?: string): Promise<ResumeDetail> {
  const form = new FormData();
  form.append("file", file);
  if (title?.trim()) form.append("title", title.trim());
  return request("/resumes/import", resumeDetailSchema, { method: "POST", body: form });
}

export async function deleteResume(id: string): Promise<void> {
  const res = await fetch(`/api/v1/resumes/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!res.ok) throw new ApiError(`Delete failed (${res.status}).`, res.status, "http_error");
}

/** Client-side pre-check for fast feedback. The backend remains the source of truth. */
export function validateFileClientSide(file: File): string | null {
  const name = file.name.toLowerCase();
  if (!ALLOWED_EXTENSIONS.some((ext) => name.endsWith(ext))) {
    return "Only PDF and DOCX files are supported.";
  }
  if (file.size === 0) return "This file is empty.";
  if (file.size > MAX_UPLOAD_BYTES) return "File is larger than the 5 MB limit.";
  return null;
}
