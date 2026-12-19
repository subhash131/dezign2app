import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  collectStudioComponentNodes,
  insertStudioNode,
  migrateSectionsGridToStudioTree,
  type StudioComponentNode,
} from "@workspace/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioNodeRenderer } from "../StudioNodeRenderer";
import { normalizeStudioNodeTree } from "../studioLayoutUtils";

describe("Reasoning (Trace) Studio primitive & compiler", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders composable Reasoning sub-parts and compiles to shadcn/ui Trace JSX", () => {
    const built = buildDefaultStudioNode({
      id: "rs-1",
      name: "Reasoning",
      componentType: "reasoning",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }

    const onSelectNode = vi.fn();
    const { container } = render(
      <StudioNodeRenderer
        node={built}
        viewport="desktop"
        selectedNodeId="rs-1-title"
        hoveredNodeId={null}
        readOnly={false}
        devicePreview={false}
        showInlineSelection={true}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={onSelectNode}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    expect(container.querySelector('[data-slot="trace"]')).toBeTruthy();
    expect(container.querySelector('[data-slot="trace-collapsible"]')).toBeTruthy();
    expect(container.querySelector('[data-slot="trace-line"]')).toBeTruthy();
    expect(container.querySelector('[data-slot="trace-icon"]')).toBeTruthy();
    expect(container.querySelector('[data-slot="trace-title"]')?.textContent).toContain("Thought");
    expect(container.querySelector('[data-slot="trace-description"]')?.textContent).toContain("4s");
    expect(container.querySelector('[data-slot="trace-collapsible-content"]')).toBeTruthy();

    const titleBrick = container.querySelector('[data-brick-id="rs-1-title"]');
    expect(titleBrick).toBeTruthy();
    expect(titleBrick?.querySelector(".ring-2.ring-violet-500")).toBeTruthy();

    const descBrick = container.querySelector('[data-brick-id="rs-1-description"]');
    expect(descBrick).toBeTruthy();
    if (descBrick instanceof HTMLElement) {
      fireEvent.click(descBrick);
      expect(onSelectNode).toHaveBeenCalledWith("rs-1-description");
    }

    const root = buildDefaultPageStudioRoot("ReasoningTest");
    const updatedRoot = insertStudioNode(root, root.id, built);
    if (updatedRoot.nodeType !== "frame") {
      throw new Error("Expected frame root");
    }
    const files = compileStudioTreeToFiles({
      rootFrame: updatedRoot,
      outputDir: "app/reasoning-test",
      compName: "ReasoningTestPage",
    });
    const uiCode = files.map((f) => f.content).join("\n");
    expect(uiCode).toContain("@workspace/ui/components/trace");
    expect(uiCode).toContain("<Trace>");
    expect(uiCode).toContain("<TraceCollapsible");
    expect(uiCode).toContain("<TraceCollapsibleTrigger>");
    expect(uiCode).toContain("<TraceLine>");
    expect(uiCode).toContain("<TraceIcon>");
    expect(uiCode).toContain("<TraceTitle>");
    expect(uiCode).toContain("<TraceDescription>");
    expect(uiCode).toContain("<TraceCollapsibleContent");
  });

  it("migrates legacy section reasoning bindings and upgrades single-block studio nodes into composable Reasoning Parts", () => {
    const migrated = migrateSectionsGridToStudioTree(
      [
        {
          id: "sec-rs",
          name: "Main",
          layout: "stack",
          componentBindings: [
            {
              id: "rs-legacy",
              name: "Reasoning",
              label: "Reasoning",
              componentType: "reasoning",
              propMappings: {
                reasoningStreaming: true,
                reasoningDuration: "7s",
                reasoningDefaultOpen: true,
              },
            },
          ],
        },
      ],
      { isLayout: false, pageName: "ReasoningPage", rootId: "root-rs" },
    );

    const migratedRs = collectStudioComponentNodes(migrated).find(
      (n) => n.componentType === "reasoning",
    );
    expect(migratedRs?.slots?.content?.name).toBe("Reasoning Parts");
    expect(migratedRs?.slots?.content?.children).toHaveLength(1);

    const flatSavedRs: StudioComponentNode = {
      id: "rs-saved",
      nodeType: "component",
      name: "Reasoning",
      label: "Reasoning",
      componentType: "reasoning",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
    };
    const upgraded = normalizeStudioNodeTree(flatSavedRs) as StudioComponentNode;
    expect(upgraded.slots?.content?.name).toBe("Reasoning Parts");
    expect(upgraded.slots?.content?.children).toHaveLength(1);

    const emptiedRs: StudioComponentNode = {
      ...upgraded,
      slots: {
        ...upgraded.slots,
        content: {
          ...upgraded.slots!.content!,
          children: [],
        },
      },
    };
    const reNormalized = normalizeStudioNodeTree(emptiedRs) as StudioComponentNode;
    expect(reNormalized.slots?.content?.children).toHaveLength(0);
  });
});
