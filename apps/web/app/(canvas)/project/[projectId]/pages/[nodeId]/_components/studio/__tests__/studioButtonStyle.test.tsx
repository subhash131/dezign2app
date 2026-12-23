import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
  type StudioComponentNode,
} from "@workspace/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioNodeRenderer } from "../StudioNodeRenderer";

describe("Studio button & component style application", () => {
  it("applies button padding/fontSize/background directly to <button> without wrapping outer divs", () => {
    const btn = buildDefaultStudioNode({
      id: "btn-signup",
      name: "SignUp",
      componentType: "button",
    }) as StudioComponentNode;
    btn.layout = { position: "relative", widthMode: "hug", heightMode: "hug" };
    btn.style = {
      padding: "12px 24px",
      fontSize: "lg",
      background: "rgb(99, 102, 241)",
    };

    const { container } = render(
      <StudioNodeRenderer
        node={btn}
        viewport="desktop"
        selectedNodeId={null}
        hoveredNodeId={null}
        readOnly={false}
        devicePreview={false}
        showInlineSelection={false}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={vi.fn()}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    const outerWrapper = container.querySelector(`[data-node-id="${btn.id}"]`) as HTMLElement;
    const brickWrapper = outerWrapper.firstElementChild as HTMLElement;
    const buttonEl = container.querySelector('[data-slot="button"]') as HTMLElement;

    expect(buttonEl).toBeTruthy();
    expect(outerWrapper.style.padding).toBe("");
    expect(outerWrapper.style.backgroundColor).toBe("");
    expect(outerWrapper.style.fontSize).toBe("");

    expect(brickWrapper.style.padding).toBe("");
    expect(brickWrapper.style.backgroundColor).toBe("");
    expect(brickWrapper.style.fontSize).toBe("");

    expect(buttonEl.style.padding).toBe("12px 24px");
    expect(buttonEl.style.fontSize).toBe("18px");
    expect(buttonEl.style.backgroundColor).toBe("rgb(99, 102, 241)");
  });

  it("does not double-apply style tokens on non-button component wrappers", () => {
    const badge = buildDefaultStudioNode({
      id: "bdg-style",
      name: "New",
      componentType: "badge",
    }) as StudioComponentNode;
    badge.style = {
      padding: "8px",
      opacity: 0.5,
    };

    const { container } = render(
      <StudioNodeRenderer
        node={badge}
        viewport="desktop"
        selectedNodeId={null}
        hoveredNodeId={null}
        readOnly={false}
        devicePreview={false}
        showInlineSelection={false}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={vi.fn()}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    const outerWrapper = container.querySelector(`[data-node-id="${badge.id}"]`) as HTMLElement;
    const brickWrapper = outerWrapper.firstElementChild as HTMLElement;

    expect(outerWrapper.style.padding).toBe("8px");
    expect(outerWrapper.style.opacity).toBe("0.5");
    expect(brickWrapper.style.padding).toBe("");
    expect(brickWrapper.style.opacity).toBe("");
  });

  it("emits button style tokens on .node_<id>_btn instead of the wrapper div in compiled Next.js output", () => {
    const root = buildDefaultPageStudioRoot("Signup", false);
    const btn = buildDefaultStudioNode({
      id: "comp-btn-1",
      name: "SignUp",
      componentType: "button",
    }) as StudioComponentNode;
    btn.layout = { position: "relative", widthMode: "hug", heightMode: "hug" };
    btn.style = {
      padding: "12px 24px",
      fontSize: "lg",
    };
    const studioRoot = insertStudioNode(root, root.id, btn, 0);

    const files = compileStudioTreeToFiles({
      rootFrame: studioRoot,
      outputDir: "app/signup",
      compName: "SignupPage",
    });

    const cssFile = files.find((f) => f.filename.endsWith(".module.css"))?.content ?? "";
    const tsxFile = files.find((f) => f.filename.endsWith(".tsx"))?.content ?? "";

    expect(cssFile).toMatch(/\.node_comp_btn_1 \{[^}]*\}/);
    const wrapperRule = cssFile.match(/\.node_comp_btn_1 \{[^}]*\}/)?.[0] ?? "";
    expect(wrapperRule).not.toContain("padding:");
    expect(wrapperRule).not.toContain("font-size:");

    const btnRule = cssFile.match(/\.node_comp_btn_1_btn \{[^}]*\}/)?.[0] ?? "";
    expect(btnRule).toContain("padding: 12px 24px;");
    expect(btnRule).toContain("font-size: 1.125rem;");
    expect(btnRule).toContain("height: auto;");

    expect(tsxFile).toContain("styles.node_comp_btn_1_btn");
  });
});
