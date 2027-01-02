import { ConvexHttpClient } from "convex/browser";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import {
  describeStoreFieldActions,
  getActionStepTypeMismatches,
  type BackendNode,
  type HookItem,
  type NodeLike,
  type PageSection,
  type ValidationEndpointLike,
  type ValidationNodeLike,
} from "@workspace/canvas";
import type { CanvasContextReference } from "@workspace/types";
import type { CachedWebPageSlices } from "../../../state";
import type { FetchedCanvasElements, FetchedCanvasNode } from "../../../utils";
import {
  collectUnrenderedEntries,
  formatActionStepSummary,
  formatCompactRecord,
} from "../../../utils/canvasNodeFormatting";
import { collectActionStepMappingWarnings } from "./sectionInputNormalization";

export type WebPageSliceKind =
  | "sections"
  | "actions"
  | "componentBindings"
  | "hooks"
  | "realtimeConnections";

export interface WebPageSliceFilter {
  sectionId?: string;
  sectionNames?: string[];
  names?: string[];
  ids?: string[];
  search?: string;
  includeAll?: boolean;
}

interface RawWebPageDetailsResult {
  sections?: Array<{
    sectionId: string;
    name: string;
    order?: number;
    renderMode?: string;
    loadStrategy?: string;
    description?: string;
    uiPrompt?: string;
    title?: string;
    libraries?: string[];
    stateObjects?: Array<Record<string, unknown>>;
    hookRefs?: Array<Record<string, unknown>>;
    separateUiAndCode?: boolean;
  }>;
  actions?: Array<{
    actionId: string;
    sectionId?: string;
    data: Record<string, unknown>;
  }>;
  componentBindings?: Array<{
    bindingId: string;
    sectionId: string;
    order?: number;
    data: Record<string, unknown>;
  }>;
  hooks?: Array<{
    hookId: string;
    scope: "page" | "section";
    sectionId?: string;
    data: Record<string, unknown>;
  }>;
  realtimeConnections?: Array<{
    connectionId: string;
    data: Record<string, unknown>;
  }>;
}

const COMPACT_SLICE_ITEM_LIMIT = 6;

function buildHydratedDataFromDetails(
  existingData: Record<string, unknown>,
  details: RawWebPageDetailsResult,
  include?: readonly WebPageSliceKind[],
): Record<string, unknown> {
  const rawSections = details.sections ?? [];
  const rawActions = details.actions ?? [];
  const rawBindings = details.componentBindings ?? [];
  const rawHooks = details.hooks ?? [];
  const rawRealtime = details.realtimeConnections ?? [];

  if (
    rawSections.length === 0 &&
    rawActions.length === 0 &&
    rawBindings.length === 0 &&
    rawHooks.length === 0 &&
    rawRealtime.length === 0
  ) {
    return existingData;
  }

  const includeSet = include && include.length > 0 ? new Set(include) : null;
  const hasActions = !includeSet || includeSet.has("actions");
  const hasBindings = !includeSet || includeSet.has("componentBindings");
  const hasHooks = !includeSet || includeSet.has("hooks");
  const hasRealtime = !includeSet || includeSet.has("realtimeConnections");
  const prevSections = Array.isArray(existingData.sections)
    ? (existingData.sections as Array<Record<string, unknown>>)
    : [];
  const prevSecById = new Map(
    prevSections
      .filter((s) => typeof s.id === "string")
      .map((s) => [String(s.id), s]),
  );

  const sections = rawSections
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((sec) => {
      const prevSec = prevSecById.get(sec.sectionId);
      return {
        id: sec.sectionId,
        name: sec.name,
        order: sec.order,
        renderMode: sec.renderMode,
        loadStrategy: sec.loadStrategy,
        description: sec.description,
        uiPrompt: sec.uiPrompt,
        title: sec.title,
        libraries: sec.libraries,
        stateObjects: sec.stateObjects,
        hookRefs: sec.hookRefs,
        separateUiAndCode: sec.separateUiAndCode,
        actions: hasActions
          ? rawActions
              .filter((a) => a.sectionId === sec.sectionId)
              .map((a) => ({ ...a.data, id: a.actionId }))
          : Array.isArray(prevSec?.actions)
            ? prevSec.actions
            : [],
        componentBindings: hasBindings
          ? rawBindings
              .filter((b) => b.sectionId === sec.sectionId)
              .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
              .map((b) => ({ ...b.data, id: b.bindingId }))
          : Array.isArray(prevSec?.componentBindings)
            ? prevSec.componentBindings
            : [],
        localHooks: hasHooks
          ? rawHooks
              .filter((h) => h.scope === "section" && h.sectionId === sec.sectionId)
              .map((h) => ({ ...h.data, id: h.hookId }))
          : Array.isArray(prevSec?.localHooks)
            ? prevSec.localHooks
            : [],
      };
    });

  const pageEvents = hasActions
    ? rawActions
        .filter((a) => !a.sectionId)
        .map((a) => ({ ...a.data, id: a.actionId }))
    : undefined;
  const pageHooks = hasHooks
    ? rawHooks
        .filter((h) => h.scope === "page")
        .map((h) => ({ ...h.data, id: h.hookId }))
    : undefined;
  const realtimeConnections = hasRealtime
    ? rawRealtime.map((r) => ({
        ...r.data,
        id: r.connectionId,
      }))
    : undefined;

  return {
    ...existingData,
    ...(sections.length > 0 ? { sections } : {}),
    ...(pageEvents && pageEvents.length > 0 ? { events: pageEvents } : {}),
    ...(pageHooks && pageHooks.length > 0 ? { localHooks: pageHooks } : {}),
    ...(realtimeConnections && realtimeConnections.length > 0
      ? { realtimeConnections }
      : {}),
  };
}

/**
 * Queries Convex `getWebPageDetails` for a single `webPage` node and falls back
 * cleanly to inline `node.data` when normalized rows are absent (e.g. in-memory tests).
 */
