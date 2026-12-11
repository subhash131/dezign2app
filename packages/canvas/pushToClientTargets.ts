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

    const data = (node.data || {}) as unknown as Record<string, unknown>;
    const endpoints: ServerEndpointOption[] = [];
    const seenEpIds = new Set<string>();

    const addEndpoint = (ep: RawEndpointLike) => {
      const normalized = normalizeEndpointOption(ep);
      if (normalized && !seenEpIds.has(normalized.id)) {
        seenEpIds.add(normalized.id);
        endpoints.push(normalized);
      }
    };

    if (Array.isArray(data.endpoints)) {
      (data.endpoints as RawEndpointLike[]).forEach(addEndpoint);
    }
    if (Array.isArray(data.routeGroups)) {
      for (const group of data.routeGroups as Array<{ endpoints?: RawEndpointLike[] }>) {
        if (Array.isArray(group?.endpoints)) {
          group.endpoints.forEach(addEndpoint);
        }
      }
    }
    if (node.type === "worker" && Array.isArray(data.tasks)) {
      for (const task of data.tasks as Array<{ id?: string; name?: string }>) {
        if (task?.id) {
          addEndpoint({ id: task.id, name: task.name || task.id });
        }
      }
    }
    if (node.type === "webhook" && Array.isArray(data.events)) {
      for (const ev of data.events as Array<{ id?: string; name?: string }>) {
        if (ev?.id) {
          addEndpoint({ id: ev.id, name: ev.name || ev.id, method: "POST" });
        }
      }
    }
    if (node.type === "external" && (data.endpointPath || data.url)) {
      const extPath = typeof data.endpointPath === "string" ? data.endpointPath : undefined;
      const extUrl = typeof data.url === "string" ? data.url : undefined;
      addEndpoint({
        id: "__external_default__",
        name: extPath || extUrl || "Default Endpoint",
        method: typeof data.method === "string" ? data.method : "POST",
        path: extPath,
      });
    }

    const serverSection = (data.server || data.serverConfig) as
      | { port?: string | number }
      | undefined;
    const rawPort = data.port ?? serverSection?.port;
    const port = rawPort !== undefined && rawPort !== null && String(rawPort).trim() !== ""
      ? String(rawPort).trim()
      : undefined;
    const rawBaseUrl = typeof data.baseUrl === "string" && data.baseUrl.trim()
      ? data.baseUrl.trim()
      : typeof data.url === "string" && data.url.trim()
        ? data.url.trim()
        : undefined;

    targets.push({
      id: node.id,
      nodeId: node.id,
      label: (typeof data.label === "string" && data.label.trim()) || SERVER_TARGET_TYPE_LABELS[node.type],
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
  const data = (serverNode.data || {}) as unknown as Record<string, unknown>;

  if (serverNode.type === "external") {
    const directUrl = typeof data.url === "string" ? data.url.trim() : "";
    if (/^https?:\/\//i.test(directUrl)) return directUrl;
    const base = typeof data.baseUrl === "string" ? data.baseUrl.trim().replace(/\/+$/, "") : "";
    const path = typeof data.endpointPath === "string" ? data.endpointPath.trim() : "";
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
    (typeof data.baseUrl === "string" && data.baseUrl.trim()) ||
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

  const data = (serverNode.data || {}) as unknown as Record<string, unknown>;
  const targetOption = resolveServerTargets([serverNode])[0];
  const ep = options?.endpointId
    ? targetOption?.endpoints.find((e) => e.id === options.endpointId)
    : undefined;

  const baseRaw =
    (typeof data.baseUrl === "string" && data.baseUrl.trim()) ||
    (typeof data.url === "string" && data.url.trim()) ||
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
