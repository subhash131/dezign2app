import { tool } from "@langchain/core/tools";
import { logger } from "@workspace/logger";
import {
  LEGO_COMPONENT_REGISTRY,
  LEGO_PALETTE_CATEGORIES,
  buildDefaultStudioNode,
  deleteStudioNode,
  duplicateStudioNode,
  findParentFrame,
  findStudioNodeById,
  generateCanvasId,
  getLegoComponentSpec,
  groupStudioNodesInFrame,
  insertStudioNode,
  isDescendantOf,
  isSidebarStudioNode,
  moveStudioNode,
  resolveNodeEffectiveLayout,
  unwrapStudioFrame,
  updateStudioNodeById,
  wrapStudioNodeInFrame,
  type ComponentBindingType,
  type CustomStudioComponent,
  type DesignStyleConfig,
  type MotionPreset,
  type NodeLike,
  type OverlayComponentConfig,
  type PageSection,
  type StudioBindingSource,
  type StudioBoxLayout,
  type StudioCollectionConfig,
  type StudioComponentNode,
  type StudioEventBinding,
  type StudioFrameDisplay,
  type StudioFrameLayout,
  type StudioFrameNode,
  type StudioNode,
  type StudioRepeatConfig,
  type StudioResponsiveOverrides,
  type ThemeDesignTokens,
  type VisibilityRule,
} from "@workspace/canvas";
import {
  customStudioComponentSchema,
  designStyleConfigSchema,
  motionPresetSchema,
  overlayComponentConfigSchema,
  studioBindingSourceSchema,
  studioBoxLayoutSchema,
  studioCollectionConfigSchema,
  studioEventBindingSchema,
  studioFrameDisplaySchema,
  studioFrameLayoutSchema,
  studioHtmlTagSchema,
  studioRepeatConfigSchema,
  studioResponsiveOverridesSchema,
  themeDesignTokensSchema,
  visibilityRuleSchema,
} from "@workspace/canvas/schemas";
import { z } from "zod";
import { convexPatchNodeData, fetchCanvasElements } from "../../../utils";
import { deepMergePlainObjects, resolveToolContext, snapshotToCanvasRecords } from "../../shared";
import { isPlainObject, readOptionalString, readPlainObjectArray } from "../helpers";
import { hydrateTargetWebPageNode, resolveTargetWebPage } from "./sectionHelpers";
import {
  fetchProjectStudioState,
  isLayoutWebPageNode,
  persistWebAppStudioDocument,
  persistWebPageStudioRoot,
  resolveStudioRootForNode,
  summarizeStudioTree,
} from "./studioHelpers";

const studioDraftNodeFields = {
  id: z.string().optional(),
  nodeType: z.enum(["frame", "component", "children-slot"]).optional(),
  componentType: z
    .string()
    .optional()
    .describe(
      "Shadcn/Studio component type (e.g. 'button', 'card', 'input', 'table', 'tabs', 'dialog', 'sheet', 'sidebar', 'topbar', 'chat', 'text', 'badge', 'select', 'form', 'field', 'alert', 'avatar', 'empty', 'separator', 'link', 'image', 'icon', 'frame', 'stack-v', 'stack-h', 'children-slot')",
    ),
  name: z.string(),
  label: z.string().optional(),
  variant: z.string().optional(),
  placeholder: z.string().optional(),
  description: z.string().optional(),
  locked: z.boolean().optional(),
  hidden: z.boolean().optional(),
  linkTo: z.string().optional(),
  href: z.string().optional(),
  src: z.string().optional(),
  alt: z.string().optional(),
  layout: studioBoxLayoutSchema.partial().optional(),
  frameLayout: studioFrameLayoutSchema.partial().optional(),
  responsive: studioResponsiveOverridesSchema.optional(),
  style: designStyleConfigSchema.optional(),
  motionPreset: motionPresetSchema.optional(),
  visibilityRule: visibilityRuleSchema.optional(),
  repeat: studioRepeatConfigSchema.optional(),
  dataset: z.record(z.string(), z.string()).optional(),
  renderMode: z.enum(["server", "client"]).optional(),
  htmlTag: studioHtmlTagSchema.optional(),
  sectionId: z.string().optional(),
  suspenseFallback: z.string().optional(),
  animateRouteTransitions: z.boolean().optional(),
  valueStateName: z.string().optional(),
  valueSourceType: z.enum(["store", "local"]).optional(),
  valueStoreName: z.string().optional(),
  disabledStateName: z.string().optional(),
  disabledStoreName: z.string().optional(),
  loadingStateName: z.string().optional(),
  loadingStoreName: z.string().optional(),
  triggerEvent: z.string().optional(),
  actionId: z.string().optional(),
  actionName: z.string().optional(),
  propMappings: z.record(z.string(), z.any()).optional(),
  bindings: z.record(z.string(), studioBindingSourceSchema).optional(),
  collectionConfig: studioCollectionConfigSchema.optional(),
  eventBindings: z.record(z.string(), studioEventBindingSchema).optional(),
  overlayConfig: overlayComponentConfigSchema.optional(),
  customComponentId: z.string().optional(),
  children: z.lazy(() => z.array(studioDraftNodeSchema)).optional(),
  slots: z.lazy(() => z.record(z.string(), z.array(studioDraftNodeSchema))).optional(),
};

export const studioDraftNodeSchema: z.ZodType<StudioDraftNodeInput> = z.object(
  studioDraftNodeFields,
);

export const studioDraftNodePatchSchema = z
  .object({
    ...studioDraftNodeFields,
    // Accept flat frameLayout / box layout convenience keys in case the LLM emits them directly on `patch`
    display: studioFrameDisplaySchema.optional(),
    gap: z.number().optional(),
    wrap: z.boolean().optional(),
    padding: studioFrameLayoutSchema.shape.padding.optional(),
    alignItems: studioFrameLayoutSchema.shape.alignItems.optional(),
    justifyContent: studioFrameLayoutSchema.shape.justifyContent.optional(),
    gridColumns: z.number().optional(),
    gridMinColWidthPx: z.number().optional(),
    position: studioBoxLayoutSchema.shape.position.optional(),
    pins: studioBoxLayoutSchema.shape.pins.optional(),
    widthMode: studioBoxLayoutSchema.shape.widthMode.optional(),
    widthValue: z.string().optional(),
    heightMode: studioBoxLayoutSchema.shape.heightMode.optional(),
    heightValue: z.string().optional(),
    minWidth: z.string().optional(),
    maxWidth: z.string().optional(),
    minHeight: z.string().optional(),
    maxHeight: z.string().optional(),
    aspectRatio: z.string().optional(),
    zIndex: z.number().optional(),
    overflow: studioBoxLayoutSchema.shape.overflow.optional(),
  })
  .partial();

interface StudioDraftNodeInput {
  id?: string;
  nodeType?: "frame" | "component" | "children-slot";
  componentType?: string;
  name: string;
  label?: string;
  variant?: string;
  placeholder?: string;
  description?: string;
  locked?: boolean;
  hidden?: boolean;
  linkTo?: string;
  href?: string;
  src?: string;
  alt?: string;
  layout?: Partial<StudioBoxLayout>;
  frameLayout?: Partial<StudioFrameLayout>;
  responsive?: StudioResponsiveOverrides;
  style?: DesignStyleConfig;
  motionPreset?: MotionPreset;
  visibilityRule?: VisibilityRule;
  repeat?: StudioRepeatConfig;
  dataset?: Record<string, string>;
  renderMode?: "server" | "client";
  htmlTag?: StudioFrameNode["htmlTag"];
  sectionId?: string;
  suspenseFallback?: string;
  animateRouteTransitions?: boolean;
  valueStateName?: string;
  valueSourceType?: "store" | "local";
  valueStoreName?: string;
  disabledStateName?: string;
  disabledStoreName?: string;
  loadingStateName?: string;
  loadingStoreName?: string;
  triggerEvent?: string;
  actionId?: string;
  actionName?: string;
  propMappings?: Record<string, unknown>;
  bindings?: Record<string, StudioBindingSource>;
  collectionConfig?: StudioCollectionConfig;
  eventBindings?: Record<string, StudioEventBinding>;
  overlayConfig?: OverlayComponentConfig;
  customComponentId?: string;
  children?: StudioDraftNodeInput[];
  slots?: Record<string, StudioDraftNodeInput[]>;
}

