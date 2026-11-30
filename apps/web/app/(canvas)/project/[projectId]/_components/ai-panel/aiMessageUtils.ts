export type MessageSegment =
  | { kind: "text"; content: string }
  | { kind: "tools"; items: ToolActivityItem[] };

export type ToolCategory =
  | "gateway"
  | "auth"
  | "state"
  | "service"
  | "data"
  | "messaging"
  | "agent"
  | "wire"
  | "inspect";

export interface ToolActivityItem {
  name: string;
  summary: string;
  category: ToolCategory;
}

const TOOL_LINE_REGEX = /^\*🔧 Tool used: `([^`]+)`\*(.*)$/;

function classifyToolCategory(toolName: string): ToolCategory {
  if (
    toolName === "upsert_web_app" ||
    toolName === "manage_web_app_zone" ||
    toolName === "upsert_web_page" ||
    toolName === "upsert_web_page_section" ||
    toolName === "upsert_page_ref"
  ) {
    return "gateway";
  }
  if (
    toolName === "upsert_auth_node" ||
    toolName === "upsert_payments_node" ||
    toolName === "upsert_email_node"
  ) {
    return "auth";
  }
  if (
    toolName === "upsert_state_store" ||
    toolName === "upsert_browser_storage" ||
    toolName === "upsert_custom_hook" ||
    toolName === "upsert_types_node"
  ) {
    return "state";
  }
  if (
    toolName === "upsert_service" ||
    toolName === "upsert_service_endpoint" ||
    toolName === "upsert_transformer" ||
    toolName === "upsert_external_api"
  ) {
    return "service";
  }
  if (
    toolName === "upsert_database_and_entity" ||
    toolName === "upsert_redis_instance_and_schema" ||
    toolName === "upsert_db_ref" ||
    toolName === "upsert_redis_cache_ref" ||
    toolName === "upsert_vector_db_ref" ||
    toolName === "upsert_storage_and_op_ref"
  ) {
    return "data";
  }
  if (toolName === "upsert_kafka_and_events") {
    return "messaging";
  }
  if (toolName === "upsert_langgraph_agent") {
    return "agent";
  }
  if (
    toolName === "connect_graph_nodes" ||
    toolName === "delete_graph_edge" ||
    toolName === "patch_node_data" ||
    toolName === "remove_graph_element"
  ) {
    return "wire";
  }
  return "inspect";
}

function cleanToolSummary(toolName: string, rawSuffix: string): string {
  const cleaned = rawSuffix.replace(/^[\s:—-]+/, "").trim();
  if (cleaned) return cleaned;
  return toolName.replace(/_/g, " ");
}

/**
 * Splits persisted or streaming assistant message markdown into clean text prose blocks
 * and grouped tool-activity sequences so tool logs render in compact collapsible steps.
 */
export function parseAssistantMessageSegments(content: string): MessageSegment[] {
  if (!content) return [];
  const lines = content.split("\n");
  const segments: MessageSegment[] = [];
  let textBuffer: string[] = [];
  let toolBuffer: ToolActivityItem[] = [];

  const flushText = () => {
    const joined = textBuffer.join("\n").trim();
    if (joined) {
      segments.push({ kind: "text", content: joined });
    }
    textBuffer = [];
  };

  const flushTools = () => {
    if (toolBuffer.length > 0) {
      segments.push({ kind: "tools", items: toolBuffer });
      toolBuffer = [];
    }
  };

  for (const line of lines) {
    const match = line.trim().match(TOOL_LINE_REGEX);
    if (match) {
      flushText();
      const toolName = match[1] ?? "canvas_tool";
      const rawSuffix = match[2] ?? "";
      toolBuffer.push({
        name: toolName,
        summary: cleanToolSummary(toolName, rawSuffix),
        category: classifyToolCategory(toolName),
      });
    } else {
      flushTools();
      textBuffer.push(line);
    }
  }

  flushTools();
  flushText();
  return segments;
}

/**
 * Detects whether an assistant message is explicitly asking the user to approve
 * or confirm a proposed architecture plan or build stage.
 */
export function isPlanApprovalPrompt(content: string): boolean {
  const normalized = content.toLowerCase();
  return (
    normalized.includes("approve") ||
    normalized.includes("proceed to stage") ||
    normalized.includes("confirm before proceeding") ||
    normalized.includes("let me know if you'd like any changes") ||
    normalized.includes("ready for me to build")
  );
}
