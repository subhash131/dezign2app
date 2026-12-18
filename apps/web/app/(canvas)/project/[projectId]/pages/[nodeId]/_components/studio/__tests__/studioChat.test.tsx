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

  it("renders Chat with Message Scroller, Bubble, and Prompt Input and compiles Next.js JSX", () => {
    const built = buildDefaultStudioNode({
      id: "chat-1",
      name: "AI Chat",
      componentType: "chat",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }
    built.propMappings = {
      chatTitle: "Agent Thread",
      placeholder: "Ask the agent...",
      chatAutoScroll: true,
      chatShowAvatars: true,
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

    const chatEl = container.querySelector('[data-slot="chat-brick"]');
    expect(chatEl).toBeTruthy();
    if (!(chatEl instanceof HTMLElement)) {
      throw new Error("Expected HTMLElement");
    }
    expect(container.textContent).toContain("Agent Thread");
    expect(container.textContent).toContain("Add a dark mode toggle to the settings page.");

    fireEvent.click(chatEl);
    expect(onSelectNode).toHaveBeenCalledWith("chat-1");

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
    expect(uiCode).toContain("@workspace/ui/components/chat");
    expect(uiCode).toContain('<Chat title="Agent Thread"');
    expect(uiCode).toContain('placeholder="Ask the agent..."');
    expect(uiCode).toContain("autoScroll={true}");
  });
});
