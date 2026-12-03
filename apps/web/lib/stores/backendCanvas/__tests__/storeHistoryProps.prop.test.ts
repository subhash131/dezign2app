// @vitest-environment node
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { syncEntityRenameReferences, resolveCascadeDeletedNodeIds } from "../node/nodeEntitySync";
import { cleanupDeletedEdgesState } from "../stateCleanup/edges/cleanupDeletedEdges";
import { cleanupDeletedNodesState } from "../stateCleanup/nodes/cleanupDeletedNodes";
import { healDirectTransformerEdges } from "../edge/handlers/transformerConnect";
import { useBackendCanvasStore } from "../../backendCanvasStore";
import type { BackendNode, BackendEdge, EndpointWithNode, EventWithNode } from "@/types/canvas";
import type { BackendCanvasState } from "../types";

function makeBaseState(
  nodes: BackendNode[],
  edges: BackendEdge[],
  endpoints: EndpointWithNode[] = [],
  events: EventWithNode[] = [],
): BackendCanvasState {
  return {
    ...useBackendCanvasStore.getInitialState(),
    projectId: "proj-1",
    nodes,
    edges,
    endpoints,
    events,
  };
}

describe("BackendCanvas Store Property Tests (Historical Bug Fixes & Invariants)", () => {
  // Commit 2b934c89: syncEntityRenameReferences
  it("syncEntityRenameReferences updates db_ref, FK references, and state_store Create/Update/Upsert/array types while preserving primitives", () => {
    const labelArb = fc.stringMatching(/^[A-Z][a-z]{2,8}$/);
    fc.assert(
      fc.property(labelArb, labelArb, (oldLabel, newLabel) => {
        fc.pre(oldLabel !== newLabel);
        const oldEntity: BackendNode = {
          id: "ent-1",
          type: "entity",
          fractionalIndex: "a0",
          position: { x: 0, y: 0 },
          data: { label: oldLabel, tableName: oldLabel.toLowerCase() },
        };
        const nodes: BackendNode[] = [
          oldEntity,
          { id: "ref-1", type: "db_ref", fractionalIndex: "a1", position: { x: 0, y: 0 }, data: { tableRef: "ent-1", label: oldLabel, tableName: oldLabel.toLowerCase() } },
          {
            id: "ent-2",
            type: "entity",
            fractionalIndex: "a2",
            position: { x: 0, y: 0 },
            data: {
              label: "Order",
              columns: [{ name: "refId", type: "uuid", references: { table: oldLabel.toLowerCase(), column: "id" } }],
            },
          },
          {
            id: "st-1",
            type: "state_store",
            fractionalIndex: "a3",
            position: { x: 0, y: 0 },
            data: {
              label: "ItemStore",
              fields: [
                { id: "f1", name: "items", type: `${oldLabel}[]` },
                { id: "f2", name: "count", type: "number" },
              ],
              actions: [
                {
                  id: "a1",
                  name: "createItem",
                  actionType: "set",
                  parameters: [{ id: "p1", name: "payload", type: `Create${oldLabel}Data`, required: true }],
                },
              ],
            },
          },
        ];

        const updated = syncEntityRenameReferences(nodes, "ent-1", oldEntity, {
          data: { ...oldEntity.data, label: newLabel, tableName: newLabel.toLowerCase() },
        });
        const refNode = updated.find((n) => n.id === "ref-1")!;
        expect(refNode.data?.label).toBe(newLabel);
        const fkNode = updated.find((n) => n.id === "ent-2")!;
        expect(fkNode.data.columns?.[0]?.references?.table).toBe(newLabel.toLowerCase());
        const storeNode = updated.find((n) => n.id === "st-1")!;
        expect(storeNode.data.fields?.[0]?.type).toBe(`${newLabel}[]`);
        expect(storeNode.data.fields?.[1]?.type).toBe("number");
        expect(storeNode.data.actions?.[0]?.parameters?.[0]?.type).toBe(`Create${newLabel}Data`);
      }),
      { numRuns: 100 },
    );
  });

  // Cascade deletion algebraic invariants: monotonicity, idempotence, and boundedness
  it("resolveCascadeDeletedNodeIds is monotonic, idempotent, and bounded by existing node IDs", () => {
    const graphArb = fc.tuple(
      fc.integer({ min: 1, max: 8 }),
      fc.array(fc.tuple(fc.nat(7), fc.nat(7)), { maxLength: 10 }),
    );
    fc.assert(
      fc.property(graphArb, ([nCount, pairs]) => {
        const nodes: BackendNode[] = Array.from({ length: nCount }, (_, i) => ({
          id: `n-${i}`,
          type: i === 0 ? "database" : i % 3 === 1 ? "entity" : "transformer_ref",
          fractionalIndex: `a${i}`,
          position: { x: 0, y: 0 },
          parentId: i > 0 && i % 2 === 0 ? `n-${i - 1}` : undefined,
          data: i % 3 === 1 ? { label: `n-${i}`, databaseId: "n-0" } : { label: `n-${i}`, transformerRef: "n-0" },
        }));
        const edges: BackendEdge[] = pairs.map(([a, b], idx) => ({
          id: `e-${idx}`,
          source: `n-${a % nCount}`,
          target: `n-${b % nCount}`,
          type: "connection",
          fractionalIndex: `e${idx}`,
        }));

        const initial = ["n-0"];
        const once = resolveCascadeDeletedNodeIds(nodes, edges, initial);
        const twice = resolveCascadeDeletedNodeIds(nodes, edges, once);

        expect(new Set(once)).toEqual(new Set(twice)); // idempotent
        for (const id of initial) {
          expect(once).toContain(id); // monotonic
        }
        const validIds = new Set(nodes.map((n) => n.id));
        for (const id of once) {
          expect(validIds.has(id)).toBe(true); // bounded
        }
      }),
      { numRuns: 200 },
    );
  });

  // Commits 0bf23fab, c340083b: deleting email/transformer edges cleans matching pipeline steps
  it("cleanupDeletedEdgesState removes email_send and transform steps tied to deleted edges", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z0-9-]{3,12}$/), (tplId) => {
        const emailNode: BackendNode = { id: "email-1", type: "email", fractionalIndex: "a0", position: { x: 0, y: 0 }, data: { label: "Email" } };
        const trNode: BackendNode = { id: "tr-1", type: "transformer", fractionalIndex: "a1", position: { x: 0, y: 0 }, data: { label: "Tr", scope: "local" } };
        const srvNode: BackendNode = { id: "srv-1", type: "service", fractionalIndex: "a2", position: { x: 0, y: 0 }, data: { label: "Srv" } };
        const emailEdge: BackendEdge = {
          id: "e-email",
          source: "email-1",
          target: "srv-1",
          sourceHandle: `email-out-template-${tplId}`,
          targetHandle: "endpoint-in-ep1",
          type: "connection",
          fractionalIndex: "a0",
        };
        const trEdge: BackendEdge = {
          id: "e-tr",
          source: "tr-1",
          target: "srv-1",
          sourceHandle: "transformer-out",
          targetHandle: "endpoint-in-ep1",
          type: "connection",
          fractionalIndex: "a1",
        };
        const endpoint: EndpointWithNode = {
          id: "ep1",
          nodeId: "srv-1",
          name: "/send",
          type: "POST",
          pipelineSteps: [
            { id: "st-email", name: "Send Email", type: "email_send", emailTemplateId: tplId, emailNodeId: "email-1" },
            { id: "st-tr", name: "Transform", type: "transform", transformerNodeId: "tr-1" },
            { id: "st-keep", name: "Return", type: "return_response", statusCode: 200 },
          ],
        };

        const state = makeBaseState([emailNode, trNode, srvNode], [emailEdge, trEdge], [endpoint]);
        const updates = cleanupDeletedEdgesState(state, ["e-email", "e-tr"]);
        const nextEp = (updates.endpoints || state.endpoints)[0];
        expect(nextEp).toBeDefined();
        const remainingTypes = nextEp?.pipelineSteps?.map((s) => s.type) ?? [];
        expect(remainingTypes).not.toContain("email_send");
        expect(remainingTypes).not.toContain("transform");
        expect(remainingTypes).toContain("return_response");
      }),
      { numRuns: 100 },
    );
  });

  // Commit e7367c1b: local transformers never retain transformer_ref nodes after healing
  it("healDirectTransformerEdges removes invalid transformer_ref pointing to local transformers and is idempotent", () => {
    fc.assert(
      fc.property(fc.constantFrom("local", "global"), (scope) => {
        const nodes: BackendNode[] = [
          { id: "t-1", type: "transformer", fractionalIndex: "a0", position: { x: 0, y: 0 }, data: { label: "fn1", functionName: "fn1", scope } },
          { id: "ref-1", type: "transformer_ref", fractionalIndex: "a1", position: { x: 50, y: 0 }, data: { label: "fn1", transformerRef: "t-1" } },
          { id: "srv-1", type: "service", fractionalIndex: "a2", position: { x: 100, y: 0 }, data: { label: "Srv" } },
        ];
        const edges: BackendEdge[] = [
          { id: "e-ref", source: "t-1", target: "ref-1", type: "transformer-reference", fractionalIndex: "a0" },
          { id: "e-conn", source: "ref-1", target: "srv-1", sourceHandle: "transformer-out", targetHandle: "endpoint-in-ep1", type: "connection", fractionalIndex: "a1" },
        ];

        const once = healDirectTransformerEdges({ nodes, edges });
        const twice = healDirectTransformerEdges({ nodes: once.nodes, edges: once.edges });
        expect(twice.changed).toBe(false);
        if (scope === "local") {
          expect(once.nodes.some((n) => n.id === "ref-1")).toBe(false);
        } else {
          expect(once.nodes.some((n) => n.id === "ref-1")).toBe(true);
        }
      }),
      { numRuns: 50 },
    );
  });

  // Commit 0bf23fab: deleting a node cleans dangling endpoints/events/edges
  it("cleanupDeletedNodesState leaves zero edges referencing deleted nodes", () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 6 }), (count) => {
        const nodes: BackendNode[] = Array.from({ length: count }, (_, i) => ({
          id: `n-${i}`,
          type: i === 0 ? "service" : "webPage",
          fractionalIndex: `a${i}`,
          position: { x: 0, y: 0 },
          data: { label: `n-${i}` },
        }));
        const edges: BackendEdge[] = Array.from({ length: count - 1 }, (_, i) => ({
          id: `e-${i}`,
          source: "n-0",
          target: `n-${i + 1}`,
          type: "connection",
          fractionalIndex: `e${i}`,
        }));

        const state = makeBaseState(nodes, edges, [{ id: "ep-0", nodeId: "n-0", name: "/x", type: "GET" }]);
        const updates = cleanupDeletedNodesState(state, ["n-0"]);
        const nextEdges = updates.edges ?? state.edges;
        expect(nextEdges.every((e) => e.source !== "n-0" && e.target !== "n-0")).toBe(true);
        expect((updates.endpoints ?? state.endpoints).some((ep) => ep.nodeId === "n-0")).toBe(false);
      }),
      { numRuns: 100 },
    );
  });
});
