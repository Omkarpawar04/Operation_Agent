import type { ResumeData } from "../../lib/schemas";

export interface PreviewSection {
  id: string;
  label: string;
}

/** Sections that actually have content, in display order. Shared with the section navigator. */
export function getSections(d: ResumeData): PreviewSection[] {
  const s: PreviewSection[] = [];
  if (d.summary) s.push({ id: "summary", label: "Summary" });
  if (d.experience.length) s.push({ id: "experience", label: "Experience" });
  if (d.projects.length) s.push({ id: "projects", label: "Projects" });
  if (d.education.length) s.push({ id: "education", label: "Education" });
  if (d.skills.some((g) => g.skills.length)) s.push({ id: "skills", label: "Skills" });
  if (d.certifications.length) s.push({ id: "certifications", label: "Certifications" });
  for (const a of d.additional_sections) s.push({ id: `extra-${a.id}`, label: a.heading });
  if (d.unclassified.length) s.push({ id: "unclassified", label: "Other content" });
  return s;
}

export function formatDates(dates: {
  start?: string | null;
  end?: string | null;
  is_current?: boolean;
}): string {
  const end = dates.is_current && !dates.end ? "Present" : dates.end;
  if (dates.start && end) return `${dates.start} – ${end}`;
  return dates.start ?? end ?? "";
}

const join = (parts: (string | null | undefined)[], sep = " · ") =>
  parts.filter((p): p is string => Boolean(p && p.trim())).join(sep);

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={`section-${id}`} aria-labelledby={`h-${id}`} className="mt-5 scroll-mt-4">
      <h2
        id={`h-${id}`}
        className="border-b border-ink/30 pb-1 text-[13px] font-bold uppercase tracking-wider text-ink"
      >
        {title}
      </h2>
      <div className="mt-2 space-y-3">{children}</div>
    </section>
  );
}

function Bullets({ items }: { items: { id: string; text: string }[] }) {
  if (!items.length) return null;
  return (
    <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[13px] leading-snug">
      {items.map((b) => (
        <li key={b.id}>{b.text}</li>
      ))}
    </ul>
  );
}

function Row({ left, right }: { left: React.ReactNode; right?: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4">
      <div className="text-[13px]">{left}</div>
      {right ? <div className="text-[12px] text-ink-soft">{right}</div> : null}
    </div>
  );
}

/** Renders structured resume JSON as a single-column, ATS-friendly document. */
export type ResumeTemplate = "classic" | "modern" | "minimal" | "technical";

export function ResumePreview({ data, template = "classic" }: { data: ResumeData; template?: ResumeTemplate }) {
  const p = data.personal;
  const contact = join([p.email, p.phone, p.location], "  |  ");
  return (
    <article
      aria-label="Resume preview"
      data-template={template}
      className="mx-auto w-full max-w-[794px] bg-white p-8 text-ink shadow-sm ring-1 ring-line sm:p-12"
      style={{ fontFamily: template === "classic" ? "Georgia, 'Times New Roman', serif" : "Arial, sans-serif" }}
    >
      <header className="text-center">
        {p.full_name ? <h1 className="text-2xl font-bold tracking-wide">{p.full_name}</h1> : null}
        {p.headline ? <p className="mt-0.5 text-[13px] text-ink-soft">{p.headline}</p> : null}
        {contact ? <p className="mt-1 text-[12px]">{contact}</p> : null}
        {p.links.length ? (
          <p className="mt-0.5 text-[12px] break-all">
            {p.links.map((l, i) => (
              <span key={`${l.url}-${i}`}>
                {i > 0 ? "  |  " : ""}
                {l.label ? `${l.label}: ` : ""}
                {l.url}
              </span>
            ))}
          </p>
        ) : null}
      </header>

      {data.summary ? (
        <Section id="summary" title="Summary">
          <p className="text-[13px] leading-snug">{data.summary}</p>
        </Section>
      ) : null}

      {data.experience.length ? (
        <Section id="experience" title="Experience">
          {data.experience.map((e) => (
            <div key={e.id}>
              <Row
                left={
                  <>
                    <span className="font-bold">{e.title ?? ""}</span>
                    {e.title && e.company ? ", " : ""}
                    {e.company ?? ""}
                    {e.location ? <span className="text-ink-soft"> — {e.location}</span> : null}
                  </>
                }
                right={formatDates(e.dates)}
              />
              <Bullets items={e.bullets} />
            </div>
          ))}
        </Section>
      ) : null}

      {data.projects.length ? (
        <Section id="projects" title="Projects">
          {data.projects.map((pr) => (
            <div key={pr.id}>
              <Row left={<span className="font-bold">{pr.name ?? ""}</span>} right={formatDates(pr.dates)} />
              {pr.description ? <p className="text-[13px] leading-snug">{pr.description}</p> : null}
              {pr.technologies.length ? (
                <p className="text-[12px] text-ink-soft">Technologies: {pr.technologies.join(", ")}</p>
              ) : null}
              <Bullets items={pr.bullets} />
            </div>
          ))}
        </Section>
      ) : null}

      {data.education.length ? (
        <Section id="education" title="Education">
          {data.education.map((ed) => (
            <div key={ed.id}>
              <Row
                left={
                  <>
                    <span className="font-bold">{ed.institution ?? ""}</span>
                    {join([ed.degree, ed.field_of_study, ed.grade], ", ") ? (
                      <span> — {join([ed.degree, ed.field_of_study, ed.grade], ", ")}</span>
                    ) : null}
                  </>
                }
                right={formatDates(ed.dates)}
              />
              <Bullets items={ed.details} />
            </div>
          ))}
        </Section>
      ) : null}

      {data.skills.some((g) => g.skills.length) ? (
        <Section id="skills" title="Skills">
          {data.skills
            .filter((g) => g.skills.length)
            .map((g) => (
              <p key={g.id} className="text-[13px] leading-snug">
                {g.category ? <span className="font-bold">{g.category}: </span> : null}
                {g.skills.join(", ")}
              </p>
            ))}
        </Section>
      ) : null}

      {data.certifications.length ? (
        <Section id="certifications" title="Certifications">
          {data.certifications.map((c) => (
            <Row
              key={c.id}
              left={
                <>
                  <span className="font-bold">{c.name ?? ""}</span>
                  {c.issuer ? <span> — {c.issuer}</span> : null}
                </>
              }
              right={c.date ?? undefined}
            />
          ))}
        </Section>
      ) : null}

      {data.additional_sections.map((a) => (
        <Section key={a.id} id={`extra-${a.id}`} title={a.heading}>
          <Bullets items={a.items} />
        </Section>
      ))}

      {data.unclassified.length ? (
        <Section id="unclassified" title="Other content">
          <p className="text-[12px] text-ink-soft">
            The parser could not confidently place this text. It is preserved here unchanged.
          </p>
          <Bullets items={data.unclassified} />
        </Section>
      ) : null}
    </article>
  );
}
