import type { BackendNode } from "./types";

export const SERVER_TARGET_NODE_TYPES = [
  "service",
  "serverless",
  "worker",
  "external",
  "webhook",
] as const;

export type ServerTargetNodeType = (typeof SERVER_TARGET_NODE_TYPES)[number];

const SERVER_TARGET_TYPE_LABELS: Record<ServerTargetNodeType, string> = {
  service: "Service",
  serverless: "Serverless",
  worker: "Worker",
  external: "External API",
  webhook: "Webhook",
};

export interface ServerEndpointOption {
  id: string;
  label: string;
  method?: string;
  path?: string;
  pathParams?: Array<{ name: string; type?: string }>;
  queryParams?: Array<{ name: string; type?: string; defaultValue?: string }>;
}

export interface ServerTargetOption {
  id: string;
  nodeId: string;
  label: string;
  nodeType: ServerTargetNodeType;
  typeLabel: string;
  baseUrl?: string;
  port?: string;
  endpoints: ServerEndpointOption[];
}

export function isServerTargetNode(
  node?: Pick<BackendNode, "type"> | null,
): node is BackendNode & { type: ServerTargetNodeType } {
  if (!node?.type) return false;
  return (SERVER_TARGET_NODE_TYPES as readonly string[]).includes(node.type);
}

interface RawEndpointLike {
  id?: string;
  name?: string;
  type?: string;
  method?: string;
  path?: string;
  route?: string;
  pathParams?: Array<{ name?: string; type?: string }>;
  queryParams?: Array<{ name?: string; type?: string; defaultValue?: string }>;
}

function normalizeEndpointOption(ep: RawEndpointLike): ServerEndpointOption | null {
  if (!ep?.id) return null;
  const rawPath = ep.path || ep.route;
  const method = ep.method || ep.type;
  const label = ep.name || rawPath || ep.id;
  return {
    id: ep.id,
    label,
    method: method ? String(method).toUpperCase() : undefined,
    path: rawPath,
    pathParams: Array.isArray(ep.pathParams)
      ? ep.pathParams
          .filter((p): p is { name: string; type?: string } => Boolean(p?.name))
          .map((p) => ({ name: p.name, type: p.type }))
      : undefined,
    queryParams: Array.isArray(ep.queryParams)
      ? ep.queryParams
          .filter((q): q is { name: string; type?: string; defaultValue?: string } => Boolean(q?.name))
          .map((q) => ({ name: q.name, type: q.type, defaultValue: q.defaultValue }))
      : undefined,
  };
}

function getNodeDataStr(data: BackendNode["data"] | undefined, key: string): string {
  if (!data || typeof data !== "object" || !(key in data)) return "";
  for (const [k, v] of Object.entries(data)) {
    if (k === key && typeof v === "string") return v.trim();
  }
  return "";
}

function getNodeDataArr(data: BackendNode["data"] | undefined, key: string): unknown[] {
  if (!data || typeof data !== "object" || !(key in data)) return [];
  for (const [k, v] of Object.entries(data)) {
    if (k === key && Array.isArray(v)) return v;
  }
  return [];
}

function getNodeDataProp(data: BackendNode["data"] | undefined, key: string): unknown {
  if (!data || typeof data !== "object" || !(key in data)) return undefined;
  for (const [k, v] of Object.entries(data)) {
    if (k === key) return v;
  }
  return undefined;
}

/**
 * Extracts targetable backend / external server nodes from canvas nodes.
 */
export function resolveServerTargets(
  allNodes: readonly BackendNode[] = [],
  excludeNodeId?: string,
): ServerTargetOption[] {
  const targets: ServerTargetOption[] = [];

  for (const node of allNodes) {
    if (!node?.id || !isServerTargetNode(node)) continue;
    if (excludeNodeId && node.id === excludeNodeId) continue;

    const data = node.data;
    const endpoints: ServerEndpointOption[] = [];
    const seenEpIds = new Set<string>();

    const addEndpoint = (ep: RawEndpointLike) => {
      const normalized = normalizeEndpointOption(ep);
      if (normalized && !seenEpIds.has(normalized.id)) {
        seenEpIds.add(normalized.id);
        endpoints.push(normalized);
      }
    };

    for (const ep of getNodeDataArr(data, "endpoints")) {
      if (ep && typeof ep === "object") addEndpoint(ep as RawEndpointLike);
    }
    for (const group of getNodeDataArr(data, "routeGroups")) {
      if (group && typeof group === "object" && "endpoints" in group && Array.isArray(group.endpoints)) {
        for (const ep of group.endpoints) {
          if (ep && typeof ep === "object") addEndpoint(ep as RawEndpointLike);
        }
      }
    }
    if (node.type === "worker") {
      for (const task of getNodeDataArr(data, "tasks")) {
        if (task && typeof task === "object" && "id" in task && typeof task.id === "string" && task.id) {
          const taskName = "name" in task && typeof task.name === "string" ? task.name : task.id;
          addEndpoint({ id: task.id, name: taskName });
        }
      }
    }
    if (node.type === "webhook") {
      for (const ev of getNodeDataArr(data, "events")) {
        if (ev && typeof ev === "object" && "id" in ev && typeof ev.id === "string" && ev.id) {
          const evName = "name" in ev && typeof ev.name === "string" ? ev.name : ev.id;
          addEndpoint({ id: ev.id, name: evName, method: "POST" });
        }
      }
    }
    const extPathVal = getNodeDataStr(data, "endpointPath");
    const extUrlVal = getNodeDataStr(data, "url");
    if (node.type === "external" && (extPathVal || extUrlVal)) {
      const extPath = extPathVal || undefined;
      const extUrl = extUrlVal || undefined;
      addEndpoint({
        id: "__external_default__",
        name: extPath || extUrl || "Default Endpoint",
        method: getNodeDataStr(data, "method") || "POST",
        path: extPath,
      });
    }

    const serverSectionVal =
      getNodeDataProp(data, "server") ?? getNodeDataProp(data, "serverConfig");
    const serverPortVal =
      serverSectionVal && typeof serverSectionVal === "object" && "port" in serverSectionVal
        ? serverSectionVal.port
        : undefined;
    const rawPort = getNodeDataProp(data, "port") ?? serverPortVal;
    const port =
      rawPort !== undefined && rawPort !== null && String(rawPort).trim() !== ""
        ? String(rawPort).trim()
        : undefined;
    const rawBaseUrl =
      getNodeDataStr(data, "baseUrl") || getNodeDataStr(data, "url") || undefined;

    targets.push({
      id: node.id,
      nodeId: node.id,
      label: getNodeDataStr(data, "label") || SERVER_TARGET_TYPE_LABELS[node.type],
      nodeType: node.type,
      typeLabel: SERVER_TARGET_TYPE_LABELS[node.type],
      baseUrl: rawBaseUrl,
      port,
      endpoints,
    });
  }

  return targets;
}

