import { ConvexHttpClient } from "convex/browser";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import {
  toConvexComponentBinding,
  toConvexHookItem,
  toConvexHookRef,
  toConvexPageStateObject,
  toConvexWebPageAction,
} from "@workspace/backend/canvas/webPageSyncPayload";
import {
  areSectionsComponentBindingsEqual,
  buildDefaultPageStudioRoot,
  buildStudioDocsMap,
  ensureChatSlots,
  ensureLayoutHasChildrenSlot,
  ensureModelSelectorSlots,
  ensureOverlaySlots,
  ensureReasoningSlots,
  ensureSidebarGroupSlots,
  ensureSidebarSlots,
  ensureTableSlots,
  flattenStudioTreeToRecords,
  isSidebarStudioNode,
  migrateSectionsGridToStudioTree,
  projectStudioTreeToSectionBindings,
  reconcileSectionsWithStudioTree,
  sanitizeSidebarStudioNode,
  webPageEventSchema,
  type CustomStudioComponent,
  type NodeLike,
  type PageSection,
  type StudioDocumentRecord,
  type StudioFrameNode,
  type StudioNode,
  type StudioNodeRowLike,
  type ThemeDesignTokens,
} from "@workspace/canvas";
import { logger } from "@workspace/logger";
import {
  convexPatchNodeData,
  formatConvexMutationError,
  isOpaqueConvexServerError,
} from "../../../utils";
import { isPlainObject, readOptionalString } from "../helpers";
import {
  sanitizeWebPageActionForConvex,
  sanitizeWebPageHookForConvex,
  sanitizeWebPageSectionForConvex,
  stripLegacyUnsupportedWebPageActionFields,
} from "./sectionInputNormalization";

export function isLayoutWebPageNode(node: NodeLike | undefined): boolean {
  if (!node || node.type !== "webPage") return false;
  const rawLabel = readOptionalString(node.data, "label")?.toLowerCase() ?? "";
  return Boolean(node.data?.isLayout) || rawLabel === "layout";
}

export function resolveLayoutScope(
  node: NodeLike | undefined,
): "root" | "route-group" | "segment" | undefined {
  const scope = node?.data?.layoutScope;
  if (scope === "root" || scope === "route-group" || scope === "segment") {
    return scope;
  }
  return undefined;
}

/**
 * Normalizes a Studio node tree using the same slot and sidebar sanitizers
 * enforced by `WebpageStudioWorkspace`.
 */
export function normalizeStudioTree(node: StudioNode): StudioNode {
  if (node.nodeType === "frame") {
    let changed = false;
    const nextChildren = node.children.map((child) => {
      const normalized = normalizeStudioTree(child);
      if (normalized !== child) changed = true;
      return normalized;
    });
    return changed ? { ...node, children: nextChildren } : node;
  }
  if (node.nodeType === "component") {
    let nextNode = ensureSidebarSlots(node);
    nextNode = ensureSidebarGroupSlots(nextNode);
    nextNode = ensureOverlaySlots(nextNode);
    nextNode = ensureChatSlots(nextNode);
    nextNode = ensureModelSelectorSlots(nextNode);
    nextNode = ensureReasoningSlots(nextNode);
    nextNode = ensureTableSlots(nextNode);
    if (isSidebarStudioNode(nextNode)) {
      nextNode = sanitizeSidebarStudioNode(nextNode);
    }
    if (nextNode.slots) {
      let slotsChanged = false;
      const nextSlots: Record<string, StudioFrameNode> = {};
      for (const [key, slotFrame] of Object.entries(nextNode.slots)) {
        const normalizedSlot = normalizeStudioTree(slotFrame) as StudioFrameNode;
        if (normalizedSlot !== slotFrame) slotsChanged = true;
        nextSlots[key] = normalizedSlot;
      }
      if (slotsChanged) {
        nextNode = { ...nextNode, slots: nextSlots };
      }
    }
    return nextNode;
  }
  return node;
}

export interface ProjectStudioState {
  studioDocsMap: Record<string, StudioDocumentRecord>;
}

