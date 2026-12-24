import type { BackendNode, SimulationTestCase } from "@/types/canvas";
import type { MentionPartItem } from "./types";

const NODE_TYPE_LABELS: Record<string, string> = {
  service: "Service",
  webPage: "WebPage",
  webApp: "WebApp",
  db_ref: "DB Ref",
  entity: "Entity",
  database: "Database",
  auth: "Auth",
  payments: "Payments",
  email: "Email",
  state_store: "State Store",
  browser_storage: "Browser Storage",
  types: "Types",
  transformer: "Transformer",
  transformer_ref: "Transformer Ref",
  hook: "Hooks",
  langgraph: "LangGraph",
  langgraph_step: "Graph Step",
  kafka: "Kafka",
  sqs: "SQS",
  pubsub: "PubSub",
  eventstream: "Event Stream",
  queue: "Queue",
  "redis-streams": "Redis Streams",
  "redis-pubsub": "Redis PubSub",
  "redis-cache": "Redis Cache",
  redis_instance: "Redis Instance",
  redis_schema: "Redis Schema",
  storage: "Storage",
  storage_operation_ref: "Storage Op Ref",
  storage_ref: "Storage Ref",
  bucket_ref: "Bucket Ref",
  storage_bucket_ref: "Bucket Ref",
  StorageBucketRefNode: "Bucket Ref",
  StorageOperationRefNode: "Storage Op Ref",
  vector_db_ref: "Vector DB Ref",
  external: "External API",
  api_gateway: "API Gateway",
  load_balancer: "Load Balancer",
  worker: "Worker",
  serverless: "Serverless",
  search_index: "Search Index",
  webhook: "Webhook",
  websocket: "WebSocket",
  llm: "LLM",
  mcp_server: "MCP Server",
  identity_provider: "Identity Provider",
  page_ref: "Page Ref",
  group: "Schema Group",
  webAppGroup: "WebApp Group",
};

export function getNodeTypeDisplayLabel(nodeType?: string): string {
  if (!nodeType) return "Node";
  return NODE_TYPE_LABELS[nodeType] ?? nodeType.replace(/[_-]+/g, " ");
}

/**
 * Formats an arbitrary node label or section/part name into a contiguous,
 * colon-free and whitespace-free mention segment suitable for `@node:part:subpart`.
 */
