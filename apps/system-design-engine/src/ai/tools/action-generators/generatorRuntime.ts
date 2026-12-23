import { AIMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import type { RunnableConfig } from "@langchain/core/runnables";
import { tool } from "@langchain/core/tools";
import {
  type EndpointLikeRecord,
  type NodeLike,
} from "@workspace/canvas";
import { logger } from "@workspace/logger";
import { z } from "zod";
import type { SupportedChatModel } from "../../llmFactory";
import { getMessageToolCalls } from "../../agent/utils";
import type { BaseActionGeneratorContext } from "./types";
import { formatReferencedEntitiesBlock } from "../../prompts/canvasContext";

export function normalizeRoute(route?: string): string {
  if (!route) return "/";
  const trimmed = route.trim().split("?")[0] || "";
  return `/${trimmed.replace(/^\/+|\/+$/g, "")}`;
}

export function extractAnchorDetails(
  ctx: BaseActionGeneratorContext,
  intentArgs: object,
): string {
  const entries = Object.entries(intentArgs).filter(
    ([, val]) => val !== undefined && val !== null && val !== "",
  );
  const latestHuman = [...(ctx.state.messages || [])]
    .reverse()
    .find((m) => m.type === "human");
  const humanText =
    typeof latestHuman?.content === "string"
      ? latestHuman.content.trim().slice(0, 600)
      : "";

  const plan = ctx.state.implementationPlan;
  const planSnippet =
    plan && typeof plan.content === "string" && plan.content.trim()
      ? plan.content.trim().slice(0, 1200)
      : "";

  const hasExplicitActionIntent =
    typeof (intentArgs as { intent?: unknown }).intent === "string" &&
    String((intentArgs as { intent?: unknown }).intent).trim().length > 0;
  const lines: string[] = [];
  if (entries.length > 0) {
    lines.push(`Action Inputs: ${JSON.stringify(Object.fromEntries(entries))}`);
  }
  if (humanText) {
    lines.push(
      hasExplicitActionIntent
        ? `Background User Request (do NOT copy features from other pages/endpoints): ${humanText}`
        : `Latest User Request: ${humanText}`,
    );
  }
  const refBlock = formatReferencedEntitiesBlock(ctx.state.referencedEntities).trim();
  if (refBlock) {
    lines.push(refBlock);
  }
  if (planSnippet && !ctx.state.directCanvasEdit) {
    lines.push(
      hasExplicitActionIntent
        ? `Background Plan Reference (apply ONLY items scoped to Action Inputs / target node):\n${planSnippet}`
        : `Relevant Plan Context:\n${planSnippet}`,
    );
  }
  return lines.join("\n\n") || `Execute ${ctx.toolName}`;
}

export function findNodeByIdOrName(
  nodes: readonly NodeLike[],
  types: string | string[],
  idCandidate?: string,
  nameCandidate?: string,
): NodeLike | undefined {
  const typeSet = new Set(Array.isArray(types) ? types : [types]);
  const typed = nodes.filter((n) => (n.type ? typeSet.has(n.type) : false));
  if (idCandidate) {
    const byId = typed.find((n) => n.id === idCandidate);
    if (byId) return byId;
  }
  if (nameCandidate) {
    const needle = nameCandidate.trim().toLowerCase();
    const normRouteNeedle = typeSet.has("webPage")
      ? normalizeRoute(nameCandidate).toLowerCase()
      : undefined;
    const byExact = typed.find((n) => {
      const data = n.data;
      if (!data) return false;
      const candidates = [
        data.label,
        data.tableName,
        data.storeName,
        data.storageName,
        data.hookName,
        data.functionName,
        data.route,
      ]
        .filter((v): v is string => typeof v === "string")
        .map((v) => v.trim().toLowerCase());
      if (candidates.includes(needle)) return true;
      if (normRouteNeedle && n.type === "webPage" && !data.isLayout) {
        const pageRoute =
          typeof data.route === "string" && data.route.trim()
            ? normalizeRoute(data.route).toLowerCase()
            : typeof data.label === "string" && data.label.trim()
              ? normalizeRoute(data.label).toLowerCase()
              : "";
        if (pageRoute && pageRoute === normRouteNeedle) return true;
      }
      return false;
    });
    if (byExact) return byExact;
  }
  return undefined;
}

export function findEndpointOnCanvas(
  endpoints: readonly EndpointLikeRecord[],
  opts: {
    serviceNodeId?: string;
    endpointId?: string;
    method?: string;
    route?: string;
  },
): EndpointLikeRecord | undefined {
  const cleanEpId = opts.endpointId?.replace(
    /^(?:endpoint-in-|endpoint-out-|endpoints-in-|endpoints-out-)/,
    "",
  );
  if (cleanEpId) {
    const byId = endpoints.find((e) => e.id === cleanEpId);
    if (byId) return byId;
  }
  if (opts.route) {
    const norm = normalizeRoute(opts.route);
    const methodUpper = opts.method?.trim().toUpperCase();
    return endpoints.find((e) => {
      if (opts.serviceNodeId && e.nodeId !== opts.serviceNodeId) return false;
      const routeMatch = normalizeRoute(e.name) === norm;
      const methodMatch = !methodUpper || String(e.type || "").toUpperCase() === methodUpper;
      return routeMatch && methodMatch;
    });
  }
  return undefined;
}

const jsonRecordSchema = z.record(z.string(), z.unknown());

export function getStringProp(obj: object, key: string): string | undefined {
  const parsed = jsonRecordSchema.safeParse(obj);
  if (!parsed.success) return undefined;
  const val = parsed.data[key];
  return typeof val === "string" && val.trim() ? val.trim() : undefined;
}

export function getArrayPropLength(obj: object, key: string): number {
  const parsed = jsonRecordSchema.safeParse(obj);
  if (!parsed.success) return 0;
  const val = parsed.data[key];
  return Array.isArray(val) ? val.length : 0;
}

export function hasNonEmptyArrayProp(obj: object, key: string): boolean {
  return getArrayPropLength(obj, key) > 0;
}

export function hasNonEmptyStringProp(obj: object, key: string): boolean {
  return Boolean(getStringProp(obj, key));
}

export function hasObjectProp(obj: object, key: string): boolean {
  const parsed = jsonRecordSchema.safeParse(obj);
  if (!parsed.success) return false;
  const val = parsed.data[key];
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function formatZodIssues(err: z.ZodError): string {
  return err.issues
    .slice(0, 6)
    .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
    .join("; ");
}

function tryExtractJsonValue(raw: string): object | null {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  const slice =
    firstBrace !== -1 && lastBrace > firstBrace
      ? cleaned.slice(firstBrace, lastBrace + 1)
      : cleaned;
  try {
    const parsed: unknown = JSON.parse(slice);
    const recordParsed = jsonRecordSchema.safeParse(parsed);
    return recordParsed.success ? recordParsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Runs a small focused LLM call for ONLY the semantic fields of a single action,
 * validating against `semanticSchema` with 1 targeted repair retry on error.
 * Passes `signal` only (no streaming callbacks) so internal generation never
 * leaks spurious `tool_call` or token events into the parent chat stream.
 */
export async function invokeSemanticGenerator<T extends z.ZodTypeAny>(opts: {
  llm?: SupportedChatModel;
  toolName: string;
  semanticSchema: T;
  systemPrompt: string;
  userPrompt: string;
  config?: RunnableConfig;
}): Promise<z.infer<T> | null> {
  const { llm, toolName, semanticSchema, systemPrompt, userPrompt, config } = opts;
  if (!llm || typeof llm.invoke !== "function") {
    return null;
  }

  const invokeConfig: RunnableConfig | undefined = config?.signal
    ? { signal: config.signal }
    : undefined;

  const syntheticTool = tool(async (input) => JSON.stringify(input), {
    name: `build_${toolName}_fields`,
    description: `Return the semantic fields for ${toolName}.`,
    schema: semanticSchema,
  });

  const runAttempt = async (
    extraFeedback?: string,
  ): Promise<{ data?: z.infer<T>; error?: string }> => {
    const messages = [
      new SystemMessage(
        `${systemPrompt}\n\nRespond ONLY by calling \`build_${toolName}_fields\` (or returning valid JSON matching its schema). Keep fields concise and valid.`,
      ),
      new HumanMessage(
        extraFeedback ? `${userPrompt}\n\nFIX PREVIOUS ERROR: ${extraFeedback}` : userPrompt,
      ),
    ];

    try {
      let responseMsg: AIMessage | undefined;
      if (typeof llm.bindTools === "function") {
        const bound = llm.bindTools([syntheticTool]);
        const invoked = await bound.invoke(messages, invokeConfig);
        if (invoked instanceof AIMessage) {
          responseMsg = invoked;
        }
      } else {
        const invoked = await llm.invoke(messages, invokeConfig);
        if (invoked instanceof AIMessage) {
          responseMsg = invoked;
        }
      }

      if (!responseMsg) {
        return { error: "Model did not return an AIMessage." };
      }

      const calls = getMessageToolCalls(responseMsg);
      if (calls.length > 0 && calls[0]?.args) {
        const parsed = semanticSchema.safeParse(calls[0].args);
        if (parsed.success) return { data: parsed.data };
        return { error: formatZodIssues(parsed.error) };
      }

      const rawText =
        typeof responseMsg.content === "string"
          ? responseMsg.content
          : JSON.stringify(responseMsg.content ?? "");
      if (rawText.trim()) {
        const jsonCandidate = tryExtractJsonValue(rawText);
        if (jsonCandidate) {
          const parsed = semanticSchema.safeParse(jsonCandidate);
          if (parsed.success) return { data: parsed.data };
          return { error: formatZodIssues(parsed.error) };
        }
      }
      return { error: "Model returned empty or non-JSON semantic payload." };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { error: msg };
    }
  };

  const first = await runAttempt();
  if (first.data !== undefined) return first.data;

  logger.warn(
    `[actionBodyGenerator:${toolName}] Semantic attempt 1 failed (${first.error}); retrying once...`,
  );
  const second = await runAttempt(first.error);
  if (second.data !== undefined) return second.data;

  logger.warn(
    `[actionBodyGenerator:${toolName}] Semantic attempt 2 failed (${second.error}); falling back to deterministic structure.`,
  );
  return null;
}
