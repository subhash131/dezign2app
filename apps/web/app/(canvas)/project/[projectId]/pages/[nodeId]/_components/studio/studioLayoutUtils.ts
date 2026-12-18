import {
  buildDefaultPageStudioRoot,
  ensureOverlaySlots,
  ensureSidebarGroupSlots,
  ensureSidebarSlots,
  findParentFrame,
  findStudioNodeById,
  isSidebarStudioNode,
  migrateSectionsGridToStudioTree,
  moveStudioNode,
  pageRouteToFolderPath,
  pageRouteToUrl,
  resolveNodeEffectiveLayout,
  sanitizeSidebarStudioNode,
  updateStudioNodeById,
} from "@workspace/canvas";
import type {
  CustomStudioComponent,
  PageSection,
  SectionComponentBinding,
  SidebarGroupConfig,
  SidebarStaticItem,
  StudioBreakpoint,
  StudioFrameNode,
  StudioNode,
  ThemeDesignTokens,
  WebAppZone,
} from "@workspace/canvas";
import type { BackendEdge, BackendNode } from "@/types/canvas";

export function isLayoutPageNode(node: BackendNode | null | undefined): boolean {
  if (!node || node.type !== "webPage") return false;
  const cleanLabel =
    typeof node.data?.label === "string" ? node.data.label.trim().toLowerCase() : "";
  return Boolean(node.data?.isLayout) || cleanLabel === "layout";
}

function getConnectedWebAppHandle(edge: BackendEdge, webAppNodeId: string): string | undefined {
  return (edge.source === webAppNodeId ? edge.sourceHandle : edge.targetHandle) ?? undefined;
}

function getOtherNodeId(edge: BackendEdge, nodeId: string): string {
  return edge.source === nodeId ? edge.target : edge.source;
}

/**
 * Resolves the connected Layout node for a WebPage node in Studio, checking:
 * 1) Sibling edges sharing the same WebApp zone handle
 * 2) Matching zoneId / parentId hierarchy across WebApp zones and connected layout nodes
 */
export function resolveLayoutNodeForPage(
  pageNode: BackendNode,
  webAppNode: BackendNode | null,
  allNodes: BackendNode[],
  allEdges: BackendEdge[],
): BackendNode | null {
  if (isLayoutPageNode(pageNode)) return null;

  const layoutCandidates = allNodes.filter((n) => isLayoutPageNode(n));
  if (layoutCandidates.length === 0) return null;

  if (webAppNode) {
    const pageEdge = allEdges.find(
      (e) =>
        (e.source === webAppNode.id && e.target === pageNode.id) ||
        (e.target === webAppNode.id && e.source === pageNode.id),
    );

    if (pageEdge) {
      const handleId = getConnectedWebAppHandle(pageEdge, webAppNode.id);
      if (handleId) {
        const siblingEdges = allEdges.filter(
          (e) =>
            (e.source === webAppNode.id && e.sourceHandle === handleId) ||
            (e.target === webAppNode.id && e.targetHandle === handleId),
        );
        for (const e of siblingEdges) {
          const otherId = getOtherNodeId(e, webAppNode.id);
          const candidate = layoutCandidates.find((n) => n.id === otherId);
          if (candidate) return candidate;
        }
      }
    }

    // Fallback: match by zoneId or walk parentId zone hierarchy
    const zones: WebAppZone[] = Array.isArray(webAppNode.data?.zones)
      ? webAppNode.data.zones
      : [];
    const pageEdgeHandle = pageEdge ? getConnectedWebAppHandle(pageEdge, webAppNode.id) : undefined;
    const matchedZone =
      (pageEdgeHandle ? zones.find((z) => z.handleId === pageEdgeHandle) : undefined) ||
      (pageNode.data?.zoneId ? zones.find((z) => z.id === pageNode.data?.zoneId) : undefined);

    const zoneIdsToCheck: string[] = [];
    if (matchedZone) {
      let curr: WebAppZone | undefined = matchedZone;
      const seen = new Set<string>();
      while (curr && !seen.has(curr.id)) {
        seen.add(curr.id);
        zoneIdsToCheck.push(curr.id);
        curr = curr.parentId ? zones.find((z) => z.id === curr!.parentId) : undefined;
      }
    } else if (typeof pageNode.data?.zoneId === "string" && pageNode.data.zoneId) {
      zoneIdsToCheck.push(pageNode.data.zoneId);
    }

    for (const zId of zoneIdsToCheck) {
      const zoneObj = zones.find((z) => z.id === zId);
      const byZone = layoutCandidates.find((cand) => {
        if (cand.data?.zoneId === zId) return true;
        if (zoneObj?.handleId) {
          return allEdges.some(
            (e) =>
              ((e.source === webAppNode.id &&
                e.target === cand.id &&
                e.sourceHandle === zoneObj.handleId) ||
                (e.target === webAppNode.id &&
                  e.source === cand.id &&
                  e.targetHandle === zoneObj.handleId)),
          );
        }
        return false;
      });
      if (byZone) return byZone;
    }
  } else if (typeof pageNode.data?.zoneId === "string" && pageNode.data.zoneId) {
    const byZone = layoutCandidates.find((cand) => cand.data?.zoneId === pageNode.data?.zoneId);
    if (byZone) return byZone;
  }

  return null;
}

