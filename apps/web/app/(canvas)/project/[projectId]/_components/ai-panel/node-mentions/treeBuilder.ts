import type { EndpointWithNode, EventWithNode } from "@/lib/stores/backendCanvasStore";
import type { BackendEdge, BackendNode, SimulationTestCase } from "@/types/canvas";
import type { MentionNodeItem, MentionPartItem } from "./types";
import {
  assignUniquePartSlugs,
  formatMentionSegment,
  getNodeTypeDisplayLabel,
  getPrimaryNodeLabel,
} from "./helpers";
import { buildServiceChildren } from "./builders/serviceBuilder";
import {
  buildBrowserStorageChildren,
  buildHookChildren,
  buildStateStoreChildren,
  buildTransformerChildren,
  buildTypesChildren,
  buildWebAppChildren,
  buildWebPageChildren,
} from "./builders/webBuilder";
import {
  buildDatabaseChildren,
  buildDbRefChildren,
  buildEntityChildren,
  buildRedisInstanceChildren,
  buildRedisSchemaChildren,
  buildStorageChildren,
} from "./builders/dataBuilder";
import {
  buildAuthChildren,
  buildEmailChildren,
  buildExternalChildren,
  buildInfraOrMiscChildren,
  buildLangGraphChildren,
  buildLangGraphStepChildren,
  buildMessagingChildren,
  buildPaymentsChildren,
  buildWebSocketChildren,
} from "./builders/infraAndAiBuilder";

function buildNodeChildren(
  node: BackendNode,
  allNodes: BackendNode[],
  endpoints: EndpointWithNode[],
  events: EventWithNode[],
  testCases: SimulationTestCase[],
  edges: BackendEdge[],
): MentionPartItem[] {
  switch (node.type) {
    case "service":
      return buildServiceChildren(
        node,
        endpoints,
        events,
        testCases,
        allNodes,
        edges,
      );
    case "webPage":
      return buildWebPageChildren(
        node,
        testCases,
        allNodes,
        endpoints,
        events,
        edges,
      );
    case "webApp":
      return buildWebAppChildren(node);
    case "state_store":
      return buildStateStoreChildren(node);
    case "browser_storage":
      return buildBrowserStorageChildren(node);
    case "types":
      return buildTypesChildren(node);
    case "transformer":
    case "transformer_ref":
      return buildTransformerChildren(node);
    case "hook":
      return buildHookChildren(node, allNodes);
    case "entity":
      return buildEntityChildren(node);
    case "db_ref":
      return buildDbRefChildren(node, allNodes);
    case "database":
      return buildDatabaseChildren(node, allNodes);
    case "storage":
    case "storage_operation_ref":
    case "storage_ref":
    case "bucket_ref":
    case "storage_bucket_ref":
    case "StorageBucketRefNode":
    case "StorageOperationRefNode":
      return buildStorageChildren(node);
    case "redis_instance":
      return buildRedisInstanceChildren(node, allNodes);
    case "redis_schema":
    case "redis-cache":
      return buildRedisSchemaChildren(node);
    case "auth":
      return buildAuthChildren(node);
    case "payments":
      return buildPaymentsChildren(node);
    case "email":
      return buildEmailChildren(node);
    case "langgraph":
      return buildLangGraphChildren(node, allNodes, testCases);
    case "langgraph_step":
      return buildLangGraphStepChildren(node);
    case "kafka":
    case "sqs":
    case "pubsub":
    case "eventstream":
    case "queue":
    case "redis-streams":
    case "redis-pubsub":
      return buildMessagingChildren(node);
    case "websocket":
      return buildWebSocketChildren(node);
    case "external":
      return buildExternalChildren(node);
    default:
      return buildInfraOrMiscChildren(node, allNodes);
  }
}

const DEFAULT_WEBAPP_ZONES = [
  { id: "zone-public", handleId: "public-in", name: "Public Section" },
  { id: "zone-private", handleId: "private-in", name: "Private Section" },
] as const;

function isWebPageLayout(node: BackendNode): boolean {
  if (node.type !== "webPage") return false;
  const rawLabel = (node.data?.label ?? "").trim();
  const cleanLabel = rawLabel.replace(/^\/+/, "").toLowerCase();
  return Boolean(node.data?.isLayout) || cleanLabel === "layout";
}

function resolveWebPageZoneName(
  node: BackendNode,
  allNodes: BackendNode[],
  edges: BackendEdge[],
): string | undefined {
  if (node.type !== "webPage") return undefined;

  const incomingEdge = edges.find((e) => {
    if (e.target !== node.id && e.source !== node.id) return false;
    const otherId = e.source === node.id ? e.target : e.source;
    const otherNode = allNodes.find((n) => n.id === otherId);
    return otherNode?.type === "webApp";
  });

  if (incomingEdge) {
    const otherId =
      incomingEdge.source === node.id ? incomingEdge.target : incomingEdge.source;
    const connectedWebAppNode = allNodes.find(
      (n) => n.id === otherId && n.type === "webApp",
    );
    if (connectedWebAppNode) {
      const handleId =
        incomingEdge.source === connectedWebAppNode.id
          ? incomingEdge.sourceHandle
          : incomingEdge.targetHandle;
      const zones =
        connectedWebAppNode.data?.zones && connectedWebAppNode.data.zones.length > 0
          ? connectedWebAppNode.data.zones
          : DEFAULT_WEBAPP_ZONES;
      const matchedZone = zones.find((z) => z.handleId === handleId);
      if (matchedZone?.name) return matchedZone.name;
      if (handleId === "public-in") return "Public Section";
      if (handleId === "private-in") return "Private Section";
    }
  }

  const zoneId = node.data?.zoneId;
  if (zoneId) {
    for (const candidate of allNodes) {
      if (candidate.type !== "webApp" || !candidate.data?.zones?.length) continue;
      const matched = candidate.data.zones.find((z) => z.id === zoneId);
      if (matched?.name) return matched.name;
    }
    const defaultMatch = DEFAULT_WEBAPP_ZONES.find((z) => z.id === zoneId);
    if (defaultMatch) return defaultMatch.name;
    if (zoneId === "public") return "Public Section";
    if (zoneId === "private") return "Private Section";
    return zoneId;
  }

  return undefined;
}

