import React, { useState } from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { BackendEdge, BackendNode, SimulationTestCase } from "@/types/canvas";
import type { EndpointWithNode, EventWithNode } from "@/lib/stores/backendCanvasStore";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { useSimulationStore } from "@/lib/stores/simulationStore";
import {
  applyMentionSelection,
  buildMentionNodeTree,
  findMentionsInText,
  formatMentionContextForAI,
  matchedMentionsToContextReferences,
  parseActiveMentionQuery,
  resolveMentionMenuState,
} from "../nodeMentionUtils";
import { groupContextReferencesToQueryInput } from "@workspace/types";
import { AiPanelChatView } from "../AiPanelChatView";

vi.mock("../AiModelSelector", () => ({
  AiModelSelector: () => <div data-testid="mock-model-selector" />,
  AiThinkingToggle: () => <div data-testid="mock-thinking-toggle" />,
}));

function makeTestNodes(): BackendNode[] {
  return [
    {
      id: "service-orders",
      type: "service",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Orders Service",
        port: "8081",
        envVars: [{ id: "env-1", name: "ORDERS_DB_URL", description: "DB URL" }],
      },
    },
    {
      id: "external-stripe",
      type: "external",
      position: { x: 100, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "External Stripe",
        method: "POST",
        endpointPath: "/v1/charges",
        headers: [
          { id: "hdr-1", name: "Authorization", type: "string", required: true },
        ],
      },
    },
    {
      id: "webpage-dashboard",
      type: "webPage",
      position: { x: 200, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "Dashboard",
        route: "/dashboard",
        sections: [
          {
            id: "sec-hero",
            name: "Orders Table",
            stateObjects: [
              { id: "st-orders", name: "ordersList", type: "Order", isArray: true },
            ],
            actions: [
              {
                id: "act-refresh",
                name: "refreshOrders",
                event: "onClick",
                actionSteps: [
                  {
                    id: "step-api",
                    order: 1,
                    type: "api_call",
                    name: "Call GET /orders",
                  },
                ],
              },
            ],
          },
        ],
      },
    },
    {
      id: "webapp-portal",
      type: "webApp",
      position: { x: 300, y: 0 },
      fractionalIndex: "a3",
      data: {
        label: "Customer Portal",
        zones: [{ id: "private", name: "Private", handleId: "private-in", accessType: "protected" }],
      },
    },
    {
      id: "entity-users",
      type: "entity",
      position: { x: 400, y: 0 },
      fractionalIndex: "a4",
      data: {
        label: "users",
        tableName: "users",
        columns: [
          { name: "id", type: "uuid", isPrimaryKey: true },
          { name: "email", type: "text", isUnique: true },
        ],
        dbOperations: [
          {
            id: "op-find-email",
            name: "findUserByEmail",
            kind: "fetchByIndex",
            params: [{ name: "email", type: "string", required: true }],
            testCases: [
              {
                id: "dbtc-1",
                name: "finds existing user",
                params: { email: "a@b.com" },
              },
            ],
          },
        ],
      },
    },
    {
      id: "dbref-users",
      type: "db_ref",
      position: { x: 500, y: 0 },
      fractionalIndex: "a5",
      data: {
        label: "Users Ref",
        tableRef: "entity-users",
      },
    },
  ];
}

function makeTestEndpoints(): EndpointWithNode[] {
  return [
    {
      id: "ep-get-orders",
      nodeId: "service-orders",
      type: "GET",
      name: "/orders",
      pipelineSteps: [
        {
          id: "pstep-1",
          type: "db_operation",
          name: "fetchOrders",
        },
      ],
      responseBody: {
        id: "rb-1",
        fields: [{ id: "rf-1", name: "items", type: "array", required: true }],
      },
    },
  ];
}

function makeTestEvents(): EventWithNode[] {
  return [
    {
      id: "ev-order-created",
      nodeId: "service-orders",
      variant: "publish",
      name: "order.created",
    } as EventWithNode,
  ];
}

function makeSimulationTestCases(): SimulationTestCase[] {
  return [
    {
      id: "tc-orders-200",
      name: "200 OK - Valid Request (GET /orders)",
      targetNodeId: "service-orders",
      targetEventId: "ep-get-orders",
      expectedStatus: 200,
      category: "auto",
    },
    {
      id: "tc-refresh-click",
      name: "Refreshes orders list",
      targetNodeId: "webpage-dashboard",
      targetEventId: "act-refresh",
      category: "manual",
    },
  ];
}

