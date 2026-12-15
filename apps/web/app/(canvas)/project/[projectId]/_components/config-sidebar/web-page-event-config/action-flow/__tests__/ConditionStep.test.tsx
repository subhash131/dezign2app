import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { FrontendActionStepDraft } from "../types";
import { ConditionStep } from "../ConditionStep";

vi.mock("@workspace/ui/components/popover", () => ({
  Popover: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  PopoverTrigger: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  PopoverContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));

describe("ConditionStep", () => {
  it("renders condition expression, presets, and THEN/ELSE branch tabs", () => {
    const onChange = vi.fn();
    const draft: FrontendActionStepDraft = {
      id: "cond-1",
      order: 1,
      type: "condition",
      conditionExpr: "isFormValid === true",
      thenSteps: [
        {
          id: "notif-1",
          order: 1,
          type: "notification",
          notifyType: "toast",
          notifyLevel: "success",
          notifyMessage: "Saved!",
        },
      ],
      elseSteps: [],
    };

    render(<ConditionStep draft={draft} onChange={onChange} />);

    expect(screen.getByDisplayValue("isFormValid === true")).toBeTruthy();
    expect(screen.getByText("THEN (If True)")).toBeTruthy();
    expect(screen.getByText("ELSE (If False)")).toBeTruthy();
    expect(screen.getByText("THEN Branch (If True)")).toBeTruthy();

    fireEvent.click(screen.getByText("currentUser != null"));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ conditionExpr: "currentUser != null" }),
    );

    fireEvent.click(screen.getByText("ELSE (If False)"));
    expect(screen.getByText("ELSE Branch (If False)")).toBeTruthy();
  });

  it("allows adding a step to the THEN branch", () => {
    const onChange = vi.fn();
    const draft: FrontendActionStepDraft = {
      id: "cond-2",
      order: 1,
      type: "condition",
      conditionExpr: "Boolean(data)",
      thenSteps: [],
      elseSteps: [],
    };

    render(<ConditionStep draft={draft} onChange={onChange} />);

    const addToastBtn = screen.getByRole("button", { name: /Toast \/ Alert/i });
    fireEvent.click(addToastBtn);

    expect(onChange).toHaveBeenCalledTimes(1);
    const updated = onChange.mock.calls[0]?.[0] as FrontendActionStepDraft;
    expect(updated.thenSteps).toHaveLength(1);
    expect(updated.thenSteps?.[0]?.type).toBe("notification");
  });
});
