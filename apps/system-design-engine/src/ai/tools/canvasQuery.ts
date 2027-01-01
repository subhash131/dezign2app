import { tool } from "@langchain/core/tools";
import {
  getEndpointPipelineValidationIssues,
  getNodePipelineValidationIssues,
  getWebPageActionOutHandle,
  type Endpoint,
  type NodeLike,
  type PageSection,
} from "@workspace/canvas";
import { z } from "zod";
import type { GraphAnnotation } from "../state";
import { ensureFreshCanvasSnapshot } from "../canvasFreshness";
import {
  formatCanvasState,
  getConvexClient,
  type FetchedCanvasElements,
  type FetchedCanvasNode,
} from "../utils";
import {
  formatActionStepSummary,
  formatWebPageActionConfigSummary,
} from "../utils/canvasNodeFormatting";
import { fetchStudioSummaryBlock } from "./gateway-and-auth/web-page/studioHelpers";
import { collectActionStepMappingWarnings } from "./gateway-and-auth/web-page/sectionInputNormalization";
import {
  fetchAndFormatWebPageSlice,
  hydrateSnapshotWebPagesById,
  hydrateTargetedWebPagesInSnapshot,
  type WebPageToolSliceType,
} from "./gateway-and-auth/web-page/webPageReadHelpers";
import { hydrateEntityDbOperationsForValidation } from "./dbOperationBindings";

export { formatActionStepSummary, formatWebPageActionConfigSummary };

/**
 * Traverses `webPage` nodes' `sections[]` to produce a compact structural
 * breakdown of stateObjects, hooks, componentBindings, actions, and wired edges
 * so agents understand existing page sections before editing or verifying.
 */
export function formatWebPageSectionTraversal(
  nodes: ReadonlyArray<{
    id: string;
    type?: string;
    data?: Record<string, unknown>;
  }>,
  edges: ReadonlyArray<{
    source: string;
    target: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
  }> = [],
): string {
  const webPages = nodes.filter((n) => n.type === "webPage");
  if (webPages.length === 0) return "";

  const nodeLabelById = new Map(
    nodes.map((n) => [
      n.id,
      String(n.data?.route || n.data?.label || n.id),
    ]),
  );

  const pageBlocks: string[] = [];
  for (const page of webPages) {
    const sections = Array.isArray(page.data?.sections)
      ? (page.data.sections as PageSection[])
      : [];
    const pageLocalHooks = Array.isArray(page.data?.localHooks)
      ? (page.data.localHooks as Array<{ name?: string; hookType?: string }>)
      : [];
    if (sections.length === 0 && pageLocalHooks.length === 0) continue;

    const pageTitle = String(page.data?.route || page.data?.label || page.id);
    const accessType = String(page.data?.accessType || "public");
    const zoneId = String(page.data?.zoneId || "public");
    const requireAuth = Boolean(page.data?.requireAuth);
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const parentWebAppEdge = edges.find((e) => {
      if (e.source !== page.id && e.target !== page.id) return false;
      const otherId = e.source === page.id ? e.target : e.source;
      return nodeById.get(otherId)?.type === "webApp";
    });
    const parentWebAppId = parentWebAppEdge
      ? parentWebAppEdge.source === page.id
        ? parentWebAppEdge.target
        : parentWebAppEdge.source
      : undefined;
    const parentWebApp = parentWebAppId ? nodeById.get(parentWebAppId) : undefined;
    let webAppAuthPart = "";
    if (parentWebApp) {
      const webAppLabel = String(parentWebApp.data?.label || parentWebApp.id);
      const authEdge = edges.find((e) => {
        if (e.source !== parentWebApp.id && e.target !== parentWebApp.id) return false;
        const otherId = e.source === parentWebApp.id ? e.target : e.source;
        return nodeById.get(otherId)?.type === "auth";
      });
      const authId = authEdge
        ? authEdge.source === parentWebApp.id
          ? authEdge.target
          : authEdge.source
        : typeof parentWebApp.data?.authNodeId === "string" &&
          nodeById.get(parentWebApp.data.authNodeId)?.type === "auth"
          ? parentWebApp.data.authNodeId
          : undefined;
      const authLabel = authId
        ? String(nodeById.get(authId)?.data?.label || authId)
        : undefined;
      webAppAuthPart = `, webApp="${webAppLabel}"(${authId ? `auth=CONNECTED:"${authLabel}"` : "auth=NONE"})`;
    }
    const renderMode = String(page.data?.renderMode || "client");
    const isAuthPage = Boolean(page.data?.isAuthPage);
    const isLayout = Boolean(page.data?.isLayout);
    const lines: string[] = [
      `Page "${pageTitle}" (${page.id}, access=${accessType}, zone=${zoneId}, requireAuth=${requireAuth}, renderMode=${renderMode}${isAuthPage ? ", isAuthPage=true" : ""}${isLayout ? ", isLayout=true" : ""}${webAppAuthPart}):`,
    ];
    if (pageLocalHooks.length > 0) {
      lines.push(
        `  pageLocalHooks: ${pageLocalHooks
          .map((h) => {
            const rec = h as Record<string, unknown>;
            const setter = typeof rec.setterName === "string" && rec.setterName ? `, setter=${rec.setterName}` : "";
            const valType = typeof rec.valueType === "string" && rec.valueType ? `:${rec.valueType}` : "";
            return `${h.name || "hook"}${valType}:${h.hookType || "useState"}(id="${String(rec.id || "")}"${setter})`;
          })
          .join(", ")}`,
      );
    }
    const wsListeners = Array.isArray(page.data?.websocketListeners)
      ? (page.data.websocketListeners as Array<Record<string, unknown>>)
      : [];
    if (page.data?.websocketEnabled || wsListeners.length > 0) {
      lines.push(
        `  websocketEnabled=${Boolean(page.data?.websocketEnabled)}, websocketListeners: ${wsListeners.length > 0 ? wsListeners.map((l) => String(l.eventName || l.name || l.id || "ws")).join(", ") : "none"}`,
      );
    }
    const rtcListeners = Array.isArray(page.data?.webrtcListeners)
      ? (page.data.webrtcListeners as Array<Record<string, unknown>>)
      : [];
    if (page.data?.webrtcEnabled || rtcListeners.length > 0) {
      lines.push(
        `  webrtcEnabled=${Boolean(page.data?.webrtcEnabled)}, webrtcListeners: ${rtcListeners.length > 0 ? rtcListeners.map((l) => String(l.eventName || l.name || l.id || "rtc")).join(", ") : "none"}`,
      );
    }
    if (page.data?.unmountCleanup && typeof page.data.unmountCleanup === "object") {
      const uc = page.data.unmountCleanup as Record<string, unknown>;
      if (uc.enabled) {
        lines.push(`  unmountCleanup: enabled=true`);
      }
    }

    for (const sec of sections) {
      lines.push(
        `  - Section "${sec.name || sec.id}" (id="${sec.id}", renderMode=${sec.renderMode || "client"}${sec.loadStrategy ? `, loadStrategy=${sec.loadStrategy}` : ""})`,
      );
      if (sec.stateObjects?.length) {
        lines.push(
          `      states: ${sec.stateObjects
            .map(
              (st) =>
                `${st.name}:${st.type || "any"}(id="${st.id}"${st.storeId ? `, store=${nodeLabelById.get(st.storeId) || st.storeId}` : ""}${st.fieldId ? `, fieldId=${st.fieldId}` : ""}${st.customTypeId ? `, typeId=${st.customTypeId}` : ""})`,
            )
            .join(", ")}`,
        );
      } else {
        lines.push("      states: (none)");
      }
      const hooks = [
        ...(sec.hookRefs || []).map(
          (r) => `ref:${r.hookName || r.hookId}@${nodeLabelById.get(r.hookNodeId) || r.hookNodeId}(id="${r.hookId}")`,
        ),
        ...(sec.localHooks || []).map(
          (h) => {
            const setter = "setterName" in h && typeof h.setterName === "string" && h.setterName ? `, setter=${h.setterName}` : "";
            const valType = "valueType" in h && typeof h.valueType === "string" && h.valueType ? `:${h.valueType}` : "";
            return `local:${h.name}${valType}:${h.hookType || "useState"}(id="${String(h.id || "")}"${setter})`;
          },
        ),
      ];
      if (hooks.length > 0) {
        lines.push(`      hooks: ${hooks.join(", ")}`);
      } else {
        lines.push("      hooks: (none)");
      }
      if (sec.componentBindings?.length) {
        lines.push(
          `      components: ${sec.componentBindings
            .map((c) => {
              const kind = c.componentType || c.name || "component";
              const pm = c.propMappings as Record<string, unknown> | undefined;
              const lbl =
                typeof pm?.labelBinding === "string" && pm.labelBinding.trim()
                  ? pm.labelBinding.trim()
                  : c.name;
              const rawTrigger =
                typeof c.triggerEvent === "string" && c.triggerEvent.trim()
                  ? c.triggerEvent.trim()
                  : "";
              const extras = [
                lbl && lbl !== kind ? `label="${lbl}"` : "",
                c.valueStateName ? `value=${c.valueStateName}` : "value=UNBOUND",
                c.actionName || c.actionId
                  ? `action=${c.actionName || c.actionId}`
                  : "action=UNBOUND",
                rawTrigger ? `trigger="${rawTrigger}"` : "",
              ]
                .filter(Boolean)
                .join(", ");
              return `${kind}(${extras || c.id})`;
            })
            .join("; ")}`,
        );
      } else {
        lines.push("      components: (none)");
      }
      if (sec.actions?.length) {
        lines.push(
          `      actions: ${sec.actions
            .map((a) => {
              const steps = (a.actionSteps || [])
                .map((s) => formatActionStepSummary(s))
                .join("->");
              const cfgSummary = formatWebPageActionConfigSummary(a);
              const outHandle = getWebPageActionOutHandle(a.id);
              const targets = edges
                .filter((e) => e.source === page.id && e.sourceHandle === outHandle)
                .map((e) => `${nodeLabelById.get(e.target) || e.target}${e.targetHandle ? `(${e.targetHandle})` : ""}`);
              return `${a.name}[id="${a.id}", event=${a.event || "click"}${cfgSummary ? `, ${cfgSummary}` : ""}]${steps ? `(${steps})` : "(no steps)"}${targets.length > 0 ? ` -> [${targets.join(",")}]` : ""}`;
            })
            .join("; ")}`,
        );
      } else {
        lines.push("      actions: (none)");
      }
    }

    pageBlocks.push(lines.join("\n"));
  }

  return pageBlocks.length > 0
    ? `### WEBPAGE SECTION TRAVERSAL (${pageBlocks.length})\n${pageBlocks.join("\n\n")}`
    : "";
}