export function isTopbarBinding(cb: SectionComponentBinding): boolean {
  return (
    cb.componentType === "topbar" ||
    Boolean(cb.name?.toLowerCase().includes("topbar")) ||
    Boolean(cb.label?.toLowerCase().includes("topbar"))
  );
}

export function isSidebarBinding(cb: SectionComponentBinding): boolean {
  return (
    cb.componentType === "sidebar" ||
    Boolean(cb.name?.toLowerCase().includes("sidebar")) ||
    Boolean(cb.label?.toLowerCase().includes("sidebar"))
  );
}

export interface ResolvedSidebarDisplayGroup {
  id: string;
  label: string;
  mode: "static" | "dynamic";
  bindingName?: string;
  items: SidebarStaticItem[];
}

export function resolveSidebarDisplayGroups(
  binding: SectionComponentBinding,
  hasSlotGroups = false,
): ResolvedSidebarDisplayGroup[] {
  const pm = binding.propMappings || {};
  const configuredGroups: SidebarGroupConfig[] | undefined = pm.sidebarGroups;

  if (configuredGroups && configuredGroups.length > 0) {
    return configuredGroups.map((grp, idx) => ({
      id: grp.id || `group-${idx}`,
      label: grp.label || "Navigation",
      mode: grp.mode === "dynamic" ? "dynamic" : "static",
      bindingName: grp.navBinding || undefined,
      items: grp.items || [],
    }));
  }

  if (hasSlotGroups || (Array.isArray(configuredGroups) && configuredGroups.length === 0)) {
    return [];
  }

  const staticItems: SidebarStaticItem[] =
    pm.sidebarStaticItems !== undefined
      ? pm.sidebarStaticItems
      : [
          { id: "nav-1", name: "Dashboard", link: "/dashboard" },
          { id: "nav-2", name: "Settings", link: "/settings" },
        ];

  return [
    {
      id: "group-main",
      label: "Navigation",
      mode: pm.sidebarNavMode === "dynamic" ? "dynamic" : "static",
      bindingName: pm.sidebarNavBinding || undefined,
      items: staticItems,
    },
  ];
}

export function resolveTopbarDisplayItems(binding: SectionComponentBinding): SidebarStaticItem[] {
  const pm = binding.propMappings || {};
  if (pm.topbarStaticItems !== undefined) {
    return pm.topbarStaticItems;
  }
  if (pm.sidebarStaticItems !== undefined) {
    return pm.sidebarStaticItems;
  }
  return [
    { id: "nav-1", name: "Home", link: "/" },
    { id: "nav-2", name: "Features", link: "/features" },
    { id: "nav-3", name: "Pricing", link: "/pricing" },
    { id: "nav-4", name: "About", link: "/about" },
  ];
}

export interface ExtractedLayoutShell {
  topbar: SectionComponentBinding | null;
  sidebar: SectionComponentBinding | null;
  extraSections: PageSection[];
}

/**
 * Extracts Topbar, Sidebar, and any additional non-children Layout sections/bricks
 * configured on a Layout node so child pages preview all configured layout items.
 */
