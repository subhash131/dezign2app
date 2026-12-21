import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  buildBrowserStorageData,
  buildHookData,
  buildHookItem,
  buildStateStoreData,
  generateCanvasId,
  getBrowserStorageKeyInHandle,
  getBrowserStorageKeyOutHandle,
  getHookOutHandle,
  getSectionStateInHandle,
  getStateStoreFieldInHandle,
  getStateStoreFieldOutHandle,
  hookItemSchema,
  reactHookTypeSchema,
  type HookItem,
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
  type CanvasNodeRecord,
} from "./shared";

function normalizeNameKey(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

/**
 * Matches an existing frontend node by explicit `nodeId` first, then by normalized
 * store/storage/hook/label identifier so repeated tool calls update instead of duplicating.
 */
function findExistingFrontendNode(
  nodes: readonly CanvasNodeRecord[],
  type: string,
  nodeId: string | undefined,
  candidateNames: Array<string | undefined>,
  fallbackMatcher?: (node: CanvasNodeRecord) => boolean,
): CanvasNodeRecord | undefined {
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

    const existingFields = Array.isArray(existing?.data?.fields)
      ? existing.data.fields
      : [];
    type StateStoreActionInput = NonNullable<Parameters<typeof buildStateStoreData>[0]["actions"]>[number];
    const existingActions: StateStoreActionInput[] = Array.isArray(existing?.data?.actions)
      ? existing.data.actions.map((a) => ({
          ...a,
          actionType: a.actionType === "stream" ? "custom" : a.actionType,
        }))
      : [];
    const mergedFields = mergeNamedItemsByIdOrName(existingFields, input.fields).map((f) => {
      const resolvedType = resolveCustomTypeRef(
        f.type,
        nodes,
        f.customTypeId,
        "customTypeGroupId" in f && typeof f.customTypeGroupId === "string"
          ? f.customTypeGroupId
          : undefined,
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

    const existingKeys = Array.isArray(existing?.data?.keys) ? existing.data.keys : [];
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

// ─── 3. Scoped Hooks Tools ────────────────────────────────────────────────────

export const upsertCustomHookTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const existing = nodes.find(
      (n) =>
        n.type === "hook" &&
        ((input.nodeId && n.id === input.nodeId) ||
          (n.data?.scope === input.scope &&
            (!input.targetWebAppId || n.data?.targetWebAppId === input.targetWebAppId) &&
            (input.scope === "app" || n.data?.zoneId === input.zoneId))),
    );
    const nodeId = existing?.id || generateCanvasId("hook");
    const parsedExistingHooks = z.array(hookItemSchema).safeParse(existing?.data?.reactHooks);
    const existingHooks: HookItem[] = parsedExistingHooks.success ? parsedExistingHooks.data : [];
    const existingHook = existingHooks.find((h) => h.name === input.hookName);

    const hookItem = buildHookItem({
      id: existingHook?.id,
      name: input.hookName,
      hookType: input.hookType,
      description: input.description ?? existingHook?.description,
      valueType: input.valueType ?? existingHook?.valueType,
      initialValue: input.initialValue ?? existingHook?.initialValue,
      deps: input.deps ?? existingHook?.deps,
      providerName: input.providerName ?? existingHook?.providerName,
      inputParams: input.inputParams
        ? mergeNamedItemsByIdOrName(existingHook?.inputParams || [], input.inputParams)
        : existingHook?.inputParams,
      returnSchema: input.returnSchema
        ? mergeNamedItemsByIdOrName(existingHook?.returnSchema || [], input.returnSchema)
        : existingHook?.returnSchema,
      logicMode: input.logicMode ?? existingHook?.logicMode,
      prompt: input.prompt ?? existingHook?.prompt,
      code: input.code ?? existingHook?.code,
    });

    const nextHooks: HookItem[] = existingHook
      ? existingHooks.map((h) => (h.id === existingHook.id ? hookItem : h))
      : [...existingHooks, hookItem];

    const built = buildHookData({
      label:
        input.label ??
        (typeof existing?.data?.label === "string" ? existing.data.label : undefined),
      scope: input.scope,
      targetWebAppId:
        input.targetWebAppId ??
        (typeof existing?.data?.targetWebAppId === "string"
          ? existing.data.targetWebAppId
          : undefined),
      zoneId:
        input.zoneId ??
        (typeof existing?.data?.zoneId === "string" ? existing.data.zoneId : undefined),
      hooks: nextHooks,
    });

    const position = existing?.position || computeNextTierPosition(nodes, "hook");
    await convexUpsertNode(convex, projectId, nodeId, "hook", position, {
      ...(existing?.data || {}),
      ...built,
    });

    if (input.attachToWebPageIds?.length) {
      const sourceHandle = getHookOutHandle(hookItem.id);
      for (const pageId of input.attachToWebPageIds) {
        await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: nodeId,
          targetNodeId: pageId,
          sourceHandle,
          targetHandle: WEB_PAGE_IN_HANDLE,
        });
      }
    }

    return JSON.stringify({
      ok: true,
      nodeId,
      hookId: hookItem.id,
      hookName: hookItem.name,
      scope: built.scope,
    });
  },
  {
    name: "upsert_custom_hook",
    description:
      "Add or update a React hook item inside an app-scoped or zone-scoped HooksNode (`hook`) and optionally wire it directly to target WebPage nodes via hook-reference edges.",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string().optional(),
      hookName: z.string().describe("Hook name, e.g. 'useTheme', 'useAuth', 'useDebounce'"),
      scope: z.enum(["app", "zone"]).default("zone"),
      zoneId: z.string().optional().describe("Required when scope is 'zone'"),
      hookType: reactHookTypeSchema.optional(),
      targetWebAppId: z.string().optional(),
      description: z.string().optional(),
      valueType: z.string().optional(),
      initialValue: z.string().optional(),
      deps: z.array(z.string()).optional(),
      providerName: z.string().optional(),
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