/**
 * Resolves a concrete webhook / HTTP push URL for a target server node and optional endpoint.
 */
export function resolveServerWebhookUrl(
  serverNode?: BackendNode | null,
  endpointId?: string,
): string | undefined {
  if (!serverNode || !isServerTargetNode(serverNode)) return undefined;
  const data = serverNode.data;

  if (serverNode.type === "external") {
    const directUrl = getNodeDataStr(data, "url");
    if (/^https?:\/\//i.test(directUrl)) return directUrl;
    const base = getNodeDataStr(data, "baseUrl").replace(/\/+$/, "");
    const path = getNodeDataStr(data, "endpointPath");
    if (base && path) return `${base}${path.startsWith("/") ? path : `/${path}`}`;
    if (base) return base;
    if (directUrl) return directUrl;
    return undefined;
  }

  const targetOption = resolveServerTargets([serverNode])[0];
  const ep = endpointId
    ? targetOption?.endpoints.find((e) => e.id === endpointId)
    : undefined;

  const baseRaw =
    getNodeDataStr(data, "baseUrl") ||
    `http://localhost:${targetOption?.port || "8080"}`;
  const base = baseRaw.replace(/\/+$/, "");

  if (ep?.path) {
    const normalizedPath = ep.path.startsWith("/") ? ep.path : `/${ep.path}`;
    return `${base}${normalizedPath}`;
  }
  if (ep?.label && !ep.label.includes(" ")) {
    const normalizedPath = ep.label.startsWith("/") ? ep.label : `/${ep.label}`;
    return `${base}${normalizedPath}`;
  }
  return `${base}/webhook`;
}

/**
 * Resolves a protocol-aware connection URL for a target server node.
 * Uses ws(s)://.../ws for WEBSOCKET/WEBRTC, .../events for SSE, and webhook URLs for API_PUSH.
 */
export function resolveServerProtocolUrl(
  serverNode?: BackendNode | null,
  protocol: "SSE" | "WEBSOCKET" | "WEBRTC" | "API_PUSH" = "SSE",
  options?: { endpointId?: string; namespace?: string },
): string | undefined {
  if (!serverNode || !isServerTargetNode(serverNode)) return undefined;
  if (protocol === "API_PUSH") {
    return resolveServerWebhookUrl(serverNode, options?.endpointId);
  }

  const data = serverNode.data;
  const targetOption = resolveServerTargets([serverNode])[0];
  const ep = options?.endpointId
    ? targetOption?.endpoints.find((e) => e.id === options.endpointId)
    : undefined;

  const baseRaw =
    getNodeDataStr(data, "baseUrl") ||
    getNodeDataStr(data, "url") ||
    `http://localhost:${targetOption?.port || "8080"}`;
  const httpBase = baseRaw.replace(/\/+$/, "");

  if (protocol === "WEBSOCKET" || protocol === "WEBRTC") {
    const wsBase = httpBase.replace(/^https:\/\//i, "wss://").replace(/^http:\/\//i, "ws://");
    const ns = options?.namespace?.trim();
    const rawPath =
      protocol === "WEBSOCKET" && ns
        ? ns.startsWith("/")
          ? ns
          : `/${ns}`
        : ep?.path || "/ws";
    const normalizedPath = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
    return `${wsBase}${normalizedPath}`;
  }

  const ssePath = ep?.path || "/events";
  const normalizedSsePath = ssePath.startsWith("/") ? ssePath : `/${ssePath}`;
  return `${httpBase}${normalizedSsePath}`;
}
