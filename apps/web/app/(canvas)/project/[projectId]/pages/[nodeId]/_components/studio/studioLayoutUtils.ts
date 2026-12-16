import type {
  PageSection,
  SectionComponentBinding,
  SidebarGroupConfig,
  SidebarStaticItem,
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
