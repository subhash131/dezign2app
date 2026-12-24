import {
  buildHookData,
  buildHookItem,
  canUseHookInScope,
  generateCanvasId,
  getHookOutHandle,
  getSectionHookInHandle,
  resolveEffectiveShareMode,
  type AnyHookScope,
  type EdgeLike,
  type HookItem,
  type HookScope,
  type NodeLike,
} from "@workspace/canvas";
import type { ConvexHttpClient } from "convex/browser";
import { convexPatchNodeData } from "../utils";
import {
  applyConnectionWithEffects,
  mergeNamedItemsByIdOrName,
  type CanvasNodeRecord,
} from "./shared";

export interface HookItemDraftInput {
  id?: string;
  name: string;
  hookType?: HookItem["hookType"];
  shareMode?: HookItem["shareMode"];
  description?: string;
  valueType?: string;
  setterName?: string;
  initialValue?: string;
  deps?: string[];
  effectTrigger?: HookItem["effectTrigger"];
  providerName?: string;
  actions?: Array<{
    id?: string;
    name: string;
    payloadType?: string;
    description?: string;
  }>;
  inputParams?: Array<{
    id?: string;
    name: string;
    type: string;
    required?: boolean;
    defaultValue?: string;
    description?: string;
  }>;
  returnSchema?: Array<{
    id?: string;
    name: string;
    type: string;
    required?: boolean;
    description?: string;
  }>;
  logicMode?: HookItem["logicMode"];
  prompt?: string;
  code?: string;
  actionSteps?: HookItem["actionSteps"];
  hasCleanup?: boolean;
  cleanupMode?: HookItem["cleanupMode"];
  cleanupPrompt?: string;
  cleanupCode?: string;
  cleanupSteps?: HookItem["cleanupSteps"];
  targetEndpointId?: string;
  targetEventId?: string;
}

/**
 * Rejects obvious simple single-field form/UI state wrappers (e.g. `useEmail`,
 * `usePassword`, `useError`, `useLoading`, `useIsOpen`) when placed on a
 * shared `HookNode` with no custom logic/steps/code/prompt/actions.
 */
const SIMPLE_LOCAL_STATE_HOOK_NAME_RE =
  /^use(?:email|password|confirmpassword|newpassword|currentpassword|username|displayname|fullname|firstname|lastname|name|phone|bio|title|description|error|errormessage|success|message|messagetext|inputtext|searchinput|searchquery|query|filter|filtertext|draft|drafttext|text|value|val|count|counter|loading|isloading|submitting|issubmitting|pending|ispending|open|isopen|closed|isclosed|visible|isvisible|show|modalopen|dialogopen|draweropen|selected|activetab|tab|step|page|checked|ischecked|enabled|isenabled|disabled|isdisabled|dirty|touched|focused|hovered|expanded|collapsed|flag|toggle)$/i;

export function isTrivialStateWrapperHook(hook: {
  name?: string;
  hookType?: HookItem["hookType"];
  actionSteps?: ReadonlyArray<unknown>;
  code?: string;
  prompt?: string;
  actions?: ReadonlyArray<unknown>;
}): boolean {
  const hookType = hook.hookType ?? "custom";
  if (hookType !== "custom") return false;
  const name = typeof hook.name === "string" ? hook.name.trim() : "";
  if (!SIMPLE_LOCAL_STATE_HOOK_NAME_RE.test(name)) return false;
  const hasSteps = Array.isArray(hook.actionSteps) && hook.actionSteps.length > 0;
  const hasCode = typeof hook.code === "string" && hook.code.trim().length > 0;
  const hasPrompt = typeof hook.prompt === "string" && hook.prompt.trim().length > 0;
  const hasActions = Array.isArray(hook.actions) && hook.actions.length > 0;
  return !hasSteps && !hasCode && !hasPrompt && !hasActions;
}

/**
 * Normalizes and builds a `HookItem` while enforcing `@workspace/canvas` scope rules
 * and preserving extended fields (`logicMode: "steps"`, `effectTrigger`, cleanup).
 */
