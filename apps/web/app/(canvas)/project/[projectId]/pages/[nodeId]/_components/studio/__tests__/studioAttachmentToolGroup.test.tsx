import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { BackendNode } from "@/types/canvas";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
  StudioComponentNode,
} from "@workspace/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioLeftPanel } from "../StudioLeftPanel";
import { StudioNodeRenderer } from "../StudioNodeRenderer";
import { StudioDesignStage } from "../StudioDesignStage";
import { resolveNextjsSegmentChain } from "../studioLayoutUtils";

function mockRect(
  el: Element,
  rect: { left: number; top: number; width: number; height: number },
) {
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      left: rect.left,
      top: rect.top,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      width: rect.width,
      height: rect.height,
      x: rect.left,
      y: rect.top,
      toJSON: () => ({}),
    }),
  });
}

describe("Attachment composable tool group, selection & compiler", () => {
  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      return window.setTimeout(() => cb(performance.now()), 0);
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      window.clearTimeout(id);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("groups Attachment and its sub-components under an Attachment tool group in the palette", () => {
    const root = buildDefaultPageStudioRoot("Home", false);
    const onInsertComponent = vi.fn();

    const { container } = render(
      <StudioLeftPanel
        studioRoot={root}
        selectedNodeId={root.id}
        activeTargetNodeId="page-home"
        isLayoutTarget={false}
        appRouterEntries={[]}
        customComponents={[]}
        onSelectTargetNode={vi.fn()}
        onSelectNode={vi.fn()}
        onInsertComponent={onInsertComponent}
        onInsertIntoFrame={vi.fn()}
        onMoveNode={vi.fn()}
        onToggleNodeHidden={vi.fn()}
        onToggleNodeLocked={vi.fn()}
        onDeleteNode={vi.fn()}
        onOpenOverlayArtboard={vi.fn()}
        onOpenCreateCustomComponent={vi.fn()}
        onAddStackSection={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Assets" }));

    const attGroup = container.querySelector('[data-tool-group="attachment"]');
    expect(attGroup).toBeInTheDocument();
    if (!(attGroup instanceof HTMLElement)) {
      throw new Error("Expected attachment tool group");
    }
    expect(within(attGroup).getAllByText("Attachment").length).toBeGreaterThanOrEqual(2);
    expect(within(attGroup).getByText("Attachment Group")).toBeInTheDocument();
    expect(within(attGroup).getByText("Attachment Media")).toBeInTheDocument();
    expect(within(attGroup).getByText("Attachment Content")).toBeInTheDocument();
    expect(within(attGroup).getByText("Attachment Title")).toBeInTheDocument();
    expect(within(attGroup).getByText("Attachment Description")).toBeInTheDocument();
    expect(within(attGroup).getByText("Attachment Actions")).toBeInTheDocument();
    expect(within(attGroup).getByText("Attachment Action")).toBeInTheDocument();
    expect(within(attGroup).getByText("Attachment Trigger")).toBeInTheDocument();

    fireEvent.click(within(attGroup).getByText("Attachment Trigger"));
    expect(onInsertComponent).toHaveBeenCalledWith("attachment-trigger");
  });

  it("builds composable Attachment and allows selecting AttachmentMedia, AttachmentTitle, and AttachmentAction", () => {
    const built = buildDefaultStudioNode({
      id: "att-1",
      name: "Attachment",
      componentType: "attachment",
    }) as StudioComponentNode;
    built.propMappings = {
      attachmentState: "uploading",
      attachmentSize: "sm",
      orientation: "vertical",
    };

    const mediaNode = built.slots?.content?.children[0] as StudioComponentNode;
    const contentNode = built.slots?.content?.children[1] as StudioComponentNode;
    const actionsNode = built.slots?.content?.children[2] as StudioComponentNode;
    expect(mediaNode.componentType).toBe("attachment-media");
    expect(contentNode.componentType).toBe("attachment-content");
    expect(actionsNode.componentType).toBe("attachment-actions");

    const titleNode = contentNode.slots?.content?.children[0] as StudioComponentNode;
    const actionBtnNode = actionsNode.slots?.content?.children[0] as StudioComponentNode;
    expect(titleNode.componentType).toBe("attachment-title");
    expect(actionBtnNode.componentType).toBe("attachment-action");

    const onSelectNode = vi.fn();
    const { container } = render(
      <StudioNodeRenderer
        node={built}
        viewport="desktop"
        selectedNodeId={titleNode.id}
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

    const attEl = container.querySelector('[data-slot="attachment"]') as HTMLElement;
    expect(attEl.getAttribute("data-state")).toBe("uploading");
    expect(attEl.getAttribute("data-size")).toBe("sm");
    expect(attEl.getAttribute("data-orientation")).toBe("vertical");

    const titleWrapper = container.querySelector(`[data-node-id="${titleNode.id}"]`) as HTMLElement;
    expect(titleWrapper.querySelector(".ring-2.ring-violet-500")).toBeInTheDocument();

    const actionWrapper = container.querySelector(
      `[data-node-id="${actionBtnNode.id}"]`,
    ) as HTMLElement;
    fireEvent.click(actionWrapper);
    expect(onSelectNode).toHaveBeenCalledWith(actionBtnNode.id);
  });

  it("renders purple selection indicator in StudioEditorOverlay for Attachment", async () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "App" },
    };

    const baseRoot = buildDefaultPageStudioRoot("Home", false);
    const attNode = buildDefaultStudioNode({
      id: "att-main",
      name: "Attachment",
      componentType: "attachment",
    });
    const studioRoot = insertStudioNode(baseRoot, baseRoot.id, attNode, 0);

    const pageNode: BackendNode = {
      id: "page-home",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/",
        studioSchemaVersion: 2,
        studioRoot,
      },
    };
    const chain = resolveNextjsSegmentChain(pageNode, webAppNode, [webAppNode, pageNode], []);

    const { container } = render(
      <StudioDesignStage
        activeTargetNode={pageNode}
        segmentChain={chain}
        studioRoot={studioRoot}
        childPagesForLayout={[]}
        selectedNodeId="att-main"
        activeOverlayNodeId={null}
        viewport="desktop"
        darkPreview={false}
        motionReplayKey={0}
        customComponents={[]}
        onSelectTargetNode={vi.fn()}
        onSelectNode={vi.fn()}
        onUpdateNode={vi.fn()}
        onInsertIntoFrame={vi.fn()}
        onMoveNode={vi.fn()}
        onOpenOverlay={vi.fn()}
        onCloseOverlay={vi.fn()}
      />,
    );

    const stageEl = screen.getByTestId("studio-stage-viewport");
    Object.defineProperty(stageEl, "clientWidth", { configurable: true, value: 1000 });
    Object.defineProperty(stageEl, "clientHeight", { configurable: true, value: 700 });
    mockRect(stageEl, { left: 0, top: 0, width: 1000, height: 700 });

    const attEl = container.querySelector(
      '[data-artboard-id="single-desktop"][data-node-id="att-main"]',
    )!;
    mockRect(attEl, { left: 40, top: 60, width: 320, height: 52 });

    await act(async () => {
      fireEvent.scroll(stageEl);
      await new Promise((r) => setTimeout(r, 10));
    });

    const selectionOverlay = screen.getByTestId("overlay-selection-single-desktop-att-main");
    expect(selectionOverlay).toBeInTheDocument();
    expect(selectionOverlay.className).toContain("border-violet-500");
  });

  it("compiles composable AttachmentGroup, Attachment, AttachmentMedia, AttachmentContent, AttachmentTitle, AttachmentDescription, AttachmentActions, AttachmentAction, and AttachmentTrigger cleanly", () => {
    const root = buildDefaultPageStudioRoot("Files", false);
    const groupNode = buildDefaultStudioNode({
      id: "att-grp",
      name: "Files",
      componentType: "attachment-group",
    }) as StudioComponentNode;
    const firstAtt = groupNode.slots!.content!.children[0] as StudioComponentNode;
    firstAtt.propMappings = {
      attachmentState: "error",
      attachmentSize: "sm",
      orientation: "vertical",
    };
    const triggerNode = buildDefaultStudioNode({
      id: "att-trig",
      name: "Open",
      componentType: "attachment-trigger",
    }) as StudioComponentNode;
    triggerNode.href = "https://example.com/file.pdf";
    firstAtt.slots!.content!.children.push(triggerNode);

    const studioRoot = insertStudioNode(root, root.id, groupNode, 0);
    const files = compileStudioTreeToFiles({
      rootFrame: studioRoot,
      outputDir: "app/files",
      compName: "FilesPage",
    });
    const pageFile = files[files.length - 1]?.content ?? "";
    expect(pageFile).toContain("<AttachmentGroup>");
    expect(pageFile).toContain('<Attachment state="error" size="sm" orientation="vertical">');
    expect(pageFile).toContain("<AttachmentMedia>");
    expect(pageFile).toContain("<AttachmentContent>");
    expect(pageFile).toContain("<AttachmentTitle>");
    expect(pageFile).toContain("<AttachmentDescription>");
    expect(pageFile).toContain("<AttachmentActions>");
    expect(pageFile).toContain("<AttachmentAction");
    expect(pageFile).toContain('<AttachmentTrigger asChild><a href="https://example.com/file.pdf"');
  });
});
