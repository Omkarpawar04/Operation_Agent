import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { importResume, validateFileClientSide } from "../lib/api";

export function UploadPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [clientError, setClientError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const upload = useMutation({
    mutationFn: ({ f, t }: { f: File; t: string }) => importResume(f, t),
    onSuccess: (resume) => {
      void qc.invalidateQueries({ queryKey: ["resumes"] });
      navigate(`/resumes/${resume.id}`);
    },
  });

  function choose(f: File | undefined) {
    upload.reset();
    if (!f) return;
    const problem = validateFileClientSide(f);
    setClientError(problem);
    setFile(problem ? null : f);
  }

  return (
    <div className="mx-auto max-w-xl">
      <h1 className="text-2xl font-semibold">Upload a resume</h1>
      <p className="mt-1 text-sm text-ink-soft">
        PDF or DOCX, up to 5 MB. Text-based documents only — scanned images are not supported yet.
      </p>

      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (file) upload.mutate({ f: file, t: title });
        }}
      >
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            choose(e.dataTransfer.files[0]);
          }}
          className={`rounded-lg border-2 border-dashed p-8 text-center ${
            dragging ? "border-accent bg-accent-soft" : "border-line bg-surface"
          }`}
        >
          <p className="text-sm">{file ? file.name : "Drag a file here, or"}</p>
          <button
            type="button"
            className="mt-2 rounded-md border border-line bg-white px-3 py-1.5 text-sm font-medium hover:bg-canvas"
            onClick={() => inputRef.current?.click()}
          >
            {file ? "Choose a different file" : "Choose file"}
          </button>
          <input
            ref={inputRef}
            type="file"
            aria-label="Resume file"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="hidden"
            onChange={(e) => choose(e.target.files?.[0])}
          />
        </div>

        <label className="block text-sm">
          <span className="font-medium">Title (optional)</span>
          <input
            type="text"
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Defaults to the name found in the resume"
            className="mt-1 w-full rounded-md border border-line bg-white px-3 py-2 text-sm"
          />
        </label>

        {clientError ? (
          <p role="alert" className="rounded-md bg-danger-soft p-3 text-sm text-danger">
            {clientError}
          </p>
        ) : null}
        {upload.error ? (
          <p role="alert" className="rounded-md bg-danger-soft p-3 text-sm text-danger">
            {upload.error.message}
          </p>
        ) : null}
        {upload.isPending ? (
          <p role="status" className="rounded-md bg-accent-soft p-3 text-sm text-accent">
            Reading and structuring your resume. This can take up to a minute…
          </p>
        ) : null}

        <button
          type="submit"
          disabled={!file || upload.isPending}
          className="w-full rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
        >
          {upload.isPending ? "Processing…" : "Upload and parse"}
        </button>
      </form>
    </div>
  );
}
