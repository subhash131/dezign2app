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

describe("Studio preview vs generated Next.js app parity", () => {
  it("stretches fill/fixed buttons without style tokens in both preview and compiled CSS/TSX, while keeping hug buttons compact", () => {
    const root = buildDefaultPageStudioRoot("CalcParity", false);

    const fillBtn = buildDefaultStudioNode({
      id: "btn-seven",
      name: "7",
      componentType: "button",
    }) as StudioComponentNode;
    fillBtn.variant = "secondary";
    fillBtn.layout = {
      position: "relative",
      widthMode: "fill",
      heightMode: "fixed",
      heightValue: "44px",
    };

    const hugBtn = buildDefaultStudioNode({
      id: "btn-action",
      name: "Action",
      componentType: "button",
    }) as StudioComponentNode;
    hugBtn.variant = "default";
    hugBtn.layout = {
      position: "relative",
      widthMode: "hug",
      heightMode: "hug",
    };

    let tree = insertStudioNode(root, root.id, fillBtn, 0);
    tree = insertStudioNode(tree, tree.id, hugBtn, 1);

    const { container } = render(
      <StudioNodeRenderer
        node={tree}
        viewport="desktop"
        selectedNodeId={null}
        hoveredNodeId={null}
        readOnly={false}
        devicePreview={true}
        showInlineSelection={false}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={vi.fn()}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    const fillBtnEl = container.querySelector(
      `[data-node-id="${fillBtn.id}"] [data-slot="button"]`,
    ) as HTMLElement;
    expect(fillBtnEl.className).toContain("w-full");
    expect(fillBtnEl.className).toContain("h-full");

    const hugBtnEl = container.querySelector(
      `[data-node-id="${hugBtn.id}"] [data-slot="button"]`,
    ) as HTMLElement;
    expect(hugBtnEl.className).not.toContain("w-full");
    expect(hugBtnEl.className).not.toContain("h-full");

    const files = compileStudioTreeToFiles({
      rootFrame: tree,
      outputDir: "app/calc",
      compName: "CalcPage",
    });
    const css = files.find((f) => f.filename.endsWith(".module.css"))?.content ?? "";
    const tsx = files.find((f) => f.filename.endsWith(".tsx"))?.content ?? "";

    const fillBtnRule = css.match(/\.node_btn_seven_btn \{[^}]*\}/)?.[0] ?? "";
    expect(fillBtnRule).toContain("width: 100%;");
    expect(fillBtnRule).toContain("height: 100%;");
    expect(tsx).toContain("styles.node_btn_seven_btn");

    expect(css).not.toContain(".node_btn_action_btn");
    expect(tsx).not.toContain("styles.node_btn_action_btn");
  });

  it("preserves customClassName on outer wrapper, respects style.fontSize over text variant defaults, and matches heading/textAlign in preview and codegen", () => {
    const root = buildDefaultPageStudioRoot("TextParity", false);

    const displayText = buildDefaultStudioNode({
      id: "txt-display",
      name: "Display",
      componentType: "text",
    }) as StudioComponentNode;
    displayText.label = "0";
    displayText.variant = "heading";
    displayText.layout = {
      position: "relative",
      widthMode: "fill",
      heightMode: "fixed",
      heightValue: "80px",
    };
    displayText.style = {
      fontSize: "3xl",
      fontWeight: "bold",
      textAlign: "right",
      customClassName: "flex items-end justify-end",
    };

    const headingText = buildDefaultStudioNode({
      id: "txt-agent-title",
      name: "AgentTitle",
      componentType: "text",
    }) as StudioComponentNode;
    headingText.label = "Calculator AI Agent";
    headingText.variant = "heading";

    let tree = insertStudioNode(root, root.id, displayText, 0);
    tree = insertStudioNode(tree, tree.id, headingText, 1);

    const { container } = render(
      <StudioNodeRenderer
        node={tree}
        viewport="desktop"
        selectedNodeId={null}
        hoveredNodeId={null}
        readOnly={false}
        devicePreview={true}
        showInlineSelection={false}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={vi.fn()}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    const displayOuter = container.querySelector(`[data-node-id="${displayText.id}"]`) as HTMLElement;
    expect(displayOuter.className).toContain("flex items-end justify-end");
    const displayBrickRoot = displayOuter.querySelector('[data-studio-brick-root="true"]') as HTMLElement;
    expect(displayBrickRoot.className).toBe("contents");
    const displayInner = displayBrickRoot.firstElementChild as HTMLElement;
    expect(displayInner.className).not.toContain("flex");
    expect(displayInner.className).not.toContain("items-center");
    expect(displayInner.className).not.toContain("text-xl");

    const headingInner = container.querySelector(
      `[data-node-id="${headingText.id}"] [data-studio-brick-root="true"] > div`,
    ) as HTMLElement;
    expect(headingInner.className).toContain("text-xl");
    expect(headingInner.className).toContain("font-bold");

    const files = compileStudioTreeToFiles({
      rootFrame: tree,
      outputDir: "app/text-parity",
      compName: "TextParityPage",
    });
    const tsx = files.find((f) => f.filename.endsWith(".tsx"))?.content ?? "";

    expect(tsx).toContain("styles.node_txt_display");
    expect(tsx).toContain('"flex items-end justify-end"');
    expect(tsx).toContain('<div className="tracking-tight">0</div>');
    expect(tsx).toContain('<div className="text-xl font-bold tracking-tight">Calculator AI Agent</div>');
  });

  it("renders slotted chat-message inside Bubble without leading indentation whitespace and aligns input placeholder fallback", () => {
    const root = buildDefaultPageStudioRoot("ChatParity", false);
    const chat = buildDefaultStudioNode({
      id: "chat-main",
      name: "Chat",
      componentType: "chat",
    }) as StudioComponentNode;
    const chatInput = buildDefaultStudioNode({
      id: "inp-chat",
      name: "Chat Input",
      componentType: "input",
    }) as StudioComponentNode;
    chatInput.label = "Chat Input";

    let tree = insertStudioNode(root, root.id, chat, 0);
    tree = insertStudioNode(tree, tree.id, chatInput, 1);

    const { container } = render(
      <StudioNodeRenderer
        node={tree}
        viewport="desktop"
        selectedNodeId={null}
        hoveredNodeId={null}
        readOnly={false}
        devicePreview={true}
        showInlineSelection={false}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={vi.fn()}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    const bubbles = container.querySelectorAll('[data-slot="bubble"]');
    expect(bubbles.length).toBeGreaterThanOrEqual(2);
    const inputEl = container.querySelector(
      `[data-node-id="${chatInput.id}"] input`,
    ) as HTMLInputElement;
    expect(inputEl.placeholder).toBe("Enter Chat Input...");

    const files = compileStudioTreeToFiles({
      rootFrame: tree,
      outputDir: "app/chat-parity",
      compName: "ChatParityPage",
    });
    const tsx = files.find((f) => f.filename.endsWith(".tsx"))?.content ?? "";

    expect(tsx).toContain("<BubbleContent>\n");
    expect(tsx).not.toMatch(/<BubbleContent> +<div/);
    expect(tsx).toContain('placeholder={"Enter Chat Input..."}');
  });
});