export function extractLayoutShell(layoutNode: BackendNode | null): ExtractedLayoutShell {
  if (!layoutNode) {
    return { topbar: null, sidebar: null, extraSections: [] };
  }

  const layoutSections: PageSection[] = Array.isArray(layoutNode.data?.sections)
    ? layoutNode.data.sections
    : [];

  const nonChildrenSections = layoutSections.filter(
    (s) => !s.name?.toLowerCase().includes("children"),
  );

  const visibleBindings = nonChildrenSections
    .flatMap((s) => s.componentBindings || [])
    .filter((cb) => !cb.visibilityRule?.studioHidden);

  const topbar = visibleBindings.find(isTopbarBinding) ?? null;
  const sidebar = visibleBindings.find(isSidebarBinding) ?? null;

  const extraSections = nonChildrenSections
    .map((sec) => {
      const remainingBindings = (sec.componentBindings || []).filter(
        (cb) =>
          !cb.visibilityRule?.studioHidden &&
          cb.id !== topbar?.id &&
          cb.id !== sidebar?.id,
      );
      return {
        ...sec,
        componentBindings: remainingBindings,
      };
    })
    .filter((sec) => (sec.componentBindings || []).length > 0);

  return { topbar, sidebar, extraSections };
}

export interface NextjsSegmentItem {
  id: string;
  node: BackendNode | null;
  kind: "root-layout" | "layout" | "page";
  label: string;
  appFilePath: string;
  routeGroupPath: string;
  zone?: WebAppZone;
}

export interface AppRouterTreeEntry {
  node: BackendNode;
  kind: "root-layout" | "layout" | "page";
  label: string;
  routeUrl: string;
  appFilePath: string;
  routeGroupHierarchy: string[];
  zoneId?: string;
}

function zoneToGroupSlug(z: WebAppZone): string {
  if (z.id === "zone-public" || z.accessType === "public") return "public";
  if (z.id === "zone-private") return "private";
  return (
    z.name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || z.id
  );
}

function findConnectedWebAppZone(
  node: BackendNode,
  webAppNode: BackendNode | null,
  allEdges: BackendEdge[],
): WebAppZone | undefined {
  if (!webAppNode) return undefined;
  const zones: WebAppZone[] = Array.isArray(webAppNode.data?.zones)
    ? webAppNode.data.zones
    : [];
  if (zones.length === 0) return undefined;

  const edge = allEdges.find(
    (e) =>
      (e.source === webAppNode.id && e.target === node.id) ||
      (e.target === webAppNode.id && e.source === node.id),
  );
  const handleId = edge ? getConnectedWebAppHandle(edge, webAppNode.id) : undefined;

  return (
    (handleId ? zones.find((z) => z.handleId === handleId) : undefined) ||
    (typeof node.data?.zoneId === "string"
      ? zones.find((z) => z.id === node.data?.zoneId)
      : undefined)
  );
}

function getZoneAncestors(
  matchedZone: WebAppZone | undefined,
  zones: WebAppZone[],
): WebAppZone[] {
  const ancestors: WebAppZone[] = [];
  let curr = matchedZone;
  const seen = new Set<string>();
  while (curr && !seen.has(curr.id)) {
    seen.add(curr.id);
    ancestors.unshift(curr);
    curr = curr.parentId ? zones.find((z) => z.id === curr!.parentId) : undefined;
  }
  return ancestors;
}

function findLayoutForZone(
  zone: WebAppZone,
  webAppNode: BackendNode | null,
  layoutNodes: BackendNode[],
  allEdges: BackendEdge[],
): BackendNode | null {
  const byZoneId = layoutNodes.find(
    (n) =>
      n.data?.layoutScope !== "root" &&
      !n.data?.isRoot &&
      n.data?.zoneId === zone.id,
  );
  if (byZoneId) return byZoneId;

  if (webAppNode && zone.handleId) {
    const byHandle = layoutNodes.find(
      (n) =>
        n.data?.layoutScope !== "root" &&
        !n.data?.isRoot &&
        allEdges.some(
          (e) =>
            (e.source === webAppNode.id &&
              e.target === n.id &&
              e.sourceHandle === zone.handleId) ||
            (e.target === webAppNode.id &&
              e.source === n.id &&
              e.targetHandle === zone.handleId),
        ),
    );
    if (byHandle) return byHandle;
  }

  return null;
}

export function isRootLayoutNode(node: BackendNode | null | undefined): boolean {
  if (!isLayoutPageNode(node)) return false;
  return Boolean(
    node?.data?.layoutScope === "root" ||
      node?.data?.isRoot ||
      (typeof node?.data?.label === "string" &&
        node.data.label.trim().toLowerCase() === "root layout"),
  );
}

