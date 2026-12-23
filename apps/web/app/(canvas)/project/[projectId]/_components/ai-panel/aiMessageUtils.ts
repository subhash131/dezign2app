import type { AgentTraceStep, DirectEditPlanStep } from "@workspace/types";

export type MessageSegment =
  | { kind: "text"; content: string }
  | { kind: "tools"; items: ToolActivityItem[] }
  | { kind: "plan"; steps: DirectEditPlanStep[] }
  | { kind: "trace"; steps: AgentTraceStep[] };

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

export type ToolExecutionStatus = "running" | "success" | "error";

export interface ToolActivityDetail {
  args?: Record<string, unknown>;
  output?: unknown;
}

export interface ToolActivityItem {
  name: string;
  summary: string;
  category: ToolCategory;
  status?: ToolExecutionStatus;
  error?: string;
  args?: Record<string, unknown>;
  output?: unknown;
}

const TOOL_LINE_REGEX = /^\*(🔧 Tool used|⏳ Tool running|❌ Tool failed): `([^`]+)`\*(.*)$/;
const TOOL_DETAIL_REGEX = /<!--\s*TOOL_DETAIL:([\s\S]*?)\s*-->/;
const PLAN_STEPS_REGEX = /^<!--\s*PLAN_STEPS:([\s\S]*?)\s*-->$/;
const AGENT_TRACE_REGEX = /^<!--\s*AGENT_TRACE:([\s\S]*?)\s*-->$/;

export function encodeAgentTraceComment(steps: readonly AgentTraceStep[]): string {
  if (!Array.isArray(steps) || steps.length === 0) return "";
  try {
    const json = JSON.stringify({ steps }).replace(/-->/g, "--\\u003E");
    return `<!-- AGENT_TRACE:${json} -->`;
  } catch {
    return "";
  }
}

export function upsertAgentTraceInContent(
  content: string,
  steps: readonly AgentTraceStep[],
): string {
  const marker = encodeAgentTraceComment(steps);
  if (!marker) return content;
  const lineRegex = /^<!--\s*AGENT_TRACE:[\s\S]*?\s*-->$/m;
  if (lineRegex.test(content)) {
    return content.replace(lineRegex, marker);
  }
  return content ? `${marker}\n${content}` : `${marker}\n`;
}

export function finalizePendingAgentTrace(
  steps: readonly AgentTraceStep[],
  failureReason?: string,
): AgentTraceStep[] {
  const now = Date.now();
  return steps.map((step) => {
    const nextTools = step.tools?.map((tool) =>
      tool.status === "running"
        ? {
            ...tool,
            status: (failureReason ? "error" : "done") as "error" | "done",
            ...(failureReason && !tool.error ? { error: failureReason } : {}),
          }
        : tool,
    );
    if (step.status !== "running") {
      return nextTools ? { ...step, tools: nextTools } : step;
    }
    return {
      ...step,
      status: failureReason ? "error" : "done",
      finishedAt: step.finishedAt ?? now,
      ...(failureReason && !step.summary ? { summary: failureReason } : {}),
      ...(nextTools ? { tools: nextTools } : {}),
    };
  });
}

export function encodePlanStepsComment(steps: readonly DirectEditPlanStep[]): string {
  if (!Array.isArray(steps) || steps.length === 0) return "";
  try {
    const json = JSON.stringify({ steps }).replace(/-->/g, "--\\u003E");
    return `<!-- PLAN_STEPS:${json} -->`;
  } catch {
    return "";
  }
}

export function upsertPlanStepsInContent(
  content: string,
  steps: readonly DirectEditPlanStep[],
): string {
  const marker = encodePlanStepsComment(steps);
  if (!marker) return content;
  const lineRegex = /^<!--\s*PLAN_STEPS:[\s\S]*?\s*-->$/m;
  if (lineRegex.test(content)) {
    return content.replace(lineRegex, marker);
  }
  return content ? `${marker}\n${content}` : `${marker}\n`;
}

export function encodeToolDetailComment(detail: ToolActivityDetail | undefined): string {
  if (!detail) return "";
  const hasArgs = detail.args && typeof detail.args === "object" && Object.keys(detail.args).length > 0;
  const hasOutput = detail.output !== undefined;
  if (!hasArgs && !hasOutput) return "";
  try {
    const json = JSON.stringify({
      ...(hasArgs ? { args: detail.args } : {}),
      ...(hasOutput ? { output: detail.output } : {}),
    }).replace(/-->/g, "--\\u003E");
    return `<!-- TOOL_DETAIL:${json} -->`;
  } catch {
    return "";
  }
}

function extractToolDetailFromSuffix(rawSuffix: string): {
  cleanSuffix: string;
  detail?: ToolActivityDetail;
} {
  const match = rawSuffix.match(TOOL_DETAIL_REGEX);
  if (!match) return { cleanSuffix: rawSuffix };
  const cleanSuffix = rawSuffix.replace(TOOL_DETAIL_REGEX, "").trim();
  const rawJson = match[1]?.trim();
  if (!rawJson) return { cleanSuffix };
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { cleanSuffix };
    }
    const args =
      parsed.args && typeof parsed.args === "object" && !Array.isArray(parsed.args)
        ? (parsed.args as Record<string, unknown>)
        : undefined;
    const output = "output" in parsed ? parsed.output : undefined;
    if (!args && output === undefined) return { cleanSuffix };
    return {
      cleanSuffix,
      detail: {
        ...(args ? { args } : {}),
        ...(output !== undefined ? { output } : {}),
      },
    };
  } catch {
    return { cleanSuffix };
  }
}

function classifyToolCategory(toolName: string): ToolCategory {
  if (
    toolName === "design_web_app_and_pages" ||
    toolName === "upsert_web_app" ||
    toolName === "manage_web_app_zone" ||
    toolName === "upsert_web_page" ||
    toolName === "add_web_page_action" ||
    toolName === "remove_web_page_action" ||
    toolName === "rename_web_page_action" ||
    toolName === "upsert_web_page_section" ||
    toolName === "upsert_page_ref"
  ) {
    return "gateway";
  }
  if (
    toolName === "configure_auth" ||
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
  if (
    toolName === "upsert_langgraph_agent" ||
    toolName === "upsert_langgraph_studio_graph"
  ) {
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
  const cleaned = rawSuffix
    .replace(/^[\s:—-]+/, "")
    .replace(/:\s*$/, "")
    .trim();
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
    const joined = textBuffer
      .join("\n")
      .replace(
        /<!--\s*(MINI_DESIGN_CARD|STUDIO_ROADMAP_APPROVED|DISCOVERY_CARD|CONFIRMED_DISCOVERY|DISCOVERY_DRAFT|\/DISCOVERY_DRAFT|DESIGN_SPEC_CARD|CONFIRMED_DESIGN_SPEC|STAGE_APPROVAL_CARD|CONFIRMED_STAGE_APPROVAL|STAGE_APPROVAL_NOTES)\s*-->/g,
        "",
      )
      .trim();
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
    const trimmedLine = line.trim();
    const traceMatch = trimmedLine.match(AGENT_TRACE_REGEX);
    if (traceMatch?.[1]) {
      flushTools();
      flushText();
      try {
        const parsed = JSON.parse(traceMatch[1]) as { steps?: unknown };
        if (Array.isArray(parsed.steps) && parsed.steps.length > 0) {
          segments.push({
            kind: "trace",
            steps: parsed.steps as AgentTraceStep[],
          });
        }
      } catch {
        // Ignore malformed agent trace marker
      }
      continue;
    }

    const planMatch = trimmedLine.match(PLAN_STEPS_REGEX);
    if (planMatch?.[1]) {
      flushTools();
      flushText();
      try {
        const parsed = JSON.parse(planMatch[1]) as { steps?: unknown };
        if (Array.isArray(parsed.steps) && parsed.steps.length > 0) {
          segments.push({
            kind: "plan",
            steps: parsed.steps as DirectEditPlanStep[],
          });
        }
      } catch {
        // Ignore malformed plan marker
      }
      continue;
    }

    const match = trimmedLine.match(TOOL_LINE_REGEX);
    if (match) {
      flushText();
      const markerKind = match[1] ?? "🔧 Tool used";
      const toolName = match[2] ?? "canvas_tool";
      const rawSuffix = match[3] ?? "";
      const { cleanSuffix, detail } = extractToolDetailFromSuffix(rawSuffix);
      if (markerKind === "❌ Tool failed") {
        const errorSplitIdx = cleanSuffix.indexOf(" :: ");
        const summaryPart =
          errorSplitIdx >= 0 ? cleanSuffix.slice(0, errorSplitIdx) : cleanSuffix;
        const errorPart =
          errorSplitIdx >= 0 ? cleanSuffix.slice(errorSplitIdx + 4).trim() : "";
        toolBuffer.push({
          name: toolName,
          summary: cleanToolSummary(toolName, summaryPart),
          category: classifyToolCategory(toolName),
          status: "error",
          ...(errorPart ? { error: errorPart } : {}),
          ...(detail?.args ? { args: detail.args } : {}),
          ...(detail?.output !== undefined ? { output: detail.output } : {}),
        });
      } else if (markerKind === "⏳ Tool running") {
        toolBuffer.push({
          name: toolName,
          summary: cleanToolSummary(toolName, cleanSuffix),
          category: classifyToolCategory(toolName),
          status: "running",
          ...(detail?.args ? { args: detail.args } : {}),
          ...(detail?.output !== undefined ? { output: detail.output } : {}),
        });
      } else {
        toolBuffer.push({
          name: toolName,
          summary: cleanToolSummary(toolName, cleanSuffix),
          category: classifyToolCategory(toolName),
          ...(detail?.args ? { args: detail.args } : {}),
          ...(detail?.output !== undefined ? { output: detail.output } : {}),
        });
      }
    } else if (toolBuffer.length > 0 && line.trim() === "") {
      // Keep consecutive tool calls separated only by blank lines in one group
      continue;
    } else {
      flushTools();
      textBuffer.push(line);
    }
  }

  flushTools();
  flushText();
  return segments;
}

const NON_NODE_ADDING_TOOL_NAMES = new Set([
  "inspect_canvas_graph",
  "deliver_response",
  "patch_node_data",
  "remove_graph_element",
  "delete_graph_edge",
  "delete_edge",
  "connect_graph_nodes",
  "add_web_page_action",
  "remove_web_page_action",
  "rename_web_page_action",
  "upsert_web_page_section",
  "manage_web_app_zone",
  "upsert_service_endpoint",
  "upsert_endpoint_pipeline_steps",
]);

/**
 * Returns true if any tool call in `segments` succeeded and belongs to a tool
 * capable of adding nodes (used to avoid showing the Auto-Layout chip after
 * pure inspection, deletion, patching, or edge-wiring turns).
 */
export function hasNodeAddingTools(segments: readonly MessageSegment[]): boolean {
  return segments.some(
    (seg) =>
      seg.kind === "tools" &&
      seg.items.some(
        (item) =>
          item.status !== "error" &&
          item.status !== "running" &&
          !NON_NODE_ADDING_TOOL_NAMES.has(item.name),
      ),
  );
}

export interface CanvasNodeRefInfo {
  id: string;
  type?: string;
  data?: {
    label?: unknown;
    tableName?: unknown;
    route?: unknown;
    storeName?: unknown;
    functionName?: unknown;
  };
}

function getReadableNodeLabel(node: CanvasNodeRefInfo): string {
  const candidates = [
    node.data?.label,
    node.data?.tableName,
    node.data?.route,
    node.data?.storeName,
    node.data?.functionName,
    node.type,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length > 0) {
      return c.trim();
    }
  }
  return "Node";
}

const NODE_UUID_ID_RE =
  /\b(?:auth|webapp|webApp|webpage|webPage|service|entity|database|db|db_ref|redis|redis-cache|redis_instance|redis_schema|kafka|storage|storage_operation_ref|payments|email|langgraph|state_store|browser_storage|custom_hook|transformer|transformer_ref|external_api|types|page_ref|vector_db_ref|group)-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi;

/**
 * Replaces raw internal canvas node IDs in assistant markdown with clickable
 * `[Label](node:<id>)` links so raw UUIDs are never exposed to the user.
 */
export function formatCanvasNodeMentions(
  content: string,
  nodes: readonly CanvasNodeRefInfo[],
): string {
  if (!content) return content;

  const nodeMap = new Map<string, { id: string; label: string }>();
  for (const n of nodes) {
    if (n?.id) {
      nodeMap.set(n.id, { id: n.id, label: getReadableNodeLabel(n) });
    }
  }

  // Protect existing [Label](node:...) links so we don't rewrite inside them
  const protectedLinks: string[] = [];
  const protectLink = (linkMarkdown: string): string => {
    const idx = protectedLinks.push(linkMarkdown) - 1;
    return `__NODE_LINK_TOKEN_${idx}__`;
  };

  let text = content.replace(/\[([^\]]+)\]\((node:[^)]+)\)/g, (full) =>
    protectLink(full),
  );

  // 1. Match "**Label** (id)" or "Label (`id`)" when id is a known node ID or UUID node ID
  text = text.replace(
    /(\*\*[^*\n]+\*\*|`[^`\n]+`|[A-Za-z0-9_./][A-Za-z0-9_./:\s-]{0,48}?)\s*\(\s*`?([A-Za-z0-9_-]{8,})`?\s*\)/g,
    (full, rawLabel: string, candidateId: string) => {
      const known = nodeMap.get(candidateId);
      const isUuidNodeId = NODE_UUID_ID_RE.test(candidateId);
      NODE_UUID_ID_RE.lastIndex = 0;

      if (!known && !isUuidNodeId) {
        return full;
      }

      const cleanLabel = rawLabel
        .replace(/^\*\*|\*\*$/g, "")
        .replace(/^`|`$/g, "")
        .trim();
      if (known) {
        return protectLink(`[${cleanLabel || known.label}](node:${known.id})`);
      }
      return rawLabel;
    },
  );

  // 2. Replace any remaining bare known node IDs (optionally wrapped in backticks)
  if (nodeMap.size > 0) {
    const escapedIds = Array.from(nodeMap.keys())
      .sort((a, b) => b.length - a.length)
      .map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    if (escapedIds.length > 0) {
      const knownIdsRegex = new RegExp(
        `\`?(${escapedIds.join("|")})\`?`,
        "g",
      );
      text = text.replace(knownIdsRegex, (_full, id: string) => {
        const known = nodeMap.get(id);
        return known ? protectLink(`[${known.label}](node:${known.id})`) : id;
      });
    }
  }

  // 3. Strip any leftover unknown UUID node IDs in parentheses or backticks
  text = text
    .replace(
      new RegExp(`\\s*\\(\\s*\`?(${NODE_UUID_ID_RE.source})\`?\\s*\\)`, "gi"),
      "",
    )
    .replace(
      new RegExp(`\`(${NODE_UUID_ID_RE.source})\``, "gi"),
      (_full, id: string) => id.split("-")[0] || "node",
    );

  // Restore protected [Label](node:...) links
  return text.replace(/__NODE_LINK_TOKEN_(\d+)__/g, (_full, idxStr: string) => {
    const idx = Number(idxStr);
    return protectedLinks[idx] ?? "";
  });
}
