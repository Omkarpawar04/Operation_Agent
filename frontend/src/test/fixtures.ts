// Explicit test fixtures only — never imported by application code.
import type { ResumeData, ResumeDetail } from "../lib/schemas";

export const sampleData: ResumeData = {
  schema_version: 1,
  personal: {
    full_name: "Jane Doe",
    headline: null,
    email: "jane.doe@example.com",
    phone: "+1 415 555 0134",
    location: "San Francisco, CA",
    links: [{ label: "GitHub", url: "https://github.com/janedoe" }],
  },
  summary: "Backend engineer with experience building data pipelines.",
  experience: [
    {
      id: "e1",
      company: "Acme Corp",
      title: "Senior Engineer",
      location: null,
      dates: { start: "Jan 2020", end: null, is_current: true },
      bullets: [{ id: "b1", text: "Reduced pipeline latency by 40% across 12 services." }],
    },
  ],
  projects: [],
  education: [
    {
      id: "ed1",
      institution: "State University",
      degree: "BSc",
      field_of_study: "Computer Science",
      location: null,
      dates: { start: "2012", end: "2016", is_current: false },
      grade: null,
      details: [],
    },
  ],
  skills: [{ id: "s1", category: "Languages", skills: ["Python", "SQL"] }],
  certifications: [],
  additional_sections: [
    { id: "a1", heading: "Volunteering", items: [{ id: "v1", text: "Mentor at Code Club" }] },
  ],
  unclassified: [{ id: "u1", text: "Stray line the parser could not place" }],
  source: {
    original_filename: "jane.pdf",
    file_type: "pdf",
    page_count: 1,
    extracted_char_count: 500,
    parser: "pymupdf",
    model: "fake-model",
  },
  warnings: [{ id: "w1", severity: "warning", section: "experience", message: "Check dates." }],
};

export const sampleDetail: ResumeDetail = {
  id: "11111111-1111-1111-1111-111111111111",
  title: "Jane Doe",
  source_filename: "jane.pdf",
  source_file_type: "pdf",
  current_version_number: 1,
  row_version: 1,
  created_at: "2026-12-08T10:00:00Z",
  updated_at: "2026-12-08T10:00:00Z",
  data: sampleData,
};

export const sampleSummary = {
  id: sampleDetail.id,
  title: "Jane Doe",
  source_filename: "jane.pdf",
  source_file_type: "pdf",
  current_version_number: 1,
  created_at: sampleDetail.created_at,
  updated_at: sampleDetail.updated_at,
  full_name: "Jane Doe",
  warning_count: 1,
};
