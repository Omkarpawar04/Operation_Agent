import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { RecommendationReview } from "../components/resume/RecommendationReview";
import { optimizationRecommendationSchema, ApiError, listResumes } from "../lib/api";

const jobSchema = z.object({
  id: z.string(), title: z.string(), raw_text: z.string(), resume_id: z.string().nullable(),
  analysis: z.object({
    job_title: z.string().nullable(), company_name: z.string().nullable(),
    required_skills: z.array(z.string()), preferred_skills: z.array(z.string()),
    responsibilities: z.array(z.string()), qualifications: z.array(z.string()),
    experience_expectations: z.array(z.string()), keywords: z.array(z.string()),
  }), created_at: z.string(), updated_at: z.string(),
});
type Job = z.infer<typeof jobSchema>;
const optSchema = z.object({
  row_version: z.number(), matching_skills: z.array(z.string()), missing_skills: z.array(z.string()),
  relevant_experience: z.array(z.string()), relevant_projects: z.array(z.string()),
  keyword_coverage: z.array(z.string()), recommendations: z.array(optimizationRecommendationSchema), score: z.number(),
});
async function request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/v1${path}`, init);
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try { message = (await response.json()).message || message; } catch { /* non JSON error */ }
    throw new ApiError(message, response.status, "request_failed");
  }
  return schema.parse(await response.json());
}

export function JobsPage() {
  const qc = useQueryClient();
  const jobs = useQuery({ queryKey: ["jobs"], queryFn: () => request("/jobs", z.array(jobSchema)) });
  const resumes = useQuery({ queryKey: ["resumes"], queryFn: listResumes });
  const [text, setText] = useState("");
  const [title, setTitle] = useState("Job description");
  const [resumeId, setResumeId] = useState("");
  const [selected, setSelected] = useState<Job | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [result, setResult] = useState<z.infer<typeof optSchema> | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function analyze() {
    setError(""); setNotice("");
    try {
      const job = await request(editingId ? `/jobs/${editingId}` : "/jobs", jobSchema, {
        method: editingId ? "PUT" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, raw_text: text, resume_id: resumeId || null }),
      });
      setSelected(job); setText(""); setEditingId(null);
      await qc.invalidateQueries({ queryKey: ["jobs"] });
    } catch (err) { setError(err instanceof Error ? err.message : "Analysis failed"); }
  }

  async function optimize(job: Job) {
    if (!resumeId) { setError("Select a resume to compare."); return; }
    setError(""); setNotice("");
    try { setResult(await request(`/jobs/${job.id}/optimize/${resumeId}`, optSchema, { method: "POST" })); }
    catch (err) { setError(err instanceof Error ? err.message : "Comparison failed"); }
  }

  async function remove(job: Job) {
    try {
      const response = await fetch(`/api/v1/jobs/${job.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error(`Delete failed (${response.status})`);
      if (selected?.id === job.id) { setSelected(null); setResult(null); }
      await qc.invalidateQueries({ queryKey: ["jobs"] });
    } catch (err) { setError(err instanceof Error ? err.message : "Delete failed"); }
  }

  return <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
    <section>
      <h1 className="text-2xl font-semibold">Job description analyzer</h1>
      <p className="mt-1 text-sm text-ink-soft">Extract requirements, then compare them with evidence in a saved resume.</p>
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      {notice && <p role="status" className="mt-3 text-sm">{notice}</p>}
      <label className="mt-5 block text-sm">Title<input value={title} onChange={e => setTitle(e.target.value)} className="mt-1 w-full rounded border border-line p-2" maxLength={200} /></label>
      <label className="mt-3 block text-sm">Job description<textarea value={text} onChange={e => setText(e.target.value)} rows={10} className="mt-1 w-full rounded border border-line p-3" minLength={50} maxLength={30000} placeholder="Paste the full job description" /></label>
      <button onClick={analyze} disabled={text.trim().length < 50} className="mt-3 rounded bg-accent px-4 py-2 text-white disabled:opacity-50">{editingId ? "Save and reanalyze" : "Analyze and save"}</button>
      {editingId && <button onClick={() => { setEditingId(null); setText(""); }} className="ml-2 rounded border border-line px-4 py-2">Cancel</button>}

      <h2 className="mt-8 font-semibold">Saved descriptions</h2>
      {jobs.isPending ? <p>Loading…</p> : jobs.error ? <p role="alert">{jobs.error.message}</p> : jobs.data?.length ? jobs.data.map(job => <article key={job.id} className="mt-3 rounded border border-line bg-surface p-4">
        <button className="font-medium text-accent" onClick={() => { setSelected(job); setResult(null); if (job.resume_id) setResumeId(job.resume_id); }}>{job.analysis.job_title || job.title}{job.analysis.company_name ? ` · ${job.analysis.company_name}` : ""}</button>
        <p className="mt-2 text-sm">Required: {job.analysis.required_skills.join(", ") || "Not specified"}</p>
        <button className="mt-2 text-xs underline" onClick={() => { setEditingId(job.id); setTitle(job.title); setText(job.raw_text); setResumeId(job.resume_id || ""); }}>Edit</button>
        <button className="ml-4 mt-2 text-xs text-danger underline" onClick={() => remove(job)}>Delete</button>
      </article>) : <p className="mt-2 text-sm text-ink-soft">No saved job descriptions yet.</p>}
    </section>

    <aside className="h-fit rounded-lg border border-line bg-surface p-4">
      <label className="block text-sm">Compare with resume<select className="mt-1 w-full rounded border border-line p-2" value={resumeId} onChange={e => setResumeId(e.target.value)}><option value="">Choose a resume</option>{resumes.data?.map(r => <option value={r.id} key={r.id}>{r.title}</option>)}</select></label>
      {selected && <>
        <h2 className="mt-5 font-semibold">{selected.analysis.job_title || selected.title}</h2>
        {selected.analysis.company_name && <p className="text-sm">{selected.analysis.company_name}</p>}
        <AnalysisList title="Required skills" items={selected.analysis.required_skills} />
        <AnalysisList title="Preferred skills" items={selected.analysis.preferred_skills} />
        <AnalysisList title="Responsibilities" items={selected.analysis.responsibilities} />
        <AnalysisList title="Qualifications" items={selected.analysis.qualifications} />
        <AnalysisList title="Experience expectations" items={selected.analysis.experience_expectations} />
        <AnalysisList title="Keywords" items={selected.analysis.keywords} />
        <button onClick={() => optimize(selected)} className="mt-4 rounded bg-accent px-3 py-2 text-white">Compare resume</button>
      </>}
      {result && <div className="mt-4 border-t border-line pt-4">
        <h3 className="font-semibold">Compatibility estimate: {result.score}%</h3>
        <p className="mt-1 text-xs text-ink-soft">Share of extracted required, preferred and keyword terms found in resume text. This does not verify proficiency or predict hiring outcomes.</p>
        <AnalysisList title="Matched terms" items={result.matching_skills} />
        <AnalysisList title="Not demonstrated in text" items={result.missing_skills} />
        <AnalysisList title="Relevant experience" items={result.relevant_experience} />
        <AnalysisList title="Relevant projects" items={result.relevant_projects} />
        <h3 className="mt-4 font-semibold">Review recommendations</h3>
        <p className="text-xs text-ink-soft">Only existing resume evidence is offered for rewriting. Each accepted item creates a new version; after accepting one, compare again before reviewing the remaining items.</p>
        {result.recommendations.length ? result.recommendations.map(rec => <RecommendationReview key={rec.id} jobId={selected!.id} resumeId={resumeId} rowVersion={result.row_version} recommendation={rec} onAccepted={() => { setResult(null); setNotice("Recommendation saved as a new version. Run the comparison again to refresh the remaining recommendations."); void qc.invalidateQueries({ queryKey: ["resume", resumeId] }); void qc.invalidateQueries({ queryKey: ["versions", resumeId] }); }} />) : <p className="mt-2 text-sm text-ink-soft">No matching resume text is available to propose a grounded rewrite.</p>}
      </div>}
    </aside>
  </div>;
}

function AnalysisList({ title, items }: { title: string; items: string[] }) {
  return <div className="mt-3"><h3 className="text-sm font-semibold">{title}</h3>{items.length ? <ul className="mt-1 list-disc pl-5 text-sm">{items.map((item, i) => <li key={`${item}-${i}`}>{item}</li>)}</ul> : <p className="text-xs text-ink-soft">Not found</p>}</div>;
}
