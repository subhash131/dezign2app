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

describe("Chat Studio primitive & compiler", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    Element.prototype.scrollTo = vi.fn();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders composable Chat sub-components and shows purple selection ring on selected sub-component", () => {
    const built = buildDefaultStudioNode({
      id: "chat-1",
      name: "AI Chat",
      componentType: "chat",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }

    const onSelectNode = vi.fn();
    const { container } = render(
      <StudioNodeRenderer
        node={built}
        viewport="desktop"
        selectedNodeId="chat-1-msg-1"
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

    expect(container.querySelector('[data-slot="chat-header"]')).toBeTruthy();
    expect(container.querySelector('[data-slot="message-scroller"]')).toBeTruthy();
    expect(container.querySelector('[data-slot="chat-input"]')).toBeTruthy();

    const msgWrapper = container.querySelector('[data-brick-id="chat-1-msg-1"]');
    expect(msgWrapper).toBeTruthy();
    expect(msgWrapper?.querySelector(".ring-2.ring-violet-500")).toBeTruthy();

    const inputBrick = container.querySelector('[data-brick-id="chat-1-input"]');
    expect(inputBrick).toBeTruthy();
    if (!(inputBrick instanceof HTMLElement)) {
      throw new Error("Expected HTMLElement");
    }
    fireEvent.click(inputBrick);
    expect(onSelectNode).toHaveBeenCalledWith("chat-1-input");

    const sendBtn = container.querySelector('[data-brick-id="chat-1-input-send"]');
    expect(sendBtn).toBeTruthy();
    if (sendBtn instanceof HTMLElement) {
      fireEvent.click(sendBtn);
      expect(onSelectNode).toHaveBeenCalledWith("chat-1-input-send");
    }
    expect(container.querySelector('[data-brick-id="chat-1-msg-1-avatar"]')).toBeTruthy();
    expect(container.querySelector('[data-brick-id="chat-1-msg-1-text"]')).toBeTruthy();
    expect(container.querySelector('[data-brick-id="chat-1-header-icon"]')).toBeTruthy();
    expect(container.querySelector('[data-brick-id="chat-1-header-title"]')).toBeTruthy();

    const root = buildDefaultPageStudioRoot("ChatTest");
    const updatedRoot = insertStudioNode(root, root.id, built);
    if (updatedRoot.nodeType !== "frame") {
      throw new Error("Expected frame root");
    }
    const files = compileStudioTreeToFiles({
      rootFrame: updatedRoot,
      outputDir: "app/chat-test",
      compName: "ChatTestPage",
    });
    const uiCode = files.map((f) => f.content).join("\n");
    expect(uiCode).toContain("@workspace/ui/components/message-scroller");
    expect(uiCode).toContain("@workspace/ui/components/message");
    expect(uiCode).toContain("@workspace/ui/components/bubble");
    expect(uiCode).toContain("<MessageScrollerProvider");
    expect(uiCode).toContain("scrollAnchor");
    expect(uiCode).toContain("<BubbleContent>");
  });
});