export function buildNormalizedHookItem(
  input: HookItemDraftInput,
  scope: AnyHookScope,
  existingHook?: HookItem,
): { ok: true; hook: HookItem } | { ok: false; error: string } {
  const hookType: HookItem["hookType"] =
    input.hookType ?? existingHook?.hookType ?? "custom";

  if (!canUseHookInScope(hookType, scope)) {
    const hint =
      scope === "app" || scope === "zone"
        ? `HookNode (${scope} scope) only supports "custom", "useSyncExternalStore", and "useContext". Put component-local hooks like "${hookType}" in WebPage \`localHooks\` or PageSection \`localHooks\` instead.`
        : `Hook type "${hookType}" is not allowed at "${scope}" scope.`;
    return { ok: false, error: hint };
  }

  const effectiveShareMode =
    scope === "section" || scope === "page"
      ? undefined
      : resolveEffectiveShareMode(
          {
            name: input.name,
            hookType,
            shareMode: input.shareMode ?? existingHook?.shareMode,
            targetEndpointId:
              input.targetEndpointId ?? existingHook?.targetEndpointId,
          },
          scope,
        );

  const rawLogicMode = input.logicMode ?? existingHook?.logicMode;
  const builderLogicMode =
    rawLogicMode === "natural_language" || rawLogicMode === "code"
      ? rawLogicMode
      : undefined;

  const base = buildHookItem({
    id: input.id ?? existingHook?.id,
    name: input.name,
    hookType,
    ...(effectiveShareMode ? { shareMode: effectiveShareMode } : {}),
    description: input.description ?? existingHook?.description,
    valueType: input.valueType ?? existingHook?.valueType,
    setterName: input.setterName ?? existingHook?.setterName,
    initialValue: input.initialValue ?? existingHook?.initialValue,
    deps: input.deps ?? existingHook?.deps,
    providerName: input.providerName ?? existingHook?.providerName,
    actions: input.actions
      ? mergeNamedItemsByIdOrName(existingHook?.actions || [], input.actions)
      : existingHook?.actions,
    inputParams: input.inputParams
      ? mergeNamedItemsByIdOrName(
          existingHook?.inputParams || [],
          input.inputParams,
        )
      : existingHook?.inputParams,
    returnSchema: input.returnSchema
      ? mergeNamedItemsByIdOrName(
          existingHook?.returnSchema || [],
          input.returnSchema,
        )
      : existingHook?.returnSchema,
    logicMode: builderLogicMode,
    prompt: input.prompt ?? existingHook?.prompt,
    code: input.code ?? existingHook?.code,
    targetEndpointId: input.targetEndpointId ?? existingHook?.targetEndpointId,
    targetEventId: input.targetEventId ?? existingHook?.targetEventId,
  });

  const effectTrigger = input.effectTrigger ?? existingHook?.effectTrigger;
  const actionSteps = input.actionSteps ?? existingHook?.actionSteps;
  const effectiveLogicMode =
    rawLogicMode ??
    (Array.isArray(actionSteps) && actionSteps.length > 0 && !input.code && !input.prompt
      ? ("steps" as const)
      : undefined);
  const hasCleanup = input.hasCleanup ?? existingHook?.hasCleanup;
  const cleanupMode = input.cleanupMode ?? existingHook?.cleanupMode;
  const cleanupPrompt = input.cleanupPrompt ?? existingHook?.cleanupPrompt;
  const cleanupCode = input.cleanupCode ?? existingHook?.cleanupCode;
  const cleanupSteps = input.cleanupSteps ?? existingHook?.cleanupSteps;

  if (Array.isArray(actionSteps)) {
    const stepValidation = validateHookActionSteps(hookType, actionSteps);
    if (!stepValidation.ok) {
      return { ok: false, error: stepValidation.error };
    }
  }

  const hook: HookItem = {
    ...base,
    ...(effectiveLogicMode ? { logicMode: effectiveLogicMode } : {}),
    ...(effectTrigger ? { effectTrigger } : {}),
    ...(actionSteps ? { actionSteps } : {}),
    ...(hasCleanup !== undefined ? { hasCleanup } : {}),
    ...(cleanupMode ? { cleanupMode } : {}),
    ...(cleanupPrompt !== undefined ? { cleanupPrompt } : {}),
    ...(cleanupCode !== undefined ? { cleanupCode } : {}),
    ...(cleanupSteps ? { cleanupSteps } : {}),
  };

  if (scope === "section" || scope === "page") {
    delete hook.shareMode;
  }

  return { ok: true, hook };
}

