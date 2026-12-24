import { ConvexHttpClient } from "convex/browser";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import type { NodeLike, PageSection } from "@workspace/canvas";
import type { FetchedCanvasElements, FetchedCanvasNode } from "../../../utils";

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

  const sections = rawSections
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((sec) => ({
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
      actions: rawActions
        .filter((a) => a.sectionId === sec.sectionId)
        .map((a) => ({ ...a.data, id: a.actionId })),
      componentBindings: rawBindings
        .filter((b) => b.sectionId === sec.sectionId)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map((b) => ({ ...b.data, id: b.bindingId })),
      localHooks: rawHooks
        .filter((h) => h.scope === "section" && h.sectionId === sec.sectionId)
        .map((h) => ({ ...h.data, id: h.hookId })),
    }));

  const pageEvents = rawActions
    .filter((a) => !a.sectionId)
    .map((a) => ({ ...a.data, id: a.actionId }));
  const pageHooks = rawHooks
    .filter((h) => h.scope === "page")
    .map((h) => ({ ...h.data, id: h.hookId }));
  const realtimeConnections = rawRealtime.map((r) => ({
    ...r.data,
    id: r.connectionId,
  }));

  return {
    ...existingData,
    ...(sections.length > 0 ? { sections } : {}),
    ...(pageEvents.length > 0 ? { events: pageEvents } : {}),
    ...(pageHooks.length > 0 ? { localHooks: pageHooks } : {}),
    ...(realtimeConnections.length > 0 ? { realtimeConnections } : {}),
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
    return buildHydratedDataFromDetails(existingData, details);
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

function summarizeActionSteps(steps: unknown): string {
  if (!Array.isArray(steps) || steps.length === 0) return "none";
  return steps
    .map((raw) => {
      if (!raw || typeof raw !== "object") return "step";
      const st = raw as Record<string, unknown>;
      const t = typeof st.type === "string" ? st.type : "step";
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

/**
 * Fetches and formats ONLY the requested WebPage slice on demand with optional
 * item-level filtering and `includeAll` bypass.
 */
export async function fetchAndFormatWebPageSlice(params: {
  convex: ConvexHttpClient | null;
  projectId?: string;
  node: FetchedCanvasNode | NodeLike;
  slice: WebPageToolSliceType;
  filter: WebPageSliceFilter;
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

  const data = await loadHydratedWebPageData({
    convex: params.convex,
    projectId: params.projectId,
    node: { nodeId: nid, type: params.node.type, data: rawData },
    include: includeMap[params.slice],
    sectionId: params.filter.includeAll ? undefined : params.filter.sectionId,
  });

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
          .map((s) => `${s.name}:${s.type || "any"}(id="${s.id}"${s.storeId ? `, storeId="${s.storeId}"` : ""})`)
          .join(", ");
        const refs = (sec.hookRefs ?? [])
          .map((r) => `${r.hookName || r.hookId}(hookNodeId="${r.hookNodeId}", hookId="${r.hookId}")`)
          .join(", ");
        return `- section "${sec.name}" [sectionId="${sec.id}", renderMode=${sec.renderMode ?? "client"}, loadStrategy=${sec.loadStrategy ?? "eager"}]${states ? `\n  stateObjects: ${states}` : ""}${refs ? `\n  hookRefs: ${refs}` : ""}`;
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
      const secHooks = Array.isArray(sec.localHooks)
        ? (sec.localHooks as unknown as Array<Record<string, unknown>>)
        : [];
      for (const h of secHooks) {
        allHooks.push({
          id: String(h.id ?? ""),
          name: String(h.name ?? ""),
          hookType: String(h.hookType || "useState"),
          setterName: typeof h.setterName === "string" ? h.setterName : undefined,
          valueType: typeof h.valueType === "string" ? h.valueType : undefined,
          defaultValue: h.defaultValue,
          effectTrigger: typeof h.effectTrigger === "string" ? h.effectTrigger : undefined,
          scope: "section",
          sectionId: sec.id,
          sectionName: sec.name,
        });
      }
      for (const ref of sec.hookRefs ?? []) {
        allHooks.push({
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

    return applySliceDisplayPolicy({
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
        const flow = summarizeActionSteps(a.actionSteps);
        const timing =
          a.timingConfig?.mode && a.timingConfig.mode !== "none"
            ? `, timing=${String(a.timingConfig.mode)}(${String(a.timingConfig.delayMs ?? 0)}ms)`
            : "";
        return `- ${a.name} [id="${a.id}", event=${a.event}, ${where}${timing}] steps=${stepsCount} (${flow})`;
      },
      formatCompact: (a) =>
        `- ${a.name} [id="${a.id}", event=${a.event}${a.sectionName ? `, section="${a.sectionName}"` : ""}]`,
    });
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
        const extras = [
          `id="${b.id}"`,
          `section="${b.sectionName}" (sectionId="${b.sectionId}")`,
          b.valueStateName
            ? `value=${b.valueStateName}(${b.valueSourceType || "store"})`
            : "",
          b.actionName || b.actionId
            ? `action=${b.actionName || b.actionId}${b.triggerEvent ? `@${b.triggerEvent}` : ""}`
            : "",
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
    ...rtcs.map((r) => ({
      id: String(r.id ?? ""),
      kind: `realtime(${String(r.protocol || "SSE")})`,
      summary: `${String(r.protocol || "SSE")}:${String(r.eventName || r.id || "")} [id="${String(r.id ?? "")}"${r.streamUrl ? `, url="${String(r.streamUrl)}"` : ""}]`,
      names: [typeof r.eventName === "string" ? r.eventName : undefined],
      searchable: [r.id, r.protocol, r.eventName, r.streamUrl, r.room],
    })),
    ...wsListeners.map((w) => ({
      id: String(w.id ?? w.websocketListenerId ?? ""),
      kind: "wsListener",
      summary: `wsListener:${String(w.eventName || w.id || "")} [id="${String(w.id ?? "")}", wsNodeId="${String(w.websocketNodeId ?? "")}"]`,
      names: [typeof w.eventName === "string" ? w.eventName : undefined],
      searchable: [w.id, w.eventName, w.websocketNodeId, w.websocketListenerId],
    })),
    ...rtcListeners.map((w) => ({
      id: String(w.id ?? w.webrtcListenerId ?? ""),
      kind: "rtcListener",
      summary: `rtcListener:${String(w.eventName || w.id || "")} [id="${String(w.id ?? "")}", rtcNodeId="${String(w.webrtcNodeId ?? "")}"]`,
      names: [typeof w.eventName === "string" ? w.eventName : undefined],
      searchable: [w.id, w.eventName, w.webrtcNodeId, w.webrtcListenerId],
    })),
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

  if (unmountCleanup && unmountCleanup.enabled) {
    return `${listText}\n- unmountCleanup: enabled=true, resetStores=${JSON.stringify(unmountCleanup.resetStoreNames ?? unmountCleanup.resetStoreIds ?? [])}, keepalive=${Boolean(unmountCleanup.keepalive)}`;
  }
  return listText;
}
