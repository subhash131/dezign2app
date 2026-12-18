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

describe("AI Elements (Chat & Model Selector) Studio primitive & compiler", () => {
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

  it("renders Model Selector with model & reasoning effort triggers and compiles InputGroup + DropdownMenu", () => {
    const built = buildDefaultStudioNode({
      id: "ms-1",
      name: "Model Selector",
      componentType: "model-selector",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }

    const onSelectNode = vi.fn();
    const { container } = render(
      <StudioNodeRenderer
        node={built}
        viewport="desktop"
        selectedNodeId={built.id}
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

    const msEl = container.querySelector('[data-slot="model-selector"]');
    expect(msEl).toBeTruthy();
    if (!(msEl instanceof HTMLElement)) {
      throw new Error("Expected HTMLElement");
    }
    expect(container.querySelector("textarea")?.getAttribute("placeholder")).toBe(
      "Ask the agent to change your code...",
    );
    expect(container.textContent).toContain("GPT-5");
    expect(container.textContent).toContain("Medium");

    const modelPicker = container.querySelector('[data-brick-id="ms-1-model"]');
    expect(modelPicker).toBeTruthy();
    if (modelPicker instanceof HTMLElement) {
      expect(modelPicker.querySelector("svg")).toBeTruthy();
      fireEvent.click(modelPicker);
      expect(onSelectNode).toHaveBeenCalledWith("ms-1-model");
    }
    const effortPicker = container.querySelector('[data-brick-id="ms-1-effort"]');
    expect(effortPicker?.querySelector("svg")).toBeTruthy();
    expect(container.querySelector('[data-brick-id="ms-1-prompt"]')).toBeTruthy();
    expect(container.querySelector('[data-brick-id="ms-1-toolbar"]')).toBeTruthy();
    expect(container.querySelector('[data-brick-id="ms-1-effort"]')).toBeTruthy();
    expect(container.querySelector('[data-brick-id="ms-1-send"]')).toBeTruthy();

    const toolbarNode = built.slots?.content?.children[1];
    if (toolbarNode?.nodeType !== "component") {
      throw new Error("Expected toolbar component node");
    }
    expect(toolbarNode.slots?.content?.frameLayout.justifyContent).toBe("between");
    expect(toolbarNode.slots?.content?.children.map((c) => c.id)).toEqual([
      "ms-1-pickers",
      "ms-1-send",
    ]);

    const root = buildDefaultPageStudioRoot("AiTest");
    const updatedRoot = insertStudioNode(root, root.id, built);
    if (updatedRoot.nodeType !== "frame") {
      throw new Error("Expected frame root");
    }
    const files = compileStudioTreeToFiles({
      rootFrame: updatedRoot,
      outputDir: "app/ai-test",
      compName: "AiTestPage",
    });
    const uiCode = files.map((f) => f.content).join("\n");
    expect(uiCode).toContain("@workspace/ui/components/input-group");
    expect(uiCode).toContain("@workspace/ui/components/dropdown-menu");
    expect(uiCode).toContain("<InputGroup>");
    expect(uiCode).toContain("<InputGroupTextarea");
    expect(uiCode).toContain("<InputGroupAddon");
    expect(uiCode).toContain("<DropdownMenu>");
    expect(uiCode).toContain("<InputGroupButton");
  });

  it("migrates legacy section model-selector bindings and upgrades single-block studio nodes into composable Model Selector Parts", () => {
    const migrated = migrateSectionsGridToStudioTree(
      [
        {
          id: "sec-ms",
          name: "Main",
          layout: "stack",
          componentBindings: [
            {
              id: "ms-legacy",
              name: "Model Selector",
              label: "Model Selector",
              componentType: "model-selector",
              propMappings: {
                placeholder: "Ask anything...",
                selectedModel: "claude-sonnet-4-5",
                reasoningEffort: "high",
              },
            },
          ],
        },
      ],
      { isLayout: false, pageName: "AiPage", rootId: "root-ai" },
    );

    const migratedMs = collectStudioComponentNodes(migrated).find(
      (n) => n.componentType === "model-selector",
    );
    expect(migratedMs?.slots?.content?.name).toBe("Model Selector Parts");
    expect(
      migratedMs?.slots?.content?.children.map((c) =>
        c.nodeType === "component" ? c.componentType : null,
      ),
    ).toEqual(["input-group-textarea", "input-group-addon"]);

    const flatSavedMs: StudioComponentNode = {
      id: "ms-saved",
      nodeType: "component",
      name: "Model Selector",
      label: "Model Selector",
      componentType: "model-selector",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
    };
    const upgraded = normalizeStudioNodeTree(flatSavedMs) as StudioComponentNode;
    expect(upgraded.slots?.content?.name).toBe("Model Selector Parts");
    expect(upgraded.slots?.content?.children).toHaveLength(2);

    const emptiedMs: StudioComponentNode = {
      ...upgraded,
      slots: {
        ...upgraded.slots,
        content: {
          ...upgraded.slots!.content!,
          children: [],
        },
      },
    };
    const reNormalized = normalizeStudioNodeTree(emptiedMs) as StudioComponentNode;
    expect(reNormalized.slots?.content?.children).toHaveLength(0);
  });
});