function collectWebAppConnectivityContext(
  snapshot: FetchedCanvasElements,
  includedNodes: ReadonlyArray<FetchedCanvasNode>,
  includedEdges: FetchedCanvasElements["rawEdges"],
): {
  connectedNodes: FetchedCanvasNode[];
  connectedEdges: FetchedCanvasElements["rawEdges"];
} {
  const includedNodeIds = new Set(includedNodes.map((n) => n.nodeId));
  const includedEdgeIds = new Set(includedEdges.map((e) => e.edgeId));
  const nodeById = new Map(snapshot.rawNodes.map((n) => [n.nodeId, n]));
  const extraNodeMap = new Map<string, FetchedCanvasNode>();
  const extraEdgeMap = new Map<string, FetchedCanvasElements["rawEdges"][number]>();
  const connectedWebAppIds = new Set<string>();

  for (const node of includedNodes) {
    if (node.type === "webPage") {
      for (const edge of snapshot.rawEdges) {
        if (edge.source !== node.nodeId && edge.target !== node.nodeId) continue;
        const otherId = edge.source === node.nodeId ? edge.target : edge.source;
        const other = nodeById.get(otherId);
        if (other?.type === "webApp") {
          connectedWebAppIds.add(other.nodeId);
          if (!includedNodeIds.has(other.nodeId)) {
            extraNodeMap.set(other.nodeId, other);
          }
          if (!includedEdgeIds.has(edge.edgeId)) {
            extraEdgeMap.set(edge.edgeId, edge);
          }
        }
      }
    } else if (node.type === "webApp") {
      connectedWebAppIds.add(node.nodeId);
    }
  }

  for (const appId of connectedWebAppIds) {
    for (const edge of snapshot.rawEdges) {
      if (edge.source !== appId && edge.target !== appId) continue;
      const otherId = edge.source === appId ? edge.target : edge.source;
      const other = nodeById.get(otherId);
      if (
        other &&
        ["auth", "payments", "email", "identity_provider"].includes(
          String(other.type || ""),
        )
      ) {
        if (!includedNodeIds.has(other.nodeId)) {
          extraNodeMap.set(other.nodeId, other);
        }
        if (!includedEdgeIds.has(edge.edgeId)) {
          extraEdgeMap.set(edge.edgeId, edge);
        }
      }
    }
  }

  return {
    connectedNodes: Array.from(extraNodeMap.values()),
    connectedEdges: Array.from(extraEdgeMap.values()),
  };
}

async function resolveFreshSnapshotWithState(config: {
  configurable?: Record<string, unknown>;
}): Promise<{
  state: typeof GraphAnnotation.State;
  snapshot: FetchedCanvasElements;
  revision?: number;
}> {
  const state = config.configurable?.state as
    | typeof GraphAnnotation.State
    | undefined;
  if (!state) {
    throw new Error("Agent state missing from configurable context.");
  }
  const fresh = await ensureFreshCanvasSnapshot(state, {
    ignoreTargetedRefs: true,
  });
  return {
    state,
    revision: fresh.revision ?? state.canvasRevision,
    snapshot: fresh.snapshot ?? {
      rawNodes: [],
      rawEdges: [],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    },
  };
}

