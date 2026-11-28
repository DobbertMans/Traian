import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "./App";

describe("OrbWeaver Console & Honesty Guardrails", () => {
  it("renders internal ISU console with Romanian honesty labels and zero RO-ALERT triggers", () => {
    render(<App />);
    expect(screen.getByText(/Consolă Internă Suport Decizional ISU/i)).toBeInTheDocument();
    expect(screen.getAllByText(/MOD SIMULARE – fără hardware/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Poziții ilustrative/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /RO-ALERT/i })).not.toBeInTheDocument();
  });

  it("requires explicit human operator confirmation to promote T2 to T3", () => {
    render(<App />);
    const confirmBtn = screen.getByRole("button", { name: /Confirmă T3/i });
    fireEvent.click(confirmBtn);
    expect(screen.getByText(/T3 · ALT-20261128-0003 \(CONFIRMED\)/i)).toBeInTheDocument();
  });
});
