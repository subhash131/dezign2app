import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, fireEvent } from "@testing-library/react";
import { HookCallStep } from "../HookCallStep";
import { formatStepCodePreview } from "../FrontendStepRowHeader";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import type { BackendNode } from "@workspace/canvas";
import type { FrontendActionStepDraft } from "../types";

vi.mock("@workspace/ui/components/select", () => ({
  Select: ({
    children,
    value,
    onValueChange,
  }: {
    children?: React.ReactNode;
    value?: string;
    onValueChange?: (val: string) => void;
  }) => (
    <select
      data-testid="mock-select"
      value={value}
      onChange={(e) => onValueChange?.(e.target.value)}
    >
      {children}
    </select>
  ),
  SelectTrigger: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  SelectValue: ({ placeholder }: { placeholder?: string }) => (
    <option value="">{placeholder}</option>
  ),
  SelectContent: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  SelectItem: ({ children, value }: { children?: React.ReactNode; value?: string }) => (
    <option value={value}>{children}</option>
  ),
}));

describe("HookCallStep", () => {
  const nodes: BackendNode[] = [
    {
      id: "page-1",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "/", zoneId: "zone-public" },
    },
    {
      id: "hook-zone-public",
      type: "hook",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Public Zone Hooks",
        scope: "zone",
        zoneId: "zone-public",
        reactHooks: [
          {
            id: "h-count",
            name: "count",
            hookType: "useState",
            valueType: "number",
          },
          {
            id: "h-fn",
            name: "refreshFeed",
            hookType: "custom",
            inputParams: [
              { id: "p1", name: "limit", type: "number", required: true, defaultValue: "10" },
            ],
          },
        ],
      },
    },
    {
      id: "hook-other-zone",
      type: "hook",
      position: { x: 0, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "Private Zone Hooks",
        scope: "zone",
        zoneId: "zone-private",
        reactHooks: [
          { id: "h-chat", name: "messages", hookType: "useState", valueType: "string[]" },
        ],
      },
    },
  ];

  beforeEach(() => {
    useBackendCanvasStore.setState({ nodes, edges: [] });
  });

  it("restricts accessible hook nodes to the current page zone scope", () => {
    const draft: FrontendActionStepDraft = {
      id: "step-1",
      order: 1,
      type: "hook_call",
      hookCallMode: "call",
    };

    const { queryByText, getByText } = render(
      <HookCallStep
        draft={draft}
        allSteps={[draft]}
        stepIndex={0}
        allNodes={nodes}
        webPageNodeId="page-1"
        onChange={vi.fn()}
      />,
    );

    expect(getByText("Public Zone Hooks")).toBeTruthy();
    expect(queryByText("Private Zone Hooks")).toBeNull();
  });

  it("switches to setter mode when selecting a useState hook", () => {
    const onChange = vi.fn();
    const draft: FrontendActionStepDraft = {
      id: "step-1",
      order: 1,
      type: "hook_call",
      hookNodeId: "hook-zone-public",
      hookId: "h-fn",
      hookName: "refreshFeed",
      hookCallMode: "call",
    };

    const { getAllByTestId } = render(
      <HookCallStep
        draft={draft}
        allSteps={[draft]}
        stepIndex={0}
        allNodes={nodes}
        webPageNodeId="page-1"
        onChange={onChange}
      />,
    );

    const hookItemSelect = getAllByTestId("mock-select")[1]!;
    fireEvent.change(hookItemSelect, { target: { value: "h-count" } });

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        hookNodeId: "hook-zone-public",
        hookId: "h-count",
        hookName: "count",
        hookScope: "zone",
        hookType: "useState",
        hookCallMode: "setter",
        hookSetterName: "setCount",
      }),
    );
  });

  it("formats code preview for setter, dispatch, and call modes", () => {
    expect(
      formatStepCodePreview(
        {
          id: "s1",
          order: 1,
          type: "hook_call",
          hookName: "count",
          hookCallMode: "setter",
          hookSetterName: "setCount",
          hookValueSource: { kind: "literal", value: "5" },
        },
        nodes,
        [],
      ),
    ).toBe('setCount("5")');

    expect(
      formatStepCodePreview(
        {
          id: "s2",
          order: 2,
          type: "hook_call",
          hookName: "state",
          hookCallMode: "dispatch",
          hookActionName: "RESET",
        },
        nodes,
        [],
      ),
    ).toBe('dispatch({ type: "RESET" })');

    expect(
      formatStepCodePreview(
        {
          id: "s3",
          order: 3,
          type: "hook_call",
          hookName: "refreshFeed",
          hookCallMode: "call",
          outputVariable: "feedData",
          hookBindings: [{ argName: "limit", source: { kind: "literal", value: "10" } }],
        },
        nodes,
        [],
      ),
    ).toBe('const feedData = refreshFeed("10")');

    expect(
      formatStepCodePreview(
        {
          id: "s4",
          order: 4,
          type: "hook_call",
          hookName: "email",
          hookCallMode: "setter",
          hookSetterName: "setEmail",
          // @ts-expect-error -- intentionally testing runtime fallback when fieldName is undefined
          hookValueSource: { kind: "user_input", fieldName: undefined },
        },
        nodes,
        [],
      ),
    ).toBe("setEmail(state)");
  });

  it("includes section-local and page-local hooks and selects local useState in setter mode", () => {
    const localNodes: BackendNode[] = [
      {
        id: "page-local",
        type: "webPage",
        position: { x: 0, y: 0 },
        fractionalIndex: "a0",
        data: {
          label: "/demo",
          localHooks: [
            { id: "ph-1", name: "pageFlag", hookType: "useState", valueType: "boolean" },
          ],
          sections: [
            {
              id: "sec-1",
              name: "Main Section",
              renderMode: "client",
              actions: [{ id: "act-1", name: "pageLoad", event: "onMount" }],
              localHooks: [
                { id: "sh-1", name: "state2", hookType: "useState", valueType: "string" },
              ],
            },
          ],
        },
      },
    ];
    useBackendCanvasStore.setState({ nodes: localNodes, edges: [] });

    const onChange = vi.fn();
    const draft: FrontendActionStepDraft = {
      id: "step-local",
      order: 1,
      type: "hook_call",
      hookCallMode: "call",
    };

    const { getByText, getAllByTestId } = render(
      <HookCallStep
        draft={draft}
        allSteps={[draft]}
        stepIndex={0}
        allNodes={localNodes}
        webPageNodeId="page-local"
        actionId="act-1"
        onChange={onChange}
      />,
    );

    expect(getByText("Main Section Hooks")).toBeTruthy();
    expect(getByText("Page Hooks (Local)")).toBeTruthy();

    fireEvent.change(getAllByTestId("mock-select")[0]!, {
      target: { value: "local:section:sec-1" },
    });

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        hookNodeId: "local:section:sec-1",
        hookId: "sh-1",
        hookName: "state2",
        hookScope: undefined,
        hookType: "useState",
        hookCallMode: "setter",
        hookSetterName: "setState2",
      }),
    );
  });
});
