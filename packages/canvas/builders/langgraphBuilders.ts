import { getDefaultNodeEnvVars } from "../constants/envVars";
import {
  LANGGRAPH_POSTGRES_TABLE_DEFINITIONS,
  LANGGRAPH_REDIS_SCHEMA_DEFINITIONS,
} from "../constants/langgraph";
import { generateCanvasId, toTableName } from "../naming";
import type { CanvasEntityColumn } from "../types";
import type { NodeLike } from "./types";

export function buildLangGraphData(input: {
  label: string;
  description?: string;
  recursionLimit?: number;
  stepTimeoutMs?: number;
  provider?: string;
  model?: string;
  systemPrompt?: string;
  checkpointer?: string;
  checkpointerNodeId?: string;
  checkpointerEnvVar?: string;
  memoryEnabled?: boolean;
  stateChannels?: Array<{
    key: string;
    type: "messages" | "string" | "number" | "boolean" | "array" | "object";
    reducer: string;
    defaultValue?: unknown;
  }>;
  inputChannels?: Array<{
    key: string;
    type?: "string" | "messages" | "json" | "number" | "boolean" | "object" | "array";
    required?: boolean;
    stateChannelKey?: string;
  }>;
  outputChannels?: Array<{
    id?: string;
    name: string;
    type?: "sse" | "websocket" | "event" | "webhook" | "rest";
    targetStateChannel?: string;
  }>;
}) {
  const stepId = generateCanvasId("lgstep");
  const customLlmId = generateCanvasId("lgllm");
  const provider = input.provider || "groq";
  const model = input.model || (provider === "openai" ? "gpt-4o-mini" : "llama-3.3-70b-versatile");
  const checkpointer = input.checkpointer || "postgres";
  const memoryEnabled = input.memoryEnabled ?? true;

  const stateChannels =
    input.stateChannels && input.stateChannels.length > 0
      ? input.stateChannels
      : [
          { key: "messages", type: "messages" as const, reducer: "add_messages", defaultValue: [] },
          { key: "summary", type: "string" as const, reducer: "replace", defaultValue: "" },
          { key: "intent", type: "string" as const, reducer: "replace", defaultValue: "" },
        ];

  const dataForEnv = {
    customLlmNodes: [
      {
        id: customLlmId,
        label: `${provider.toUpperCase()} Model`,
        provider,
        model,
      },
    ],
    memoryConfig: {
      enabled: memoryEnabled,
      checkpointer,
      checkpointerNodeId: input.checkpointerNodeId,
      ...(input.checkpointerEnvVar ? { checkpointerEnvVar: input.checkpointerEnvVar } : {}),
    },
  };

  return {
    label: input.label || "AI Agent Graph",
    ...(input.description ? { description: input.description } : {}),
    version: 2,
    recursionLimit: input.recursionLimit ?? 25,
    stepTimeoutMs: input.stepTimeoutMs ?? 30000,
    stateChannels,
    inputChannels: (input.inputChannels || [
      { key: "message", type: "string" as const, required: true, stateChannelKey: "messages" },
    ]).map((ch) => ({
      key: ch.key,
      type: ch.type || ("string" as const),
      required: ch.required ?? true,
      stateChannelKey: ch.stateChannelKey,
    })),
    outputChannels: (input.outputChannels || []).map((ch) => ({
      id: ch.id || generateCanvasId("lgout"),
      name: ch.name,
      type: ch.type || ("sse" as const),
      ...(ch.targetStateChannel ? { targetStateChannel: ch.targetStateChannel } : {}),
    })),
    outputPorts: [
      { id: "tool_call", label: "Tool Output Port" },
      { id: "human_gate", label: "Human Approval Port" },
      { id: "completed", label: "Completed Output Port" },
      { id: "error", label: "Error Output Port" },
    ],
    customLlmNodes: dataForEnv.customLlmNodes,
    graphSteps: [
      {
        id: stepId,
        name: "Agent Reasoning",
        type: "llm_call" as const,
        modelConfig: {
          provider,
          model,
          temperature: 0.2,
          maxTokens: 4000,
          systemPrompt:
            input.systemPrompt ||
            `You are ${input.label || "a helpful AI assistant"}. Respond clearly and concisely.`,
          customLlmNodeId: customLlmId,
        },
        tools: [],
      },
    ],
    graphEdges: [
      {
        id: generateCanvasId("lgedge"),
        source: "START",
        targets: [{ id: stepId, kind: "step" as const }],
        isDefault: true,
      },
      {
        id: generateCanvasId("lgedge"),
        source: stepId,
        targets: [{ id: "END", kind: "end" as const }],
        isDefault: true,
      },
    ],
    memoryConfig: {
      enabled: memoryEnabled,
      checkpointer,
      ...(input.checkpointerNodeId ? { checkpointerNodeId: input.checkpointerNodeId } : {}),
      ...(input.checkpointerEnvVar ? { checkpointerEnvVar: input.checkpointerEnvVar } : {}),
      threadScope: "session" as const,
      autoSummarize: true,
      maxWindowMessages: 12,
    },
    envVars: getDefaultNodeEnvVars("langgraph", dataForEnv),
  };
}