/**
 * Fetches and hydrates all `webpage_studio_documents` and `webpage_studio_nodes`
 * for a project from Convex.
 */
export async function fetchProjectStudioState(
  convex: ConvexHttpClient,
  projectId: string,
): Promise<ProjectStudioState> {
  const [rawDocs, rawNodes] = await Promise.all([
    convex.query(api.canvas.getStudioDocumentsByProject, {
      projectId: projectId as Id<"projects">,
    }),
    convex.query(api.canvas.getStudioNodesByProject, {
      projectId: projectId as Id<"projects">,
    }),
  ]);

  const studioDocsMap = buildStudioDocsMap(
    rawDocs ?? [],
    rawNodes ?? [],
  );

  return { studioDocsMap };
}

/**
 * Resolves the Studio v2 root frame for a `webPage` (or layout) node, falling back
 * to migrating `data.sections` or creating a default root when none exists yet.
 */
export function resolveStudioRootForNode(
  pageNode: NodeLike,
  studioDocsMap: Record<string, StudioDocumentRecord>,
): { root: StudioFrameNode; source: "studio_doc" | "migrated_sections" | "default" } {
  const isLayout = isLayoutWebPageNode(pageNode);
  const rawLabel =
    readOptionalString(pageNode.data, "label") ||
    readOptionalString(pageNode.data, "route") ||
    "Page";

  const docRoot = studioDocsMap[pageNode.id]?.studioRoot;
  if (docRoot) {
    const normalized = normalizeStudioTree(docRoot) as StudioFrameNode;
    return {
      root: isLayout ? ensureLayoutHasChildrenSlot(normalized) : normalized,
      source: "studio_doc",
    };
  }

  const nodeRoot = pageNode.data?.studioRoot as StudioFrameNode | undefined;
  if (pageNode.data?.studioSchemaVersion === 2 && nodeRoot) {
    const normalized = normalizeStudioTree(nodeRoot) as StudioFrameNode;
    return {
      root: isLayout ? ensureLayoutHasChildrenSlot(normalized) : normalized,
      source: "studio_doc",
    };
  }

  const sections = Array.isArray(pageNode.data?.sections)
    ? (pageNode.data.sections as PageSection[])
    : [];
  if (sections.length > 0) {
    const migrated = migrateSectionsGridToStudioTree(sections, {
      isLayout,
      pageName: rawLabel,
      rootId: `root-${pageNode.id}`,
    });
    const normalized = normalizeStudioTree(migrated) as StudioFrameNode;
    return {
      root: isLayout ? ensureLayoutHasChildrenSlot(normalized) : normalized,
      source: "migrated_sections",
    };
  }

  return {
    root: buildDefaultPageStudioRoot(rawLabel, isLayout),
    source: "default",
  };
}

/**
 * Persists a normalized `StudioFrameNode` tree to `webpage_studio_nodes` +
 * `webpage_studio_documents` and projects updated `componentBindings` back to
 * `WebPageNode.data.sections` unless `skipSectionProjection` is true.
 */
