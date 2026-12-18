import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
  StudioComponentNode,
} from "@workspace/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioNodeRenderer } from "../StudioNodeRenderer";

describe("Switch Studio primitive & compiler", () => {
  it("renders standalone Switch without extra label/span wrapper and supports click selection + toggle", () => {
    const built = buildDefaultStudioNode({
      id: "sw-1",
      name: "Switch",
      componentType: "switch",
    }) as StudioComponentNode;
    built.propMappings = { switchSize: "sm", invalid: true, defaultChecked: false };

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

    expect(container.querySelector("label")).toBeNull();
    const switchEl = container.querySelector('[data-slot="switch"]') as HTMLElement;
    expect(switchEl).toBeTruthy();
    expect(switchEl.getAttribute("data-size")).toBe("sm");
    expect(switchEl.getAttribute("aria-invalid")).toBe("true");
    expect(switchEl.getAttribute("data-state")).toBe("unchecked");

    const wrapper = container.querySelector(`[data-node-id="${built.id}"]`) as HTMLElement;
    expect(wrapper.querySelector(".ring-2.ring-violet-500")).toBeInTheDocument();

    fireEvent.click(switchEl);
    expect(onSelectNode).toHaveBeenCalledWith(built.id);
    expect(switchEl.getAttribute("data-state")).toBe("checked");
  });

  it("compiles standalone Switch with size, defaultChecked, aria-invalid, and disabled props", () => {
    const root = buildDefaultPageStudioRoot("Prefs", false);
    const sw = buildDefaultStudioNode({
      id: "sw-mode",
      name: "DarkMode",
      componentType: "switch",
    }) as StudioComponentNode;
    sw.propMappings = { switchSize: "sm", defaultChecked: true, invalid: true, disabled: true };

    const studioRoot = insertStudioNode(root, root.id, sw, 0);
    const files = compileStudioTreeToFiles({
      rootFrame: studioRoot,
      outputDir: "app/prefs",
      compName: "PrefsPage",
    });
    const pageFile = files[files.length - 1]?.content ?? "";
    expect(pageFile).toContain('<Switch size="sm" defaultChecked aria-invalid disabled />');
    expect(pageFile).not.toContain("<label");
  });
});
