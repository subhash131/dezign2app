import { describe, expect, it, vi } from "vitest";
import { syncPageStudioNodesHandler } from "../canvas/studio";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

vi.mock("../auth_guards", () => ({
  assertActiveSubscriptionForProject: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../canvas/snapshotHelpers", () => ({
  bumpCanvasRevision: vi.fn().mockResolvedValue(undefined),
}));

describe("syncPageStudioNodes", () => {
  it("replaces existing webpage_studio_nodes rows so removed optional binding fields do not persist", async () => {
    const tableRows = new Map<string, Record<string, unknown>>([
      [
        "doc-row-1",
        {
          _id: "doc-row-1",
          projectId: "proj-1",
          nodeId: "page-1",
          docType: "page",
          studioSchemaVersion: 2,
          rootNodeId: "root",
          updatedAt: 100,
        },
      ],
      [
        "node-row-1",
        {
          _id: "node-row-1",
          projectId: "proj-1",
          pageNodeId: "page-1",
          nodeId: "input-email",
          order: 0,
          nodeType: "component",
          componentType: "input",
          name: "Input",
          valueStateName: "email",
          valueSourceType: "local",
          bindings: {
            value: { kind: "state", stateName: "email", sourceType: "local" },
          },
          actionId: "act-1",
          actionName: "handleSubmit",
          triggerEvent: "change",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          updatedAt: 100,
        },
      ],
    ]);

    const replaceCalls: Array<{ id: string; doc: Record<string, unknown> }> = [];
    const patchCalls: Array<{ id: string; doc: Record<string, unknown> }> = [];

    const mockCtx = {
      db: {
        query: (table: string) => ({
          withIndex: () => ({
            unique: async () =>
              table === "webpage_studio_documents"
                ? (tableRows.get("doc-row-1") ?? null)
                : null,
            collect: async () =>
              table === "webpage_studio_nodes"
                ? [tableRows.get("node-row-1")!]
                : [],
          }),
        }),
        patch: async (id: string, doc: Record<string, unknown>) => {
          patchCalls.push({ id, doc });
          const cur = tableRows.get(id) ?? {};
          tableRows.set(id, { ...cur, ...doc });
        },
        replace: async (id: string, doc: Record<string, unknown>) => {
          replaceCalls.push({ id, doc });
          tableRows.set(id, { _id: id, ...doc });
        },
        insert: async () => "inserted-id",
        delete: async (id: string) => {
          tableRows.delete(id);
        },
      },
    };

    const mCtx = mockCtx as unknown as MutationCtx;

    await syncPageStudioNodesHandler(mCtx, {
      projectId: "proj-1" as Id<"projects">,
      pageNodeId: "page-1",
      rootNodeId: "root",
      docType: "page",
      studioSchemaVersion: 2,
      nodes: [
        {
          pageNodeId: "page-1",
          nodeId: "input-email",
          order: 0,
          nodeType: "component",
          componentType: "input",
          name: "Input",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
        },
      ],
    });

    const replacedNodeCall = replaceCalls.find((c) => c.id === "node-row-1");
    expect(replacedNodeCall).toBeDefined();
    expect(patchCalls.find((c) => c.id === "node-row-1")).toBeUndefined();

    const storedRow = tableRows.get("node-row-1")!;
    expect(storedRow.valueStateName).toBeUndefined();
    expect(storedRow.valueSourceType).toBeUndefined();
    expect(storedRow.bindings).toBeUndefined();
    expect(storedRow.actionId).toBeUndefined();
    expect(storedRow.actionName).toBeUndefined();
    expect(storedRow.triggerEvent).toBeUndefined();
  });
});
