import {
  EMAIL_PLUGIN_IN_HANDLE,
  getBrowserStorageKeyInHandle,
  getBrowserStorageKeyOutHandle,
  getEmailTemplateOutHandle,
  getEmailWebhookOutHandle,
  getPaymentsDiscountOutHandle,
  getPaymentsProductOutHandle,
  getPaymentsWebhookOutHandle,
  getSectionStateInHandle,
  getStateStoreFieldInHandle,
  getStateStoreFieldOutHandle,
  getWebAppZoneHandleId,
  getWebPageActionInHandle,
  getWebPageActionOutHandle,
  PAYMENTS_PLUGIN_IN_HANDLE,
  PAYMENTS_PLUGIN_OUT_HANDLE,
} from "@workspace/canvas";
import type {
  SerializedEndpoint,
  SerializedEvent,
  SerializedNodeData,
} from "./types";

export const SCHEMA_TOOL_NAMES = new Set([
  "upsert_database_and_entity",
  "upsert_redis_instance_and_schema",
  "add_schema_group",
  "add_single_schema",
  "add_schema_edge",
]);

export const ARCHITECTURE_TOOL_NAMES = new Set([
  "design_web_app_and_pages",
  "configure_auth",
  "upsert_web_app",
  "manage_web_app_zone",
  "upsert_web_page",
  "add_web_page_action",
  "remove_web_page_action",
  "rename_web_page_action",
  "upsert_web_page_section",
  "upsert_page_ref",
  "upsert_auth_node",
  "upsert_payments_node",
  "upsert_email_node",
  "upsert_state_store",
  "upsert_browser_storage",
  "upsert_custom_hook",
  "upsert_types_node",
  "upsert_service",
  "upsert_service_endpoint",
  "upsert_transformer",
  "upsert_db_ref",
  "upsert_redis_cache_ref",
  "upsert_vector_db_ref",
  "upsert_storage_and_op_ref",
  "upsert_kafka_and_events",
  "upsert_external_api",
  "upsert_langgraph_agent",
  "upsert_langgraph_studio_graph",
  "connect_graph_nodes",
]);

function formatAuthProviders(providers: SerializedNodeData["providers"]): string {
  if (!providers) return "";
  if (Array.isArray(providers)) {
    return providers
      .map((p) => p.name ?? p.id)
      .filter((v): v is string => Boolean(v))
      .join(", ");
  }
  const enabled: string[] = [];
  if (providers.emailPassword?.enabled) enabled.push("emailPassword");
  if (providers.magicLink) enabled.push("magicLink");
  if (providers.passkey) enabled.push("passkey");
  if (Array.isArray(providers.oauth)) {
    for (const oauth of providers.oauth) {
      if (oauth.enabled === false) continue;
      const name = oauth.provider ?? oauth.name ?? oauth.id;
      if (name) enabled.push(name);
    }
  }
  return enabled.join(", ");
}