describe("nodeMentionUtils", () => {
  it("builds hierarchical parts for service, webPage, webApp, entity, and db_ref nodes", () => {
    const tree = buildMentionNodeTree(
      makeTestNodes(),
      makeTestEndpoints(),
      makeTestEvents(),
    );

    const serviceNode = tree.find((n) => n.nodeId === "service-orders");
    expect(serviceNode?.slug).toBe("Orders-Service");
    const endpointsPart = serviceNode?.children.find((c) => c.label === "Endpoints");
    expect(endpointsPart?.children?.[0]?.slug).toBe("GET-/orders");
    const pipelinePart = endpointsPart?.children?.[0]?.children?.find(
      (c) => c.label === "Pipeline Steps",
    );
    expect(pipelinePart?.children?.[0]?.label).toBe("1. fetchOrders");

    const webPageNode = tree.find((n) => n.nodeId === "webpage-dashboard");
    const secPart = webPageNode?.children
      .find((c) => c.label === "Sections")
      ?.children?.find((c) => c.label === "Orders Table");
    expect(
      secPart?.children?.find((c) => c.label === "Actions")?.children?.[0]?.label,
    ).toBe("refreshOrders");

    const dbRefNode = tree.find((n) => n.nodeId === "dbref-users");
    const refCols = dbRefNode?.children.find((c) => c.label === "Columns");
    expect(refCols?.children?.map((c) => c.label)).toEqual(["id", "email"]);
  });

  it("ignores emails and parses valid @ and @node:section queries", () => {
    expect(parseActiveMentionQuery("email test@ex", 13)).toBeNull();

    const q1 = parseActiveMentionQuery("Update @ex", 10);
    expect(q1).toEqual({
      startIndex: 7,
      endIndex: 10,
      rawToken: "ex",
      segments: ["ex"],
    });

    const q2 = parseActiveMentionQuery("@Orders-Service:Endpoints:get", 29);
    expect(q2?.segments).toEqual(["Orders-Service", "Endpoints", "get"]);
  });

  it("drills down through @node -> section -> subsection -> leaf", () => {
    const tree = buildMentionNodeTree(
      makeTestNodes(),
      makeTestEndpoints(),
      makeTestEvents(),
    );

    // 1. Filter "@ex" -> matches External Stripe
    const qFilter = parseActiveMentionQuery("Check @ex", 9)!;
    const mFilter = resolveMentionMenuState(tree, qFilter);
    expect(mFilter.level).toBe("node");
    if (mFilter.level !== "node") throw new Error("expected node level");
    expect(mFilter.items.map((n) => n.nodeId)).toEqual(["external-stripe"]);

    // 2. Select Orders Service -> inserts "@Orders-Service:" and exposes sections
    const qAt = parseActiveMentionQuery("@", 1)!;
    const serviceNode = tree.find((n) => n.nodeId === "service-orders")!;
    const step1 = applyMentionSelection({
      text: "@",
      parsed: qAt,
      breadcrumbs: [],
      selectedSlug: serviceNode.slug,
      hasChildren: true,
    });
    expect(step1.nextText).toBe("@Orders-Service:");

    const qSec = parseActiveMentionQuery(step1.nextText, step1.nextCursorIndex)!;
    const mSec = resolveMentionMenuState(tree, qSec);
    expect(mSec.level).toBe("part");
    if (mSec.level !== "part") throw new Error("expected part level");
    expect(mSec.items.map((p) => p.label)).toContain("Endpoints");

    // 3. Select Endpoints -> "@Orders-Service:Endpoints:"
    const epSection = mSec.items.find((p) => p.label === "Endpoints")!;
    const step2 = applyMentionSelection({
      text: step1.nextText,
      parsed: qSec,
      breadcrumbs: mSec.breadcrumbs,
      selectedSlug: epSection.slug,
      hasChildren: true,
    });
    expect(step2.nextText).toBe("@Orders-Service:Endpoints:");

    // 4. Select GET /orders -> "@Orders-Service:Endpoints:GET-/orders:"
    const qEp = parseActiveMentionQuery(step2.nextText, step2.nextCursorIndex)!;
    const mEp = resolveMentionMenuState(tree, qEp);
    expect(mEp.level).toBe("part");
    if (mEp.level !== "part") throw new Error("expected part level");
    const epItem = mEp.items[0]!;
    const step3 = applyMentionSelection({
      text: step2.nextText,
      parsed: qEp,
      breadcrumbs: mEp.breadcrumbs,
      selectedSlug: epItem.slug,
      hasChildren: true,
    });
    expect(step3.nextText).toBe("@Orders-Service:Endpoints:GET-/orders:");

    // 5. Select Pipeline Steps -> Select leaf step -> completes with trailing space
    const qSub = parseActiveMentionQuery(step3.nextText, step3.nextCursorIndex)!;
    const mSub = resolveMentionMenuState(tree, qSub);
    if (mSub.level !== "part") throw new Error("expected part level");
    const pipePart = mSub.items.find((p) => p.label === "Pipeline Steps")!;
    const step4 = applyMentionSelection({
      text: step3.nextText,
      parsed: qSub,
      breadcrumbs: mSub.breadcrumbs,
      selectedSlug: pipePart.slug,
      hasChildren: true,
    });
    expect(step4.nextText).toBe(
      "@Orders-Service:Endpoints:GET-/orders:Pipeline-Steps:",
    );

    const qLeaf = parseActiveMentionQuery(step4.nextText, step4.nextCursorIndex)!;
    const mLeaf = resolveMentionMenuState(tree, qLeaf);
    if (mLeaf.level !== "part") throw new Error("expected part level");
    const leafStep = mLeaf.items[0]!;
    const step5 = applyMentionSelection({
      text: step4.nextText,
      parsed: qLeaf,
      breadcrumbs: mLeaf.breadcrumbs,
      selectedSlug: leafStep.slug,
      hasChildren: false,
    });
    expect(step5.nextText).toBe(
      "@Orders-Service:Endpoints:GET-/orders:Pipeline-Steps:1-fetchOrders ",
    );
  });

  it("extracts mentions from text and formats exact AI context targets", () => {
    const tree = buildMentionNodeTree(
      makeTestNodes(),
      makeTestEndpoints(),
      makeTestEvents(),
    );
    const prompt =
      "Fix @Orders-Service:Endpoints:GET-/orders:Pipeline-Steps and @Dashboard:Sections:Orders-Table:Actions:refreshOrders";
    const mentions = findMentionsInText(prompt, tree);
    expect(mentions).toHaveLength(2);
    expect(mentions[0]?.node.nodeId).toBe("service-orders");
    expect(mentions[1]?.node.nodeId).toBe("webpage-dashboard");

    const aiCtx = formatMentionContextForAI(prompt, tree);
    expect(aiCtx).toContain('nodeId="service-orders"');
    expect(aiCtx).toContain('endpointId="ep-get-orders"');
    expect(aiCtx).toContain('nodeId="webpage-dashboard"');
    expect(aiCtx).toContain('actionId="act-refresh"');
  });
});

