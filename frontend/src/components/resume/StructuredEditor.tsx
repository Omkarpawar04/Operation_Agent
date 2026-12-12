import type { ResumeData } from "../../lib/schemas";

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

const uid = () => crypto.randomUUID();
function itemFor(section: string): JsonValue {
  if (section === "experience") return { id: uid(), company: null, title: null, location: null, dates: { start: null, end: null, is_current: false }, bullets: [] };
  if (section === "projects") return { id: uid(), name: null, description: null, technologies: [], links: [], dates: { start: null, end: null, is_current: false }, bullets: [] };
  if (section === "education") return { id: uid(), institution: null, degree: null, field_of_study: null, location: null, dates: { start: null, end: null, is_current: false }, grade: null, details: [] };
  if (section === "skills") return { id: uid(), category: null, skills: [] };
  if (section === "certifications") return { id: uid(), name: null, issuer: null, date: null, credential_url: null };
  if (section === "additional_sections") return { id: uid(), heading: "New section", items: [] };
  if (section === "links") return { label: null, url: "" };
  if (section === "skills" || section === "technologies") return "";
  return { id: uid(), text: "" };
}

function Field({ label, value, onChange }: { label: string; value: JsonValue; onChange: (value: JsonValue) => void }) {
  if (label === "id") return null;
  const title = label.replaceAll("_", " ");
  if (Array.isArray(value)) {
    const childSection = label;
    return <fieldset className="my-2 rounded border border-line p-3"><legend className="px-1 text-sm font-semibold capitalize">{title}</legend>
      <div className="space-y-2">{value.map((child, i) => <div key={typeof child === "object" && child && !Array.isArray(child) && "id" in child ? String(child.id) : i} className="rounded bg-white p-2">
        <Field label={`${title} ${i + 1}`} value={child} onChange={v => onChange(value.map((x, j) => j === i ? v : x))}/>
        <button type="button" aria-label={`Remove ${title} ${i + 1}`} className="mt-1 text-xs text-danger underline" onClick={() => onChange(value.filter((_, j) => j !== i))}>Remove</button>
      </div>)}</div><button type="button" className="mt-2 rounded border border-line px-2 py-1 text-xs" onClick={() => onChange([...value, itemFor(childSection)])}>Add {title.replace(/s$/, "")}</button>
    </fieldset>;
  }
  if (value && typeof value === "object") return <fieldset className="my-2 rounded border border-line p-3"><legend className="px-1 text-sm font-semibold capitalize">{title}</legend>{Object.entries(value).map(([key, child]) => <Field key={key} label={key} value={child} onChange={v => onChange({ ...value, [key]: v })}/>)}</fieldset>;
  if (typeof value === "boolean") return <label className="mr-3 inline-flex items-center gap-2 text-sm capitalize"><input type="checkbox" checked={value} onChange={e => onChange(e.target.checked)}/>{title}</label>;
  const long = label === "summary" || label === "description" || label === "text";
  const control = long ? <textarea rows={label === "summary" ? 4 : 2} className="mt-1 w-full rounded border border-line p-2" value={value == null ? "" : String(value)} onChange={e => onChange(e.target.value)}/> : <input className="mt-1 w-full rounded border border-line p-2" value={value == null ? "" : String(value)} onChange={e => onChange(e.target.value)}/>;
  return <label className="my-2 block text-sm capitalize">{title}{control}</label>;
}

export function StructuredEditor({ data, onChange }: { data: ResumeData; onChange: (data: ResumeData) => void }) {
  const editable = Object.fromEntries(Object.entries(data).filter(([key]) => !["source", "warnings", "schema_version"].includes(key))) as Record<string, JsonValue>;
  return <div className="max-h-[75vh] overflow-auto rounded-lg border border-line bg-surface p-4"><h2 className="text-lg font-semibold">Structured resume editor</h2>
    {Object.entries(editable).map(([key, value]) => <Field key={key} label={key} value={value} onChange={v => onChange({ ...data, [key]: v } as ResumeData)}/>)}
  </div>;
}
