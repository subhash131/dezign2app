import React from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, waitFor } from "@testing-library/react";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  flattenStudioTreeToRecords,
  hydrateStudioTreeFromRecords,
  type PageSection,
  type StudioFrameNode,
} from "@workspace/canvas";
import type { BackendNode } from "@/types/canvas";
import { StudioPreviewRuntimeContext } from "../bricks/brickRendererTypes";
import { StudioNodeRenderer } from "../StudioNodeRenderer";
import { useStudioPreviewRuntime } from "../workspace/useStudioPreviewRuntime";

describe("Studio parent event delegation", () => {
  it("preserves frame eventBindings and child dataset across flatten/hydrate", () => {
    const root = buildDefaultPageStudioRoot("Calc", false);
    const btn = buildDefaultStudioNode({
      id: "btn-7",
      name: "7",
      componentType: "button",
    });
    btn.label = "7";
    btn.dataset = { value: "7" };

    const keypadFrame: StudioFrameNode = {
      id: "keypad-grid",
      nodeType: "frame",
      name: "Keypad",
      label: "Keypad",
      layout: {
        position: "relative",
        widthMode: "fill",
        heightMode: "hug",
      },
      frameLayout: {
        display: "grid",
        gridColumns: 4,
        gap: 8,
      },
      eventBindings: {
        click: {
          event: "click",
          targetKind: "action",
          actionId: "act-calc",
          actionName: "handleCalcClick",
        },
      },
      children: [btn],
    };

    const tree: StudioFrameNode = {
      ...root,
      children: [keypadFrame],
    };

    const records = flattenStudioTreeToRecords("page-1", tree);
    const hydrated = hydrateStudioTreeFromRecords(records);

    expect(hydrated).not.toBeNull();
    const hydratedKeypad = hydrated!.children[0] as StudioFrameNode;
    expect(hydratedKeypad.eventBindings?.click).toEqual({
      event: "click",
      targetKind: "action",
      actionId: "act-calc",
      actionName: "handleCalcClick",
    });
    expect(hydratedKeypad.children[0]?.dataset).toEqual({ value: "7" });
  });

  it("reads child click events on parent StudioFrameNode in devicePreview", async () => {
    const btn7 = buildDefaultStudioNode({
      id: "btn-7",
      name: "7",
      componentType: "button",
    });
    btn7.label = "7";
    btn7.dataset = { value: "7" };

    const keypadFrame: StudioFrameNode = {
      id: "keypad-grid",
      nodeType: "frame",
      name: "Keypad",
      label: "Keypad",
      layout: {
        position: "relative",
        widthMode: "fill",
        heightMode: "hug",
      },
      frameLayout: {
        display: "grid",
        gridColumns: 4,
        gap: 8,
      },
      eventBindings: {
        click: {
          event: "click",
          targetKind: "action",
          actionId: "act-calc",
          actionName: "handleCalcClick",
        },
      },
      children: [btn7],
    };

    const root = buildDefaultPageStudioRoot("Calc", false);
    const studioRoot: StudioFrameNode = {
      ...root,
      children: [keypadFrame],
    };

    const sections: PageSection[] = [
      {
        id: "sec-main",
        name: "Main",
        renderMode: "client",
        stateObjects: [
          {
            id: "st-display",
            name: "lastPressed",
            type: "string",
            defaultValue: "",
          },
        ],
        actions: [
          {
            id: "act-calc",
            name: "handleCalcClick",
            event: "click",
            actionType: "custom",
            actionSteps: [
              {
                id: "step-set",
                order: 0,
                type: "state_mutation",
                stateTargetKind: "local",
                stateKey: "lastPressed",
                stateUpdateType: "set",
                stateValueSource: {
                  kind: "event_target",
                  targetRef: "target",
                  propPath: "dataset.value",
                },
              },
            ],
          },
        ],
        componentBindings: [],
      },
    ];

    const pageNode: BackendNode = {
      id: "page-1",
      type: "webPage",
      fractionalIndex: "a0",
      position: { x: 0, y: 0 },
      data: {
        label: "Calc",
        sections,
        studioRoot,
      },
    };

    function Harness() {
      const [previewStateValues, setPreviewStateValues] = React.useState<
        Record<string, unknown>
      >({});
      const runtime = useStudioPreviewRuntime({
        activeTargetNode: pageNode,
        studioRoot,
        sections,
        allNodes: [pageNode],
        endpoints: [],
        devicePreview: true,
        previewStateValues,
        setPreviewStateValues,
      });

      return (
        <StudioPreviewRuntimeContext.Provider value={runtime}>
          <div data-testid="state-display">
            {String(previewStateValues.lastPressed ?? "")}
          </div>
          <StudioNodeRenderer
            node={studioRoot}
            viewport="desktop"
            virtualViewport={{ width: 1280, height: 800 }}
            isRoot
            devicePreview
            showInlineSelection={false}
            selectedNodeId={null}
            hoveredNodeId={null}
            customComponents={[]}
            motionReplayKey={0}
            previewStateValues={previewStateValues}
            onSelectNode={() => {}}
            onHoverNode={() => {}}
            onUpdateNode={() => {}}
          />
        </StudioPreviewRuntimeContext.Provider>
      );
    }

    const { getByText, getByTestId } = render(<Harness />);
    fireEvent.click(getByText("7"));

    await waitFor(() => {
      expect(getByTestId("state-display").textContent).toBe("7");
    });
  });
});
