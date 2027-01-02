import { getFunctionName } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@workspace/backend/_generated/api";

type SliceState = {
  sections: Array<Record<string, unknown>>;
  actions: Array<Record<string, unknown>>;
  componentBindings: Array<Record<string, unknown>>;
  hooks: Array<Record<string, unknown>>;
  realtimeConnections: Array<Record<string, unknown>>;
};

const mockState: {
  nodes: Map<string, { nodeId: string; type: string; position: { x: number; y: number }; data: Record<string, unknown> }>;
  edges: Map<string, Record<string, unknown>>;
  slices: Map<string, SliceState>;
  removedCalls: Array<{ fn: string; args: Record<string, unknown> }>;
} = {
  nodes: new Map(),
  edges: new Map(),
  slices: new Map(),
  removedCalls: [],
};

function getOrInitSlices(nodeId: string): SliceState {
  let entry = mockState.slices.get(nodeId);
  if (!entry) {
    entry = {
      sections: [],
      actions: [],
      componentBindings: [],
      hooks: [],
      realtimeConnections: [],
    };
    mockState.slices.set(nodeId, entry);
  }
  return entry;
}

vi.mock("convex/browser", () => {
  class MockConvexHttpClient {
    setAuth(_token: string) {}

    async query(ref: unknown, args: Record<string, unknown> = {}) {
      const name = getFunctionName(ref as Parameters<typeof getFunctionName>[0]);
      if (name === getFunctionName(api.canvas.getBackendElements)) {
        // Mirror production Convex behavior: getBackendElements does NOT inline normalized WebPage slices.
        return {
          nodes: Array.from(mockState.nodes.values()).map((n) => ({
            ...n,
            data:
              n.type === "webPage"
                ? (() => {
                    const { sections: _s, localHooks: _lh, realtimeConnections: _rt, ...shell } = n.data;
                    return shell;
                  })()
                : n.data,
          })),
          edges: Array.from(mockState.edges.values()),
          endpoints: [],
          events: [],
          identityProviders: [],
          testCases: [],
        };
      }
      if (name === getFunctionName(api.canvas.webpages.getWebPageDetails)) {
        const slices = getOrInitSlices(String(args.nodeId));
        return {
          sections: slices.sections,
          actions: slices.actions,
          componentBindings: slices.componentBindings,
          hooks: slices.hooks,
          realtimeConnections: slices.realtimeConnections,
        };
      }
      if (
        name === getFunctionName(api.canvas.getStudioDocumentsByProject) ||
        name === getFunctionName(api.canvas.getStudioNodesByProject)
      ) {
        return [];
      }
      throw new Error(`Unexpected query in mock: ${name}`);
    }

    async mutation(ref: unknown, args: Record<string, unknown>) {
      const name = getFunctionName(ref as Parameters<typeof getFunctionName>[0]);
      if (name === getFunctionName(api.canvas.patchNodeData)) {
        const existing = mockState.nodes.get(String(args.nodeId));
        if (existing && args.patch && typeof args.patch === "object") {
          existing.data = { ...existing.data, ...(args.patch as Record<string, unknown>) };
        }
        return null;
      }
      if (name === getFunctionName(api.canvas.upsertBackendNode)) {
        const nodeId = String(args.nodeId);
        mockState.nodes.set(nodeId, {
          nodeId,
          type: String(args.type),
          position: (args.position as { x: number; y: number }) ?? { x: 0, y: 0 },
          data: { ...(args.data as Record<string, unknown>) },
        });
        return null;
      }
      if (name === getFunctionName(api.canvas.upsertWebPageSection)) {
        const slices = getOrInitSlices(String(args.nodeId));
        const { projectId: _pid, ...fields } = args;
        const idx = slices.sections.findIndex((s) => s.sectionId === fields.sectionId);
        if (idx >= 0) slices.sections[idx] = { ...slices.sections[idx], ...fields };
        else slices.sections.push(fields);
        return null;
      }
      if (name === getFunctionName(api.canvas.upsertWebPageAction)) {
        const slices = getOrInitSlices(String(args.nodeId));
        const row = {
          nodeId: args.nodeId,
          sectionId: args.sectionId,
          actionId: args.actionId,
          data: args.data,
        };
        const idx = slices.actions.findIndex((a) => a.actionId === args.actionId);
        if (idx >= 0) slices.actions[idx] = row;
        else slices.actions.push(row);
        return null;
      }
      if (name === getFunctionName(api.canvas.upsertWebPageComponentBinding)) {
        const slices = getOrInitSlices(String(args.nodeId));
        const row = {
          nodeId: args.nodeId,
          sectionId: args.sectionId,
          bindingId: args.bindingId,
          order: args.order,
          data: args.data,
        };
        const idx = slices.componentBindings.findIndex((b) => b.bindingId === args.bindingId);
        if (idx >= 0) slices.componentBindings[idx] = row;
        else slices.componentBindings.push(row);
        return null;
      }
      if (name === getFunctionName(api.canvas.upsertWebPageHook)) {
        const slices = getOrInitSlices(String(args.nodeId));
        const row = {
          nodeId: args.nodeId,
          sectionId: args.sectionId,
          hookId: args.hookId,
          scope: args.scope,
          data: args.data,
        };
        const idx = slices.hooks.findIndex((h) => h.hookId === args.hookId);
        if (idx >= 0) slices.hooks[idx] = row;
        else slices.hooks.push(row);
        return null;
      }
      if (name === getFunctionName(api.canvas.removeWebPageSection)) {
        mockState.removedCalls.push({ fn: name, args });
        const slices = getOrInitSlices(String(args.nodeId));
        slices.sections = slices.sections.filter((s) => s.sectionId !== args.sectionId);
        return null;
      }
      if (name === getFunctionName(api.canvas.removeWebPageAction)) {
        mockState.removedCalls.push({ fn: name, args });
        const slices = getOrInitSlices(String(args.nodeId));
        slices.actions = slices.actions.filter((a) => a.actionId !== args.actionId);
        return null;
      }
      if (name === getFunctionName(api.canvas.removeWebPageComponentBinding)) {
        mockState.removedCalls.push({ fn: name, args });
        const slices = getOrInitSlices(String(args.nodeId));
        slices.componentBindings = slices.componentBindings.filter((b) => b.bindingId !== args.bindingId);
        return null;
      }
      if (name === getFunctionName(api.canvas.removeWebPageHook)) {
        mockState.removedCalls.push({ fn: name, args });
        const slices = getOrInitSlices(String(args.nodeId));
        slices.hooks = slices.hooks.filter((h) => h.hookId !== args.hookId);
        return null;
      }
      if (
        name === getFunctionName(api.canvas.syncPageStudioNodes) ||
        name === getFunctionName(api.canvas.upsertStudioDocument)
      ) {
        return null;
      }
      if (name === getFunctionName(api.canvas.syncWebPageSubResources)) {
        const slices = getOrInitSlices(String(args.nodeId));
        if (Array.isArray(args.realtimeConnections)) {
          slices.realtimeConnections = args.realtimeConnections.map((rt: Record<string, unknown>) => ({
            nodeId: args.nodeId,
            connectionId: rt.id,
            data: rt,
          }));
        }
        return null;
      }
      throw new Error(`Unexpected mutation in mock: ${name}`);
    }
  }
  return { ConvexHttpClient: MockConvexHttpClient };
});

