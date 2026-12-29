import { describe, expect, it } from "vitest";
import {
  computeDetailedCanvasDiff,
  type WireSnapshot,
} from "@workspace/backend/canvas/snapshotHelpers";

function makeEmptySnapshot(): WireSnapshot {
  return {
    nodes: [],
    edges: [],
    endpoints: [],
    events: [],
    identityProviders: [],
    testCases: [],
  };
}

describe("computeDetailedCanvasDiff", () => {
  it("reports no changes when before and after snapshots match", () => {
    const base: WireSnapshot = {
      ...makeEmptySnapshot(),
      nodes: [
        {
          nodeId: "page_1",
          type: "webPage",
          position: { x: 0, y: 0 },
          data: { label: "demo-page", route: "/demo-page" } as WireSnapshot["nodes"][number]["data"],
          fractionalIndex: "a0",
        },
      ],
    };

    const diff = computeDetailedCanvasDiff(base, base);
    expect(diff.hasChanges).toBe(false);
    expect(diff.changedNodes).toEqual([]);
    expect(diff.summary).toEqual({
      nodesAdded: 0,
      nodesModified: 0,
      nodesDeleted: 0,
      edgesAdded: 0,
      edgesDeleted: 0,
      endpointsChanged: 0,
      eventsChanged: 0,
      identityProvidersChanged: 0,
      testCasesChanged: 0,
    });
  });

  it("tracks added, modified, and deleted nodes, edges, and service endpoints", () => {
    const before: WireSnapshot = {
      ...makeEmptySnapshot(),
      nodes: [
        {
          nodeId: "page_demo",
          type: "webPage",
          position: { x: 0, y: 0 },
          data: { label: "demo-page" } as WireSnapshot["nodes"][number]["data"],
          fractionalIndex: "a0",
        },
        {
          nodeId: "svc_orders",
          type: "service",
          position: { x: 300, y: 0 },
          data: { label: "Orders API" } as WireSnapshot["nodes"][number]["data"],
          fractionalIndex: "a1",
        },
      ],
      edges: [
        {
          edgeId: "edge_old",
          source: "page_demo",
          target: "svc_orders",
          type: "connection",
          data: {} as WireSnapshot["edges"][number]["data"],
          fractionalIndex: "a0",
        },
      ],
      endpoints: [
        {
          nodeId: "svc_orders",
          endpointId: "ep_1",
          data: { id: "ep_1", name: "/orders", type: "GET" } as WireSnapshot["endpoints"][number]["data"],
        },
      ],
    };

    const after: WireSnapshot = {
      ...makeEmptySnapshot(),
      nodes: [
        {
          nodeId: "svc_orders",
          type: "service",
          position: { x: 300, y: 0 },
          data: { label: "Orders API" } as WireSnapshot["nodes"][number]["data"],
          fractionalIndex: "a1",
        },
        {
          nodeId: "db_1",
          type: "database",
          position: { x: 600, y: 0 },
          data: { label: "Primary DB" } as WireSnapshot["nodes"][number]["data"],
          fractionalIndex: "a2",
        },
      ],
      edges: [
        {
          edgeId: "edge_new",
          source: "svc_orders",
          target: "db_1",
          type: "connection",
          data: {} as WireSnapshot["edges"][number]["data"],
          fractionalIndex: "a1",
        },
      ],
      endpoints: [
        {
          nodeId: "svc_orders",
          endpointId: "ep_1",
          data: { id: "ep_1", name: "/orders", type: "POST" } as WireSnapshot["endpoints"][number]["data"],
        },
      ],
    };

    const diff = computeDetailedCanvasDiff(before, after);
    expect(diff.hasChanges).toBe(true);
    expect(diff.summary).toEqual({
      nodesAdded: 1,
      nodesModified: 0,
      nodesDeleted: 1,
      edgesAdded: 1,
      edgesDeleted: 1,
      endpointsChanged: 1,
      eventsChanged: 0,
      identityProvidersChanged: 0,
      testCasesChanged: 0,
    });
    expect(diff.changedNodes).toEqual([
      { nodeId: "db_1", label: "Primary DB", type: "database", action: "added" },
      { nodeId: "page_demo", label: "demo-page", type: "webPage", action: "deleted" },
      { nodeId: "svc_orders", label: "Orders API", type: "service", action: "modified" },
    ]);
    expect(diff.changeDetails.length).toBeGreaterThanOrEqual(4);
  });

  it("captures field-level previous vs now entries when a WebPage action is renamed", () => {
    const before: WireSnapshot = {
      ...makeEmptySnapshot(),
      nodes: [
        {
          nodeId: "page_conv",
          type: "webPage",
          position: { x: 0, y: 0 },
          data: {
            label: "ai-conversation-interface",
            sections: [
              {
                id: "sec_main",
                name: "Main Content",
                actions: [
                  {
                    id: "act_1",
                    name: "invokeConversationApi",
                    event: "click",
                    actionSteps: [
                      Object.assign(
                        { id: "s1", order: 1, type: "api_call" as const },
                        { route: "/invoke" },
                      ),
                    ],
                  },
                ],
              },
            ],
          },
          fractionalIndex: "a0",
        },
      ],
    };

    const after: WireSnapshot = {
      ...makeEmptySnapshot(),
      nodes: [
        {
          nodeId: "page_conv",
          type: "webPage",
          position: { x: 0, y: 0 },
          data: {
            label: "ai-conversation-interface",
            sections: [
              {
                id: "sec_main",
                name: "Main Content",
                actions: [
                  {
                    id: "act_1",
                    name: "send message",
                    event: "click",
                    actionSteps: [
                      Object.assign(
                        { id: "s1", order: 1, type: "api_call" as const },
                        { route: "/invoke" },
                      ),
                    ],
                  },
                ],
              },
            ],
          },
          fractionalIndex: "a0",
        },
      ],
    };

    const diff = computeDetailedCanvasDiff(before, after);
    expect(diff.hasChanges).toBe(true);
    const nodeDetail = diff.changeDetails.find((d) => d.targetId === "page_conv");
    expect(nodeDetail).toBeDefined();
    expect(nodeDetail!.entries).toEqual([
      {
        path: 'sections["Main Content"].actions["invokeConversationApi"].name',
        previous: '"invokeConversationApi"',
        now: '"send message"',
      },
    ]);
  });

  it("tracks Webpage Studio document and node changes while ignoring aiEditing and updatedAt noise", () => {
    const before: WireSnapshot = {
      ...makeEmptySnapshot(),
      nodes: [
        {
          nodeId: "page_home",
          type: "webPage",
          position: { x: 0, y: 0 },
          data: Object.assign({ label: "Home" }, { aiEditing: false }),
          fractionalIndex: "a0",
        },
      ],
      studioDocuments: [
        {
          nodeId: "page_home",
          docType: "page",
          studioSchemaVersion: 2,
          rootNodeId: "root-home",
          updatedAt: 1000,
        },
      ],
      studioNodes: [
        {
          pageNodeId: "page_home",
          nodeId: "root-home",
          order: 0,
          childrenIds: ["btn-1"],
          nodeType: "frame",
          name: "Root",
          layout: { position: "relative", widthMode: "fill", heightMode: "fill" },
          frameLayout: { display: "stack-h", gap: 12 },
          updatedAt: 1000,
        },
      ],
    };

    const afterOnlyNoise: WireSnapshot = {
      ...before,
      nodes: [
        {
          ...before.nodes[0]!,
          data: Object.assign({ label: "Home" }, { aiEditing: true }),
        },
      ],
      studioDocuments: [{ ...before.studioDocuments![0]!, updatedAt: 5000 }],
      studioNodes: [{ ...before.studioNodes![0]!, updatedAt: 5000 }],
    };

    const noiseDiff = computeDetailedCanvasDiff(before, afterOnlyNoise);
    expect(noiseDiff.hasChanges).toBe(false);

    const afterStudioEdit: WireSnapshot = {
      ...afterOnlyNoise,
      studioNodes: [
        {
          ...before.studioNodes![0]!,
          frameLayout: { display: "stack-v", gap: 24 },
          updatedAt: 9000,
        },
        {
          pageNodeId: "page_home",
          nodeId: "hero-title",
          parentId: "root-home",
          order: 1,
          nodeType: "component",
          componentType: "text",
          name: "Hero Title",
          label: "Welcome",
          layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
          updatedAt: 9000,
        },
      ],
    };

    const diff = computeDetailedCanvasDiff(before, afterStudioEdit);
    expect(diff.hasChanges).toBe(true);
    expect(diff.summary.studioChanged).toBe(2);
    expect(diff.changedNodes).toEqual([
      { nodeId: "page_home", label: "Home", type: "webPage", action: "modified" },
    ]);
    expect(
      diff.changeDetails.some(
        (d) => d.kind === "studio" && d.targetId === "root-home" && d.action === "modified",
      ),
    ).toBe(true);
    expect(
      diff.changeDetails.some(
        (d) => d.kind === "studio" && d.targetId === "hero-title" && d.action === "added",
      ),
    ).toBe(true);
  });
});