/**
 * Resolves the full Next.js App Router layout chain from outermost (app/layout.tsx)
 * through nested route-group/segment layouts down to the target page or layout node.
 */
export function resolveNextjsSegmentChain(
  targetNode: BackendNode,
  webAppNode: BackendNode | null,
  allNodes: BackendNode[],
  allEdges: BackendEdge[],
): NextjsSegmentItem[] {
  const chain: NextjsSegmentItem[] = [];
  const allLayouts = allNodes.filter((n) => isLayoutPageNode(n));
  const explicitRootLayout = allLayouts.find((n) => isRootLayoutNode(n)) ?? null;

  // 1. Root Layout (app/layout.tsx)
  chain.push({
    id: explicitRootLayout ? explicitRootLayout.id : "__synthetic_root_layout__",
    node: explicitRootLayout,
    kind: "root-layout",
    label: "app/layout.tsx",
    appFilePath: "app/layout.tsx",
    routeGroupPath: "",
  });

  if (isRootLayoutNode(targetNode)) {
    return chain;
  }

  const zones: WebAppZone[] = Array.isArray(webAppNode?.data?.zones)
    ? webAppNode.data.zones
    : [];
  const matchedZone = findConnectedWebAppZone(targetNode, webAppNode, allEdges);
  const zoneAncestors = getZoneAncestors(matchedZone, zones);

  // 2. Nested Route Group / Zone Layouts
  const builtHierarchy: string[] = [];
  for (const z of zoneAncestors) {
    builtHierarchy.push(zoneToGroupSlug(z));
    const groupPath = builtHierarchy.map((g) => `(${g})`).join("/");
    if (z.hasLayout === false) continue;

    const layoutForZone = findLayoutForZone(z, webAppNode, allLayouts, allEdges);
    const isTargetItself = layoutForZone?.id === targetNode.id;
    if (layoutForZone || isTargetItself) {
      const nodeRef = isTargetItself ? targetNode : layoutForZone;
      chain.push({
        id: nodeRef!.id,
        node: nodeRef,
        kind: "layout",
        label: `${groupPath}/layout.tsx`,
        appFilePath: `app/${groupPath}/layout.tsx`,
        routeGroupPath: groupPath,
        zone: z,
      });
    }
  }

  // Fallback if targetNode is a layout or page connected directly without zoneAncestors
  const targetIsLayout = isLayoutPageNode(targetNode);
  if (zoneAncestors.length === 0) {
    const fallbackLayout = !targetIsLayout
      ? resolveLayoutNodeForPage(targetNode, webAppNode, allNodes, allEdges)
      : targetNode;
    if (fallbackLayout && !chain.some((item) => item.node?.id === fallbackLayout.id)) {
      const accessGroup =
        fallbackLayout.data?.accessType === "private" ? "(private)" : "(public)";
      chain.push({
        id: fallbackLayout.id,
        node: fallbackLayout,
        kind: "layout",
        label: `${accessGroup}/layout.tsx`,
        appFilePath: `app/${accessGroup}/layout.tsx`,
        routeGroupPath: accessGroup,
      });
    }
  }

  // 3. Target Page (unless targetNode is already a layout in the chain)
  if (!targetIsLayout) {
    const rawLabel =
      typeof targetNode.data?.label === "string" ? targetNode.data.label : "page";
    const routeUrl = pageRouteToUrl(rawLabel);
    const folderSlug = pageRouteToFolderPath(rawLabel);
    const groupPrefix =
      builtHierarchy.length > 0
        ? builtHierarchy.map((g) => `(${g})`).join("/")
        : targetNode.data?.accessType === "private"
          ? "(private)"
          : "(public)";
    const appFilePath =
      targetNode.data?.isRoot || routeUrl === "/"
        ? `app/${groupPrefix}/page.tsx`
        : `app/${groupPrefix}/${folderSlug}/page.tsx`;

    chain.push({
      id: targetNode.id,
      node: targetNode,
      kind: "page",
      label: routeUrl === "/" ? "/ (page.tsx)" : `${routeUrl}/page.tsx`,
      appFilePath,
      routeGroupPath: groupPrefix,
      zone: matchedZone,
    });
  } else if (!chain.some((item) => item.node?.id === targetNode.id)) {
    const groupPrefix =
      builtHierarchy.length > 0
        ? builtHierarchy.map((g) => `(${g})`).join("/")
        : "(public)";
    chain.push({
      id: targetNode.id,
      node: targetNode,
      kind: "layout",
      label: `${groupPrefix}/layout.tsx`,
      appFilePath: `app/${groupPrefix}/layout.tsx`,
      routeGroupPath: groupPrefix,
      zone: matchedZone,
    });
  }

  return chain;
}

