import { useRef, useState } from "react";
import { applyOptimizationRecommendation, suggestText, type OptimizationRecommendation } from "../../lib/api";

export function RecommendationReview({
  jobId, resumeId, rowVersion, recommendation, onAccepted,
}: {
  jobId: string; resumeId: string; rowVersion: number;
  recommendation: OptimizationRecommendation; onAccepted: () => void;
}) {
  const [proposal, setProposal] = useState("");
  const [state, setState] = useState<"new" | "loading" | "ready" | "applying" | "accepted" | "rejected" | "error">("new");
  const [error, setError] = useState("");
  const requestSequence = useRef(0);

  async function generate() {
    const sequence = ++requestSequence.current;
    setState("loading"); setError("");
    try {
      const result = await suggestText(
        recommendation.evidence,
        `For the job requirement “${recommendation.requirement}”, improve clarity and emphasis using only the facts in this exact resume evidence. Do not add skills, qualifications, achievements, metrics, dates, employers, or claims absent from the evidence.`,
      );
      if (sequence !== requestSequence.current) return;
      setProposal(result.suggestion); setState("ready");
    } catch (err) {
      if (sequence !== requestSequence.current) return;
      setError(err instanceof Error ? err.message : "Could not generate a proposal."); setState("error");
    }
  }

  async function accept() {
    setState("applying"); setError("");
    try {
      await applyOptimizationRecommendation(jobId, resumeId, recommendation, rowVersion, proposal);
      setState("accepted"); onAccepted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not apply this recommendation."); setState("error");
    }
  }

  return <article className="mt-3 rounded border border-line p-3" aria-label={`Recommendation: ${recommendation.requirement}`}>
    <h4 className="font-medium">Highlight {recommendation.requirement}</h4>
    <p className="mt-1 text-xs text-ink-soft">Evidence from {recommendation.section}</p>
    <blockquote className="mt-2 rounded bg-canvas p-2 text-sm">{recommendation.evidence}</blockquote>
    {state === "new" && <button className="mt-2 rounded border border-line px-3 py-1 text-sm" onClick={generate}>Prepare proposal</button>}
    {state === "loading" && <p role="status" className="mt-2 text-sm">Preparing a grounded proposal…</p>}
    {(state === "ready" || state === "applying" || state === "error") && proposal && <>
      <label className="mt-2 block text-sm">Proposed change<textarea className="mt-1 w-full rounded border border-line p-2" rows={3} value={proposal} onChange={e => setProposal(e.target.value)} /></label>
      <button disabled={state === "applying" || !proposal.trim() || proposal.trim() === recommendation.evidence.trim()} className="mt-2 rounded bg-accent px-3 py-1 text-sm text-white disabled:opacity-50" onClick={accept}>{state === "applying" ? "Applying…" : "Accept and save"}</button>
    </>}
    {!(["accepted", "rejected", "applying"].includes(state)) && <button className="ml-2 mt-2 rounded border border-line px-3 py-1 text-sm" onClick={() => { requestSequence.current++; setProposal(""); setState("rejected"); }}>Reject</button>}
    {state === "rejected" && <p role="status" className="mt-2 text-sm">Rejected. The resume was not changed.</p>}
    {state === "accepted" && <p role="status" className="mt-2 text-sm">Accepted and saved as a new resume version.</p>}
    {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
  </article>;
}
