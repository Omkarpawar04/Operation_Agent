import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RecommendationReview } from "../components/resume/RecommendationReview";

const { suggestText, applyRecommendation } = vi.hoisted(() => ({
  suggestText: vi.fn(),
  applyRecommendation: vi.fn(),
}));
vi.mock("../lib/api", () => ({
  suggestText,
  applyOptimizationRecommendation: applyRecommendation,
}));

const recommendation = {
  id: "r-1", requirement: "Python", section: "experience" as const, field: "bullet" as const,
  entry_id: "exp-1", item_id: "bullet-1", evidence: "Built Python systems.",
};

describe("optimization recommendation review", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    suggestText.mockResolvedValue({ original: recommendation.evidence, suggestion: "Improved Python evidence." });
    applyRecommendation.mockResolvedValue({});
  });

  it("allows editing and accepts only the explicitly reviewed replacement", async () => {
    const onAccepted = vi.fn();
    render(<RecommendationReview jobId="job-1" resumeId="resume-1" rowVersion={7} recommendation={recommendation} onAccepted={onAccepted} />);
    fireEvent.click(screen.getByRole("button", { name: "Prepare proposal" }));
    const editor = await screen.findByLabelText("Proposed change");
    fireEvent.change(editor, { target: { value: "My reviewed wording with Python evidence." } });
    fireEvent.click(screen.getByRole("button", { name: "Accept and save" }));
    await waitFor(() => expect(applyRecommendation).toHaveBeenCalledWith("job-1", "resume-1", recommendation, 7, "My reviewed wording with Python evidence."));
    expect(onAccepted).toHaveBeenCalledOnce();
  });

  it("rejects a proposal without changing the resume", async () => {
    render(<RecommendationReview jobId="job-1" resumeId="resume-1" rowVersion={7} recommendation={recommendation} onAccepted={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Prepare proposal" }));
    await screen.findByLabelText("Proposed change");
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(await screen.findByText("Rejected. The resume was not changed.")).toBeInTheDocument();
    expect(applyRecommendation).not.toHaveBeenCalled();
  });

  it("allows rejection even when no AI proposal is requested", () => {
    render(<RecommendationReview jobId="job-1" resumeId="resume-1" rowVersion={7} recommendation={recommendation} onAccepted={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(screen.getByText("Rejected. The resume was not changed.")).toBeInTheDocument();
    expect(suggestText).not.toHaveBeenCalled();
    expect(applyRecommendation).not.toHaveBeenCalled();
  });

  it("shows a stale-version error and does not report acceptance", async () => {
    const onAccepted = vi.fn();
    applyRecommendation.mockRejectedValue(new Error("This recommendation is stale. Re-run the comparison."));
    render(<RecommendationReview jobId="job-1" resumeId="resume-1" rowVersion={7} recommendation={recommendation} onAccepted={onAccepted} />);
    fireEvent.click(screen.getByRole("button", { name: "Prepare proposal" }));
    await screen.findByLabelText("Proposed change");
    fireEvent.click(screen.getByRole("button", { name: "Accept and save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("stale");
    expect(onAccepted).not.toHaveBeenCalled();
  });
});
