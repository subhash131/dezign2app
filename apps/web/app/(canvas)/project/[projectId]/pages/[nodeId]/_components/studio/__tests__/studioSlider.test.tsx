import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
  StudioComponentNode,
} from "@workspace/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioNodeRenderer } from "../StudioNodeRenderer";

describe("Slider Studio primitive & compiler", () => {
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

  it("renders standalone Slider without extra label/span wrapper and supports multi-thumb defaultValue, orientation, and selection", () => {
    const built = buildDefaultStudioNode({
      id: "sld-1",
      name: "Slider",
      componentType: "slider",
    }) as StudioComponentNode;
    built.propMappings = {
      defaultValue: "25, 75",
      orientation: "vertical",
      disabled: true,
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

    const sliderEl = container.querySelector('[data-slot="slider"]') as HTMLElement;
    expect(sliderEl).toBeTruthy();
    expect(sliderEl.getAttribute("data-orientation")).toBe("vertical");
    expect(sliderEl.getAttribute("data-disabled")).toBe("");
    expect(container.querySelectorAll('[data-slot="slider-thumb"]')).toHaveLength(2);

    const wrapper = container.querySelector(`[data-node-id="${built.id}"]`) as HTMLElement;
    expect(wrapper.querySelector(".ring-2.ring-violet-500")).toBeInTheDocument();

    fireEvent.click(wrapper);
    expect(onSelectNode).toHaveBeenCalledWith(built.id);
  });

  it("compiles standalone Slider with defaultValue array, min, max, step, orientation, and disabled props", () => {
    const root = buildDefaultPageStudioRoot("Audio", false);
    const sld = buildDefaultStudioNode({
      id: "sld-range",
      name: "Range",
      componentType: "slider",
    }) as StudioComponentNode;
    sld.propMappings = {
      defaultValue: "25, 75",
      orientation: "vertical",
      disabled: true,
    };
    sld.bindings = {
      min: { kind: "static", value: 10 },
      max: { kind: "static", value: 90 },
      step: { kind: "static", value: 5 },
    };

    const studioRoot = insertStudioNode(root, root.id, sld, 0);
    const files = compileStudioTreeToFiles({
      rootFrame: studioRoot,
      outputDir: "app/audio",
      compName: "AudioPage",
    });
    const pageFile = files[files.length - 1]?.content ?? "";
    expect(pageFile).toContain(
      '<Slider defaultValue={[25,75]} min={10} max={90} step={5} orientation="vertical" disabled />',
    );
  });
});
