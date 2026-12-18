import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
  migrateSectionsGridToStudioTree,
  type StudioComponentNode,
} from "@workspace/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioNodeRenderer } from "../StudioNodeRenderer";
import { normalizeStudioNodeTree } from "../studioLayoutUtils";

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

  it("migrates legacy section chat bindings and upgrades single-block studio chat nodes into composable Chat Parts", () => {
    const migrated = migrateSectionsGridToStudioTree(
      [
        {
          id: "sec-chat",
          name: "Main",
          layout: "stack",
          componentBindings: [
            {
              id: "chat-legacy",
              name: "Chat",
              label: "Support Chat",
              componentType: "chat",
              propMappings: {
                chatTitle: "Support Chat",
                placeholder: "Type a message...",
              },
            },
          ],
        },
      ],
      { isLayout: false, pageName: "ChatPage", rootId: "root-chat" },
    );

    const migratedChat = migrated.children.find(
      (n): n is StudioComponentNode => n.nodeType === "component" && n.componentType === "chat",
    );
    expect(migratedChat?.slots?.content?.name).toBe("Chat Parts");
    expect(migratedChat?.slots?.content?.children.map((c) => c.nodeType === "component" ? c.componentType : null)).toEqual([
      "chat-header",
      "message-scroller",
      "chat-input",
    ]);

    const flatSavedChat: StudioComponentNode = {
      id: "chat-saved",
      nodeType: "component",
      name: "Chat",
      label: "Chat",
      componentType: "chat",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
    };
    const upgraded = normalizeStudioNodeTree(flatSavedChat) as StudioComponentNode;
    expect(upgraded.slots?.content?.name).toBe("Chat Parts");
    expect(upgraded.slots?.content?.children).toHaveLength(3);

    const emptiedChat: StudioComponentNode = {
      ...upgraded,
      slots: {
        ...upgraded.slots,
        content: {
          ...upgraded.slots!.content!,
          children: [],
        },
      },
    };
    const reNormalized = normalizeStudioNodeTree(emptiedChat) as StudioComponentNode;
    expect(reNormalized.slots?.content?.children).toHaveLength(0);
  });
});
