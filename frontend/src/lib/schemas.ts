// Zod mirror of the backend resume schema (schema_version 1). API responses are validated
// at the boundary so a backend/frontend mismatch fails loudly instead of rendering garbage.
import { z } from "zod";

const link = z.object({ label: z.string().nullish(), url: z.string() });
const dates = z.object({
  start: z.string().nullish(),
  end: z.string().nullish(),
  is_current: z.boolean().default(false),
});
const bullet = z.object({ id: z.string(), text: z.string() });

export const resumeDataSchema = z.object({
  schema_version: z.number(),
  personal: z.object({
    full_name: z.string().nullish(),
    headline: z.string().nullish(),
    email: z.string().nullish(),
    phone: z.string().nullish(),
    location: z.string().nullish(),
    links: z.array(link),
  }),
  summary: z.string().nullish(),
  experience: z.array(
    z.object({
      id: z.string(),
      company: z.string().nullish(),
      title: z.string().nullish(),
      location: z.string().nullish(),
      dates,
      bullets: z.array(bullet),
    }),
  ),
  projects: z.array(
    z.object({
      id: z.string(),
      name: z.string().nullish(),
      description: z.string().nullish(),
      technologies: z.array(z.string()),
      links: z.array(link),
      dates,
      bullets: z.array(bullet),
    }),
  ),
  education: z.array(
    z.object({
      id: z.string(),
      institution: z.string().nullish(),
      degree: z.string().nullish(),
      field_of_study: z.string().nullish(),
      location: z.string().nullish(),
      dates,
      grade: z.string().nullish(),
      details: z.array(bullet),
    }),
  ),
  skills: z.array(
    z.object({ id: z.string(), category: z.string().nullish(), skills: z.array(z.string()) }),
  ),
  certifications: z.array(
    z.object({
      id: z.string(),
      name: z.string().nullish(),
      issuer: z.string().nullish(),
      date: z.string().nullish(),
      credential_url: z.string().nullish(),
    }),
  ),
  additional_sections: z.array(
    z.object({ id: z.string(), heading: z.string(), items: z.array(bullet) }),
  ),
  unclassified: z.array(bullet),
  source: z.object({
    original_filename: z.string().nullish(),
    file_type: z.enum(["pdf", "docx"]).nullish(),
    page_count: z.number().nullish(),
    extracted_char_count: z.number().nullish(),
    parser: z.string().nullish(),
    model: z.string().nullish(),
  }),
  warnings: z.array(
    z.object({
      id: z.string(),
      severity: z.enum(["info", "warning"]),
      section: z.string().nullish(),
      message: z.string(),
    }),
  ),
});
export type ResumeData = z.infer<typeof resumeDataSchema>;

export const resumeSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  source_filename: z.string().nullable(),
  source_file_type: z.string().nullable(),
  current_version_number: z.number(),
  created_at: z.string(),
  updated_at: z.string(),
  full_name: z.string().nullable(),
  warning_count: z.number(),
});
export type ResumeSummary = z.infer<typeof resumeSummarySchema>;

export const resumeDetailSchema = z.object({
  id: z.string(),
  title: z.string(),
  source_filename: z.string().nullable(),
  source_file_type: z.string().nullable(),
  current_version_number: z.number(),
  row_version: z.number(),
  created_at: z.string(),
  updated_at: z.string(),
  data: resumeDataSchema,
});
export type ResumeDetail = z.infer<typeof resumeDetailSchema>;
