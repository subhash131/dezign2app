export interface ToolCallLogArgs {
  label?: string;
  type?: string;
  source?: string;
  target?: string;
  sourceNodeId?: string;
  targetNodeId?: string;
  sourceHandle?: string;
  targetHandle?: string;
  storeName?: string;
  route?: string;
  method?: string;
  name?: string;
  actionName?: string;
  buttonLabel?: string;
  edgeId?: string;
  nodeId?: string;
  endpointId?: string;
  toolId?: string;
  toolName?: string;
  functionName?: string;
  databaseNodeId?: string;
  databaseLabel?: string;
  dbEngine?: string;
  entities?: Array<{ label?: string; tableName?: string }>;
  instanceLabel?: string;
  schemaLabel?: string;
  appName?: string;
  pages?: Array<{ route?: string; label?: string }>;
  zoneId?: string;
  hookId?: string;
  hookName?: string;
  storageName?: string;
  storageEngine?: string;
  storageProvider?: string;
  entityNodeId?: string;
  tableName?: string;
  operation?: string | { name?: string };
  operations?: Array<{ name?: string }>;
  redisSchemaNodeId?: string;
  collectionEntityId?: string;
  targetPageId?: string;
  action?: string;
  actionId?: string;
  newActionName?: string;
  componentId?: string;
  componentName?: string;
  componentType?: string;
  webPageNodeId?: string;
  webAppNodeId?: string;
  mode?: string;
  parentFrameId?: string;
  zone?: string;
  topics?: Array<{ name?: string }>;
  intent?: string;
  nodeIds?: string[];
  endpointRefs?: Array<{ nodeId?: string; endpointId?: string }>;
  eventRefs?: Array<{ nodeId?: string; eventId?: string }>;
  testCaseIds?: string[];
  identityProviderRefs?: Array<{ nodeId?: string; providerId?: string }>;
  startNodeId?: string;
  search?: string;
  types?: string[];
  endpointIds?: string[];
}

const LEADING_INSPECT_VERB_RE =
  /^(?:inspect(?:ing)?|analyze|analyzing|check(?:ing)?|fetch(?:ing)?|look\s+up|view(?:ing)?)\s+/i;

function resolveNodeLabel(
  nodeId: string | undefined,
  nodeLabelLookup?: ReadonlyMap<string, string>,
): string {
  if (!nodeId) return "";
  const resolved = nodeLabelLookup?.get(nodeId)?.trim();
  return resolved || nodeId;
}

function formatInspectGraphLog(
  safeArgs: ToolCallLogArgs,
  nodeLabelLookup?: ReadonlyMap<string, string>,
): string {
  const targets: string[] = [];
  const seen = new Set<string>();
  const pushTarget = (value: string) => {
    const clean = value.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    targets.push(clean);
  };

  if (Array.isArray(safeArgs.nodeIds)) {
    for (const id of safeArgs.nodeIds) {
      if (typeof id === "string" && id.trim()) {
        pushTarget(resolveNodeLabel(id.trim(), nodeLabelLookup));
      }
    }
  }
  if (Array.isArray(safeArgs.endpointRefs)) {
    for (const ref of safeArgs.endpointRefs) {
      if (ref?.nodeId && ref?.endpointId) {
        pushTarget(`${resolveNodeLabel(ref.nodeId, nodeLabelLookup)}:${ref.endpointId}`);
      }
    }
  }
  if (Array.isArray(safeArgs.eventRefs)) {
    for (const ref of safeArgs.eventRefs) {
      if (ref?.nodeId && ref?.eventId) {
        pushTarget(`${resolveNodeLabel(ref.nodeId, nodeLabelLookup)}:${ref.eventId}`);
      }
    }
  }
  if (Array.isArray(safeArgs.identityProviderRefs)) {
    for (const ref of safeArgs.identityProviderRefs) {
      if (ref?.nodeId && ref?.providerId) {
        pushTarget(`${resolveNodeLabel(ref.nodeId, nodeLabelLookup)}:${ref.providerId}`);
      }
    }
  }
  if (Array.isArray(safeArgs.testCaseIds)) {
    for (const id of safeArgs.testCaseIds) {
      if (typeof id === "string" && id.trim()) {
        pushTarget(`test:${id.trim()}`);
      }
    }
  }

  if (targets.length > 0) {
    const shown = targets.slice(0, 3);
    const remaining = targets.length - shown.length;
    return `Inspecting ${shown.join(", ")}${remaining > 0 ? ` (+${remaining} more)` : ""}`;
  }

  if (typeof safeArgs.intent === "string" && safeArgs.intent.trim()) {
    const cleaned = safeArgs.intent.trim().replace(LEADING_INSPECT_VERB_RE, "").trim();
    const subject = cleaned || safeArgs.intent.trim();
    return `Inspecting ${subject.length > 72 ? `${subject.slice(0, 72)}…` : subject}`;
  }

  return "Inspecting live canvas architecture";
}

