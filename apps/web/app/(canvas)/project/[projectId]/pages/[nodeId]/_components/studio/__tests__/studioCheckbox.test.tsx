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

describe("Checkbox Studio primitive & compiler", () => {
  it("renders standalone Checkbox without extra label/span wrapper and supports click selection + toggle", () => {
    const built = buildDefaultStudioNode({
      id: "chk-1",
      name: "Checkbox",
      componentType: "checkbox",
    }) as StudioComponentNode;
    built.propMappings = { invalid: true, defaultChecked: false };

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
    const checkboxEl = container.querySelector('[data-slot="checkbox"]') as HTMLElement;
    expect(checkboxEl).toBeTruthy();
    expect(checkboxEl.getAttribute("aria-invalid")).toBe("true");
    expect(checkboxEl.getAttribute("data-state")).toBe("unchecked");

    const wrapper = container.querySelector(`[data-node-id="${built.id}"]`) as HTMLElement;
    expect(wrapper.querySelector(".ring-2.ring-violet-500")).toBeInTheDocument();

    fireEvent.click(checkboxEl);
    expect(onSelectNode).toHaveBeenCalledWith(built.id);
    expect(checkboxEl.getAttribute("data-state")).toBe("checked");
  });

  it("compiles standalone Checkbox with defaultChecked, aria-invalid, and disabled props", () => {
    const root = buildDefaultPageStudioRoot("Prefs", false);
    const chk = buildDefaultStudioNode({
      id: "chk-terms",
      name: "Terms",
      componentType: "checkbox",
    }) as StudioComponentNode;
    chk.propMappings = { defaultChecked: true, invalid: true, disabled: true };

    const studioRoot = insertStudioNode(root, root.id, chk, 0);
    const files = compileStudioTreeToFiles({
      rootFrame: studioRoot,
      outputDir: "app/prefs",
      compName: "PrefsPage",
    });
    const pageFile = files[files.length - 1]?.content ?? "";
    expect(pageFile).toContain("<Checkbox defaultChecked aria-invalid disabled />");
    expect(pageFile).not.toContain("<label");
  });
});
