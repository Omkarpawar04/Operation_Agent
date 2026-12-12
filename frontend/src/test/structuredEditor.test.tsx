import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { StructuredEditor } from "../components/resume/StructuredEditor";
import { sampleData } from "./fixtures";

function Harness() {
  const [data, setData] = useState(sampleData);
  return <StructuredEditor data={data} onChange={setData}/>;
}

describe("StructuredEditor", () => {
  it("edits structured fields and supports adding and removing repeatable entries", () => {
    render(<Harness/>);
    fireEvent.change(screen.getByLabelText("summary"), { target: { value: "Updated summary" } });
    expect(screen.getByLabelText("summary")).toHaveValue("Updated summary");

    const skills = screen.getAllByRole("group", { name: "skills" })[1];
    fireEvent.click(within(skills).getByRole("button", { name: "Add skill" }));
    expect(within(skills).getAllByRole("textbox").length).toBeGreaterThan(2);
    fireEvent.click(within(skills).getByRole("button", { name: "Remove skills 2" }));
    expect(within(skills).getAllByRole("textbox").length).toBe(2);
  });
});
