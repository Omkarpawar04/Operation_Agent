import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { ResumePreview, getSections, type ResumeTemplate } from "../components/resume/ResumePreview";
import { ApiError, getResume, getVersion, getVersions, restoreVersion, saveResume, suggestText } from "../lib/api";
import { useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { StructuredEditor } from "../components/resume/StructuredEditor";
import { resumeDataSchema, type ResumeData } from "../lib/schemas";

function jumpTo(id: string) {
  document.getElementById(`section-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

export function WorkspacePage() {
  const { id = "" } = useParams();
  const { data, isPending, error } = useQuery({
    queryKey: ["resume", id],
    queryFn: () => getResume(id),
    retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 2,
  });
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Awaited<ReturnType<typeof getResume>> | null>(null);
  const [suggestion, setSuggestion] = useState<{original:string;suggestion:string}|null>(null);
  const [suggestionTarget, setSuggestionTarget] = useState("summary");
  const [historical, setHistorical] = useState<{version: number; data: ResumeData} | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [template, setTemplate] = useState<ResumeTemplate>("classic");
  const [exporting, setExporting] = useState(false);
  const versions = useQuery({ queryKey: ["versions", id], queryFn: () => getVersions(id), enabled: !!data });
  useEffect(() => { if (data) setDraft(data); }, [data]);
  useEffect(() => { const warn = (e: BeforeUnloadEvent) => { if (draft && data && JSON.stringify(draft.data) !== JSON.stringify(data.data)) { e.preventDefault(); e.returnValue = ""; } }; window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn); }, [draft, data]);

  if (isPending) return <p className="text-ink-soft">Loadingâ€¦</p>;
  if (error) {
    return (
      <div role="alert" className="rounded-md bg-danger-soft p-4 text-sm text-danger">
        {error instanceof ApiError && error.status === 404
          ? "This resume does not exist (it may have been deleted)."
          : error.message}{" "}
        <Link to="/" className="font-medium underline">
          Back to dashboard
        </Link>
      </div>
    );
  }

  const current = draft ?? data;
  const d = current.data;
  const dirty = JSON.stringify(d) !== JSON.stringify(data.data);
  const sections = getSections(d);
  const warnings = d.warnings;
  async function exportResume(format: "pdf" | "docx") {
    if (dirty) { setStatus("Save changes before exporting so the file matches the preview."); return; }
    setExporting(true); setStatus("Preparing export...");
    try { const response=await fetch(`/api/v1/resumes/${encodeURIComponent(id)}/export?format=${format}&template=${template}`); if(!response.ok) throw new Error("Export failed."); const blob=await response.blob(); const url=URL.createObjectURL(blob); const a=document.createElement("a"); a.href=url; a.download=`resume.${format}`; a.click(); URL.revokeObjectURL(url); setStatus("Export ready"); }
    catch(e){setStatus(e instanceof Error?e.message:"Export failed")} finally{setExporting(false)}
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <Link to="/" className="text-sm text-accent" onClick={event => { if (dirty && !confirm("Discard unsaved changes and leave this resume?")) event.preventDefault(); }}>
            â† Dashboard
          </Link>
          <h1 className="text-2xl font-semibold">{data.title}</h1>
        </div>
        <p className="text-xs text-ink-soft">Version {data.current_version_number} · {status || (dirty ? "Unsaved changes" : "All changes saved")}</p>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded border border-line bg-surface p-3"><label className="text-sm">Template <select aria-label="Resume template" value={template} onChange={e=>setTemplate(e.target.value as ResumeTemplate)} className="ml-2 rounded border border-line p-2"><option value="classic">Classic professional</option><option value="modern">Modern professional</option><option value="minimal">Minimal</option><option value="technical">Technical</option></select></label><button disabled={exporting} onClick={()=>exportResume("pdf")} className="rounded bg-accent px-3 py-2 text-sm text-white">Export PDF</button><button disabled={exporting} onClick={()=>exportResume("docx")} className="rounded border border-line px-3 py-2 text-sm">Export DOCX</button></div>

      <section className="mb-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <StructuredEditor data={d} onChange={updated => setDraft({ ...current, data: updated })} />
        <aside className="space-y-3 rounded-lg border border-line bg-surface p-4">
          <div className="flex flex-wrap gap-2">
            <button className="rounded bg-accent px-4 py-2 text-white disabled:opacity-50" disabled={busy || !dirty} onClick={async () => { const validated=resumeDataSchema.safeParse(d); if (!validated.success) { setStatus(`Please correct ${validated.error.issues.length} invalid field(s).`); return; } setBusy(true); setStatus("Saving..."); try { const saved = await saveResume(id, validated.data, current.row_version); setDraft(saved); await qc.invalidateQueries({queryKey:["resume",id]}); await qc.invalidateQueries({queryKey:["versions",id]}); setStatus("Saved"); } catch (e) { setStatus(e instanceof Error ? e.message : "Save failed"); } finally { setBusy(false); } }}>Save changes</button>
            <select aria-label="Suggestion content" className="rounded border border-line p-2" value={suggestionTarget} onChange={e => setSuggestionTarget(e.target.value)}><option value="summary">Professional summary</option>{d.experience.map((x,i)=>x.bullets.map((b,j)=><option key={`${b.id}`} value={`experience:${i}:${j}`}>{x.title || x.company || "Experience"} · bullet {j+1}</option>))}{d.projects.map((x,i)=><option key={x.id} value={`project:${i}`}>{x.name || "Project"} · description</option>)}</select>
            <button className="rounded border border-line px-3 py-2" disabled={busy} onClick={async () => { const parts=suggestionTarget.split(":"); const original=suggestionTarget==="summary"?(d.summary||""):parts[0]==="experience"?(d.experience[Number(parts[1])]?.bullets[Number(parts[2])]?.text||""):(d.projects[Number(parts[1])]?.description||""); if (!original.trim()) { setStatus("Add content before requesting a suggestion."); return; } setBusy(true); setStatus("Generating suggestion..."); try { setSuggestion(await suggestText(original)); setStatus(""); } catch (e) { setStatus(e instanceof Error ? e.message : "Suggestion failed"); } finally { setBusy(false); } }}>Suggest selected content</button>
          </div>
          {status && <p role="status" className="text-sm">{status}</p>}
          {suggestion && <div className="space-y-3"><h2 className="font-semibold">AI suggestion · review before applying</h2><label className="block text-sm">Original<textarea readOnly className="mt-1 w-full rounded border border-line p-2" value={suggestion.original}/></label><label className="block text-sm">Proposed<textarea className="mt-1 w-full rounded border border-line p-2" value={suggestion.suggestion} onChange={e => setSuggestion({...suggestion,suggestion:e.target.value})}/></label><button className="rounded bg-accent px-3 py-1 text-white" onClick={() => { const parts=suggestionTarget.split(":"); let updated=d; if(suggestionTarget==="summary") updated={...d,summary:suggestion.suggestion}; else if(parts[0]==="experience") updated={...d,experience:d.experience.map((x,i)=>i===Number(parts[1])?{...x,bullets:x.bullets.map((b,j)=>j===Number(parts[2])?{...b,text:suggestion.suggestion}:b)}:x)}; else updated={...d,projects:d.projects.map((x,i)=>i===Number(parts[1])?{...x,description:suggestion.suggestion}:x)}; setDraft({...current,data:updated}); setSuggestion(null); }}>Accept suggestion</button> <button className="rounded border border-line px-3 py-1" onClick={() => setSuggestion(null)}>Reject</button></div>}
          <div><h2 className="font-semibold">Version history</h2>{versions.isPending ? <p className="text-sm">Loading versions...</p> : versions.error ? <p role="alert" className="text-sm text-danger">Could not load version history.</p> : <div className="mt-2 space-y-2">{(versions.data ?? []).map(v => <div key={v.version_number} className="flex items-center justify-between gap-2 text-sm"><span>v{v.version_number} · {v.kind} · {new Date(v.created_at).toLocaleString()}</span><span className="flex gap-2"><button className="underline" onClick={async () => { const old = await getVersion(id, v.version_number); setHistorical({version: old.version_number, data: old.data}); }}>Inspect</button><button className="underline" onClick={async () => { if (confirm(`Restore version ${v.version_number}? This creates a new version.`)) { const restored = await restoreVersion(id, v.version_number); setDraft(restored); await qc.invalidateQueries({queryKey:["resume",id]}); await qc.invalidateQueries({queryKey:["versions",id]}); } }}>Restore</button></span></div>)}</div>}</div>
        </aside>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid gap-4 md:grid-cols-[150px_minmax(0,1fr)]">
          <nav aria-label="Sections" className="md:sticky md:top-4 md:self-start">
            <ul className="flex flex-wrap gap-2 md:block md:space-y-1">
              {sections.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => jumpTo(s.id)}
                    className="w-full rounded-md px-2 py-1 text-left text-sm text-ink-soft hover:bg-accent-soft hover:text-accent"
                  >
                    {s.label}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <ResumePreview data={d} template={template} />
        </div>

        <aside aria-label="Import review" className="space-y-4 lg:sticky lg:top-4 lg:self-start">
          <section className="rounded-lg border border-line bg-surface p-4">
            <h2 className="text-sm font-semibold">Import review</h2>
            {warnings.length === 0 ? (
              <p className="mt-2 text-sm text-ink-soft">No parsing warnings.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {warnings.map((w) => (
                  <li key={w.id} className="rounded-md bg-warn-soft p-2 text-sm text-warn">
                    {w.section ? <span className="font-medium capitalize">{w.section}: </span> : null}
                    {w.message}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="rounded-lg border border-line bg-surface p-4 text-sm">
            <h2 className="font-semibold">Source</h2>
            <dl className="mt-2 space-y-1 text-ink-soft">
              <div className="flex justify-between gap-2">
                <dt>File</dt>
                <dd className="truncate text-ink">{d.source.original_filename ?? "â€”"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>Type</dt>
                <dd className="text-ink">{d.source.file_type?.toUpperCase() ?? "â€”"}</dd>
              </div>
              {d.source.page_count ? (
                <div className="flex justify-between gap-2">
                  <dt>Pages</dt>
                  <dd className="text-ink">{d.source.page_count}</dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-2">
                <dt>Parsed with</dt>
                <dd className="truncate text-ink">{d.source.model ?? "â€”"}</dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>
      {historical && <div role="dialog" aria-label={`Version ${historical.version} preview`} className="fixed inset-0 z-20 overflow-auto bg-black/40 p-4"><div className="mx-auto max-w-4xl rounded-lg bg-surface p-4"><div className="mb-3 flex justify-between"><h2 className="font-semibold">Version {historical.version} preview</h2><button className="underline" onClick={() => setHistorical(null)}>Close</button></div><ResumePreview data={historical.data} template={template}/></div></div>}
    </div>
  );
}