export interface PlannedLangGraphEntity {
  entityId: string;
  nodeType: "entity" | "redis_schema";
  tableName: string;
  description: string;
  dbType: "relational" | "redis";
  redisDataStructure?: "hash" | "string" | "list" | "set" | "zset" | "stream";
  keyTemplate?: string;
  columns: CanvasEntityColumn[];
  indexes: Array<{ name: string; columns: string; isUnique?: boolean }>;
  isExisting: boolean;
}

/**
 * Canonical LangGraph checkpointer SchemaView table/schema planner powered by
 * `LANGGRAPH_POSTGRES_TABLE_DEFINITIONS` and `LANGGRAPH_REDIS_SCHEMA_DEFINITIONS`.
 * Note: LangGraph checkpointer tables use composite PKs and intentionally omit physical FK edges.
 */
export function planLangGraphSchemaTables(input: {
  databaseId: string;
  checkpointerType?: "postgres" | "redis" | string;
  existingEntities?: readonly NodeLike[];
}): {
  checkpointerType: "postgres" | "redis";
  entities: PlannedLangGraphEntity[];
} {
  const checkpointerType: "postgres" | "redis" =
    input.checkpointerType === "redis" ? "redis" : "postgres";
  const existingNodes = (input.existingEntities || []).filter((n) =>
    checkpointerType === "redis"
      ? n.type === "redis_schema" || n.type === "entity"
      : n.type === "entity",
  );

  if (checkpointerType === "redis") {
    const entities: PlannedLangGraphEntity[] = LANGGRAPH_REDIS_SCHEMA_DEFINITIONS.map(
      (def) => {
        const defLower = def.name.toLowerCase();
        const match = existingNodes.find((n) => {
          if (n.data?.databaseId && n.data.databaseId !== input.databaseId) {
            return false;
          }
          const tbl = String(n.data?.tableName || "").toLowerCase();
          const lbl = toTableName(String(n.data?.label || "")).toLowerCase();
          return tbl === defLower || lbl === defLower;
        });

        return {
          entityId: match?.id || generateCanvasId("rschema"),
          nodeType: "redis_schema",
          tableName: def.name,
          description: def.description,
          dbType: "redis",
          redisDataStructure: def.redisDataStructure,
          keyTemplate: def.keyTemplate,
          columns: def.columns.map((c) => ({ ...c })),
          indexes: (def.indexes || []).map((idx) => ({ ...idx })),
          isExisting: Boolean(match),
        };
      },
    );
    return { checkpointerType, entities };
  }

  const entities: PlannedLangGraphEntity[] = LANGGRAPH_POSTGRES_TABLE_DEFINITIONS.map(
    (def) => {
      const defLower = def.name.toLowerCase();
      const match = existingNodes.find((n) => {
        if (n.data?.databaseId && n.data.databaseId !== input.databaseId) {
          return false;
        }
        const tbl = String(n.data?.tableName || "").toLowerCase();
        const lbl = toTableName(String(n.data?.label || "")).toLowerCase();
        return (
          tbl === defLower ||
          lbl === defLower ||
          tbl === `langgraph_${defLower}` ||
          lbl === `langgraph_${defLower}`
        );
      });

      return {
        entityId: match?.id || generateCanvasId("entity"),
        nodeType: "entity",
        tableName: def.name,
        description: def.description,
        dbType: "relational",
        columns: def.columns.map((c) => ({ ...c })),
        indexes: (def.indexes || []).map((idx) => ({ ...idx })),
        isExisting: Boolean(match),
      };
    },
  );

  return { checkpointerType, entities };
}

/**
 * Formats canonical LangGraph checkpointer tables/schemas as compact Design Doc markdown lines.
 */