/**
 * Lists all pages and layouts associated with a WebApp node as Next.js App Router entries.
 */
export function listWebAppRouterEntries(
  webAppNode: BackendNode | null,
  allNodes: BackendNode[],
  allEdges: BackendEdge[],
): AppRouterTreeEntry[] {
  const webPages = allNodes.filter((n) => n.type === "webPage");
  const zones: WebAppZone[] = Array.isArray(webAppNode?.data?.zones)
    ? webAppNode.data.zones
    : [];

  return webPages
    .filter((n) => {
      if (!webAppNode) return true;
      const connectedToThisApp = allEdges.some(
        (e) =>
          (e.source === webAppNode.id && e.target === n.id) ||
          (e.target === webAppNode.id && e.source === n.id),
      );
      const connectedToAnyOtherApp = allEdges.some(
        (e) =>
          ((e.target === n.id &&
            allNodes.some((a) => a.type === "webApp" && a.id === e.source && a.id !== webAppNode.id)) ||
            (e.source === n.id &&
              allNodes.some((a) => a.type === "webApp" && a.id === e.target && a.id !== webAppNode.id))),
      );
      if (connectedToThisApp) return true;
      if (connectedToAnyOtherApp) return false;
      if (typeof n.data?.zoneId === "string" && zones.some((z) => z.id === n.data?.zoneId)) {
        return true;
      }
      return webPages.length <= 10;
    })
    .map((node) => {
      const isLayout = isLayoutPageNode(node);
      const isRootL = isRootLayoutNode(node);
      const matchedZone = findConnectedWebAppZone(node, webAppNode, allEdges);
      const ancestors = getZoneAncestors(matchedZone, zones);
      const hierarchy = ancestors.map(zoneToGroupSlug);
      const groupPrefix =
        hierarchy.length > 0
          ? hierarchy.map((g) => `(${g})`).join("/")
          : node.data?.accessType === "private"
            ? "(private)"
            : "(public)";

      if (isRootL) {
        return {
          node,
          kind: "root-layout" as const,
          label: "app/layout.tsx",
          routeUrl: "/",
          appFilePath: "app/layout.tsx",
          routeGroupHierarchy: [],
          zoneId: matchedZone?.id,
        };
      }
      if (isLayout) {
        return {
          node,
          kind: "layout" as const,
          label: `${groupPrefix}/layout.tsx`,
          routeUrl: "/",
          appFilePath: `app/${groupPrefix}/layout.tsx`,
          routeGroupHierarchy: hierarchy,
          zoneId: matchedZone?.id,
        };
      }

      const rawLabel = typeof node.data?.label === "string" ? node.data.label : "page";
      const routeUrl = pageRouteToUrl(rawLabel);
      const folderSlug = pageRouteToFolderPath(rawLabel);
      const appFilePath =
        node.data?.isRoot || routeUrl === "/"
          ? `app/${groupPrefix}/page.tsx`
          : `app/${groupPrefix}/${folderSlug}/page.tsx`;

      return {
        node,
        kind: "page" as const,
        label: routeUrl === "/" ? "/ (Home)" : routeUrl,
        routeUrl,
        appFilePath,
        routeGroupHierarchy: hierarchy,
        zoneId: matchedZone?.id,
      };
    });
}