function ChatViewHarness({ onSubmit }: { onSubmit: () => void }) {
  const [input, setInput] = useState("");
  return (
    <AiPanelChatView
      messages={[]}
      input={input}
      setInput={setInput}
      isLoading={false}
      streamingStatus=""
      onSubmit={(e) => {
        e?.preventDefault();
        onSubmit();
      }}
      onStop={() => {}}
    />
  );
}

describe("AiPanelChatView @ mention picker", () => {
  beforeEach(() => {
    useBackendCanvasStore.setState({
      nodes: makeTestNodes(),
      edges: [],
      endpoints: makeTestEndpoints(),
      events: makeTestEvents(),
    });
    useSimulationStore.setState({
      testCases: makeSimulationTestCases(),
    });
  });

  it("shows Test Cases under an endpoint in the UI picker and lets the user select one", () => {
    const onSubmit = vi.fn();
    render(<ChatViewHarness onSubmit={onSubmit} />);
    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;

    fireEvent.change(textarea, {
      target: { value: "@Orders-Service:Endpoints:GET-/orders:", selectionStart: 38 },
    });

    expect(screen.getByText("Test Cases")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Test Cases"));
    expect(textarea.value).toBe(
      "@Orders-Service:Endpoints:GET-/orders:Test-Cases:",
    );

    const tcLabel = "200 OK - Valid Request (GET /orders)";
    expect(screen.getByText(tcLabel)).toBeInTheDocument();
    fireEvent.click(screen.getByText(tcLabel));
    expect(textarea.value).toBe(
      "@Orders-Service:Endpoints:GET-/orders:Test-Cases:200-OK-Valid-Request-(GET-/orders) ",
    );
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("shows nodes on '@', filters on '@ex', and drills into node sections & subsections", () => {
    const onSubmit = vi.fn();
    render(<ChatViewHarness onSubmit={onSubmit} />);

    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;

    // Type "@"
    fireEvent.change(textarea, {
      target: { value: "@", selectionStart: 1 },
    });

    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(screen.getByText("Orders Service")).toBeInTheDocument();
    expect(screen.getByText("External Stripe")).toBeInTheDocument();
    expect(screen.getByText("Dashboard")).toBeInTheDocument();
    expect(screen.getByText("Users Ref")).toBeInTheDocument();

    // Type "@ex" -> filters to External Stripe
    fireEvent.change(textarea, {
      target: { value: "@ex", selectionStart: 3 },
    });
    expect(screen.getByText("External Stripe")).toBeInTheDocument();
    expect(screen.queryByText("Orders Service")).not.toBeInTheDocument();

    // Select External Stripe via Enter (must NOT submit the form)
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(textarea.value).toBe("@External-Stripe:");

    // Now shows External Stripe's sections/parts
    expect(screen.getByText("Endpoint & URL")).toBeInTheDocument();
    expect(screen.getByText("Headers")).toBeInTheDocument();

    // Drill into Headers -> Authorization
    fireEvent.click(screen.getByText("Headers"));
    expect(textarea.value).toBe("@External-Stripe:Headers:");
    expect(screen.getByText("Authorization")).toBeInTheDocument();

    // Select leaf Authorization -> inserts full path with trailing space and closes menu
    fireEvent.click(screen.getByText("Authorization"));
    expect(textarea.value).toBe("@External-Stripe:Headers:Authorization ");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("includes simulation and inline test cases under endpoints, actions, and db operations", () => {
    const tree = buildMentionNodeTree(
      makeTestNodes(),
      makeTestEndpoints(),
      makeTestEvents(),
      makeSimulationTestCases(),
    );

    const serviceNode = tree.find((n) => n.nodeId === "service-orders");
    const epItem = serviceNode?.children
      .find((c) => c.label === "Endpoints")
      ?.children?.find((e) => e.slug === "GET-/orders");
    const epCases = epItem?.children?.find((c) => c.label === "Test Cases");
    expect(epCases?.children?.[0]?.label).toBe(
      "200 OK - Valid Request (GET /orders)",
    );
    expect(epCases?.children?.[0]?.meta).toEqual({
      endpointId: "ep-get-orders",
      testCaseId: "tc-orders-200",
    });

    const pageNode = tree.find((n) => n.nodeId === "webpage-dashboard");
    const actItem = pageNode?.children
      .find((c) => c.label === "Sections")
      ?.children?.[0]?.children?.find((c) => c.label === "Actions")
      ?.children?.[0];
    expect(
      actItem?.children?.find((c) => c.label === "Test Cases")?.children?.[0]
        ?.label,
    ).toBe("Refreshes orders list");

    const entityNode = tree.find((n) => n.nodeId === "entity-users");
    const dbOpItem = entityNode?.children
      .find((c) => c.label === "DB Operations")
      ?.children?.[0];
    expect(
      dbOpItem?.children?.find((c) => c.label === "Test Cases")?.children?.[0]
        ?.label,
    ).toBe("finds existing user");
  });

  it("allows stopping at @node via Space after selecting a node", () => {
    const onSubmit = vi.fn();
    render(<ChatViewHarness onSubmit={onSubmit} />);
    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;

    fireEvent.change(textarea, {
      target: { value: "@dash", selectionStart: 5 },
    });
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(textarea.value).toBe("@Dashboard:");
    expect(screen.getByText("Sections")).toBeInTheDocument();

    // Press Space to use whole node without picking a section
    fireEvent.keyDown(textarea, { key: " " });
    expect(textarea.value).toBe("@Dashboard ");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("converts full @node:subgroup:item drills into typed CanvasContextReference[] with id and name", () => {
    const tree = buildMentionNodeTree(
      makeTestNodes(),
      makeTestEndpoints(),
      makeTestEvents(),
      [],
    );
    const mentions = findMentionsInText(
      "Check @Orders-Service:Endpoints:GET-/orders and @Orders-Service:Endpoints:GET-/orders:Pipeline-Steps:1-fetchOrders on @Dashboard",
      tree,
    );
    const refs = matchedMentionsToContextReferences(mentions);

    expect(refs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "endpoint",
          id: "ep-get-orders",
          name: "GET /orders",
          parentNodeId: "service-orders",
          parentNodeName: "Orders Service",
        }),
        expect.objectContaining({
          kind: "subItem",
          subKind: "pipelineStep",
          id: "pstep-1",
          name: "1. fetchOrders",
          parentNodeId: "service-orders",
          parentNodeName: "Orders Service",
          ancestorIds: expect.arrayContaining(["ep-get-orders"]),
        }),
        expect.objectContaining({
          kind: "node",
          id: "webpage-dashboard",
          name: "Dashboard",
          nodeType: "webPage",
        }),
      ]),
    );

    const queryInput = groupContextReferencesToQueryInput(refs);
    expect(queryInput.nodeIds).toEqual(
      expect.arrayContaining(["service-orders", "webpage-dashboard"]),
    );
    expect(queryInput.endpointRefs).toEqual([
      { nodeId: "service-orders", endpointId: "ep-get-orders" },
    ]);

    // WebPage Action-Steps drilldown produces subKind: "actionStep" and clean ancestorIds (no container IDs)
    const actionStepMentions = findMentionsInText(
      "Update @Dashboard:Sections:Orders-Table:Actions:refreshOrders:Action-Steps:1-Call-GET-/orders",
      tree,
    );
    const actionStepRefs = matchedMentionsToContextReferences(actionStepMentions);
    expect(actionStepRefs).toEqual([
      expect.objectContaining({
        kind: "subItem",
        subKind: "actionStep",
        id: "step-api",
        parentNodeId: "webpage-dashboard",
        ancestorIds: ["sec-hero", "act-refresh"],
      }),
    ]);
  });

  it("drills into WebSocketNode client/server emitters and consumers and resolves CanvasContextReference", () => {
    const wsNode: BackendNode = {
      id: "ws-chat",
      type: "websocket",
      position: { x: 0, y: 0 },
      fractionalIndex: "a6",
      data: {
        label: "WebSocket",
        engine: "socket.io",
        clientEmitters: [
          {
            id: "wsce-send",
            name: "send message",
            action: "emit",
            payloadSchema: {
              id: "ps-1",
              fields: [{ id: "f-1", name: "text", type: "string", required: true }],
            },
          },
        ],
        clientListeners: [{ id: "wscl-msg", name: "newMessage", listenerMode: "on" }],
        emitters: [{ id: "wse-msg", name: "newMessage", action: "emit" }],
        listeners: [
          {
            id: "wsl-send",
            name: "send message",
            listenerMode: "on",
            pipelineSteps: [{ id: "ps-ws-1", type: "websocket_emit", name: "Broadcast" }],
          },
        ],
        rooms: [{ id: "room-1", name: "chatRoom" }],
      } as BackendNode["data"],
    };

    const tree = buildMentionNodeTree([...makeTestNodes(), wsNode], [], [], []);
    const wsTreeNode = tree.find((n) => n.nodeId === "ws-chat");
    expect(wsTreeNode?.detail).toBe("4 events");
    expect(wsTreeNode?.children.map((c) => c.label)).toEqual(
      expect.arrayContaining([
        "Client Emitters",
        "Client Consumers",
        "Server Emitters",
        "Server Consumers",
        "Rooms",
        "Client Config",
        "Server Config",
      ]),
    );

    const q = parseActiveMentionQuery("@WebSocket:Client-Emitters:", 27)!;
    const menu = resolveMentionMenuState(tree, q);
    expect(menu.level).toBe("part");
    if (menu.level !== "part") throw new Error("expected part level");
    expect(menu.items.map((p) => p.label)).toEqual(["send message"]);

    const mentions = findMentionsInText(
      "connect @Dashboard:Sections:Orders-Table:Actions:refreshOrders to @WebSocket:Client-Emitters:send-message",
      tree,
    );
    const refs = matchedMentionsToContextReferences(mentions);
    expect(refs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "subItem",
          subKind: "sectionAction",
          id: "act-refresh",
          parentNodeId: "webpage-dashboard",
        }),
        expect.objectContaining({
          kind: "subItem",
          id: "wsce-send",
          name: "send message",
          parentNodeId: "ws-chat",
          parentNodeType: "websocket",
          path: "WebSocket > Client Emitters > send message",
        }),
      ]),
    );
  });

  it("drills through WebSocket sections on WebPageNode and ServiceNode in NodeMentionPopover", () => {
    const wsNode: BackendNode = {
      id: "ws-chat",
      type: "websocket",
      position: { x: 400, y: 0 },
      fractionalIndex: "a6",
      data: {
        label: "Chat Socket",
        engine: "socket.io",
        attachMode: "attach",
        hostServiceNodeId: "service-orders",
        serverConfig: { path: "/ws-chat" },
        clientListeners: [
          {
            id: "wscl-order-update",
            name: "orderUpdated",
            listenerMode: "on",
            rooms: ["orders"],
            payloadSchema: {
              id: "ps-client",
              fields: [{ id: "f-status", name: "status", type: "string", required: true }],
            },
            pipelineSteps: [
              { id: "ps-cl-1", type: "custom_code", name: "Sync order row" },
            ],
          },
        ],
        listeners: [
          {
            id: "wsl-subscribe",
            name: "subscribeOrder",
            listenerMode: "on",
            rooms: ["orders"],
            payloadSchema: {
              id: "ps-srv",
              fields: [{ id: "f-oid", name: "orderId", type: "string", required: true }],
            },
            pipelineSteps: [
              { id: "ps-srv-1", type: "db_operation", name: "Load order" },
            ],
          },
        ],
      },
    };

    const pageNode: BackendNode = {
      id: "webpage-live",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a7",
      data: {
        label: "Live Orders",
        route: "/live",
        websocketEnabled: true,
        websocketListeners: [
          {
            id: "wp-ws-map-1",
            websocketNodeId: "ws-chat",
            websocketListenerId: "wscl-order-update",
          },
        ],
        realtimeConnections: [
          {
            id: "rtc-manual-ws",
            protocol: "WEBSOCKET",
            eventName: "legacyTick",
            actionSteps: [
              { id: "rtc-step-1", order: 1, type: "state_mutation", name: "Apply tick" },
            ],
          },
        ],
      },
    };

    const serviceNode: BackendNode = {
      id: "service-orders",
      type: "service",
      position: { x: 200, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Orders Service",
        port: "8081",
        enableWebSocket: true,
        webSocketListeners: [
          {
            id: "wsl-manual",
            name: "pingCheck",
            engine: "ws",
            listenerMode: "on",
            pipelineSteps: [
              { id: "ps-manual-1", type: "return_response", name: "Pong" },
            ],
          },
        ],
      },
    };

    useBackendCanvasStore.setState({
      nodes: [serviceNode, pageNode, wsNode],
      edges: [],
      endpoints: [],
      events: [],
    });

    const onSubmit = vi.fn();
    render(<ChatViewHarness onSubmit={onSubmit} />);
    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;

    // 1. Drill into WebPageNode -> WebSockets -> orderUpdated -> Payload -> status
    fireEvent.change(textarea, {
      target: { value: "@Live-Orders:", selectionStart: 13 },
    });
    expect(screen.getByText("WebSockets")).toBeInTheDocument();
    fireEvent.click(screen.getByText("WebSockets"));
    expect(textarea.value).toBe("@Live-Orders:WebSockets:");

    expect(screen.getByText("orderUpdated")).toBeInTheDocument();
    fireEvent.click(screen.getByText("orderUpdated"));
    expect(textarea.value).toBe("@Live-Orders:WebSockets:orderUpdated:");

    expect(screen.getByText("Payload")).toBeInTheDocument();
    expect(screen.getByText("Pipeline Steps")).toBeInTheDocument();
    expect(screen.getByText("Rooms")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Payload"));
    expect(textarea.value).toBe("@Live-Orders:WebSockets:orderUpdated:Payload:");
    expect(screen.getByText("status")).toBeInTheDocument();

    fireEvent.click(screen.getByText("status"));
    expect(textarea.value).toBe("@Live-Orders:WebSockets:orderUpdated:Payload:status ");

    // 2. Drill into WebPageNode -> Realtime Connections -> legacyTick -> Action Steps
    fireEvent.change(textarea, {
      target: { value: "@Live-Orders:Realtime-Connections:", selectionStart: 34 },
    });
    expect(screen.getByText("legacyTick")).toBeInTheDocument();
    fireEvent.click(screen.getByText("legacyTick"));
    expect(textarea.value).toBe("@Live-Orders:Realtime-Connections:legacyTick:");
    expect(screen.getByText("Action Steps")).toBeInTheDocument();

    // 3. Drill into ServiceNode -> WebSocket Listeners -> subscribeOrder (attached WS node) & pingCheck (stored)
    fireEvent.change(textarea, {
      target: { value: "@Orders-Service:", selectionStart: 16 },
    });
    expect(screen.getByText("WebSocket Listeners")).toBeInTheDocument();
    expect(screen.getByText("WebSocket Config")).toBeInTheDocument();

    fireEvent.click(screen.getByText("WebSocket Listeners"));
    expect(textarea.value).toBe("@Orders-Service:WebSocket-Listeners:");
    expect(screen.getByText("subscribeOrder")).toBeInTheDocument();
    expect(screen.getByText("pingCheck")).toBeInTheDocument();

    fireEvent.click(screen.getByText("subscribeOrder"));
    expect(textarea.value).toBe("@Orders-Service:WebSocket-Listeners:subscribeOrder:");
    expect(screen.getByText("Pipeline Steps")).toBeInTheDocument();
    expect(screen.getByText("Payload")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Pipeline Steps"));
    expect(textarea.value).toBe(
      "@Orders-Service:WebSocket-Listeners:subscribeOrder:Pipeline-Steps:",
    );
    expect(screen.getByText("1. Load order")).toBeInTheDocument();

    fireEvent.click(screen.getByText("1. Load order"));
    expect(textarea.value).toBe(
      "@Orders-Service:WebSocket-Listeners:subscribeOrder:Pipeline-Steps:1-Load-order ",
    );

    const tree = buildMentionNodeTree(
      [serviceNode, pageNode, wsNode],
      [],
      [],
      [],
      [],
    );
    const mentions = findMentionsInText(
      "@Live-Orders:WebSockets:orderUpdated and @Orders-Service:WebSocket-Listeners:subscribeOrder:Pipeline-Steps:1-Load-order",
      tree,
    );
    const refs = matchedMentionsToContextReferences(mentions);
    expect(refs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "subItem",
          id: "wp-ws-map-1",
          name: "orderUpdated",
          parentNodeId: "webpage-live",
          parentNodeType: "webPage",
        }),
        expect.objectContaining({
          kind: "subItem",
          subKind: "pipelineStep",
          id: "ps-srv-1",
          name: "1. Load order",
          parentNodeId: "service-orders",
          parentNodeType: "service",
        }),
      ]),
    );
  });

  it("shows the zone for WebPageNode layouts in NodeMentionPopover and allows filtering by zone", () => {
    const webAppNode: BackendNode = {
      id: "webapp-main",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Main App",
        zones: [
          { id: "zone-public", handleId: "public-in", name: "Public Section", accessType: "public" },
          { id: "zone-admin", handleId: "admin-in", name: "Admin Portal", accessType: "protected" },
        ],
      },
    };

    const publicLayout: BackendNode = {
      id: "webpage-layout-public",
      type: "webPage",
      position: { x: 200, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "layout",
        isLayout: true,
        route: "/layout",
      },
    };

    const adminLayout: BackendNode = {
      id: "webpage-layout-admin",
      type: "webPage",
      position: { x: 200, y: 200 },
      fractionalIndex: "a2",
      data: {
        label: "layout",
        isLayout: true,
        zoneId: "zone-admin",
      },
    };

    const regularPage: BackendNode = {
      id: "webpage-home",
      type: "webPage",
      position: { x: 400, y: 0 },
      fractionalIndex: "a3",
      data: {
        label: "Home",
        route: "/",
        zoneId: "zone-public",
      },
    };

    const edges: BackendEdge[] = [
      {
        id: "edge-webapp-public-layout",
        type: "connection",
        fractionalIndex: "a0",
        source: "webapp-main",
        target: "webpage-layout-public",
        sourceHandle: "public-in",
        targetHandle: "page-in",
      },
    ];

    useBackendCanvasStore.setState({
      nodes: [webAppNode, publicLayout, adminLayout, regularPage],
      edges,
      endpoints: [],
      events: [],
    });

    const onSubmit = vi.fn();
    render(<ChatViewHarness onSubmit={onSubmit} />);
    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;

    fireEvent.change(textarea, {
      target: { value: "@", selectionStart: 1, selectionEnd: 1 },
    });

    expect(screen.getByText("Public Section")).toBeInTheDocument();
    expect(screen.getByText("Admin Portal")).toBeInTheDocument();

    // Regular pages should not get a layout zone badge
    const tree = buildMentionNodeTree(
      [webAppNode, publicLayout, adminLayout, regularPage],
      [],
      [],
      [],
      edges,
    );
    expect(tree.find((n) => n.nodeId === "webpage-layout-public")?.zoneName).toBe("Public Section");
    expect(tree.find((n) => n.nodeId === "webpage-layout-admin")?.zoneName).toBe("Admin Portal");
    expect(tree.find((n) => n.nodeId === "webpage-home")?.zoneName).toBeUndefined();

    // Filtering by "@admin" matches the Admin Portal layout
    fireEvent.change(textarea, {
      target: { value: "@admin", selectionStart: 6, selectionEnd: 6 },
    });
    expect(screen.getByText("Admin Portal")).toBeInTheDocument();
    expect(screen.queryByText("Public Section")).not.toBeInTheDocument();
  });

  it("includes React hooks for HookNode, WebPage localHooks, and section localHooks/hookRefs", () => {
    const webAppNode: BackendNode = {
      id: "webapp-main",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Main App",
        zones: [
          { id: "zone-admin", handleId: "admin-in", name: "Admin Portal", accessType: "protected" },
        ],
      },
    };

    const sharedHookNode: BackendNode = {
      id: "hook-admin",
      type: "hook",
      position: { x: 100, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Admin Hooks",
        scope: "zone",
        targetWebAppId: "webapp-main",
        zoneId: "zone-admin",
        reactHooks: [
          {
            id: "hk-shared-filter",
            name: "useAdminFilter",
            hookType: "custom",
            shareMode: "custom-hook",
            inputParams: [{ id: "ip-1", name: "initialQuery", type: "string", required: false }],
            returnSchema: [{ id: "rs-1", name: "query", type: "string", required: true }],
            actionSteps: [{ id: "as-1", order: 1, type: "define_hook", name: "Define query state" }],
            hasCleanup: true,
            cleanupSteps: [{ id: "cs-1", order: 1, type: "custom_code", name: "Cancel timer" }],
          },
        ],
      },
    };

    const pageNode: BackendNode = {
      id: "webpage-admin",
      type: "webPage",
      position: { x: 200, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "Admin Dashboard",
        route: "/admin",
        localHooks: [
          {
            id: "hk-page-state",
            name: "sidebarOpen",
            hookType: "useState",
          },
        ],
        sections: [
          {
            id: "sec-users",
            name: "Users Panel",
            actions: [],
            localHooks: [
              {
                id: "hk-sec-memo",
                name: "filteredUsers",
                hookType: "useMemo",
              },
              {
                id: "hk-sec-reducer",
                name: "tableState",
                hookType: "useReducer",
                actions: [{ id: "ra-reset", name: "RESET", payloadType: "void" }],
              },
            ],
            hookRefs: [
              {
                hookNodeId: "hook-admin",
                hookId: "hk-shared-filter",
                hookName: "useAdminFilter",
                hookType: "custom",
                hookScope: "zone",
              },
              {
                hookNodeId: "hook-missing",
                hookId: "hk-orphan",
                hookName: "useOrphanHook",
                hookType: "useContext",
                hookScope: "app",
              },
            ],
          },
        ],
      },
    };

    const tree = buildMentionNodeTree(
      [webAppNode, sharedHookNode, pageNode],
      [],
      [],
      [],
      [],
    );

    // 1. HookNode summary detail, Hooks section, sub-parts, and resolved Scope
    const hookNodeItem = tree.find((n) => n.nodeId === "hook-admin");
    expect(hookNodeItem?.detail).toBe("zone (Admin Portal) · 1 hook");
    const hookNodeHooks = hookNodeItem?.children.find((c) => c.label === "Hooks");
    expect(hookNodeHooks?.detail).toBe("1 hook");
    const sharedFilterPart = hookNodeHooks?.children?.find((c) => c.label === "useAdminFilter");
    expect(sharedFilterPart?.kind).toBe("hook");
    expect(sharedFilterPart?.detail).toBe("custom · custom-hook");
    expect(sharedFilterPart?.children?.map((c) => c.label)).toEqual([
      "Input Params",
      "Return Schema",
      "Action Steps",
      "Cleanup Steps",
    ]);
    expect(hookNodeItem?.children.find((c) => c.label === "Scope")?.detail).toBe(
      "zone (Admin Portal)",
    );

    // 2. WebPage page-level localHooks
    const pageItem = tree.find((n) => n.nodeId === "webpage-admin");
    const pageHooks = pageItem?.children.find((c) => c.label === "Hooks");
    expect(pageHooks?.detail).toBe("1 hook");
    expect(pageHooks?.children?.[0]?.label).toBe("sidebarOpen");
    expect(pageHooks?.children?.[0]?.detail).toBe("useState · local");
    expect(pageHooks?.children?.[0]?.meta).toEqual({
      hookId: "hk-page-state",
      hookNodeId: "local:page:webpage-admin",
    });

    // 3. Section localHooks + hookRefs (both live and fallback)
    const secItem = pageItem?.children
      .find((c) => c.label === "Sections")
      ?.children?.find((c) => c.label === "Users Panel");
    const secHooks = secItem?.children?.find((c) => c.label === "Hooks");
    expect(secHooks?.detail).toBe("4 hooks");
    expect(secHooks?.children?.map((c) => c.label)).toEqual([
      "filteredUsers",
      "tableState",
      "useAdminFilter",
      "useOrphanHook",
    ]);
    expect(
      secHooks?.children?.find((c) => c.label === "tableState")?.children?.[0]?.label,
    ).toBe("Reducer Actions");
    expect(
      secHooks?.children?.find((c) => c.label === "useAdminFilter")?.meta,
    ).toEqual({
      hookId: "hk-shared-filter",
      sectionId: "sec-users",
      hookNodeId: "hook-admin",
    });
    expect(
      secHooks?.children?.find((c) => c.label === "useOrphanHook")?.detail,
    ).toBe("useContext · app");

    // 4. AI context formatting preserves exact IDs
    const ctx = formatMentionContextForAI(
      "@Admin-Hooks:Hooks:useAdminFilter @Admin-Dashboard:Hooks:sidebarOpen @Admin-Dashboard:Sections:Users-Panel:Hooks:filteredUsers",
      tree,
    );
    expect(ctx).toContain('hookId="hk-shared-filter"');
    expect(ctx).toContain('hookNodeId="hook-admin"');
    expect(ctx).toContain('hookId="hk-page-state"');
    expect(ctx).toContain('hookNodeId="local:page:webpage-admin"');
    expect(ctx).toContain('hookId="hk-sec-memo"');
    expect(ctx).toContain('hookNodeId="local:section:sec-users"');
  });
});