function getNodeSummaryDetail(
  node: BackendNode,
  endpoints: EndpointWithNode[],
  allNodes: BackendNode[],
  zoneName?: string,
): string | undefined {
  const data = node.data;
  if (node.type === "service") {
    const count =
      endpoints.filter((e) => e.nodeId === node.id).length ||
      data.endpoints?.length ||
      0;
    return count > 0
      ? `${count} endpoint${count === 1 ? "" : "s"}`
      : `port ${data.port ?? "8080"}`;
  }
  if (node.type === "webPage") {
    if (isWebPageLayout(node)) {
      const route = data.route?.trim();
      if (route && route.replace(/^\/+/, "").toLowerCase() !== "layout") {
        return route;
      }
      return zoneName ? undefined : "Layout";
    }
    return data.route || data.label;
  }
  if (node.type === "webApp") {
    return `${data.zones?.length ?? 0} zones`;
  }
  if (node.type === "db_ref") {
    return data.tableRef ? `ref: ${data.tableRef}` : "DB reference";
  }
  if (node.type === "entity") {
    return `${data.columns?.length ?? 0} cols`;
  }
  if (node.type === "database") {
    return String(data.dbEngine ?? data.dbType ?? "database");
  }
  if (node.type === "state_store") {
    return `${data.fields?.length ?? 0} fields`;
  }
  if (node.type === "hook") {
    const count = Array.isArray(data.reactHooks) ? data.reactHooks.length : 0;
    const scope = data.scope === "app" ? "app" : "zone";
    const resolvedZone =
      scope === "zone"
        ? allNodes
            .find((n) => n.id === data.targetWebAppId && n.type === "webApp")
            ?.data?.zones?.find((z) => z.id === data.zoneId)?.name
        : undefined;
    const prefix = resolvedZone ? `${scope} (${resolvedZone})` : scope;
    return `${prefix} · ${count} hook${count === 1 ? "" : "s"}`;
  }
  if (node.type === "external") {
    return (
      `${data.method ?? "GET"} ${data.endpointPath ?? data.url ?? ""}`.trim() ||
      undefined
    );
  }
  if (node.type === "websocket") {
    const ce = data.clientEmitters?.length ?? 0;
    const cl = data.clientListeners?.length ?? 0;
    const se = data.emitters?.length ?? 0;
    const sl = data.listeners?.length ?? 0;
    return `${ce + cl + se + sl} events`;
  }
  return data.description ? data.description.slice(0, 42) : undefined;
}

/**
 * Builds the full hierarchical node -> section/part -> subsection tree from
 * live `useBackendCanvasStore` nodes, endpoints, and events.
 */
export function buildMentionNodeTree(
  nodes: BackendNode[],
  endpoints: EndpointWithNode[] = [],
  events: EventWithNode[] = [],
  testCases: SimulationTestCase[] = [],
  edges: BackendEdge[] = [],
): MentionNodeItem[] {
  const rawItems = nodes.map((node) => {
    const label = getPrimaryNodeLabel(node);
    const typeLabel = getNodeTypeDisplayLabel(node.type);
    const baseSlug = formatMentionSegment(label, node.type || "node");
    const zoneName = isWebPageLayout(node)
      ? resolveWebPageZoneName(node, nodes, edges)
      : undefined;
    const detail = getNodeSummaryDetail(node, endpoints, nodes, zoneName);
    const children = assignUniquePartSlugs(
      buildNodeChildren(node, nodes, endpoints, events, testCases, edges),
    );
    return {
      nodeId: node.id,
      nodeType: node.type,
      typeLabel,
      slug: baseSlug,
      label,
      ...(detail ? { detail } : {}),
      ...(zoneName ? { zoneName } : {}),
      children,
    };
  });

  // Ensure every node has a unique @slug even when two nodes share the same label
  const slugCounts = new Map<string, number>();
  for (const item of rawItems) {
    const key = item.slug.toLowerCase();
    slugCounts.set(key, (slugCounts.get(key) ?? 0) + 1);
  }

  const usedSlugs = new Set<string>();
  return rawItems.map((item) => {
    const lowerBase = item.slug.toLowerCase();
    let finalSlug = item.slug;
    if ((slugCounts.get(lowerBase) ?? 0) > 1 || usedSlugs.has(lowerBase)) {
      const typeSuffix = formatMentionSegment(item.nodeType, "node");
      finalSlug = `${item.slug}-${typeSuffix}`;
      let counter = 2;
      while (usedSlugs.has(finalSlug.toLowerCase())) {
        finalSlug = `${item.slug}-${typeSuffix}-${counter}`;
        counter += 1;
      }
    }
    usedSlugs.add(finalSlug.toLowerCase());
    return {
      ...item,
      slug: finalSlug,
    };
  });
}