export async function persistWebPageStudioRoot(
  convex: ConvexHttpClient,
  projectId: string,
  pageNode: NodeLike,
  nextRoot: StudioFrameNode,
  options?: { skipSectionProjection?: boolean },
): Promise<{
  normalizedRoot: StudioFrameNode;
  recordCount: number;
  projectedSectionsCount: number;
}> {
  const isLayout = isLayoutWebPageNode(pageNode);
  const normalizedTree = normalizeStudioTree(nextRoot) as StudioFrameNode;
  const normalizedRoot = isLayout
    ? ensureLayoutHasChildrenSlot(normalizedTree)
    : normalizedTree;

  const flatRecords = flattenStudioTreeToRecords(pageNode.id, normalizedRoot);
  const layoutScope = resolveLayoutScope(pageNode);

  await convex.mutation(api.canvas.syncPageStudioNodes, {
    projectId: projectId as Id<"projects">,
    pageNodeId: pageNode.id,
    rootNodeId: normalizedRoot.id,
    docType: "page",
    studioSchemaVersion: 2,
    ...(layoutScope ? { layoutScope } : {}),
    nodes: flatRecords,
  });

  let projectedSectionsCount = 0;
  if (!options?.skipSectionProjection) {
    const existingSections = Array.isArray(pageNode.data?.sections)
      ? (pageNode.data.sections as PageSection[])
      : [];
    const projectedSections = projectStudioTreeToSectionBindings(
      normalizedRoot,
      existingSections,
      { isLayout },
    );
    projectedSectionsCount = projectedSections.length;

    if (!areSectionsComponentBindingsEqual(existingSections, projectedSections)) {
      const sanitizedSections = projectedSections.map((sec) =>
        isPlainObject(sec) ? sanitizeWebPageSectionForConvex(sec) : sec,
      );
      await syncWebPageSectionsToTables({
        convex,
        projectId,
        nodeId: pageNode.id,
        prevSections: existingSections,
        nextSections: sanitizedSections as PageSection[],
      });
      const existingMeta = isPlainObject(pageNode.data?.metadata)
        ? pageNode.data.metadata
        : {};
      const projectionTs = Date.now();
      await convexPatchNodeData(convex, projectId, pageNode.id, {
        sections: sanitizedSections,
        metadata: {
          ...existingMeta,
          sectionsUpdatedAt: projectionTs,
          sectionsProjectedFromStudioAt: projectionTs,
        },
      });
    }
  }

  return {
    normalizedRoot,
    recordCount: flatRecords.length,
    projectedSectionsCount,
  };
}

/**
 * Persists `themeTokens` and/or `customComponents` onto a `WebAppNode`'s
 * `webpage_studio_documents` record.
 */
export async function persistWebAppStudioDocument(
  convex: ConvexHttpClient,
  projectId: string,
  webAppNodeId: string,
  patch: {
    themeTokens?: ThemeDesignTokens;
    customComponents?: CustomStudioComponent[];
  },
): Promise<void> {
  await convex.mutation(api.canvas.upsertStudioDocument, {
    projectId: projectId as Id<"projects">,
    nodeId: webAppNodeId,
    docType: "webapp",
    studioSchemaVersion: 2,
    ...(patch.themeTokens !== undefined ? { themeTokens: patch.themeTokens } : {}),
    ...(patch.customComponents !== undefined
      ? { customComponents: patch.customComponents }
      : {}),
  });
}

/**
 * Reconciles a `sections[]` update from Graph tools into an existing Studio v2
 * document if one already exists for `pageNode.id`.
 */
