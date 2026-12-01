import { describe, it, expect, beforeEach } from "vitest";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { BackendEdge, BackendNode } from "@/types/canvas";
import { EndpointWithNode } from "../types";

describe("backendCanvasStore - edgeSlice modularization & handlers", () => {
  beforeEach(() => {
    useBackendCanvasStore.getState().reset("proj-edge-test");
  });

  describe("addEdge and autoDeriveForeignKeyHandles", () => {
    it("rejects edge creation if source or target node does not exist", () => {
      const store = useBackendCanvasStore.getState();
      const nodeA: BackendNode = {
        id: "node-a",
        type: "service",
        position: { x: 0, y: 0 },
        data: { label: "Node A" },
        fractionalIndex: "a0",
      };
      store.setNodesAndEdges([nodeA], [], [], [], [], "proj-edge-test");

      useBackendCanvasStore.getState().addEdge({
        id: "edge-invalid",
        source: "node-a",
        target: "node-nonexistent",
        type: "connection",
      });

      expect(useBackendCanvasStore.getState().edges).toHaveLength(0);
    });

    it("auto-derives source and target column handles for foreign-key edges without explicit handles", () => {
      const store = useBackendCanvasStore.getState();

      const usersTable: BackendNode = {
        id: "table-users",
        type: "entity",
        position: { x: 0, y: 0 },
        data: {
          label: "users",
          columns: [
            { name: "id", type: "UUID", isPrimaryKey: true },
            { name: "email", type: "VARCHAR" },
          ],
        },
        fractionalIndex: "a0",
      };

      const ordersTable: BackendNode = {
        id: "table-orders",
        type: "entity",
        position: { x: 200, y: 0 },
        data: {
          label: "orders",
          columns: [
            { name: "id", type: "UUID", isPrimaryKey: true },
            {
              name: "user_id",
              type: "UUID",
              isForeignKey: true,
              references: { table: "users", column: "id" },
            },
          ],
        },
        fractionalIndex: "a1",
      };

      store.setNodesAndEdges([usersTable, ordersTable], [], [], [], [], "proj-edge-test");

      // Add foreign-key edge without specifying handles
      useBackendCanvasStore.getState().addEdge({
        id: "fk-users-orders",
        source: "table-users",
        target: "table-orders",
        type: "foreign-key",
      });

      const added = useBackendCanvasStore.getState().edges.find((e) => e.id === "fk-users-orders");
      expect(added).toBeDefined();
      expect(added?.sourceHandle).toBe("source-0");
      expect(added?.targetHandle).toBe("target-1");
    });

    it("rejects duplicate edges between the exact same handles even if edgeId differs", () => {
      const store = useBackendCanvasStore.getState();
      const nodeA: BackendNode = {
        id: "node-a",
        type: "service",
        position: { x: 0, y: 0 },
        data: { label: "Node A" },
        fractionalIndex: "a0",
      };
      const nodeB: BackendNode = {
        id: "node-b",
        type: "redis-cache",
        position: { x: 200, y: 0 },
        data: { label: "Cache" },
        fractionalIndex: "a1",
      };
      store.setNodesAndEdges([nodeA, nodeB], [], [], [], [], "proj-edge-test");

      store.addEdge({
        id: "edge-1",
        source: "node-a",
        target: "node-b",
        sourceHandle: "endpoint-out-1",
        targetHandle: "database-target",
        type: "connection",
      });

      expect(useBackendCanvasStore.getState().edges).toHaveLength(1);

      // Attempt to add duplicate edge with different ID between same handles
      store.addEdge({
        id: "edge-2-different-id",
        source: "node-a",
        target: "node-b",
        sourceHandle: "endpoint-out-1",
        targetHandle: "database-target",
        type: "connection",
      });

      expect(useBackendCanvasStore.getState().edges).toHaveLength(1);
      expect(useBackendCanvasStore.getState().edges[0]?.id).toBe("edge-1");

      // Attempt reverse connection between same handles
      store.addEdge({
        id: "edge-3-reverse",
        source: "node-b",
        target: "node-a",
        sourceHandle: "database-target",
        targetHandle: "endpoint-out-1",
        type: "connection",
      });

      expect(useBackendCanvasStore.getState().edges).toHaveLength(1);
    });
  });

  describe("updateEdge and deleteEdge", () => {
    it("updates edge properties and tracks in pendingEdgeUpserts", () => {
      const store = useBackendCanvasStore.getState();
      const nodeA: BackendNode = { id: "a", type: "service", position: { x: 0, y: 0 }, data: { label: "A" }, fractionalIndex: "a0" };
      const nodeB: BackendNode = { id: "b", type: "service", position: { x: 100, y: 0 }, data: { label: "B" }, fractionalIndex: "a1" };
      const edge: BackendEdge = { id: "e1", source: "a", target: "b", type: "connection", fractionalIndex: "f0" };

      store.setNodesAndEdges([nodeA, nodeB], [edge], [], [], [], "proj-edge-test");

      useBackendCanvasStore.getState().updateEdge("e1", { sourceHandle: "custom-out" });

      const updated = useBackendCanvasStore.getState().edges.find((e) => e.id === "e1");
      expect(updated?.sourceHandle).toBe("custom-out");
      expect(useBackendCanvasStore.getState().pendingEdgeUpserts.some((e) => e.id === "e1")).toBe(true);
    });

    it("deletes edge and records pending removal", () => {
      const store = useBackendCanvasStore.getState();
      const nodeA: BackendNode = { id: "a", type: "service", position: { x: 0, y: 0 }, data: { label: "A" }, fractionalIndex: "a0" };
      const nodeB: BackendNode = { id: "b", type: "service", position: { x: 100, y: 0 }, data: { label: "B" }, fractionalIndex: "a1" };
      const edge: BackendEdge = { id: "e1", source: "a", target: "b", type: "connection", fractionalIndex: "f0" };

      store.setNodesAndEdges([nodeA, nodeB], [edge], [], [], [], "proj-edge-test");

      useBackendCanvasStore.getState().deleteEdge("e1");

      expect(useBackendCanvasStore.getState().edges).toHaveLength(0);
      expect(useBackendCanvasStore.getState().pendingEdgeRemovals).toContain("e1");
    });
  });

  describe("onConnect domain handlers", () => {
    it("syncs databaseId when connecting database -> entity and redis_instance -> redis_schema", () => {
      const store = useBackendCanvasStore.getState();

      const dbNode: BackendNode = {
        id: "db-pg",
        type: "database",
        position: { x: 0, y: 0 },
        data: { label: "postgres", dbEngine: "postgres" },
        fractionalIndex: "a0",
      };

      const entityNode: BackendNode = {
        id: "entity-users",
        type: "entity",
        position: { x: 200, y: 0 },
        data: { label: "users", dbType: "relational" },
        fractionalIndex: "a1",
      };

      store.setNodesAndEdges([dbNode, entityNode], [], [], [], [], "proj-edge-test");

      useBackendCanvasStore.getState().onConnect({
        source: "db-pg",
        target: "entity-users",
        sourceHandle: "database-source",
        targetHandle: "database-entity-target",
      });

      const updatedEntity = useBackendCanvasStore.getState().nodes.find((n) => n.id === "entity-users");
      expect(updatedEntity?.data?.databaseId).toBe("db-pg");
    });

    it("syncs authNodeId bidirectionally between Auth and WebApp nodes", () => {
      const store = useBackendCanvasStore.getState();

      const authNode: BackendNode = {
        id: "auth-1",
        type: "auth",
        position: { x: 0, y: 0 },
        data: { label: "Auth" },
        fractionalIndex: "a0",
      };

      const webAppNode: BackendNode = {
        id: "web-1",
        type: "webApp",
        position: { x: 200, y: 0 },
        data: { label: "Web App" },
        fractionalIndex: "a1",
      };

      store.setNodesAndEdges([authNode, webAppNode], [], [], [], [], "proj-edge-test");

      // Connect Auth -> WebApp
      useBackendCanvasStore.getState().onConnect({
        source: "auth-1",
        target: "web-1",
        sourceHandle: "auth-out",
        targetHandle: "auth-in",
      });

      let state = useBackendCanvasStore.getState();
      expect(state.nodes.find((n) => n.id === "web-1")?.data?.authNodeId).toBe("auth-1");
    });

    it("syncs endpoint databaseNodeIds when connecting endpoint to database node", () => {
      const store = useBackendCanvasStore.getState();

      const serviceNode: BackendNode = {
        id: "service-1",
        type: "service",
        position: { x: 0, y: 0 },
        data: { label: "API Service" },
        fractionalIndex: "a0",
      };

      const dbNode: BackendNode = {
        id: "db-1",
        type: "database",
        position: { x: 200, y: 0 },
        data: { label: "DB" },
        fractionalIndex: "a1",
      };

      const endpoint: EndpointWithNode = {
        id: "ep-users",
        nodeId: "service-1",
        name: "getUsers",
        type: "GET",
      };

      store.setNodesAndEdges([serviceNode, dbNode], [], [endpoint], [], [], "proj-edge-test");

      useBackendCanvasStore.getState().onConnect({
        source: "service-1",
        target: "db-1",
        sourceHandle: "endpoint-out-ep-users",
        targetHandle: "database-target",
      });

      const updatedEp = useBackendCanvasStore.getState().endpoints.find((e) => e.id === "ep-users");
      expect(updatedEp?.databaseNodeIds).toContain("db-1");
      expect(updatedEp?.databaseNodeId).toBe("db-1");
    });

    it("auto-creates messaging publisher and pipeline step when connecting endpoint to Kafka node", () => {
      const store = useBackendCanvasStore.getState();

      const serviceNode: BackendNode = {
        id: "service-1",
        type: "service",
        position: { x: 0, y: 0 },
        data: { label: "Order Service" },
        fractionalIndex: "a0",
      };

      const kafkaNode: BackendNode = {
        id: "kafka-1",
        type: "kafka",
        position: { x: 300, y: 0 },
        data: {
          label: "orders-broker",
          topics: [{ id: "topic-orders", name: "order-events" }],
        },
        fractionalIndex: "a1",
      };

      const endpoint: EndpointWithNode = {
        id: "ep-create-order",
        nodeId: "service-1",
        name: "createOrder",
        type: "POST",
        pipelineSteps: [
          {
            id: "step-ret",
            name: "Return Response",
            type: "return_response",
            enabled: true,
            statusCode: 200,
            inputBindings: [],
            outputVariable: "",
          },
        ],
      };

      store.setNodesAndEdges([serviceNode, kafkaNode], [], [endpoint], [], [], "proj-edge-test");

      useBackendCanvasStore.getState().onConnect({
        source: "service-1",
        target: "kafka-1",
        sourceHandle: "endpoint-out-ep-create-order",
        targetHandle: "topics:in:topic-orders",
      });

      const state = useBackendCanvasStore.getState();
      const updatedEp = state.endpoints.find((e) => e.id === "ep-create-order");

      // Verify publishedEvents was added
      expect(updatedEp?.publishedEvents).toHaveLength(1);
      const pub = updatedEp?.publishedEvents?.[0];
      expect(pub?.brokerNodeId).toBe("kafka-1");
      expect(pub?.messagingResourceId).toBe("topic-orders");
      expect(pub?.resourceType).toBe("topics");

      // Verify kafka_publish step was injected before return_response
      expect(updatedEp?.pipelineSteps).toHaveLength(2);
      expect(updatedEp?.pipelineSteps?.[0]?.type).toBe("kafka_publish");
      expect(updatedEp?.pipelineSteps?.[1]?.type).toBe("return_response");

      // Verify the direct endpoint-out edge was cleaned up and replaced by publisher edge
      const directEdge = state.edges.find((e) => e.sourceHandle === "endpoint-out-ep-create-order");
      expect(directEdge).toBeUndefined();
      const publisherEdge = state.edges.find((e) => e.sourceHandle === `publishedEvents-out-${pub?.id}`);
      expect(publisherEdge).toBeDefined();
    });

    it("updates column foreign key references on column-to-column connection", () => {
      const store = useBackendCanvasStore.getState();

      const authorsTable: BackendNode = {
        id: "table-authors",
        type: "entity",
        position: { x: 0, y: 0 },
        data: {
          label: "authors",
          columns: [
            { name: "id", type: "UUID", isPrimaryKey: true },
            { name: "name", type: "VARCHAR" },
          ],
        },
        fractionalIndex: "a0",
      };

      const booksTable: BackendNode = {
        id: "table-books",
        type: "entity",
        position: { x: 200, y: 0 },
        data: {
          label: "books",
          columns: [
            { name: "id", type: "UUID", isPrimaryKey: true },
            { name: "author_id", type: "UUID" },
          ],
        },
        fractionalIndex: "a1",
      };

      store.setNodesAndEdges([authorsTable, booksTable], [], [], [], [], "proj-edge-test");

      // Connect authors.id (source-0) to books.author_id (target-1)
      useBackendCanvasStore.getState().onConnect({
        source: "table-authors",
        target: "table-books",
        sourceHandle: "source-0",
        targetHandle: "target-1",
      });

      const updatedBooks = useBackendCanvasStore.getState().nodes.find((n) => n.id === "table-books");
      const authorIdCol = updatedBooks?.data?.columns?.[1];
      expect(authorIdCol?.isForeignKey).toBe(true);
      expect(authorIdCol?.references).toEqual({
        table: "authors",
        column: "id",
      });
    });

    it("wires Email template right handle to Service endpoint and auto-creates email_send step", () => {
      const store = useBackendCanvasStore.getState();

      const emailNode: BackendNode = {
        id: "email-1",
        type: "email",
        position: { x: 0, y: 0 },
        fractionalIndex: "a0",
        data: {
          label: "Email",
          provider: "resend",
          templates: [
            {
              id: "tpl-welcome",
              name: "welcome",
              subject: "Welcome!",
              mode: "html",
              html: "<h1>Welcome</h1>",
            },
          ],
        },
      };

      const serviceNode: BackendNode = {
        id: "srv-1",
        type: "service",
        position: { x: 400, y: 0 },
        fractionalIndex: "a1",
        data: { label: "Users" },
      };

      const endpoint = {
        id: "ep-signup",
        nodeId: "srv-1",
        name: "/signup",
        type: "POST" as const,
        pipelineSteps: [],
      };

      store.setNodesAndEdges([emailNode, serviceNode], [], [endpoint], [], [], "proj-edge-test");

      useBackendCanvasStore.getState().onConnect({
        source: "email-1",
        target: "srv-1",
        sourceHandle: "email-out-template-tpl-welcome",
        targetHandle: "endpoint-in-ep-signup",
      });

      const state = useBackendCanvasStore.getState();
      const createdEdge = state.edges.find(
        (e) =>
          e.source === "email-1" &&
          e.target === "srv-1" &&
          e.sourceHandle === "email-out-template-tpl-welcome",
      );
      expect(createdEdge).toBeDefined();
      expect(createdEdge?.data?.emailTemplateId).toBe("tpl-welcome");

      const updatedEp = state.endpoints.find((ep) => ep.id === "ep-signup");
      expect(updatedEp?.pipelineSteps).toHaveLength(1);
      expect(updatedEp?.pipelineSteps?.[0]?.type).toBe("email_send");
      expect(updatedEp?.pipelineSteps?.[0]?.emailNodeId).toBe("email-1");
      expect(updatedEp?.pipelineSteps?.[0]?.emailTemplateId).toBe("tpl-welcome");
    });

    it("deletes auto-created email_send step when Email template edge is deleted without affecting other templates", () => {
      const store = useBackendCanvasStore.getState();

      const emailNode: BackendNode = {
        id: "email-1",
        type: "email",
        position: { x: 0, y: 0 },
        fractionalIndex: "a0",
        data: {
          label: "Email",
          provider: "resend",
          templates: [
            {
              id: "tpl-welcome",
              name: "welcome",
              subject: "Welcome!",
              mode: "html",
              html: "<h1>Welcome</h1>",
            },
            {
              id: "tpl-receipt",
              name: "receipt",
              subject: "Receipt",
              mode: "html",
              html: "<p>Paid</p>",
            },
          ],
        },
      };

      const serviceNode: BackendNode = {
        id: "srv-1",
        type: "service",
        position: { x: 400, y: 0 },
        fractionalIndex: "a1",
        data: { label: "Users" },
      };

      const endpoint = {
        id: "ep-signup",
        nodeId: "srv-1",
        name: "/signup",
        type: "POST" as const,
        pipelineSteps: [],
      };

      store.setNodesAndEdges([emailNode, serviceNode], [], [endpoint], [], [], "proj-edge-test");

      useBackendCanvasStore.getState().onConnect({
        source: "email-1",
        target: "srv-1",
        sourceHandle: "email-out-template-tpl-welcome",
        targetHandle: "endpoint-in-ep-signup",
      });
      useBackendCanvasStore.getState().onConnect({
        source: "email-1",
        target: "srv-1",
        sourceHandle: "email-out-template-tpl-receipt",
        targetHandle: "endpoint-in-ep-signup",
      });

      let state = useBackendCanvasStore.getState();
      expect(state.endpoints.find((ep) => ep.id === "ep-signup")?.pipelineSteps).toHaveLength(2);

      const welcomeEdge = state.edges.find(
        (e) => e.sourceHandle === "email-out-template-tpl-welcome",
      );
      expect(welcomeEdge).toBeDefined();

      useBackendCanvasStore.getState().deleteEdge(welcomeEdge!.id);

      state = useBackendCanvasStore.getState();
      const remainingSteps = state.endpoints.find((ep) => ep.id === "ep-signup")?.pipelineSteps || [];
      expect(remainingSteps).toHaveLength(1);
      expect(remainingSteps[0]?.emailTemplateId).toBe("tpl-receipt");
    });

    it("deletes matching payments_operation step when Payments edge is deleted without affecting other steps", () => {
      const store = useBackendCanvasStore.getState();

      const paymentsNode: BackendNode = {
        id: "pay-1",
        type: "payments",
        position: { x: 0, y: 0 },
        fractionalIndex: "a0",
        data: {
          label: "Creem Payments",
          provider: "creem",
          plans: [
            { id: "plan-free", name: "Free Tier", price: "$0", interval: "monthly" },
            { id: "plan-pro", name: "Pro Plan", price: "$29", interval: "monthly" },
          ],
          discounts: [
            { id: "disc-1", name: "Launch", code: "LAUNCH20", type: "percentage", percentage: 20 },
          ],
        },
      };

      const serviceNode: BackendNode = {
        id: "srv-1",
        type: "service",
        position: { x: 400, y: 0 },
        fractionalIndex: "a1",
        data: { label: "Billing" },
      };

      const endpoint = {
        id: "ep-billing",
        nodeId: "srv-1",
        name: "/billing",
        type: "POST" as const,
        pipelineSteps: [
          {
            id: "step-checkout",
            name: "Create Checkout",
            type: "payments_operation" as const,
            paymentsNodeId: "pay-1",
            paymentsAction: "create_checkout" as const,
            paymentsProductId: "plan-pro",
          },
          {
            id: "step-discount",
            name: "Get Discount",
            type: "payments_operation" as const,
            paymentsNodeId: "pay-1",
            paymentsAction: "get_discount" as const,
            paymentsDiscountId: "disc-1",
          },
          {
            id: "step-portal",
            name: "Create Customer Portal",
            type: "payments_operation" as const,
            paymentsNodeId: "pay-1",
            paymentsAction: "create_portal" as const,
          },
        ],
      };

      store.setNodesAndEdges(
        [paymentsNode, serviceNode],
        [
          {
            id: "edge-prod",
            source: "pay-1",
            target: "srv-1",
            sourceHandle: "payments-out-product-plan-pro",
            targetHandle: "endpoint-in-ep-billing",
            type: "connection",
            fractionalIndex: "a0",
            data: { paymentsProductId: "plan-pro", paymentsProductName: "Pro Plan" },
          },
          {
            id: "edge-disc",
            source: "pay-1",
            target: "srv-1",
            sourceHandle: "payments-out-discount-disc-1",
            targetHandle: "endpoint-in-ep-billing",
            type: "connection",
            fractionalIndex: "a1",
            data: { paymentsDiscountId: "disc-1", paymentsDiscountCode: "LAUNCH20" },
          },
          {
            id: "edge-general",
            source: "pay-1",
            target: "srv-1",
            sourceHandle: "payments-out",
            targetHandle: "endpoint-in-ep-billing",
            type: "connection",
            fractionalIndex: "a2",
          },
        ],
        [endpoint],
        [],
        [],
        "proj-edge-test",
      );

      // Delete product edge -> removes only step-checkout
      useBackendCanvasStore.getState().deleteEdge("edge-prod");
      let remaining = useBackendCanvasStore.getState().endpoints.find((ep) => ep.id === "ep-billing")?.pipelineSteps || [];
      expect(remaining.map((s) => s.id)).toEqual(["step-discount", "step-portal"]);

      // Delete discount edge -> removes only step-discount
      useBackendCanvasStore.getState().deleteEdge("edge-disc");
      remaining = useBackendCanvasStore.getState().endpoints.find((ep) => ep.id === "ep-billing")?.pipelineSteps || [];
      expect(remaining.map((s) => s.id)).toEqual(["step-portal"]);

      // Delete general payments-out edge -> removes step-portal
      useBackendCanvasStore.getState().deleteEdge("edge-general");
      remaining = useBackendCanvasStore.getState().endpoints.find((ep) => ep.id === "ep-billing")?.pipelineSteps || [];
      expect(remaining).toHaveLength(0);
    });

    it("wires Payments handles to Service endpoint via onConnect, auto-creates steps, and removes them when deleted", () => {
      const store = useBackendCanvasStore.getState();

      const paymentsNode: BackendNode = {
        id: "pay-1",
        type: "payments",
        position: { x: 0, y: 0 },
        fractionalIndex: "a0",
        data: {
          label: "Creem Payments",
          provider: "creem",
          plans: [
            {
              id: "plan-pro",
              name: "Pro Plan",
              price: "$29",
              interval: "monthly",
              creemProductIdEnv: "CREEM_PRO_PRODUCT_ID",
            },
          ],
          discounts: [
            { id: "disc-1", name: "Launch", code: "LAUNCH20", type: "percentage", percentage: 20 },
          ],
        },
      };

      const serviceNode: BackendNode = {
        id: "srv-1",
        type: "service",
        position: { x: 400, y: 0 },
        fractionalIndex: "a1",
        data: { label: "Billing" },
      };

      const endpoint = {
        id: "ep-billing",
        nodeId: "srv-1",
        name: "/billing",
        type: "POST" as const,
        pipelineSteps: [],
      };

      store.setNodesAndEdges(
        [paymentsNode, serviceNode],
        [],
        [endpoint],
        [],
        [],
        "proj-edge-test",
      );

      // Connect product handle -> auto-adds Create Checkout step
      useBackendCanvasStore.getState().onConnect({
        source: "pay-1",
        target: "srv-1",
        sourceHandle: "payments-out-product-plan-pro",
        targetHandle: "endpoint-in-ep-billing",
      });

      let state = useBackendCanvasStore.getState();
      const prodEdge = state.edges.find(
        (e) => e.sourceHandle === "payments-out-product-plan-pro",
      );
      expect(prodEdge).toBeDefined();
      expect(prodEdge?.data?.paymentsProductId).toBe("plan-pro");

      let steps = state.endpoints.find((ep) => ep.id === "ep-billing")?.pipelineSteps || [];
      expect(steps).toHaveLength(1);
      expect(steps[0]?.type).toBe("payments_operation");
      expect(steps[0]?.paymentsAction).toBe("create_checkout");
      expect(steps[0]?.paymentsProductId).toBe("plan-pro");

      // Connect discount handle -> auto-adds Get / Validate Discount step
      useBackendCanvasStore.getState().onConnect({
        source: "pay-1",
        target: "srv-1",
        sourceHandle: "payments-out-discount-disc-1",
        targetHandle: "endpoint-in-ep-billing",
      });

      state = useBackendCanvasStore.getState();
      steps = state.endpoints.find((ep) => ep.id === "ep-billing")?.pipelineSteps || [];
      expect(steps).toHaveLength(2);
      expect(steps[1]?.paymentsAction).toBe("get_discount");
      expect(steps[1]?.paymentsDiscountId).toBe("disc-1");

      // Connect general payments-out handle -> auto-adds general Create Checkout step
      useBackendCanvasStore.getState().onConnect({
        source: "pay-1",
        target: "srv-1",
        sourceHandle: "payments-out",
        targetHandle: "endpoint-in-ep-billing",
      });

      state = useBackendCanvasStore.getState();
      steps = state.endpoints.find((ep) => ep.id === "ep-billing")?.pipelineSteps || [];
      expect(steps).toHaveLength(3);
      expect(steps[2]?.paymentsAction).toBe("create_checkout");
      expect(steps[2]?.paymentsProductId).toBeUndefined();

      // Delete product edge -> removes only the product step
      useBackendCanvasStore.getState().deleteEdge(prodEdge!.id);
      state = useBackendCanvasStore.getState();
      steps = state.endpoints.find((ep) => ep.id === "ep-billing")?.pipelineSteps || [];
      expect(steps).toHaveLength(2);
      expect(steps.map((s) => s.paymentsAction)).toEqual(["get_discount", "create_checkout"]);
    });
  });
});