/**
 * Validates `define_hook` steps inside a `HookItem`'s `actionSteps[]`.
 * Mirrors `HookConfig.tsx` (`allowDefineHook={hook.hookType === "custom"}`) and
 * `DefineHookStep.tsx` (`getAllowedHookTypesForScope("page").filter(e => e.type !== "custom")`).
 */
export function validateHookActionSteps(
  parentHookType: HookItem["hookType"],
  steps: ReadonlyArray<Record<string, unknown>>,
): { ok: true } | { ok: false; error: string } {
  for (const step of steps) {
    if (!step || typeof step !== "object") continue;
    if (step.type === "define_hook") {
      if (parentHookType !== "custom") {
        return {
          ok: false,
          error: `Step type "define_hook" is only allowed inside a "custom" hook's actionSteps (got hookType "${parentHookType}").`,
        };
      }
      const defineHookType =
        typeof step.defineHookType === "string" && step.defineHookType.trim()
          ? step.defineHookType.trim()
          : "useState";
      if (!canUseHookInScope(defineHookType, "page") || defineHookType === "custom") {
        return {
          ok: false,
          error: `Invalid defineHookType "${defineHookType}" in define_hook step: must be a built-in page-allowed React hook (e.g. "useState", "useReducer", "useRef", "useMemo", "useCallback", "useEffect", "useContext").`,
        };
      }
    }
    for (const nestedKey of ["thenSteps", "elseSteps", "loopSteps", "trySteps", "catchSteps"] as const) {
      const nested = step[nestedKey];
      if (Array.isArray(nested)) {
        const res = validateHookActionSteps(
          parentHookType,
          nested as ReadonlyArray<Record<string, unknown>>,
        );
        if (!res.ok) return res;
      }
    }
  }
  return { ok: true };
}

/**
 * Builds `HookNode` data using `@workspace/canvas` `buildHookData` while preserving
 * full `HookItem[]` typing (including `logicMode: "steps"` and cleanup fields).
 */
export function buildHookNodeDataPayload(input: {
  label?: string;
  scope?: HookScope;
  targetWebAppId?: string;
  zoneId?: string;
  description?: string;
  hooks: HookItem[];
}) {
  const base = buildHookData({
    label: input.label,
    scope: input.scope,
    targetWebAppId: input.targetWebAppId,
    zoneId: input.zoneId,
    description: input.description,
    hooks: [],
  });
  return {
    ...base,
    reactHooks: input.hooks,
  };
}

export function resolveConnectedWebAppIdForPage(
  pageNode: NodeLike,
  nodes: readonly NodeLike[],
  edges: readonly EdgeLike[],
): string | undefined {
  if (typeof pageNode.data?.targetWebAppId === "string" && pageNode.data.targetWebAppId) {
    return pageNode.data.targetWebAppId;
  }
  if (typeof pageNode.data?.parentId === "string" && pageNode.data.parentId) {
    return pageNode.data.parentId;
  }
  const appEdge = edges.find(
    (e) =>
      (e.source === pageNode.id || e.target === pageNode.id) &&
      nodes.some(
        (n) => n.type === "webApp" && (n.id === e.source || n.id === e.target),
      ),
  );
  if (!appEdge) return undefined;
  return appEdge.source === pageNode.id ? appEdge.target : appEdge.source;
}

/**
 * Mirrors `SectionHooksStrip.tsx` visibility rules for whether a `HookNode` is
 * accessible from a `WebPageNode` (app-wide or matching `zoneId` within the same `webApp`).
 */
