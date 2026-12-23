import { tool } from "@langchain/core/tools";
import {
  getWebPageActionOutHandle,
  type BackendEdgeType,
  type BackendNodeData,
  type BackendNodeType,
  type CanvasElements,
  type NodeLike,
  type PageSection,
  type RawEndpointRecord,
  type RawEventRecord,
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
import { resolveHandleLabel } from "../../graph/engine/formatters";
import { buildGraph } from "../../graph/engine/builder";
import { fetchStudioSummaryBlock } from "./gateway-and-auth/web-page/studioHelpers";

function formatSourcePreview(src: unknown): string {
  if (!src || typeof src !== "object") return "?";
  const s = src as Record<string, unknown>;
  switch (s.kind) {
    case "literal":
      return JSON.stringify(String(s.value ?? ""));
    case "event_target": {
      const ref = String(s.targetRef || "currentTarget");
      const prop = String(s.propPath || "value");
      return ref === "event" ? `e.${prop}` : `e.${ref}.${prop}`;
    }
    case "state_var":
      return s.storeName
        ? `${String(s.storeName)}.${String(s.stateKey || "")}`
        : `state.${String(s.stateKey || "")}`;
    case "user_input":
      return s.fieldName ? `input.${String(s.fieldName)}` : "state";
    case "prev_response":
      return s.fieldPath ? `step.${String(s.fieldPath)}` : "step";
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
      return s.fieldPath ? `stream.${String(s.fieldPath)}` : "stream";
    default:
      return String(s.kind || "?");
  }
}

function formatActionStepSummary(step: unknown): string {
  if (!step || typeof step !== "object") return "step";
  const st = step as Record<string, unknown>;
  const type = String(st.type || "step");

  if (type === "auth") {
    const op = typeof st.authOperation === "string" ? st.authOperation : "auth";
    const hasSuccess =
      (Array.isArray(st.onSuccessSteps) && st.onSuccessSteps.length > 0) ||
      Boolean(st.authCallbackUrl);
    const hasError = Array.isArray(st.onErrorSteps) && st.onErrorSteps.length > 0;
    const detailParts = [`op=${op}`];
    if (op === "signInEmail" || op === "signUpEmail") {
      detailParts.push(
        `email=${st.authEmailSource ? formatSourcePreview(st.authEmailSource) : "MISSING"}`,
      );
      detailParts.push(
        `password=${st.authPasswordSource ? formatSourcePreview(st.authPasswordSource) : "MISSING"}`,
      );
      if (op === "signUpEmail") {
        detailParts.push(
          `name=${st.authNameSource ? formatSourcePreview(st.authNameSource) : "MISSING"}`,
        );
      }
    } else if (op === "signInSocial") {
      detailParts.push(`provider=${String(st.authProvider || "google")}`);
    } else if (op === "setActiveOrg" || op === "leaveOrg") {
      detailParts.push(
        `orgId=${st.authOrgIdSource ? formatSourcePreview(st.authOrgIdSource) : "MISSING"}`,
      );
    }
    detailParts.push(`onSuccess=${hasSuccess ? "configured" : "MISSING"}`);
    detailParts.push(`onError=${hasError ? "configured" : "MISSING"}`);
    return `auth(${detailParts.join(", ")})`;
  }

  if (type === "hook_call") {
    const hookName = String(st.hookName || "hook");
    const mode = String(st.hookCallMode || "call");
    if (mode === "setter") {
      const setter =
        (typeof st.hookSetterName === "string" && st.hookSetterName.trim()) ||
        `set${hookName.charAt(0).toUpperCase()}${hookName.slice(1)}`;
      return `hook_call(${setter}(${formatSourcePreview(st.hookValueSource)}))`;
    }
    if (mode === "dispatch") {
      return `hook_call(dispatch:${String(st.hookActionName || "ACTION")})`;
    }
    const argCount = Array.isArray(st.hookBindings) ? st.hookBindings.length : 0;
    return `hook_call(${hookName}(${argCount} args))`;
  }

  if (type === "state_mutation") {
    const key = String(st.stateKey || "state");
    const op = String(st.stateActionName || st.stateUpdateType || "set");
    return `state_mutation(${key}.${op}${st.stateValueSource ? `(${formatSourcePreview(st.stateValueSource)})` : ""})`;
  }

  if (type === "api_call") {
    const ep = String(st.endpointId || "endpoint");
    const count = Array.isArray(st.requestBindings) ? st.requestBindings.length : 0;
    return `api_call(${ep}, bindings=${count})`;
  }

  if (type === "navigation") {
    return `navigation(${String(st.targetRoute || "/")})`;
  }

  if (type === "notification") {
    return `notification(${String(st.notifyLevel || "info")})`;
  }

  if (type === "variable") {
    const varName = String(st.outputVariable || "var");
    return `variable(${varName}=${formatSourcePreview(st.variableSource)})`;
  }

  if (type === "transform") {
    const fn = String(st.transformerName || (st.functionRef as Record<string, unknown> | undefined)?.name || "transform");
    return `transform(${fn})`;
  }

  if (type === "browser_storage") {
    return `browser_storage(${String(st.storageEngine || "localStorage")}.${String(st.storageOperation || "set")}(${String(st.storageKey || "")}))`;
  }

  if (type === "update_query_params") {
    const updates = Array.isArray(st.queryParamsUpdates) ? st.queryParamsUpdates.length : 0;
    return updates > 1
      ? `update_query_params(${updates} params)`
      : `update_query_params(${String(st.queryParamKey || "param")})`;
  }

  if (type === "condition") {
    return `condition(${String(st.conditionExpr || "expr")})`;
  }

  return type;
}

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
    const lines: string[] = [
      `Page "${pageTitle}" (${page.id}, access=${accessType}, zone=${zoneId}, requireAuth=${requireAuth}${webAppAuthPart}):`,
    ];
    if (pageLocalHooks.length > 0) {
      lines.push(
        `  pageLocalHooks: ${pageLocalHooks.map((h) => `${h.name || "hook"}:${h.hookType || "useState"}`).join(", ")}`,
      );
    }

    for (const sec of sections) {
      lines.push(
        `  - Section "${sec.name || sec.id}" (id="${sec.id}", renderMode=${sec.renderMode || "client"})`,
      );
      if (sec.stateObjects?.length) {
        lines.push(
          `      states: ${sec.stateObjects
            .map(
              (st) =>
                `${st.name}:${st.type || "any"}${st.storeId ? `(store=${nodeLabelById.get(st.storeId) || st.storeId})` : ""}`,
            )
            .join(", ")}`,
        );
      } else {
        lines.push("      states: (none)");
      }
      const hooks = [
        ...(sec.hookRefs || []).map(
          (r) => `ref:${r.hookName || r.hookId}@${nodeLabelById.get(r.hookNodeId) || r.hookNodeId}`,
        ),
        ...(sec.localHooks || []).map(
          (h) => `local:${h.name}:${h.hookType || "useState"}`,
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
              const outHandle = getWebPageActionOutHandle(a.id);
              const targets = edges
                .filter((e) => e.source === page.id && e.sourceHandle === outHandle)
                .map((e) => `${nodeLabelById.get(e.target) || e.target}${e.targetHandle ? `(${e.targetHandle})` : ""}`);
              return `${a.name}[${a.event || "click"}]${steps ? `(${steps})` : "(no steps)"}${targets.length > 0 ? ` -> [${targets.join(",")}]` : ""}`;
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

function resolveSectionContextForHandle(
  node: FetchedCanvasNode | undefined,
  handleId: string | undefined,
): string | null {
  if (!node || !handleId || node.type !== "webPage") return null;
  const sections = Array.isArray(node.data?.sections)
    ? (node.data.sections as PageSection[])
    : [];
  for (const sec of sections) {
    if (handleId.startsWith(`section-state-in-${sec.id}-`) || handleId.startsWith(`section-hook-in:${sec.id}:`)) {
      return `section "${sec.name || sec.id}"`;
    }
    for (const act of sec.actions || []) {
      if (handleId === getWebPageActionOutHandle(act.id) || handleId.startsWith(`events-in-${act.id}`)) {
        return `section "${sec.name || sec.id}" / action "${act.name}"`;
      }
    }
  }
  return null;
}

function formatAssociatedConnectedNodes(params: {
  primaryNodeIds: ReadonlySet<string>;
  associatedNodes: readonly FetchedCanvasNode[];
  incidentEdges: FetchedCanvasElements["rawEdges"];
  snapshot: FetchedCanvasElements;
}): string {
  const { primaryNodeIds, associatedNodes, incidentEdges, snapshot } = params;
  if (associatedNodes.length === 0) return "";

  const allNodeMap = new Map(
    snapshot.rawNodes.map((n) => [n.nodeId, n]),
  );
  const canvasElements: CanvasElements = {
    nodes: snapshot.rawNodes.map((n) => ({
      id: n.nodeId,
      nodeId: n.nodeId,
      type: n.type as BackendNodeType | undefined,
      data: n.data as BackendNodeData | undefined,
    })),
    edges: incidentEdges.map((e) => ({
      id: e.edgeId,
      edgeId: e.edgeId,
      source: e.source,
      target: e.target,
      type: e.type as BackendEdgeType | undefined,
      sourceHandle: e.sourceHandle ?? null,
      targetHandle: e.targetHandle ?? null,
    })),
    endpoints: snapshot.endpoints as RawEndpointRecord[],
    events: snapshot.events as RawEventRecord[],
    testCases: [],
  };

  const graph = buildGraph(canvasElements);

  const lines: string[] = [];
  for (const neighbor of associatedNodes) {
    const label = String(neighbor.data?.route || neighbor.data?.label || neighbor.nodeId);
    const rawDesc =
      typeof neighbor.data?.description === "string"
        ? neighbor.data.description.replace(/\s+/g, " ").trim()
        : "";
    const descPart = rawDesc
      ? ` — "${rawDesc.length > 140 ? `${rawDesc.slice(0, 137)}...` : rawDesc}"`
      : "";
    const neighborSections =
      neighbor.type === "webPage" && Array.isArray(neighbor.data?.sections)
        ? (neighbor.data.sections as PageSection[])
            .map((s) => s.name || s.id)
            .filter(Boolean)
        : [];
    const secPreview =
      neighborSections.length > 0
        ? ` [sections: ${neighborSections.join(", ")}]`
        : "";

    lines.push(
      `- **${label}** [id: \`${neighbor.nodeId}\`, type: \`${neighbor.type}\`]${secPreview}${descPart}`,
    );

    const neighborEdges = incidentEdges.filter(
      (e) =>
        (e.source === neighbor.nodeId && primaryNodeIds.has(e.target)) ||
        (e.target === neighbor.nodeId && primaryNodeIds.has(e.source)),
    );
    for (const edge of neighborEdges.slice(0, 8)) {
      const srcNode = allNodeMap.get(edge.source);
      const tgtNode = allNodeMap.get(edge.target);
      const srcGraphNode = graph.nodes.get(edge.source);
      const tgtGraphNode = graph.nodes.get(edge.target);
      const srcHandleLbl =
        resolveSectionContextForHandle(srcNode, edge.sourceHandle) ||
        resolveHandleLabel(srcGraphNode, edge.sourceHandle, canvasElements) ||
        edge.sourceHandle ||
        "default";
      const tgtHandleLbl =
        resolveSectionContextForHandle(tgtNode, edge.targetHandle) ||
        resolveHandleLabel(tgtGraphNode, edge.targetHandle, canvasElements) ||
        edge.targetHandle ||
        "default";
      const srcLabel = String(srcNode?.data?.route || srcNode?.data?.label || edge.source);
      const tgtLabel = String(tgtNode?.data?.route || tgtNode?.data?.label || edge.target);
      lines.push(
        `  connection: \`${srcLabel}\` (${srcHandleLbl}) --> \`${tgtLabel}\` (${tgtHandleLbl})`,
      );
    }

    // Surface non-webPage integration connections (e.g. auth, payments, email) attached to a
    // connected parent WebApp so inspecting a WebPage never falsely implies WebApp->Auth is missing.
    if (neighbor.type === "webApp") {
      const appIntegrationEdges = snapshot.rawEdges.filter((e) => {
        if (e.source !== neighbor.nodeId && e.target !== neighbor.nodeId) return false;
        const otherId = e.source === neighbor.nodeId ? e.target : e.source;
        if (primaryNodeIds.has(otherId)) return false;
        const otherNode = allNodeMap.get(otherId);
        return (
          otherNode !== undefined &&
          otherNode.type !== "webPage" &&
          ["auth", "payments", "email", "identity_provider"].includes(
            String(otherNode.type || ""),
          )
        );
      });
      for (const edge of appIntegrationEdges.slice(0, 6)) {
        const otherId = edge.source === neighbor.nodeId ? edge.target : edge.source;
        const otherNode = allNodeMap.get(otherId);
        const otherLabel = String(otherNode?.data?.label || otherId);
        const srcHandle = edge.sourceHandle || "default";
        const tgtHandle = edge.targetHandle || "default";
        const srcLabel = String(allNodeMap.get(edge.source)?.data?.label || edge.source);
        const tgtLabel = String(allNodeMap.get(edge.target)?.data?.label || edge.target);
        lines.push(
          `  webApp integration: \`${otherNode?.type || "node"}\` "${otherLabel}" [id: \`${otherId}\`] (\`${srcLabel}\` ${srcHandle} --> \`${tgtLabel}\` ${tgtHandle})`,
        );
      }
    }
  }

  return `\n\n### ASSOCIATED CONNECTED NODES (${associatedNodes.length}) (call get_node_details or traverse_canvas_graph on any ID for full internals)\n${lines.join("\n")}`;
}

async function resolveFreshSnapshotWithState(config: {
  configurable?: Record<string, unknown>;
}): Promise<{
  state: typeof GraphAnnotation.State;
  snapshot: FetchedCanvasElements;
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
    const { state, snapshot } = await resolveFreshSnapshotWithState(config);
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
        connectedNodes: associatedNodes.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          data: n.data,
        })),
      },
    );

    const associatedBlock = formatAssociatedConnectedNodes({
      primaryNodeIds: matchedNodeIds,
      associatedNodes,
      incidentEdges,
      snapshot,
    });
    const truncatedNote =
      matches.length > sliced.length
        ? `\n\n(Showing ${sliced.length} of ${matches.length} matching nodes. Call get_node_details for full fields on specific IDs.)`
        : "";
    return `${summary}${associatedBlock}${truncatedNote}`;
  },
  {
    name: "query_canvas_nodes",
    description:
      "Search or filter nodes on the live canvas in-memory by type, label/route/table search, route, or zoneId. Returns compact topology summaries plus headers and connected sections/handles for associated neighbor nodes (call get_node_details or traverse_canvas_graph for deeper inspection).",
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
    .describe("Include 1-hop edges connected to the requested nodes (default true)."),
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
    const requestedNodeIds = new Set(
      (input.nodeIds ?? []).map(unwrapRawNodeId).filter(Boolean),
    );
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

    const selectedNodes = snapshot.rawNodes.filter((n) =>
      requestedNodeIds.has(n.nodeId),
    );
    if (selectedNodes.length === 0) {
      return `No matching nodes found for IDs: ${Array.from(requestedNodeIds).join(", ")}`;
    }

    const neighborNodes = snapshot.rawNodes.filter(
      (n) => !requestedNodeIds.has(n.nodeId) && visibleNodeIds.has(n.nodeId),
    );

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
        connectedNodes: neighborNodes.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          data: n.data,
        })),
      },
    );

    const studioSummary = await fetchStudioSummaryBlock({
      convex: state.convexUrl ? getConvexClient(state) : null,
      projectId: state.projectId,
      nodes: selectedNodes.map((n) => ({
        id: n.nodeId,
        type: n.type,
        data: n.data,
      })) as NodeLike[],
    });

    if (neighborNodes.length === 0) {
      return `${fullSelected}${studioSummary}`;
    }

    const associatedBlock = formatAssociatedConnectedNodes({
      primaryNodeIds: requestedNodeIds,
      associatedNodes: neighborNodes,
      incidentEdges: connectedEdges,
      snapshot,
    });
    return `${fullSelected}${studioSummary}${associatedBlock}`;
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
        if (
          (direction === "downstream" || direction === "both") &&
          edge.source === current.nodeId
        ) {
          nextNodeId = edge.target;
        } else if (
          (direction === "upstream" || direction === "both") &&
          edge.target === current.nodeId
        ) {
          nextNodeId = edge.source;
        }
        if (!nextNodeId) continue;

        traversedEdgeIds.add(edge.edgeId);
        if (!visitedDepth.has(nextNodeId)) {
          visitedDepth.set(nextNodeId, current.depth + 1);
          queue.push({ nodeId: nextNodeId, depth: current.depth + 1 });
        }
      }
    }

    const traversedNodes = snapshot.rawNodes.filter((n) =>
      visitedDepth.has(n.nodeId),
    );
    const traversedEdges = snapshot.rawEdges.filter((e) =>
      traversedEdgeIds.has(e.edgeId),
    );

    const hopGroups = new Map<number, string[]>();
    for (const n of traversedNodes) {
      const hop = visitedDepth.get(n.nodeId) ?? 0;
      const list = hopGroups.get(hop) ?? [];
      list.push(
        `\`${n.nodeId}\` (${n.type}: "${String(n.data?.label || n.nodeId)}")`,
      );
      hopGroups.set(hop, list);
    }
    const hopSummary = Array.from(hopGroups.entries())
      .sort(([a], [b]) => a - b)
      .map(([hop, items]) => `- Hop ${hop}: ${items.join(", ")}`)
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
      },
    );

    const sectionTraversal = formatWebPageSectionTraversal(
      traversedNodes.map((n) => ({
        id: n.nodeId,
        type: n.type,
        data: n.data as Record<string, unknown> | undefined,
      })),
      traversedEdges,
    );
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

    return `### GRAPH TRAVERSAL (start=${startId}, direction=${direction}, maxDepth=${maxDepth})\n${hopSummary}\n\n${formatted}${sectionTraversal ? `\n\n${sectionTraversal}` : ""}${studioSummary}`;
  },
  {
    name: "traverse_canvas_graph",
    description:
      "Traverse upstream/downstream edges (1-3 hops) from a startNodeId to discover connected pages, services, databases, stores, or brokers and their exact edge handles, and traverse through WebPage sections (states, hooks, componentBindings, actions, and action wires).",
    schema: traverseCanvasGraphSchema,
  },
);

export const CANVAS_QUERY_TOOLS = [
  queryCanvasNodesTool,
  getNodeDetailsTool,
  traverseCanvasGraphTool,
];