export function formatToolCallLog(
  toolName: string,
  args: ToolCallLogArgs | undefined,
  nodeLabelLookup?: ReadonlyMap<string, string>,
): string {
  const safeArgs = args ?? {};
  switch (toolName) {
    case "inspect_canvas_graph":
      return formatInspectGraphLog(safeArgs, nodeLabelLookup);
    case "query_canvas_nodes": {
      const filters = [
        Array.isArray(safeArgs.types) && safeArgs.types.length > 0
          ? safeArgs.types.join(",")
          : "",
        safeArgs.search ? `"${safeArgs.search}"` : "",
        safeArgs.route ? `route:${safeArgs.route}` : "",
        safeArgs.zoneId ? `zone:${safeArgs.zoneId}` : "",
      ]
        .filter(Boolean)
        .join(" ");
      return filters ? `Querying canvas (${filters})` : "Querying canvas nodes";
    }
    case "get_node_details": {
      const ids = Array.isArray(safeArgs.nodeIds)
        ? safeArgs.nodeIds.map((id) => resolveNodeLabel(id, nodeLabelLookup)).filter(Boolean)
        : [];
      const epCount = Array.isArray(safeArgs.endpointIds) ? safeArgs.endpointIds.length : 0;
      if (ids.length > 0) {
        return `Inspecting details: ${ids.slice(0, 3).join(", ")}${ids.length > 3 ? ` (+${ids.length - 3} more)` : ""}`;
      }
      return epCount > 0 ? `Inspecting ${epCount} endpoint(s)` : "Inspecting node details";
    }
    case "traverse_canvas_graph": {
      const start = safeArgs.startNodeId
        ? resolveNodeLabel(safeArgs.startNodeId, nodeLabelLookup)
        : "node";
      return `Traversing graph from ${start}`;
    }
    case "get_webpage_sections":
    case "get_webpage_hooks":
    case "get_webpage_actions":
    case "get_webpage_components":
    case "get_webpage_realtime": {
      const pageLabel = safeArgs.webPageNodeId
        ? resolveNodeLabel(safeArgs.webPageNodeId, nodeLabelLookup)
        : "page";
      const sliceName = toolName.replace("get_webpage_", "");
      return `Inspecting ${sliceName}: ${pageLabel}`;
    }
    case "upsert_database_and_entity": {
      const entityNames = Array.isArray(safeArgs.entities)
        ? safeArgs.entities
            .map((e) => e?.label || e?.tableName)
            .filter((v): v is string => Boolean(v))
        : [];
      const dbTarget =
        safeArgs.databaseLabel ||
        safeArgs.label ||
        safeArgs.name ||
        (safeArgs.dbEngine ? safeArgs.dbEngine.toUpperCase() : "") ||
        safeArgs.databaseNodeId ||
        "";
      if (dbTarget && entityNames.length > 0) {
        return `Schema DB/Entity: ${dbTarget} (${entityNames.join(", ")})`;
      }
      if (entityNames.length > 0) {
        return `Schema DB/Entity: ${entityNames.join(", ")}`;
      }
      return `Schema DB/Entity: ${dbTarget || "Database"}`;
    }
    case "upsert_entity_db_operation": {
      const opName =
        (typeof safeArgs.operation === "object" ? safeArgs.operation?.name : undefined) ||
        (Array.isArray(safeArgs.operations)
          ? safeArgs.operations.map((o) => o?.name).filter(Boolean).join(", ")
          : "");
      const target = safeArgs.tableName || safeArgs.entityNodeId || "Entity";
      return opName ? `DB Operation: ${target}.${opName}` : `DB Operation: ${target}`;
    }
    case "upsert_redis_instance_and_schema": {
      const target = safeArgs.schemaLabel || safeArgs.instanceLabel || safeArgs.label || "Redis";
      return `Schema Redis: ${target}`;
    }
    case "design_web_app_and_pages": {
      const appName = safeArgs.appName || safeArgs.label || "WebApp";
      const pageCount = Array.isArray(safeArgs.pages) ? safeArgs.pages.length : 0;
      return pageCount > 0
        ? `WebApp & Pages: ${appName} (${pageCount} ${pageCount === 1 ? "page" : "pages"})`
        : `WebApp & Pages: ${appName}`;
    }
    case "upsert_web_app":
      return `WebApp: ${safeArgs.label || safeArgs.nodeId || "WebApp"}`;
    case "manage_web_app_zone":
      return `WebApp Zone: ${safeArgs.name || safeArgs.zoneId || safeArgs.label || "Zone"}`;
    case "upsert_web_page":
      return `WebPage: ${safeArgs.label || "Page"}${safeArgs.route ? ` (${safeArgs.route})` : ""}`;
    case "configure_web_page_realtime_and_cleanup":
      return `Page Realtime & Cleanup: ${safeArgs.webPageNodeId || "Page"}`;
    case "add_web_page_action":
      return `Page Action: ${safeArgs.buttonLabel || safeArgs.actionName || safeArgs.name || "Action"}`;
    case "remove_web_page_action":
      return `Remove Page Action: ${safeArgs.actionName || safeArgs.actionId || "Action"}`;
    case "remove_web_page_component":
      return `Remove UI Component: ${safeArgs.componentName || safeArgs.componentId || safeArgs.componentType || "Component"}`;
    case "rename_web_page_action": {
      const from = safeArgs.actionName || safeArgs.actionId || "Action";
      const to = safeArgs.newActionName || safeArgs.name || "";
      return to ? `Rename Page Action: ${from} → ${to}` : `Rename Page Action: ${from}`;
    }
    case "upsert_web_page_hook":
      return `Page Hook: ${safeArgs.name || safeArgs.hookName || "Hook"}`;
    case "remove_web_page_hook":
      return `Remove Page Hook: ${safeArgs.hookName || safeArgs.hookId || "Hook"}`;
    case "upsert_web_page_section":
      return `Page Section: ${safeArgs.name || safeArgs.label || "Section"}`;
    case "inspect_studio_tree":
      return `Inspect Studio: ${safeArgs.webPageNodeId || safeArgs.route || safeArgs.webAppNodeId || "Page"}`;
    case "upsert_studio_tree":
      return `Studio Tree: ${safeArgs.webPageNodeId || safeArgs.route || "Page"} (${safeArgs.mode || "replace_root"})`;
    case "mutate_studio_node": {
      const opLabel =
        typeof safeArgs.operation === "string"
          ? safeArgs.operation
          : safeArgs.operation?.name || "mutate";
      return `Studio ${opLabel}: ${safeArgs.targetNodeId || safeArgs.parentFrameId || "node"}`;
    }
    case "upsert_studio_theme_and_components":
      return `Studio Theme/Components: ${safeArgs.webAppNodeId || "WebApp"}`;
    case "configure_auth":
    case "upsert_auth_node":
      return `Auth Server: ${safeArgs.label || "BetterAuth"}`;
    case "upsert_payments_node":
      return `Payments Plugin: ${safeArgs.label || "Creem"}`;
    case "upsert_email_node":
      return `Email & Mailbox: ${safeArgs.label || "Resend"}`;
    case "upsert_state_store":
      return `State Store: ${safeArgs.storeName || safeArgs.label || "State Store"}`;
    case "upsert_browser_storage":
      return `Browser Storage: ${safeArgs.label || safeArgs.storageName || safeArgs.storageEngine || "Browser Storage"}`;
    case "upsert_custom_hook":
      return `Hook: ${safeArgs.label || safeArgs.hookName || safeArgs.name || "Hook"}`;
    case "upsert_page_ref":
      return `Page Ref: ${safeArgs.label || safeArgs.targetPageId || "Page Ref"}`;
    case "upsert_service":
      return `Service: ${safeArgs.label || safeArgs.nodeId || "Service"}`;
    case "upsert_service_endpoint": {
      const endpointLabel =
        [safeArgs.method, safeArgs.route].filter(Boolean).join(" ") ||
        safeArgs.name ||
        safeArgs.endpointId ||
        (safeArgs.intent ? safeArgs.intent.slice(0, 60) : "") ||
        "Endpoint";
      return `Endpoint: ${endpointLabel}`;
    }
    case "upsert_endpoint_pipeline_steps": {
      const endpointLabel =
        [safeArgs.method, safeArgs.route].filter(Boolean).join(" ") ||
        safeArgs.endpointId ||
        "Endpoint";
      return `Pipeline Steps: ${endpointLabel}`;
    }
    case "upsert_langgraph_invoke_step": {
      const endpointLabel =
        [safeArgs.method, safeArgs.route].filter(Boolean).join(" ") ||
        safeArgs.endpointId ||
        "Endpoint";
      const mode = safeArgs.action === "history" ? "history" : "invoke";
      return `LangGraph Step (${mode}): ${endpointLabel}`;
    }
    case "upsert_transformer":
      return `Transformer: ${safeArgs.functionName || safeArgs.label || "Transformer"}`;
    case "upsert_types_node":
      return `Types: ${safeArgs.label || safeArgs.nodeId || "Shared Types"}`;
    case "upsert_db_ref":
      return `DB Table Ref: ${safeArgs.label || safeArgs.entityNodeId || "Table Ref"}`;
    case "upsert_redis_cache_ref":
      return `Redis Cache Ref: ${safeArgs.label || safeArgs.redisSchemaNodeId || "Redis Cache"}`;
    case "upsert_vector_db_ref":
      return `Vector DB Ref: ${safeArgs.label || safeArgs.collectionEntityId || "Vector DB"}`;
    case "upsert_storage_and_op_ref":
      return `Object Storage: ${safeArgs.label || safeArgs.storageProvider || "Storage"}`;
    case "upsert_kafka_and_events": {
      const topicNames = Array.isArray(safeArgs.topics)
        ? safeArgs.topics.map((t) => t?.name).filter((v): v is string => Boolean(v)).join(", ")
        : "";
      return `Kafka / Events: ${safeArgs.label || topicNames || "Kafka"}`;
    }
    case "upsert_external_api":
      return `External API: ${safeArgs.label || safeArgs.functionName || "External API"}`;
    case "upsert_langgraph_agent":
      return `LangGraph Agent: ${safeArgs.label || "Agent"}`;
    case "upsert_langgraph_studio_graph":
      return `LangGraph Studio: ${safeArgs.nodeId || "Graph"}`;
    case "upsert_langgraph_tool_pipeline_steps":
      return `LangGraph Tool Steps: ${safeArgs.toolName || safeArgs.toolId || "Tool"}`;
    case "connect_graph_nodes": {
      const src = safeArgs.sourceNodeId || safeArgs.source || "";
      const tgt = safeArgs.targetNodeId || safeArgs.target || "";
      const srcHandle = safeArgs.sourceHandle || "";
      const tgtHandle = safeArgs.targetHandle || "";
      if (src && tgt) {
        const srcPart = srcHandle ? `${src} : ${srcHandle}` : src;
        const tgtPart = tgtHandle ? `${tgtHandle} : ${tgt}` : tgt;
        return `Wiring ${srcPart} -> ${tgtPart}`;
      }
      return safeArgs.intent ? `Wiring: ${safeArgs.intent.slice(0, 60)}` : "Wiring nodes";
    }
    case "delete_graph_edge":
      return safeArgs.edgeId ? `Removing edge ${safeArgs.edgeId}` : "Removing edge";
    case "patch_node_data": {
      const target = safeArgs.nodeId
        ? resolveNodeLabel(safeArgs.nodeId, nodeLabelLookup)
        : "";
      return target ? `Patching node ${target}` : "Patching node";
    }
    case "remove_graph_element": {
      const target = safeArgs.nodeId || safeArgs.edgeId;
      return target ? `Removing element ${target}` : "Removing element";
    }
    case "addNode":
      return `Adding node [${safeArgs.type || ""}] ${safeArgs.label || ""}`.trim();
    case "addEdge": {
      const src = safeArgs.source || "";
      const tgt = safeArgs.target || "";
      return src && tgt ? `Connecting ${src} -> ${tgt}` : "Connecting nodes";
    }
    default: {
      if (toolName === "connect_web_page_to_zone") {
        const page = safeArgs.webPageNodeId || "page";
        const zone = safeArgs.zone || "zone";
        return `Zone Wire: ${zone} -> ${page}`;
      }
      if (toolName.startsWith("connect_") && toolName.endsWith("_edge")) {
        const src = safeArgs.sourceNodeId || safeArgs.source || "";
        const tgt = safeArgs.targetNodeId || safeArgs.target || "";
        const srcHandle = safeArgs.sourceHandle || "";
        const tgtHandle = safeArgs.targetHandle || "";
        if (src && tgt) {
          const srcPart = srcHandle ? `${src} : ${srcHandle}` : src;
          const tgtPart = tgtHandle ? `${tgtHandle} : ${tgt}` : tgt;
          return `${toolName}: ${srcPart} -> ${tgtPart}`;
        }
      }
      return safeArgs.intent ? `${toolName}: ${safeArgs.intent.slice(0, 60)}` : `${toolName}`;
    }
  }
}

