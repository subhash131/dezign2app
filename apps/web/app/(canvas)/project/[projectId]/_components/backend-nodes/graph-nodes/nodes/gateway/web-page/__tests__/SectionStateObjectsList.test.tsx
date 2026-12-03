import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render } from "@testing-library/react";
import { SectionStateObjectsList } from "../SectionStateObjectsList";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import type { PageSection } from "@/types/canvas";

vi.mock("@xyflow/react", () => ({
  Handle: ({ id, className, style, title, type, position }: any) => (
    <div
      data-testid={`handle-${id}`}
      data-handle-type={type}
      data-handle-position={position}
      className={className}
      style={style}
      title={title}
    />
  ),
  Position: { Left: "left", Right: "right", Top: "top", Bottom: "bottom" },
}));

vi.mock("@workspace/ui/components/dialog", () => ({
  Dialog: ({ children, open }: any) => (open ? <div>{children}</div> : null),
  DialogContent: ({ children }: any) => <div>{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <div>{children}</div>,
  DialogDescription: ({ children }: any) => <div>{children}</div>,
  DialogFooter: ({ children }: any) => <div>{children}</div>,
}));

vi.mock("@workspace/ui/components/select", () => ({
  Select: ({ children }: any) => <div>{children}</div>,
  SelectTrigger: ({ children }: any) => <button type="button">{children}</button>,
  SelectValue: () => <span />,
  SelectContent: ({ children }: any) => <div>{children}</div>,
  SelectItem: ({ children }: any) => <div>{children}</div>,
}));

describe("SectionStateObjectsList handles", () => {
  beforeEach(() => {
    useBackendCanvasStore.setState({
      nodes: [],
      edges: [],
    });
  });

  it("anchors state handles on the outer node edge wrapper rather than inside padded cards", () => {
    const section: PageSection = {
      id: "sec-1",
      name: "Sign In Form",
      renderMode: "client",
      loadStrategy: "eager",
      actions: [],
      stateObjects: [
        {
          id: "st-email",
          name: "email",
          type: "string",
          storeId: "store-1",
          storeName: "LoginFormStore",
          fieldId: "f-email",
        },
      ],
    };

    const { getByTestId } = render(
      <SectionStateObjectsList
        nodeId="page-1"
        section={section}
        sections={[section]}
        updateSections={vi.fn()}
      />,
    );

    const handle = getByTestId("handle-section-state-in-sec-1-st-email");
    expect(handle.className).toContain("-left-[7px]");
    expect(handle.className).toContain("!border-2");
    expect(handle.className).toContain("!border-background");

    // Wrapper holding the handle must be full-width (no px-2.5 inset on the handle's own positioning parent,
    // px-2.5 sits on the wrapper so the inner rounded row card is inset while the handle aligns to the outer border).
    const wrapper = handle.parentElement;
    expect(wrapper?.className).toContain("relative");
    expect(wrapper?.className).toContain("px-2.5");
    // The inner card sibling must not establish its own positioning context
    const innerCard = handle.nextElementSibling;
    expect(innerCard?.className).not.toContain("relative");
  });
});