interface PageBindingCatalog {
  actions: Array<{
    id: string;
    name: string;
    event: string;
    sectionId: string;
    sectionName: string;
  }>;
  states: Array<{
    id: string;
    name: string;
    type: string;
    sourceType: "store" | "local";
    storeName?: string;
    sectionId: string;
  }>;
  localHooks: Array<{
    id: string;
    name: string;
    hookType: string;
    setterName?: string;
    scope: "page" | "section";
    sectionId?: string;
  }>;
}

function collectPageBindingCatalog(
  page: NodeLike,
  allNodes: readonly NodeLike[],
): PageBindingCatalog {
  const sections = Array.isArray(page.data?.sections)
    ? (page.data.sections as PageSection[])
    : [];
  const actions: PageBindingCatalog["actions"] = [];
  const states: PageBindingCatalog["states"] = [];
  const localHooks: PageBindingCatalog["localHooks"] = [];

  const pageHooks = readPlainObjectArray(page.data?.localHooks);
  for (const h of pageHooks) {
    const name = readOptionalString(h, "name");
    if (!name) continue;
    localHooks.push({
      id: readOptionalString(h, "id") || name,
      name,
      hookType: readOptionalString(h, "hookType") || "useState",
      setterName: readOptionalString(h, "setterName"),
      scope: "page",
    });
  }

  for (const sec of sections) {
    for (const act of sec.actions || []) {
      actions.push({
        id: act.id,
        name: act.name,
        event: act.event || "click",
        sectionId: sec.id,
        sectionName: sec.name,
      });
    }
    for (const st of sec.stateObjects || []) {
      states.push({
        id: st.id,
        name: st.name,
        type: st.type || "string",
        sourceType: st.storeName || st.storeId ? "store" : "local",
        storeName: st.storeName,
        sectionId: sec.id,
      });
    }
    for (const st of sec.states || []) {
      states.push({
        id: st.id,
        name: st.name,
        type: st.type || "string",
        sourceType: "local",
        sectionId: sec.id,
      });
    }
    for (const h of sec.localHooks || []) {
      localHooks.push({
        id: h.id,
        name: h.name,
        hookType: h.hookType || "useState",
        setterName: h.setterName,
        scope: "section",
        sectionId: sec.id,
      });
    }
  }

  // Also include Zustand stores connected/referenced by the project
  for (const n of allNodes) {
    if (n.type !== "state_store") continue;
    const storeName =
      readOptionalString(n.data, "storeName") ||
      readOptionalString(n.data, "label") ||
      n.id;
    for (const f of readPlainObjectArray(n.data?.fields)) {
      const fName = readOptionalString(f, "name");
      if (!fName) continue;
      if (
        !states.some(
          (s) =>
            s.name.toLowerCase() === fName.toLowerCase() &&
            s.storeName?.toLowerCase() === storeName.toLowerCase(),
        )
      ) {
        states.push({
          id: readOptionalString(f, "id") || fName,
          name: fName,
          type: readOptionalString(f, "type") || "string",
          sourceType: "store",
          storeName,
          sectionId: "",
        });
      }
    }
  }

  return { actions, states, localHooks };
}

function resolveActionRef(
  catalog: PageBindingCatalog,
  actionId?: string,
  actionName?: string,
): { actionId?: string; actionName?: string } {
  if (actionId) {
    const matched = catalog.actions.find((a) => a.id === actionId);
    if (matched) return { actionId: matched.id, actionName: matched.name };
  }
  if (actionName) {
    const key = actionName.trim().toLowerCase();
    const matched = catalog.actions.find((a) => a.name.trim().toLowerCase() === key);
    if (matched) return { actionId: matched.id, actionName: matched.name };
  }
  return {
    ...(actionId ? { actionId } : {}),
    ...(actionName ? { actionName } : {}),
  };
}

function resolveStateRef(
  catalog: PageBindingCatalog,
  stateName?: string,
  storeName?: string,
): { stateName?: string; sourceType?: "store" | "local"; storeName?: string } {
  if (!stateName) return {};
  const key = stateName.trim().toLowerCase();
  const matched =
    catalog.states.find(
      (s) =>
        s.name.trim().toLowerCase() === key &&
        (!storeName || s.storeName?.toLowerCase() === storeName.toLowerCase()),
    ) ?? catalog.states.find((s) => s.name.trim().toLowerCase() === key);
  if (matched) {
    return {
      stateName: matched.name,
      sourceType: matched.sourceType,
      ...(matched.storeName ? { storeName: matched.storeName } : {}),
    };
  }
  return {
    stateName,
    ...(storeName ? { sourceType: "store" as const, storeName } : {}),
  };
}

function resolveParentWebApp(
  targetPage: NodeLike | undefined,
  nodes: readonly NodeLike[],
  edges: readonly { source: string; target: string }[],
  requestedWebAppId?: string,
): NodeLike | undefined {
  if (requestedWebAppId) {
    return nodes.find((n) => n.id === requestedWebAppId && n.type === "webApp");
  }
  if (targetPage) {
    const edge = edges.find(
      (e) =>
        (e.target === targetPage.id &&
          nodes.find((n) => n.id === e.source)?.type === "webApp") ||
        (e.source === targetPage.id &&
          nodes.find((n) => n.id === e.target)?.type === "webApp"),
    );
    if (edge) {
      const appId = edge.source === targetPage.id ? edge.target : edge.source;
      const found = nodes.find((n) => n.id === appId && n.type === "webApp");
      if (found) return found;
    }
  }
  return nodes.find((n) => n.type === "webApp");
}

function resolveStudioEventBindings(
  eventBindings: Record<string, StudioEventBinding> | undefined,
  catalog: PageBindingCatalog,
): Record<string, StudioEventBinding> | undefined {
  if (!eventBindings) return undefined;
  return Object.fromEntries(
    Object.entries(eventBindings).map(([key, ev]) => {
      if (ev.targetKind === "action") {
        return [key, { ...ev, ...resolveActionRef(catalog, ev.actionId, ev.actionName) }];
      }
      return [key, ev];
    }),
  );
}