function extractSchemaDetailsFromRaw(raw: string): string {
  const lines = raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const prettyLines = lines.filter((l) => l.startsWith("✖") || l.startsWith("→")).slice(0, 6);
  if (prettyLines.length > 0) {
    return prettyLines.join(" ");
  }

  const detailsMatch = raw.match(
    /Details:\s*([\s\S]*?)(?:\n\s*Please fix your mistakes\.|\n\s*Fix the exact validation issue|$)/i,
  );
  const detailsBody = detailsMatch?.[1]?.trim();
  if (!detailsBody) return "";

  if (detailsBody.startsWith("[")) {
    try {
      const parsedIssues = JSON.parse(detailsBody) as unknown;
      if (Array.isArray(parsedIssues)) {
        const formatted = parsedIssues
          .slice(0, 3)
          .map((item) => {
            if (!item || typeof item !== "object") return "";
            const rec = item as { message?: unknown; path?: unknown };
            const msg = typeof rec.message === "string" ? rec.message.trim() : "";
            const path = Array.isArray(rec.path)
              ? rec.path.map((p) => String(p)).join(".")
              : "";
            if (!msg && !path) return "";
            return path ? `✖ ${msg || "Invalid value"} → at ${path}` : `✖ ${msg}`;
          })
          .filter(Boolean);
        if (formatted.length > 0) {
          return formatted.join(" ");
        }
      }
    } catch {
      // Fall through to plain-text Details normalization
    }
  }

  return detailsBody.replace(/\s+/g, " ").trim();
}