export function formatMentionSegment(raw: string, fallback = "item"): string {
  const cleaned = (raw ?? "")
    .trim()
    .replace(/@+/g, "")
    .replace(/:/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || fallback;
}

export function normalizeForMatch(value: string): string {
  return value.toLowerCase().replace(/[\s_-]+/g, "");
}

export function scoreMatch(
  query: string,
  candidates: Array<string | undefined>,
): number {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return 1;
  const compactQuery = normalizeForMatch(trimmed);

  let bestScore = 0;
  for (let i = 0; i < candidates.length; i++) {
    const rawCandidate = candidates[i];
    if (!rawCandidate) continue;
    const lower = rawCandidate.toLowerCase();
    const compactCandidate = normalizeForMatch(lower);
    const weight = i === 0 ? 10 : i === 1 ? 8 : 4;

    if (lower === trimmed || compactCandidate === compactQuery) {
      bestScore = Math.max(bestScore, 100 + weight);
    } else if (
      lower.startsWith(trimmed) ||
      compactCandidate.startsWith(compactQuery)
    ) {
      bestScore = Math.max(bestScore, 70 + weight);
    } else if (
      lower.includes(`-${trimmed}`) ||
      lower.includes(` ${trimmed}`) ||
      lower.includes(`/${trimmed}`)
    ) {
      bestScore = Math.max(bestScore, 50 + weight);
    } else if (
      lower.includes(trimmed) ||
      compactCandidate.includes(compactQuery)
    ) {
      bestScore = Math.max(bestScore, 30 + weight);
    }
  }
  return bestScore;
}

export function assignUniquePartSlugs(
  parts: MentionPartItem[],
): MentionPartItem[] {
  const counts = new Map<string, number>();
  for (const part of parts) {
    const base = formatMentionSegment(
      part.slug || part.label,
      "part",
    ).toLowerCase();
    counts.set(base, (counts.get(base) ?? 0) + 1);
  }

  const used = new Set<string>();
  return parts.map((part, idx) => {
    const rawBase = formatMentionSegment(part.slug || part.label, "part");
    const lowerBase = rawBase.toLowerCase();
    let candidate = rawBase;

    if ((counts.get(lowerBase) ?? 0) > 1 || used.has(lowerBase)) {
      const disambiguator = part.kind
        ? formatMentionSegment(part.kind, String(idx + 1))
        : String(idx + 1);
      candidate = `${rawBase}-${disambiguator}`;
      let counter = 2;
      while (used.has(candidate.toLowerCase())) {
        candidate = `${rawBase}-${counter}`;
        counter += 1;
      }
    }

    used.add(candidate.toLowerCase());
    return {
      ...part,
      slug: candidate,
      children: part.children
        ? assignUniquePartSlugs(part.children)
        : undefined,
    };
  });
}

export function makePart(
  id: string,
  label: string,
  kind: string,
  options?: {
    slug?: string;
    detail?: string;
    meta?: Record<string, string>;
    children?: MentionPartItem[];
  },
): MentionPartItem {
  const children =
    options?.children && options.children.length > 0
      ? options.children
      : undefined;
  return {
    id,
    slug: formatMentionSegment(options?.slug ?? label, kind),
    label,
    kind,
    ...(options?.detail ? { detail: options.detail } : {}),
    ...(options?.meta ? { meta: options.meta } : {}),
    ...(children ? { children } : {}),
  };
}

export function getPrimaryNodeLabel(node: BackendNode): string {
  const data = node.data;
  const candidates = [
    data?.label,
    data?.tableName,
    data?.storeName,
    data?.storageName,
    data?.functionName,
    data?.route,
    node.type,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length > 0) {
      return c.trim();
    }
  }
  return getNodeTypeDisplayLabel(node.type);
}

export function buildSchemaFieldParts(
  prefixId: string,
  fields:
    | Array<{ id?: string; name?: string; type?: string; required?: boolean }>
    | undefined,
): MentionPartItem[] {
  if (!fields || fields.length === 0) return [];
  return fields.map((f, idx) =>
    makePart(
      `${prefixId}-field-${f.id ?? idx}`,
      f.name || `field_${idx + 1}`,
      "field",
      {
        detail: `${f.type ?? "any"}${f.required ? " · required" : ""}`,
      },
    ),
  );
}

export function formatCount(
  count: number,
  singular: string,
  plural = `${singular}s`,
): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function buildEnvVarsPart(
  nodeId: string,
  envVars: Array<{ id?: string; name: string; description?: string }> | undefined,
  emptyDetail = "default",
): MentionPartItem {
  return makePart(`${nodeId}-env-vars`, "Env Vars", "section", {
    detail: envVars?.length ? formatCount(envVars.length, "var") : emptyDetail,
    children: (envVars ?? []).map((env, idx) =>
      makePart(env.id || `${nodeId}-env-${idx}`, env.name, "env", {
        detail: env.description,
      }),
    ),
  });
}