async function resolveFreshSnapshotForQuery(config: {
  configurable?: Record<string, unknown>;
}): Promise<FetchedCanvasElements> {
  const { snapshot } = await resolveFreshSnapshotWithState(config);
  return snapshot;
}

export const queryCanvasNodesSchema = z.object({
  types: z
    .array(z.string())
    .optional()
    .describe(
      "Optional node types to filter by (e.g. ['service', 'webPage', 'entity', 'auth']).",
    ),
  search: z
    .string()
    .optional()
    .describe(
      "Case-insensitive substring matching node id, label, route, tableName, storeName, or endpoint route.",
    ),
  route: z
    .string()
    .optional()
    .describe("Filter webPage nodes by route substring (e.g. '/chat')."),
  zoneId: z
    .string()
    .optional()
    .describe("Filter webPage or hook nodes by zoneId (e.g. 'private', 'public')."),
  edgeDirection: z
    .enum(["in", "out", "both"])
    .optional()
    .describe("Direction of 1-hop connections shown per matched node (default 'both')."),
  includeEdgeIds: z
    .boolean()
    .optional()
    .describe("Include raw edge IDs (`{edge:...}`) on connection lines (default false)."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(40)
    .optional()
    .describe("Maximum number of nodes to return (default 20)."),
});

export const queryCanvasNodesTool = tool(
  async (input, config) => {
    const { snapshot } = await resolveFreshSnapshotWithState(config);
    const typeSet = input.types?.length
      ? new Set(input.types.map((t) => t.trim().toLowerCase()))
      : null;
    const searchQ = input.search?.trim().toLowerCase() || "";
    const routeQ = input.route?.trim().toLowerCase() || "";
    const zoneQ = input.zoneId?.trim().toLowerCase() || "";
    const limit = input.limit ?? 20;

    const endpointsByNode = new Map<string, typeof snapshot.endpoints>();
    for (const ep of snapshot.endpoints) {
      const list = endpointsByNode.get(ep.nodeId) ?? [];
      list.push(ep);
      endpointsByNode.set(ep.nodeId, list);
    }

    const matches = snapshot.rawNodes.filter((n) => {
      if (typeSet && !typeSet.has(String(n.type || "").toLowerCase())) {
        return false;
      }
      const d = (n.data || {}) as Record<string, unknown>;
      if (routeQ) {
        const r = String(d.route || d.path || "").toLowerCase();
        if (!r.includes(routeQ)) return false;
      }
      if (zoneQ) {
        const zId = String(d.zoneId || "").toLowerCase();
        if (zId !== zoneQ) return false;
      }
      if (searchQ) {
        const nodeEps = endpointsByNode.get(n.nodeId) ?? [];
        const hay = [
          n.nodeId,
          n.type,
          d.label,
          d.route,
          d.tableName,
          d.storeName,
          d.functionName,
          ...nodeEps.map((e) => `${e.type} ${e.name} ${e.id}`),
        ]
          .filter((v) => typeof v === "string" || typeof v === "number")
          .join(" ")
          .toLowerCase();
        if (!hay.includes(searchQ)) return false;
      }
      return true;
    });

    const sliced = matches.slice(0, limit);
    if (sliced.length === 0) {
      return `No matching nodes found (total nodes on canvas: ${snapshot.rawNodes.length}).`;
    }

    const matchedNodeIds = new Set(sliced.map((n) => n.nodeId));
    const incidentEdges = snapshot.rawEdges.filter(
      (e) => matchedNodeIds.has(e.source) || matchedNodeIds.has(e.target),
    );
    const associatedNodeIds = new Set<string>();
    for (const e of incidentEdges) {
      if (!matchedNodeIds.has(e.source)) associatedNodeIds.add(e.source);
      if (!matchedNodeIds.has(e.target)) associatedNodeIds.add(e.target);
    }
    const associatedNodes = snapshot.rawNodes.filter((n) =>
      associatedNodeIds.has(n.nodeId),
    );
    const connectivityContext = collectWebAppConnectivityContext(
      snapshot,
      sliced,
      incidentEdges,
    );
    const neighborMap = new Map<string, FetchedCanvasNode>();
    for (const n of [...associatedNodes, ...connectivityContext.connectedNodes]) {
      if (!matchedNodeIds.has(n.nodeId)) neighborMap.set(n.nodeId, n);
    }

    const summary = formatCanvasState(
      {
        nodes: sliced.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          data: n.data,
          position: n.position,
        })),
        edges: incidentEdges.map((e) => ({
          id: e.edgeId,
          edgeId: e.edgeId,
          source: e.source,
          target: e.target,
          type: e.type,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
        })),
        endpoints: snapshot.endpoints.filter((ep) =>
          matchedNodeIds.has(ep.nodeId),
        ),
        events: snapshot.events.filter((ev) => matchedNodeIds.has(ev.nodeId)),
        identityProviders: snapshot.identityProviders.filter((p) =>
          matchedNodeIds.has(p.nodeId),
        ),
        testCases: [],
      },
      {
        detail: "topology",
        includeToon: false,
        connectionFormat: "grouped",
        primaryNodeIds: matchedNodeIds,
        ...(input.edgeDirection ? { edgeDirection: input.edgeDirection } : {}),
        includeEdgeIds: Boolean(input.includeEdgeIds),
        includePositions: false,
        includeDeterministicHandles: false,
        includeInternalMappings: false,
        collapseBulkEdges: true,
        connectedNodes: Array.from(neighborMap.values()).map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          data: n.data,
        })),
        ...(connectivityContext.connectedEdges.length > 0
          ? { connectedEdges: connectivityContext.connectedEdges }
          : {}),
        validationNodes: snapshot.rawNodes.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          position: n.position,
          data: n.data,
        })),
        validationEdges: snapshot.rawEdges.map((e) => ({
          id: e.edgeId,
          edgeId: e.edgeId,
          source: e.source,
          target: e.target,
          type: e.type,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
        })),
      },
    );

    const truncatedNote =
      matches.length > sliced.length
        ? `\n\n(Showing ${sliced.length} of ${matches.length} matching nodes. Call get_node_details for full fields on specific IDs.)`
        : "";
    return `${summary}${truncatedNote}`;
  },
  {
    name: "query_canvas_nodes",
    description:
      "Search or filter nodes on the live canvas in-memory by type, label/route/table search, route, or zoneId. Returns compact topology summaries with inline 1-hop incoming/outgoing neighbors (call get_node_details or traverse_canvas_graph for deeper inspection).",
    schema: queryCanvasNodesSchema,
  },
);