export async function reconcileExistingStudioDocWithSections(
  convex: ConvexHttpClient,
  projectId: string,
  pageNode: NodeLike,
  nextSections: PageSection[],
): Promise<boolean> {
  try {
    const { studioDocsMap } = await fetchProjectStudioState(convex, projectId);
    const existingDoc = studioDocsMap[pageNode.id];
    if (!existingDoc?.studioRoot) return false;

    const isLayout = isLayoutWebPageNode(pageNode);
    const reconciled = reconcileSectionsWithStudioTree(
      existingDoc.studioRoot,
      nextSections,
      { isLayout, pruneRemovedBindings: false },
    );
    if (
      reconciled !== existingDoc.studioRoot &&
      JSON.stringify(reconciled) !== JSON.stringify(existingDoc.studioRoot)
    ) {
      await persistWebPageStudioRoot(convex, projectId, pageNode, reconciled, {
        skipSectionProjection: true,
      });
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function diagnoseWebPageActionSchemaIssues(
  actionData: Record<string, unknown>,
): string | undefined {
  const parsed = webPageEventSchema.safeParse(actionData);
  if (parsed.success) return undefined;
  const issues = parsed.error.issues
    .slice(0, 4)
    .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
    .join("; ");
  return issues ? `Schema validation mismatch -> ${issues}` : undefined;
}

async function upsertWebPageActionWithFallback(params: {
  convex: ConvexHttpClient;
  projectId: Id<"projects">;
  nodeId: string;
  sectionId: string;
  actionId: string;
  action: object;
}): Promise<void> {
  const { convex, projectId, nodeId, sectionId, actionId, action } = params;
  const sanitized = sanitizeWebPageActionForConvex(action);
  const args = {
    projectId,
    nodeId,
    sectionId,
    actionId,
    data: toConvexWebPageAction(sanitized),
  };
  try {
    await convex.mutation(api.canvas.upsertWebPageAction, args);
  } catch (err) {
    if (isOpaqueConvexServerError(err)) {
      const legacyCompatible = stripLegacyUnsupportedWebPageActionFields(sanitized);
      if (JSON.stringify(legacyCompatible) !== JSON.stringify(sanitized)) {
        logger.warn(
          `[convex:upsertWebPageAction] Retrying action=${actionId} without newer optional actionStep fields after opaque Convex Server Error`,
        );
        try {
          await convex.mutation(api.canvas.upsertWebPageAction, {
            ...args,
            data: toConvexWebPageAction(legacyCompatible),
          });
          return;
        } catch (retryErr) {
          throw formatConvexMutationError(
            "upsertWebPageAction",
            retryErr,
            {
              nodeId,
              sectionId,
              actionId,
              actionName: String(sanitized.name || ""),
              event: String(sanitized.event || ""),
            },
            diagnoseWebPageActionSchemaIssues(sanitized),
          );
        }
      }
    }
    throw formatConvexMutationError(
      "upsertWebPageAction",
      err,
      {
        nodeId,
        sectionId,
        actionId,
        actionName: String(sanitized.name || ""),
        event: String(sanitized.event || ""),
      },
      diagnoseWebPageActionSchemaIssues(sanitized),
    );
  }
}

/**
 * Patches `WebPageNode.data.sections` with an updated `metadata.sectionsUpdatedAt`
 * timestamp and reconciles any existing Studio v2 document for that page.
 */
export async function syncWebPageSectionsToTables(params: {
  convex: ConvexHttpClient;
  projectId: string;
  nodeId: string;
  prevSections: readonly PageSection[];
  nextSections: readonly PageSection[];
}): Promise<void> {
  const { convex, projectId, nodeId, prevSections, nextSections } = params;
  const typedProjectId = projectId as Id<"projects">;

  const nextSectionIds = new Set(nextSections.map((s) => s.id));
  const nextActionIds = new Set<string>();
  const nextBindingIds = new Set<string>();
  const nextHookIds = new Set<string>();

  for (let sIdx = 0; sIdx < nextSections.length; sIdx++) {
    const sec = nextSections[sIdx] as
      | (PageSection & { order?: number; title?: string })
      | undefined;
    if (!sec) continue;
    await convex.mutation(api.canvas.upsertWebPageSection, {
      projectId: typedProjectId,
      nodeId,
      sectionId: sec.id,
      name: sec.name,
      order: sec.order ?? sIdx,
      ...(sec.renderMode !== undefined ? { renderMode: sec.renderMode } : {}),
      ...(sec.loadStrategy !== undefined ? { loadStrategy: sec.loadStrategy } : {}),
      ...(sec.description !== undefined ? { description: sec.description } : {}),
      ...(sec.uiPrompt !== undefined ? { uiPrompt: sec.uiPrompt } : {}),
      ...(sec.title !== undefined ? { title: sec.title } : {}),
      ...(sec.libraries !== undefined ? { libraries: sec.libraries } : {}),
      ...(sec.stateObjects !== undefined
        ? { stateObjects: sec.stateObjects.map(toConvexPageStateObject) }
        : {}),
      ...(sec.hookRefs !== undefined
        ? { hookRefs: sec.hookRefs.map(toConvexHookRef) }
        : {}),
      ...(sec.separateUiAndCode !== undefined
        ? { separateUiAndCode: sec.separateUiAndCode }
        : {}),
    });

    for (const act of sec.actions ?? []) {
      const actionId = act.id;
      if (!actionId) continue;
      nextActionIds.add(actionId);
      await upsertWebPageActionWithFallback({
        convex,
        projectId: typedProjectId,
        nodeId,
        sectionId: sec.id,
        actionId,
        action: act,
      });
    }

    const bindings = sec.componentBindings ?? [];
    for (let bIdx = 0; bIdx < bindings.length; bIdx++) {
      const binding = bindings[bIdx];
      if (!binding?.id) continue;
      nextBindingIds.add(binding.id);
      await convex.mutation(api.canvas.upsertWebPageComponentBinding, {
        projectId: typedProjectId,
        nodeId,
        sectionId: sec.id,
        bindingId: binding.id,
        order: bIdx,
        data: toConvexComponentBinding(binding),
      });
    }

    for (const hook of sec.localHooks ?? []) {
      if (!hook?.id) continue;
      nextHookIds.add(hook.id);
      const sanitizedHook = sanitizeWebPageHookForConvex(hook);
      await convex.mutation(api.canvas.upsertWebPageHook, {
        projectId: typedProjectId,
        nodeId,
        sectionId: sec.id,
        hookId: hook.id,
        scope: "section",
        data: toConvexHookItem(sanitizedHook),
      });
    }
  }

  for (const prevSec of prevSections) {
    if (!nextSectionIds.has(prevSec.id)) {
      await convex.mutation(api.canvas.removeWebPageSection, {
        projectId: typedProjectId,
        nodeId,
        sectionId: prevSec.id,
      });
      continue;
    }
    for (const act of prevSec.actions ?? []) {
      if (act.id && !nextActionIds.has(act.id)) {
        await convex.mutation(api.canvas.removeWebPageAction, {
          projectId: typedProjectId,
          nodeId,
          actionId: act.id,
        });
      }
    }
    for (const binding of prevSec.componentBindings ?? []) {
      if (binding?.id && !nextBindingIds.has(binding.id)) {
        await convex.mutation(api.canvas.removeWebPageComponentBinding, {
          projectId: typedProjectId,
          nodeId,
          bindingId: binding.id,
        });
      }
    }
    for (const hook of prevSec.localHooks ?? []) {
      if (hook?.id && !nextHookIds.has(hook.id)) {
        await convex.mutation(api.canvas.removeWebPageHook, {
          projectId: typedProjectId,
          nodeId,
          hookId: hook.id,
        });
      }
    }
  }
}

export async function patchWebPageSectionsWithStudioSync(params: {
  convex: ConvexHttpClient;
  projectId: string;
  page: NodeLike;
  nextSections: unknown[];
  extraPatch?: Record<string, unknown>;
}): Promise<boolean> {
  const { convex, projectId, page, nextSections, extraPatch } = params;
  const existingMetadata = isPlainObject(page.data?.metadata)
    ? page.data.metadata
    : {};
  const prevSections = Array.isArray(page.data?.sections)
    ? (page.data.sections as PageSection[])
    : [];
  const sanitizedSections = nextSections.map((sec) =>
    isPlainObject(sec) ? sanitizeWebPageSectionForConvex(sec) : sec,
  );

  await syncWebPageSectionsToTables({
    convex,
    projectId,
    nodeId: page.id,
    prevSections,
    nextSections: sanitizedSections as PageSection[],
  });

  await convexPatchNodeData(convex, projectId, page.id, {
    sections: sanitizedSections,
    metadata: {
      ...existingMetadata,
      sectionsUpdatedAt: Date.now(),
    },
    ...(extraPatch ?? {}),
  });

  return await reconcileExistingStudioDocWithSections(
    convex,
    projectId,
    page,
    sanitizedSections as PageSection[],
  );
}

export interface SummarizedStudioNode {
  id: string;
  nodeType: StudioNode["nodeType"];
  name: string;
  label?: string;
  componentType?: string;
  variant?: string;
  frameLayout?: Partial<StudioFrameNode["frameLayout"]>;
  layout?: Partial<StudioNode["layout"]>;
  responsive?: StudioNode["responsive"];
  style?: StudioNode["style"];
  actionName?: string;
  actionId?: string;
  valueStateName?: string;
  bindings?: StudioNode extends never ? never : Record<string, unknown>;
  eventBindings?: Record<string, unknown>;
  dataset?: Record<string, string>;
  visibilityRule?: StudioNode["visibilityRule"];
  repeat?: StudioNode["repeat"];
  motionPreset?: StudioNode["motionPreset"];
  sectionId?: string;
  htmlTag?: string;
  renderMode?: string;
  slots?: Record<string, SummarizedStudioNode>;
  children?: SummarizedStudioNode[];
}

function compactStudioBoxLayout(
  layout: StudioNode["layout"] | undefined,
): Partial<StudioNode["layout"]> | undefined {
  if (!layout) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(layout)) {
    if (v === undefined || v === null) continue;
    if (k === "position" && v === "relative") continue;
    if (k === "overflow" && v === "visible") continue;
    if ((k === "widthMode" || k === "heightMode") && v === "hug") continue;
    if (k === "zIndex" && v === 0) continue;
    if (typeof v === "object" && Object.keys(v as Record<string, unknown>).length === 0) {
      continue;
    }
    out[k] = v;
  }
  return Object.keys(out).length > 0
    ? (out as Partial<StudioNode["layout"]>)
    : undefined;
}

function compactStudioFrameLayout(
  frameLayout: StudioFrameNode["frameLayout"] | undefined,
): Partial<StudioFrameNode["frameLayout"]> | undefined {
  if (!frameLayout) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(frameLayout)) {
    if (v === undefined || v === null) continue;
    if (k === "wrap" && v === false) continue;
    if (k === "gap" && v === 0) continue;
    out[k] = v;
  }
  return Object.keys(out).length > 0
    ? (out as Partial<StudioFrameNode["frameLayout"]>)
    : undefined;
}

export function summarizeStudioTree(
  node: StudioNode,
  maxDepth = 8,
  depth = 0,
): SummarizedStudioNode {
  const compactLayout = compactStudioBoxLayout(node.layout);
  const hasNonEmptyObj = (obj: unknown): boolean =>
    Boolean(obj && typeof obj === "object" && Object.keys(obj as Record<string, unknown>).length > 0);
  const base: SummarizedStudioNode = {
    id: node.id,
    nodeType: node.nodeType,
    name: node.name,
    ...(node.label !== undefined && node.label !== node.name
      ? { label: node.label }
      : {}),
    ...(compactLayout ? { layout: compactLayout } : {}),
    ...(hasNonEmptyObj(node.responsive) ? { responsive: node.responsive } : {}),
    ...(hasNonEmptyObj(node.style) ? { style: node.style } : {}),
    ...(node.visibilityRule ? { visibilityRule: node.visibilityRule } : {}),
    ...(node.repeat ? { repeat: node.repeat } : {}),
    ...(node.motionPreset ? { motionPreset: node.motionPreset } : {}),
    ...(hasNonEmptyObj(node.dataset) ? { dataset: node.dataset } : {}),
  };

  if (node.nodeType === "frame") {
    const compactFrame = compactStudioFrameLayout(node.frameLayout);
    if (compactFrame) base.frameLayout = compactFrame;
    if (node.sectionId) base.sectionId = node.sectionId;
    if (node.htmlTag) base.htmlTag = node.htmlTag;
    if (node.renderMode) base.renderMode = node.renderMode;
    if (hasNonEmptyObj(node.eventBindings)) base.eventBindings = node.eventBindings;
    if (depth < maxDepth && node.children.length > 0) {
      base.children = node.children.map((child) =>
        summarizeStudioTree(child, maxDepth, depth + 1),
      );
    }
    return base;
  }

  if (node.nodeType === "children-slot") {
    return base;
  }

  base.componentType = node.componentType;
  if (node.variant && node.variant !== "default") base.variant = node.variant;
  if (node.actionName) base.actionName = node.actionName;
  if (node.actionId) base.actionId = node.actionId;
  if (node.valueStateName) base.valueStateName = node.valueStateName;
  if (hasNonEmptyObj(node.bindings)) base.bindings = node.bindings;
  if (hasNonEmptyObj(node.eventBindings)) base.eventBindings = node.eventBindings;
  if (node.slots) {
    const keys = Object.keys(node.slots);
    if (depth < maxDepth && keys.length > 0) {
      const summarizedSlots: Record<string, SummarizedStudioNode> = {};
      for (const [k, slotFrame] of Object.entries(node.slots)) {
        summarizedSlots[k] = summarizeStudioTree(slotFrame, maxDepth, depth + 1);
      }
      base.slots = summarizedSlots;
    }
  }
  return base;
}

/**
 * Formats a Studio v2 node tree as concise indented lines for LLM architect,
 * verifier, and chat prompts.
 */
export function summarizeStudioNodesForPrompt(
  node: StudioNode,
  depth = 0,
  lines: string[] = [],
  maxLines = 40,
): string[] {
  if (lines.length >= maxLines) return lines;
  const indent = "  ".repeat(depth);
  if (node.nodeType === "frame") {
    lines.push(
      `${indent}- [frame:${node.id}] "${node.name || node.label || "Frame"}" (${node.frameLayout?.display || "stack-v"})`,
    );
    for (const child of node.children || []) {
      summarizeStudioNodesForPrompt(child, depth + 1, lines, maxLines);
    }
  } else if (node.nodeType === "children-slot") {
    lines.push(`${indent}- [children-slot:${node.id}]`);
  } else if (node.nodeType === "component") {
    const bindings = [
      node.actionName ? `action=${node.actionName}` : "",
      node.valueStateName ? `state=${node.valueStateName}` : "",
      node.disabledStateName ? `disabled=${node.disabledStateName}` : "",
      node.loadingStateName ? `loading=${node.loadingStateName}` : "",
    ]
      .filter(Boolean)
      .join(", ");
    lines.push(
      `${indent}- [${node.componentType}:${node.id}] "${node.label || node.name || node.componentType}"${bindings ? ` (${bindings})` : ""}`,
    );
  }
  return lines;
}

/**
 * Formats a concise summary block of all persisted Webpage Studio v2 trees on
 * the given WebPage nodes so agents can inspect UI components alongside sections.
 */
export async function fetchStudioSummaryBlock(params: {
  convex?: ConvexHttpClient | null;
  projectId?: string;
  nodes: readonly NodeLike[];
  targetNodeIds?: readonly string[];
  maxPages?: number;
}): Promise<string> {
  const { convex, projectId, nodes, targetNodeIds, maxPages = 8 } = params;
  const webPages = nodes.filter((n) => n.type === "webPage");
  if (webPages.length === 0) return "";

  const targetPages =
    targetNodeIds && targetNodeIds.length > 0
      ? webPages.filter((p) => targetNodeIds.includes(p.id))
      : webPages;
  if (targetPages.length === 0) return "";

  let studioDocsMap: Record<string, StudioDocumentRecord> = {};
  if (convex && projectId) {
    try {
      const studioState = await fetchProjectStudioState(convex, projectId);
      studioDocsMap = studioState.studioDocsMap;
    } catch {
      // Mock Convex clients in tests may not implement studio queries
    }
  }

  const summaries: string[] = [];
  for (const page of targetPages) {
    if (summaries.length >= maxPages) break;
    const hasStudioDoc =
      Boolean(studioDocsMap[page.id]?.studioRoot) ||
      Boolean(page.data?.studioSchemaVersion === 2 && page.data?.studioRoot);
    if (!hasStudioDoc) continue;

    const { root } = resolveStudioRootForNode(page, studioDocsMap);
    const pageLabel =
      (typeof page.data?.route === "string" && page.data.route) ||
      (typeof page.data?.label === "string" && page.data.label) ||
      page.id;
    const lines = summarizeStudioNodesForPrompt(root);
    summaries.push(`Studio Tree for "${pageLabel}" (${page.id}):\n${lines.join("\n")}`);
  }

  return summaries.length > 0
    ? `\n\n### WEBPAGE STUDIO V2 UI TREES (${summaries.length})\n${summaries.join("\n\n")}`
    : "";
}
