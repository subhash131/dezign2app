import { ConvexHttpClient } from "convex/browser";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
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
  type CustomStudioComponent,
  type NodeLike,
  type PageSection,
  type StudioDocumentRecord,
  type StudioFrameNode,
  type StudioNode,
  type StudioNodeRowLike,
  type ThemeDesignTokens,
} from "@workspace/canvas";
import { convexPatchNodeData } from "../../../utils";
import { isPlainObject, readOptionalString } from "../helpers";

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
    (rawDocs ?? []) as unknown as StudioDocumentRecord[],
    (rawNodes ?? []) as unknown as StudioNodeRowLike[],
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
      const existingMeta = isPlainObject(pageNode.data?.metadata)
        ? pageNode.data.metadata
        : {};
      await convexPatchNodeData(convex, projectId, pageNode.id, {
        sections: projectedSections,
        metadata: {
          ...existingMeta,
          sectionsUpdatedAt: Date.now(),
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
      { isLayout, pruneRemovedBindings: true },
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

/**
 * Patches `WebPageNode.data.sections` with an updated `metadata.sectionsUpdatedAt`
 * timestamp and reconciles any existing Studio v2 document for that page.
 */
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
  await convexPatchNodeData(convex, projectId, page.id, {
    sections: nextSections,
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
    nextSections as unknown as PageSection[],
  );
}

export interface SummarizedStudioNode {
  id: string;
  nodeType: StudioNode["nodeType"];
  name: string;
  label?: string;
  componentType?: string;
  variant?: string;
  frameLayout?: StudioFrameNode["frameLayout"];
  layout: StudioNode["layout"];
  responsive?: StudioNode["responsive"];
  style?: StudioNode["style"];
  actionName?: string;
  actionId?: string;
  valueStateName?: string;
  bindings?: StudioNode extends never ? never : Record<string, unknown>;
  eventBindings?: Record<string, unknown>;
  visibilityRule?: StudioNode["visibilityRule"];
  repeat?: StudioNode["repeat"];
  motionPreset?: StudioNode["motionPreset"];
  sectionId?: string;
  htmlTag?: string;
  renderMode?: string;
  slotKeys?: string[];
  slots?: Record<string, SummarizedStudioNode>;
  children?: SummarizedStudioNode[];
}

export function summarizeStudioTree(
  node: StudioNode,
  maxDepth = 8,
  depth = 0,
): SummarizedStudioNode {
  const base: SummarizedStudioNode = {
    id: node.id,
    nodeType: node.nodeType,
    name: node.name,
    ...(node.label !== undefined ? { label: node.label } : {}),
    layout: node.layout,
    ...(node.responsive ? { responsive: node.responsive } : {}),
    ...(node.style ? { style: node.style } : {}),
    ...(node.visibilityRule ? { visibilityRule: node.visibilityRule } : {}),
    ...(node.repeat ? { repeat: node.repeat } : {}),
    ...(node.motionPreset ? { motionPreset: node.motionPreset } : {}),
  };

  if (node.nodeType === "frame") {
    base.frameLayout = node.frameLayout;
    if (node.sectionId) base.sectionId = node.sectionId;
    if (node.htmlTag) base.htmlTag = node.htmlTag;
    if (node.renderMode) base.renderMode = node.renderMode;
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
  if (node.variant) base.variant = node.variant;
  if (node.actionName) base.actionName = node.actionName;
  if (node.actionId) base.actionId = node.actionId;
  if (node.valueStateName) base.valueStateName = node.valueStateName;
  if (node.bindings) base.bindings = node.bindings;
  if (node.eventBindings) base.eventBindings = node.eventBindings;
  if (node.slots) {
    const keys = Object.keys(node.slots);
    base.slotKeys = keys;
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