export const getNodeDetailsSchema = z.object({
  nodeIds: z
    .array(z.string())
    .optional()
    .describe("Exact node IDs to inspect in full detail (e.g. sections, actions, columns, pipelineSteps, handles)."),
  endpointIds: z
    .array(z.string())
    .optional()
    .describe("Optional specific endpoint IDs to inspect (also includes their parent service node)."),
  includeConnectedEdges: z
    .boolean()
    .optional()
    .describe("Include 1-hop incoming/outgoing edges connected to the requested nodes (default true)."),
  edgeDirection: z
    .enum(["in", "out", "both"])
    .optional()
    .describe("Filter returned connections by direction relative to requested nodes (default 'both')."),
  includeEdgeIds: z
    .boolean()
    .optional()
    .describe("Include raw edge IDs (`{edge:...}`) on connection lines (default false)."),
});

function unwrapRawNodeId(raw: string): string {
  const trimmed = raw.trim();
  const mdMatch = trimmed.match(/\(node:([^)]+)\)$/);
  if (mdMatch?.[1]) return mdMatch[1].trim();
  if (trimmed.startsWith("node:")) return trimmed.slice(5).trim();
  return trimmed;
}

export const getNodeDetailsTool = tool(
  async (input, config) => {
    const { state, snapshot } = await resolveFreshSnapshotWithState(config);
    const rawRequestedIds = (input.nodeIds ?? []).map(unwrapRawNodeId).filter(Boolean);
    const requestedNodeIds = new Set<string>();
    const nonNodeSubItemIds: string[] = [];
    const nodeIdSet = new Set(snapshot.rawNodes.map((n) => n.nodeId));
    for (const rawId of rawRequestedIds) {
      if (nodeIdSet.has(rawId)) {
        requestedNodeIds.add(rawId);
        continue;
      }
      if (/^(?:sec|act|hook|comp)-/i.test(rawId)) {
        const ownerPage = snapshot.rawNodes.find((n) => {
          if (n.type !== "webPage") return false;
          const sections = Array.isArray(n.data?.sections)
            ? (n.data.sections as Array<Record<string, unknown>>)
            : [];
          return sections.some(
            (s) =>
              s?.id === rawId ||
              (Array.isArray(s?.actions) &&
                s.actions.some((a: Record<string, unknown>) => a?.id === rawId)) ||
              (Array.isArray(s?.localHooks) &&
                s.localHooks.some((h: Record<string, unknown>) => h?.id === rawId)) ||
              (Array.isArray(s?.componentBindings) &&
                s.componentBindings.some((c: Record<string, unknown>) => c?.id === rawId)),
          );
        });
        if (ownerPage) {
          requestedNodeIds.add(ownerPage.nodeId);
        } else {
          nonNodeSubItemIds.push(rawId);
        }
        continue;
      }
      const lowerId = rawId.toLowerCase();
      const routeMatches = snapshot.rawNodes.filter((n) => {
        if (n.type !== "webPage") return false;
        const route =
          typeof n.data?.route === "string" ? n.data.route.trim().toLowerCase() : "";
        const label =
          typeof n.data?.label === "string" ? n.data.label.trim().toLowerCase() : "";
        return route === lowerId || label === lowerId;
      });
      if (routeMatches.length === 1 && routeMatches[0]) {
        requestedNodeIds.add(routeMatches[0].nodeId);
      } else {
        requestedNodeIds.add(rawId);
      }
    }
    const requestedEndpointIds = new Set(
      (input.endpointIds ?? []).map((id) => id.trim()).filter(Boolean),
    );

    const matchedEndpoints = snapshot.endpoints.filter(
      (ep) =>
        requestedEndpointIds.has(ep.id) ||
        (requestedEndpointIds.size === 0 && requestedNodeIds.has(ep.nodeId)),
    );
    for (const ep of matchedEndpoints) {
      requestedNodeIds.add(ep.nodeId);
    }

    if (requestedNodeIds.size === 0) {
      if (nonNodeSubItemIds.length > 0) {
        return `ID(s) ${nonNodeSubItemIds.join(", ")} are WebPage sub-item IDs (not canvas nodeIds). Call \`get_webpage_sections\`, \`get_webpage_hooks\`, \`get_webpage_actions\`, or \`get_webpage_components\` with the parent \`webPageNodeId\` instead.`;
      }
      return "Specify at least one nodeId or endpointId to inspect.";
    }

    const includeEdges = input.includeConnectedEdges !== false;
    const connectedEdges = includeEdges
      ? snapshot.rawEdges.filter(
        (e) =>
          requestedNodeIds.has(e.source) || requestedNodeIds.has(e.target),
      )
      : [];

    const visibleNodeIds = new Set(requestedNodeIds);
    for (const edge of connectedEdges) {
      visibleNodeIds.add(edge.source);
      visibleNodeIds.add(edge.target);
    }

    const rawSelectedNodes = snapshot.rawNodes.filter((n) =>
      requestedNodeIds.has(n.nodeId),
    );
    if (rawSelectedNodes.length === 0) {
      return `No matching nodes found for IDs: ${Array.from(requestedNodeIds).join(", ")}`;
    }

    const convexClient = state.convexUrl ? getConvexClient(state) : null;
    const selectedNodes = await hydrateTargetedWebPagesInSnapshot({
      convex: convexClient,
      projectId: state.projectId,
      nodes: rawSelectedNodes,
      targetNodeIds: requestedNodeIds,
    });

    const neighborNodes = snapshot.rawNodes.filter(
      (n) => !requestedNodeIds.has(n.nodeId) && visibleNodeIds.has(n.nodeId),
    );
    const connectivityContext = collectWebAppConnectivityContext(
      snapshot,
      selectedNodes,
      connectedEdges,
    );
    const mergedConnectedNodeMap = new Map<string, FetchedCanvasNode>();
    for (const n of [...neighborNodes, ...connectivityContext.connectedNodes]) {
      if (!requestedNodeIds.has(n.nodeId)) {
        mergedConnectedNodeMap.set(n.nodeId, n);
      }
    }
    const effectiveConnectedNodes = Array.from(mergedConnectedNodeMap.values());

    const fullSelected = formatCanvasState(
      {
        nodes: selectedNodes.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          data: n.data,
          position: n.position,
        })),
        edges: connectedEdges.map((e) => ({
          id: e.edgeId,
          edgeId: e.edgeId,
          source: e.source,
          target: e.target,
          type: e.type,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
        })),
        endpoints: matchedEndpoints,
        events: snapshot.events.filter((ev) => requestedNodeIds.has(ev.nodeId)),
        identityProviders: snapshot.identityProviders.filter((p) =>
          requestedNodeIds.has(p.nodeId),
        ),
        testCases: snapshot.testCases.filter(
          (tc) => tc.targetNodeId && requestedNodeIds.has(tc.targetNodeId),
        ),
      },
      {
        detail: "full",
        includeToon: false,
        connectionFormat: "grouped",
        primaryNodeIds: requestedNodeIds,
        ...(input.edgeDirection ? { edgeDirection: input.edgeDirection } : {}),
        includeEdgeIds: Boolean(input.includeEdgeIds),
        includePositions: false,
        includeDeterministicHandles: true,
        includeInternalMappings: true,
        collapseCrudOps: false,
        collapseBulkEdges: true,
        connectedNodes: effectiveConnectedNodes.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          data: n.data,
        })),
        ...(connectivityContext.connectedEdges.length > 0
          ? { connectedEdges: connectivityContext.connectedEdges }
          : {}),
        validationNodes: snapshot.rawNodes.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          position: n.position,
          data: n.data,
        })),
        validationEdges: snapshot.rawEdges.map((e) => ({
          id: e.edgeId,
          edgeId: e.edgeId,
          source: e.source,
          target: e.target,
          type: e.type,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
        })),
        ...(!includeEdges ? { omitDisconnectedDiagnostics: true } : {}),
      },
    );

    const studioSummary = await fetchStudioSummaryBlock({
      convex: convexClient,
      projectId: state.projectId,
      nodes: selectedNodes.map((n) => ({
        id: n.nodeId,
        type: n.type,
        data: n.data,
      })) as NodeLike[],
    });

    return `${fullSelected}${studioSummary}`;
  },
  {
    name: "get_node_details",
    description:
      "Fetch full details (sections, actions, stateObjects, columns, dbOperations, endpoint pipelineSteps, transformer compiledCode, handles, and connected edges) for specific nodeIds or endpointIds.",
    schema: getNodeDetailsSchema,
  },
);

