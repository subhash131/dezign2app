import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  buildBrowserStorageData,
  buildHookData,
  buildHookRefData,
  buildStateStoreData,
  generateCanvasId,
  getBrowserStorageKeyInHandle,
  getBrowserStorageKeyOutHandle,
  getSectionStateInHandle,
  getStateStoreFieldInHandle,
  getStateStoreFieldOutHandle,
  HOOK_IN_HANDLE,
  HOOK_OUT_HANDLE,
  WEB_PAGE_IN_HANDLE,
} from "@workspace/canvas";
import { computeNextTierPosition } from "../layout/tierLayout";
import { convexUpsertNode, fetchCanvasElements } from "../utils";
import {
  applyConnectionWithEffects,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "./shared";

// ─── 1. StateStoreNode (Zustand) ──────────────────────────────────────────────

export const upsertStateStoreTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "state_store")
      : undefined;
    const nodeId = existing?.id || generateCanvasId("store");

    const built = buildStateStoreData({
      label: input.label,
      storeName: input.storeName,
      targetWebAppId: input.targetWebAppId,
      targetPageId: input.targetPageId,
      description: input.description,
      fields: input.fields,
      actions: input.actions,
    });

    const position =
      existing?.position ||
      computeNextTierPosition(nodes, "state_store", {
        anchorNodeId: input.targetWebAppId,
        offsetX: 0,
        offsetY: -260,
      });

    await convexUpsertNode(convex, projectId, nodeId, "state_store", position, {
      ...(existing?.data || {}),
      ...built,
    });

    // Optional automatic section state binding (orphan-safe)
    const bindingResults: string[] = [];
    if (input.bindToSection) {
      const { webPageNodeId, sectionId, fieldNames } = input.bindToSection;
      const fieldsToBind = fieldNames?.length
        ? built.fields.filter((f) => fieldNames.includes(f.name))
        : built.fields;
      for (const f of fieldsToBind) {
        const stateObjId = generateCanvasId("st");
        const wireRes = await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: nodeId,
          targetNodeId: webPageNodeId,
          sourceHandle: getStateStoreFieldOutHandle(f.id),
          targetHandle: getSectionStateInHandle(sectionId, stateObjId),
        });
        bindingResults.push(wireRes.message);
      }
    }

    return JSON.stringify({
      ok: true,
      nodeId,
      storeName: built.storeName,
      fields: built.fields.map((f) => ({
        id: f.id,
        name: f.name,
        type: f.type,
        inHandle: getStateStoreFieldInHandle(f.id),
        outHandle: getStateStoreFieldOutHandle(f.id),
      })),
      bindings: bindingResults,
    });
  },
  {
    name: "upsert_state_store",
    description:
      "Create or update a Zustand StateStoreNode (`storeName`, typed `fields[]`, reducer `actions[]`) and optionally bind its state variables directly to a WebPage section (`section-state-in-<sectionId>-<stateId>`) with orphan-safe `stateObjects` creation.",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string().optional(),
      storeName: z.string().describe("Zustand store hook/identifier, e.g. 'useCartStore'"),
      targetWebAppId: z.string().optional(),
      targetPageId: z.string().optional(),
      description: z.string().optional(),
      fields: z.array(
        z.object({
          id: z.string().optional(),
          name: z.string(),
          type: z.string().default("string"),
          isArray: z.boolean().optional(),
          required: z.boolean().optional(),
          defaultValue: z.any().optional(),
          description: z.string().optional(),
        }),
      ),
      actions: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string(),
            targetFieldId: z.string().optional(),
            targetFieldName: z.string().optional(),
            actionType: z.enum([
              "set",
              "append",
              "prepend",
              "pop",
              "remove",
              "toggle",
              "increment",
              "decrement",
              "update",
              "reset",
              "populate",
              "custom",
              "mutate",
            ]),
            code: z.string().optional(),
            description: z.string().optional(),
          }),
        )
        .optional(),
      bindToSection: z
        .object({
          webPageNodeId: z.string(),
          sectionId: z.string(),
          fieldNames: z.array(z.string()).optional(),
        })
        .optional()
        .describe("Optionally wire store-field-out -> section-state-in automatically"),
    }),
  },
);

// ─── 2. BrowserStorageNode ────────────────────────────────────────────────────