export async function loadHydratedWebPageData(params: {
  convex: ConvexHttpClient | null;
  projectId?: string;
  node: { nodeId: string; type?: string; data?: Record<string, unknown> };
  include?: WebPageSliceKind[];
  sectionId?: string;
}): Promise<Record<string, unknown>> {
  const existingData = (params.node.data ?? {}) as Record<string, unknown>;
  if (!params.convex || !params.projectId || params.node.type !== "webPage") {
    return existingData;
  }

  try {
    const details = (await params.convex.query(
      api.canvas.webpages.getWebPageDetails,
      {
        projectId: params.projectId as Id<"projects">,
        nodeId: params.node.nodeId,
        ...(params.include && params.include.length > 0
          ? { include: params.include }
          : {}),
        ...(params.sectionId?.trim()
          ? { sectionId: params.sectionId.trim() }
          : {}),
      },
    )) as RawWebPageDetailsResult | null;

    if (!details) return existingData;
    return buildHydratedDataFromDetails(existingData, details, params.include);
  } catch {
    return existingData;
  }
}

/**
 * Hydrates ONLY the explicitly requested `webPage` nodes inside a snapshot so
 * initial context stays lightweight while verification/detail inspection sees live data.
 */
export async function hydrateTargetedWebPagesInSnapshot<
  TNode extends { id?: string; nodeId?: string; type?: string; data?: Record<string, unknown> },
>(params: {
  convex: ConvexHttpClient | null;
  projectId?: string;
  nodes: readonly TNode[];
  targetNodeIds: ReadonlySet<string>;
  force?: boolean;
  include?: WebPageSliceKind[];
}): Promise<TNode[]> {
  if (!params.convex || !params.projectId || params.targetNodeIds.size === 0) {
    return [...params.nodes];
  }

  const hydratedMap = new Map<string, Record<string, unknown>>();
  const targets = params.nodes.filter((n) => {
    const nid = n.nodeId || n.id || "";
    if (!nid || n.type !== "webPage" || !params.targetNodeIds.has(nid)) {
      return false;
    }
    if (params.force) return true;
    const secs = n.data?.sections;
    return !Array.isArray(secs) || secs.length === 0;
  });

  if (targets.length === 0) {
    return [...params.nodes];
  }

  await Promise.all(
    targets.map(async (node) => {
      const nid = node.nodeId || node.id || "";
      const nextData = await loadHydratedWebPageData({
        convex: params.convex,
        projectId: params.projectId,
        node: {
          nodeId: nid,
          type: node.type,
          data: node.data,
        },
        include: params.include,
      });
      hydratedMap.set(nid, nextData);
    }),
  );

  return params.nodes.map((node) => {
    const nid = node.nodeId || node.id || "";
    const nextData = hydratedMap.get(nid);
    return nextData ? { ...node, data: nextData } : node;
  });
}

export async function hydrateSnapshotWebPagesById(params: {
  convex: ConvexHttpClient | null;
  projectId?: string;
  snapshot: FetchedCanvasElements;
  targetNodeIds: ReadonlySet<string>;
  force?: boolean;
}): Promise<FetchedCanvasElements> {
  const nextNodes = await hydrateTargetedWebPagesInSnapshot<FetchedCanvasNode>({
    convex: params.convex,
    projectId: params.projectId,
    nodes: params.snapshot.rawNodes,
    targetNodeIds: params.targetNodeIds,
    force: params.force,
  });
  return {
    ...params.snapshot,
    rawNodes: nextNodes,
  };
}

function normalizeToken(val: unknown): string {
  return typeof val === "string" ? val.trim().toLowerCase() : "";
}

function matchesItemFilter(
  candidate: {
    id?: string;
    names: Array<string | undefined>;
    searchableFields: Array<unknown>;
  },
  filter: WebPageSliceFilter,
): boolean {
  if (filter.includeAll) return true;
  const idSet = filter.ids?.length
    ? new Set(filter.ids.map((i) => i.trim()).filter(Boolean))
    : null;
  const nameSet = filter.names?.length
    ? new Set(filter.names.map((n) => n.trim().toLowerCase()).filter(Boolean))
    : null;
  const searchQ = filter.search?.trim().toLowerCase() || "";

  if (idSet && candidate.id && idSet.has(candidate.id)) {
    return true;
  }
  if (
    nameSet &&
    candidate.names.some((n) => {
      const norm = normalizeToken(n);
      return norm && nameSet.has(norm);
    })
  ) {
    return true;
  }
  if (idSet || nameSet) {
    if (!searchQ) return false;
  }
  if (searchQ) {
    const haystack = candidate.searchableFields
      .map((f) => (typeof f === "string" ? f : JSON.stringify(f ?? "")))
      .join(" ")
      .toLowerCase();
    return haystack.includes(searchQ);
  }
  return true;
}

function hasExplicitFilter(filter: WebPageSliceFilter): boolean {
  return Boolean(
    filter.sectionId?.trim() ||
      (filter.sectionNames && filter.sectionNames.length > 0) ||
      (filter.names && filter.names.length > 0) ||
      (filter.ids && filter.ids.length > 0) ||
      filter.search?.trim(),
  );
}

function resolveFilteredSections(
  sections: PageSection[],
  filter: WebPageSliceFilter,
): PageSection[] {
  if (filter.includeAll) return sections;
  const targetId = filter.sectionId?.trim();
  const nameSet = filter.sectionNames?.length
    ? new Set(filter.sectionNames.map((s) => s.trim().toLowerCase()).filter(Boolean))
    : null;
  if (!targetId && !nameSet) return sections;
  return sections.filter((sec) => {
    if (targetId && sec.id === targetId) return true;
    if (nameSet && nameSet.has(sec.name.trim().toLowerCase())) return true;
    return false;
  });
}

