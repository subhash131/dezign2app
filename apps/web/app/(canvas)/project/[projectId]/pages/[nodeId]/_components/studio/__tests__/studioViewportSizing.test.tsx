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
import { StudioDesignStage } from "../StudioDesignStage";
import { resolveNextjsSegmentChain } from "../studioLayoutUtils";
import type { BackendEdge, BackendNode } from "@/types/canvas";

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

  it("matches outer artboard minHeight between Editor and Device Preview for hug and fill roots", () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "App" },
    };
    const root = buildDefaultPageStudioRoot("Home", false);
    const pageNode: BackendNode = {
      id: "page-home",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/",
        studioSchemaVersion: 2,
        studioRoot: root,
      },
    };
    const allNodes = [webAppNode, pageNode];
    const allEdges: BackendEdge[] = [];
    const chain = resolveNextjsSegmentChain(pageNode, webAppNode, allNodes, allEdges);

    const commonProps = {
      activeTargetNode: pageNode,
      segmentChain: chain,
      studioRoot: root,
      childPagesForLayout: [],
      selectedNodeId: null,
      activeOverlayNodeId: null,
      darkPreview: false,
      motionReplayKey: 0,
      customComponents: [],
      onSelectTargetNode: () => {},
      onSelectNode: () => {},
      onUpdateNode: () => {},
      onInsertIntoFrame: () => {},
      onMoveNode: () => {},
      onOpenOverlay: () => {},
      onCloseOverlay: () => {},
    };

    const { container: editorDesktop } = render(
      <StudioDesignStage {...commonProps} viewport="desktop" devicePreview={false} />,
    );
    const editorDesktopSurface = editorDesktop.querySelector(
      '[data-studio-artboard="single-desktop"] > div',
    ) as HTMLElement;
    expect(editorDesktopSurface.style.minHeight).toBe("720px");

    const { container: previewDesktop } = render(
      <StudioDesignStage {...commonProps} viewport="desktop" devicePreview />,
    );
    const previewDesktopClip = previewDesktop.querySelector(
      '[data-device-viewport-clip="true"]',
    ) as HTMLElement;
    const previewDesktopSurface = previewDesktopClip.firstElementChild?.firstElementChild as HTMLElement;
    expect(previewDesktopSurface.style.minHeight).toBe("720px");
    expect(previewDesktopSurface.className).not.toContain("min-h-0");

    const { container: editorMobile } = render(
      <StudioDesignStage {...commonProps} viewport="mobile" devicePreview={false} />,
    );
    const editorMobileSurface = editorMobile.querySelector(
      '[data-studio-artboard="single-mobile"] > div',
    ) as HTMLElement;
    expect(editorMobileSurface.style.minHeight).toBe("844px");
  });
});