export const traverseCanvasGraphSchema = z.object({
  startNodeId: z.string().describe("Starting node ID to traverse from."),
  direction: z
    .enum(["upstream", "downstream", "both"])
    .optional()
    .describe("Traversal direction along edges: upstream (incoming), downstream (outgoing), or both (default 'both')."),
  maxDepth: z
    .number()
    .int()
    .min(1)
    .max(3)
    .optional()
    .describe("Maximum hop depth (1-3, default 2)."),
  edgeTypes: z
    .array(z.string())
    .optional()
    .describe("Optional edge type filter."),
  includeNodeDetails: z
    .boolean()
    .optional()
    .describe("If true, includes full node details for traversed nodes instead of compact topology summaries (default false)."),
  includeEdgeIds: z
    .boolean()
    .optional()
    .describe("Include raw edge IDs (`{edge:...}`) on connection lines (default false)."),
});

export const traverseCanvasGraphTool = tool(
  async (input, config) => {
    const { state, snapshot } = await resolveFreshSnapshotWithState(config);
    const startId = input.startNodeId.trim();
    const startNode = snapshot.rawNodes.find((n) => n.nodeId === startId);
    if (!startNode) {
      return `Start node "${startId}" not found on canvas (total nodes: ${snapshot.rawNodes.length}).`;
    }

    const direction = input.direction ?? "both";
    const maxDepth = input.maxDepth ?? 2;
    const edgeTypeSet = input.edgeTypes?.length
      ? new Set(input.edgeTypes.map((t) => t.trim().toLowerCase()))
      : null;

    const visitedDepth = new Map<string, number>([[startId, 0]]);
    const traversedEdgeIds = new Set<string>();
    const nodeLabelById = new Map(
      snapshot.rawNodes.map((n) => [
        n.nodeId,
        String(n.data?.label || n.data?.route || n.nodeId),
      ]),
    );
    const discoveredArrows = new Map<string, Set<string>>();
    const queue: Array<{ nodeId: string; depth: number }> = [
      { nodeId: startId, depth: 0 },
    ];

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (current.depth >= maxDepth) continue;

      for (const edge of snapshot.rawEdges) {
        if (
          edgeTypeSet &&
          !edgeTypeSet.has(String(edge.type || "connection").toLowerCase())
        ) {
          continue;
        }
        let nextNodeId: string | null = null;
        let isOutgoing = false;
        if (
          (direction === "downstream" || direction === "both") &&
          edge.source === current.nodeId
        ) {
          nextNodeId = edge.target;
          isOutgoing = true;
        } else if (
          (direction === "upstream" || direction === "both") &&
          edge.target === current.nodeId
        ) {
          nextNodeId = edge.source;
        }
        if (!nextNodeId) continue;

        traversedEdgeIds.add(edge.edgeId);
        const nextDepth = current.depth + 1;
        if (!visitedDepth.has(nextNodeId)) {
          visitedDepth.set(nextNodeId, nextDepth);
          queue.push({ nodeId: nextNodeId, depth: nextDepth });
        }
        if (visitedDepth.get(nextNodeId) === nextDepth) {
          const curLabel = nodeLabelById.get(current.nodeId) || current.nodeId;
          const nextLabel = nodeLabelById.get(nextNodeId) || nextNodeId;
          const arrow = isOutgoing
            ? `${curLabel} → ${nextLabel}`
            : `${nextLabel} → ${curLabel}`;
          let arrows = discoveredArrows.get(nextNodeId);
          if (!arrows) {
            arrows = new Set<string>();
            discoveredArrows.set(nextNodeId, arrows);
          }
          arrows.add(arrow);
        }
      }
    }

    const traversedNodes = snapshot.rawNodes.filter((n) =>
      visitedDepth.has(n.nodeId),
    );
    const traversedEdges = snapshot.rawEdges.filter((e) =>
      traversedEdgeIds.has(e.edgeId),
    );
    const connectivityContext = collectWebAppConnectivityContext(
      snapshot,
      traversedNodes,
      traversedEdges,
    );

    const depthGroups = new Map<number, string[]>();
    for (const n of traversedNodes) {
      const depth = visitedDepth.get(n.nodeId) ?? 0;
      const nodeLabel = String(n.data?.label || n.nodeId);
      const arrows = discoveredArrows.get(n.nodeId);
      const showArrows =
        depth >= 1 && (direction === "both" || depth >= 2) && arrows && arrows.size > 0;
      const arrowSuffix = showArrows ? `; ${Array.from(arrows).join(", ")}` : "";
      const list = depthGroups.get(depth) ?? [];
      list.push(`\`${n.nodeId}\` (${n.type}: "${nodeLabel}"${arrowSuffix})`);
      depthGroups.set(depth, list);
    }
    const depthSummary = Array.from(depthGroups.entries())
      .sort(([a], [b]) => a - b)
      .map(([depth, items]) =>
        depth === 0
          ? `- Depth 0 (start): ${items.join(", ")}`
          : `- Depth ${depth}: ${items.join(", ")}`,
      )
      .join("\n");

    const formatted = formatCanvasState(
      {
        nodes: traversedNodes.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          data: n.data,
          position: n.position,
        })),
        edges: traversedEdges.map((e) => ({
          id: e.edgeId,
          edgeId: e.edgeId,
          source: e.source,
          target: e.target,
          type: e.type,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
        })),
        endpoints: snapshot.endpoints.filter((ep) => visitedDepth.has(ep.nodeId)),
        events: snapshot.events.filter((ev) => visitedDepth.has(ev.nodeId)),
        identityProviders: snapshot.identityProviders.filter((p) =>
          visitedDepth.has(p.nodeId),
        ),
        testCases: [],
      },
      {
        detail: input.includeNodeDetails ? "full" : "topology",
        includeToon: false,
        connectionFormat: "grouped",
        includeEdgeIds: Boolean(input.includeEdgeIds),
        includePositions: false,
        includeDeterministicHandles: false,
        includeInternalMappings: Boolean(input.includeNodeDetails),
        collapseCrudOps: !input.includeNodeDetails,
        collapseBulkEdges: true,
        ...(connectivityContext.connectedNodes.length > 0
          ? {
              connectedNodes: connectivityContext.connectedNodes.map((n) => ({
                id: n.nodeId,
                nodeId: n.nodeId,
                type: n.type,
                data: n.data,
              })),
            }
          : {}),
        ...(connectivityContext.connectedEdges.length > 0
          ? { connectedEdges: connectivityContext.connectedEdges }
          : {}),
        validationNodes: snapshot.rawNodes.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          position: n.position,
          data: n.data,
        })),
        validationEdges: snapshot.rawEdges.map((e) => ({
          id: e.edgeId,
          edgeId: e.edgeId,
          source: e.source,
          target: e.target,
          type: e.type,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
        })),
      },
    );

    const sectionTraversalNodes = [
      ...traversedNodes,
      ...connectivityContext.connectedNodes,
    ];
    const sectionTraversalEdges = [
      ...traversedEdges,
      ...connectivityContext.connectedEdges,
    ];
    const sectionTraversal = !input.includeNodeDetails
      ? formatWebPageSectionTraversal(
          sectionTraversalNodes.map((n) => ({
            id: n.nodeId,
            type: n.type,
            data: n.data as Record<string, unknown> | undefined,
          })),
          sectionTraversalEdges,
        )
      : "";
    const studioSummary = input.includeNodeDetails
      ? await fetchStudioSummaryBlock({
        convex: state.convexUrl ? getConvexClient(state) : null,
        projectId: state.projectId,
        nodes: traversedNodes.map((n) => ({
          id: n.nodeId,
          type: n.type,
          data: n.data,
        })) as NodeLike[],
      })
      : "";

    return `### GRAPH TRAVERSAL (start=${startId}, direction: ${direction}, maxDepth: ${maxDepth})\n${depthSummary}\n\n${formatted}${sectionTraversal ? `\n\n${sectionTraversal}` : ""}${studioSummary}`;
  },
  {
    name: "traverse_canvas_graph",
    description:
      "Traverse upstream/downstream edges (1-3 hops) from a startNodeId to discover connected pages, services, databases, stores, or brokers and their exact edge handles, and traverse through WebPage sections (states, hooks, componentBindings, actions, and action wires).",
    schema: traverseCanvasGraphSchema,
  },
);