export function normalizeStudioNodeTree(node: StudioNode): StudioNode {
  if (node.nodeType === "frame") {
    let changed = false;
    const nextChildren = node.children.map((child) => {
      const normalized = normalizeStudioNodeTree(child);
      if (normalized !== child) changed = true;
      return normalized;
    });
    return changed ? { ...node, children: nextChildren } : node;
  }
  if (node.nodeType === "component") {
    let nextNode = ensureSidebarSlots(node);
    nextNode = ensureSidebarGroupSlots(nextNode);
    nextNode = ensureOverlaySlots(nextNode);
    if (isSidebarStudioNode(nextNode)) {
      nextNode = sanitizeSidebarStudioNode(nextNode);
    }
    if (nextNode.slots) {
      let slotsChanged = false;
      const nextSlots: Record<string, StudioFrameNode> = {};
      for (const [key, slotFrame] of Object.entries(nextNode.slots)) {
        const normalizedSlot = normalizeStudioNodeTree(slotFrame) as StudioFrameNode;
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

/**
 * Keeps a Sidebar node's tree order / pins synchronized with its `sidebarSide` ("left" | "right"):
 * reorders inside horizontal stacks (`stack-h`) and flips horizontal pins for absolute/fixed/free nodes.
 */
export function syncSidebarNodePositionForSide(
  root: StudioFrameNode,
  nodeId: string,
  side: "left" | "right",
  viewport: StudioBreakpoint = "desktop",
): StudioFrameNode {
  const target = findStudioNodeById(root, nodeId);
  if (!target || target.nodeType !== "component" || target.componentType !== "sidebar") {
    return root;
  }

  const parentInfo = findParentFrame(root, nodeId);
  if (!parentInfo) return root;

  const parentEff = resolveNodeEffectiveLayout(parentInfo.parent, viewport);
  const parentDisplay = parentEff.frameLayout?.display;

  if (parentDisplay === "stack-h") {
    const isAlreadyAtTarget =
      side === "right"
        ? parentInfo.index === parentInfo.parent.children.length - 1
        : parentInfo.index === 0;
    if (isAlreadyAtTarget) return root;
    const targetIndex = side === "right" ? parentInfo.parent.children.length : 0;
    return moveStudioNode(root, nodeId, parentInfo.parent.id, targetIndex);
  }

  return root;
}

/**
 * Resolves the recursive StudioFrameNode tree for any WebPage/Layout node,
 * auto-migrating legacy Lego Grid sections when studioRoot is not yet present.
 */
export function resolveNodeStudioRoot(node: BackendNode): StudioFrameNode {
  const isLayout = isLayoutPageNode(node);
  const rawLabel = typeof node.data?.label === "string" ? node.data.label : "Page";
  if (node.data?.studioSchemaVersion === 2 && node.data?.studioRoot) {
    const normalized = normalizeStudioNodeTree(node.data.studioRoot) as StudioFrameNode;
    if (
      normalized.layout?.heightMode === "hug" &&
      normalized.layout?.minHeight === "640px"
    ) {
      return {
        ...normalized,
        layout: {
          ...normalized.layout,
          heightMode: "fill",
          minHeight: undefined,
        },
      };
    }
    return normalized;
  }
  const sections: PageSection[] = Array.isArray(node.data?.sections)
    ? node.data.sections
    : [];
  if (sections.length === 0) {
    return buildDefaultPageStudioRoot(rawLabel, isLayout);
  }
  return migrateSectionsGridToStudioTree(sections, {
    isLayout,
    pageName: rawLabel,
    rootId: `root-${node.id}`,
  });
}

export interface StudioDocumentRecord {
  nodeId: string;
  docType?: "page" | "webapp";
  studioSchemaVersion: number;
  studioRoot?: StudioFrameNode;
  layoutScope?: "root" | "route-group" | "segment";
  customComponents?: CustomStudioComponent[];
  themeTokens?: ThemeDesignTokens;
  updatedAt?: number;
}

/**
 * Overlays dedicated webpage_studio_documents onto in-memory BackendNode projections
 * without mutating canvas_backend_nodes.
 */
export function mergeStudioDocumentsIntoNodes(
  nodes: BackendNode[],
  studioDocsByNodeId: Record<string, StudioDocumentRecord>,
): BackendNode[] {
  return nodes.map((n) => {
    const doc = studioDocsByNodeId[n.id];
    if (!doc) return n;
    return {
      ...n,
      data: {
        ...n.data,
        ...(doc.studioSchemaVersion !== undefined
          ? { studioSchemaVersion: doc.studioSchemaVersion === 2 ? 2 : 1 }
          : {}),
        ...(doc.studioRoot !== undefined
          ? { studioRoot: doc.studioRoot, studioEnabled: true, separateUiAndCode: true }
          : {}),
        ...(doc.layoutScope !== undefined ? { layoutScope: doc.layoutScope } : {}),
        ...(doc.customComponents !== undefined
          ? { customComponents: doc.customComponents }
          : {}),
        ...(doc.themeTokens !== undefined ? { themeTokens: doc.themeTokens } : {}),
      },
    };
  });
}
