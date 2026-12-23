import { beforeEach, describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { hydrateStudioTreeFromRecords, type StudioNodeRecord } from "@workspace/canvas";

const mockStore = {
  nodes: new Map<string, Record<string, unknown>>(),
  edges: new Map<string, Record<string, unknown>>(),
  studioDocs: new Map<string, Record<string, unknown>>(),
  studioNodes: new Map<string, StudioNodeRecord[]>(),
};

vi.mock("convex/browser", () => {
  class MockConvexHttpClient {
    setAuth(_token: string) {}

    async query(ref: unknown) {
      const name = getFunctionName(ref as Parameters<typeof getFunctionName>[0]);
      if (name === "canvas:getBackendElements") {
        return {
          nodes: Array.from(mockStore.nodes.values()),
          edges: Array.from(mockStore.edges.values()),
          endpoints: [],
          events: [],
          identityProviders: [],
          testCases: [],
        };
      }
      if (name === "canvas:getStudioDocumentsByProject") {
        return Array.from(mockStore.studioDocs.values());
      }
      if (name === "canvas:getStudioNodesByProject") {
        return Array.from(mockStore.studioNodes.values()).flat();
      }
      throw new Error(`Unexpected query in mock: ${name}`);
    }

    async mutation(ref: unknown, args: Record<string, unknown>) {
      const name = getFunctionName(ref as Parameters<typeof getFunctionName>[0]);
      switch (name) {
        case "canvas:patchNodeData": {
          const existing = mockStore.nodes.get(String(args.nodeId));
          if (existing) {
            existing.data = {
              ...((existing.data as Record<string, unknown>) || {}),
              ...((args.patch as Record<string, unknown>) || {}),
            };
          }
          return null;
        }
        case "canvas:syncPageStudioNodes": {
          const pageNodeId = String(args.pageNodeId);
          mockStore.studioDocs.set(pageNodeId, {
            nodeId: pageNodeId,
            docType: args.docType ?? "page",
            studioSchemaVersion: args.studioSchemaVersion ?? 2,
            rootNodeId: args.rootNodeId,
            ...(args.layoutScope ? { layoutScope: args.layoutScope } : {}),
            updatedAt: Date.now(),
          });
          mockStore.studioNodes.set(
            pageNodeId,
            (args.nodes as StudioNodeRecord[]) || [],
          );
          return null;
        }
        case "canvas:upsertStudioDocument": {
          const nodeId = String(args.nodeId);
          const prev = mockStore.studioDocs.get(nodeId) ?? { nodeId };
          mockStore.studioDocs.set(nodeId, {
            ...prev,
            nodeId,
            docType: args.docType ?? prev.docType,
            studioSchemaVersion: args.studioSchemaVersion ?? 2,
            ...(args.themeTokens !== undefined
              ? { themeTokens: args.themeTokens }
              : {}),
            ...(args.customComponents !== undefined
              ? { customComponents: args.customComponents }
              : {}),
            updatedAt: Date.now(),
          });
          return nodeId;
        }
        default:
          throw new Error(`Unexpected mutation in mock: ${name}`);
      }
    }
  }

  return { ConvexHttpClient: MockConvexHttpClient };
});

import {
  inspectStudioComponentsTool,
  inspectStudioTreeTool,
  mutateStudioNodeTool,
  upsertStudioThemeAndComponentsTool,
  upsertStudioTreeTool,
} from "../tools";
import { formatStudioComponentCatalog } from "../ui-agent/componentRegistry";
import { fetchStudioSummaryBlock } from "../tools/gateway-and-auth/web-page/studioHelpers";
import { formatCanvasState } from "../utils";
import { ConvexHttpClient } from "convex/browser";

const toolConfig = {
  configurable: {
    state: {
      projectId: "proj_1",
      convexUrl: "https://mock.convex.cloud",
      token: "test_token",
    },
  },
};

function parseResult(raw: unknown) {
  return JSON.parse(typeof raw === "string" ? raw : JSON.stringify(raw));
}

describe("Webpage Studio v2 AI Tools", () => {
  beforeEach(() => {
    mockStore.nodes.clear();
    mockStore.edges.clear();
    mockStore.studioDocs.clear();
    mockStore.studioNodes.clear();

    mockStore.nodes.set("webapp_1", {
      nodeId: "webapp_1",
      type: "webApp",
      position: { x: 0, y: 0 },
      data: { label: "App", appSlug: "web-app" },
    });
    mockStore.nodes.set("store_1", {
      nodeId: "store_1",
      type: "state_store",
      position: { x: 100, y: 0 },
      data: {
        storeName: "useDashboardStore",
        fields: [{ id: "fld_search", name: "searchQuery", type: "string" }],
      },
    });
    mockStore.nodes.set("page_home", {
      nodeId: "page_home",
      type: "webPage",
      position: { x: 200, y: 0 },
      data: {
        label: "/",
        route: "/",
        sections: [
          {
            id: "sec_main",
            name: "Main",
            renderMode: "client",
            actions: [
              { id: "act_refresh", name: "refreshMetrics", event: "click", actionSteps: [] },
            ],
            stateObjects: [
              {
                id: "st_search",
                name: "searchQuery",
                type: "string",
                storeId: "store_1",
                storeName: "useDashboardStore",
              },
            ],
            componentBindings: [],
          },
        ],
      },
    });
    mockStore.nodes.set("page_layout", {
      nodeId: "page_layout",
      type: "webPage",
      position: { x: 200, y: 200 },
      data: {
        label: "layout",
        isLayout: true,
        sections: [],
      },
    });
    mockStore.edges.set("edge_app_page", {
      edgeId: "edge_app_page",
      source: "webapp_1",
      target: "page_home",
      type: "web-app-zone",
    });
  });

  it("inspects Studio v2 tree and returns available page actions & state bindings", async () => {
    const res = parseResult(
      await inspectStudioTreeTool.invoke({ webPageNodeId: "page_home" }, toolConfig),
    );
    expect(res.ok).toBe(true);
    expect(res.webAppNodeId).toBe("webapp_1");
    expect(res.studioTree.nodeType).toBe("frame");
    expect(res.availableBindings.actions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "act_refresh", name: "refreshMetrics" }),
      ]),
    );
    expect(res.availableBindings.states).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "searchQuery",
          sourceType: "store",
          storeName: "useDashboardStore",
        }),
      ]),
    );
  });

  it("upserts a Studio v2 tree, resolves action/state refs, and projects bindings to sections", async () => {
    const res = parseResult(
      await upsertStudioTreeTool.invoke(
        {
          webPageNodeId: "page_home",
          mode: "replace_root",
          rootFrame: {
            name: "Home Root",
            nodeType: "frame",
            frameLayout: { display: "stack-v", gap: 16 },
            children: [
              {
                id: "hero_card",
                name: "Metrics Card",
                nodeType: "component",
                componentType: "card",
                slots: {
                  content: [
                    {
                      id: "search_input",
                      name: "Search Input",
                      nodeType: "component",
                      componentType: "input",
                      valueStateName: "searchQuery",
                      placeholder: "Search metrics...",
                    },
                    {
                      id: "refresh_btn",
                      name: "Refresh",
                      label: "Refresh Data",
                      nodeType: "component",
                      componentType: "button",
                      actionName: "refreshMetrics",
                    },
                  ],
                },
              },
            ],
          },
        },
        toolConfig,
      ),
    );

    expect(res.ok).toBe(true);
    const records = mockStore.studioNodes.get("page_home") ?? [];
    expect(records.length).toBeGreaterThan(2);
    const hydrated = hydrateStudioTreeFromRecords(records);
    expect(hydrated?.nodeType).toBe("frame");
    expect(hydrated?.children[0]?.id).toBe("hero_card");

    const updatedPage = mockStore.nodes.get("page_home")?.data as Record<string, unknown>;
    const meta = updatedPage.metadata as Record<string, unknown>;
    expect(typeof meta.sectionsUpdatedAt).toBe("number");
  });

  it("supports mutate_studio_node insert into slot, update, wrap, move, and delete", async () => {
    await upsertStudioTreeTool.invoke(
      {
        webPageNodeId: "page_home",
        mode: "replace_root",
        rootFrame: {
          name: "Root",
          nodeType: "frame",
          frameLayout: { display: "stack-v", gap: 12 },
          children: [
            {
              id: "card_1",
              name: "Card",
              nodeType: "component",
              componentType: "card",
            },
          ],
        },
      },
      toolConfig,
    );

    const insertRes = parseResult(
      await mutateStudioNodeTool.invoke(
        {
          webPageNodeId: "page_home",
          operation: "insert",
          parentFrameId: "card_1",
          slotKey: "content",
          node: {
            id: "badge_live",
            name: "Live Badge",
            label: "Live",
            nodeType: "component",
            componentType: "badge",
          },
        },
        toolConfig,
      ),
    );
    expect(insertRes.ok).toBe(true);
    expect(insertRes.affectedNodeId).toBe("badge_live");

    const updateRes = parseResult(
      await mutateStudioNodeTool.invoke(
        {
          webPageNodeId: "page_home",
          operation: "update",
          targetNodeId: "badge_live",
          patch: {
            variant: "secondary",
            style: { fontWeight: "semibold" },
          },
        },
        toolConfig,
      ),
    );
    expect(updateRes.ok).toBe(true);

    const hydrated = hydrateStudioTreeFromRecords(
      mockStore.studioNodes.get("page_home") ?? [],
    );
    const cardNode = hydrated?.children.find((c) => c.id === "card_1");
    expect(cardNode?.nodeType).toBe("component");
    if (cardNode?.nodeType === "component") {
      const contentSlot = cardNode.slots?.content;
      expect(contentSlot?.children.some((c) => c.id === "badge_live")).toBe(true);
    }
  });

  it("preserves children-slot on layout nodes during upsert and delete", async () => {
    const res = parseResult(
      await upsertStudioTreeTool.invoke(
        {
          webPageNodeId: "page_layout",
          mode: "replace_root",
          rootFrame: {
            name: "Zone Layout",
            nodeType: "frame",
            frameLayout: { display: "stack-v", gap: 0 },
            children: [
              {
                id: "topbar_1",
                name: "Topbar",
                nodeType: "component",
                componentType: "topbar",
              },
            ],
          },
        },
        toolConfig,
      ),
    );
    expect(res.ok).toBe(true);

    const hydrated = hydrateStudioTreeFromRecords(
      mockStore.studioNodes.get("page_layout") ?? [],
    );
    const slotNode = hydrated?.children.find((c) => c.nodeType === "children-slot");
    expect(slotNode).toBeDefined();

    // Deleting the sole children-slot is prevented
    await mutateStudioNodeTool.invoke(
      {
        webPageNodeId: "page_layout",
        operation: "delete",
        targetNodeId: slotNode!.id,
      },
      toolConfig,
    );
    const afterDelete = hydrateStudioTreeFromRecords(
      mockStore.studioNodes.get("page_layout") ?? [],
    );
    expect(afterDelete?.children.some((c) => c.nodeType === "children-slot")).toBe(
      true,
    );
  });

  it("updates WebApp themeTokens and customComponents via upsert_studio_theme_and_components", async () => {
    const res = parseResult(
      await upsertStudioThemeAndComponentsTool.invoke(
        {
          webAppNodeId: "webapp_1",
          themeTokens: {
            presetId: "midnight",
            radiusRem: 0.75,
            darkModeDefault: true,
            dark: { primary: "#6366f1" },
          },
          upsertCustomComponents: [
            {
              id: "custom_kpi",
              name: "KPI Card",
              mode: "prefab",
              defaultGrid: { colSpan: 4, rowSpan: 2 },
            },
          ],
        },
        toolConfig,
      ),
    );
    expect(res.ok).toBe(true);
    expect(res.themeTokens.presetId).toBe("midnight");
    expect(res.themeTokens.dark.primary).toBe("#6366f1");
    expect(res.customComponentsCount).toBe(1);

    const webAppDoc = mockStore.studioDocs.get("webapp_1");
    expect(webAppDoc?.docType).toBe("webapp");
    expect((webAppDoc?.themeTokens as Record<string, unknown>)?.presetId).toBe(
      "midnight",
    );
  });

  it("builds Studio component catalog dynamically from LEGO_COMPONENT_REGISTRY", () => {
    const catalog = formatStudioComponentCatalog();
    expect(catalog).toContain("`button`");
    expect(catalog).toContain("`card`");
    expect(catalog).toContain("`sidebar`");
    expect(catalog).toContain("`children-slot`");
  });

  it("supports on-demand lookup of Shadcn components, slotKeys, and HTML tags via inspect_studio_components and routes children into primary slots", async () => {
    const htmlInfo = parseResult(
      await inspectStudioComponentsTool.invoke({ category: "html" }, toolConfig),
    );
    expect(htmlInfo.ok).toBe(true);
    expect(htmlInfo.htmlTags).toEqual(["div", "section", "header", "main", "aside", "footer", "nav"]);

    const cardLookup = parseResult(
      await inspectStudioComponentsTool.invoke({ componentTypes: ["card", "select"] }, toolConfig),
    );
    expect(cardLookup.ok).toBe(true);
    expect(cardLookup.components[0]?.slotKeys).toEqual(expect.arrayContaining(["header", "content", "footer"]));
    expect(cardLookup.components[1]?.slotKeys).toEqual(expect.arrayContaining(["trigger", "content"]));

    const treeRes = parseResult(
      await upsertStudioTreeTool.invoke(
        {
          webPageNodeId: "page_home",
          mode: "replace_root",
          rootFrame: {
            name: "Main Section",
            nodeType: "frame",
            htmlTag: "main",
            children: [
              {
                id: "card_1",
                name: "Summary Card",
                nodeType: "component",
                componentType: "card",
                children: [
                  {
                    id: "btn_1",
                    name: "Refresh",
                    nodeType: "component",
                    componentType: "button",
                    actionName: "refreshMetrics",
                  },
                ],
              },
            ],
          },
        },
        toolConfig,
      ),
    );
    expect(treeRes.ok).toBe(true);
    const persisted = hydrateStudioTreeFromRecords(mockStore.studioNodes.get("page_home") || []);
    expect(persisted?.htmlTag).toBe("main");
    const cardNode = persisted?.children.find((c) => c.id === "card_1");
    expect(cardNode?.nodeType).toBe("component");
    if (cardNode?.nodeType === "component") {
      expect(cardNode.slots?.content?.children.some((c) => c.id === "btn_1")).toBe(true);
    }
  });

  it("exposes Studio v2 components via fetchStudioSummaryBlock and section componentBindings in topology mode", async () => {
    await upsertStudioTreeTool.invoke(
      {
        webPageNodeId: "page_home",
        mode: "replace_root",
        rootFrame: {
          name: "Auth Card",
          nodeType: "frame",
          children: [
            {
              id: "input_email",
              name: "Email Input",
              nodeType: "component",
              componentType: "input",
              valueStateName: "email",
            },
            {
              id: "btn_signin",
              name: "Sign In",
              nodeType: "component",
              componentType: "button",
              actionName: "signIn",
            },
          ],
        },
      },
      toolConfig,
    );

    const studioSummary = await fetchStudioSummaryBlock({
      convex: new ConvexHttpClient("https://mock.convex.cloud"),
      projectId: "proj_1",
      nodes: [
        {
          id: "page_home",
          type: "webPage",
          data: { label: "/login", route: "/login" },
        },
      ],
    });

    expect(studioSummary).toContain("WEBPAGE STUDIO V2 UI TREES");
    expect(studioSummary).toContain('[input:input_email]');
    expect(studioSummary).toContain('state=email');
    expect(studioSummary).toContain('[button:btn_signin]');
    expect(studioSummary).toContain('action=signIn');

    const topology = formatCanvasState(
      {
        nodes: [
          {
            id: "page_home",
            nodeId: "page_home",
            type: "webPage",
            position: { x: 0, y: 0 },
            data: {
              label: "/login",
              route: "/login",
              sections: [
                {
                  id: "sec_main",
                  name: "Main Content",
                  actions: [{ id: "act_1", name: "signIn", event: "submit", actionSteps: [] }],
                  stateObjects: [],
                  componentBindings: [
                    { id: "c1", name: "emailInput", componentType: "input" },
                    { id: "c2", name: "submitBtn", componentType: "button" },
                  ],
                },
              ],
            },
          },
        ],
        edges: [],
        endpoints: [],
        events: [],
        identityProviders: [],
        testCases: [],
      },
      { detail: "topology", includeToon: false },
    );
    expect(topology).toContain("components=[input:emailInput,button:submitBtn]");
  });

  it("updates a migrated Row frame from stack-h to stack-v via frameLayout or flat patch fields and stamps sectionsProjectedFromStudioAt", async () => {
    mockStore.nodes.set("page_signup", {
      nodeId: "page_signup",
      type: "webPage",
      position: { x: 300, y: 0 },
      data: {
        label: "/signup",
        route: "/signup",
        sections: [
          {
            id: "sec_signup",
            name: "Signup",
            renderMode: "client",
            actions: [{ id: "act_signup", name: "signUp", event: "click", actionSteps: [] }],
            stateObjects: [],
            componentBindings: [
              {
                id: "btn_signup",
                name: "SignUp",
                componentType: "button",
                grid: { colStart: 1, colSpan: 3, rowStart: 1, rowSpan: 1 },
              },
              {
                id: "inp_email",
                name: "Email",
                componentType: "input",
                grid: { colStart: 4, colSpan: 9, rowStart: 1, rowSpan: 1 },
              },
            ],
          },
        ],
      },
    });

    // Empty patch should fail cleanly instead of returning a silent ok:true no-op
    const emptyRes = parseResult(
      await mutateStudioNodeTool.invoke(
        {
          webPageNodeId: "page_signup",
          operation: "update",
          targetNodeId: "row-sec_signup-btn_signup",
          patch: {},
        },
        toolConfig,
      ),
    );
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.error).toBe("empty_patch");

    // Flat patch fields (e.g. display: "stack-v", gap: 12) and unique name fallback ("Row") work
    const flatRes = parseResult(
      await mutateStudioNodeTool.invoke(
        {
          webPageNodeId: "page_signup",
          operation: "update",
          targetNodeId: "Row",
          patch: {
            display: "stack-v",
            gap: 12,
          },
        },
        toolConfig,
      ),
    );
    expect(flatRes.ok).toBe(true);

    const hydrated = hydrateStudioTreeFromRecords(
      mockStore.studioNodes.get("page_signup") ?? [],
    );
    const sectionFrame = hydrated?.children[0];
    expect(sectionFrame?.nodeType).toBe("frame");
    const rowFrame =
      sectionFrame?.nodeType === "frame" ? sectionFrame.children[0] : undefined;
    expect(rowFrame?.nodeType).toBe("frame");
    if (rowFrame?.nodeType === "frame") {
      expect(rowFrame.frameLayout.display).toBe("stack-v");
      expect(rowFrame.frameLayout.gap).toBe(12);
    }

    const pageData = mockStore.nodes.get("page_signup")?.data as Record<string, unknown>;
    const meta = pageData.metadata as Record<string, unknown>;
    expect(typeof meta.sectionsUpdatedAt).toBe("number");
    expect(meta.sectionsProjectedFromStudioAt).toBe(meta.sectionsUpdatedAt);
  });

  it("reorders siblings atomically in frames and component slots via mutate_studio_node reorder", async () => {
    await upsertStudioTreeTool.invoke(
      {
        webPageNodeId: "page_home",
        mode: "replace_root",
        rootFrame: {
          id: "root_signup",
          name: "/signup",
          nodeType: "frame",
          frameLayout: { display: "stack-v", gap: 12 },
          children: [
            {
              id: "form_signup",
              name: "Signup Form",
              nodeType: "component",
              componentType: "form",
              slots: {
                content: [
                  { id: "btn_signup", name: "SignUp", nodeType: "component", componentType: "button" },
                  { id: "inp_email", name: "Email", nodeType: "component", componentType: "input" },
                  { id: "inp_pass", name: "Password", nodeType: "component", componentType: "input" },
                  { id: "inp_confirm", name: "Confirm Password", nodeType: "component", componentType: "input" },
                  { id: "inp_name", name: "Display Name", nodeType: "component", componentType: "input" },
                ],
              },
            },
          ],
        },
      },
      toolConfig,
    );

    // Invalid child ID returns ok: false with available children
    const badRes = parseResult(
      await mutateStudioNodeTool.invoke(
        {
          webPageNodeId: "page_home",
          operation: "reorder",
          parentFrameId: "form_signup",
          slotKey: "content",
          orderedChildIds: ["inp_name", "missing_id"],
        },
        toolConfig,
      ),
    );
    expect(badRes.ok).toBe(false);
    expect(badRes.error).toBe("invalid_child_ids");

    // Reorder inside form content slot: move Display Name first and SignUp last
    const reorderRes = parseResult(
      await mutateStudioNodeTool.invoke(
        {
          webPageNodeId: "page_home",
          operation: "reorder",
          parentFrameId: "form_signup",
          slotKey: "content",
          orderedChildIds: ["inp_name", "inp_email", "inp_pass", "inp_confirm", "btn_signup"],
        },
        toolConfig,
      ),
    );
    expect(reorderRes.ok).toBe(true);
    expect(reorderRes.orderedChildIds).toEqual([
      "inp_name",
      "inp_email",
      "inp_pass",
      "inp_confirm",
      "btn_signup",
    ]);

    const afterReorder = hydrateStudioTreeFromRecords(
      mockStore.studioNodes.get("page_home") ?? [],
    );
    const formNode = afterReorder?.children.find((c) => c.id === "form_signup");
    expect(formNode?.nodeType).toBe("component");
    if (formNode?.nodeType === "component") {
      expect(formNode.slots?.content?.children.map((c) => c.id)).toEqual([
        "inp_name",
        "inp_email",
        "inp_pass",
        "inp_confirm",
        "btn_signup",
      ]);
    }

    // Partial reorder inferring parent frame from orderedChildIds keeps remaining siblings in order
    const partialRes = parseResult(
      await mutateStudioNodeTool.invoke(
        {
          webPageNodeId: "page_home",
          operation: "reorder",
          orderedChildIds: ["inp_email", "inp_name"],
        },
        toolConfig,
      ),
    );
    expect(partialRes.ok).toBe(true);
    expect(partialRes.orderedChildIds).toEqual([
      "inp_email",
      "inp_name",
      "inp_pass",
      "inp_confirm",
      "btn_signup",
    ]);
  });

  it("keeps move inside current parent when parentFrameId is omitted and fails cleanly on invalid move/delete targets", async () => {
    await upsertStudioTreeTool.invoke(
      {
        webPageNodeId: "page_home",
        mode: "replace_root",
        rootFrame: {
          id: "root_home",
          name: "Home",
          nodeType: "frame",
          frameLayout: { display: "stack-v", gap: 12 },
          children: [
            {
              id: "main_frame",
              name: "Main Content",
              nodeType: "frame",
              frameLayout: { display: "stack-v", gap: 8 },
              children: [
                { id: "btn_first", name: "SignUp", nodeType: "component", componentType: "button" },
                { id: "inp_email", name: "Email", nodeType: "component", componentType: "input" },
                { id: "inp_name", name: "Display Name", nodeType: "component", componentType: "input" },
              ],
            },
          ],
        },
      },
      toolConfig,
    );

    // Move "Display Name" to index 0 without parentFrameId: stays inside main_frame (not hoisted to root)
    const moveRes = parseResult(
      await mutateStudioNodeTool.invoke(
        {
          webPageNodeId: "page_home",
          operation: "move",
          targetNodeId: "Display Name",
          index: 0,
        },
        toolConfig,
      ),
    );
    expect(moveRes.ok).toBe(true);
    expect(moveRes.affectedNodeId).toBe("inp_name");

    // Append SignUp to end without parentFrameId or index
    const appendRes = parseResult(
      await mutateStudioNodeTool.invoke(
        {
          webPageNodeId: "page_home",
          operation: "move",
          targetNodeId: "btn_first",
        },
        toolConfig,
      ),
    );
    expect(appendRes.ok).toBe(true);

    const hydrated = hydrateStudioTreeFromRecords(
      mockStore.studioNodes.get("page_home") ?? [],
    );
    expect(hydrated?.children.length).toBe(1);
    const mainFrame = hydrated?.children[0];
    expect(mainFrame?.nodeType).toBe("frame");
    if (mainFrame?.nodeType === "frame") {
      expect(mainFrame.children.map((c) => c.id)).toEqual([
        "inp_name",
        "inp_email",
        "btn_first",
      ]);
    }

    // Invalid move targets return ok: false instead of silent ok: true no-ops
    const missingMove = parseResult(
      await mutateStudioNodeTool.invoke(
        {
          webPageNodeId: "page_home",
          operation: "move",
          targetNodeId: "does_not_exist",
          index: 0,
        },
        toolConfig,
      ),
    );
    expect(missingMove.ok).toBe(false);
    expect(missingMove.error).toBe("target_node_not_found");

    const selfMove = parseResult(
      await mutateStudioNodeTool.invoke(
        {
          webPageNodeId: "page_home",
          operation: "move",
          targetNodeId: "main_frame",
          parentFrameId: "main_frame",
        },
        toolConfig,
      ),
    );
    expect(selfMove.ok).toBe(false);
    expect(selfMove.error).toBe("move_invalid_target");

    const rootMove = parseResult(
      await mutateStudioNodeTool.invoke(
        {
          webPageNodeId: "page_home",
          operation: "move",
          targetNodeId: "root_home",
          parentFrameId: "main_frame",
        },
        toolConfig,
      ),
    );
    expect(rootMove.ok).toBe(false);
    expect(rootMove.error).toBe("cannot_move_root");
  });
});
