import { describe, expect, it, vi } from "vitest";
import {
  buildLangGraphData,
  isBackendNode,
  splitLangGraphNodeData,
  type LangGraphToolDefinition,
  type SplitLangGraphInput,
} from "@workspace/canvas";
import { syncLangGraphStudioStateHandler } from "../langgraph";
import { getBackendElementsHandler } from "../canvas/elements";
import {
  applyCanvasSnapshot,
  collectCanvasSnapshot,
  computeDetailedCanvasDiff,
  type WireSnapshot,
} from "../canvas/snapshotHelpers";
import { toSyncLangGraphStudioArgs } from "../canvas/langgraphSyncPayload";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

vi.mock("../auth_guards", () => ({
  assertActiveSubscriptionForProject: vi.fn().mockResolvedValue(undefined),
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

interface MockDoc {
  _id: string;
  _creationTime: number;
  projectId: string;
  nodeId?: string;
  type?: string;
  data?: Record<string, unknown>;
  [key: string]: unknown;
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
    cb?: (q: {
      eq: (field: string, value: unknown) => {
        eq: (field2: string, value2: unknown) => unknown;
      };
    }) => unknown,
  ) => {
    if (!cb) return rows;
    const predicates: Array<[string, unknown]> = [];
    const builder = {
      eq: (field: string, value: unknown) => {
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
    query: (table: string) => {
      const tbl = ensureTable(table);
      return {
        withIndex: (
          _indexName: string,
          cb?: (q: {
            eq: (field: string, value: unknown) => {
              eq: (field2: string, value2: unknown) => unknown;
            };
          }) => unknown,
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
    insert: async (table: string, doc: Record<string, unknown>) => {
      const tbl = ensureTable(table);
      seq += 1;
      const id = `${table}_${seq}`;
      tbl.set(id, {
        _id: id,
        _creationTime: seq,
        ...doc,
        projectId: String(doc.projectId ?? ""),
      });
      return id;
    },
    patch: async (id: string, fields: Record<string, unknown>) => {
      for (const tbl of tables.values()) {
        const existing = tbl.get(id);
        if (existing) {
          tbl.set(id, { ...existing, ...fields });
          return;
        }
      }
    },
    replace: async (id: string, doc: Record<string, unknown>) => {
      for (const tbl of tables.values()) {
        if (tbl.has(id)) {
          tbl.set(id, {
            _id: id,
            _creationTime: tbl.get(id)?._creationTime ?? seq,
            ...doc,
            projectId: String(doc.projectId ?? ""),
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

function toWireSnapshot(
  raw: Awaited<ReturnType<typeof collectCanvasSnapshot>>,
): WireSnapshot {
  return {
    nodes: raw.nodes
      .filter((n): n is typeof n & { type: WireSnapshot["nodes"][number]["type"] } =>
        isBackendNode(n.type),
      )
      .map((n) => ({
        nodeId: n.nodeId,
        type: n.type,
        position: n.position,
        data: { label: n.nodeId },
        fractionalIndex: n.fractionalIndex,
      })),
    edges: [],
    endpoints: [],
    events: [],
    identityProviders: [],
    testCases: [],
    langgraphGraphs: raw.langgraphGraphs,
    langgraphTools: raw.langgraphTools,
    langgraphAgents: raw.langgraphAgents,
    langgraphResources: raw.langgraphResources,
    langgraphSteps: raw.langgraphSteps,
    langgraphEdges: raw.langgraphEdges,
  };
}

describe("langgraph normalized Convex sync, view queries, and snapshots", () => {
  it("syncs granular tables, isolates architecture vs schema vs all views, and round-trips snapshots & diffs", async () => {
    const { db, ensureTable } = createInMemoryDb();
    const projectId = "proj_1" as Id<"projects">;

    await db.insert("projects", { projectId, name: "Test Project", isPublished: true });
    await db.insert("canvas_schema_nodes", {
      projectId,
      nodeId: "db_1",
      type: "database",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "Postgres", dbEngine: "postgres" },
    });
    await db.insert("canvas_architecture_nodes", {
      projectId,
      nodeId: "lg_1",
      type: "langgraph",
      position: { x: 300, y: 0 },
      fractionalIndex: "a1",
      data: { label: "Support Copilot" },
    });

    const toolLookup: LangGraphToolDefinition = {
      id: "tool_1",
      toolId: "tool_1",
      label: "Lookup",
      name: "lookupTicket",
      description: "Lookup ticket",
      source: "inline",
    };

    const built = buildLangGraphData({
      label: "Support Copilot",
      provider: "openai",
      model: "gpt-4o-mini",
      graphSteps: [{ id: "step_1", name: "Agent Step", type: "llm_call" }],
      graphEdges: [
        {
          id: "e1",
          source: "START",
          targets: [{ id: "step_1", kind: "step" }],
          isDefault: true,
        },
        {
          id: "e2",
          source: "step_1",
          targets: [{ id: "END", kind: "end" }],
          isDefault: true,
        },
      ],
    });
    const {
      version: _dropVersion,
      toolDefinitions: _dropTools,
      middlewareDefinitions: _dropMw,
      memoryDefinitions: _dropMem,
      agentDefinitions: _dropAgents,
      ...restBuilt
    } = built;
    void _dropVersion;
    void _dropTools;
    void _dropMw;
    void _dropMem;
    void _dropAgents;

    const splitInput: SplitLangGraphInput = {
      ...restBuilt,
      toolDefinitions: [toolLookup],
      middlewareDefinitions: [],
      memoryDefinitions: [],
      agentDefinitions: [],
    };

    const { bundle } = splitLangGraphNodeData("lg_1", splitInput);
    const mCtx = {
      db,
      auth: { getUserIdentity: async () => ({ subject: "user_1" }) },
    } as unknown as MutationCtx;
    await syncLangGraphStudioStateHandler(
      mCtx,
      toSyncLangGraphStudioArgs(projectId, bundle),
    );

    expect(ensureTable("langgraph_graphs").size).toBe(1);
    expect(ensureTable("langgraph_tools").size).toBe(1);
    expect(ensureTable("canvas_backend_langgraph_steps").size).toBe(1);
    expect(ensureTable("canvas_backend_langgraph_edges").size).toBe(2);

    // 1. Schema view excludes langgraph node completely
    const schemaElements = await getBackendElementsHandler(
      mCtx,
      {
        projectId,
        view: "schema",
      },
    );
    expect(schemaElements.nodes.map((n) => n.nodeId)).toEqual(["db_1"]);

    // 2. Architecture view excludes full toolDefinitions while keeping summary graphSteps
    //    and returns read-only schemaNodes separately
    const archElements = await getBackendElementsHandler(
      mCtx,
      {
        projectId,
        view: "architecture",
      },
    );
    expect(archElements.nodes.map((n) => n.nodeId)).toEqual(["lg_1"]);
    expect(archElements.schemaNodes?.map((n) => n.nodeId)).toEqual(["db_1"]);
    const graphLgData = archElements.nodes.find((n) => n.nodeId === "lg_1")?.data;
    expect(
      graphLgData && "studioNormalized" in graphLgData ? graphLgData.studioNormalized : undefined,
    ).toBe(true);
    expect(
      graphLgData && "graphSteps" in graphLgData ? graphLgData.graphSteps : undefined,
    ).toHaveLength(1);
    expect(
      graphLgData && "toolDefinitions" in graphLgData ? graphLgData.toolDefinitions : undefined,
    ).toBeUndefined();

    // 3. Full ("all") view hydrates full toolDefinitions
    const allElements = await getBackendElementsHandler(
      mCtx,
      {
        projectId,
        view: "all",
      },
    );
    const fullLgData = allElements.nodes.find((n) => n.nodeId === "lg_1")?.data;
    expect(
      fullLgData && "toolDefinitions" in fullLgData ? fullLgData.toolDefinitions : undefined,
    ).toHaveLength(1);

    // 4. Snapshot capture, diff detection, and restore
    const snapBefore = await collectCanvasSnapshot(
      mCtx,
      projectId,
    );
    expect(snapBefore.langgraphTools).toHaveLength(1);

    // Remove the tool via sync
    const { bundle: emptyToolBundle } = splitLangGraphNodeData("lg_1", {
      ...splitInput,
      toolDefinitions: [],
    });
    await syncLangGraphStudioStateHandler(
      mCtx,
      toSyncLangGraphStudioArgs(projectId, emptyToolBundle),
    );
    expect(ensureTable("langgraph_tools").size).toBe(0);

    const snapAfter = await collectCanvasSnapshot(
      mCtx,
      projectId,
    );
    const diff = computeDetailedCanvasDiff(toWireSnapshot(snapBefore), snapAfter);
    expect(diff.hasChanges).toBe(true);
    expect(diff.changedNodes.some((n) => n.nodeId === "lg_1")).toBe(true);

    // Restore snapBefore -> tool table row is restored
    await applyCanvasSnapshot(
      mCtx,
      projectId,
      toWireSnapshot(snapBefore),
    );
    expect(ensureTable("langgraph_tools").size).toBe(1);
  });

  it("normalizes transformer schemas, agent responseFormat/stateUpdates, step fields, and inputChannels before syncing", async () => {
    const { db, ensureTable } = createInMemoryDb();
    const projectId = "proj_norm" as Id<"projects">;

    await db.insert("projects", { projectId, name: "Norm Project", isPublished: true });
    await db.insert("canvas_architecture_nodes", {
      projectId,
      nodeId: "lg_norm",
      type: "langgraph",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "Normalized Agent", studioNormalized: true },
    });

    const { bundle } = splitLangGraphNodeData("lg_norm", {
      label: "Normalized Agent",
      inputChannels: [
        {
          id: "in_json",
          key: "payload",
          type: "json" as unknown as "object",
          defaultValue: null as unknown as string,
          source: "custom",
        },
      ],
      stateChannels: [
        { key: "messages", type: "messages", reducer: "add_messages", defaultValue: [] },
      ],
      customTransformerNodes: [
        {
          id: "transformer_1",
          label: "transformInput",
          functionName: "transformInput",
          inputSchema: [
            {
              id: "in_0",
              name: "rawText",
              type: "string",
              required: true,
              isArray: false,
            } as unknown as { name: string; type: string; required?: boolean },
          ],
          returnSchema: [
            {
              id: "out_0",
              name: "cleanText",
              type: "string",
              required: true,
              isArray: false,
            } as unknown as { id: string; name: string; type: string; required: boolean },
          ],
        },
      ],
      customStateReducerRefNodes: [
        {
          id: "state_ref_1",
          label: "Mutate: messages",
          targetChannelKey: "messages",
          mode: "append",
          position: { x: 120, y: 240 },
        },
      ],
      agentDefinitions: [
        {
          id: "agent_1",
          agentId: "agent_1",
          name: "Agent 1",
          responseFormat: {
            enabled: true,
            strategy: "auto",
            schemaType: "custom" as unknown as "json_schema",
            schemaJson: "{}",
          },
          stateUpdates: [
            {
              channelKey: "messages",
              mode: "replace" as unknown as "set",
              value: "ok",
            },
          ],
        },
      ],
      graphSteps: [
        {
          id: "step_1",
          name: "Step 1",
          type: "llm_call",
          functionRef: {
            name: "fn",
            importPath: "./fn",
            signature: "() => void",
          } as unknown as { name: string; importPath?: string },
          outputSchema: [
            {
              name: "out",
              type: "string",
              required: true,
              description: "extra",
            } as unknown as { name: string; type: string; required?: boolean },
          ],
          stateUpdates: [
            {
              channelKey: "messages",
              mode: "set",
              value: "done",
              extraField: "strip_me",
            } as unknown as { channelKey: string; mode?: "set"; value?: string },
          ],
        },
      ],
    });

    const args = toSyncLangGraphStudioArgs(projectId, bundle);
    expect(args.graph?.inputChannels[0]?.type).toBe("object");
    expect(args.graph?.inputChannels[0]?.defaultValue).toBeUndefined();
    expect(args.agents[0]?.responseFormat?.schemaType).toBeUndefined();
    expect(args.agents[0]?.stateUpdates?.[0]?.mode).toBe("set");
    expect(args.steps[0]?.functionRef).toEqual({ name: "fn", importPath: "./fn" });
    expect(args.steps[0]?.outputSchema?.[0]).toEqual({ name: "out", type: "string", required: true });
    expect(args.steps[0]?.stateUpdates?.[0]).toEqual({ channelKey: "messages", value: "done", mode: "set" });

    const trResource = args.resources.find((r) => r.kind === "transformer");
    expect(trResource?.payload.kind).toBe("transformer");
    if (trResource?.payload.kind === "transformer") {
      expect(trResource.payload.transformer.inputSchema?.[0]).not.toHaveProperty("isArray");
      expect(trResource.payload.transformer.returnSchema?.[0]).not.toHaveProperty("isArray");
    }

    const mCtx = {
      db,
      auth: { getUserIdentity: async () => ({ subject: "user_1" }) },
    } as unknown as MutationCtx;
    await syncLangGraphStudioStateHandler(mCtx, args);

    expect(ensureTable("langgraph_graphs").size).toBe(1);
    expect(ensureTable("langgraph_agents").size).toBe(1);
    expect(ensureTable("canvas_backend_langgraph_steps").size).toBe(1);
    expect(ensureTable("langgraph_resources").size).toBe(2);
  });
});
