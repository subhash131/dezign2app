import { describe, expect, it } from "vitest";
import {
  deduplicateCanvasContextReferences,
  groupContextReferencesToQueryInput,
  type CanvasContextReference,
} from "@workspace/types";
import {
  buildCanvasContextOptions,
  buildCanvasContextTree,
  filterCanvasContextOptions,
  findMentionTriggerAtCursor,
  resolveTreePath,
} from "../CanvasContextPicker";
import type { BackendNode, SimulationTestCase } from "@/types/canvas";
import type { EndpointWithNode, EventWithNode } from "@/lib/stores/backendCanvasStore";

describe("CanvasContextPicker & @workspace/types context reference helpers", () => {
  const nodes: BackendNode[] = [
    {
      id: "service-1",
      type: "service",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "Orders Service" },
    },
    {
      id: "page-1",
      type: "webPage",
      position: { x: 100, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Checkout Page",
        route: "/checkout",
        sections: [
          {
            id: "sec-main",
            name: "Main Content",
            actions: [
              {
                id: "act-submit",
                name: "submitOrder",
                event: "submit",
                actionSteps: [
                  { id: "step-api", name: "Call Orders API", type: "api_call", order: 0 },
                ],
              },
            ],
            stateObjects: [{ id: "st-cart", name: "cartItems", type: "array" }],
          },
        ],
      },
    },
  ];

  const endpoints: EndpointWithNode[] = [
    {
      id: "ep-create-order",
      nodeId: "service-1",
      type: "POST",
      name: "/orders",
      pipelineSteps: [{ id: "pstep-1", name: "Validate Cart", type: "condition" }],
    } as EndpointWithNode,
  ];

  const events: EventWithNode[] = [
    {
      id: "ev-order-created",
      nodeId: "service-1",
      variant: "publish",
      name: "order.created",
    },
  ];

  const testCases: SimulationTestCase[] = [
    {
      id: "tc-1",
      name: "Create Order 201",
      targetNodeId: "service-1",
    },
  ];

  it("builds strictly typed references with id, name, kind, and parentNodeId", () => {
    const options = buildCanvasContextOptions({
      nodes,
      endpoints,
      events,
      testCases,
    });

    expect(options).toEqual(
      expect.arrayContaining([
        {
          kind: "node",
          id: "service-1",
          name: "Orders Service",
          nodeType: "service",
        },
        {
          kind: "endpoint",
          id: "ep-create-order",
          name: "POST /orders",
          parentNodeId: "service-1",
          parentNodeName: "Orders Service",
          method: "POST",
        },
        {
          kind: "subItem",
          subKind: "sectionAction",
          id: "act-submit",
          name: "submitOrder",
          path: "Checkout Page > Main Content > Actions > submitOrder",
          parentNodeId: "page-1",
          parentNodeName: "Checkout Page",
          parentNodeType: "webPage",
          ancestorIds: ["sec-main"],
        },
        {
          kind: "subItem",
          subKind: "pipelineStep",
          id: "pstep-1",
          name: "Validate Cart",
          path: "Orders Service > POST /orders > Pipeline Steps > Validate Cart",
          parentNodeId: "service-1",
          parentNodeName: "Orders Service",
          parentNodeType: "service",
          ancestorIds: ["ep-create-order"],
        },
        {
          kind: "testCase",
          id: "tc-1",
          name: "Create Order 201",
          targetNodeId: "service-1",
        },
      ]),
    );
  });

  it("supports hierarchical drill-down navigation (@node -> subgroup/section -> item)", () => {
    const tree = buildCanvasContextTree({
      nodes,
      endpoints,
      events,
      testCases,
    });

    const pageNode = tree.find((i) => i.key === "node:page-1")!;
    expect(pageNode.children?.map((c) => c.label)).toEqual(["Sections"]);

    const { breadcrumbs, currentItems } = resolveTreePath(tree, [
      "node:page-1",
      "folder:page-1:sections",
      "sub:page-1:section::sec-main",
      "folder:page-1:sec-main:actions",
    ]);

    expect(breadcrumbs.map((b) => b.label)).toEqual([
      "Checkout Page",
      "Sections",
      "Main Content",
      "Actions",
    ]);
    expect(currentItems).toHaveLength(1);
    expect(currentItems[0]?.reference).toEqual({
      kind: "subItem",
      subKind: "sectionAction",
      id: "act-submit",
      name: "submitOrder",
      path: "Checkout Page > Main Content > Actions > submitOrder",
      parentNodeId: "page-1",
      parentNodeName: "Checkout Page",
      parentNodeType: "webPage",
      ancestorIds: ["sec-main"],
    });
  });

  it("filters options by name, id, parentNodeName, or nodeType", () => {
    const options = buildCanvasContextOptions({
      nodes,
      endpoints,
      events,
      testCases,
    });

    expect(filterCanvasContextOptions(options, "orders")).toHaveLength(5);
    expect(filterCanvasContextOptions(options, "ep-create-order")).toHaveLength(1);
    expect(filterCanvasContextOptions(options, "webPage")).toHaveLength(1);
    expect(filterCanvasContextOptions(options, "Create Order 201")).toHaveLength(1);
    expect(filterCanvasContextOptions(options, "submitOrder")).toHaveLength(2);
  });

  it("detects @mention triggers right before cursor without matching email addresses", () => {
    const tree = buildCanvasContextTree({
      nodes,
      endpoints,
      events,
      testCases,
    });

    expect(findMentionTriggerAtCursor("@ord", 4, tree)).toEqual({
      startIndex: 0,
      endIndex: 4,
      query: "ord",
      resolvedPathKeys: [],
    });
    expect(findMentionTriggerAtCursor("Fix @POST", 9, tree)).toEqual({
      startIndex: 4,
      endIndex: 9,
      query: "POST",
      resolvedPathKeys: [],
    });
    expect(findMentionTriggerAtCursor("@Orders Service", 15, tree)).toEqual({
      startIndex: 0,
      endIndex: 15,
      query: "Orders Service",
      resolvedPathKeys: [],
    });
    expect(
      findMentionTriggerAtCursor("@Orders Service:Endpoints:POST", 30, tree),
    ).toEqual({
      startIndex: 0,
      endIndex: 30,
      query: "POST",
      resolvedPathKeys: ["node:service-1", "folder:service-1:endpoints"],
    });
    expect(
      findMentionTriggerAtCursor("@Orders Service please fix", 26, tree),
    ).toBeNull();
    expect(findMentionTriggerAtCursor("user@example.com", 16, tree)).toBeNull();
  });

  it("deduplicates and groups references into TargetedCanvasElementsInput", () => {
    const refs: CanvasContextReference[] = [
      { kind: "node", id: "service-1", name: "Orders Service", nodeType: "service" },
      { kind: "node", id: "service-1", name: "Orders Service", nodeType: "service" },
      {
        kind: "endpoint",
        id: "ep-create-order",
        name: "POST /orders",
        parentNodeId: "service-1",
        parentNodeName: "Orders Service",
        method: "POST",
      },
      {
        kind: "testCase",
        id: "tc-1",
        name: "Create Order 201",
        targetNodeId: "service-1",
      },
      {
        kind: "subItem",
        subKind: "sectionAction",
        id: "act-submit",
        name: "submitOrder",
        path: "Checkout Page > Main Content > Actions > submitOrder",
        parentNodeId: "page-1",
        parentNodeName: "Checkout Page",
        parentNodeType: "webPage",
        ancestorIds: ["sec-main"],
      },
    ];

    const deduped = deduplicateCanvasContextReferences(refs);
    expect(deduped).toHaveLength(4);

    const queryInput = groupContextReferencesToQueryInput(deduped);
    expect(queryInput).toEqual({
      nodeIds: ["service-1", "page-1"],
      endpointRefs: [{ nodeId: "service-1", endpointId: "ep-create-order" }],
      testCaseIds: ["tc-1"],
      includeConnectedEdges: true,
    });
  });
});