function applySliceDisplayPolicy<T>(params: {
  allItems: T[];
  matchedItems: T[];
  filter: WebPageSliceFilter;
  sliceLabel: string;
  pageLabel: string;
  formatFull: (item: T) => string;
  formatCompact: (item: T) => string;
}): string {
  const {
    allItems,
    matchedItems,
    filter,
    sliceLabel,
    pageLabel,
    formatFull,
    formatCompact,
  } = params;

  if (allItems.length === 0) {
    return `No ${sliceLabel} found on "${pageLabel}".`;
  }

  if (filter.includeAll) {
    return [
      `All ${allItems.length} ${sliceLabel} on "${pageLabel}":`,
      ...allItems.map(formatFull),
    ].join("\n");
  }

  const explicit = hasExplicitFilter(filter);
  if (explicit) {
    if (matchedItems.length === 0) {
      return [
        `No ${sliceLabel} matched your filter on "${pageLabel}" (${allItems.length} total). Available ${sliceLabel}:`,
        ...allItems.slice(0, 25).map(formatCompact),
        allItems.length > 25 ? `... (+${allItems.length - 25} more)` : "",
      ]
        .filter(Boolean)
        .join("\n");
    }
    return [
      `Showing ${matchedItems.length} of ${allItems.length} ${sliceLabel} on "${pageLabel}" matching filter (pass \`includeAll: true\` or different \`names\`/\`search\` to inspect others):`,
      ...matchedItems.map(formatFull),
    ].join("\n");
  }

  if (allItems.length <= COMPACT_SLICE_ITEM_LIMIT) {
    return [
      `${allItems.length} ${sliceLabel} on "${pageLabel}":`,
      ...allItems.map(formatFull),
    ].join("\n");
  }

  return [
    `Found ${allItems.length} ${sliceLabel} on "${pageLabel}". Showing compact index (re-call with \`names\`, \`ids\`, \`search\`, or \`sectionNames\` to inspect 1–3 specific items, or pass \`includeAll: true\` if all ${allItems.length} are required):`,
    ...allItems.map(formatCompact),
  ].join("\n");
}

function formatSliceFieldSource(src: unknown): string {
  if (!src || typeof src !== "object") return "?";
  const s = src as Record<string, unknown>;
  switch (s.kind) {
    case "literal":
      return JSON.stringify(s.value ?? "");
    case "state_var":
      return s.storeName
        ? `${String(s.storeName)}.${String(s.stateKey || "")}`
        : `state.${String(s.stateKey || "")}`;
    case "prev_response":
      return `prev(${String(s.stepId || "?")}).${String(s.fieldPath || "")}`;
    case "event_target":
      return `e.${String(s.targetRef || "currentTarget")}.${String(s.propPath || "value")}`;
    case "route_param":
      return `params.${String(s.paramName || "")}`;
    case "query_param":
      return `query.${String(s.paramName || "")}`;
    case "local_storage":
      return `localStorage.${String(s.key || "")}`;
    case "session_storage":
      return `sessionStorage.${String(s.key || "")}`;
    case "cookie":
      return `cookie.${String(s.cookieName || "")}`;
    case "auth_token":
      return "auth.token";
    case "realtime_payload":
      return `stream.${String(s.fieldPath || "payload")}`;
    default:
      return String(s.kind || "?");
  }
}

function summarizeActionSteps(steps: unknown, includeBindings = false): string {
  if (!Array.isArray(steps) || steps.length === 0) return "none";
  return steps
    .map((raw) => {
      if (!raw || typeof raw !== "object") return "step";
      const st = raw as Record<string, unknown>;
      const t = typeof st.type === "string" ? st.type : "step";
      if (includeBindings) {
        const summary = formatActionStepSummary(st);
        const idVal = typeof st.id === "string" && st.id ? st.id : "";
        if (!idVal) return summary;
        if (summary.startsWith(t)) {
          return `${t}#${idVal}${summary.slice(t.length)}`;
        }
        return `${summary}#${idVal}`;
      }
      if (t === "hook_call") {
        const target =
          (typeof st.hookSetterName === "string" && st.hookSetterName) ||
          (typeof st.hookName === "string" && st.hookName) ||
          "hook";
        const mode = typeof st.hookCallMode === "string" ? `(${st.hookCallMode})` : "";
        return `hook_call ${target}${mode}`;
      }
      if (t === "state_mutation") {
        const key = typeof st.stateKey === "string" ? st.stateKey : "state";
        const op =
          (typeof st.stateActionName === "string" && st.stateActionName) ||
          (typeof st.stateUpdateType === "string" && st.stateUpdateType) ||
          "set";
        return `state_mutation(${key}.${op})`;
      }
      if (t === "auth") {
        const op = typeof st.authOperation === "string" ? st.authOperation : "auth";
        return `auth(${op})`;
      }
      if (t === "api_call") {
        const m = typeof st.method === "string" ? st.method.toUpperCase() : "";
        const r =
          (typeof st.route === "string" && st.route) ||
          (typeof st.url === "string" && st.url) ||
          "";
        return [t, m, r].filter(Boolean).join(" ");
      }
      if (t === "navigation" && typeof st.targetRoute === "string") {
        return `navigation ${st.targetRoute}`;
      }
      return t;
    })
    .join(" -> ");
}

export type WebPageToolSliceType =
  | "sections"
  | "hooks"
  | "actions"
  | "componentBindings"
  | "realtime";

export const ALL_WEBPAGE_SLICE_KINDS: readonly WebPageSliceKind[] = [
  "sections",
  "actions",
  "componentBindings",
  "hooks",
  "realtimeConnections",
];

/**
 * Overlays valid cached WebPage slices onto an unhydrated snapshot in memory
 * when `canvasRevision` matches, avoiding redundant Convex queries.
 */
export function applyWebPageSliceCacheToSnapshot(
  snapshot: FetchedCanvasElements,
  cache: Record<string, CachedWebPageSlices> | undefined,
  currentRevision?: number,
): FetchedCanvasElements {
  if (!cache || Object.keys(cache).length === 0) return snapshot;
  let changed = false;
  const nextNodes = snapshot.rawNodes.map((n) => {
    if (n.type !== "webPage") return n;
    const entry = cache[n.nodeId];
    if (!entry) return n;
    if (
      currentRevision !== undefined &&
      entry.revision !== undefined &&
      entry.revision !== currentRevision
    ) {
      return n;
    }
    changed = true;
    return {
      ...n,
      data: {
        ...(n.data ?? {}),
        ...entry.data,
      } as FetchedCanvasNode["data"],
    };
  });
  return changed ? { ...snapshot, rawNodes: nextNodes } : snapshot;
}

/**
 * Produces a minimal 1-line-per-page index of already-cached sections & item counts
 * so orchestrators know exact `sectionId`s without dumping full slices into prompts.
 */
