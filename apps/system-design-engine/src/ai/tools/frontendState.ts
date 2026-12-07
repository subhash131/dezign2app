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
  type NodeLike,
  WEB_PAGE_IN_HANDLE,
} from "@workspace/canvas";
import { computeNextTierPosition } from "../layout/tierLayout";
import { convexUpsertNode, fetchCanvasElements } from "../utils";
import {
  applyConnectionWithEffects,
  mergeNamedItemsByIdOrName,
  resolveCustomTypeRef,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "./shared";

function normalizeNameKey(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

/**
 * Matches an existing frontend node by explicit `nodeId` first, then by normalized
 * store/storage/hook/label identifier so repeated tool calls update instead of duplicating.
 */
function findExistingFrontendNode(
  nodes: readonly NodeLike[],
  type: string,
  nodeId: string | undefined,
  candidateNames: Array<string | undefined>,
  fallbackMatcher?: (node: NodeLike) => boolean,
): NodeLike | undefined {
  if (nodeId) {
    const byId = nodes.find((n) => n.id === nodeId && n.type === type);
    if (byId) return byId;
  }
  const nameKeys = new Set(candidateNames.map(normalizeNameKey).filter(Boolean));
  if (nameKeys.size > 0) {
    const byName = nodes.find((n) => {
      if (n.type !== type) return false;
      const nodeKeys = [
        normalizeNameKey(n.data?.storeName),
        normalizeNameKey(n.data?.storageName),
        normalizeNameKey(n.data?.hookName),
        normalizeNameKey(n.data?.label),
      ].filter(Boolean);
      return nodeKeys.some((k) => nameKeys.has(k));
    });
    if (byName) return byName;
  }
  return fallbackMatcher
    ? nodes.find((n) => n.type === type && fallbackMatcher(n))
    : undefined;
}

// ─── 1. StateStoreNode (Zustand) ──────────────────────────────────────────────

export const upsertStateStoreTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);

    const existing = findExistingFrontendNode(nodes, "state_store", input.nodeId, [
      input.storeName,
      input.label,
    ]);
    const nodeId = existing?.id || generateCanvasId("store");

    type StateFieldInput = NonNullable<Parameters<typeof buildStateStoreData>[0]["fields"]>[number];
    type StateActionInput = NonNullable<Parameters<typeof buildStateStoreData>[0]["actions"]>[number];
    const existingFields = Array.isArray(existing?.data?.fields)
      ? (existing.data.fields as StateFieldInput[])
      : [];
    const existingActions = Array.isArray(existing?.data?.actions)
      ? (existing.data.actions as StateActionInput[])
      : [];
    const mergedFields = mergeNamedItemsByIdOrName(existingFields, input.fields).map((f) => {
      const resolvedType = resolveCustomTypeRef(
        f.type,
        nodes,
        f.customTypeId,
        f.customTypeGroupId,
      );
      return {
        ...f,
        ...(resolvedType.customTypeId ? { customTypeId: resolvedType.customTypeId } : {}),
        ...(resolvedType.customTypeGroupId
          ? { customTypeGroupId: resolvedType.customTypeGroupId }
          : {}),
      };
    });
    const mergedActions = mergeNamedItemsByIdOrName(existingActions, input.actions ?? []);

    const built = buildStateStoreData({
      label: input.label ?? (typeof existing?.data?.label === "string" ? existing.data.label : undefined),
      storeName: input.storeName,
      targetWebAppId:
        input.targetWebAppId ??
        (typeof existing?.data?.targetWebAppId === "string" ? existing.data.targetWebAppId : undefined),
      targetPageId:
        input.targetPageId ??
        (typeof existing?.data?.targetPageId === "string" ? existing.data.targetPageId : undefined),
      description:
        input.description ??
        (typeof existing?.data?.description === "string" ? existing.data.description : undefined),
      fields: mergedFields,
      actions: mergedActions,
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

    // Optional automatic section state binding (orphan-safe, idempotent)
    const bindingResults: string[] = [];
    if (input.bindToSection) {
      const { webPageNodeId, sectionId, fieldNames } = input.bindToSection;
      const fieldsToBind = fieldNames?.length
        ? built.fields.filter((f) => fieldNames.includes(f.name))
        : built.fields;
      for (const f of fieldsToBind) {
        const alreadyWired = edges.some(
          (e) =>
            e.source === nodeId &&
            e.target === webPageNodeId &&
            e.sourceHandle === getStateStoreFieldOutHandle(f.id) &&
            String(e.targetHandle || "").startsWith(`section-state-in-${sectionId}-`),
        );
        if (alreadyWired) {
          bindingResults.push(`Skipped existing binding for ${f.name}`);
          continue;
        }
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
        ...(f.customTypeId ? { customTypeId: f.customTypeId } : {}),
        ...(f.customTypeGroupId ? { customTypeGroupId: f.customTypeGroupId } : {}),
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
          customTypeId: z.string().optional().describe("Optional TypesNode item id or type-entity-<entityId>"),
          customTypeGroupId: z.string().optional(),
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

    const existing = findExistingFrontendNode(
      nodes,
      "browser_storage",
      input.nodeId,
      [input.storageName, input.label],
      !input.storageName && !input.label
        ? (n) => (n.data?.storageEngine ?? "localStorage") === input.storageEngine
        : undefined,
    );
    const nodeId = existing?.id || generateCanvasId("bstorage");

    type BrowserKeyInput = NonNullable<Parameters<typeof buildBrowserStorageData>[0]["keys"]>[number];
    const existingKeys = Array.isArray(existing?.data?.keys)
      ? (existing.data.keys as BrowserKeyInput[])
      : [];
    const mergedKeys = mergeNamedItemsByIdOrName(existingKeys, input.keys);

    const built = buildBrowserStorageData({
      label: input.label ?? (typeof existing?.data?.label === "string" ? existing.data.label : undefined),
      storageName:
        input.storageName ??
        (typeof existing?.data?.storageName === "string" ? existing.data.storageName : undefined),
      storageEngine: input.storageEngine,
      namespace:
        input.namespace ??
        (typeof existing?.data?.namespace === "string" ? existing.data.namespace : undefined),
      description:
        input.description ??
        (typeof existing?.data?.description === "string" ? existing.data.description : undefined),
      targetWebAppId:
        input.targetWebAppId ??
        (typeof existing?.data?.targetWebAppId === "string" ? existing.data.targetWebAppId : undefined),
      targetPageId:
        input.targetPageId ??
        (typeof existing?.data?.targetPageId === "string" ? existing.data.targetPageId : undefined),
      targetPageIds: input.targetPageIds,
      keys: mergedKeys,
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

    const existing = findExistingFrontendNode(nodes, "hook", input.nodeId, [
      input.hookName,
      input.label,
    ]);
    const nodeId = existing?.id || generateCanvasId("hook");

    type HookParamInput = NonNullable<Parameters<typeof buildHookData>[0]["inputParams"]>[number];
    type HookReturnInput = NonNullable<Parameters<typeof buildHookData>[0]["returnSchema"]>[number];
    const existingParams = Array.isArray(existing?.data?.inputParams)
      ? (existing.data.inputParams as HookParamInput[])
      : [];
    const existingReturns = Array.isArray(existing?.data?.returnSchema)
      ? (existing.data.returnSchema as HookReturnInput[])
      : [];

    const built = buildHookData({
      label: input.label ?? (typeof existing?.data?.label === "string" ? existing.data.label : undefined),
      hookName: input.hookName,
      scope: input.scope,
      hookType: input.hookType,
      targetWebAppId:
        input.targetWebAppId ??
        (typeof existing?.data?.targetWebAppId === "string" ? existing.data.targetWebAppId : undefined),
      description:
        input.description ??
        (typeof existing?.data?.description === "string" ? existing.data.description : undefined),
      inputParams: input.inputParams ? mergeNamedItemsByIdOrName(existingParams, input.inputParams) : existingParams,
      returnSchema: input.returnSchema ? mergeNamedItemsByIdOrName(existingReturns, input.returnSchema) : existingReturns,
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
          const existingRef = nodes.find(
            (n) =>
              n.type === "hook_ref" &&
              n.data?.hookRef === nodeId &&
              n.data?.targetPageId === pageId,
          );
          const refId = existingRef?.id || generateCanvasId("hookref");
          const pageNode = nodes.find((n) => n.id === pageId);
          const refPos =
            existingRef?.position ||
            computeNextTierPosition(nodes, "hook_ref", {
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