export function buildSimulationTestCasesPart({
  prefixId,
  cases,
  meta,
  includeWhenEmpty = false,
}: {
  prefixId: string;
  cases: SimulationTestCase[];
  meta?: Record<string, string>;
  includeWhenEmpty?: boolean;
}): MentionPartItem | null {
  if (!includeWhenEmpty && cases.length === 0) return null;

  const seen = new Set<string>();
  const uniqueCases = cases.filter((tc) => {
    if (!tc?.id || seen.has(tc.id)) return false;
    seen.add(tc.id);
    return true;
  });

  return makePart(`${prefixId}-test-cases`, "Test Cases", "section", {
    detail:
      uniqueCases.length > 0
        ? formatCount(uniqueCases.length, "case")
        : "empty",
    ...(meta ? { meta } : {}),
    children: uniqueCases.map((tc, idx) => {
      const statusLabel =
        typeof tc.expectedStatus === "number"
          ? `HTTP ${tc.expectedStatus}`
          : undefined;
      const categoryLabel =
        tc.category ?? (tc.isAutoGenerated ? "auto" : "manual");
      return makePart(
        tc.id || `${prefixId}-tc-${idx}`,
        tc.name || `Test Case ${idx + 1}`,
        "test_case",
        {
          detail: statusLabel ? `${statusLabel} · ${categoryLabel}` : categoryLabel,
          meta: {
            ...(meta ?? {}),
            testCaseId: tc.id,
          },
        },
      );
    }),
  });
}

export function buildNumberedStepParts(
  prefixId: string,
  steps:
    | Array<{ id?: string; label?: string; name?: string; type?: string }>
    | undefined,
  options?: {
    kind?: string;
    meta?: Record<string, string>;
  },
): MentionPartItem[] {
  const partKind = options?.kind ?? "step";
  return (steps ?? []).map((step, idx) => {
    const labelText = step.label || step.name || step.type || `Step ${idx + 1}`;
    const stepId = step.id || `${prefixId}-step-${idx}`;
    return makePart(
      stepId,
      `${idx + 1}. ${labelText}`,
      partKind,
      {
        slug: `${idx + 1}-${labelText}`,
        detail: step.type ?? "step",
        ...(options?.meta || step.id
          ? {
              meta: {
                ...(options?.meta ?? {}),
                ...(step.id ? { stepId: step.id } : {}),
              },
            }
          : {}),
      },
    );
  });
}

export interface WebSocketListenerLike {
  id?: string;
  rooms?: string[];
  payloadSchema?: {
    fields?: Array<{ id?: string; name?: string; type?: string; required?: boolean }>;
  };
  ackSchema?: {
    fields?: Array<{ id?: string; name?: string; type?: string; required?: boolean }>;
  };
  pipelineSteps?: Array<{ id?: string; label?: string; name?: string; type?: string }>;
}

export function buildWebSocketListenerSubParts(
  prefixId: string,
  listener: WebSocketListenerLike | undefined,
): MentionPartItem[] {
  if (!listener) return [];
  const children: MentionPartItem[] = [];
  const steps = listener.pipelineSteps ?? [];
  if (steps.length > 0) {
    children.push(
      makePart(`${prefixId}-steps`, "Pipeline Steps", "section", {
        detail: formatCount(steps.length, "step"),
        children: buildNumberedStepParts(`${prefixId}-ps`, steps),
      }),
    );
  }
  const payloadFields = listener.payloadSchema?.fields ?? [];
  if (payloadFields.length > 0) {
    children.push(
      makePart(`${prefixId}-payload`, "Payload", "section", {
        detail: formatCount(payloadFields.length, "field"),
        children: buildSchemaFieldParts(`${prefixId}-pf`, payloadFields),
      }),
    );
  }
  const ackFields = listener.ackSchema?.fields ?? [];
  if (ackFields.length > 0) {
    children.push(
      makePart(`${prefixId}-ack`, "Ack Schema", "section", {
        detail: formatCount(ackFields.length, "field"),
        children: buildSchemaFieldParts(`${prefixId}-af`, ackFields),
      }),
    );
  }
  const rooms = listener.rooms ?? [];
  if (rooms.length > 0) {
    children.push(
      makePart(`${prefixId}-rooms`, "Rooms", "section", {
        detail: formatCount(rooms.length, "room"),
        children: rooms.map((room, rIdx) =>
          makePart(`${prefixId}-room-${rIdx}`, room, "ws_room"),
        ),
      }),
    );
  }
  return children;
}