export function formatLangGraphPredefinedSchemaLines(
  checkpointerType: "postgres" | "redis" = "postgres",
): string[] {
  if (checkpointerType === "redis") {
    return LANGGRAPH_REDIS_SCHEMA_DEFINITIONS.map(
      (def) => `- **\`${def.name}\`** [langgraph]`,
    );
  }
  return LANGGRAPH_POSTGRES_TABLE_DEFINITIONS.map((def) => {
    const idxs = (def.indexes || [])
      .map((i) => `${i.name}(${i.columns}${i.isUnique ? ", unique" : ""})`)
      .join(", ");
    return `- **\`${def.name}\`** [langgraph]${idxs ? ` | Indexes: ${idxs}` : ""}`;
  });
}

/**
 * Detects whether LangGraph AI Agent is selected in text/specs and which checkpointer engine applies.
 */
export function detectLangGraphCheckpointerInText(
  text: string,
): { enabled: boolean; checkpointer: "postgres" | "redis" | "memory" } {
  const sanitized = text
    .replace(/\b(?:no|without|skip|exclude)\s+langgraph\b/gi, "")
    .replace(/\blanggraph\s*[:=-]\s*(?:none|n\/a|disabled|false)\b/gi, "");
  const lower = sanitized.toLowerCase();
  const hasLangGraphSignal =
    /\blanggraph\b|\blanggraphstudioview\b|\blanggraph_invoke\b|\bpostgressaver\b|\bredissaver\b|\bmemorysaver\b|\bcheckpoints\b|\bcheckpoint_blobs\b|\bcheckpoint_writes\b|\blanggraph_checkpoints\b/i.test(
      lower,
    );
  if (!hasLangGraphSignal) {
    return { enabled: false, checkpointer: "postgres" };
  }

  const explicitlyMemory =
    /(?:checkpointer|persistence|memory\s*saver)\s*[:=*\-` ]+\s*(?:in-?memory|memory|memorysaver)\b|\buse\s+(?:in-?memory|memory)\s+checkpointer\b|\bmemorysaver\b/i.test(
      lower,
    ) &&
    !/\b(postgressaver|redissaver|checkpoints|checkpoint_blobs|checkpoint_writes|langgraph_checkpoints)\b/i.test(
      lower,
    );
  if (explicitlyMemory) {
    return { enabled: true, checkpointer: "memory" };
  }

  const explicitlyRedis =
    /(?:checkpointer|persistence)\s*[:=*\-` ]+\s*redis\b|\bredissaver\b|\blanggraph_checkpoints\b/i.test(
      lower,
    ) &&
    !/(?:checkpointer|persistence)\s*[:=*\-` ]+\s*postgres(?:ql)?\b|\bpostgressaver\b/i.test(
      lower,
    );
  if (explicitlyRedis) {
    return { enabled: true, checkpointer: "redis" };
  }

  return { enabled: true, checkpointer: "postgres" };
}

/**
 * Deterministically ensures canonical LangGraph checkpointer schema entries
 * (`checkpoints`, `checkpoint_blobs`, `checkpoint_writes`, `checkpoint_migrations` for PostgreSQL,
 * or `langgraph_checkpoints`, `langgraph_checkpoint_writes`, `langgraph_checkpoint_blobs` for Redis)
 * are present inside the Design Doc's SchemaView section whenever LangGraph is selected with a
 * persistent checkpointer (`postgres` or `redis`).
 */
export function ensureCanonicalLangGraphSchemaInMarkdown(
  markdown: string,
  extraContext?: string,
): {
  markdown: string;
  addedTables: string[];
  checkpointer: "postgres" | "redis" | "memory" | null;
} {
  const trimmed = markdown.trim();
  if (!trimmed) {
    return { markdown, addedTables: [], checkpointer: null };
  }

  const docDetected = detectLangGraphCheckpointerInText(trimmed);
  const detected = docDetected.enabled
    ? docDetected
    : extraContext?.trim()
      ? detectLangGraphCheckpointerInText(extraContext)
      : docDetected;
  if (!detected.enabled || detected.checkpointer === "memory") {
    return {
      markdown,
      addedTables: [],
      checkpointer: detected.enabled ? "memory" : null,
    };
  }

  const checkpointer = detected.checkpointer;
  const targetDefs =
    checkpointer === "redis"
      ? LANGGRAPH_REDIS_SCHEMA_DEFINITIONS
      : LANGGRAPH_POSTGRES_TABLE_DEFINITIONS;
  const canonicalLines = formatLangGraphPredefinedSchemaLines(checkpointer);

  const lines = trimmed.split("\n");
  const isSchemaHeading = (line: string) => {
    const t = line.trim();
    return (
      (/^(?:#{1,3}\s+|\*\*)/.test(t) || /^[-*]\s+\*\*/.test(t)) &&
      /(schemaview|schema\s*view|data\s*storage)/i.test(t)
    );
  };
  const isTopSectionHeading = (line: string) => {
    const t = line.trim();
    return (
      /^#{1,2}\s+/.test(t) ||
      /^\*\*[^*]+?\*\*:?\s*$/.test(t)
    );
  };

  const schemaIdx = lines.findIndex(isSchemaHeading);
  let schemaEndIdx = lines.length;
  if (schemaIdx >= 0) {
    for (let i = schemaIdx + 1; i < lines.length; i += 1) {
      if (isTopSectionHeading(lines[i] ?? "") && !/^###/.test((lines[i] ?? "").trim())) {
        schemaEndIdx = i;
        break;
      }
    }
  }

  const schemaSlice =
    schemaIdx >= 0 ? lines.slice(schemaIdx, schemaEndIdx).join("\n") : "";
  const missingEntries: Array<{ name: string; line: string }> = [];
  targetDefs.forEach((def, idx) => {
    const escaped = def.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const presentInSchema = new RegExp(
      `(?:^|\\s|\\*|\\\`)${escaped}(?:\\\`|\\*|\\s|:|\\[|\\(|$)`,
      "im",
    ).test(schemaSlice);
    if (!presentInSchema) {
      missingEntries.push({
        name: def.name,
        line: canonicalLines[idx]!,
      });
    }
  });

  if (missingEntries.length === 0) {
    return { markdown, addedTables: [], checkpointer };
  }

  const addedTables = missingEntries.map((e) => e.name);
  const missingLines = missingEntries.map((e) => e.line);

  if (schemaIdx < 0) {
    const heading =
      checkpointer === "redis"
        ? "### Redis — LangGraph Checkpointer"
        : "### PostgreSQL — LangGraph Checkpointer Tables";
    const block = [
      "## SchemaView (Data Storage & Auth Tables)",
      "",
      heading,
      ...missingLines,
    ].join("\n");
    return {
      markdown: `${trimmed}\n\n${block}`,
      addedTables,
      checkpointer,
    };
  }

  const sectionLines = lines.slice(schemaIdx, schemaEndIdx);
  if (checkpointer === "redis") {
    const redisHeadingIdx = sectionLines.findIndex((l) => {
      const t = l.trim();
      return (
        (/^#{1,4}\s+/.test(t) || /^(?:[-*]\s+)?\*\*[^*]+?\*\*:?\s*$/.test(t)) &&
        /\bredis\b/i.test(t)
      );
    });
    if (redisHeadingIdx >= 0) {
      sectionLines.splice(redisHeadingIdx + 1, 0, ...missingLines);
    } else {
      sectionLines.push("", "### Redis — LangGraph Checkpointer", ...missingLines);
    }
  } else {
    const lgSubIdx = sectionLines.findIndex((l) => {
      const t = l.trim();
      return (
        (/^#{1,4}\s+/.test(t) || /^(?:[-*]\s+)?\*\*[^*]+?\*\*:?\s*$/.test(t)) &&
        /langgraph|checkpointer/i.test(t)
      );
    });
    if (lgSubIdx >= 0) {
      sectionLines.splice(lgSubIdx + 1, 0, ...missingLines);
    } else {
      const redisHeadingIdx = sectionLines.findIndex((l) => {
        const t = l.trim();
        return (
          (/^#{1,4}\s+/.test(t) || /^(?:[-*]\s+)?\*\*[^*]+?\*\*:?\s*$/.test(t)) &&
          /\bredis\b/i.test(t)
        );
      });
      const lgBlock = [
        "### PostgreSQL — LangGraph Checkpointer Tables",
        ...missingLines,
      ];
      if (redisHeadingIdx >= 0) {
        sectionLines.splice(redisHeadingIdx, 0, ...lgBlock, "");
      } else {
        sectionLines.push("", ...lgBlock);
      }
    }
  }

  const updatedLines = [
    ...lines.slice(0, schemaIdx),
    ...sectionLines,
    ...lines.slice(schemaEndIdx),
  ];

  return {
    markdown: updatedLines.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
    addedTables,
    checkpointer,
  };
}



