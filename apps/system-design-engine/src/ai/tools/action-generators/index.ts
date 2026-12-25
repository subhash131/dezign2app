import type { AIMessage } from "@langchain/core/messages";
import { tool, type StructuredToolInterface } from "@langchain/core/tools";
import type { RunnableConfig } from "@langchain/core/runnables";
import { logger } from "@workspace/logger";
import { groupContextReferencesToQueryInput } from "@workspace/types";
import { z } from "zod";
import type { SupportedChatModel } from "../../llmFactory";
import type { GraphAnnotation } from "../../state";
import { ensureFreshCanvasSnapshot } from "../../canvasFreshness";
import { applyWebPageSliceCacheToSnapshot } from "../gateway-and-auth/web-page/webPageReadHelpers";
import { snapshotToCanvasRecords } from "../shared";
import { BACKEND_LANGGRAPH_EDIT_GENERATORS } from "./backendLangGraphEditGenerators";
import { EDGE_ACTION_BODY_GENERATORS } from "./edgeGenerators";
import { FRONTEND_GENERATORS } from "./frontendGenerators";
import { getStringProp } from "./generatorRuntime";
import { SCHEMA_AUTH_INFRA_GENERATORS } from "./schemaAuthInfraGenerators";
import type {
  ActionBodyGenerator,
  BaseActionGeneratorContext,
  CanvasSnapshot,
} from "./types";

export type { ActionBodyGenerator, BaseActionGeneratorContext, CanvasSnapshot } from "./types";

export const ALL_ACTION_BODY_GENERATORS: readonly ActionBodyGenerator[] = [
  ...SCHEMA_AUTH_INFRA_GENERATORS,
  ...FRONTEND_GENERATORS,
  ...BACKEND_LANGGRAPH_EDIT_GENERATORS,
  ...EDGE_ACTION_BODY_GENERATORS,
];

const GENERATOR_BY_TOOL_NAME = new Map<string, ActionBodyGenerator>(
  ALL_ACTION_BODY_GENERATORS.map((g) => [g.toolName, g]),
);

export function getActionBodyGenerator(toolName: string): ActionBodyGenerator | undefined {
  return GENERATOR_BY_TOOL_NAME.get(toolName);
}

/**
 * Converts full execution tools into lightweight Action-Intent tools for `llm.bindTools(...)`.
 * Keeps exact tool names and concise descriptions while replacing massive nested schemas
 * with flat anchor + `intent` schemas so the orchestrator LLM never fails JSON/schema parsing.
 */
export function toActionIntentTools(
  tools: readonly StructuredToolInterface[],
): StructuredToolInterface[] {
  return tools.map((t) => {
    const generator = GENERATOR_BY_TOOL_NAME.get(t.name);
    if (!generator) return t;
    return tool(async () => "", {
      name: t.name,
      description: t.description,
      schema: generator.intentSchema,
    });
  });
}

function createEmptySnapshot(): CanvasSnapshot {
  return {
    rawNodes: [],
    rawEdges: [],
    endpoints: [],
    events: [],
    identityProviders: [],
    testCases: [],
  };
}

const jsonRecordSchema = z.record(z.string(), z.unknown());

function toPlainObject(val: unknown): object {
  const parsed = jsonRecordSchema.safeParse(val);
  return parsed.success ? parsed.data : {};
}

export interface ExpandedToolCall {
  id?: string;
  name: string;
  args: Record<string, unknown>;
  type?: "tool_call";
}

/**
 * Expands lightweight intent-based tool calls into full schema-valid tool arguments
 * using each tool's dedicated body generator (deterministic TS skeleton + small focused
 * semantic LLM call). Direct full-payload calls without `intent` pass through unchanged.
 */
export async function expandToolCallsWithActionGenerators(opts: {
  toolCalls: NonNullable<AIMessage["tool_calls"]>;
  state: typeof GraphAnnotation.State;
  generatorLlm?: SupportedChatModel;
  config?: RunnableConfig;
}): Promise<NonNullable<AIMessage["tool_calls"]>> {
  const { toolCalls, state, generatorLlm, config } = opts;
  if (toolCalls.length === 0) return toolCalls;

  const callsNeedingGeneration = toolCalls.map((call) => {
    const generator = GENERATOR_BY_TOOL_NAME.get(call.name);
    if (!generator) return false;
    const rawObj = toPlainObject(call.args);
    const hasExplicitIntent = Boolean(getStringProp(rawObj, "intent"));
    return hasExplicitIntent || !generator.hasRequiredStructure(rawObj);
  });

  if (!callsNeedingGeneration.some(Boolean)) {
    return toolCalls;
  }

  let snapshot = createEmptySnapshot();
  let effectiveRevision = state.canvasRevision;
  if (state.projectId && state.convexUrl) {
    try {
      const fresh = await ensureFreshCanvasSnapshot(state, {
        ignoreTargetedRefs: true,
      });
      if (fresh.snapshot) {
        snapshot = fresh.snapshot;
        effectiveRevision = fresh.revision ?? effectiveRevision;
      }
    } catch (err) {
      logger.warn(
        `[actionBodyGenerators] Failed to fetch canvas snapshot before generation: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  } else if (state.canvasSnapshot) {
    snapshot = state.canvasSnapshot;
  }
  snapshot = applyWebPageSliceCacheToSnapshot(
    snapshot,
    state.webPageSliceCache,
    effectiveRevision,
  );

  const { nodes, edges } = snapshotToCanvasRecords(snapshot);
  const endpoints = snapshot.endpoints.map((ep) => ({
    ...ep,
    id: ep.id,
    nodeId: ep.nodeId,
    name: ep.name,
    type: ep.type,
  }));
  const events = snapshot.events.map((ev) => ({
    ...ev,
    id: ev.id,
    nodeId: ev.nodeId,
    name: ev.name,
  }));

  const expanded: NonNullable<AIMessage["tool_calls"]> = [];
  for (let i = 0; i < toolCalls.length; i++) {
    const call = toolCalls[i]!;
    const generator = GENERATOR_BY_TOOL_NAME.get(call.name);
    if (!generator || !callsNeedingGeneration[i]) {
      expanded.push(call);
      continue;
    }

    const baseCtx: BaseActionGeneratorContext = {
      toolName: call.name,
      state,
      snapshot,
      nodes,
      edges,
      endpoints,
      events,
      llm: generatorLlm,
      config,
    };

    const rawObj = toPlainObject(call.args);
    const generated = await generator.generateFromRaw(rawObj, baseCtx);
    const generatedRecord = jsonRecordSchema.safeParse(generated);
    const finalArgs = generatedRecord.success ? generatedRecord.data : call.args;

    logger.info(
      `[actionBodyGenerator:${call.name}] Expanded body keys=[${Object.keys(finalArgs).join(",")}]`,
    );

    expanded.push({
      ...call,
      args: finalArgs,
    });
  }

  return expanded;
}