function hydrateDraftNode(
  draft: StudioDraftNodeInput,
  catalog: PageBindingCatalog,
): StudioNode {
  const nodeId = draft.id?.trim() || generateCanvasId("snode");
  const inferredType: ComponentBindingType =
    draft.nodeType === "children-slot"
      ? "children-slot"
      : draft.nodeType === "frame"
        ? "frame"
        : (draft.componentType as ComponentBindingType) ||
          (Array.isArray(draft.children) ? "frame" : "text");

  const baseBuilt = buildDefaultStudioNode({
    id: nodeId,
    name: draft.name,
    componentType: inferredType,
    customComponentId: draft.customComponentId,
  });

  const mergedBase = {
    ...baseBuilt,
    ...(draft.label !== undefined ? { label: draft.label } : {}),
    ...(draft.locked !== undefined ? { locked: draft.locked } : {}),
    ...(draft.hidden !== undefined ? { hidden: draft.hidden } : {}),
    ...(draft.linkTo !== undefined ? { linkTo: draft.linkTo } : {}),
    ...(draft.repeat !== undefined ? { repeat: draft.repeat } : {}),
    ...(draft.responsive !== undefined ? { responsive: draft.responsive } : {}),
    ...(draft.style !== undefined
      ? { style: { ...(baseBuilt.style || {}), ...draft.style } }
      : {}),
    ...(draft.motionPreset !== undefined ? { motionPreset: draft.motionPreset } : {}),
    ...(draft.visibilityRule !== undefined
      ? { visibilityRule: draft.visibilityRule }
      : {}),
    ...(draft.dataset !== undefined ? { dataset: draft.dataset } : {}),
    layout: {
      ...baseBuilt.layout,
      ...(draft.layout ?? {}),
    },
  };

  if (baseBuilt.nodeType === "children-slot") {
    return {
      ...mergedBase,
      nodeType: "children-slot",
      ...(draft.suspenseFallback !== undefined
        ? { suspenseFallback: draft.suspenseFallback }
        : {}),
      ...(draft.animateRouteTransitions !== undefined
        ? { animateRouteTransitions: draft.animateRouteTransitions }
        : {}),
    };
  }

  if (baseBuilt.nodeType === "frame") {
    const hydratedChildren = (draft.children ?? []).map((child) =>
      hydrateDraftNode(child, catalog),
    );
    const resolvedFrameEventBindings = resolveStudioEventBindings(
      draft.eventBindings,
      catalog,
    );
    return {
      ...mergedBase,
      nodeType: "frame",
      frameLayout: {
        ...baseBuilt.frameLayout,
        ...(draft.frameLayout ?? {}),
      },
      children: hydratedChildren,
      ...(draft.renderMode !== undefined ? { renderMode: draft.renderMode } : {}),
      ...(draft.htmlTag !== undefined ? { htmlTag: draft.htmlTag } : {}),
      ...(draft.sectionId !== undefined ? { sectionId: draft.sectionId } : {}),
      ...(resolvedFrameEventBindings !== undefined
        ? { eventBindings: resolvedFrameEventBindings }
        : {}),
    };
  }

  const resolvedAction = resolveActionRef(catalog, draft.actionId, draft.actionName);
  const resolvedValue = resolveStateRef(
    catalog,
    draft.valueStateName,
    draft.valueStoreName,
  );
  const resolvedEventBindings: StudioComponentNode["eventBindings"] =
    resolveStudioEventBindings(draft.eventBindings, catalog) ?? baseBuilt.eventBindings;

  let mergedSlots = baseBuilt.slots;
  const effectiveDraftSlots: Record<string, StudioDraftNodeInput[]> | undefined =
    draft.slots ??
    (Array.isArray(draft.children) && draft.children.length > 0 && baseBuilt.slots
      ? (() => {
          const slotKeys = Object.keys(baseBuilt.slots);
          const primaryKey =
            ["content", "fields", "body", "overlay", "items"].find((k) =>
              slotKeys.includes(k),
            ) ?? slotKeys[0];
          return primaryKey ? { [primaryKey]: draft.children } : undefined;
        })()
      : undefined);
  if (effectiveDraftSlots) {
    const nextSlots: Record<string, StudioFrameNode> = { ...(baseBuilt.slots || {}) };
    for (const [slotKey, slotChildrenDrafts] of Object.entries(effectiveDraftSlots)) {
      const existingSlot = nextSlots[slotKey];
      const hydratedSlotChildren = slotChildrenDrafts.map((c) =>
        hydrateDraftNode(c, catalog),
      );
      if (existingSlot) {
        nextSlots[slotKey] = {
          ...existingSlot,
          children: hydratedSlotChildren,
        };
      } else {
        nextSlots[slotKey] = {
          id: `${nodeId}-slot-${slotKey}`,
          nodeType: "frame",
          name: slotKey,
          label: slotKey,
          slotKey,
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          frameLayout: { display: "stack-v", gap: 4 },
          children: hydratedSlotChildren,
        };
      }
    }
    mergedSlots = nextSlots;
  }

  const compNode: StudioComponentNode = {
    ...(mergedBase as StudioComponentNode),
    nodeType: "component",
    componentType: baseBuilt.componentType,
    ...(draft.variant !== undefined ? { variant: draft.variant } : {}),
    ...(draft.placeholder !== undefined ? { placeholder: draft.placeholder } : {}),
    ...(draft.description !== undefined ? { description: draft.description } : {}),
    ...(draft.href !== undefined ? { href: draft.href } : {}),
    ...(draft.src !== undefined ? { src: draft.src } : {}),
    ...(draft.alt !== undefined ? { alt: draft.alt } : {}),
    ...(resolvedValue.stateName ? { valueStateName: resolvedValue.stateName } : {}),
    ...(draft.valueSourceType || resolvedValue.sourceType
      ? { valueSourceType: draft.valueSourceType ?? resolvedValue.sourceType }
      : {}),
    ...(resolvedValue.storeName ? { valueStoreName: resolvedValue.storeName } : {}),
    ...(draft.disabledStateName !== undefined
      ? { disabledStateName: draft.disabledStateName }
      : {}),
    ...(draft.disabledStoreName !== undefined
      ? { disabledStoreName: draft.disabledStoreName }
      : {}),
    ...(draft.loadingStateName !== undefined
      ? { loadingStateName: draft.loadingStateName }
      : {}),
    ...(draft.loadingStoreName !== undefined
      ? { loadingStoreName: draft.loadingStoreName }
      : {}),
    ...(draft.triggerEvent !== undefined ? { triggerEvent: draft.triggerEvent } : {}),
    ...(resolvedAction.actionId ? { actionId: resolvedAction.actionId } : {}),
    ...(resolvedAction.actionName ? { actionName: resolvedAction.actionName } : {}),
    ...(draft.propMappings !== undefined
      ? {
          propMappings: {
            ...(baseBuilt.propMappings || {}),
            ...draft.propMappings,
          } as StudioComponentNode["propMappings"],
        }
      : {}),
    ...(draft.bindings !== undefined
      ? {
          bindings: {
            ...(baseBuilt.bindings || {}),
            ...draft.bindings,
          },
        }
      : {}),
    ...(draft.collectionConfig !== undefined
      ? { collectionConfig: draft.collectionConfig }
      : {}),
    ...(resolvedEventBindings !== undefined
      ? { eventBindings: resolvedEventBindings }
      : {}),
    ...(draft.overlayConfig !== undefined
      ? {
          overlayConfig: {
            ...(baseBuilt.overlayConfig || {}),
            ...draft.overlayConfig,
          },
        }
      : {}),
    ...(mergedSlots ? { slots: mergedSlots } : {}),
  };

  // Validate against registry spec when helpful (keeps customComponentId flexible)
  getLegoComponentSpec(compNode.componentType);
  return compNode;
}

function syncSidebarOrderIfNeeded(
  root: StudioFrameNode,
  sidebarNodeId: string,
  side: "left" | "right",
): StudioFrameNode {
  const target = findStudioNodeById(root, sidebarNodeId);
  if (!target || !isSidebarStudioNode(target)) return root;
  const parentInfo = findParentFrame(root, sidebarNodeId);
  if (!parentInfo) return root;
  const parentEff = resolveNodeEffectiveLayout(parentInfo.parent, "desktop");
  if (parentEff.frameLayout?.display !== "stack-h") return root;
  const targetIndex = side === "right" ? parentInfo.parent.children.length : 0;
  return moveStudioNode(root, sidebarNodeId, parentInfo.parent.id, targetIndex);
}

function findPageOrLayout(
  nodes: readonly NodeLike[],
  opts: { webPageNodeId?: string; route?: string; fallbackNodeId?: string },
): NodeLike | undefined {
  const webPages = nodes.filter((n) => n.type === "webPage");
  if (opts.webPageNodeId) {
    const exact = webPages.find((n) => n.id === opts.webPageNodeId);
    if (exact) return exact;
  }
  const ref = (opts.webPageNodeId || opts.route || "").trim();
  if (ref) {
    return resolveTargetWebPage(webPages, ref);
  }
  if (opts.fallbackNodeId) {
    return webPages.find((n) => n.id === opts.fallbackNodeId);
  }
  return undefined;
}

function resolveStudioNodeIdByIdOrUniqueName(
  root: StudioFrameNode,
  ref: string,
): StudioNode | null {
  const byId = findStudioNodeById(root, ref);
  if (byId) return byId;
  const key = ref.trim().toLowerCase();
  if (!key) return null;
  const matches: StudioNode[] = [];
  const visit = (n: StudioNode) => {
    if (
      n.name.trim().toLowerCase() === key ||
      (n.label && n.label.trim().toLowerCase() === key)
    ) {
      matches.push(n);
    }
    if (n.nodeType === "frame") {
      n.children.forEach(visit);
    } else if (n.nodeType === "component" && n.slots) {
      Object.values(n.slots).forEach(visit);
    }
  };
  visit(root);
  return matches.length === 1 ? matches[0]! : null;
}

function resolveFallbackNodeId(state: unknown): string | undefined {
  if (!state || typeof state !== "object") return undefined;
  const raw = (state as Record<string, unknown>).nodeId;
  return typeof raw === "string" && raw.trim() ? raw.trim() : undefined;
}

/**
 * Tool 1: Inspect the Studio v2 node tree, WebApp themeTokens/customComponents,
 * and available page actions/state bindings.
 */
