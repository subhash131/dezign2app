import { describe, expect, it } from "vitest";
import {
  deduplicateCanvasContextReferences,
  groupContextReferencesToQueryInput,
  type CanvasContextReference,
} from "@workspace/types";
import {
  buildCanvasContextOptions,
  filterCanvasContextOptions,
  findMentionTriggerAtCursor,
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
      data: { label: "Checkout Page", route: "/checkout" },
    },
  ];

  const endpoints: EndpointWithNode[] = [
    {
      id: "ep-create-order",
      nodeId: "service-1",
      type: "POST",
      name: "/orders",
    },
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

    expect(options).toEqual([
      {
        kind: "node",
        id: "service-1",
        name: "Orders Service",
        nodeType: "service",
      },
      {
        kind: "node",
        id: "page-1",
        name: "Checkout Page",
        nodeType: "webPage",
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
        kind: "event",
        id: "ev-order-created",
        name: "order.created",
        parentNodeId: "service-1",
        parentNodeName: "Orders Service",
        variant: "publish",
      },
      {
        kind: "testCase",
        id: "tc-1",
        name: "Create Order 201",
        targetNodeId: "service-1",
      },
    ]);
  });

  it("filters options by name, id, parentNodeName, or nodeType", () => {
    const options = buildCanvasContextOptions({
      nodes,
      endpoints,
      events,
      testCases,
    });

    expect(filterCanvasContextOptions(options, "orders")).toHaveLength(3);
    expect(filterCanvasContextOptions(options, "ep-create-order")).toHaveLength(1);
    expect(filterCanvasContextOptions(options, "webPage")).toHaveLength(1);
    expect(filterCanvasContextOptions(options, "Create Order 201")).toHaveLength(1);
  });

  it("detects @mention triggers right before cursor without matching email addresses", () => {
    expect(findMentionTriggerAtCursor("@ord", 4)).toEqual({
      startIndex: 0,
      endIndex: 4,
      query: "ord",
    });
    expect(findMentionTriggerAtCursor("Fix @POST", 9)).toEqual({
      startIndex: 4,
      endIndex: 9,
      query: "POST",
    });
    expect(findMentionTriggerAtCursor("user@example.com", 16)).toBeNull();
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
    ];

    const deduped = deduplicateCanvasContextReferences(refs);
    expect(deduped).toHaveLength(3);

    const queryInput = groupContextReferencesToQueryInput(deduped);
    expect(queryInput).toEqual({
      nodeIds: ["service-1"],
      endpointRefs: [{ nodeId: "service-1", endpointId: "ep-create-order" }],
      testCaseIds: ["tc-1"],
      includeConnectedEdges: true,
    });
  });
});
