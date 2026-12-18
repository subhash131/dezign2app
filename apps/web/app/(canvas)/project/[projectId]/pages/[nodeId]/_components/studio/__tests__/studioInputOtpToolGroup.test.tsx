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

describe("InputOTP composable tool group, selection & compiler", () => {
  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      return window.setTimeout(() => cb(performance.now()), 0);
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      window.clearTimeout(id);
    });
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("groups InputOTP and its sub-components under an Input OTP tool group in the palette", () => {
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

    const otpGroup = container.querySelector('[data-tool-group="input-otp"]');
    expect(otpGroup).toBeInTheDocument();
    if (!(otpGroup instanceof HTMLElement)) {
      throw new Error("Expected input-otp tool group");
    }
    expect(within(otpGroup).getAllByText("Input OTP").length).toBeGreaterThanOrEqual(2);
    expect(within(otpGroup).getByText("Input OTP Group")).toBeInTheDocument();
    expect(within(otpGroup).getByText("Input OTP Slot")).toBeInTheDocument();
    expect(within(otpGroup).getByText("Input OTP Separator")).toBeInTheDocument();

    fireEvent.click(within(otpGroup).getByText("Input OTP Slot"));
    expect(onInsertComponent).toHaveBeenCalledWith("input-otp-slot");
  });

  it("builds composable InputOTP and allows selecting InputOTPGroup, InputOTPSeparator, and InputOTPSlot", () => {
    const built = buildDefaultStudioNode({
      id: "otp-1",
      name: "Input OTP",
      componentType: "input-otp",
    }) as StudioComponentNode;

    const grp1 = built.slots?.content?.children[0] as StudioComponentNode;
    const sep = built.slots?.content?.children[1] as StudioComponentNode;
    const grp2 = built.slots?.content?.children[2] as StudioComponentNode;
    expect(grp1.componentType).toBe("input-otp-group");
    expect(sep.componentType).toBe("input-otp-separator");
    expect(grp2.componentType).toBe("input-otp-group");

    const firstSlot = grp1.slots?.content?.children[0] as StudioComponentNode;
    expect(firstSlot.componentType).toBe("input-otp-slot");
    expect(firstSlot.propMappings?.slotIndex).toBe(0);

    const onSelectNode = vi.fn();
    const { container } = render(
      <StudioNodeRenderer
        node={built}
        viewport="desktop"
        selectedNodeId={firstSlot.id}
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

    const slotWrapper = container.querySelector(`[data-node-id="${firstSlot.id}"]`) as HTMLElement;
    expect(slotWrapper.querySelector(".ring-2.ring-violet-500")).toBeInTheDocument();

    const sepWrapper = container.querySelector(`[data-node-id="${sep.id}"]`) as HTMLElement;
    fireEvent.click(sepWrapper);
    expect(onSelectNode).toHaveBeenCalledWith(sep.id);
  });

  it("renders purple selection indicator in StudioEditorOverlay for InputOTP", async () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "App" },
    };

    const baseRoot = buildDefaultPageStudioRoot("Home", false);
    const otpNode = buildDefaultStudioNode({
      id: "otp-main",
      name: "OTP",
      componentType: "input-otp",
    });
    const studioRoot = insertStudioNode(baseRoot, baseRoot.id, otpNode, 0);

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
        selectedNodeId="otp-main"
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

    const otpEl = container.querySelector(
      '[data-artboard-id="single-desktop"][data-node-id="otp-main"]',
    )!;
    mockRect(otpEl, { left: 40, top: 60, width: 220, height: 32 });

    await act(async () => {
      fireEvent.scroll(stageEl);
      await new Promise((r) => setTimeout(r, 10));
    });

    const selectionOverlay = screen.getByTestId("overlay-selection-single-desktop-otp-main");
    expect(selectionOverlay).toBeInTheDocument();
    expect(selectionOverlay.className).toContain("border-violet-500");
  });

  it("compiles composable InputOTP, InputOTPGroup, InputOTPSlot, InputOTPSeparator, and pattern cleanly", () => {
    const root = buildDefaultPageStudioRoot("Verify", false);
    const otpNode = buildDefaultStudioNode({
      id: "otp-verify",
      name: "VerifyOTP",
      componentType: "input-otp",
    }) as StudioComponentNode;
    otpNode.propMappings = { maxLength: 6, otpPattern: "digits_and_chars" };
    const firstGrp = otpNode.slots!.content!.children[0] as StudioComponentNode;
    const firstSlot = firstGrp.slots!.content!.children[0] as StudioComponentNode;
    firstSlot.propMappings = { slotIndex: 0, invalid: true };

    const studioRoot = insertStudioNode(root, root.id, otpNode, 0);
    const files = compileStudioTreeToFiles({
      rootFrame: studioRoot,
      outputDir: "app/verify",
      compName: "VerifyPage",
    });
    const pageFile = files[files.length - 1]?.content ?? "";
    expect(pageFile).toContain("REGEXP_ONLY_DIGITS_AND_CHARS");
    expect(pageFile).toContain("<InputOTP maxLength={6} pattern={REGEXP_ONLY_DIGITS_AND_CHARS}>");
    expect(pageFile).toContain("<InputOTPGroup>");
    expect(pageFile).toContain("<InputOTPSlot index={0} aria-invalid />");
    expect(pageFile).toContain("<InputOTPSeparator />");
  });
});
