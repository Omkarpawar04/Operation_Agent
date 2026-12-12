import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { ResumePreview, formatDates, getSections } from "../components/resume/ResumePreview";
import { importResume, validateFileClientSide } from "../lib/api";
import { resumeDetailSchema } from "../lib/schemas";
import { sampleData, sampleDetail, sampleSummary } from "./fixtures";

function json(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
  );
}

function renderApp(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.restoreAllMocks());

describe("ResumePreview", () => {
  it("renders every populated section from structured JSON", () => {
    render(<ResumePreview data={sampleData} />);
    expect(screen.getByRole("heading", { name: "Jane Doe", level: 1 })).toBeInTheDocument();
    expect(screen.getByText(/jane\.doe@example\.com/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Experience" })).toBeInTheDocument();
    expect(screen.getByText("Acme Corp", { exact: false })).toBeInTheDocument();
    expect(screen.getByText(/Reduced pipeline latency by 40%/)).toBeInTheDocument();
    expect(screen.getByText("Jan 2020 – Present")).toBeInTheDocument();
    expect(screen.getByText(/Python, SQL/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Volunteering" })).toBeInTheDocument();
    // unclassified content is preserved, not dropped
    expect(screen.getByText(/Stray line the parser could not place/)).toBeInTheDocument();
  });

  it("omits empty sections", () => {
    render(<ResumePreview data={sampleData} />);
    expect(screen.queryByRole("heading", { name: "Projects" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Certifications" })).not.toBeInTheDocument();
  });

  it("builds the section list only from sections with content", () => {
    expect(getSections(sampleData).map((s) => s.label)).toEqual([
      "Summary",
      "Experience",
      "Education",
      "Skills",
      "Volunteering",
      "Other content",
    ]);
  });

  it("formats date ranges", () => {
    expect(formatDates({ start: "2012", end: "2016" })).toBe("2012 – 2016");
    expect(formatDates({ start: "2020", is_current: true })).toBe("2020 – Present");
    expect(formatDates({})).toBe("");
  });
});

describe("api client", () => {
  it("validates files client-side", () => {
    const pdf = new File(["x"], "a.pdf", { type: "application/pdf" });
    expect(validateFileClientSide(pdf)).toBeNull();
    expect(validateFileClientSide(new File(["x"], "a.txt"))).toMatch(/PDF and DOCX/);
    expect(validateFileClientSide(new File([], "a.pdf"))).toMatch(/empty/);
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "a.pdf");
    expect(validateFileClientSide(big)).toMatch(/5 MB/);
  });

  it("surfaces backend error messages", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      json({ code: "ai_provider_error", message: "The AI provider failed." }, 502),
    );
    await expect(importResume(new File(["x"], "a.pdf"))).rejects.toMatchObject({
      message: "The AI provider failed.",
      status: 502,
      code: "ai_provider_error",
    });
  });

  it("reports an unreachable server clearly", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    await expect(importResume(new File(["x"], "a.pdf"))).rejects.toMatchObject({
      code: "network_error",
    });
  });

  it("rejects responses that do not match the schema", () => {
    expect(() => resumeDetailSchema.parse({ id: "x" })).toThrow();
    expect(resumeDetailSchema.parse(sampleDetail).data.personal.full_name).toBe("Jane Doe");
  });
});

describe("pages", () => {
  it("dashboard lists resumes with warnings and a link to open them", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => json([sampleSummary]));
    renderApp("/");
    expect(await screen.findByRole("heading", { name: "Jane Doe" })).toBeInTheDocument();
    expect(screen.getByText("1 parsing warning")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open" })).toHaveAttribute(
      "href",
      `/resumes/${sampleSummary.id}`,
    );
  });

  it("dashboard shows an empty state", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => json([]));
    renderApp("/");
    expect(await screen.findByText("No resumes yet")).toBeInTheDocument();
  });

  it("dashboard shows a server error instead of an empty list", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      json({ code: "internal_error", message: "Boom" }, 500),
    );
    renderApp("/");
    expect(await screen.findByRole("alert")).toHaveTextContent("Boom");
  });

  it("dashboard deletes only after confirmation", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((_url, init) =>
        init?.method === "DELETE"
          ? Promise.resolve(new Response(null, { status: 204 }))
          : json([sampleSummary]),
      );
    vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    renderApp("/");
    const btn = await screen.findByRole("button", { name: "Delete" });
    await userEvent.click(btn);
    expect(fetchMock.mock.calls.some(([, i]) => i?.method === "DELETE")).toBe(false);
    await userEvent.click(btn);
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([, i]) => i?.method === "DELETE")).toBe(true),
    );
  });

  it("workspace renders the preview and parsing warnings", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => json(sampleDetail));
    renderApp(`/resumes/${sampleDetail.id}`);
    expect(await screen.findByLabelText("Resume preview")).toBeInTheDocument();
    expect(screen.getByText("Check dates.")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Sections" })).toBeInTheDocument();
  });

  it("workspace explains a missing resume", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      json({ code: "not_found", message: "Resume not found." }, 404),
    );
    renderApp("/resumes/nope");
    expect(await screen.findByRole("alert")).toHaveTextContent(/does not exist/);
  });

  it("upload rejects unsupported files before any network call", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    renderApp("/upload");
    const input = screen.getByLabelText("Resume file");
    await userEvent.upload(input, new File(["x"], "notes.txt", { type: "text/plain" }), {
      applyAccept: false,
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(/PDF and DOCX/);
    expect(screen.getByRole("button", { name: "Upload and parse" })).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("upload sends the file and opens the new resume", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation((url) =>
      String(url).endsWith("/resumes/import") ? json(sampleDetail, 201) : json(sampleDetail),
    );
    renderApp("/upload");
    await userEvent.upload(
      screen.getByLabelText("Resume file"),
      new File(["%PDF-"], "jane.pdf", { type: "application/pdf" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Upload and parse" }));
    expect(await screen.findByLabelText("Resume preview")).toBeInTheDocument();
    const [, init] = fetchMock.mock.calls[0]!;
    expect(init?.method).toBe("POST");
    expect(init?.body).toBeInstanceOf(FormData);
  });

  it("upload shows the backend's error message", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      json({ code: "no_extractable_text", message: "No readable text was found." }, 422),
    );
    renderApp("/upload");
    await userEvent.upload(
      screen.getByLabelText("Resume file"),
      new File(["%PDF-"], "scan.pdf", { type: "application/pdf" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Upload and parse" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No readable text was found.");
  });
});