export const webPageSliceQuerySchema = z.object({
  webPageNodeId: z
    .string()
    .describe("The target WebPage node ID (or route/label such as '/login')."),
  sectionId: z
    .string()
    .optional()
    .describe("Optional sectionId to narrow results to a single section."),
  sectionNames: z
    .array(z.string())
    .optional()
    .describe("Optional section names to filter by (e.g. ['Main Content'])."),
  names: z
    .array(z.string())
    .optional()
    .describe("Optional item names to filter to 1-3 specific items (e.g. ['email', 'password'])."),
  ids: z
    .array(z.string())
    .optional()
    .describe("Optional exact item IDs to filter by."),
  search: z
    .string()
    .optional()
    .describe("Optional case-insensitive keyword filter across item names, types, events, and targets."),
  includeAll: z
    .boolean()
    .optional()
    .describe("Set true ONLY when all items are explicitly requested (disables filtering and compact indexing)."),
});

function createWebPageSliceTool(params: {
  name: string;
  slice: WebPageToolSliceType;
  description: string;
}) {
  return tool(
    async (input, config) => {
      const { state, snapshot, revision } = await resolveFreshSnapshotWithState(config);
      const rawRef = unwrapRawNodeId(input.webPageNodeId);
      const lowerRef = rawRef.toLowerCase();
      const targetNode = snapshot.rawNodes.find((n) => {
        if (n.type !== "webPage") return false;
        if (n.nodeId === rawRef) return true;
        const route =
          typeof n.data?.route === "string" ? n.data.route.trim().toLowerCase() : "";
        const label =
          typeof n.data?.label === "string" ? n.data.label.trim().toLowerCase() : "";
        return route === lowerRef || label === lowerRef;
      });
      if (!targetNode) {
        return `No WebPage node found matching "${rawRef}".`;
      }
      const onHydrated = (config?.configurable as Record<string, unknown> | undefined)
        ?.onWebPageSliceHydrated as
        | ((nodeId: string, entry: import("../state").CachedWebPageSlices) => void)
        | undefined;
      return fetchAndFormatWebPageSlice({
        convex: state.convexUrl ? getConvexClient(state) : null,
        projectId: state.projectId,
        node: targetNode,
        slice: params.slice,
        cache: state.webPageSliceCache,
        revision,
        onHydrated,
        allNodes: snapshot.rawNodes.map((n) => ({
          id: n.nodeId,
          type: n.type,
          position: n.position,
          data: n.data || {},
        })),
        endpoints: snapshot.endpoints,
        filter: {
          sectionId: input.sectionId,
          sectionNames: input.sectionNames,
          names: input.names,
          ids: input.ids,
          search: input.search,
          includeAll: input.includeAll,
        },
      });
    },
    {
      name: params.name,
      description: params.description,
      schema: webPageSliceQuerySchema,
    },
  );
}

export const getWebPageSectionsTool = createWebPageSliceTool({
  name: "get_webpage_sections",
  slice: "sections",
  description:
    "Fetch ONLY the sections (sectionId, name, renderMode, stateObjects[], hookRefs[]) of a WebPage on demand. Pass names/search for specific sections, or includeAll: true when all sections are needed.",
});

export const getWebPageHooksTool = createWebPageSliceTool({
  name: "get_webpage_hooks",
  slice: "hooks",
  description:
    "Fetch ONLY the page/section localHooks[] (useState/useReducer/etc. with id, name, hookType, setterName, valueType) and hookRefs[] of a WebPage on demand. Filter with names/search/sectionNames for 1-3 specific hooks, or pass includeAll: true when all hooks are needed.",
});

export const getWebPageActionsTool = createWebPageSliceTool({
  name: "get_webpage_actions",
  slice: "actions",
  description:
    "Fetch ONLY the section/page actions[] and actionSteps[] of a WebPage on demand. Filter with names/search/sectionNames for 1-3 specific actions, or pass includeAll: true when all actions are needed.",
});

export const getWebPageComponentsTool = createWebPageSliceTool({
  name: "get_webpage_components",
  slice: "componentBindings",
  description:
    "Fetch ONLY the section componentBindings[] (id, name, componentType, valueStateName, actionId, triggerEvent) of a WebPage on demand. Filter with names/search/sectionNames for 1-3 specific components, or pass includeAll: true when all components are needed.",
});

export const getWebPageRealtimeTool = createWebPageSliceTool({
  name: "get_webpage_realtime",
  slice: "realtime",
  description:
    "Fetch ONLY realtimeConnections[], websocketListeners[], webrtcListeners[], and unmountCleanup of a WebPage on demand. Filter with names/search or pass includeAll: true for all entries.",
});