export function formatCompactWebPageCacheIndex(
  snapshot: FetchedCanvasElements | undefined,
  targetPageIds?: ReadonlySet<string>,
): string {
  if (!snapshot) return "";
  const pages = snapshot.rawNodes.filter(
    (n) =>
      n.type === "webPage" &&
      (!targetPageIds?.size || targetPageIds.has(n.nodeId)) &&
      Array.isArray(n.data?.sections) &&
      (n.data.sections as unknown[]).length > 0,
  );
  if (pages.length === 0) return "";
  const lines = pages.map((p) => {
    const label = String(p.data?.route || p.data?.label || p.nodeId);
    const secs = (p.data?.sections as PageSection[]).map((s) => {
      const h = (s.localHooks?.length ?? 0) + (s.hookRefs?.length ?? 0);
      const a = s.actions?.length ?? 0;
      const c = s.componentBindings?.length ?? 0;
      const st = s.stateObjects?.length ?? 0;
      return `"${s.name}"(id=${s.id}, hooks=${h}, actions=${a}, components=${c}, states=${st})`;
    });
    return `- ${label} (${p.nodeId}): sections=[${secs.join(", ")}]`;
  });
  return `\n\nCACHED WEBPAGE SECTION INDEX (fetch filtered items with \`get_webpage_*\` tools if needed):\n${lines.join("\n")}`;
}

/**
 * Resolves ONLY the exact `@`-mentioned WebPage sub-items (section, action, actionStep,
 * component, or state/hook) from the cached/hydrated snapshot so subagents receive exact IDs
 * and current item config directly without calling `get_webpage_*` to search the whole page.
 */
export function formatReferencedWebPageSubItemDetails(
  snapshot: FetchedCanvasElements | undefined,
  referencedEntities: readonly CanvasContextReference[] | undefined,
): string {
  if (!snapshot || !referencedEntities || referencedEntities.length === 0) {
    return "";
  }
  const webPagesById = new Map(
    snapshot.rawNodes
      .filter((n) => n.type === "webPage")
      .map((n) => [n.nodeId, n]),
  );
  const blocks: string[] = [];

  for (const ref of referencedEntities) {
    if (ref.kind !== "subItem") continue;
    const page = webPagesById.get(ref.parentNodeId);
    if (!page) continue;
    const sections = Array.isArray(page.data?.sections)
      ? (page.data.sections as PageSection[])
      : [];
    if (sections.length === 0) continue;

    const ancestorSet = new Set(ref.ancestorIds ?? []);
    const candidateSections =
      ref.subKind === "section"
        ? sections.filter((s) => s.id === ref.id || s.name === ref.name)
        : sections.some((s) => ancestorSet.has(s.id))
          ? sections.filter((s) => ancestorSet.has(s.id))
          : sections;

    if (ref.subKind === "sectionAction" || ref.subKind === "actionStep") {
      for (const sec of candidateSections) {
        const actions = Array.isArray(sec.actions) ? sec.actions : [];
        const matchedAction =
          ref.subKind === "sectionAction"
            ? actions.find((a) => a.id === ref.id || a.name === ref.name)
            : actions.find(
                (a) =>
                  ancestorSet.has(a.id) ||
                  (Array.isArray(a.actionSteps) &&
                    a.actionSteps.some(
                      (st) => (st as { id?: string }).id === ref.id,
                    )),
              );
        if (!matchedAction) continue;
        blocks.push(
          `- Referenced Action on "${ref.parentNodeName}" (webPageNodeId="${ref.parentNodeId}", sectionId="${sec.id}", sectionName="${sec.name}", actionId="${matchedAction.id}", name="${matchedAction.name}", event="${matchedAction.event || "click"}"):\n  actionSteps=${JSON.stringify(matchedAction.actionSteps ?? [])}`,
        );
        break;
      }
      continue;
    }

    if (ref.subKind === "sectionComponent") {
      for (const sec of candidateSections) {
        const comps = Array.isArray(sec.componentBindings)
          ? sec.componentBindings
          : [];
        const matchedComp = comps.find(
          (c) => c.id === ref.id || c.name === ref.name,
        );
        if (!matchedComp) continue;
        blocks.push(
          `- Referenced Component on "${ref.parentNodeName}" (webPageNodeId="${ref.parentNodeId}", sectionId="${sec.id}", componentId="${matchedComp.id}"): ${JSON.stringify(matchedComp)}`,
        );
        break;
      }
      continue;
    }

    if (ref.subKind === "sectionState") {
      for (const sec of candidateSections) {
        const states = Array.isArray(sec.stateObjects) ? sec.stateObjects : [];
        const matchedState = states.find(
          (s) => s.id === ref.id || s.name === ref.name,
        );
        if (matchedState) {
          blocks.push(
            `- Referenced State on "${ref.parentNodeName}" (webPageNodeId="${ref.parentNodeId}", sectionId="${sec.id}", stateId="${matchedState.id}"): ${JSON.stringify(matchedState)}`,
          );
          break;
        }
        const hooks = Array.isArray(sec.localHooks) ? sec.localHooks : [];
        const matchedHook = hooks.find(
          (h) => h.id === ref.id || h.name === ref.name,
        );
        if (matchedHook) {
          blocks.push(
            `- Referenced Hook on "${ref.parentNodeName}" (webPageNodeId="${ref.parentNodeId}", sectionId="${sec.id}", hookId="${matchedHook.id}"): ${JSON.stringify(matchedHook)}`,
          );
          break;
        }
      }
      continue;
    }

    if (ref.subKind === "section") {
      const sec = candidateSections[0];
      if (sec) {
        const hookNames = (sec.localHooks ?? []).map((h) => `${h.name}(${h.id})`);
        const actionNames = (sec.actions ?? []).map((a) => `${a.name}(${a.id})`);
        const compNames = (sec.componentBindings ?? []).map(
          (c) => `${c.name || c.componentType}(${c.id})`,
        );
        blocks.push(
          `- Referenced Section "${sec.name}" (webPageNodeId="${ref.parentNodeId}", sectionId="${sec.id}"): hooks=[${hookNames.join(", ")}], actions=[${actionNames.join(", ")}], components=[${compNames.join(", ")}]`,
        );
      }
    }
  }

  return blocks.length > 0
    ? `\n\nREFERENCED WEBPAGE TARGET DETAILS (exact pre-resolved target IDs/config — edit directly without re-fetching all items):\n${blocks.join("\n")}`
    : "";
}

/**
 * Fetches and formats ONLY the requested WebPage slice on demand with optional
 * item-level filtering and `includeAll` bypass, reading from `state.webPageSliceCache`
 * when `revision` matches and all needed slices are already cached.
 */