export const upsertBrowserStorageTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "browser_storage")
      : undefined;
    const nodeId = existing?.id || generateCanvasId("bstorage");

    const built = buildBrowserStorageData({
      label: input.label,
      storageName: input.storageName,
      storageEngine: input.storageEngine,
      namespace: input.namespace,
      description: input.description,
      targetWebAppId: input.targetWebAppId,
      targetPageId: input.targetPageId,
      targetPageIds: input.targetPageIds,
      keys: input.keys,
    });

    const position =
      existing?.position || computeNextTierPosition(nodes, "browser_storage");

    await convexUpsertNode(convex, projectId, nodeId, "browser_storage", position, {
      ...(existing?.data || {}),
      ...built,
    });

    return JSON.stringify({
      ok: true,
      nodeId,
      storageEngine: built.storageEngine,
      keys: built.keys.map((k) => ({
        id: k.id,
        name: k.name,
        inHandle: getBrowserStorageKeyInHandle(k.id),
        outHandle: getBrowserStorageKeyOutHandle(k.id),
      })),
    });
  },
  {
    name: "upsert_browser_storage",
    description:
      "Create or update a BrowserStorageNode (`localStorage` or `sessionStorage`) with typed keys (`storage-key-in-<keyId>`, `storage-key-out-<keyId>`).",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string().optional(),
      storageName: z.string().optional(),
      storageEngine: z.enum(["localStorage", "sessionStorage"]).default("localStorage"),
      namespace: z.string().optional(),
      description: z.string().optional(),
      targetWebAppId: z.string().optional(),
      targetPageId: z.string().optional(),
      targetPageIds: z.array(z.string()).optional(),
      keys: z.array(
        z.object({
          id: z.string().optional(),
          name: z.string(),
          type: z.enum(["string", "number", "boolean", "object", "array"]).default("string"),
          defaultValue: z.union([z.string(), z.number(), z.boolean()]).optional(),
          description: z.string().optional(),
        }),
      ),
    }),
  },
);

// ─── 3. Hook & HookRef Tools ──────────────────────────────────────────────────

export const upsertCustomHookTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "hook")
      : undefined;
    const nodeId = existing?.id || generateCanvasId("hook");

    const built = buildHookData({
      label: input.label,
      hookName: input.hookName,
      scope: input.scope,
      hookType: input.hookType,
      targetWebAppId: input.targetWebAppId,
      description: input.description,
      inputParams: input.inputParams,
      returnSchema: input.returnSchema,
      logicMode: input.logicMode,
      prompt: input.prompt,
      code: input.code,
    });

    const position = existing?.position || computeNextTierPosition(nodes, "hook");
    await convexUpsertNode(convex, projectId, nodeId, "hook", position, {
      ...(existing?.data || {}),
      ...built,
    });

    const createdRefs: string[] = [];
    if (input.attachToWebPageIds?.length) {
      for (const pageId of input.attachToWebPageIds) {
        if (built.scope === "global") {
          const refId = generateCanvasId("hookref");
          const pageNode = nodes.find((n) => n.id === pageId);
          const refPos = computeNextTierPosition(nodes, "hook_ref", {
            anchorNodeId: pageNode?.id,
            offsetX: -280,
          });
          await convexUpsertNode(
            convex,
            projectId,
            refId,
            "hook_ref",
            refPos,
            buildHookRefData({
              label: `${built.hookName} (Ref)`,
              hookRef: nodeId,
              targetWebAppId: input.targetWebAppId,
              targetPageId: pageId,
            }),
          );
          await applyConnectionWithEffects({
            convex,
            projectId,
            sourceNodeId: nodeId,
            targetNodeId: refId,
            sourceHandle: HOOK_OUT_HANDLE,
            targetHandle: HOOK_IN_HANDLE,
          });
          await applyConnectionWithEffects({
            convex,
            projectId,
            sourceNodeId: refId,
            targetNodeId: pageId,
            sourceHandle: HOOK_OUT_HANDLE,
            targetHandle: WEB_PAGE_IN_HANDLE,
          });
          createdRefs.push(refId);
        } else {
          await applyConnectionWithEffects({
            convex,
            projectId,
            sourceNodeId: nodeId,
            targetNodeId: pageId,
            sourceHandle: HOOK_OUT_HANDLE,
            targetHandle: WEB_PAGE_IN_HANDLE,
          });
        }
      }
    }

    return JSON.stringify({
      ok: true,
      nodeId,
      hookName: built.hookName,
      createdHookRefIds: createdRefs,
    });
  },
  {
    name: "upsert_custom_hook",
    description:
      "Create or update a React Custom Hook node (`hook`) and optionally create/wire `hook_ref` nodes into target WebPage nodes.",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string().optional(),
      hookName: z.string().describe("CamelCase hook starting with 'use', e.g. 'useDebounce'"),
      scope: z.enum(["global", "local"]).default("global"),
      hookType: z.enum(["query", "mutation", "subscription", "custom"]).optional(),
      targetWebAppId: z.string().optional(),
      description: z.string().optional(),
      inputParams: z
        .array(
          z.object({
            name: z.string(),
            type: z.string(),
            required: z.boolean().optional(),
            description: z.string().optional(),
          }),
        )
        .optional(),
      returnSchema: z
        .array(
          z.object({
            name: z.string(),
            type: z.string(),
            description: z.string().optional(),
          }),
        )
        .optional(),
      logicMode: z.enum(["natural_language", "code"]).optional(),
      prompt: z.string().optional(),
      code: z.string().optional(),
      attachToWebPageIds: z.array(z.string()).optional(),
    }),
  },
);