export const WEBPAGE_SLICE_QUERY_TOOLS = [
  getWebPageSectionsTool,
  getWebPageHooksTool,
  getWebPageActionsTool,
  getWebPageComponentsTool,
  getWebPageRealtimeTool,
];

export const auditCanvasErrorsSchema = z.object({
  nodeIds: z
    .array(z.string())
    .optional()
    .describe("Optional node IDs to filter reported errors to specific nodes."),
  categories: z
    .array(
      z.enum([
        "backend_pipeline",
        "frontend_webpage",
        "architecture_wiring",
        "tests",
        "all",
      ]),
    )
    .optional()
    .describe("Optional error categories to include (defaults to all)."),
  hydrateWebPages: z
    .boolean()
    .optional()
    .describe("Hydrate WebPage slices from Convex before validating actions/hooks/components (default true)."),
});

export const auditCanvasErrorsTool = tool(
  async (input, config) => {
    const { state, snapshot } = await resolveFreshSnapshotWithState(config);
    const requestedIds = new Set(
      (input.nodeIds ?? []).map(unwrapRawNodeId).filter(Boolean),
    );
    const filterByNode = requestedIds.size > 0;
    const ALL_CATEGORIES = [
      "backend_pipeline",
      "frontend_webpage",
      "architecture_wiring",
      "tests",
    ] as const;
    const allowedCategories =
      input.categories?.length && !input.categories.includes("all")
        ? new Set<string>(input.categories)
        : new Set<string>(ALL_CATEGORIES);

    const convexClient = state.convexUrl ? getConvexClient(state) : null;
    const shouldHydrate = input.hydrateWebPages !== false;
    const webPageIdsToHydrate = new Set(
      snapshot.rawNodes
        .filter((n) => n.type === "webPage" && (!filterByNode || requestedIds.has(n.nodeId)))
        .map((n) => n.nodeId),
    );
    let hydratedSnapshot =
      shouldHydrate && convexClient && webPageIdsToHydrate.size > 0
        ? await hydrateSnapshotWebPagesById({
            convex: convexClient,
            projectId: state.projectId,
            snapshot,
            targetNodeIds: webPageIdsToHydrate,
          })
        : snapshot;

    if (shouldHydrate && convexClient && state.projectId && webPageIdsToHydrate.size > 0) {
      const { fetchProjectStudioState, resolveStudioRootForNode } = await import(
        "./gateway-and-auth/web-page/studioHelpers"
      );
      const { studioDocsMap } = await fetchProjectStudioState(
        convexClient,
        state.projectId,
      );
      if (Object.keys(studioDocsMap).length > 0) {
        hydratedSnapshot = {
          ...hydratedSnapshot,
          rawNodes: hydratedSnapshot.rawNodes.map((n) => {
            if (n.type !== "webPage" || !webPageIdsToHydrate.has(n.nodeId)) return n;
            const resolved = resolveStudioRootForNode(
              { id: n.nodeId, type: n.type, data: n.data || {} } as NodeLike,
              studioDocsMap,
            );
            return resolved.source === "studio_doc"
              ? {
                  ...n,
                  data: {
                    ...(n.data || {}),
                    studioRoot: resolved.root,
                  } as FetchedCanvasNode["data"],
                }
              : n;
          }),
        };
      }
    }

    const validationNodes = hydrateEntityDbOperationsForValidation(
      hydratedSnapshot.rawNodes.map((n) => ({
        id: n.nodeId,
        type: n.type,
        position: n.position,
        data: n.data || {},
      })),
    );
    const validationEdges = hydratedSnapshot.rawEdges.map((e) => ({
      id: e.edgeId,
      edgeId: e.edgeId,
      source: e.source,
      target: e.target,
      type: e.type,
      sourceHandle: e.sourceHandle,
      targetHandle: e.targetHandle,
    }));

    const nodeErrorMap = new Map<string, Set<string>>();
    const nodeMetaMap = new Map<string, { label: string; type: string }>();
    for (const n of hydratedSnapshot.rawNodes) {
      nodeMetaMap.set(n.nodeId, {
        label: String(n.data?.label || n.data?.route || n.nodeId),
        type: String(n.type || "unknown"),
      });
    }
    const canvasWideErrors = new Set<string>();
    const testErrors: Array<{
      testCaseId: string;
      name: string;
      targetNodeId?: string;
      lastError: string;
    }> = [];

    const addNodeError = (nodeId: string, msg: string) => {
      if (filterByNode && !requestedIds.has(nodeId)) return;
      let set = nodeErrorMap.get(nodeId);
      if (!set) {
        set = new Set<string>();
        nodeErrorMap.set(nodeId, set);
      }
      set.add(msg);
    };

    // 1. UI-parity per-node & per-endpoint pipeline checks
    if (allowedCategories.has("backend_pipeline")) {
      for (const n of hydratedSnapshot.rawNodes) {
        if (filterByNode && !requestedIds.has(n.nodeId)) continue;
        const issues = getNodePipelineValidationIssues(
          n.nodeId,
          validationNodes,
          validationEdges,
          hydratedSnapshot.endpoints,
          hydratedSnapshot.events,
        );
        for (const msg of issues) {
          addNodeError(n.nodeId, msg);
        }
        // Also ensure disconnected/per-endpoint issues are visible on compute nodes
        if (n.type === "service" || n.type === "serverless" || n.type === "api_gateway") {
          for (const ep of hydratedSnapshot.endpoints.filter((e) => e.nodeId === n.nodeId)) {
            for (const msg of getEndpointPipelineValidationIssues(
              ep,
              n.nodeId,
              validationNodes,
              validationEdges,
            )) {
              addNodeError(n.nodeId, `${ep.type || ""} ${ep.name || ep.id}: ${msg}`);
            }
          }
        }
      }

      // 1b. Strict TypeScript type-checking for Transformer, StateStore, Hook, and LangGraph reducer code
      const { checkTransformersWithTsc, checkNodeReducersAndHooksWithTsc } =
        await import("../utils/transformerTypeCheck");
      const transformerTargets = hydratedSnapshot.rawNodes.filter(
        (n) => n.type === "transformer" && (!filterByNode || requestedIds.has(n.nodeId)),
      );
      if (transformerTargets.length > 0) {
        const tsDiagnosticsByNode = await checkTransformersWithTsc(
          transformerTargets,
          hydratedSnapshot.rawNodes,
          hydratedSnapshot.rawEdges,
        );
        for (const [trNodeId, diags] of Object.entries(tsDiagnosticsByNode)) {
          for (const d of diags) {
            addNodeError(
              trNodeId,
              `TypeScript TS${d.code} (Line ${d.bodyLine}:${d.column}): ${d.message}`,
            );
          }
        }
      }
      const reducerHookTargets = hydratedSnapshot.rawNodes.filter(
        (n) =>
          (n.type === "state_store" || n.type === "hook" || n.type === "langgraph") &&
          (!filterByNode || requestedIds.has(n.nodeId)),
      );
      if (reducerHookTargets.length > 0) {
        const rhDiagnostics = await checkNodeReducersAndHooksWithTsc(
          reducerHookTargets,
          hydratedSnapshot.rawNodes,
        );
        for (const [nId, diags] of Object.entries(rhDiagnostics)) {
          for (const d of diags) {
            const targetPrefix = d.targetLabel ? `${d.targetLabel} ` : "";
            addNodeError(
              nId,
              `${targetPrefix}TypeScript TS${d.code} (Line ${d.bodyLine}:${d.column}): ${d.message}`,
            );
          }
        }
      }
    }

    // 2. Frontend WebPage action/binding & TypeScript checks
    if (allowedCategories.has("frontend_webpage")) {
      const webPageTargets = hydratedSnapshot.rawNodes.filter(
        (n) => n.type === "webPage" && (!filterByNode || requestedIds.has(n.nodeId)),
      );
      for (const page of webPageTargets) {
        const sections = Array.isArray(page.data?.sections)
          ? (page.data.sections as Array<{
              id?: string;
              name?: string;
              actions?: Array<{ id?: string; name?: string; actionSteps?: unknown[] }>;
            }>)
          : [];
        for (const sec of sections) {
          for (const w of collectActionStepMappingWarnings({
            actions: sec.actions || [],
            sectionId: sec.id,
            sectionName: sec.name,
            nodes: validationNodes,
            endpoints: hydratedSnapshot.endpoints,
          })) {
            addNodeError(page.nodeId, w);
          }
        }
      }

      if (webPageTargets.length > 0) {
        const { checkWebPagesWithTsc } = await import("../utils/transformerTypeCheck");
        const wpDiagnostics = await checkWebPagesWithTsc(
          webPageTargets,
          hydratedSnapshot.rawNodes,
        );
        for (const [pageId, diags] of Object.entries(wpDiagnostics)) {
          for (const d of diags) {
            const targetPrefix = d.targetLabel ? `${d.targetLabel} ` : "";
            addNodeError(
              pageId,
              `${targetPrefix}TypeScript TS${d.code} (Line ${d.bodyLine}:${d.column}): ${d.message}`,
            );
          }
        }
      }
    }

    // 3. Full canvas architectural & invariant audit
    if (
      allowedCategories.has("architecture_wiring") ||
      allowedCategories.has("frontend_webpage") ||
      allowedCategories.has("backend_pipeline")
    ) {
      const { auditCanvasInvariants } = await import("../agent/nodes/audit");
      const invariantWarnings = auditCanvasInvariants(hydratedSnapshot);
      const nodeIdsSorted = Array.from(nodeMetaMap.keys()).sort((a, b) => b.length - a.length);
      for (const w of invariantWarnings) {
        const isBackendMsg =
          w.includes("db_operation") ||
          w.includes("endpoint") ||
          w.includes("Service ") ||
          w.includes("email_send") ||
          w.includes("Global transformer");
        const isWebPageMsg =
          w.includes("WebPage ") ||
          w.includes("WebApp ") ||
          w.includes("HookNode") ||
          w.includes("action ") ||
          w.includes("componentBinding") ||
          w.includes("localHooks");
        if (isBackendMsg && !allowedCategories.has("backend_pipeline") && !allowedCategories.has("architecture_wiring")) {
          continue;
        }
        if (isWebPageMsg && !allowedCategories.has("frontend_webpage") && !allowedCategories.has("architecture_wiring")) {
          continue;
        }

        // Attribute the warning to the first (subject) node ID mentioned in the message,
        // breaking ties by longest ID to avoid prefix collisions.
        let matchedId: string | undefined;
        let earliestIdx = Infinity;
        for (const id of nodeIdsSorted) {
          const quotedIdx = w.indexOf(`"${id}"`);
          const tickIdx = w.indexOf(`\`${id}\``);
          const rawIdx = w.indexOf(id);
          const idx =
            quotedIdx >= 0
              ? quotedIdx
              : tickIdx >= 0
                ? tickIdx
                : rawIdx;
          if (idx >= 0 && (idx < earliestIdx || (idx === earliestIdx && (!matchedId || id.length > matchedId.length)))) {
            earliestIdx = idx;
            matchedId = id;
          }
        }
        if (matchedId) {
          addNodeError(matchedId, w);
        } else if (!filterByNode && allowedCategories.has("architecture_wiring")) {
          canvasWideErrors.add(w);
        }
      }
    }

    // 4. Stored test case failure diagnostics
    if (allowedCategories.has("tests")) {
      for (const tc of hydratedSnapshot.testCases || []) {
        if (!tc.lastError) continue;
        if (filterByNode && (!tc.targetNodeId || !requestedIds.has(tc.targetNodeId))) {
          continue;
        }
        testErrors.push({
          testCaseId: tc.id,
          name: tc.name || tc.label || tc.id,
          ...(tc.targetNodeId ? { targetNodeId: tc.targetNodeId } : {}),
          lastError: tc.lastError,
        });
        if (tc.targetNodeId) {
          addNodeError(tc.targetNodeId, `Test "${tc.name || tc.id}" failed: ${tc.lastError}`);
        }
      }
    }

    const byNode = Array.from(nodeErrorMap.entries()).map(([nodeId, errs]) => {
      const meta = nodeMetaMap.get(nodeId);
      return {
        nodeId,
        label: meta?.label || nodeId,
        type: meta?.type || "unknown",
        errors: Array.from(errs),
      };
    });

    const nodeErrorCount = byNode.reduce((sum, n) => sum + n.errors.length, 0);
    const totalErrors = nodeErrorCount + canvasWideErrors.size;

    return JSON.stringify({
      ok: true,
      totalErrors,
      summary:
        totalErrors === 0
          ? "No validation or pipeline errors detected on the canvas."
          : `Found ${totalErrors} error(s) across ${byNode.length} node(s)${canvasWideErrors.size > 0 ? ` and ${canvasWideErrors.size} canvas-wide issue(s)` : ""}.`,
      ...(filterByNode ? { filteredNodeIds: Array.from(requestedIds) } : {}),
      byNode,
      ...(canvasWideErrors.size > 0
        ? { canvasWideErrors: Array.from(canvasWideErrors) }
        : {}),
      ...(testErrors.length > 0 ? { testErrors } : {}),
    });
  },
  {
    name: "audit_canvas_errors",
    description:
      "Inspect all validation, pipeline, transformer TypeScript type errors, binding, WebPage action, architectural wiring, and test failure errors across the live canvas (or specific `nodeIds`). Available to both engine agents and MCP clients.",
    schema: auditCanvasErrorsSchema,
  },
);

export const CANVAS_QUERY_TOOLS = [
  queryCanvasNodesTool,
  getNodeDetailsTool,
  traverseCanvasGraphTool,
  auditCanvasErrorsTool,
];
