import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
} from "@workspace/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioNodeRenderer } from "../StudioNodeRenderer";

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
    built.propMappings = {
      placeholder: "Ask the agent to refactor...",
      selectedModel: "claude-sonnet-4-5",
      reasoningEffort: "high",
    };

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
      "Ask the agent to refactor...",
    );
    expect(container.textContent).toContain("Claude Sonnet 4.5");
    expect(container.textContent).toContain("High");

    fireEvent.click(msEl);
    expect(onSelectNode).toHaveBeenCalledWith("ms-1");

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
    expect(uiCode).toContain("<DropdownMenuRadioGroup");
    expect(uiCode).toContain("Claude Sonnet 4.5");
    expect(uiCode).toContain("High");
  });
});
