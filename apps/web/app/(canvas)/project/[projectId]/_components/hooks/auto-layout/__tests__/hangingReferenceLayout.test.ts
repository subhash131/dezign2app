import { describe, it, expect, vi } from "vitest";
import { performArchitectureLayout } from "../architectureLayout";
import { getNodeDimensions } from "../nodeDimensions";
import type { LayoutNode, LayoutEdge, PositionNodeChange } from "../types";

describe("hangingReferenceLayout - Auto-Layout for Hanging Reference Nodes (DB Ref & Redis Cache)", () => {
  it("positions db_ref and redis-cache nodes in a dedicated column right after the service node", () => {
    const nodes: LayoutNode[] = [
      {
        id: "service-products",
        type: "service",
        position: { x: 0, y: 0 },
        data: {
          label: "products",
          endpoints: [{ id: "ep-test", name: "GET test", type: "rest" }],
        },
      },
      {
        id: "redis-cache-1",
        type: "redis-cache",
        position: { x: 0, y: 0 },
        data: { label: "Products cache" },
      },
      {
        id: "db-ref-1",
        type: "db_ref",
        position: { x: 0, y: 0 },
        data: { label: "products" },
      },
      {
        id: "kafka-1",
        type: "kafka",
        position: { x: 0, y: 0 },
        data: { label: "Kafka" },
      },
    ];

    const edges: LayoutEdge[] = [
      {
        id: "e-service-redis",
        source: "service-products",
        target: "redis-cache-1",
        sourceHandle: "endpoint-out-ep-test",
        targetHandle: "database-target",
        type: "connection",
      },
      {
        id: "e-service-db",
        source: "service-products",
        target: "db-ref-1",
        sourceHandle: "endpoint-out-ep-test",
        targetHandle: "database-target",
        type: "connection",
      },
      {
        id: "e-service-kafka",
        source: "service-products",
        target: "kafka-1",
        sourceHandle: "endpoint-out-ep-test",
        targetHandle: "topic-in",
        type: "connection",
      },
    ];

    let appliedChanges: PositionNodeChange[] = [];
    const onNodesChange = (changes: PositionNodeChange[]) => {
      appliedChanges = changes;
    };

    const fitView = vi.fn();

    performArchitectureLayout({
      nodes,
      edges,
      onNodesChange,
      fitView,
      direction: "LR",
      storeEndpoints: [{ id: "ep-test", nodeId: "service-products", name: "ep-test", type: "GET" }],
    });

    expect(appliedChanges.length).toBe(4);

    const posMap = new Map(
      appliedChanges.map((c) => [c.id, c.position]),
    );

    const servicePos = posMap.get("service-products")!;
    const redisPos = posMap.get("redis-cache-1")!;
    const dbRefPos = posMap.get("db-ref-1")!;
    const kafkaPos = posMap.get("kafka-1")!;

    // 1. Both reference nodes are placed to the left of the service node (ingress / input side)
    expect(redisPos.x).toBeLessThan(servicePos.x);
    expect(dbRefPos.x).toBeLessThan(servicePos.x);

    // 2. Reference cards form a deck of cards peeking with offset on the endpoint
    expect(redisPos.y).toBeGreaterThan(dbRefPos.y);

    // 3. Kafka is in the downstream DAG flow and pushed strictly to the right of the service node
    expect(kafkaPos.x).toBeGreaterThan(servicePos.x);
  });

  it("positions langgraph node in the reference column alongside db_ref when connected to service", () => {
    // Recreates user canvas: conversations (service), db_ref (table ref), demo (langgraph), kafka
    const nodes: LayoutNode[] = [
      {
        id: "service-conversations",
        type: "service",
        position: { x: 0, y: 0 },
        data: {
          label: "conversations",
          endpoints: [
            { id: "ep-get", name: "GET /", type: "rest" },
            { id: "ep-send", name: "POST send message", type: "rest" },
          ],
        },
      },
      {
        id: "table-ref-conversations",
        type: "db_ref",
        position: { x: 0, y: 0 },
        data: { label: "conversations" },
      },
      {
        id: "langgraph-demo",
        type: "langgraph",
        position: { x: 0, y: 0 },
        data: { label: "demo" },
      },
      {
        id: "kafka-node",
        type: "kafka",
        position: { x: 0, y: 0 },
        data: { label: "kafka" },
      },
    ];

    const edges: LayoutEdge[] = [
      {
        id: "e-service-db",
        source: "service-conversations",
        target: "table-ref-conversations",
        sourceHandle: "endpoint-out-ep-send",
        targetHandle: "database-target",
        type: "connection",
      },
      {
        id: "e-service-langgraph",
        source: "service-conversations",
        target: "langgraph-demo",
        sourceHandle: "endpoint-out-ep-send",
        targetHandle: "input-start",
        type: "connection",
      },
      {
        id: "e-service-kafka",
        source: "service-conversations",
        target: "kafka-node",
        sourceHandle: "publishedEvents-out-pub-msg",
        targetHandle: "topic-in",
        type: "connection",
      },
    ];

    let appliedChanges: PositionNodeChange[] = [];
    const onNodesChange = (changes: PositionNodeChange[]) => {
      appliedChanges = changes;
    };

    const fitView = vi.fn();

    performArchitectureLayout({
      nodes,
      edges,
      onNodesChange,
      fitView,
      direction: "LR",
      storeEndpoints: [
        { id: "ep-get", nodeId: "service-conversations", name: "GET /", type: "GET" },
        { id: "ep-send", nodeId: "service-conversations", name: "POST send message", type: "POST" },
      ],
      storeEvents: [
        { id: "pub-msg", nodeId: "service-conversations", name: "Publish Message Sent", variant: "publish" },
      ],
    });

    expect(appliedChanges.length).toBe(4);

    const posMap = new Map(
      appliedChanges.map((c) => [c.id, c.position]),
    );

    const servicePos = posMap.get("service-conversations")!;
    const dbRefPos = posMap.get("table-ref-conversations")!;
    const langGraphPos = posMap.get("langgraph-demo")!;
    const kafkaPos = posMap.get("kafka-node")!;

    // 1. Both db_ref and langgraph are placed in the reference deck to the left of the service node
    expect(dbRefPos.x).toBeLessThan(servicePos.x);
    expect(langGraphPos.x).toBeLessThan(servicePos.x);

    // 2. Reference nodes form a deck on the endpoint
    expect(langGraphPos.y).toBeGreaterThan(dbRefPos.y);

    // 3. Kafka is in the downstream DAG flow to the right of the service node
    expect(kafkaPos.x).toBeGreaterThan(servicePos.x);
  });

  it("handles reverse connection from langgraph node to service", () => {
    const nodes: LayoutNode[] = [
      {
        id: "service-1",
        type: "service",
        position: { x: 0, y: 0 },
        data: {
          label: "service",
          endpoints: [{ id: "ep-1", name: "GET /test", type: "rest" }],
        },
      },
      {
        id: "lg-1",
        type: "langgraph",
        position: { x: 0, y: 0 },
        data: { label: "agent" },
      },
    ];

    // Edge drawn from langgraph to service
    const edges: LayoutEdge[] = [
      {
        id: "e-reverse",
        source: "lg-1",
        target: "service-1",
        sourceHandle: "input-start",
        targetHandle: "endpoint-out-ep-1",
        type: "connection",
      },
    ];

    let appliedChanges: PositionNodeChange[] = [];
    const onNodesChange = (changes: PositionNodeChange[]) => {
      appliedChanges = changes;
    };

    performArchitectureLayout({
      nodes,
      edges,
      onNodesChange,
      fitView: vi.fn(),
      direction: "LR",
      storeEndpoints: [{ id: "ep-1", nodeId: "service-1", name: "test", type: "GET" }],
    });

    const posMap = new Map(appliedChanges.map((c) => [c.id, c.position]));
    const servicePos = posMap.get("service-1")!;
    const lgPos = posMap.get("lg-1")!;

    expect(lgPos.x).toBeLessThan(servicePos.x);
  });

  it("does not push right-side nodes too far away when hanging references exist on the left", () => {
    // Replicates topology: chat (langgraph) & db-ref -> profile (service) -> messaging (kafka) & page-ref
    const serviceNode: LayoutNode = {
      id: "service-profile",
      type: "service",
      position: { x: 0, y: 0 },
      data: {
        label: "profile",
        endpoints: [
          { id: "ep-health", name: "GET /health", type: "rest" },
          { id: "ep-chat", name: "POST simple-chat", type: "rest" },
        ],
      },
    };

    const lgNode: LayoutNode = {
      id: "langgraph-chat",
      type: "langgraph",
      position: { x: 0, y: 0 },
      data: { label: "chat" },
    };

    const dbRefNode: LayoutNode = {
      id: "db-ref-user",
      type: "db_ref",
      position: { x: 0, y: 0 },
      data: { label: "Primary SQLite DB" },
    };

    const kafkaNode: LayoutNode = {
      id: "kafka-messaging",
      type: "kafka",
      position: { x: 0, y: 0 },
      data: { label: "messaging" },
    };

    const pageRefNode: LayoutNode = {
      id: "page-ref-profile",
      type: "page_ref",
      position: { x: 0, y: 0 },
      data: { label: "profile" },
    };

    const nodes = [serviceNode, lgNode, dbRefNode, kafkaNode, pageRefNode];

    const edges: LayoutEdge[] = [
      {
        id: "e-lg-service",
        source: "langgraph-chat",
        target: "service-profile",
        sourceHandle: "langgraph-out",
        targetHandle: "endpoint-in-ep-chat",
        type: "connection",
      },
      {
        id: "e-db-service",
        source: "db-ref-user",
        target: "service-profile",
        sourceHandle: "database-target",
        targetHandle: "endpoint-in-ep-chat",
        type: "connection",
      },
      {
        id: "e-service-kafka",
        source: "service-profile",
        target: "kafka-messaging",
        sourceHandle: "endpoint-out-ep-chat",
        targetHandle: "topic-in",
        type: "connection",
      },
      {
        id: "e-service-pageref",
        source: "service-profile",
        target: "page-ref-profile",
        sourceHandle: "endpoint-out-ep-chat",
        targetHandle: "page-ref-in",
        type: "connection",
      },
    ];

    let appliedChanges: PositionNodeChange[] = [];
    const onNodesChange = (changes: PositionNodeChange[]) => {
      appliedChanges = changes;
    };

    performArchitectureLayout({
      nodes,
      edges,
      onNodesChange,
      fitView: vi.fn(),
      direction: "LR",
      storeEndpoints: [
        { id: "ep-health", nodeId: "service-profile", name: "GET /health", type: "GET" },
        { id: "ep-chat", nodeId: "service-profile", name: "POST simple-chat", type: "POST" },
      ],
    });

    const posMap = new Map(appliedChanges.map((c) => [c.id, c.position]));
    const servicePos = posMap.get("service-profile")!;
    const lgPos = posMap.get("langgraph-chat")!;
    const dbPos = posMap.get("db-ref-user")!;
    const kafkaPos = posMap.get("kafka-messaging")!;
    const pageRefPos = posMap.get("page-ref-profile")!;

    // 1. Hanging nodes must be to the left of the service node
    expect(lgPos.x).toBeLessThan(servicePos.x);
    expect(dbPos.x).toBeLessThan(servicePos.x);

    // 2. Right-side nodes must be downstream (to the right of the service node)
    expect(kafkaPos.x).toBeGreaterThan(servicePos.x);
    expect(pageRefPos.x).toBeGreaterThan(servicePos.x);

    // 3. Gap between service node's right edge and kafka's left edge should be compact (<= 250px)
    // and NOT pushed out by hundreds of pixels (previously inflated to > 500px)
    const serviceDim = getNodeDimensions(serviceNode);
    const serviceRight = servicePos.x + serviceDim.width;
    const gapToKafka = kafkaPos.x - serviceRight;
    expect(gapToKafka).toBeLessThanOrEqual(250);
    expect(gapToKafka).toBeGreaterThanOrEqual(100);
  });

  it("places disconnected db_ref nodes outside the service node column without vertical stacking on top of it", () => {
    const serviceNode: LayoutNode = {
      id: "service-conversation",
      type: "service",
      position: { x: 0, y: 0 },
      measured: { width: 420, height: 700 },
      data: { label: "conversation" },
    };

    const dbRefs: LayoutNode[] = [
      {
        id: "db-ref-channel-member",
        type: "db_ref",
        position: { x: 0, y: 0 },
        measured: { width: 320, height: 420 },
        data: { label: "channelMember" },
      },
      {
        id: "db-ref-message",
        type: "db_ref",
        position: { x: 0, y: 0 },
        measured: { width: 320, height: 420 },
        data: { label: "message" },
      },
      {
        id: "db-ref-reaction",
        type: "db_ref",
        position: { x: 0, y: 0 },
        measured: { width: 320, height: 420 },
        data: { label: "messageReaction" },
      },
    ];

    let appliedChanges: PositionNodeChange[] = [];
    performArchitectureLayout({
      nodes: [serviceNode, ...dbRefs],
      edges: [],
      onNodesChange: (changes) => {
        appliedChanges = changes;
      },
      fitView: vi.fn(),
      direction: "LR",
    });

    const posMap = new Map(appliedChanges.map((c) => [c.id, c.position]));
    const servicePos = posMap.get("service-conversation")!;
    const refPositions = dbRefs.map((n) => posMap.get(n.id)!);

    // Disconnected db_refs must sit strictly to the right of the service node (not overlapping its X span)
    const serviceRight = servicePos.x + 420;
    refPositions.forEach((pos) => {
      expect(pos.x).toBeGreaterThanOrEqual(serviceRight + 80);
    });

    // Service node must remain at the top row (not pushed down below all db_refs)
    expect(servicePos.y).toBeLessThanOrEqual(refPositions[0]!.y);

    // Disconnected db_refs must not overlap each other vertically
    for (let i = 1; i < refPositions.length; i++) {
      expect(refPositions[i]!.y).toBeGreaterThanOrEqual(
        refPositions[i - 1]!.y + 420 + 30,
      );
    }
  });

  it("places disconnected db_ref nodes below the service node without overlap in TB layout", () => {
    const serviceNode: LayoutNode = {
      id: "service-conversation",
      type: "service",
      position: { x: 0, y: 0 },
      measured: { width: 420, height: 500 },
      data: { label: "conversation" },
    };

    const dbRefs: LayoutNode[] = [
      {
        id: "db-ref-1",
        type: "db_ref",
        position: { x: 0, y: 0 },
        measured: { width: 320, height: 300 },
        data: { label: "channelMember" },
      },
      {
        id: "db-ref-2",
        type: "db_ref",
        position: { x: 0, y: 0 },
        measured: { width: 320, height: 300 },
        data: { label: "message" },
      },
    ];

    let appliedChanges: PositionNodeChange[] = [];
    performArchitectureLayout({
      nodes: [serviceNode, ...dbRefs],
      edges: [],
      onNodesChange: (changes) => {
        appliedChanges = changes;
      },
      fitView: vi.fn(),
      direction: "TB",
    });

    const posMap = new Map(appliedChanges.map((c) => [c.id, c.position]));
    const servicePos = posMap.get("service-conversation")!;
    const ref1 = posMap.get("db-ref-1")!;
    const ref2 = posMap.get("db-ref-2")!;

    expect(ref1.y).toBeGreaterThanOrEqual(servicePos.y + 500 + 80);
    expect(ref2.y).toBeGreaterThanOrEqual(servicePos.y + 500 + 80);
    expect(ref2.x).toBeGreaterThanOrEqual(ref1.x + 320 + 30);
  });

  it("accounts for the tallest card in a stacked db_ref deck so hanging nodes below do not submerge under it", () => {
    const serviceNode: LayoutNode = {
      id: "service-chat",
      type: "service",
      position: { x: 0, y: 0 },
      measured: { width: 340, height: 600 },
      data: {
        label: "chat",
        endpoints: [
          { id: "ep-react", name: "POST react", type: "rest" },
          { id: "ep-msg", name: "POST message", type: "rest" },
          { id: "ep-ai", name: "POST assistant", type: "rest" },
        ],
      },
    };

    const dbRefs: LayoutNode[] = [
      {
        id: "db-ref-reaction",
        type: "db_ref",
        position: { x: 0, y: 0 },
        measured: { width: 280, height: 140 },
        data: { label: "messageReaction" },
      },
      {
        id: "db-ref-member",
        type: "db_ref",
        position: { x: 0, y: 0 },
        measured: { width: 280, height: 180 },
        data: { label: "channelMember" },
      },
      {
        id: "db-ref-message",
        type: "db_ref",
        position: { x: 0, y: 0 },
        measured: { width: 280, height: 520 },
        data: { label: "message" },
      },
    ];

    const langgraphNode: LayoutNode = {
      id: "lg-assistant",
      type: "langgraph_agent",
      position: { x: 0, y: 0 },
      measured: { width: 280, height: 260 },
      data: { label: "Workspace Assistant LLM" },
    };

    const edges: LayoutEdge[] = [
      {
        id: "e-1",
        source: "service-chat",
        target: "db-ref-reaction",
        sourceHandle: "endpoint-out-ep-react",
        targetHandle: "database-target",
        type: "connection",
      },
      {
        id: "e-2",
        source: "service-chat",
        target: "db-ref-member",
        sourceHandle: "endpoint-out-ep-react",
        targetHandle: "database-target",
        type: "connection",
      },
      {
        id: "e-3",
        source: "service-chat",
        target: "db-ref-message",
        sourceHandle: "endpoint-out-ep-msg",
        targetHandle: "database-target",
        type: "connection",
      },
      {
        id: "e-4",
        source: "service-chat",
        target: "lg-assistant",
        sourceHandle: "endpoint-out-ep-ai",
        targetHandle: "input-start",
        type: "connection",
      },
    ];

    let appliedChanges: PositionNodeChange[] = [];
    performArchitectureLayout({
      nodes: [serviceNode, ...dbRefs, langgraphNode],
      edges,
      onNodesChange: (changes) => {
        appliedChanges = changes;
      },
      fitView: vi.fn(),
      direction: "LR",
      storeEndpoints: [
        { id: "ep-react", nodeId: "service-chat", name: "POST react", type: "POST" },
        { id: "ep-msg", nodeId: "service-chat", name: "POST message", type: "POST" },
        { id: "ep-ai", nodeId: "service-chat", name: "POST assistant", type: "POST" },
      ],
    });

    const posMap = new Map(appliedChanges.map((c) => [c.id, c.position]));
    const frontDbRefPos = posMap.get("db-ref-message")!;
    const lgPos = posMap.get("lg-assistant")!;

    // langgraph_agent must sit strictly below the bottom of the tallest/front db_ref card (520px tall)
    expect(lgPos.y).toBeGreaterThanOrEqual(frontDbRefPos.y + 520 + 20);
  });
});
