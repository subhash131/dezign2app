import { tool } from "@langchain/core/tools";
import {
  BACKEND_EDGE_CONNECTION,
  getWebAppZoneHandleId,
  WEB_PAGE_IN_HANDLE,
} from "@workspace/canvas";
import { z } from "zod";
import { convexRemoveEdge, fetchCanvasElements } from "../../utils";
import {
  applyConnectionWithEffects,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "../shared";
import { isAuthRoutePage } from "../gateway-and-auth/web-page/authPageGuard";
import type { RegisteredEdgeTool } from "./registry";

type WebAppZoneRecord = {
  id: string;
  name?: string;
  handleId?: string;
  accessType?: string;
  parentId?: string;
};

function resolveMatchingWebAppZone(
  zones: readonly WebAppZoneRecord[],
  zoneInput: string,
): WebAppZoneRecord | undefined {
  const raw = zoneInput.trim();
  const lower = raw.toLowerCase();
  const normalizedHandle = getWebAppZoneHandleId(raw).toLowerCase();

  const exactMatch =
    zones.find((z) => z.handleId?.toLowerCase() === lower) ??
    zones.find((z) => z.id.toLowerCase() === lower) ??
    zones.find((z) => z.name?.toLowerCase() === lower) ??
    zones.find(
      (z) => (z.handleId || getWebAppZoneHandleId(z.id)).toLowerCase() === normalizedHandle,
    );
  if (exactMatch) return exactMatch;

  if (/\b(?:private|protected|auth)\b/.test(lower)) {
    return (
      zones.find((z) => z.accessType === "protected" && !z.parentId) ??
      zones.find((z) => z.accessType === "protected")
    );
  }
  if (/\bpublic\b/.test(lower)) {
    return zones.find((z) => z.accessType === "public");
  }

  return zones.find(
    (z) =>
      z.id.toLowerCase().includes(lower) ||
      (z.name && z.name.toLowerCase().includes(lower)) ||
      (z.handleId && z.handleId.toLowerCase().includes(lower)),
  );
}

export const connectWebPageToZoneTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);

    const webApps = nodes.filter((n) => n.type === "webApp");
    const webAppNode = input.webAppNodeId
      ? webApps.find((n) => n.id === input.webAppNodeId)
      : webApps[0];
    if (!webAppNode) {
      return JSON.stringify({
        ok: false,
        error: "missing_web_app",
        message: input.webAppNodeId
          ? `WebApp node "${input.webAppNodeId}" not found on the canvas.`
          : "No WebApp node found on the canvas. Create one with design_web_app_and_pages or upsert_web_app first.",
      });
    }

    const pages = nodes.filter((n) => n.type === "webPage");
    const pageQuery = input.webPageNodeId.trim();
    const pageQueryLower = pageQuery.toLowerCase();
    const normQueryRoute = pageQueryLower.startsWith("/")
      ? pageQueryLower
      : `/${pageQueryLower}`;
    const webPageNode =
      pages.find((p) => p.id === pageQuery) ??
      pages.find((p) => {
        const route = String(p.data?.route || "").trim().toLowerCase();
        const label = String(p.data?.label || "").trim().toLowerCase();
        return (
          route === pageQueryLower ||
          route === normQueryRoute ||
          label === pageQueryLower ||
          label === normQueryRoute
        );
      });
    if (!webPageNode) {
      return JSON.stringify({
        ok: false,
        error: "missing_web_page",
        message: `WebPage "${input.webPageNodeId}" not found on the canvas. Available WebPages: ${pages.map((p) => `${p.data?.label || p.id} (${p.id})`).join(", ") || "none"}.`,
      });
    }

    const zones = (webAppNode.data?.zones as WebAppZoneRecord[] | undefined) || [];
    const matchedZone = resolveMatchingWebAppZone(zones, input.zone);
    if (!matchedZone) {
      return JSON.stringify({
        ok: false,
        error: "zone_not_found",
        message: `Zone "${input.zone}" not found on WebApp "${webAppNode.id}". Available zones: ${zones.map((z) => `${z.id} (handleId="${z.handleId || getWebAppZoneHandleId(z.id)}", name="${z.name || z.id}", access=${z.accessType || "public"})`).join("; ") || "none"}.`,
      });
    }

    const targetHandleId = matchedZone.handleId || getWebAppZoneHandleId(matchedZone.id);

    if (matchedZone.accessType === "protected" && isAuthRoutePage(webPageNode)) {
      const publicZone = zones.find((z) => z.accessType === "public");
      return JSON.stringify({
        ok: false,
        error: "auth_page_must_be_public",
        message: `Cannot move authentication WebPage "${webPageNode.data?.route || webPageNode.data?.label || webPageNode.id}" into protected zone "${matchedZone.id}". Authentication pages (/login, /signin, /register, /signup, password reset) MUST remain in the public zone${publicZone ? ` ("${publicZone.id}" / "${publicZone.handleId || getWebAppZoneHandleId(publicZone.id)}")` : ""} so unauthenticated users can access them.`,
      });
    }

    // If the page is currently wired to a different WebApp zone, remove the old zone edge(s) first
    const staleZoneEdges = edges.filter(
      (e) =>
        ((e.source === webAppNode.id && e.target === webPageNode.id) ||
          (e.source === webPageNode.id && e.target === webAppNode.id)) &&
        e.sourceHandle !== targetHandleId,
    );
    for (const stale of staleZoneEdges) {
      await convexRemoveEdge(convex, projectId, stale.id);
    }

    const res = await applyConnectionWithEffects({
      convex,
      projectId,
      sourceNodeId: webAppNode.id,
      targetNodeId: webPageNode.id,
      sourceHandle: targetHandleId,
      targetHandle: WEB_PAGE_IN_HANDLE,
      allowedEdgeTypes: [BACKEND_EDGE_CONNECTION],
      preloadedSnapshot: snapshot,
    });

    return JSON.stringify({
      ...res,
      edgeKind: "web_app_zone",
      webAppNodeId: webAppNode.id,
      webPageNodeId: webPageNode.id,
      zoneId: matchedZone.id,
      zoneHandleId: targetHandleId,
    });
  },
  {
    name: "connect_web_page_to_zone",
    description:
      "Connect (or move) a WebPage node to a WebApp security/routing zone (e.g. 'protected-in', 'public-in', 'private-in', 'protected', 'private', 'public'). Automatically resolves the WebApp node, zone handleId, and WebPage 'page-in' handle, removes any stale zone edge on that page, and updates the WebPage's zoneId/accessType/requireAuth metadata. ALWAYS use this tool instead of connect_graph_nodes when connecting a WebPage to a WebApp zone/section.",
    schema: z.object({
      webPageNodeId: z
        .string()
        .describe(
          "The WebPage node ID (e.g. 'page-...') or page route/label (e.g. '/dashboard' or 'dashboard'). NEVER pass a 'sec-...' section ID.",
        ),
      zone: z
        .string()
        .describe(
          "Target WebApp zone handleId, id, name, or access keyword (e.g. 'protected-in', 'public-in', 'protected', 'private', 'public').",
        ),
      webAppNodeId: z
        .string()
        .optional()
        .describe("Optional WebApp node ID ('webapp-...'). Auto-resolved if omitted."),
    }),
  },
);

export const webAppZoneEdgeEntry: RegisteredEdgeTool = {
  metadata: {
    kind: "web_app_zone",
    name: "connect_web_page_to_zone",
    description: connectWebPageToZoneTool.description,
    edgeTypes: [BACKEND_EDGE_CONNECTION],
    allowedSourceNodeTypes: ["webApp"],
    allowedTargetNodeTypes: ["webPage"],
    formatLog: (args) => {
      const page = typeof args.webPageNodeId === "string" ? args.webPageNodeId : "page";
      const zone = typeof args.zone === "string" ? args.zone : "zone";
      return `Zone Wire: ${zone} -> ${page}`;
    },
  },
  tool: connectWebPageToZoneTool,
};