function formatNodeDetailsForAI(
  node: { id: string; type: string; data?: SerializedNodeData },
  endpoints: SerializedEndpoint[],
  events: SerializedEvent[],
): string[] {
  const data = node.data ?? {};
  const lines: string[] = [];

  if (node.type === "webApp") {
    const zones = (data.zones ?? [])
      .map(
        (z) =>
          `${z.name ?? z.id}(handle="${z.handleId ?? getWebAppZoneHandleId(z.id ?? "public")}", ${z.accessType ?? "public"})`,
      )
      .join(", ");
    if (zones) lines.push(`  zones=[${zones}]`);
    if (data.authMode || data.authNodeId) {
      lines.push(`  authMode=${data.authMode ?? "none"}, authNodeId=${data.authNodeId ?? "none"}`);
    }
  } else if (node.type === "webPage") {
    lines.push(
      `  route=${data.compiledRoute ?? data.route ?? "/"}, zoneId=${data.zoneId ?? "none"}, isLayout=${Boolean(data.isLayout)}${data.layoutPageId ? `, layoutPageId=${data.layoutPageId}` : ""}; targetHandle="page-in"`,
    );
    if (data.sections?.length) {
      lines.push(
        `  sections=[${data.sections
          .map(
            (s) =>
              `${s.name ?? s.id}(states=[${(s.stateObjects ?? [])
                .map((st) => {
                  const typeTag = st.type ? `:${st.type}` : "";
                  const storeTag = st.storeName || st.storeId ? `, store=${st.storeName ?? st.storeId}` : "";
                  const customTag = st.customTypeId ? `, customTypeId="${st.customTypeId}"` : "";
                  return `${st.name ?? st.id}${typeTag}(in="${getSectionStateInHandle(s.id ?? "", st.id ?? "")}"${storeTag}${customTag})`;
                })
                .join(", ")}], actions=[${(s.actions ?? [])
                .map((a) => {
                  const evt = a.event ?? a.type;
                  return `${a.name ?? a.id}(out="${getWebPageActionOutHandle(a.id ?? "")}", in="${getWebPageActionInHandle(a.id ?? "", evt)}")`;
                })
                .join(", ")}])`,
          )
          .join("; ")}]`,
      );
    }
  } else if (node.type === "auth") {
    const providers = formatAuthProviders(data.providers);
    lines.push(
      `  handles=\`auth-out\`, \`${PAYMENTS_PLUGIN_IN_HANDLE}\`, \`${EMAIL_PLUGIN_IN_HANDLE}\`${providers ? `; providers=[${providers}]` : ""}`,
    );
  } else if (node.type === "payments") {
    const products = (data.plans ?? [])
      .map((p) => `${p.name ?? p.id}(out="${getPaymentsProductOutHandle(p.id ?? "")}")`)
      .join(", ");
    const discounts = ((data as { discounts?: Array<{ id: string; code: string; appliesToProducts?: string[] }> }).discounts ?? [])
      .map((d) => `${d.code}(out="${getPaymentsDiscountOutHandle(d.id)}", products=${d.appliesToProducts?.length ? `[${d.appliesToProducts.join(",")}]` : "all"})`)
      .join(", ");
    const webhookHandlers = ((data as { webhookHandlers?: Array<{ id: string; events: string[] }> }).webhookHandlers ?? [])
      .map((h) => `[${h.events.join(",")}](out="${getPaymentsWebhookOutHandle(h.id)}")`)
      .join(", ");
    lines.push(
      `  provider=${data.provider ?? "creem"}, handle=\`${PAYMENTS_PLUGIN_OUT_HANDLE}\`${products ? `, products=[${products}]` : ""}${discounts ? `, discounts=[${discounts}]` : ""}${webhookHandlers ? `, webhooks=[${webhookHandlers}]` : ""}`,
    );
  } else if (node.type === "email") {
    const templates = (data.templates ?? [])
      .map((t) => `${t.name ?? t.id}(out="${getEmailTemplateOutHandle(t.id ?? "")}")`)
      .join(", ");
    const webhookHandlers = ((data as { webhookHandlers?: Array<{ id: string; events: string[] }> }).webhookHandlers ?? [])
      .map((h) => `[${h.events.join(",")}](out="${getEmailWebhookOutHandle(h.id)}")`)
      .join(", ");
    lines.push(
      `  provider=${data.provider ?? "resend"}, handles=\`email-in\`, \`${PAYMENTS_PLUGIN_OUT_HANDLE}\`, \`email-received-out\`${templates ? `, templates=[${templates}]` : ""}${webhookHandlers ? `, webhooks=[${webhookHandlers}]` : ""}`,
    );
  } else if (node.type === "page_ref") {
    lines.push(`  targetPageId=${data.targetPageId ?? "none"}, targetHandle=\`page-ref-in\``);
  } else if (node.type === "state_store") {
    const fields = (data.fields ?? [])
      .map((f) => {
        const typeTag = f.type ? `:${f.type}` : "";
        const customTag = f.customTypeId ? `, customTypeId="${f.customTypeId}"` : "";
        return `${f.name}${typeTag}(in="${getStateStoreFieldInHandle(f.id ?? "")}", out="${getStateStoreFieldOutHandle(f.id ?? "")}"${customTag})`;
      })
      .join(", ");
    lines.push(`  store=${data.storeName ?? data.label ?? ""}, fields=[${fields}]`);
  } else if (node.type === "browser_storage") {
    const keys = (data.keys ?? [])
      .map(
        (k) =>
          `${k.name ?? k.key ?? k.id}(in="${getBrowserStorageKeyInHandle(k.id ?? "")}", out="${getBrowserStorageKeyOutHandle(k.id ?? "")}")`,
      )
      .join(", ");
    lines.push(`  engine=${data.storageEngine ?? data.storageType ?? "localStorage"}, keys=[${keys}], handle=\`storage-in\``);
  } else if (node.type === "hook") {
    const hooks = Array.isArray(data.reactHooks)
      ? data.reactHooks.map((h: { id?: string; name?: string; hookType?: string }) => `${h.name ?? h.id}:${h.hookType ?? "custom"}`).join(", ")
      : "";
    lines.push(`  scope=${data.scope ?? "zone"}, zoneId=${data.zoneId ?? ""}, reactHooks=[${hooks}]`);
  } else if (node.type === "service") {
    const nodeEps = endpoints.length > 0 ? endpoints : (data.endpoints ?? []);
    if (nodeEps.length > 0) {
      lines.push("  Endpoints:");
      for (const ep of nodeEps) {
        const dbIds = [...new Set([...(ep.databaseNodeIds ?? []), ...(ep.databaseNodeId ? [ep.databaseNodeId] : [])])];
        const db = dbIds.length > 0 ? ` databaseNodeIds=[${dbIds.join(", ")}]` : "";
        const epId = ep.id ?? "";
        lines.push(`    - ${ep.type ?? "endpoint"} ${ep.name ?? "unnamed"} id=${epId} sourceHandle="endpoint-out-${epId}" targetHandle="endpoint-in-${epId}"${db}`);
      }
    }
    if (events.length > 0) {
      lines.push(`  Events: ${events.map((ev) => `${ev.variant ?? "event"}:${ev.name ?? ev.id}`).join(", ")}`);
    }
  } else if (node.type === "db_ref") {
    lines.push(`  DB reference: tableRef=${data.tableRef ?? "unknown"} targetHandle="database-target"`);
  } else if (node.type === "redis-cache") {
    lines.push(`  schemaRef=${data.schemaRef ?? "unknown"} targetHandle="database-target"`);
  } else if (node.type === "vector_db_ref") {
    lines.push(`  collectionRef=${data.collectionRef ?? "unknown"} targetHandle="database-target"`);
  } else if (node.type === "storage") {
    lines.push(`  buckets=[${(data.buckets ?? []).map((b) => `${b.name}(out="buckets:out:${b.id}")`).join(", ")}]`);
  } else if (node.type === "storage_operation_ref") {
    lines.push(`  storageNodeId=${data.storageNodeId ?? ""}, bucket=${data.bucketName ?? ""}, targetHandle="storage-ref-header"`);
  } else if (node.type === "kafka") {
    lines.push(`  topics=[${(data.topics ?? []).map((t) => `${t.name}(in="topics:in:${t.id}", out="topics:out:${t.id}")`).join(", ")}]`);
  } else if (node.type === "types") {
    const formattedTypes = (data.types ?? [])
      .map((t) => {
        const tid = t.id ?? "";
        const sourceTag = tid.startsWith("type-entity-")
          ? "entity"
          : tid.startsWith("type-endpoint-")
            ? "endpoint"
            : "custom";
        const preview = t.enumValues?.length
          ? `enum[${t.enumValues.slice(0, 4).join("|")}]`
          : t.fields?.length
            ? `{${t.fields.slice(0, 4).map((f) => `${f.name}:${f.type ?? "string"}`).join(", ")}${t.fields.length > 4 ? ", ..." : ""}}`
            : t.kind ?? "interface";
        return `${t.name}(${sourceTag}: ${preview}, out="type-out-${tid}")`;
      })
      .join(", ");
    lines.push(`  types=[${formattedTypes}]`);
  } else if (node.type === "transformer" || node.type === "transformer_ref") {
    lines.push(`  fn=${data.functionName ?? data.label ?? ""}, handles=\`transformer-in\`, \`transformer-out\``);
  } else if (node.type === "langgraph") {
    lines.push(`  steps=[${(data.graphSteps ?? []).map((s) => s.name).join(", ")}], outputChannels=[${(data.outputChannels ?? []).map((c) => `${c.name}(out="channel-out-${c.id}")`).join(", ")}], sourceHandle="langgraph-out"`);
  }
  return lines;
}

