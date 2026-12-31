import { beforeEach, describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import {
  hydrateStudioTreeFromRecords,
  type StudioFrameNode,
  type StudioNodeRecord,
} from "@workspace/canvas";

const mockStore = {
  nodes: new Map<string, Record<string, unknown>>(),
  studioDocs: new Map<string, Record<string, unknown>>(),
  studioNodes: new Map<string, StudioNodeRecord[]>(),
};

vi.mock("convex/browser", () => {
  class MockConvexHttpClient {
    setAuth(_token: string) {}

    async query(ref: unknown) {
      const name = getFunctionName(ref as Parameters<typeof getFunctionName>[0]);
      if (name === "canvas:getBackendElements") {
        return {
          nodes: Array.from(mockStore.nodes.values()),
          edges: [],
          endpoints: [],
          events: [],
          identityProviders: [],
          testCases: [],
        };
      }
      if (name === "canvas:getStudioDocumentsByProject") {
        return Array.from(mockStore.studioDocs.values());
      }
      if (name === "canvas:getStudioNodesByProject") {
        return Array.from(mockStore.studioNodes.values()).flat();
      }
      throw new Error(`Unexpected query in mock: ${name}`);
    }

    async mutation(ref: unknown, args: Record<string, unknown>) {
      const name = getFunctionName(ref as Parameters<typeof getFunctionName>[0]);
      switch (name) {
        case "canvas:patchNodeData": {
          const existing = mockStore.nodes.get(String(args.nodeId));
          if (existing) {
            existing.data = {
              ...((existing.data as Record<string, unknown>) || {}),
              ...((args.patch as Record<string, unknown>) || {}),
            };
          }
          return null;
        }
        case "canvas:syncPageStudioNodes": {
          const pageNodeId = String(args.pageNodeId);
          mockStore.studioDocs.set(pageNodeId, {
            nodeId: pageNodeId,
            docType: args.docType ?? "page",
            studioSchemaVersion: args.studioSchemaVersion ?? 2,
            rootNodeId: args.rootNodeId,
            updatedAt: Date.now(),
          });
          mockStore.studioNodes.set(
            pageNodeId,
            (args.nodes as StudioNodeRecord[]) || [],
          );
          return null;
        }
        default:
          if (
            name.startsWith("canvas:upsertWebPage") ||
            name.startsWith("canvas:removeWebPage") ||
            name === "canvas:upsertStudioDocument"
          ) {
            return null;
          }
          throw new Error(`Unexpected mutation in mock: ${name}`);
      }
    }
  }

  return { ConvexHttpClient: MockConvexHttpClient };
});

import {
  inspectStudioTreeTool,
  mutateStudioNodeTool,
  upsertStudioTreeTool,
} from "../tools";

const toolConfig = {
  configurable: {
    state: {
      projectId: "proj-delegation",
      convexUrl: "https://example.convex.cloud",
      token: "tok-test",
    },
  },
};

describe("Studio MCP tools dataset and frame eventBindings support", () => {
  beforeEach(() => {
    mockStore.nodes.clear();
    mockStore.studioDocs.clear();
    mockStore.studioNodes.clear();
    mockStore.nodes.set("webapp_calc", {
      nodeId: "webapp_calc",
      type: "webApp",
      position: { x: 0, y: 0 },
      data: { label: "CalcApp", appSlug: "calc-app" },
    });
    mockStore.nodes.set("page_calc", {
      nodeId: "page_calc",
      type: "webPage",
      position: { x: 200, y: 0 },
      data: {
        label: "/",
        route: "/",
        appSlug: "calc-app",
        sections: [
          {
            id: "sec-main",
            name: "Main",
            renderMode: "client",
            actions: [
              {
                id: "act-calc-click",
                name: "handleCalculatorButtonClick",
                event: "click",
              },
            ],
            componentBindings: [],
          },
        ],
      },
    });
  });

  it("persists frame eventBindings and child dataset across upsert_studio_tree, mutate_studio_node, and inspect_studio_tree", async () => {
    const upsertRaw = await upsertStudioTreeTool.invoke(
      {
        webPageNodeId: "page_calc",
        mode: "replace_root",
        rootFrame: {
          id: "root_calc",
          name: "/",
          nodeType: "frame",
          frameLayout: { display: "stack-v", gap: 16 },
          children: [
            {
              id: "keypad_frame",
              name: "Keypad",
              nodeType: "frame",
              frameLayout: { display: "grid", gridColumns: 4, gap: 8 },
              eventBindings: {
                click: {
                  event: "click",
                  targetKind: "action",
                  actionName: "handleCalculatorButtonClick",
                },
              },
              children: [
                {
                  id: "btn_7",
                  name: "Button 7",
                  nodeType: "component",
                  componentType: "button",
                  label: "7",
                  dataset: { value: "7" },
                },
              ],
            },
          ],
        },
      },
      toolConfig,
    );

    const upsertRes = JSON.parse(String(upsertRaw));
    expect(upsertRes.ok).toBe(true);

    // Mutate frame eventBindings and button dataset via mutate_studio_node
    const mutateBtnRaw = await mutateStudioNodeTool.invoke(
      {
        webPageNodeId: "page_calc",
        operation: "update",
        targetNodeId: "btn_7",
        patch: {
          dataset: { key: "Digit7" },
        },
      },
      toolConfig,
    );
    expect(JSON.parse(String(mutateBtnRaw)).ok).toBe(true);

    const hydrated = hydrateStudioTreeFromRecords(
      mockStore.studioNodes.get("page_calc") ?? [],
    );
    const keypad = hydrated?.children[0] as StudioFrameNode | undefined;
    expect(keypad?.nodeType).toBe("frame");
    expect(keypad?.eventBindings?.click).toEqual({
      event: "click",
      targetKind: "action",
      actionId: "act-calc-click",
      actionName: "handleCalculatorButtonClick",
    });
    expect(keypad?.children[0]?.dataset).toEqual({ value: "7", key: "Digit7" });

    // inspect_studio_tree surfaces both frame.eventBindings and child dataset
    const inspectRaw = await inspectStudioTreeTool.invoke(
      { webPageNodeId: "page_calc" },
      toolConfig,
    );
    const inspectRes = JSON.parse(String(inspectRaw));
    expect(inspectRes.ok).toBe(true);
    const inspectedKeypad = inspectRes.studioTree.children[0];
    expect(inspectedKeypad.eventBindings?.click?.actionId).toBe("act-calc-click");
    expect(inspectedKeypad.children[0].dataset).toEqual({ value: "7", key: "Digit7" });
  });
});
