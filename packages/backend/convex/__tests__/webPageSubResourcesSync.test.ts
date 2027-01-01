import { describe, expect, it, vi } from "vitest";
import { syncWebPageSubResourcesHandler } from "../canvas/webpages";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

vi.mock("../auth_guards", () => ({
  assertActiveSubscriptionForProject: vi.fn().mockResolvedValue({
    project: {
      name: "WebPage Sync Test Project",
      organizationId: "org_1",
      createdBy: "user_1",
    },
    identity: { subject: "user_1" },
  }),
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
    cb?: (q: { eq: (field: string, value: unknown) => unknown }) => void,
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
          cb?: (q: { eq: (field: string, value: unknown) => unknown }) => void,
        ) => {
          const rows = () => applyFilter(Array.from(tbl.values()), cb);
          return {
            collect: async () => rows(),
          };
        },
      };
    },
    insert: async (table: string, doc: Record<string, unknown>) => {
      const id = `${table}_${++seq}`;
      ensureTable(table).set(id, { _id: id, _creationTime: Date.now(), ...doc });
      return id;
    },
    patch: async (id: string, patch: Record<string, unknown>) => {
      for (const tbl of tables.values()) {
        const hit = tbl.get(id);
        if (hit) {
          Object.assign(hit, patch);
          return;
        }
      }
    },
    delete: async (id: string) => {
      for (const tbl of tables.values()) {
        tbl.delete(id);
      }
    },
  };

  return { db, ensureTable };
}

describe("syncWebPageSubResourcesHandler partial updates", () => {
  it("preserves sections, actions, bindings, and hooks when syncing only realtimeConnections (and vice versa)", async () => {
    const { db, ensureTable } = createInMemoryDb();
    const ctx = { db } as unknown as MutationCtx;
    const projectId = "proj_1" as Id<"projects">;
    const nodeId = "page-1";

    // 1. Seed full section + action + binding + section hook + page event + page hook + realtime connection
    await syncWebPageSubResourcesHandler(ctx, {
      projectId,
      nodeId,
      sections: [
        {
          id: "sec-main",
          name: "Main",
          renderMode: "client",
          loadStrategy: "eager",
          actions: [{ id: "act-1", name: "handleClick", event: "click" }],
          componentBindings: [
            { id: "comp-1", name: "Send", componentType: "button" },
          ],
          localHooks: [
            { id: "hook-sec-1", name: "chatInput", hookType: "useState" },
          ],
        },
      ],
      events: [{ id: "evt-page-1", name: "onMount", event: "onMount" }],
      localHooks: [{ id: "hook-page-1", name: "pageRef", hookType: "useRef" }],
      realtimeConnections: [
        { id: "rtc-1", protocol: "SSE", eventName: "agent.response" },
      ],
    });

    // 2. Partial sync with ONLY realtimeConnections must NOT delete sections/actions/bindings/hooks/events
    await syncWebPageSubResourcesHandler(ctx, {
      projectId,
      nodeId,
      realtimeConnections: [
        { id: "rtc-1", protocol: "SSE", eventName: "agent.response" },
      ],
    });

    expect(ensureTable("canvas_webpage_sections").size).toBe(1);
    expect(ensureTable("canvas_webpage_actions").size).toBe(2);
    expect(ensureTable("canvas_webpage_component_bindings").size).toBe(1);
    expect(ensureTable("canvas_webpage_hooks").size).toBe(2);
    expect(ensureTable("canvas_webpage_realtime_connections").size).toBe(1);

    // 3. Partial sync with ONLY sections must NOT delete page events, page hooks, or realtimeConnections
    await syncWebPageSubResourcesHandler(ctx, {
      projectId,
      nodeId,
      sections: [
        {
          id: "sec-main",
          name: "Main Updated",
          renderMode: "client",
          loadStrategy: "eager",
          actions: [{ id: "act-1", name: "handleClick", event: "click" }],
          componentBindings: [
            { id: "comp-1", name: "Send", componentType: "button" },
          ],
          localHooks: [
            { id: "hook-sec-1", name: "chatInput", hookType: "useState" },
          ],
        },
      ],
    });

    expect(ensureTable("canvas_webpage_sections").size).toBe(1);
    expect(ensureTable("canvas_webpage_actions").size).toBe(2);
    expect(ensureTable("canvas_webpage_component_bindings").size).toBe(1);
    expect(ensureTable("canvas_webpage_hooks").size).toBe(2);
    expect(ensureTable("canvas_webpage_realtime_connections").size).toBe(1);
  });
});
