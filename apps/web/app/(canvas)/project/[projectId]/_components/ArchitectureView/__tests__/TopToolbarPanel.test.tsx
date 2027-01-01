import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { TopToolbarPanel } from "../TopToolbarPanel";
import { useSimulationStore } from "@/lib/stores/simulationStore";
import { SimulateTabContent } from "../../config-sidebar/event-testing/SimulateTabContent";

vi.mock("@xyflow/react", () => ({
  Panel: ({ children, ...props }: { children: React.ReactNode }) => (
    <div data-testid="xyflow-panel" {...props}>
      {children}
    </div>
  ),
}));

describe("TopToolbarPanel simulation reset button", () => {
  beforeEach(() => {
    act(() => {
      useSimulationStore.getState().clear();
    });
  });

  it("hides Reset simulation button when simulation is idle", () => {
    render(<TopToolbarPanel onLayout={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /reset simulation/i })).toBeNull();
  });

  it("shows Reset simulation button after simulation runs and clears simulation state on click", () => {
    act(() => {
      useSimulationStore.getState().start([
        {
          id: "step-1",
          kind: "endpoint",
          label: "POST /api/chat",
          nodeId: "node-1",
          status: "completed",
        },
      ]);
    });

    render(<TopToolbarPanel onLayout={vi.fn()} />);

    const resetButton = screen.getByRole("button", { name: /reset simulation/i });
    expect(resetButton).toBeTruthy();
    expect(useSimulationStore.getState().status).toBe("completed");

    fireEvent.click(resetButton);

    expect(useSimulationStore.getState().status).toBe("idle");
    expect(useSimulationStore.getState().activeNodeIds).toEqual([]);
    expect(screen.queryByRole("button", { name: /reset simulation/i })).toBeNull();
  });
});

describe("SimulateTabContent reset button", () => {
  it("renders Reset button when simulation is active even without local response", () => {
    const onClearResponse = vi.fn();
    render(
      <SimulateTabContent
        endpoint={undefined}
        triggerTestCases={[]}
        selectedGlobalCaseId="none"
        loadCase={vi.fn()}
        params={[]}
        setParams={vi.fn()}
        headers={[]}
        setHeaders={vi.fn()}
        body={undefined}
        setBody={vi.fn()}
        loading={false}
        onSend={vi.fn()}
        response={null}
        isExecutionFinished={false}
        activeIndex={-1}
        canResetSimulation={true}
        onClearResponse={onClearResponse}
      />,
    );

    const resetBtn = screen.getByRole("button", { name: /reset/i });
    fireEvent.click(resetBtn);
    expect(onClearResponse).toHaveBeenCalledTimes(1);
  });
});