/**
 * Summarizes a tool error payload (JSON `{ ok: false }`, LangChain Zod schema validation
 * errors, or plain-text errors) into a single concise line preserving field-level details.
 */
export function formatToolErrorSummary(
  raw: string,
  options?: { stripErrorPrefix?: boolean; maxLength?: number },
): string {
  const maxLength = options?.maxLength ?? 420;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const jsonMsg =
        typeof parsed.message === "string" && parsed.message.trim()
          ? parsed.message.trim()
          : typeof parsed.error === "string" && parsed.error.trim()
            ? parsed.error.trim()
            : "";
      if (jsonMsg) {
        return jsonMsg.replace(/\s+/g, " ").trim().slice(0, maxLength);
      }
    }
  } catch {
    // Non-JSON tool output
  }

  const lines = raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const rawFirstLine = lines[0] ?? "";
  const firstLine = options?.stripErrorPrefix
    ? rawFirstLine.replace(/^Error:\s*/i, "")
    : rawFirstLine;

  const schemaDetails = raw.includes("Received tool input did not match expected schema")
    ? extractSchemaDetailsFromRaw(raw)
    : "";
  const combined = schemaDetails && firstLine ? `${firstLine} (${schemaDetails})` : firstLine;

  return combined.replace(/\s+/g, " ").trim().slice(0, maxLength);
}
