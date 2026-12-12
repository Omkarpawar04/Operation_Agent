import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { deleteResume, listResumes } from "../lib/api";

export function DashboardPage() {
  const qc = useQueryClient();
  const { data, isPending, error } = useQuery({ queryKey: ["resumes"], queryFn: listResumes });
  const del = useMutation({
    mutationFn: deleteResume,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["resumes"] }),
  });

  return (
    <div>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Your resumes</h1>
        <Link
          to="/upload"
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90"
        >
          Upload resume
        </Link>
      </div>

      {isPending ? <p className="mt-8 text-ink-soft">Loading…</p> : null}
      {error ? (
        <p role="alert" className="mt-6 rounded-md bg-danger-soft p-3 text-sm text-danger">
          {error.message}
        </p>
      ) : null}
      {del.error ? (
        <p role="alert" className="mt-6 rounded-md bg-danger-soft p-3 text-sm text-danger">
          {del.error.message}
        </p>
      ) : null}

      {data && data.length === 0 ? (
        <div className="mt-10 rounded-lg border border-dashed border-line bg-surface p-10 text-center">
          <p className="font-medium">No resumes yet</p>
          <p className="mt-1 text-sm text-ink-soft">Upload a PDF or DOCX to get started.</p>
          <Link to="/upload" className="mt-4 inline-block text-sm font-medium text-accent">
            Upload your first resume →
          </Link>
        </div>
      ) : null}

      {data && data.length > 0 ? (
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.map((r) => (
            <li key={r.id} className="rounded-lg border border-line bg-surface p-4 shadow-sm">
              <h2 className="truncate font-semibold">{r.title}</h2>
              <p className="mt-0.5 truncate text-sm text-ink-soft">
                {r.source_filename}
                {r.source_file_type ? ` · ${r.source_file_type.toUpperCase()}` : ""}
              </p>
              <p className="mt-2 text-xs text-ink-soft">
                Updated {new Date(r.updated_at).toLocaleString()} · v{r.current_version_number}
              </p>
              {r.warning_count > 0 ? (
                <p className="mt-2 inline-block rounded bg-warn-soft px-2 py-0.5 text-xs text-warn">
                  {r.warning_count} parsing {r.warning_count === 1 ? "warning" : "warnings"}
                </p>
              ) : null}
              <div className="mt-4 flex items-center justify-between">
                <Link to={`/resumes/${r.id}`} className="text-sm font-medium text-accent">
                  Open
                </Link>
                <button
                  type="button"
                  className="text-sm text-danger hover:underline disabled:opacity-50"
                  disabled={del.isPending}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Delete “${r.title}”? This permanently removes the resume, its versions, and the uploaded file.`,
                      )
                    ) {
                      del.mutate(r.id);
                    }
                  }}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