export async function fetchAndFormatWebPageSlice(params: {
  convex: ConvexHttpClient | null;
  projectId?: string;
  node: FetchedCanvasNode | NodeLike;
  slice: WebPageToolSliceType;
  filter: WebPageSliceFilter;
  cache?: Record<string, CachedWebPageSlices>;
  revision?: number;
  onHydrated?: (nodeId: string, entry: CachedWebPageSlices) => void;
  allNodes?: readonly (BackendNode | ValidationNodeLike | NodeLike)[];
  endpoints?: readonly ValidationEndpointLike[];
}): Promise<string> {
  const nid = "nodeId" in params.node ? params.node.nodeId : params.node.id;
  const rawData = (params.node.data ?? {}) as Record<string, unknown>;
  const pageLabel =
    (typeof rawData.route === "string" && rawData.route) ||
    (typeof rawData.label === "string" && rawData.label) ||
    nid;

  const includeMap: Record<WebPageToolSliceType, WebPageSliceKind[]> = {
    sections: ["sections"],
    hooks: ["sections", "hooks"],
    actions: ["sections", "actions"],
    componentBindings: ["sections", "componentBindings"],
    realtime: ["realtimeConnections"],
  };
  const neededSlices = includeMap[params.slice];
  const existingEntry = params.cache?.[nid];
  const cacheRevisionMatches =
    existingEntry !== undefined &&
    (params.revision === undefined ||
      existingEntry.revision === undefined ||
      existingEntry.revision === params.revision);
  const cacheHasAllSlices =
    cacheRevisionMatches &&
    neededSlices.every((s) => existingEntry.slices.includes(s));

  let data: Record<string, unknown>;
  if (cacheHasAllSlices) {
    data = { ...rawData, ...existingEntry.data };
  } else {
    const baseData = cacheRevisionMatches
      ? { ...rawData, ...existingEntry.data }
      : rawData;
    data = await loadHydratedWebPageData({
      convex: params.convex,
      projectId: params.projectId,
      node: { nodeId: nid, type: params.node.type, data: baseData },
      include: neededSlices,
      sectionId: params.filter.includeAll ? undefined : params.filter.sectionId,
    });
    if (
      params.convex &&
      params.projectId &&
      (!params.filter.sectionId || params.filter.includeAll)
    ) {
      const mergedSlices = Array.from(
        new Set([
          ...(cacheRevisionMatches ? existingEntry.slices : []),
          ...neededSlices,
        ]),
      );
      params.onHydrated?.(nid, {
        revision: params.revision,
        slices: mergedSlices,
        data,
      });
    }
  }

  const sections = (Array.isArray(data.sections) ? data.sections : []) as PageSection[];
  const scopedSections = resolveFilteredSections(sections, params.filter);
  const sectionFilterActive =
    !params.filter.includeAll &&
    Boolean(
      params.filter.sectionId?.trim() ||
        (params.filter.sectionNames && params.filter.sectionNames.length > 0),
    );

  if (params.slice === "sections") {
    const matched = scopedSections.filter((sec) =>
      matchesItemFilter(
        {
          id: sec.id,
          names: [sec.name, sec.description],
          searchableFields: [
            sec.id,
            sec.name,
            sec.description,
            sec.renderMode,
            sec.loadStrategy,
            ...(sec.stateObjects ?? []).map((s) => s.name),
            ...(sec.hookRefs ?? []).map((h) => h.hookName || h.hookId),
          ],
        },
        params.filter,
      ),
    );
    return applySliceDisplayPolicy({
      allItems: sections,
      matchedItems: matched,
      filter: params.filter,
      sliceLabel: "sections",
      pageLabel,
      formatFull: (sec) => {
        const states = (sec.stateObjects ?? [])
          .map((s) => {
            const sExtras = collectUnrenderedEntries(
              s,
              new Set(["id", "name", "type"]),
            ).map(([k, v]) => `${k}=${formatCompactRecord(v)}`);
            return `${s.name}:${s.type || "any"}(${[`id="${s.id}"`, ...sExtras].join(", ")})`;
          })
          .join(", ");
        const refs = (sec.hookRefs ?? [])
          .map((r) => {
            const rExtras = collectUnrenderedEntries(
              r,
              new Set(["hookNodeId", "hookId", "hookName"]),
            ).map(([k, v]) => `${k}=${formatCompactRecord(v)}`);
            return `${r.hookName || r.hookId}(${[`hookNodeId="${r.hookNodeId}"`, `hookId="${r.hookId}"`, ...rExtras].join(", ")})`;
          })
          .join(", ");
        const secExtraPairs = collectUnrenderedEntries(
          sec,
          new Set(["id", "name", "renderMode", "loadStrategy", "stateObjects", "hookRefs", "localHooks", "actions", "componentBindings"]),
        ).map(([k, v]) => `${k}=${formatCompactRecord(v)}`);
        const extraLine = secExtraPairs.length > 0 ? `\n  extras: ${secExtraPairs.join(", ")}` : "";
        return `- section "${sec.name}" [sectionId="${sec.id}", renderMode=${sec.renderMode ?? "client"}, loadStrategy=${sec.loadStrategy ?? "eager"}]${states ? `\n  stateObjects: ${states}` : ""}${refs ? `\n  hookRefs: ${refs}` : ""}${extraLine}`;
      },
      formatCompact: (sec) =>
        `- "${sec.name}" [sectionId="${sec.id}", renderMode=${sec.renderMode ?? "client"}]`,
    });
  }

  if (params.slice === "hooks") {
    type HookEntry = {
      id: string;
      name: string;
      hookType: string;
      setterName?: string;
      valueType?: string;
      defaultValue?: unknown;
      effectTrigger?: string;
      scope: "page" | "section" | "hookRef";
      sectionId?: string;
      sectionName?: string;
      hookNodeId?: string;
    };
    const allHooks: HookEntry[] = [];
    const pageHooks = Array.isArray(data.localHooks)
      ? (data.localHooks as Array<Record<string, unknown>>)
      : [];
    for (const h of pageHooks) {
      allHooks.push({
        ...(h as Record<string, unknown>),
        id: String(h.id ?? ""),
        name: String(h.name ?? ""),
        hookType: String(h.hookType || "useState"),
        setterName: typeof h.setterName === "string" ? h.setterName : undefined,
        valueType: typeof h.valueType === "string" ? h.valueType : undefined,
        defaultValue: h.defaultValue,
        effectTrigger: typeof h.effectTrigger === "string" ? h.effectTrigger : undefined,
        scope: "page",
      });
    }
    for (const sec of sections) {
      for (const h of sec.localHooks ?? []) {
        allHooks.push({
          ...h,
          id: String(h.id ?? ""),
          name: String(h.name ?? ""),
          hookType: String(h.hookType || "useState"),
          setterName: "setterName" in h && typeof h.setterName === "string" ? h.setterName : undefined,
          valueType: "valueType" in h && typeof h.valueType === "string" ? h.valueType : undefined,
          defaultValue: "defaultValue" in h ? h.defaultValue : undefined,
          effectTrigger: "effectTrigger" in h && typeof h.effectTrigger === "string" ? h.effectTrigger : undefined,
          scope: "section",
          sectionId: sec.id,
          sectionName: sec.name,
        });
      }
      for (const ref of sec.hookRefs ?? []) {
        allHooks.push({
          ...ref,
          id: ref.hookId,
          name: ref.hookName || ref.hookId,
          hookType: ref.hookType || "custom",
          scope: "hookRef",
          sectionId: sec.id,
          sectionName: sec.name,
          hookNodeId: ref.hookNodeId,
        });
      }
    }

    const scopedIds = new Set(scopedSections.map((s) => s.id));
    const matched = allHooks.filter((h) => {
      if (sectionFilterActive && h.sectionId && !scopedIds.has(h.sectionId)) {
        return false;
      }
      return matchesItemFilter(
        {
          id: h.id,
          names: [h.name, h.setterName],
          searchableFields: [
            h.id,
            h.name,
            h.hookType,
            h.setterName,
            h.valueType,
            h.sectionName,
          ],
        },
        params.filter,
      );
    });

    return applySliceDisplayPolicy({
      allItems: allHooks,
      matchedItems: matched,
      filter: params.filter,
      sliceLabel: "hooks",
      pageLabel,
      formatFull: (h) => {
        const where =
          h.scope === "page"
            ? `scope=page`
            : `section="${h.sectionName}" (sectionId="${h.sectionId}")`;
        const extra = [
          `id="${h.id}"`,
          h.valueType ? `valueType="${h.valueType}"` : "",
          h.setterName ? `setter="${h.setterName}"` : "",
          h.defaultValue !== undefined
            ? `default=${JSON.stringify(h.defaultValue)}`
            : "",
          h.effectTrigger ? `trigger=${h.effectTrigger}` : "",
          h.hookNodeId ? `hookNodeId="${h.hookNodeId}"` : "",
          ...collectUnrenderedEntries(
            h,
            new Set(["id", "name", "hookType", "setterName", "valueType", "defaultValue", "effectTrigger", "scope", "sectionId", "sectionName", "hookNodeId", "hookScope"]),
          ).map(([k, v]) => `${k}=${formatCompactRecord(v)}`),
        ]
          .filter(Boolean)
          .join(", ");
        return `- ${h.name}:${h.hookType} [${where}] (${extra})`;
      },
      formatCompact: (h) =>
        `- ${h.name}:${h.hookType} [id="${h.id}"${h.sectionName ? `, section="${h.sectionName}"` : ", scope=page"}]`,
    });
  }

  if (params.slice === "actions") {
    type ActionEntry = {
      id: string;
      name: string;
      event: string;
      sectionId?: string;
      sectionName?: string;
      actionSteps?: unknown[];
      targetRoute?: string;
      timingConfig?: Record<string, unknown>;
      eventHandlerConfig?: Record<string, unknown>;
    };
    const allActions: ActionEntry[] = [];
    for (const sec of sections) {
      for (const act of sec.actions ?? []) {
        allActions.push({
          ...act,
          id: act.id,
          name: act.name,
          event: act.event || "click",
          sectionId: sec.id,
          sectionName: sec.name,
          actionSteps: act.actionSteps,
          targetRoute: act.targetRoute,
          timingConfig: act.timingConfig as Record<string, unknown> | undefined,
          eventHandlerConfig: act.eventHandlerConfig as Record<string, unknown> | undefined,
        });
      }
    }
    const pageEvents = Array.isArray(data.events)
      ? (data.events as Array<Record<string, unknown>>)
      : [];
    for (const ev of pageEvents) {
      allActions.push({
        ...ev,
        id: String(ev.id ?? ""),
        name: String(ev.name ?? ""),
        event: String(ev.event || "onMount"),
        actionSteps: Array.isArray(ev.actionSteps) ? ev.actionSteps : undefined,
        targetRoute: typeof ev.targetRoute === "string" ? ev.targetRoute : undefined,
      });
    }

    const scopedIds = new Set(scopedSections.map((s) => s.id));
    const matched = allActions.filter((a) => {
      if (sectionFilterActive && a.sectionId && !scopedIds.has(a.sectionId)) {
        return false;
      }
      return matchesItemFilter(
        {
          id: a.id,
          names: [a.name],
          searchableFields: [
            a.id,
            a.name,
            a.event,
            a.sectionName,
            a.targetRoute,
            summarizeActionSteps(a.actionSteps),
          ],
        },
        params.filter,
      );
    });

    const resultText = applySliceDisplayPolicy({
      allItems: allActions,
      matchedItems: matched,
      filter: params.filter,
      sliceLabel: "actions",
      pageLabel,
      formatFull: (a) => {
        const where = a.sectionId
          ? `section="${a.sectionName}" (sectionId="${a.sectionId}")`
          : "scope=page";
        const stepsCount = Array.isArray(a.actionSteps) ? a.actionSteps.length : 0;
        const flow = summarizeActionSteps(a.actionSteps, true);
        const timing =
          a.timingConfig?.mode && a.timingConfig.mode !== "none"
            ? `, timing=${String(a.timingConfig.mode)}(${String(a.timingConfig.delayMs ?? 0)}ms)`
            : "";
        const actionErrors: string[] = [];
        if (Array.isArray(a.actionSteps) && a.actionSteps.length > 0 && params.allNodes) {
          const sec = sections.find((s) => s.id === a.sectionId);
          for (const m of getActionStepTypeMismatches(
            a.actionSteps,
            params.allNodes,
            {
              sectionId: a.sectionId,
              sectionName: a.sectionName,
              actionId: a.id,
              actionName: a.name,
              localHooks: (sec?.localHooks ?? data.localHooks) as HookItem[] | undefined,
              endpoints: params.endpoints || [],
            },
          )) {
            actionErrors.push(m.message);
          }
          for (const w of collectActionStepMappingWarnings({
            actions: [{ id: a.id, name: a.name, actionSteps: a.actionSteps }],
            sectionId: a.sectionId,
            sectionName: a.sectionName,
            nodes: params.allNodes,
            endpoints: params.endpoints || [],
          })) {
            if (!actionErrors.includes(w)) actionErrors.push(w);
          }
        }
        const errSuffix =
          actionErrors.length > 0
            ? ` [errors: ${actionErrors.join(" | ")}]`
            : "";
        const actionExtraPairs = collectUnrenderedEntries(
          a,
          new Set(["id", "name", "event", "sectionId", "sectionName", "actionSteps", "timingConfig"]),
        ).map(([k, v]) => `${k}=${formatCompactRecord(v)}`);
        const actionExtraSuffix =
          actionExtraPairs.length > 0 ? `, ${actionExtraPairs.join(", ")}` : "";
        return `- ${a.name} [id="${a.id}", event=${a.event}, ${where}${timing}${actionExtraSuffix}] steps=${stepsCount} (${flow})${errSuffix}`;
      },
      formatCompact: (a) => {
        const actionErrorCount =
          Array.isArray(a.actionSteps) && a.actionSteps.length > 0 && params.allNodes
            ? collectActionStepMappingWarnings({
                actions: [{ id: a.id, name: a.name, actionSteps: a.actionSteps }],
                sectionId: a.sectionId,
                sectionName: a.sectionName,
                nodes: params.allNodes,
                endpoints: params.endpoints || [],
              }).length
            : 0;
        const errBadge = actionErrorCount > 0 ? `, errors=${actionErrorCount}` : "";
        return `- ${a.name} [id="${a.id}", event=${a.event}${a.sectionName ? `, section="${a.sectionName}"` : ""}${errBadge}]`;
      },
    });

    const storeNodes = (params.allNodes || []).filter((n) => n.type === "state_store");
    if (storeNodes.length === 0) return resultText;

    const storeCatalogLines: string[] = [];
    for (const store of storeNodes) {
      const storeData = (store.data || {}) as Record<string, unknown>;
      const storeName = String(storeData.storeName || storeData.label || store.id);
      const fields = Array.isArray(storeData.fields)
        ? (storeData.fields as Array<{
            id?: string;
            name?: string;
            type?: string;
            isArray?: boolean;
            reducer?: string;
            customReducerCode?: string;
            actions?: string[];
            reducerActions?: string[];
            reducerInputFields?: Array<{ name: string; type: string; required?: boolean }>;
          }>)
        : [];
      const storeActions = Array.isArray(storeData.actions)
        ? (storeData.actions as Array<{
            id?: string;
            name?: string;
            targetFieldId?: string;
            targetFieldName?: string;
            actionType?: string;
            description?: string;
            code?: string;
            parameters?: Array<{ name: string; type: string; required?: boolean }>;
          }>)
        : [];
      if (fields.length === 0) continue;
      storeCatalogLines.push(`- ${storeName} (stateStoreNodeId="${store.id}"):`);
      for (const f of fields) {
        const actionDescs = describeStoreFieldActions(f, storeActions).filter(
          (a) => a.action !== "default",
        );
        const typeStr = `${f.type || "string"}${f.isArray && !String(f.type || "").endsWith("[]") ? "[]" : ""}`;
        const formattedActions = actionDescs
          .map((a) => {
            const payloadInfo =
              a.inputFields && a.inputFields.length > 0
                ? ` [payload: ${a.inputFields.map((p) => `${p.name}${p.required === false ? "?" : ""}:${p.type}`).join(", ")}]`
                : a.valueless
                  ? " [no-value]"
                  : "";
            return `${a.action}${payloadInfo} — ${a.description}`;
          })
          .join("; ");
        storeCatalogLines.push(
          `  * ${f.name || "field"}: ${typeStr} -> actions: ${formattedActions || "set"}`,
        );
      }
    }

    if (storeCatalogLines.length === 0) return resultText;
    return `${resultText}\n\nAvailable StateStore Actions (for state_mutation steps):\n${storeCatalogLines.join("\n")}`;
  }

  if (params.slice === "componentBindings") {
    type BindingEntry = {
      id: string;
      name: string;
      componentType: string;
      sectionId: string;
      sectionName: string;
      valueStateName?: string;
      valueSourceType?: string;
      actionId?: string;
      actionName?: string;
      triggerEvent?: string;
    };
    const allBindings: BindingEntry[] = [];
    for (const sec of sections) {
      for (const comp of sec.componentBindings ?? []) {
        allBindings.push({
          ...comp,
          id: comp.id,
          name: comp.name || comp.componentType || "component",
          componentType: comp.componentType || comp.name || "component",
          sectionId: sec.id,
          sectionName: sec.name,
          valueStateName: comp.valueStateName,
          valueSourceType: comp.valueSourceType,
          actionId: comp.actionId,
          actionName: comp.actionName,
          triggerEvent: comp.triggerEvent,
        });
      }
    }

    const scopedIds = new Set(scopedSections.map((s) => s.id));
    const matched = allBindings.filter((b) => {
      if (sectionFilterActive && !scopedIds.has(b.sectionId)) return false;
      return matchesItemFilter(
        {
          id: b.id,
          names: [b.name, b.componentType],
          searchableFields: [
            b.id,
            b.name,
            b.componentType,
            b.sectionName,
            b.valueStateName,
            b.actionName,
            b.triggerEvent,
          ],
        },
        params.filter,
      );
    });

    return applySliceDisplayPolicy({
      allItems: allBindings,
      matchedItems: matched,
      filter: params.filter,
      sliceLabel: "componentBindings",
      pageLabel,
      formatFull: (b) => {
        const rawLabel = "label" in b && typeof b.label === "string" ? b.label.trim() : "";
        const skipKeys = new Set([
          "id",
          "name",
          "componentType",
          "sectionId",
          "sectionName",
          "valueStateName",
          "valueSourceType",
          "actionName",
          "actionId",
          "triggerEvent",
          ...(rawLabel === b.name.trim() ? ["label"] : []),
        ]);
        const extras = [
          `id="${b.id}"`,
          `section="${b.sectionName}" (sectionId="${b.sectionId}")`,
          b.valueStateName
            ? `value=${b.valueStateName}(${b.valueSourceType || "store"})`
            : "",
          b.actionName || b.actionId
            ? `action=${b.actionName || b.actionId}${b.triggerEvent ? `@${b.triggerEvent}` : ""}`
            : "",
          ...collectUnrenderedEntries(b, skipKeys).map(
            ([k, v]) => `${k}=${formatCompactRecord(v)}`,
          ),
        ]
          .filter(Boolean)
          .join(", ");
        return `- ${b.componentType}:${b.name} (${extras})`;
      },
      formatCompact: (b) =>
        `- ${b.componentType}:${b.name} [id="${b.id}", section="${b.sectionName}"]`,
    });
  }

  // realtime slice
  const rtcs = Array.isArray(data.realtimeConnections)
    ? (data.realtimeConnections as Array<Record<string, unknown>>)
    : [];
  const wsListeners = Array.isArray(data.websocketListeners)
    ? (data.websocketListeners as Array<Record<string, unknown>>)
    : [];
  const rtcListeners = Array.isArray(data.webrtcListeners)
    ? (data.webrtcListeners as Array<Record<string, unknown>>)
    : [];
  const unmountCleanup =
    data.unmountCleanup && typeof data.unmountCleanup === "object"
      ? (data.unmountCleanup as Record<string, unknown>)
      : null;

  type RealtimeEntry = {
    id: string;
    kind: string;
    summary: string;
    names: Array<string | undefined>;
    searchable: Array<unknown>;
  };
  const allRealtime: RealtimeEntry[] = [
    ...rtcs.map((r) => {
      const rtcExtras = collectUnrenderedEntries(
        r,
        new Set(["id", "protocol", "eventName", "streamUrl"]),
      ).map(([k, v]) => `${k}=${formatCompactRecord(v)}`);
      const attrs = [
        `id="${String(r.id ?? "")}"`,
        r.streamUrl ? `url="${String(r.streamUrl)}"` : "",
        ...rtcExtras,
      ]
        .filter(Boolean)
        .join(", ");
      return {
        id: String(r.id ?? ""),
        kind: `realtime(${String(r.protocol || "SSE")})`,
        summary: `${String(r.protocol || "SSE")}:${String(r.eventName || r.id || "")} [${attrs}]`,
        names: [typeof r.eventName === "string" ? r.eventName : undefined],
        searchable: [r.id, r.protocol, r.eventName, r.streamUrl, r.room, r.description, r.sourceItemName],
      };
    }),
    ...wsListeners.map((w) => {
      const wsExtras = collectUnrenderedEntries(
        w,
        new Set(["id", "eventName", "websocketNodeId"]),
      ).map(([k, v]) => `${k}=${formatCompactRecord(v)}`);
      const attrs = [
        `id="${String(w.id ?? "")}"`,
        `wsNodeId="${String(w.websocketNodeId ?? "")}"`,
        ...wsExtras,
      ].join(", ");
      return {
        id: String(w.id ?? w.websocketListenerId ?? ""),
        kind: "wsListener",
        summary: `wsListener:${String(w.eventName || w.id || "")} [${attrs}]`,
        names: [typeof w.eventName === "string" ? w.eventName : undefined],
        searchable: [w.id, w.eventName, w.websocketNodeId, w.websocketListenerId, w.description],
      };
    }),
    ...rtcListeners.map((w) => {
      const rtcExtras = collectUnrenderedEntries(
        w,
        new Set(["id", "eventName", "webrtcNodeId"]),
      ).map(([k, v]) => `${k}=${formatCompactRecord(v)}`);
      const attrs = [
        `id="${String(w.id ?? "")}"`,
        `rtcNodeId="${String(w.webrtcNodeId ?? "")}"`,
        ...rtcExtras,
      ].join(", ");
      return {
        id: String(w.id ?? w.webrtcListenerId ?? ""),
        kind: "rtcListener",
        summary: `rtcListener:${String(w.eventName || w.id || "")} [${attrs}]`,
        names: [typeof w.eventName === "string" ? w.eventName : undefined],
        searchable: [w.id, w.eventName, w.webrtcNodeId, w.webrtcListenerId, w.description],
      };
    }),
  ];

  const matched = allRealtime.filter((item) =>
    matchesItemFilter(
      {
        id: item.id,
        names: item.names,
        searchableFields: item.searchable,
      },
      params.filter,
    ),
  );

  const listText = applySliceDisplayPolicy({
    allItems: allRealtime,
    matchedItems: matched,
    filter: params.filter,
    sliceLabel: "realtime listeners/connections",
    pageLabel,
    formatFull: (item) => `- ${item.summary}`,
    formatCompact: (item) => `- ${item.kind} [id="${item.id}"]`,
  });

  const statusNotes: string[] = [];
  if (data.websocketEnabled === true && wsListeners.length === 0) {
    statusNotes.push("- websocketEnabled: true (no websocketListeners[] mapped)");
  }
  if (data.webrtcEnabled === true && rtcListeners.length === 0) {
    statusNotes.push("- webrtcEnabled: true (no webrtcListeners[] mapped)");
  }
  if (unmountCleanup && unmountCleanup.enabled) {
    const cleanupExtras = collectUnrenderedEntries(
      unmountCleanup,
      new Set(["enabled", "resetStoreNames", "resetStoreIds", "keepalive"]),
    ).map(([k, v]) => `${k}=${formatCompactRecord(v)}`);
    statusNotes.push(
      `- unmountCleanup: enabled=true, resetStores=${JSON.stringify(unmountCleanup.resetStoreNames ?? unmountCleanup.resetStoreIds ?? [])}, keepalive=${Boolean(unmountCleanup.keepalive)}${cleanupExtras.length > 0 ? `, ${cleanupExtras.join(", ")}` : ""}`,
    );
  }
  return statusNotes.length > 0 ? `${listText}\n${statusNotes.join("\n")}` : listText;
}
