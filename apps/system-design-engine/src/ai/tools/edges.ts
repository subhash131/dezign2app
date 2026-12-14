import { tool } from "@langchain/core/tools";
import { getWebAppZoneHandleId, WEB_PAGE_IN_HANDLE } from "@workspace/canvas";
import { z } from "zod";
import {
  applyConnectionWithEffects,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "./shared";
import { convexRemoveEdge, fetchCanvasElements } from "../utils";

export const connectGraphNodesTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const res = await applyConnectionWithEffects({
      convex,
      projectId,
      sourceNodeId: input.sourceNodeId,
      targetNodeId: input.targetNodeId,
      sourceHandle: input.sourceHandle,
      targetHandle: input.targetHandle,
      extraEdgeData: input.sequenceOrder
        ? { sequenceOrder: input.sequenceOrder, label: String(input.sequenceOrder) }
        : undefined,
    });
    return JSON.stringify(res);
  },
  {
    name: "connect_graph_nodes",
    description:
      "Validate and wire two GraphView or SchemaView nodes (e.g. Action->Endpoint, Auth->WebApp, Service->DB, Kafka, Transformer, StateStore) using `@workspace/canvas` `isValidConnection()` and automatic side-effect resolution. Do NOT use this to connect or move a WebPage to a WebApp zone/section — ALWAYS use `connect_web_page_to_zone` instead.",
    schema: z.object({
      sourceNodeId: z
        .string()
        .describe("Source node ID (e.g. the WebApp node ID when connecting a WebApp zone to a WebPage)"),
      targetNodeId: z
        .string()
        .describe("Target node ID (e.g. the WebPage node ID when connecting a WebApp zone to a WebPage)"),
      sourceHandle: z
        .string()
        .optional()
        .describe(
          "Exact ReactFlow source handle ID. For WebApp -> WebPage, use the zone's `handleId` from `webApp.data.zones[].handleId` (e.g. 'protected-in', 'public-in', 'private-in'). Other examples: 'auth-out', 'events-act_1', 'rtc-out-wsl_1', 'store-field-out-f_1', 'endpoint-out-ep_1', 'publishedEvents-out-ev_1', 'topics:out:t_1', 'func-out-createOrder', 'buckets:out:b_1', 'langgraph-out', 'ref-out', 'ws-emit-out-wse_1', 'ws-listen-out-wsl_1', 'ws-client-emit-out-wsce_1', 'ws-client-listen-out-wscl_1' (note: ServiceNode has NO 'service-out' handle — use 'endpoint-out-<epId>' or set hostServiceNodeId on upsert_websocket)",
        ),
      targetHandle: z
        .string()
        .optional()
        .describe(
          "Exact ReactFlow target handle ID. For WebApp zone -> WebPage, use 'page-in'. Other examples: 'auth-in', 'payments-plugin-in', 'section-state-in-sec_1-st_1', 'event-in-act_1', 'pageload-in-act_1', 'websocket-in-act_1', 'endpoint-in-ep_1', 'consumedEvents-in-ev_1', 'topics:in:t_1', 'store-field-in-f_1', 'page-ref-in', 'rtc-right-in-rtc_1', 'rtc-in-wsl_<wsId>_<lsId>', 'database-target', 'storage-ref-header', 'ws-node-in', 'ws-emit-in-wse_1', 'ws-listen-in-wsl_1', 'ws-client-emit-in-wsce_1', 'ws-client-listen-in-wscl_1'",
        ),
      sequenceOrder: z.number().optional().describe("Optional execution order for multi-step WebPage action wires"),
    }),
  },
);

export const deleteEdgeTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    await convexRemoveEdge(convex, projectId, input.edgeId);
    return JSON.stringify({
      ok: true,
      edgeId: input.edgeId,
      message: `Removed edge ${input.edgeId}.`,
    });
  },
  {
    name: "delete_graph_edge",
    description: "Remove an existing edge from the canvas by its edgeId.",
    schema: z.object({
      edgeId: z.string(),
    }),
  },
);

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
    zones.find((z) => (z.handleId || getWebAppZoneHandleId(z.id)).toLowerCase() === normalizedHandle);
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
    const normQueryRoute = pageQueryLower.startsWith("/") ? pageQueryLower : `/${pageQueryLower}`;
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
    });

    return JSON.stringify({
      ...res,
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
        .describe("The WebPage node ID (e.g. 'page-...') or page route/label (e.g. '/dashboard' or 'dashboard'). NEVER pass a 'sec-...' section ID."),
      zone: z
        .string()
        .describe("Target WebApp zone handleId, id, name, or access keyword (e.g. 'protected-in', 'public-in', 'protected', 'private', 'public')."),
      webAppNodeId: z
        .string()
        .optional()
        .describe("Optional WebApp node ID ('webapp-...'). Auto-resolved if omitted."),
    }),
  },
);