/**
 * Serializes ArchitectureView + SchemaView nodes, normalized endpoints/events, and edges
 * into compact architectural context sent with each AI assistant turn.
 */
export function serializeBackendCanvasForAI(
  nodes: Array<{ id: string; type: string; data?: SerializedNodeData }>,
  edges: Array<{
    source: string;
    target: string;
    type?: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
  }>,
  options?: {
    endpoints?: SerializedEndpoint[];
    events?: SerializedEvent[];
  },
) {
  if (nodes.length === 0) return "Backend Canvas is empty.";

  const allEndpoints = options?.endpoints ?? [];
  const allEvents = options?.events ?? [];
  const lines: string[] = ["Backend Canvas Nodes:"];

  for (const node of nodes) {
    const data = node.data ?? {};
    lines.push(`- [${node.type}] id: ${node.id}, label: "${data.label ?? ""}"`);
    const nodeEps = allEndpoints.filter((ep) => ep.nodeId === node.id);
    const nodeEvs = allEvents.filter((ev) => ev.nodeId === node.id);
    lines.push(...formatNodeDetailsForAI(node, nodeEps, nodeEvs));
  }

  if (edges.length > 0) {
    lines.push("");
    lines.push("Connections (use these to avoid duplicates):");
    for (const edge of edges) {
      lines.push(`- ${edge.source} -> ${edge.target} [${edge.type ?? "connection"}] sourceHandle="${edge.sourceHandle ?? ""}" targetHandle="${edge.targetHandle ?? ""}"`);
    }
  }
  return `${lines.join("\n")}\n`;
}