export function isHookNodeAccessibleToPage(
  hookNode: NodeLike,
  pageNode: NodeLike,
  nodes: readonly NodeLike[],
  edges: readonly EdgeLike[],
): { allowed: true; scope: HookScope } | { allowed: false; reason: string } {
  const scope: HookScope = hookNode.data?.scope === "app" ? "app" : "zone";
  const hookAppId =
    typeof hookNode.data?.targetWebAppId === "string" && hookNode.data.targetWebAppId
      ? hookNode.data.targetWebAppId
      : undefined;
  const pageAppId = resolveConnectedWebAppIdForPage(pageNode, nodes, edges);

  if (hookAppId && pageAppId && hookAppId !== pageAppId) {
    return {
      allowed: false,
      reason: `HookNode "${hookNode.id}" belongs to WebApp "${hookAppId}", not "${pageAppId}".`,
    };
  }

  if (scope === "app") {
    return { allowed: true, scope };
  }

  const hookZoneId =
    typeof hookNode.data?.zoneId === "string" && hookNode.data.zoneId
      ? hookNode.data.zoneId
      : undefined;
  const pageZoneId =
    typeof pageNode.data?.zoneId === "string" && pageNode.data.zoneId
      ? pageNode.data.zoneId
      : undefined;

  if (!hookZoneId) {
    return {
      allowed: false,
      reason: `Zone-scoped HookNode "${hookNode.id}" has no zoneId configured.`,
    };
  }
  if (!pageZoneId || hookZoneId !== pageZoneId) {
    return {
      allowed: false,
      reason: `Zone-scoped HookNode "${hookNode.id}" (zone="${hookZoneId}") can only be included in pages in the same zone (page zone="${pageZoneId || "none"}"). Promote the hook to "app" scope to share across zones.`,
    };
  }

  return { allowed: true, scope };
}

/**
 * Adds/updates a `SectionHookRef` on a `WebPage` section and ensures the
 * `hook-reference` edge (`hook-out-<hookId>` -> `section-hook-in:<sectionId>:<hookId>`) exists.
 */
export async function syncHookRefToPageSection(params: {
  convex: ConvexHttpClient;
  projectId: string;
  pageNode: CanvasNodeRecord;
  sectionId: string;
  hookNode: CanvasNodeRecord;
  hookItem: HookItem;
  nodes: readonly NodeLike[];
  edges: readonly EdgeLike[];
}): Promise<{
  ok: boolean;
  message: string;
  edgeId?: string;
  sectionId: string;
  hookScope?: HookScope;
}> {
  const { convex, projectId, pageNode, sectionId, hookNode, hookItem, nodes, edges } =
    params;

  const access = isHookNodeAccessibleToPage(hookNode, pageNode, nodes, edges);
  if (!access.allowed) {
    return { ok: false, message: access.reason, sectionId };
  }

  const rawSections = Array.isArray(pageNode.data?.sections)
    ? (pageNode.data.sections as Array<Record<string, unknown>>)
    : [];
  const secIdx = rawSections.findIndex((s) => s?.id === sectionId);
  if (secIdx === -1) {
    return {
      ok: false,
      message: `Section "${sectionId}" not found on WebPage "${pageNode.id}".`,
      sectionId,
    };
  }

  const targetSection = rawSections[secIdx]!;
  const existingRefs = Array.isArray(targetSection.hookRefs)
    ? (targetSection.hookRefs as Array<Record<string, unknown>>)
    : [];
  const refEntry = {
    hookNodeId: hookNode.id,
    hookId: hookItem.id,
    hookName: hookItem.name,
    hookType: hookItem.hookType,
    hookScope: access.scope,
  };
  const alreadyHasRef = existingRefs.some(
    (r) => r.hookNodeId === hookNode.id && r.hookId === hookItem.id,
  );
  const nextRefs = alreadyHasRef
    ? existingRefs.map((r) =>
        r.hookNodeId === hookNode.id && r.hookId === hookItem.id ? refEntry : r,
      )
    : [...existingRefs, refEntry];

  const nextSections = rawSections.map((s, idx) =>
    idx === secIdx ? { ...s, hookRefs: nextRefs } : s,
  );

  await convexPatchNodeData(convex, projectId, pageNode.id, {
    sections: nextSections,
  });
  if (pageNode.data) {
    pageNode.data.sections = nextSections as typeof pageNode.data.sections;
  }

  const sourceHandle = getHookOutHandle(hookItem.id);
  const targetHandle = getSectionHookInHandle(sectionId, hookItem.id);
  const wireRes = await applyConnectionWithEffects({
    convex,
    projectId,
    sourceNodeId: hookNode.id,
    targetNodeId: pageNode.id,
    sourceHandle,
    targetHandle,
    extraEdgeData: {
      hookId: hookItem.id,
      hookName: hookItem.name,
      hookType: hookItem.hookType,
      hookScope: access.scope,
      sectionId,
    },
  });

  return {
    ok: wireRes.ok,
    message: wireRes.message,
    edgeId: wireRes.edgeId,
    sectionId,
    hookScope: access.scope,
  };
}
