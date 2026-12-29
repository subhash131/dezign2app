import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { ToolNodeData } from "@workspace/canvas";
import { ToolHeadlessConfigSection } from "../ToolHeadlessConfigSection";
import { ToolAdvancedServerSection } from "../ToolAdvancedServerSection";

// Mock @workspace/ui/components/popover to avoid @floating-ui/react-dom dual-React resolution under Vitest
vi.mock("@workspace/ui/components/popover", () => {
  const PopoverCtx = React.createContext<{
    open: boolean;
    toggle: () => void;
  }>({ open: false, toggle: () => {} });

  return {
    Popover: ({ children }: { children: React.ReactNode }) => {
      const [open, setOpen] = React.useState(false);
      return (
        <PopoverCtx.Provider
          value={{ open, toggle: () => setOpen((prev) => !prev) }}
        >
          <div>{children}</div>
        </PopoverCtx.Provider>
      );
    },
    PopoverTrigger: ({
      children,
    }: {
      children: React.ReactNode;
      asChild?: boolean;
    }) => {
      const { toggle } = React.useContext(PopoverCtx);
      return (
        <span onClick={toggle} data-testid="popover-trigger-wrap">
          {children}
        </span>
      );
    },
    PopoverContent: ({ children }: { children: React.ReactNode }) => {
      const { open } = React.useContext(PopoverCtx);
      return open ? <div role="dialog">{children}</div> : null;
    },
  };
});

const baseToolData: ToolNodeData = {
  label: "Sample Tool",
  toolId: "tool_sample",
  name: "sample_tool",
  description: "Sample tool",
  source: "inline",
};

describe("ToolHeadlessConfigSection & ToolAdvancedServerSection info buttons", () => {
  it("renders an info button on Headless Tool and opens its LangGraph explanation popover", () => {
    const onUpdateTool = vi.fn<(changes: Partial<ToolNodeData>) => void>();

    render(
      <ToolHeadlessConfigSection isHeadless={false} onUpdateTool={onUpdateTool} />,
    );

    const infoBtn = screen.getByRole("button", { name: "Explain Headless Tool" });
    expect(infoBtn).toBeInTheDocument();
    expect(
      screen.queryByText("Headless Tool (Client-Side Execution)"),
    ).not.toBeInTheDocument();

    fireEvent.click(infoBtn);

    expect(
      screen.getByText("Headless Tool (Client-Side Execution)"),
    ).toBeInTheDocument();
    expect(screen.getByText(/\.implement\(\.\.\.\)/)).toBeInTheDocument();
  });

  it("renders info buttons for Advanced Server Config, Context Access, Store Access, and Stream Writer", () => {
    const onUpdateTool = vi.fn<(changes: Partial<ToolNodeData>) => void>();

    render(
      <ToolAdvancedServerSection
        selectedToolData={baseToolData}
        onUpdateTool={onUpdateTool}
      />,
    );

    const cases = [
      {
        ariaLabel: "Explain Advanced Server Config",
        title: "Advanced Server Config (ToolRuntime)",
        bodyMatch: /runtime: ToolRuntime/,
      },
      {
        ariaLabel: "Explain Context Access",
        title: "Context Access (runtime.context / config.context)",
        bodyMatch: /Whitelisted Fields/,
      },
      {
        ariaLabel: "Explain Store Access",
        title: "Store Access (runtime.store / BaseStore)",
        bodyMatch: /cross-thread long-term key-value store/,
      },
      {
        ariaLabel: "Explain Stream Writer",
        title: "Stream Writer (runtime.writer)",
        bodyMatch: /streamMode: "custom"/,
      },
    ];

    for (const c of cases) {
      expect(screen.queryByText(c.title)).not.toBeInTheDocument();
      const btn = screen.getByRole("button", { name: c.ariaLabel });
      expect(btn).toBeInTheDocument();
      fireEvent.click(btn);
      expect(screen.getByText(c.title)).toBeInTheDocument();
      expect(screen.getByText(c.bodyMatch)).toBeInTheDocument();
    }
  });
});
