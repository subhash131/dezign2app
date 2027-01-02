import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  buildBrowserStorageData,
  buildStateStoreData,
  describeStoreFieldActions,
  generateCanvasId,
  getBrowserStorageKeyInHandle,
  getBrowserStorageKeyOutHandle,
  getHookInHandle,
  getHookOutHandle,
  getSectionStateInHandle,
  getStateStoreFieldInHandle,
  getStateStoreFieldOutHandle,
  hookItemSchema,
  hookReducerActionSchema,
  reactHookTypeSchema,
  type HookItem,
  type NodeLike,
  WEB_PAGE_IN_HANDLE,
} from "@workspace/canvas";
import {
  nodeDependencyItemInputSchema,
  reducerTypeImportSchema,
  transformerPackageImportInputSchema,
} from "@workspace/canvas/schemas";
import type { FrontendActionStepLike } from "@workspace/types";
import { computeNextTierPosition } from "../layout/tierLayout";
import {
  convexPatchNodeData,
  convexRemoveEdge,
  convexUpsertNode,
  fetchCanvasElements,
} from "../utils";
import { enrichActionSteps } from "./frontendStepConfig";
import {
  buildHookNodeDataPayload,
  buildNormalizedHookItem,
  isTrivialStateWrapperHook,
  syncHookRefToPageSection,
  type HookItemDraftInput,
} from "./hookHelpers";
import {
  applyConnectionWithEffects,
  mergeNamedItemsByIdOrName,
  resolveCustomTypeRef,
  resolveStateVariableTypeAndRef,
  resolveToolContext,
  snapshotToCanvasRecords,
  UNTYPED_GENERIC_STATE_TYPES,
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
    const untypedFieldWarnings: string[] = [];
    const mergedFields = mergeNamedItemsByIdOrName(existingFields, input.fields).map((f) => {
      const resolvedType = resolveStateVariableTypeAndRef({
        name: f.name,
        rawType: f.type,
        isArray: f.isArray,
        nodes,
        explicitCustomTypeId: f.customTypeId,
        explicitCustomTypeGroupId:
          "customTypeGroupId" in f && typeof f.customTypeGroupId === "string"
            ? f.customTypeGroupId
            : undefined,
      });
      if (resolvedType.isUntyped) {
        untypedFieldWarnings.push(
          `StateStore field "${f.name}" uses untyped "${resolvedType.type}". Select an existing TypesNode / DB entity type (customTypeId: "type-entity-<id>") or create a concrete interface via upsert_types_node.`,
        );
      }
      return {
        ...f,
        type: resolvedType.type,
        isArray: resolvedType.isArray,
        ...(resolvedType.customTypeId ? { customTypeId: resolvedType.customTypeId } : {}),
        ...(resolvedType.customTypeGroupId
          ? { customTypeGroupId: resolvedType.customTypeGroupId }
          : {}),
        ...(Array.isArray(f.packageImports)
          ? {
              packageImports: f.packageImports.map((imp) => ({
                ...imp,
                id: imp.id || generateCanvasId("pkgimp"),
              })),
            }
          : { packageImports: undefined }),
        ...(Array.isArray(f.typeImports) ? { typeImports: f.typeImports } : {}),
      };
    });
    const mergedActions = mergeNamedItemsByIdOrName(existingActions, input.actions ?? []);
    const mergedDependencies =
      input.customDependencies !== undefined
        ? input.customDependencies.map((d) => ({
            ...d,
            version: d.version || "latest",
          }))
        : Array.isArray(existing?.data?.customDependencies)
          ? existing.data.customDependencies
          : undefined;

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
      ...(mergedDependencies !== undefined ? { customDependencies: mergedDependencies } : {}),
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
        availableActions: describeStoreFieldActions(f, built.actions).map((a) => ({
          action: a.action,
          ...(a.aliases.length > 1 ? { aliases: a.aliases } : {}),
          description: a.description,
          valueless: a.valueless,
          ...(a.inputFields ? { inputFields: a.inputFields } : {}),
        })),
      })),
      bindings: bindingResults,
      ...(untypedFieldWarnings.length > 0 ? { warnings: untypedFieldWarnings } : {}),
    });
  },
  {
    name: "upsert_state_store",
    description:
      "Create or update a Zustand StateStoreNode (`storeName`, typed `fields[]`, reducer `actions[]`, optional `customDependencies[]`) for shared cross-page, layout-to-page, or multi-section client state (NOT for single-page form inputs or ephemeral UI toggles, which belong in WebPage `section.localHooks[]`), and optionally bind its state variables directly to a WebPage section (`section-state-in-<sectionId>-<stateId>`). For custom reducers (`fields[].customReducerCode`), NEVER write inline `import` statements inside `customReducerCode`: configure NPM package imports (including `isTypeOnly: true` for `import type`) via `fields[].packageImports` + `customDependencies[]`, and import `TypesNode` interfaces via `fields[].typeImports` (emits `import type { ... } from \"@workspace/types\"`).",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string().optional(),
      storeName: z.string().describe("Zustand store hook/identifier, e.g. 'useCartStore'"),
      targetWebAppId: z.string().optional(),
      targetPageId: z.string().optional(),
      description: z.string().optional(),
      customDependencies: z
        .array(nodeDependencyItemInputSchema)
        .optional()
        .describe("NPM packages available to this store's custom reducers (e.g. [{ name: 'immer', version: '^10.0.0' }])."),
      fields: z.array(
        z.object({
          id: z.string().optional(),
          name: z.string(),
          type: z
            .string()
            .default("string")
            .describe(
              "Concrete TypeScript type (e.g. 'string', 'boolean', 'Channel[]', 'User'). NEVER use 'any', 'any[]', 'unknown', 'object', or 'array' — select an existing TypesNode / DB entity type or create one via upsert_types_node first.",
            ),
          isArray: z.boolean().optional(),
          required: z.boolean().optional(),
          defaultValue: z.any().optional(),
          description: z.string().optional(),
          customTypeId: z.string().optional().describe("Optional TypesNode item id or type-entity-<entityId>"),
          customReducerCode: z
            .string()
            .optional()
            .describe(
              "Optional pure TypeScript reducer arrow `(prev, next) => ...` without any `import` statements; declare external imports in `packageImports` / `typeImports`.",
            ),
          reducerActions: z
            .array(z.string())
            .optional()
            .describe("Allowed `next.action` names for this field's reducer (e.g. ['appendUserMessage', 'appendAssistantMessage'])."),
          reducerInputFields: z
            .array(
              z.object({
                name: z.string(),
                type: z.string(),
                required: z.boolean().optional(),
              }),
            )
            .optional()
            .describe("Declared `next.payload` input fields accepted by this field's reducer (decoupled from the state variable type)."),
          packageImports: z
            .array(transformerPackageImportInputSchema)
            .optional()
            .describe(
              "NPM package imports for this field's reducer (e.g. [{ packageName: 'lodash-es', namedImports: ['uniqBy'], isTypeOnly: false }]).",
            ),
          typeImports: z
            .array(reducerTypeImportSchema)
            .optional()
            .describe(
              "Canvas TypesNode interfaces imported into this field's reducer as `import type { ... } from \"@workspace/types\"` (e.g. [{ id: 'typeimp-1', name: 'ChatMessage', typesNodeId: '...' }]).",
            ),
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

export const hookActionStepSchema = z
  .object({
    id: z.string().optional(),
    order: z.number().optional(),
    type: z
      .enum([
        "define_hook",
        "api_call",
        "state_mutation",
        "hook_call",
        "transform",
        "browser_storage",
        "navigation",
        "notification",
        "condition",
        "variable",
        "loop",
        "try_catch",
        "parallel",
        "early_return",
        "websocket_emit",
        "webrtc_emit",
      ])
      .describe("Hook pipeline step type; use 'define_hook' inside custom hooks to declare internal useState/useReducer/useRef/useMemo/useCallback/useEffect hooks"),
    name: z.string().optional(),
    description: z.string().optional(),
    defineHookType: z
      .string()
      .optional()
      .describe("For type='define_hook': built-in React hook kind e.g. 'useState', 'useReducer', 'useRef', 'useMemo', 'useCallback', 'useEffect', 'useContext'"),
    defineHookVarName: z.string().optional().describe("For type='define_hook': variable name e.g. 'data', 'isLoading'"),
    defineHookSetterName: z.string().optional().describe("For type='define_hook' with useState: setter name e.g. 'setData'"),
    defineHookValueType: z.string().optional().describe("For type='define_hook': TS value type e.g. 'string', 'User | null'"),
    defineHookInitialValue: z.string().optional().describe("For type='define_hook': initial value expression e.g. 'null', 'false', '\"\"'"),
    defineHookDeps: z.array(z.string()).optional().describe("For type='define_hook': dependency array variables"),
    defineHookCode: z.string().optional().describe("For type='define_hook': callback body for useEffect/useMemo/useCallback"),
    serviceNodeId: z.string().optional(),
    endpointId: z.string().optional(),
    method: z.string().optional(),
    route: z.string().optional(),
    outputVariable: z.string().optional(),
  })
  .passthrough();

const hookDraftInputSchema = z.object({
  id: z.string().optional(),
  name: z.string().describe("Hook name, e.g. 'useTheme', 'useAuth', 'useDebounce'"),
  hookType: reactHookTypeSchema
    .optional()
    .describe("Allowed at app/zone HookNode scope: 'custom', 'useSyncExternalStore', or 'useContext'"),
  shareMode: z
    .enum(["provider", "custom-hook"])
    .optional()
    .describe("'provider' for useContext, 'custom-hook' for custom/useSyncExternalStore"),
  description: z.string().optional(),
  valueType: z.string().optional(),
  setterName: z.string().optional(),
  initialValue: z.string().optional(),
  deps: z.array(z.string()).optional(),
  providerName: z.string().optional(),
  actions: z
    .array(hookReducerActionSchema.extend({ id: z.string().optional() }))
    .optional(),
  inputParams: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string(),
        type: z.string(),
        required: z.boolean().optional(),
        defaultValue: z.string().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),
  returnSchema: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string(),
        type: z.string(),
        required: z.boolean().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),
  logicMode: z.enum(["natural_language", "code", "steps"]).optional(),
  prompt: z.string().optional(),
  code: z.string().optional(),
  actionSteps: z
    .array(hookActionStepSchema)
    .optional()
    .describe("Ordered steps for custom/effect hooks (supports 'define_hook' inside hookType='custom')"),
  hasCleanup: z.boolean().optional(),
  cleanupMode: z.enum(["natural_language", "code", "steps"]).optional(),
  cleanupPrompt: z.string().optional(),
  cleanupCode: z.string().optional(),
  cleanupSteps: z.array(hookActionStepSchema).optional(),
  targetEndpointId: z.string().optional(),
  targetEventId: z.string().optional(),
});

export const upsertCustomHookTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges, endpoints } = snapshotToCanvasRecords(snapshot);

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

    const scope = input.scope;
    const requestedDrafts: HookItemDraftInput[] = [];
    if (input.hookName) {
      requestedDrafts.push({
        name: input.hookName,
        hookType: input.hookType,
        shareMode: input.shareMode,
        description: input.description,
        valueType: input.valueType,
        setterName: input.setterName,
        initialValue: input.initialValue,
        deps: input.deps,
        providerName: input.providerName,
        actions: input.actions,
        inputParams: input.inputParams,
        returnSchema: input.returnSchema,
        logicMode: input.logicMode,
        prompt: input.prompt,
        code: input.code,
        actionSteps: input.actionSteps,
        hasCleanup: input.hasCleanup,
        cleanupMode: input.cleanupMode,
        cleanupPrompt: input.cleanupPrompt,
        cleanupCode: input.cleanupCode,
        cleanupSteps: input.cleanupSteps,
        targetEndpointId: input.targetEndpointId,
        targetEventId: input.targetEventId,
      });
    }
    if (Array.isArray(input.hooks)) {
      for (const h of input.hooks) {
        requestedDrafts.push(h);
      }
    }

    const removeIds = new Set(input.removeHookIds ?? []);
    const removeNames = new Set(
      (input.removeHookNames ?? []).map((n) => n.trim().toLowerCase()).filter(Boolean),
    );

    if (requestedDrafts.length === 0 && removeIds.size === 0 && removeNames.size === 0) {
      return JSON.stringify({
        ok: false,
        error: "missing_hook_input",
        message: "Provide `hookName`, `hooks[]`, or `removeHookNames`/`removeHookIds`.",
      });
    }

    const upsertedHooks: HookItem[] = [];
    let workingHooks: HookItem[] = existingHooks.filter((h) => {
      if (removeIds.has(h.id)) return false;
      if (removeNames.has(h.name.trim().toLowerCase())) return false;
      return true;
    });
    const removedHooks = existingHooks.filter((h) => !workingHooks.some((w) => w.id === h.id));

    for (const draft of requestedDrafts) {
      if (isTrivialStateWrapperHook(draft)) {
        return JSON.stringify({
          ok: false,
          error: "prefer_local_hook",
          message: `Do NOT create a HookNode item for simple state "${draft.name}". Use a built-in \`useState\` (or \`useReducer\`) hook directly inside \`WebPageNode\` \`section.localHooks[]\` (or \`page.localHooks[]\`) via \`upsert_web_page_section\` / \`upsert_web_page\`, and update it with a \`hook_call\` step (\`hookNodeId: "local:section:<sectionId>"\`, \`hookCallMode: "setter"\`). Reserve \`HookNode\` (\`upsert_custom_hook\`) ONLY for complex, reusable custom hooks shared across multiple pages/sections.`,
        });
      }
      const existingHook = workingHooks.find(
        (h) =>
          (draft.id && h.id === draft.id) ||
          h.name.trim().toLowerCase() === draft.name.trim().toLowerCase(),
      );
      const enrichedDraft: HookItemDraftInput = {
        ...draft,
        ...(Array.isArray(draft.actionSteps)
          ? {
              actionSteps: enrichActionSteps(draft.actionSteps, {
                nodes,
                endpoints,
                sectionStates: [],
              }),
            }
          : {}),
        ...(Array.isArray(draft.cleanupSteps)
          ? {
              cleanupSteps: enrichActionSteps(draft.cleanupSteps, {
                nodes,
                endpoints,
                sectionStates: [],
              }),
            }
          : {}),
      };
      const builtItemRes = buildNormalizedHookItem(enrichedDraft, scope, existingHook);
      if (!builtItemRes.ok) {
        return JSON.stringify({
          ok: false,
          error: "invalid_hook_scope",
          message: builtItemRes.error,
        });
      }
      const nextItem = builtItemRes.hook;
      upsertedHooks.push(nextItem);
      workingHooks = existingHook
        ? workingHooks.map((h) => (h.id === existingHook.id ? nextItem : h))
        : [...workingHooks, nextItem];
    }

    const resolvedWebAppId =
      input.targetWebAppId ??
      (typeof existing?.data?.targetWebAppId === "string"
        ? existing.data.targetWebAppId
        : undefined) ??
      nodes.find((n) => n.type === "webApp")?.id;

    const resolvedZoneId =
      scope === "zone"
        ? input.zoneId ??
          (typeof existing?.data?.zoneId === "string" ? existing.data.zoneId : undefined)
        : undefined;

    const built = buildHookNodeDataPayload({
      label:
        input.label ??
        (typeof existing?.data?.label === "string" ? existing.data.label : undefined),
      scope,
      targetWebAppId: resolvedWebAppId,
      zoneId: resolvedZoneId,
      description:
        typeof existing?.data?.description === "string"
          ? existing.data.description
          : undefined,
      hooks: workingHooks,
    });

    const position = existing?.position || computeNextTierPosition(nodes, "hook");
    const nextData = {
      ...(existing?.data || {}),
      ...built,
    };
    await convexUpsertNode(convex, projectId, nodeId, "hook", position, nextData);

    const updatedHookNode: CanvasNodeRecord = {
      id: nodeId,
      type: "hook",
      position,
      data: nextData as CanvasNodeRecord["data"],
    };
    const existingIdx = nodes.findIndex((n) => n.id === nodeId);
    if (existingIdx >= 0) nodes[existingIdx] = updatedHookNode;
    else nodes.push(updatedHookNode);

    // Clean up edges and section.hookRefs for any removed hooks
    if (removedHooks.length > 0) {
      const removedHookIds = new Set(removedHooks.map((h) => h.id));
      for (const edge of edges) {
        if (
          (edge.source === nodeId &&
            removedHooks.some((h) => edge.sourceHandle === getHookOutHandle(h.id))) ||
          (edge.target === nodeId &&
            removedHooks.some((h) => edge.targetHandle === getHookInHandle(h.id)))
        ) {
          await convexRemoveEdge(convex, projectId, edge.id);
        }
      }
      for (const pageNode of nodes) {
        if (pageNode.type !== "webPage" || !Array.isArray(pageNode.data?.sections)) continue;
        let pageChanged = false;
        const nextSections = pageNode.data.sections.map((sec) => {
          const refs = Array.isArray(sec.hookRefs) ? sec.hookRefs : [];
          const filtered = refs.filter(
            (r) => !(r.hookNodeId === nodeId && removedHookIds.has(r.hookId)),
          );
          if (filtered.length !== refs.length) {
            pageChanged = true;
            return { ...sec, hookRefs: filtered };
          }
          return sec;
        });
        if (pageChanged) {
          await convexPatchNodeData(convex, projectId, pageNode.id, {
            sections: nextSections,
          });
        }
      }
    }

    const primaryHook = upsertedHooks[0] ?? workingHooks[0];
    const wiredTargets: Array<{ pageId: string; sectionId?: string; edgeId?: string }> = [];
    const warnings: string[] = [];

    if (primaryHook && input.attachToWebPageIds?.length) {
      const sourceHandle = getHookOutHandle(primaryHook.id);
      for (const pageId of input.attachToWebPageIds) {
        const res = await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: nodeId,
          targetNodeId: pageId,
          sourceHandle,
          targetHandle: WEB_PAGE_IN_HANDLE,
        });
        if (res.ok) {
          wiredTargets.push({ pageId, edgeId: res.edgeId });
        } else {
          warnings.push(res.message);
        }
      }
    }

    if (primaryHook && input.attachToSections?.length) {
      for (const target of input.attachToSections) {
        const pageNode = nodes.find(
          (n) => n.id === target.webPageNodeId && n.type === "webPage",
        );
        if (!pageNode) {
          warnings.push(`WebPage "${target.webPageNodeId}" not found for hook attachment.`);
          continue;
        }
        const sections = Array.isArray(pageNode.data?.sections)
          ? pageNode.data.sections
          : [];
        const matchedSec =
          (target.sectionId
            ? sections.find((s) => s.id === target.sectionId)
            : undefined) ??
          (target.sectionName
            ? sections.find(
                (s) =>
                  typeof s.name === "string" &&
                  s.name.trim().toLowerCase() === target.sectionName!.trim().toLowerCase(),
              )
            : undefined) ??
          sections[0];
        if (!matchedSec?.id) {
          warnings.push(`No section found on WebPage "${pageNode.id}" for hook attachment.`);
          continue;
        }
        const hookToAttach =
          (target.hookName
            ? workingHooks.find(
                (h) => h.name.trim().toLowerCase() === target.hookName!.trim().toLowerCase(),
              )
            : undefined) ?? primaryHook;
        const syncRes = await syncHookRefToPageSection({
          convex,
          projectId,
          pageNode,
          sectionId: matchedSec.id,
          hookNode: updatedHookNode,
          hookItem: hookToAttach,
          nodes,
          edges,
        });
        if (syncRes.ok) {
          wiredTargets.push({
            pageId: pageNode.id,
            sectionId: matchedSec.id,
            edgeId: syncRes.edgeId,
          });
        } else {
          warnings.push(syncRes.message);
        }
      }
    }

    return JSON.stringify({
      ok: true,
      nodeId,
      ...(primaryHook
        ? {
            hookId: primaryHook.id,
            hookName: primaryHook.name,
            hookType: primaryHook.hookType,
            shareMode: primaryHook.shareMode,
            outHandle: getHookOutHandle(primaryHook.id),
            inHandle: getHookInHandle(primaryHook.id),
          }
        : {}),
      scope: built.scope,
      ...(built.zoneId ? { zoneId: built.zoneId } : {}),
      hooks: workingHooks.map((h) => ({
        id: h.id,
        name: h.name,
        hookType: h.hookType,
        shareMode: h.shareMode,
        outHandle: getHookOutHandle(h.id),
        inHandle: getHookInHandle(h.id),
      })),
      ...(removedHooks.length > 0
        ? { removedHookIds: removedHooks.map((h) => h.id) }
        : {}),
      ...(wiredTargets.length > 0 ? { wiredTargets } : {}),
      ...(warnings.length > 0 ? { warnings } : {}),
    });
  },
  {
    name: "upsert_custom_hook",
    description:
      "Add, update, or remove COMPLEX reusable React hooks inside an app-scoped or zone-scoped HookNode (`hook`, supporting 'custom', 'useSyncExternalStore', and 'useContext' only) and optionally attach them to WebPage sections (`section.hookRefs` + `hook-reference` edges). NEVER use this tool for simple state updates or form fields (e.g. email, password, error, isLoading, isOpen, activeTab) — put those directly in WebPageNode `section.localHooks[]` or `page.localHooks[]` as `useState`/`useReducer` via `upsert_web_page_section`/`upsert_web_page`.",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string().optional(),
      hookName: z
        .string()
        .optional()
        .describe("Hook name, e.g. 'useTheme', 'useAuth', 'useDebounce'"),
      scope: z.enum(["app", "zone"]).default("zone"),
      zoneId: z.string().optional().describe("Required when scope is 'zone'"),
      hookType: reactHookTypeSchema
        .optional()
        .describe("Allowed at app/zone HookNode scope: 'custom', 'useSyncExternalStore', or 'useContext'"),
      shareMode: z.enum(["provider", "custom-hook"]).optional(),
      targetWebAppId: z.string().optional(),
      description: z.string().optional(),
      valueType: z.string().optional(),
      setterName: z.string().optional(),
      initialValue: z.string().optional(),
      deps: z.array(z.string()).optional(),
      providerName: z.string().optional(),
      actions: z
        .array(hookReducerActionSchema.extend({ id: z.string().optional() }))
        .optional(),
      inputParams: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string(),
            type: z.string(),
            required: z.boolean().optional(),
            defaultValue: z.string().optional(),
            description: z.string().optional(),
          }),
        )
        .optional(),
      returnSchema: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string(),
            type: z.string(),
            required: z.boolean().optional(),
            description: z.string().optional(),
          }),
        )
        .optional(),
      logicMode: z.enum(["natural_language", "code", "steps"]).optional(),
      prompt: z.string().optional(),
      code: z.string().optional(),
      actionSteps: z
        .array(hookActionStepSchema)
        .optional()
        .describe("Ordered steps for custom/effect hooks (supports 'define_hook' inside hookType='custom' to declare internal useState/useReducer/useRef/useMemo/useCallback/useEffect hooks)"),
      hasCleanup: z.boolean().optional(),
      cleanupMode: z.enum(["natural_language", "code", "steps"]).optional(),
      cleanupPrompt: z.string().optional(),
      cleanupCode: z.string().optional(),
      cleanupSteps: z.array(hookActionStepSchema).optional(),
      targetEndpointId: z.string().optional(),
      targetEventId: z.string().optional(),
      hooks: z
        .array(hookDraftInputSchema)
        .optional()
        .describe("Optional batch of hooks to upsert on this HookNode"),
      removeHookNames: z.array(z.string()).optional(),
      removeHookIds: z.array(z.string()).optional(),
      attachToWebPageIds: z.array(z.string()).optional(),
      attachToSections: z
        .array(
          z.object({
            webPageNodeId: z.string(),
            sectionId: z.string().optional(),
            sectionName: z.string().optional(),
            hookName: z.string().optional(),
          }),
        )
        .optional()
        .describe("Attach the hook into specific WebPage sections (syncs section.hookRefs + hook-reference edge)"),
    }),
  },
);
