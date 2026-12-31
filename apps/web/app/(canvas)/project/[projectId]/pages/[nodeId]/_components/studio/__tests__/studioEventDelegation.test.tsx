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

  it("executes transformer code and skips response-backed storeActionBindings so multi-digit calculator input accumulates in devicePreview", async () => {
    const makeBtn = (id: string, val: string) => {
      const btn = buildDefaultStudioNode({ id, name: `Button ${val}`, componentType: "button" });
      btn.label = val;
      btn.dataset = { value: val };
      return btn;
    };

    const keypadFrame: StudioFrameNode = {
      id: "calc-keypad-container",
      nodeType: "frame",
      name: "Calculator Keypad",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      frameLayout: { display: "grid", gridColumns: 4, gap: 8 },
      eventBindings: {
        click: {
          event: "click",
          targetKind: "action",
          actionId: "act-calc-btn",
          actionName: "handleCalculatorButtonClick",
        },
      },
      children: [makeBtn("btn-7", "7"), makeBtn("btn-8", "8"), makeBtn("btn-add", "+"), makeBtn("btn-2", "2"), makeBtn("btn-eq", "=")],
    };

    const root = buildDefaultPageStudioRoot("Calc", false);
    const studioRoot: StudioFrameNode = { ...root, children: [keypadFrame] };

    const storeNode: BackendNode = {
      id: "store-app",
      type: "state_store",
      fractionalIndex: "a0a",
      position: { x: 0, y: 0 },
      data: {
        label: "useAppStore",
        storeName: "useAppStore",
        fields: [
          { id: "fld-disp", name: "display", type: "string", defaultValue: "0" },
          { id: "fld-act", name: "activeButton", type: "string", defaultValue: "" },
        ],
      },
    };

    const transformerNode: BackendNode = {
      id: "tr-calc",
      type: "transformer",
      fractionalIndex: "a0b",
      position: { x: 0, y: 100 },
      data: {
        label: "applyCalculatorButton",
        functionName: "applyCalculatorButton",
        code: `const btn = button.trim();
let nextDisplay = currentDisplay || "0";
if (btn === "=") {
  const tokens = nextDisplay.match(/\\d+(?:\\.\\d+)?|[+\\-*/]/g) || [];
  const nums: number[] = [];
  const ops: string[] = [];
  nums.push(Number(tokens[0] ?? 0));
  for (let i = 1; i + 1 < tokens.length; i += 2) {
    ops.push(tokens[i]!);
    nums.push(Number(tokens[i + 1]));
  }
  let total = nums[0] ?? 0;
  for (let i = 0; i < ops.length; i++) {
    total = ops[i] === "-" ? total - (nums[i + 1] ?? 0) : total + (nums[i + 1] ?? 0);
  }
  nextDisplay = String(total);
} else if (/^[0-9]$/.test(btn)) {
  nextDisplay = nextDisplay === "0" ? btn : \`\${nextDisplay}\${btn}\`;
} else if (/^[+\\-*/.]$/.test(btn)) {
  nextDisplay = \`\${nextDisplay}\${btn}\`;
}
return { nextDisplay, pressedButton: btn };`,
      },
    };

    const sections: PageSection[] = [
      {
        id: "sec-main",
        name: "Main",
        renderMode: "client",
        stateObjects: [
          { id: "st-disp", name: "display", type: "string", defaultValue: "0", storeName: "useAppStore", storeNodeId: "store-app" },
          { id: "st-act", name: "activeButton", type: "string", defaultValue: "", storeName: "useAppStore", storeNodeId: "store-app" },
        ],
        actions: [
          {
            id: "act-calc-btn",
            name: "handleCalculatorButtonClick",
            event: "click",
            actionType: "custom",
            storeActionBindings: [
              {
                id: "sab-disp",
                storeNodeId: "store-app",
                storeName: "useAppStore",
                targetFieldName: "display",
                actionType: "set",
                updateSource: "response",
              },
            ],
            actionSteps: [
              {
                id: "step-apply",
                order: 1,
                type: "transform",
                transformerNodeId: "tr-calc",
                transformerName: "applyCalculatorButton",
                outputVariable: "calcResult",
                transformBindings: [
                  { argName: "currentDisplay", source: { kind: "state_var", sourceType: "store", stateKey: "display", storeName: "useAppStore" } },
                  { argName: "button", source: { kind: "event_target", targetRef: "target", propPath: "dataset.value" } },
                ],
              },
              {
                id: "step-set-disp",
                order: 2,
                type: "state_mutation",
                stateTargetKind: "store",
                stateStoreNodeId: "store-app",
                stateKey: "display",
                stateUpdateType: "set",
                stateActionName: "set",
                stateValueSource: { kind: "prev_response", stepId: "step-apply", fieldPath: "nextDisplay" },
              },
              {
                id: "step-set-act",
                order: 3,
                type: "state_mutation",
                stateTargetKind: "store",
                stateStoreNodeId: "store-app",
                stateKey: "activeButton",
                stateUpdateType: "set",
                stateActionName: "set",
                stateValueSource: { kind: "prev_response", stepId: "step-apply", fieldPath: "pressedButton" },
              },
            ],
          },
        ],
        componentBindings: [],
      },
    ];

    const pageNode: BackendNode = {
      id: "page-calc",
      type: "webPage",
      fractionalIndex: "a0",
      position: { x: 0, y: 0 },
      data: { label: "/", sections, studioRoot },
    };

    const allNodes = [storeNode, transformerNode, pageNode];

    function CalcHarness() {
      const [previewStateValues, setPreviewStateValues] = React.useState<Record<string, unknown>>({});
      const runtime = useStudioPreviewRuntime({
        activeTargetNode: pageNode,
        studioRoot,
        sections,
        allNodes,
        endpoints: [],
        devicePreview: true,
        previewStateValues,
        setPreviewStateValues,
      });

      return (
        <StudioPreviewRuntimeContext.Provider value={runtime}>
          <div data-testid="calc-display">
            {String(previewStateValues["store:useAppStore:display"] ?? "")}
          </div>
          <div data-testid="calc-active">
            {String(previewStateValues["store:useAppStore:activeButton"] ?? "")}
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

    const { getByText, getByTestId, container } = render(<CalcHarness />);
    await waitFor(() => {
      expect(getByTestId("calc-display").textContent).toBe("0");
    });

    fireEvent.click(getByText("7"));
    await waitFor(() => expect(getByTestId("calc-display").textContent).toBe("7"));

    fireEvent.click(getByText("8"));
    await waitFor(() => expect(getByTestId("calc-display").textContent).toBe("78"));

    fireEvent.click(getByText("+"));
    await waitFor(() => expect(getByTestId("calc-display").textContent).toBe("78+"));

    fireEvent.click(getByText("2"));
    await waitFor(() => expect(getByTestId("calc-display").textContent).toBe("78+2"));

    fireEvent.click(getByText("="));
    await waitFor(() => {
      expect(getByTestId("calc-display").textContent).toBe("80");
      expect(getByTestId("calc-active").textContent).toBe("=");
    });

    // Clicking empty space inside the keypad container should leave display intact
    const keypadEl = container.querySelector('[data-node-id="calc-keypad-container"]')!;
    fireEvent.click(keypadEl);
    expect(getByTestId("calc-display").textContent).toBe("80");
  });
});