export const inspectStudioTreeTool = tool(
  async (input, config) => {
    const { state, projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);
    const fallbackNodeId = resolveFallbackNodeId(state);
    const page = await hydrateTargetWebPageNode({
      convex,
      projectId,
      nodes,
      page: findPageOrLayout(nodes, {
        webPageNodeId: input.webPageNodeId,
        route: input.route,
        fallbackNodeId: input.webAppNodeId ? undefined : fallbackNodeId,
      }),
    });
    const webApp = resolveParentWebApp(page, nodes, edges, input.webAppNodeId);
    const { studioDocsMap } = await fetchProjectStudioState(convex, projectId);

    if (!page && !webApp) {
      return JSON.stringify({
        ok: false,
        error: "target_not_found",
        message: "Could not find a matching WebPage or WebApp node on the canvas.",
      });
    }

    const webAppDoc = webApp ? studioDocsMap[webApp.id] : undefined;
    const themeTokens =
      webAppDoc?.themeTokens ?? (webApp?.data?.themeTokens as ThemeDesignTokens | undefined);
    const customComponents =
      webAppDoc?.customComponents ??
      (webApp?.data?.customComponents as CustomStudioComponent[] | undefined);

    if (!page) {
      return JSON.stringify({
        ok: true,
        webAppNodeId: webApp?.id,
        themeTokens: themeTokens ?? {},
        customComponents: customComponents ?? [],
      });
    }

    const { root, source } = resolveStudioRootForNode(page, studioDocsMap);
    const bindingCatalog =
      input.includeAvailableBindings !== false
        ? collectPageBindingCatalog(page, nodes)
        : undefined;

    return JSON.stringify({
      ok: true,
      webPageNodeId: page.id,
      label: readOptionalString(page.data, "label") || page.id,
      route: readOptionalString(page.data, "route"),
      isLayout: isLayoutWebPageNode(page),
      webAppNodeId: webApp?.id,
      studioSource: source,
      studioTree: summarizeStudioTree(root, input.maxDepth ?? 8),
      themeTokens: themeTokens ?? {},
      customComponents: (customComponents ?? []).map((c) => ({
        id: c.id,
        name: c.name,
        mode: c.mode,
        description: c.description,
      })),
      ...(bindingCatalog ? { availableBindings: bindingCatalog } : {}),
    });
  },
  {
    name: "inspect_studio_tree",
    description:
      "Inspect a WebPage or zone Layout's Webpage Studio v2 node tree (`StudioFrameNode` / `StudioComponentNode` / `StudioChildrenSlotNode`), the parent WebApp's `themeTokens` and `customComponents`, and available actions/state bindings for Studio editing.",
    schema: z.object({
      webPageNodeId: z
        .string()
        .optional()
        .describe("Target WebPage or layout node ID (e.g. 'page-...')"),
      route: z
        .string()
        .optional()
        .describe("Optional route path (e.g. '/', '/dashboard') to resolve the WebPage if webPageNodeId is omitted"),
      webAppNodeId: z
        .string()
        .optional()
        .describe("Optional WebApp node ID to inspect themeTokens/customComponents alone"),
      includeAvailableBindings: z
        .boolean()
        .optional()
        .default(true)
        .describe("Include available page actions, StateStore/local stateObjects, and localHooks"),
      maxDepth: z.number().int().min(1).max(16).optional().default(8),
    }),
  },
);

/**
 * Tool 2: Create or replace a Webpage Studio v2 tree (or frame subtree) and sync to Convex.
 */
export const upsertStudioTreeTool = tool(
  async (input, config) => {
    const { state, projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);
    const page = await hydrateTargetWebPageNode({
      convex,
      projectId,
      nodes,
      page: findPageOrLayout(nodes, {
        webPageNodeId: input.webPageNodeId,
        route: input.route,
        fallbackNodeId: resolveFallbackNodeId(state),
      }),
    });

    if (!page) {
      return JSON.stringify({
        ok: false,
        error: "webpage_not_found",
        message: `WebPage "${input.webPageNodeId || input.route || ""}" not found.`,
      });
    }

    const { studioDocsMap } = await fetchProjectStudioState(convex, projectId);
    const { root: existingRoot } = resolveStudioRootForNode(page, studioDocsMap);
    const catalog = collectPageBindingCatalog(page, nodes);
    const isLayout = isLayoutWebPageNode(page);

    const hydratedChildrenCount = Array.isArray(input.rootFrame.children)
      ? input.rootFrame.children.length
      : 0;
    if (
      hydratedChildrenCount === 0 &&
      input.mode === "replace_root" &&
      (!input.targetFrameId || input.targetFrameId === existingRoot.id) &&
      existingRoot.children.length > 0
    ) {
      return JSON.stringify({
        ok: false,
        error: "empty_studio_tree_rejected",
        message:
          "Refused to replace a populated Studio root frame with an empty `children: []` array. Provide the full `children[]` components/frames (e.g. Card -> EmailInput, PasswordInput, ErrorAlert, LoginButton) or use `mode: 'append_children'` / `mutate_studio_node`.",
      });
    }
    if (hydratedChildrenCount === 0 && input.mode === "append_children") {
      return JSON.stringify({
        ok: false,
        error: "empty_children_rejected",
        message:
          "`mode: 'append_children'` requires non-empty `rootFrame.children[]` containing the actual frame/component nodes to append.",
      });
    }

    let nextRoot: StudioFrameNode;
    if (input.targetFrameId) {
      const targetFrame = findStudioNodeById(existingRoot, input.targetFrameId);
      if (!targetFrame || targetFrame.nodeType !== "frame") {
        return JSON.stringify({
          ok: false,
          error: "target_frame_not_found",
          message: `Frame "${input.targetFrameId}" not found on WebPage "${page.id}".`,
        });
      }
      const hydrated = hydrateDraftNode(input.rootFrame, catalog);
      if (hydrated.nodeType !== "frame") {
        return JSON.stringify({
          ok: false,
          error: "invalid_frame",
          message: "rootFrame must resolve to a frame node.",
        });
      }
      if (input.mode === "append_children") {
        nextRoot = updateStudioNodeById(existingRoot, targetFrame.id, (cur) =>
          cur.nodeType === "frame"
            ? { ...cur, children: [...cur.children, ...hydrated.children] }
            : cur,
        );
      } else {
        nextRoot = updateStudioNodeById(existingRoot, targetFrame.id, () => ({
          ...hydrated,
          id: targetFrame.id,
        }));
      }
    } else if (input.mode === "append_children") {
      const hydratedChildren = (input.rootFrame.children ?? []).map((c) =>
        hydrateDraftNode(c, catalog),
      );
      nextRoot = {
        ...existingRoot,
        ...(input.rootFrame.frameLayout
          ? {
              frameLayout: {
                ...existingRoot.frameLayout,
                ...input.rootFrame.frameLayout,
              },
            }
          : {}),
        ...(input.rootFrame.layout
          ? { layout: { ...existingRoot.layout, ...input.rootFrame.layout } }
          : {}),
        ...(input.rootFrame.style
          ? { style: { ...(existingRoot.style || {}), ...input.rootFrame.style } }
          : {}),
        children: [...existingRoot.children, ...hydratedChildren],
      };
    } else {
      const hydrated = hydrateDraftNode(
        {
          ...input.rootFrame,
          id: input.rootFrame.id || existingRoot.id,
          nodeType: "frame",
        },
        catalog,
      );
      if (hydrated.nodeType !== "frame") {
        return JSON.stringify({
          ok: false,
          error: "invalid_root",
          message: "rootFrame must be a frame node.",
        });
      }
      nextRoot = hydrated;
    }

    const saved = await persistWebPageStudioRoot(convex, projectId, page, nextRoot);

    logger.info(
      `[upsert_studio_tree] page=${page.id} isLayout=${isLayout} mode=${input.mode} records=${saved.recordCount} projectedSections=${saved.projectedSectionsCount}`,
    );

    return JSON.stringify({
      ok: true,
      webPageNodeId: page.id,
      rootNodeId: saved.normalizedRoot.id,
      recordCount: saved.recordCount,
      projectedSectionsCount: saved.projectedSectionsCount,
      studioTree: summarizeStudioTree(saved.normalizedRoot, 6),
      message: `Synced Studio v2 tree (${saved.recordCount} nodes) for "${readOptionalString(page.data, "label") || page.id}".`,
    });
  },
  {
    name: "upsert_studio_tree",
    description:
      "Create, replace, or append a Webpage Studio v2 node tree (`StudioFrameNode` with `frameLayout`, `layout`, `responsive`, `style`, `slots`, `bindings`, `eventBindings`, `visibilityRule`, `repeat`) for a WebPage or Layout node, syncing `webpage_studio_nodes` + `webpage_studio_documents` and projecting bindings back to `WebPageNode.data.sections`.",
    schema: z.object({
      webPageNodeId: z.string().optional().describe("Target WebPage or Layout node ID"),
      route: z.string().optional().describe("Optional route path when webPageNodeId is omitted"),
      mode: z
        .enum(["replace_root", "append_children"])
        .optional()
        .default("replace_root")
        .describe("'replace_root' replaces the full root (or targetFrameId); 'append_children' appends rootFrame.children to existing root/targetFrameId"),
      targetFrameId: z
        .string()
        .optional()
        .describe("Optional nested frame ID to update/append into instead of the page root"),
      rootFrame: studioDraftNodeSchema.describe(
        "Declarative Studio frame tree. Use nodeType='frame' with frameLayout ({ display: 'stack-v'|'stack-h'|'grid'|'free', gap, padding, alignItems, justifyContent, gridColumns }), nodeType='children-slot' inside layouts, and nodeType='component' with componentType from LEGO_COMPONENT_REGISTRY.",
      ),
    }),
  },
);

