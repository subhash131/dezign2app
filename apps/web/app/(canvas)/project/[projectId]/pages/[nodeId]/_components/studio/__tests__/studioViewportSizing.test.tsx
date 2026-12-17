import React from "react";
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
} from "@workspace/canvas";
import { resolveStudioViewportCssLength } from "../studioInteractions";
import { StudioNodeRenderer } from "../StudioNodeRenderer";

describe("Studio virtual viewport sizing & locked scroll chain", () => {
  it("resolves vh, dvh, vw, and calc() against the active artboard virtual viewport", () => {
    const mobileVp = { width: 390, height: 844 };
    expect(resolveStudioViewportCssLength("100vh", mobileVp)).toBe("844px");
    expect(resolveStudioViewportCssLength("100dvh", mobileVp)).toBe("844px");
    expect(resolveStudioViewportCssLength("50vw", mobileVp)).toBe("195px");
    expect(resolveStudioViewportCssLength("calc(100vh - 64px)", mobileVp)).toBe(
      "calc(844px - 64px)",
    );
    expect(resolveStudioViewportCssLength("320px", mobileVp)).toBe("320px");
  });

  it("renders root 100vh/100vw against virtualViewport and keeps internal fill+scroll container bounded", () => {
    const root = buildDefaultPageStudioRoot("ChatPage", false);
    root.layout = {
      position: "relative",
      widthMode: "viewport",
      widthValue: "100vw",
      heightMode: "viewport",
      heightValue: "100vh",
      overflow: "hidden",
    };

    const messagesFrame = buildDefaultStudioNode({
      id: "chat-messages",
      name: "Messages",
      componentType: "stack-v",
    });
    messagesFrame.layout = {
      position: "relative",
      widthMode: "fill",
      heightMode: "fill",
      overflow: "auto",
    };

    const tree = insertStudioNode(root, root.id, messagesFrame, 0);

    const { container } = render(
      <StudioNodeRenderer
        node={tree}
        viewport="mobile"
        virtualViewport={{ width: 390, height: 844 }}
        parentDisplay="stack-v"
        isRoot
        selectedNodeId={null}
        hoveredNodeId={null}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={() => {}}
        onHoverNode={() => {}}
        onUpdateNode={() => {}}
      />,
    );

    const rootEl = container.querySelector(`[data-node-id="${tree.id}"]`) as HTMLElement;
    const messagesEl = container.querySelector(
      `[data-node-id="chat-messages"]`,
    ) as HTMLElement;

    expect(rootEl.style.width).toBe("390px");
    expect(rootEl.style.height).toBe("844px");
    expect(rootEl.style.overflow).toBe("hidden");

    expect(messagesEl.style.flexGrow).toBe("1");
    expect(messagesEl.style.flexShrink).toBe("1");
    expect(messagesEl.style.flexBasis).toBe("0%");
    expect(messagesEl.style.minHeight).toBe("0");
    expect(messagesEl.style.overflow).toBe("auto");
  });
});
