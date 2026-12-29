import { describe, expect, it, vi } from "vitest";
import {
  isBackendNode,
  type BackendNodeData,
  type EdgeData,
} from "@workspace/canvas";
import { nodeDataSchemas } from "@workspace/canvas/schemas";
import { upsertBackendNode, removeBackendNode } from "../canvas/nodes";
import { upsertBackendEdge, removeBackendEdge } from "../canvas/edges";
import { getBackendElements } from "../canvas/elements";
import {
  applyCanvasSnapshot,
  collectCanvasSnapshot,
  type WireSnapshot,
  type WireSnapshotNode,
} from "../canvas/snapshotHelpers";
import { duplicateProject } from "../projects";
import type { FunctionReturnType } from "convex/server";
import type { Value } from "convex/values";
import type { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

vi.mock("../auth_guards", () => ({
  assertActiveSubscriptionForProject: vi.fn().mockResolvedValue({
    project: {
      name: "Split Table Project",
      description: "Test",
      category: "saas",
      tags: [],
      organizationId: "org_1",
      createdBy: "user_1",
    },
    identity: { subject: "user_1" },
  }),
  assertCanCreateProject: vi.fn().mockResolvedValue(undefined),
  isUserAuthorizedForOrg: vi.fn().mockResolvedValue(true),
}));

vi.mock("../canvas/snapshotHelpers", async () => {
  const actual = await vi.importActual<typeof import("../canvas/snapshotHelpers")>(
    "../canvas/snapshotHelpers",
  );
  return {
    ...actual,
    bumpCanvasRevision: vi.fn().mockResolvedValue(undefined),
  };
});

type MockFieldValue = Value | undefined;

interface MockDoc {
  _id: string;
  _creationTime: number;
  projectId?: string;
  [key: string]: MockFieldValue;
}

interface MockIndexBuilder {
  eq: (field: string, value: MockFieldValue) => MockIndexBuilder;
}

function createInMemoryDb() {
  const tables = new Map<string, Map<string, MockDoc>>();
  let seq = 0;

  const ensureTable = (name: string) => {
    let tbl = tables.get(name);
    if (!tbl) {
      tbl = new Map();
      tables.set(name, tbl);
    }
    return tbl;
  };

  const applyFilter = (
    rows: MockDoc[],
    cb?: (q: MockIndexBuilder) => void,
  ) => {
    if (!cb) return rows;
    const predicates: Array<[string, MockFieldValue]> = [];
    const builder: MockIndexBuilder = {
      eq: (field: string, value: MockFieldValue) => {
        predicates.push([field, value]);
        return builder;
      },
    };
    cb(builder);
    return rows.filter((row) =>
      predicates.every(([field, value]) => row[field] === value),
    );
  };

  const db = {
    get: async (id: string) => {
      for (const tbl of tables.values()) {
        const hit = tbl.get(id);
        if (hit) return hit;
      }
      return null;
    },
    query: (table: string) => {
      const tbl = ensureTable(table);
      return {
        withIndex: (
          _indexName: string,
          cb?: (q: MockIndexBuilder) => void,
        ) => {
          const filtered = applyFilter(Array.from(tbl.values()), cb);
          return {
            unique: async () => filtered[0] ?? null,
            collect: async () => filtered,
          };
        },
        collect: async () => Array.from(tbl.values()),
      };
    },
    insert: async (table: string, doc: Record<string, MockFieldValue>) => {
      const tbl = ensureTable(table);
      seq += 1;
      const id = `${table}_${seq}`;
      tbl.set(id, {
        _id: id,
        _creationTime: seq,
        ...doc,
      });
      return id;
    },
    patch: async (id: string, fields: Record<string, MockFieldValue>) => {
      for (const tbl of tables.values()) {
        const existing = tbl.get(id);
        if (existing) {
          tbl.set(id, { ...existing, ...fields });
          return;
        }
      }
    },
    replace: async (id: string, doc: Record<string, MockFieldValue>) => {
      for (const tbl of tables.values()) {
        if (tbl.has(id)) {
          tbl.set(id, {
            _id: id,
            _creationTime: tbl.get(id)?._creationTime ?? seq,
            ...doc,
          });
          return;
        }
      }
    },
    delete: async (id: string) => {
      for (const tbl of tables.values()) {
        if (tbl.delete(id)) return;
      }
    },
  };

  return { db, ensureTable };
}

type HandlerOf<A, R> = (ctx: MutationCtx, args: A) => Promise<R>;
type QueryHandlerOf<A, R> = (ctx: QueryCtx, args: A) => Promise<R>;

describe("split canvas_schema_* and canvas_architecture_* tables", () => {
  it("routes nodes & edges into split tables, handles cross-table edges & cleanup, queries views, and clones/snapshots cleanly", async () => {
    const { db, ensureTable } = createInMemoryDb();
    const projectId = (await db.insert("projects", {
      name: "Split Project",
      organizationId: "org_1",
      createdBy: "user_1",
      createdAt: 1,
      updatedAt: 1,
    })) as Id<"projects">;

    const auth = {
      getUserIdentity: async () => ({ subject: "user_1" }),
    };
    const mCtx = { db, auth } as unknown as MutationCtx;
    const qCtx = { db, auth } as unknown as QueryCtx;

    const upsertNodeHandler = (upsertBackendNode as unknown as {
      _handler: HandlerOf<
        {
          projectId: Id<"projects">;
          nodeId: string;
          type: string;
          position: { x: number; y: number };
          data: BackendNodeData;
          fractionalIndex: string;
        },
        void
      >;
    })._handler;

    const removeNodeHandler = (removeBackendNode as unknown as {
      _handler: HandlerOf<{ projectId: Id<"projects">; nodeId: string }, void>;
    })._handler;

    const upsertEdgeHandler = (upsertBackendEdge as unknown as {
      _handler: HandlerOf<
        {
          projectId: Id<"projects">;
          edgeId: string;
          source: string;
          target: string;
          type: string;
          sourceHandle?: string;
          targetHandle?: string;
          fractionalIndex: string;
        },
        void
      >;
    })._handler;

    const removeEdgeHandler = (removeBackendEdge as unknown as {
      _handler: HandlerOf<{ projectId: Id<"projects">; edgeId: string }, void>;
    })._handler;

    const getElementsHandler = (getBackendElements as unknown as {
      _handler: QueryHandlerOf<
        {
          projectId: Id<"projects">;
          view?: "architecture" | "schema" | "sequence" | "all";
        },
        FunctionReturnType<typeof api.canvas.getBackendElements>
      >;
    })._handler;

    const duplicateProjectHandler = (duplicateProject as unknown as {
      _handler: HandlerOf<{ projectId: Id<"projects"> }, Id<"projects">>;
    })._handler;

    const dbNodeData: BackendNodeData = {
      label: "Primary DB",
      dbEngine: "postgres",
    };
    const usersEntityData: BackendNodeData = {
      label: "users",
      tableName: "users",
      databaseId: "db_1",
      columns: [{ name: "id", type: "UUID", isPrimaryKey: true }],
    };
    const ordersEntityData: BackendNodeData = {
      label: "orders",
      tableName: "orders",
      databaseId: "db_1",
      columns: [
        { name: "id", type: "UUID", isPrimaryKey: true },
        { name: "user_id", type: "UUID", isForeignKey: true },
      ],
    };
    const typesData: BackendNodeData = {
      label: "Entity Types",
      isEntitySchemas: true,
      types: [],
    };
    const apiServiceData: BackendNodeData = {
      label: "API Service",
      port: 3001,
    };

    // 1. Upsert schema nodes & architecture nodes into separate tables
    await upsertNodeHandler(mCtx, {
      projectId,
      nodeId: "db_1",
      type: "database",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: dbNodeData,
    });
    await upsertNodeHandler(mCtx, {
      projectId,
      nodeId: "ent_users",
      type: "entity",
      position: { x: 100, y: 100 },
      fractionalIndex: "a1",
      data: usersEntityData,
    });
    await upsertNodeHandler(mCtx, {
      projectId,
      nodeId: "ent_orders",
      type: "entity",
      position: { x: 400, y: 100 },
      fractionalIndex: "a2",
      data: ordersEntityData,
    });
    await upsertNodeHandler(mCtx, {
      projectId,
      nodeId: "types_ent",
      type: "types",
      position: { x: 60, y: 60 },
      fractionalIndex: "a3",
      data: typesData,
    });
    await upsertNodeHandler(mCtx, {
      projectId,
      nodeId: "svc_api",
      type: "service",
      position: { x: 400, y: 60 },
      fractionalIndex: "a4",
      data: apiServiceData,
    });

    expect(Array.from(ensureTable("canvas_schema_nodes").values())).toHaveLength(3);
    expect(
      Array.from(ensureTable("canvas_architecture_nodes").values()),
    ).toHaveLength(2);

    // 2. Upsert schema edges & cross-table entity -> types edge
    await upsertEdgeHandler(mCtx, {
      projectId,
      edgeId: "edge_db_conn",
      source: "db_1",
      target: "ent_users",
      sourceHandle: "database-source",
      targetHandle: "database-entity-target",
      type: "database-connection",
      fractionalIndex: "a0",
    });
    await upsertEdgeHandler(mCtx, {
      projectId,
      edgeId: "edge_fk",
      source: "ent_users",
      target: "ent_orders",
      sourceHandle: "source-0",
      targetHandle: "target-1",
      type: "foreign-key",
      fractionalIndex: "a1",
    });
    await upsertEdgeHandler(mCtx, {
      projectId,
      edgeId: "edge_ent_types",
      source: "ent_users",
      target: "types_ent",
      targetHandle: "types-in",
      type: "type-reference",
      fractionalIndex: "a2",
    });

    expect(Array.from(ensureTable("canvas_schema_edges").values())).toHaveLength(2);
    expect(
      Array.from(ensureTable("canvas_architecture_edges").values()),
    ).toHaveLength(1);

    // 3. View queries isolate and project accurately
    const schemaViewRes = await getElementsHandler(qCtx, {
      projectId,
      view: "schema",
    });
    expect(schemaViewRes.nodes.map((n) => n.nodeId).sort()).toEqual([
      "db_1",
      "ent_orders",
      "ent_users",
    ]);
    expect(schemaViewRes.edges.map((e) => e.edgeId).sort()).toEqual([
      "edge_db_conn",
      "edge_fk",
    ]);
    expect(schemaViewRes.schemaNodes).toEqual([]);

    const archViewRes = await getElementsHandler(qCtx, {
      projectId,
      view: "architecture",
    });
    expect(archViewRes.nodes.map((n) => n.nodeId).sort()).toEqual([
      "svc_api",
      "types_ent",
    ]);
    expect(archViewRes.edges.map((e) => e.edgeId)).toEqual(["edge_ent_types"]);
    expect(archViewRes.schemaNodes.map((n) => n.nodeId).sort()).toEqual([
      "db_1",
      "ent_orders",
      "ent_users",
    ]);

    const allViewRes = await getElementsHandler(qCtx, {
      projectId,
      view: "all",
    });
    expect(allViewRes.nodes.map((n) => n.nodeId).sort()).toEqual([
      "db_1",
      "ent_orders",
      "ent_users",
      "svc_api",
      "types_ent",
    ]);
    expect(allViewRes.edges.map((e) => e.edgeId).sort()).toEqual([
      "edge_db_conn",
      "edge_ent_types",
      "edge_fk",
    ]);
    expect(allViewRes.schemaNodes).toEqual([]);

    // 4. duplicateProject deep-copies all 4 split tables into the new project
    const copiedProjectId = await duplicateProjectHandler(mCtx, { projectId });
    const copiedAllRes = await getElementsHandler(qCtx, {
      projectId: copiedProjectId,
      view: "all",
    });
    expect(copiedAllRes.nodes.map((n) => n.nodeId).sort()).toEqual([
      "db_1",
      "ent_orders",
      "ent_users",
      "svc_api",
      "types_ent",
    ]);
    expect(copiedAllRes.edges.map((e) => e.edgeId).sort()).toEqual([
      "edge_db_conn",
      "edge_ent_types",
      "edge_fk",
    ]);

    // 5. Collect & re-apply snapshot round-trips into split tables cleanly
    const rawSnapshot = await collectCanvasSnapshot(mCtx, projectId);
    const wireNodes: WireSnapshotNode[] = [];
    for (const n of rawSnapshot.nodes) {
      if (!isBackendNode(n.type)) continue;
      const rawData = n.data;
      const resolvedLabel =
        rawData && "label" in rawData && typeof rawData.label === "string"
          ? rawData.label
          : n.nodeId;
      const parsed = nodeDataSchemas[n.type]?.safeParse({
        label: resolvedLabel,
        ...rawData,
        position: n.position,
      });
      const data: BackendNodeData =
        parsed && parsed.success ? parsed.data : { label: resolvedLabel };
      wireNodes.push({
        nodeId: n.nodeId,
        type: n.type,
        position: n.position,
        data,
        fractionalIndex: n.fractionalIndex,
      });
    }
    const wireEdges: WireSnapshot["edges"] = rawSnapshot.edges.map((e) => {
      const edgeData: EdgeData = e.data ?? {};
      return {
        edgeId: e.edgeId,
        source: e.source,
        target: e.target,
        type: e.type,
        sourceHandle: e.sourceHandle,
        targetHandle: e.targetHandle,
        data: edgeData,
        fractionalIndex: e.fractionalIndex,
      };
    });
    const wire: WireSnapshot = {
      nodes: wireNodes,
      edges: wireEdges,
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    };
    await applyCanvasSnapshot(mCtx, projectId, wire);
    expect(
      Array.from(ensureTable("canvas_schema_nodes").values()).filter(
        (n) => n.projectId === projectId,
      ),
    ).toHaveLength(3);
    expect(
      Array.from(ensureTable("canvas_architecture_nodes").values()).filter(
        (n) => n.projectId === projectId,
      ),
    ).toHaveLength(2);
    expect(
      Array.from(ensureTable("canvas_schema_edges").values()).filter(
        (e) => e.projectId === projectId,
      ),
    ).toHaveLength(2);
    expect(
      Array.from(ensureTable("canvas_architecture_edges").values()).filter(
        (e) => e.projectId === projectId,
      ),
    ).toHaveLength(1);

    // 6. Removing entity deletes from canvas_schema_nodes AND removes edges from both edge tables
    await removeNodeHandler(mCtx, { projectId, nodeId: "ent_users" });
    expect(
      Array.from(ensureTable("canvas_schema_nodes").values())
        .filter((n) => n.projectId === projectId)
        .map((n) => n.nodeId)
        .sort(),
    ).toEqual(["db_1", "ent_orders"]);
    expect(
      Array.from(ensureTable("canvas_schema_edges").values()).filter(
        (e) => e.projectId === projectId,
      ),
    ).toHaveLength(0);
    expect(
      Array.from(ensureTable("canvas_architecture_edges").values()).filter(
        (e) => e.projectId === projectId,
      ),
    ).toHaveLength(0);

    // 7. Re-insert cross-table edge & test removeBackendEdge deletes from correct edge table
    await upsertEdgeHandler(mCtx, {
      projectId: copiedProjectId,
      edgeId: "edge_copy_remove",
      source: "ent_orders",
      target: "types_ent",
      targetHandle: "types-in",
      type: "type-reference",
      fractionalIndex: "a9",
    });
    expect(
      Array.from(ensureTable("canvas_architecture_edges").values()).filter(
        (e) =>
          e.projectId === copiedProjectId && e.edgeId === "edge_copy_remove",
      ),
    ).toHaveLength(1);
    await removeEdgeHandler(mCtx, {
      projectId: copiedProjectId,
      edgeId: "edge_copy_remove",
    });
    expect(
      Array.from(ensureTable("canvas_architecture_edges").values()).filter(
        (e) =>
          e.projectId === copiedProjectId && e.edgeId === "edge_copy_remove",
      ),
    ).toHaveLength(0);
  });
});