/**
 * Tool 3: Targeted Studio node operations (insert, update, move, wrap, unwrap, group, delete, duplicate).
 */
export const mutateStudioNodeTool = tool(
  async (input, config) => {
    const { state, projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);
    const page = await hydrateTargetWebPageNode({
      convex,
      projectId,
      nodes,
      page: findPageOrLayout(nodes, {
        webPageNodeId: input.webPageNodeId,
        route: input.route,
        fallbackNodeId: resolveFallbackNodeId(state),
      }),
    });

    if (!page) {
      return JSON.stringify({
        ok: false,
        error: "webpage_not_found",
        message: `WebPage "${input.webPageNodeId || input.route || ""}" not found.`,
      });
    }

    const { studioDocsMap } = await fetchProjectStudioState(convex, projectId);
    const { root: existingRoot } = resolveStudioRootForNode(page, studioDocsMap);
    const catalog = collectPageBindingCatalog(page, nodes);
    const isLayout = isLayoutWebPageNode(page);

    const resolveTargetContainerId = (
      containerId?: string,
      slotKey?: string,
    ): string | null => {
      const baseId = containerId || existingRoot.id;
      const found = resolveStudioNodeIdByIdOrUniqueName(existingRoot, baseId);
      if (!found) return null;
      if (found.nodeType === "component" && found.slots) {
        if (slotKey) {
          return found.slots[slotKey]?.id ?? null;
        }
        const primarySlot =
          found.slots.content ??
          found.slots.fields ??
          found.slots.body ??
          found.slots.overlay ??
          found.slots.items ??
          Object.values(found.slots)[0];
        return primarySlot ? primarySlot.id : null;
      }
      return found.nodeType === "frame" ? found.id : null;
    };

    let nextRoot = existingRoot;
    let affectedNodeId: string | null = input.targetNodeId ?? null;
    let reorderedChildIds: string[] | undefined;

    switch (input.operation) {
      case "insert": {
        if (!input.node) {
          return JSON.stringify({
            ok: false,
            error: "node_required",
            message: "`node` is required for operation='insert'.",
          });
        }
        const parentId = resolveTargetContainerId(input.parentFrameId, input.slotKey);
        if (!parentId) {
          return JSON.stringify({
            ok: false,
            error: "parent_frame_not_found",
            message: `Parent frame "${input.parentFrameId || existingRoot.id}"${input.slotKey ? ` (slot "${input.slotKey}")` : ""} not found.`,
          });
        }
        const hydrated = hydrateDraftNode(input.node, catalog);
        affectedNodeId = hydrated.id;
        nextRoot = insertStudioNode(existingRoot, parentId, hydrated, input.index);
        break;
      }
      case "update": {
        if (!input.targetNodeId) {
          return JSON.stringify({
            ok: false,
            error: "target_node_required",
            message: "`targetNodeId` is required for operation='update'.",
          });
        }
        const existingTarget = resolveStudioNodeIdByIdOrUniqueName(
          existingRoot,
          input.targetNodeId,
        );
        if (!existingTarget) {
          return JSON.stringify({
            ok: false,
            error: "target_node_not_found",
            message: `Studio node "${input.targetNodeId}" not found.`,
          });
        }
        affectedNodeId = existingTarget.id;
        const rawPatch = input.patch ?? {};
        const flatFrameLayoutPatch: Partial<StudioFrameLayout> = {
          ...(rawPatch.display !== undefined ? { display: rawPatch.display } : {}),
          ...(rawPatch.gap !== undefined ? { gap: rawPatch.gap } : {}),
          ...(rawPatch.wrap !== undefined ? { wrap: rawPatch.wrap } : {}),
          ...(rawPatch.padding !== undefined ? { padding: rawPatch.padding } : {}),
          ...(rawPatch.alignItems !== undefined ? { alignItems: rawPatch.alignItems } : {}),
          ...(rawPatch.justifyContent !== undefined
            ? { justifyContent: rawPatch.justifyContent }
            : {}),
          ...(rawPatch.gridColumns !== undefined ? { gridColumns: rawPatch.gridColumns } : {}),
          ...(rawPatch.gridMinColWidthPx !== undefined
            ? { gridMinColWidthPx: rawPatch.gridMinColWidthPx }
            : {}),
        };
        const flatBoxLayoutPatch: Partial<StudioBoxLayout> = {
          ...(rawPatch.position !== undefined ? { position: rawPatch.position } : {}),
          ...(rawPatch.pins !== undefined ? { pins: rawPatch.pins } : {}),
          ...(rawPatch.widthMode !== undefined ? { widthMode: rawPatch.widthMode } : {}),
          ...(rawPatch.widthValue !== undefined ? { widthValue: rawPatch.widthValue } : {}),
          ...(rawPatch.heightMode !== undefined ? { heightMode: rawPatch.heightMode } : {}),
          ...(rawPatch.heightValue !== undefined ? { heightValue: rawPatch.heightValue } : {}),
          ...(rawPatch.minWidth !== undefined ? { minWidth: rawPatch.minWidth } : {}),
          ...(rawPatch.maxWidth !== undefined ? { maxWidth: rawPatch.maxWidth } : {}),
          ...(rawPatch.minHeight !== undefined ? { minHeight: rawPatch.minHeight } : {}),
          ...(rawPatch.maxHeight !== undefined ? { maxHeight: rawPatch.maxHeight } : {}),
          ...(rawPatch.aspectRatio !== undefined ? { aspectRatio: rawPatch.aspectRatio } : {}),
          ...(rawPatch.zIndex !== undefined ? { zIndex: rawPatch.zIndex } : {}),
          ...(rawPatch.overflow !== undefined ? { overflow: rawPatch.overflow } : {}),
        };
        const mergedFrameLayoutPatch =
          rawPatch.frameLayout !== undefined || Object.keys(flatFrameLayoutPatch).length > 0
            ? {
                ...flatFrameLayoutPatch,
                ...(rawPatch.frameLayout ?? {}),
              }
            : undefined;
        const mergedBoxLayoutPatch =
          rawPatch.layout !== undefined || Object.keys(flatBoxLayoutPatch).length > 0
            ? {
                ...flatBoxLayoutPatch,
                ...(rawPatch.layout ?? {}),
              }
            : undefined;
        const patch = {
          ...rawPatch,
          ...(mergedFrameLayoutPatch ? { frameLayout: mergedFrameLayoutPatch } : {}),
          ...(mergedBoxLayoutPatch ? { layout: mergedBoxLayoutPatch } : {}),
        };
        const hasAnyPatchKey = Object.entries(patch).some(
          ([, v]) => v !== undefined,
        );
        if (!hasAnyPatchKey) {
          return JSON.stringify({
            ok: false,
            error: "empty_patch",
            message:
              "`patch` contained no recognized fields to update. Pass `frameLayout`, `layout`, `responsive`, `style`, `label`, `bindings`, etc.",
          });
        }
        nextRoot = updateStudioNodeById(existingRoot, existingTarget.id, (cur) => {
          const updatedBase: StudioNode = {
            ...cur,
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            ...(patch.label !== undefined ? { label: patch.label } : {}),
            ...(patch.locked !== undefined ? { locked: patch.locked } : {}),
            ...(patch.hidden !== undefined ? { hidden: patch.hidden } : {}),
            ...(patch.linkTo !== undefined ? { linkTo: patch.linkTo } : {}),
            ...(patch.repeat !== undefined ? { repeat: patch.repeat } : {}),
            ...(patch.layout !== undefined
              ? {
                  layout: deepMergePlainObjects(cur.layout, patch.layout),
                }
              : {}),
            ...(patch.responsive !== undefined
              ? {
                  responsive: deepMergePlainObjects(
                    cur.responsive || {},
                    patch.responsive,
                  ) as StudioResponsiveOverrides,
                }
              : {}),
            ...(patch.style !== undefined
              ? {
                  style: deepMergePlainObjects(
                    cur.style || {},
                    patch.style,
                  ) as DesignStyleConfig,
                }
              : {}),
            ...(patch.motionPreset !== undefined
              ? { motionPreset: patch.motionPreset }
              : {}),
            ...(patch.visibilityRule !== undefined
              ? {
                  visibilityRule: {
                    ...deepMergePlainObjects(
                      cur.visibilityRule ?? { mode: "always" as const },
                      patch.visibilityRule,
                    ),
                    mode:
                      patch.visibilityRule.mode ??
                      cur.visibilityRule?.mode ??
                      "always",
                  },
                }
              : {}),
            ...(patch.dataset !== undefined
              ? {
                  dataset:
                    Object.keys(patch.dataset).length === 0
                      ? undefined
                      : { ...(cur.dataset || {}), ...patch.dataset },
                }
              : {}),
          };

          if (updatedBase.nodeType === "frame") {
            const nextFrameEventBindings = patch.eventBindings
              ? {
                  ...(updatedBase.eventBindings || {}),
                  ...(resolveStudioEventBindings(patch.eventBindings, catalog) || {}),
                }
              : updatedBase.eventBindings;
            return {
              ...updatedBase,
              ...(patch.frameLayout !== undefined
                ? {
                    frameLayout: deepMergePlainObjects(
                      updatedBase.frameLayout,
                      patch.frameLayout,
                    ),
                  }
                : {}),
              ...(patch.renderMode !== undefined
                ? { renderMode: patch.renderMode }
                : {}),
              ...(patch.htmlTag !== undefined ? { htmlTag: patch.htmlTag } : {}),
              ...(patch.sectionId !== undefined ? { sectionId: patch.sectionId } : {}),
              ...(nextFrameEventBindings !== undefined
                ? { eventBindings: nextFrameEventBindings }
                : {}),
            };
          }

          if (updatedBase.nodeType === "children-slot") {
            return {
              ...updatedBase,
              ...(patch.suspenseFallback !== undefined
                ? { suspenseFallback: patch.suspenseFallback }
                : {}),
              ...(patch.animateRouteTransitions !== undefined
                ? { animateRouteTransitions: patch.animateRouteTransitions }
                : {}),
            };
          }

          const resolvedAction =
            patch.actionId !== undefined || patch.actionName !== undefined
              ? resolveActionRef(catalog, patch.actionId, patch.actionName)
              : {};
          const resolvedValue =
            patch.valueStateName !== undefined || patch.valueStoreName !== undefined
              ? resolveStateRef(catalog, patch.valueStateName, patch.valueStoreName)
              : {};

          const nextEventBindings = patch.eventBindings
            ? {
                ...(updatedBase.eventBindings || {}),
                ...(resolveStudioEventBindings(patch.eventBindings, catalog) || {}),
              }
            : updatedBase.eventBindings;

          return {
            ...updatedBase,
            ...(patch.variant !== undefined ? { variant: patch.variant } : {}),
            ...(patch.placeholder !== undefined ? { placeholder: patch.placeholder } : {}),
            ...(patch.description !== undefined ? { description: patch.description } : {}),
            ...(patch.href !== undefined ? { href: patch.href } : {}),
            ...(patch.src !== undefined ? { src: patch.src } : {}),
            ...(patch.alt !== undefined ? { alt: patch.alt } : {}),
            ...(resolvedValue.stateName ? { valueStateName: resolvedValue.stateName } : {}),
            ...(patch.valueSourceType || resolvedValue.sourceType
              ? { valueSourceType: patch.valueSourceType ?? resolvedValue.sourceType }
              : {}),
            ...(resolvedValue.storeName ? { valueStoreName: resolvedValue.storeName } : {}),
            ...(patch.triggerEvent !== undefined ? { triggerEvent: patch.triggerEvent } : {}),
            ...(resolvedAction.actionId ? { actionId: resolvedAction.actionId } : {}),
            ...(resolvedAction.actionName ? { actionName: resolvedAction.actionName } : {}),
            ...(patch.propMappings !== undefined
              ? {
                  propMappings: deepMergePlainObjects(
                    (updatedBase.propMappings || {}) as Record<string, unknown>,
                    patch.propMappings as Record<string, unknown>,
                  ) as StudioComponentNode["propMappings"],
                }
              : {}),
            ...(patch.bindings !== undefined
              ? {
                  bindings: deepMergePlainObjects(
                    (updatedBase.bindings || {}) as Record<string, unknown>,
                    patch.bindings as Record<string, unknown>,
                  ) as StudioComponentNode["bindings"],
                }
              : {}),
            ...(patch.collectionConfig !== undefined
              ? {
                  collectionConfig: deepMergePlainObjects(
                    (updatedBase.collectionConfig || {}) as Record<string, unknown>,
                    patch.collectionConfig as Record<string, unknown>,
                  ) as StudioCollectionConfig,
                }
              : {}),
            ...(nextEventBindings !== undefined ? { eventBindings: nextEventBindings } : {}),
            ...(patch.overlayConfig !== undefined
              ? {
                  overlayConfig: deepMergePlainObjects(
                    (updatedBase.overlayConfig || {}) as Record<string, unknown>,
                    patch.overlayConfig as Record<string, unknown>,
                  ) as OverlayComponentConfig,
                }
              : {}),
          };
        });

        const sidebarSide = patch.propMappings?.sidebarSide;
        if (sidebarSide === "left" || sidebarSide === "right") {
          nextRoot = syncSidebarOrderIfNeeded(nextRoot, existingTarget.id, sidebarSide);
        }
        break;
      }
      case "move": {
        if (!input.targetNodeId) {
          return JSON.stringify({
            ok: false,
            error: "target_node_required",
            message: "`targetNodeId` is required for operation='move'.",
          });
        }
        const movingNode = resolveStudioNodeIdByIdOrUniqueName(
          existingRoot,
          input.targetNodeId,
        );
        if (!movingNode) {
          return JSON.stringify({
            ok: false,
            error: "target_node_not_found",
            message: `Studio node "${input.targetNodeId}" not found.`,
          });
        }
        if (movingNode.id === existingRoot.id) {
          return JSON.stringify({
            ok: false,
            error: "cannot_move_root",
            message: "Cannot move the root Studio frame.",
          });
        }
        const currentParentInfo = findParentFrame(existingRoot, movingNode.id);
        if (!currentParentInfo) {
          return JSON.stringify({
            ok: false,
            error: "target_parent_not_found",
            message: `Could not locate current parent frame for "${movingNode.id}".`,
          });
        }
        const parentId =
          input.parentFrameId || input.slotKey
            ? resolveTargetContainerId(input.parentFrameId, input.slotKey)
            : currentParentInfo.parent.id;
        if (!parentId) {
          return JSON.stringify({
            ok: false,
            error: "parent_frame_not_found",
            message: `Destination frame "${input.parentFrameId || existingRoot.id}"${input.slotKey ? ` (slot "${input.slotKey}")` : ""} not found.`,
          });
        }
        if (isDescendantOf(movingNode, parentId)) {
          return JSON.stringify({
            ok: false,
            error: "move_invalid_target",
            message: `Cannot move "${movingNode.id}" into itself or one of its descendants.`,
          });
        }
        affectedNodeId = movingNode.id;
        nextRoot = moveStudioNode(existingRoot, movingNode.id, parentId, input.index);
        break;
      }
      case "reorder": {
        const requestedIds = input.orderedChildIds ?? [];
        if (requestedIds.length === 0) {
          return JSON.stringify({
            ok: false,
            error: "ordered_child_ids_required",
            message: "`orderedChildIds` is required for operation='reorder'.",
          });
        }
        let parentId: string | null = null;
        if (input.parentFrameId || input.slotKey) {
          parentId = resolveTargetContainerId(input.parentFrameId, input.slotKey);
        } else {
          const firstMatch = resolveStudioNodeIdByIdOrUniqueName(
            existingRoot,
            requestedIds[0]!,
          );
          if (firstMatch && firstMatch.id !== existingRoot.id) {
            parentId = findParentFrame(existingRoot, firstMatch.id)?.parent.id ?? null;
          }
        }
        if (!parentId) {
          return JSON.stringify({
            ok: false,
            error: "parent_frame_not_found",
            message: `Container frame${input.parentFrameId ? ` "${input.parentFrameId}"` : ""}${input.slotKey ? ` (slot "${input.slotKey}")` : ""} not found for reorder.`,
          });
        }
        const parentNode = findStudioNodeById(existingRoot, parentId);
        if (!parentNode || parentNode.nodeType !== "frame") {
          return JSON.stringify({
            ok: false,
            error: "parent_frame_not_found",
            message: `Target container "${parentId}" is not a frame.`,
          });
        }

        const resolvedChildIds: string[] = [];
        const seenIds = new Set<string>();
        const invalidIds: string[] = [];
        for (const rawRef of requestedIds) {
          const key = rawRef.trim().toLowerCase();
          const byId = parentNode.children.find((c) => c.id === rawRef);
          const match =
            byId ??
            (() => {
              const nameMatches = parentNode.children.filter(
                (c) =>
                  c.name.trim().toLowerCase() === key ||
                  (c.label && c.label.trim().toLowerCase() === key),
              );
              return nameMatches.length === 1 ? nameMatches[0] : undefined;
            })();
          if (!match) {
            invalidIds.push(rawRef);
            continue;
          }
          if (!seenIds.has(match.id)) {
            seenIds.add(match.id);
            resolvedChildIds.push(match.id);
          }
        }

        if (invalidIds.length > 0) {
          return JSON.stringify({
            ok: false,
            error: "invalid_child_ids",
            message: `These IDs were not found as direct children of "${parentNode.id}": ${invalidIds.join(", ")}. Available children: ${parentNode.children.map((c) => c.id).join(", ")}.`,
          });
        }

        const childById = new Map(parentNode.children.map((c) => [c.id, c]));
        const reorderedChildren = [
          ...resolvedChildIds.map((id) => childById.get(id)!),
          ...parentNode.children.filter((c) => !seenIds.has(c.id)),
        ];
        reorderedChildIds = reorderedChildren.map((c) => c.id);
        affectedNodeId = parentNode.id;
        nextRoot = updateStudioNodeById(existingRoot, parentNode.id, (cur) =>
          cur.nodeType === "frame" ? { ...cur, children: reorderedChildren } : cur,
        );
        break;
      }
      case "wrap": {
        if (!input.targetNodeId) {
          return JSON.stringify({
            ok: false,
            error: "target_node_required",
            message: "`targetNodeId` is required for operation='wrap'.",
          });
        }
        const wrapTarget = resolveStudioNodeIdByIdOrUniqueName(
          existingRoot,
          input.targetNodeId,
        );
        if (!wrapTarget) {
          return JSON.stringify({
            ok: false,
            error: "target_node_not_found",
            message: `Studio node "${input.targetNodeId}" not found.`,
          });
        }
        const res = wrapStudioNodeInFrame(
          existingRoot,
          wrapTarget.id,
          input.wrapDisplay ?? "stack-v",
        );
        if (!res.frameId) {
          return JSON.stringify({
            ok: false,
            error: "wrap_failed",
            message: `Could not wrap Studio node "${wrapTarget.id}".`,
          });
        }
        nextRoot = res.root;
        affectedNodeId = res.frameId;
        break;
      }
      case "unwrap": {
        if (!input.targetNodeId) {
          return JSON.stringify({
            ok: false,
            error: "target_node_required",
            message: "`targetNodeId` is required for operation='unwrap'.",
          });
        }
        const unwrapTarget = resolveStudioNodeIdByIdOrUniqueName(
          existingRoot,
          input.targetNodeId,
        );
        if (!unwrapTarget) {
          return JSON.stringify({
            ok: false,
            error: "target_node_not_found",
            message: `Studio node "${input.targetNodeId}" not found.`,
          });
        }
        if (unwrapTarget.id === existingRoot.id || unwrapTarget.nodeType !== "frame") {
          return JSON.stringify({
            ok: false,
            error: "unwrap_failed",
            message: `Studio node "${unwrapTarget.id}" cannot be unwrapped.`,
          });
        }
        affectedNodeId = unwrapTarget.id;
        nextRoot = unwrapStudioFrame(existingRoot, unwrapTarget.id);
        break;
      }
      case "group": {
        const ids = input.targetNodeIds ?? [];
        const res = groupStudioNodesInFrame(
          existingRoot,
          ids,
          input.wrapDisplay ?? "stack-v",
        );
        if (!res.ok) {
          return JSON.stringify({
            ok: false,
            error: `group_${res.reason || "failed"}`,
            message: `Could not group nodes: ${res.reason}.`,
          });
        }
        nextRoot = res.root;
        affectedNodeId = res.frameId;
        break;
      }
      case "duplicate": {
        if (!input.targetNodeId) {
          return JSON.stringify({
            ok: false,
            error: "target_node_required",
            message: "`targetNodeId` is required for operation='duplicate'.",
          });
        }
        const dupTarget = resolveStudioNodeIdByIdOrUniqueName(
          existingRoot,
          input.targetNodeId,
        );
        if (!dupTarget) {
          return JSON.stringify({
            ok: false,
            error: "target_node_not_found",
            message: `Studio node "${input.targetNodeId}" not found.`,
          });
        }
        const res = duplicateStudioNode(existingRoot, dupTarget.id);
        if (!res.duplicatedId) {
          return JSON.stringify({
            ok: false,
            error: "duplicate_failed",
            message: `Could not duplicate Studio node "${dupTarget.id}".`,
          });
        }
        nextRoot = res.root;
        affectedNodeId = res.duplicatedId;
        break;
      }
      case "delete": {
        if (!input.targetNodeId) {
          return JSON.stringify({
            ok: false,
            error: "target_node_required",
            message: "`targetNodeId` is required for operation='delete'.",
          });
        }
        const delTarget = resolveStudioNodeIdByIdOrUniqueName(
          existingRoot,
          input.targetNodeId,
        );
        if (!delTarget) {
          return JSON.stringify({
            ok: false,
            error: "target_node_not_found",
            message: `Studio node "${input.targetNodeId}" not found.`,
          });
        }
        affectedNodeId = delTarget.id;
        nextRoot = deleteStudioNode(existingRoot, delTarget.id, {
          protectChildrenSlot: isLayout,
        });
        if (nextRoot === existingRoot) {
          return JSON.stringify({
            ok: false,
            error: "delete_protected",
            message: `Could not delete Studio node "${delTarget.id}" (root or protected layout children-slot).`,
          });
        }
        break;
      }
    }

    const saved = await persistWebPageStudioRoot(convex, projectId, page, nextRoot);

    return JSON.stringify({
      ok: true,
      operation: input.operation,
      webPageNodeId: page.id,
      affectedNodeId,
      ...(reorderedChildIds ? { orderedChildIds: reorderedChildIds } : {}),
      recordCount: saved.recordCount,
      studioTree: summarizeStudioTree(saved.normalizedRoot, 6),
      message: `Applied Studio "${input.operation}" on "${readOptionalString(page.data, "label") || page.id}".`,
    });
  },
  {
    name: "mutate_studio_node",
    description:
      "Perform a targeted operation on a Webpage Studio v2 tree: 'insert', 'update', 'move', 'reorder', 'wrap', 'unwrap', 'group', 'duplicate', or 'delete' a frame/component node (including inside component slots via slotKey like 'content', 'header', 'footer', 'overlay'). Use 'reorder' with `orderedChildIds` to reorder siblings inside a frame or slot atomically.",
    schema: z.object({
      webPageNodeId: z.string().optional(),
      route: z.string().optional(),
      operation: z.enum([
        "insert",
        "update",
        "move",
        "reorder",
        "wrap",
        "unwrap",
        "group",
        "duplicate",
        "delete",
      ]),
      targetNodeId: z
        .string()
        .optional()
        .describe("Target Studio node ID (or unique name) for update/move/wrap/unwrap/duplicate/delete"),
      targetNodeIds: z
        .array(z.string())
        .optional()
        .describe("Sibling Studio node IDs for operation='group'"),
      orderedChildIds: z
        .array(z.string())
        .min(1)
        .optional()
        .describe(
          "For operation='reorder': direct child node IDs (or unique names) of the target frame/slot in the desired final order. Any unmentioned siblings keep their relative order after these.",
        ),
      parentFrameId: z
        .string()
        .optional()
        .describe(
          "Parent frame (or slotted component) ID for insert/move/reorder. For move/reorder, defaults to the target node's current parent frame if omitted; for insert, defaults to page root.",
        ),
      slotKey: z
        .string()
        .optional()
        .describe("Optional slot key when parentFrameId is a composite component (e.g. 'content', 'header', 'footer', 'overlay')"),
      index: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe(
          "For insert/move: 0-based insertion index BEFORE removing the moving node. Omit (or pass children.length) to append at the end. Prefer operation='reorder' with orderedChildIds when reordering siblings.",
        ),
      wrapDisplay: studioFrameDisplaySchema.optional(),
      node: studioDraftNodeSchema
        .optional()
        .describe("New node definition for operation='insert'"),
      patch: studioDraftNodePatchSchema
        .optional()
        .describe("Fields to update for operation='update'"),
    }),
  },
);