import {
  configureWebPageRealtimeAndCleanupTool,
  upsertWebPageActionTool,
  upsertWebPageHookTool,
} from "../tools";

const RUN_CONFIG = {
  configurable: {
    state: {
      projectId: "proj_hydration_test",
      convexUrl: "https://mock.convex.cloud",
      token: "tok_test",
    },
  },
};

describe("WebPage MCP write tools slice hydration", () => {
  beforeEach(() => {
    mockState.nodes.clear();
    mockState.edges.clear();
    mockState.slices.clear();
    mockState.removedCalls = [];

    mockState.nodes.set("page-1", {
      nodeId: "page-1",
      type: "webPage",
      position: { x: 200, y: 0 },
      data: {
        label: "/",
        route: "/",
        zoneId: "public",
      },
    });

    mockState.slices.set("page-1", {
      sections: [
        {
          nodeId: "page-1",
          sectionId: "sec-main",
          name: "Main Content",
          order: 0,
          renderMode: "client",
          stateObjects: [
            {
              id: "st-messages",
              name: "messages",
              type: "string[]",
              isArray: true,
              source: "local",
            },
          ],
        },
      ],
      actions: [
        {
          nodeId: "page-1",
          sectionId: "sec-main",
          actionId: "act-reset",
          data: {
            id: "act-reset",
            name: "handleReset",
            event: "click",
            actionSteps: [],
          },
        },
      ],
      componentBindings: [
        {
          nodeId: "page-1",
          sectionId: "sec-main",
          bindingId: "cmp-prompt",
          order: 0,
          data: {
            id: "cmp-prompt",
            component: "input",
            name: "PromptInput",
            label: "PromptInput",
          },
        },
      ],
      hooks: [
        {
          nodeId: "page-1",
          sectionId: "sec-main",
          hookId: "hook-chat",
          scope: "section",
          data: {
            id: "hook-chat",
            name: "chatInput",
            scope: "section",
            hookType: "useState",
            valueType: "string",
            initialValue: '""',
          },
        },
        {
          nodeId: "page-1",
          hookId: "hook-ready",
          scope: "page",
          data: {
            id: "hook-ready",
            name: "isReady",
            scope: "page",
            hookType: "useState",
            valueType: "boolean",
            initialValue: "true",
          },
        },
      ],
      realtimeConnections: [
        {
          nodeId: "page-1",
          connectionId: "rt-agent",
          data: {
            id: "rt-agent",
            protocol: "SSE",
            eventName: "agentResponse",
            streamUrl: "/api/chat/stream",
          },
        },
      ],
    });
  });

  it("upsert_web_page_action preserves existing sections, hooks, componentBindings, and sibling actions when getBackendElements omits slices", async () => {
    const raw = await upsertWebPageActionTool.invoke(
      {
        webPageNodeId: "page-1",
        sectionId: "sec-main",
        name: "handleChatSubmit",
        event: "submit",
        preventDefault: true,
        actionSteps: [
          {
            order: 1,
            type: "hook_call",
            hookName: "chatInput",
            hookCallMode: "setter",
          },
        ],
      },
      RUN_CONFIG,
    );

    const parsed = JSON.parse(String(raw)) as { ok: boolean; actionId?: string };
    expect(parsed.ok).toBe(true);
    expect(mockState.removedCalls).toEqual([]);

    const slices = getOrInitSlices("page-1");
    expect(slices.sections.map((s) => s.sectionId)).toEqual(["sec-main"]);
    expect(slices.sections[0]?.stateObjects).toHaveLength(1);
    expect(slices.componentBindings.map((b) => b.bindingId)).toEqual(["cmp-prompt"]);
    expect(slices.hooks.map((h) => h.hookId)).toEqual(["hook-chat", "hook-ready"]);
    expect(slices.actions.map((a) => (a.data as { name?: string }).name)).toEqual([
      "handleReset",
      "handleChatSubmit",
    ]);

    const nodeSections = mockState.nodes.get("page-1")?.data.sections as Array<{
      id: string;
      actions: Array<{ name: string }>;
      componentBindings: Array<{ id: string }>;
      localHooks: Array<{ id: string }>;
      stateObjects: Array<{ id: string }>;
    }>;
    expect(nodeSections).toHaveLength(1);
    expect(nodeSections[0]?.actions.map((a) => a.name)).toEqual([
      "handleReset",
      "handleChatSubmit",
    ]);
    expect(nodeSections[0]?.componentBindings.map((b) => b.id)).toEqual(["cmp-prompt"]);
    expect(nodeSections[0]?.localHooks.map((h) => h.id)).toEqual(["hook-chat"]);
    expect(nodeSections[0]?.stateObjects.map((s) => s.id)).toEqual(["st-messages"]);
  });

  it("upsert_web_page_hook preserves existing section and page hooks without wiping sibling slices", async () => {
    const secHookRes = JSON.parse(
      String(
        await upsertWebPageHookTool.invoke(
          {
            webPageNodeId: "page-1",
            scope: "section",
            sectionId: "sec-main",
            name: "draftMode",
            hookType: "useState",
            valueType: "boolean",
            initialValue: "false",
          },
          RUN_CONFIG,
        ),
      ),
    ) as { ok: boolean };
    expect(secHookRes.ok).toBe(true);

    const pageHookRes = JSON.parse(
      String(
        await upsertWebPageHookTool.invoke(
          {
            webPageNodeId: "page-1",
            scope: "page",
            name: "activeTab",
            hookType: "useState",
            valueType: "string",
            initialValue: '"chat"',
          },
          RUN_CONFIG,
        ),
      ),
    ) as { ok: boolean };
    expect(pageHookRes.ok).toBe(true);
    expect(mockState.removedCalls).toEqual([]);

    const slices = getOrInitSlices("page-1");
    expect(slices.actions.map((a) => a.actionId)).toEqual(["act-reset"]);
    expect(slices.componentBindings.map((b) => b.bindingId)).toEqual(["cmp-prompt"]);
    expect(slices.hooks.map((h) => (h.data as { name?: string }).name)).toEqual([
      "chatInput",
      "isReady",
      "draftMode",
      "activeTab",
    ]);
    const pageLocalHooks = mockState.nodes.get("page-1")?.data.localHooks as Array<{ name: string }>;
    expect(pageLocalHooks.map((h) => h.name)).toEqual(["isReady", "activeTab"]);
  });

  it("configure_web_page_realtime_and_cleanup preserves existing realtimeConnections", async () => {
    const res = JSON.parse(
      String(
        await configureWebPageRealtimeAndCleanupTool.invoke(
          {
            webPageNodeId: "page-1",
            realtimeConnections: [
              {
                protocol: "POLLING",
                eventName: "statusCheck",
                pollingIntervalMs: 5000,
              },
            ],
          },
          RUN_CONFIG,
        ),
      ),
    ) as { ok: boolean; realtimeConnections?: Array<{ id: string; eventName?: string }> };

    expect(res.ok).toBe(true);
    expect(res.realtimeConnections?.map((r) => r.eventName)).toEqual([
      "agentResponse",
      "statusCheck",
    ]);
    const rt = mockState.nodes.get("page-1")?.data.realtimeConnections as Array<{ id: string; eventName?: string }>;
    expect(rt?.map((r) => r.eventName)).toEqual(["agentResponse", "statusCheck"]);
    expect(getOrInitSlices("page-1").realtimeConnections).toHaveLength(2);
  });
});