/**
 * Tool 4: Update WebApp ThemeDesignTokens and CustomStudioComponents.
 */
export const upsertStudioThemeAndComponentsTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);
    const webApp = input.webAppNodeId
      ? nodes.find((n) => n.id === input.webAppNodeId && n.type === "webApp")
      : nodes.find((n) => n.type === "webApp");

    if (!webApp) {
      return JSON.stringify({
        ok: false,
        error: "webapp_not_found",
        message: "No WebApp node found on the canvas. Create a WebApp first.",
      });
    }

    const { studioDocsMap } = await fetchProjectStudioState(convex, projectId);
    const existingDoc = studioDocsMap[webApp.id];
    const existingTokens: ThemeDesignTokens =
      existingDoc?.themeTokens ??
      (isPlainObject(webApp.data?.themeTokens)
        ? (webApp.data.themeTokens as ThemeDesignTokens)
        : {});
    const existingCustom: CustomStudioComponent[] =
      existingDoc?.customComponents ??
      (Array.isArray(webApp.data?.customComponents)
        ? (webApp.data.customComponents as CustomStudioComponent[])
        : []);

    const nextThemeTokens: ThemeDesignTokens | undefined = input.themeTokens
      ? {
          ...existingTokens,
          ...input.themeTokens,
          ...(input.themeTokens.light || existingTokens.light
            ? {
                light: {
                  ...(existingTokens.light || {}),
                  ...(input.themeTokens.light || {}),
                },
              }
            : {}),
          ...(input.themeTokens.dark || existingTokens.dark
            ? {
                dark: {
                  ...(existingTokens.dark || {}),
                  ...(input.themeTokens.dark || {}),
                },
              }
            : {}),
        }
      : undefined;

    let nextCustomComponents: CustomStudioComponent[] | undefined;
    if (
      (input.upsertCustomComponents && input.upsertCustomComponents.length > 0) ||
      (input.removeCustomComponentIds && input.removeCustomComponentIds.length > 0)
    ) {
      const removeIds = new Set(input.removeCustomComponentIds ?? []);
      const map = new Map<string, CustomStudioComponent>();
      for (const item of existingCustom) {
        if (!removeIds.has(item.id)) map.set(item.id, item);
      }
      const now = Date.now();
      for (const incoming of input.upsertCustomComponents ?? []) {
        const prev = map.get(incoming.id);
        map.set(incoming.id, {
          ...incoming,
          createdAt: prev?.createdAt ?? incoming.createdAt ?? now,
          updatedAt: now,
        });
      }
      nextCustomComponents = Array.from(map.values());
    }

    await persistWebAppStudioDocument(convex, projectId, webApp.id, {
      ...(nextThemeTokens ? { themeTokens: nextThemeTokens } : {}),
      ...(nextCustomComponents ? { customComponents: nextCustomComponents } : {}),
    });

    // Keep WebAppNode.data mirrored for themeTokens / customComponents
    await convexPatchNodeData(convex, projectId, webApp.id, {
      ...(nextThemeTokens ? { themeTokens: nextThemeTokens } : {}),
      ...(nextCustomComponents ? { customComponents: nextCustomComponents } : {}),
    });

    return JSON.stringify({
      ok: true,
      webAppNodeId: webApp.id,
      ...(nextThemeTokens ? { themeTokens: nextThemeTokens } : {}),
      ...(nextCustomComponents
        ? {
            customComponentsCount: nextCustomComponents.length,
            customComponentIds: nextCustomComponents.map((c) => c.id),
          }
        : {}),
      message: `Updated WebApp "${readOptionalString(webApp.data, "label") || webApp.id}" Studio theme/components.`,
    });
  },
  {
    name: "upsert_studio_theme_and_components",
    description:
      "Configure the WebApp's Webpage Studio `themeTokens` (presetId, light/dark Shadcn CSS tokens, radiusRem, fontSans, fontMono, darkModeDefault) and/or reusable `customComponents` (`prefab` or `code` blocks).",
    schema: z.object({
      webAppNodeId: z.string().optional().describe("Target WebApp node ID (auto-resolves if omitted)"),
      themeTokens: themeDesignTokensSchema.optional(),
      upsertCustomComponents: z.array(customStudioComponentSchema).optional(),
      removeCustomComponentIds: z.array(z.string()).optional(),
    }),
  },
);

const STUDIO_HTML_TAGS = ["div", "section", "header", "main", "aside", "footer", "nav"] as const;

function getDefaultSlotKeysForType(componentType: string): string[] {
  const sample = buildDefaultStudioNode({
    id: `probe-${componentType}`,
    name: componentType,
    componentType: componentType as ComponentBindingType,
  });
  if (sample.nodeType !== "component" || !sample.slots) return [];
  return Object.keys(sample.slots);
}

/**
 * Tool 5: On-demand lookup for supported Shadcn/Studio components, slots, variants, and HTML tags
 * so Studio prompts stay concise instead of embedding all 180+ registry specs.
 */
export const inspectStudioComponentsTool = tool(
  async (input) => {
    const query = input.query?.trim().toLowerCase() ?? "";
    const category = input.category;
    const requestedTypes = (input.componentTypes ?? []).map((t) =>
      t.trim().toLowerCase(),
    );
    const limit = input.limit ?? 30;

    if (category === "html") {
      return JSON.stringify({
        ok: true,
        htmlTags: STUDIO_HTML_TAGS,
        framePrimitives: ["frame", "stack-v", "stack-h", "container", "div", "children-slot"],
        brickPrimitives: ["text", "link", "image", "icon", "separator"],
        usage:
          "Use nodeType='frame' with htmlTag ('div'|'section'|'header'|'main'|'aside'|'footer'|'nav') for semantic HTML containers, or componentType='div'|'text'|'link'|'image'.",
      });
    }

    const specs = Object.values(LEGO_COMPONENT_REGISTRY).filter((spec) => {
      if (requestedTypes.length > 0) {
        return requestedTypes.includes(spec.type.toLowerCase());
      }
      if (category && spec.category !== category) {
        return false;
      }
      if (query) {
        return (
          spec.type.toLowerCase().includes(query) ||
          spec.label.toLowerCase().includes(query) ||
          spec.description.toLowerCase().includes(query)
        );
      }
      return true;
    });

    const components = specs.slice(0, limit).map((spec) => {
      const slotKeys = getDefaultSlotKeysForType(spec.type);
      return {
        type: spec.type,
        label: spec.label,
        category: spec.category,
        isContainer: spec.isContainer,
        variants: spec.supportedVariants,
        ...(slotKeys.length > 0 ? { slotKeys } : {}),
        description: spec.description,
      };
    });

    return JSON.stringify({
      ok: true,
      totalMatches: specs.length,
      categories: LEGO_PALETTE_CATEGORIES.map((c) => c.id),
      htmlTags: STUDIO_HTML_TAGS,
      components,
    });
  },
  {
    name: "inspect_studio_components",
    description:
      "Look up available Shadcn/Studio `componentType` values, supported variants, composite `slotKeys`, and semantic `htmlTag`s (`div`, `section`, `header`, `main`, `aside`, `footer`, `nav`) on demand.",
    schema: z.object({
      category: z
        .enum(["layout", "form", "display", "overlay", "navigation", "ai", "html"])
        .optional()
        .describe("Filter by component category or 'html' for HTML tags & primitives"),
      query: z
        .string()
        .optional()
        .describe("Search keyword (e.g. 'card', 'table', 'select', 'dialog', 'sidebar')"),
      componentTypes: z
        .array(z.string())
        .optional()
        .describe("Specific componentType keys to inspect (returns exact variants and slotKeys)"),
      limit: z.number().int().min(1).max(60).optional().default(30),
    }),
  },
);
