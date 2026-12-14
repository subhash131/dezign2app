import { z } from "zod";
import { EDGE_TOOL_ENTRIES } from "../edges";
import { sliceGraphTopologyContext } from "./canvasSlice";
import {
  extractAnchorDetails,
  hasNonEmptyStringProp,
  invokeSemanticGenerator,
} from "./generatorRuntime";
import { defineActionGenerator, type ActionBodyGenerator } from "./types";

const ALREADY_REGISTERED_EDGE_TOOLS = new Set(["connect_web_page_to_zone"]);

/**
 * Automatically builds an `ActionBodyGenerator` for every schema-typed edge tool in
 * `EDGE_TOOL_ENTRIES` so newly introduced edge types seamlessly support both direct
 * structured calls and intent-based semantic expansion.
 */
export const EDGE_ACTION_BODY_GENERATORS: ActionBodyGenerator[] = EDGE_TOOL_ENTRIES
  .filter((entry) => !ALREADY_REGISTERED_EDGE_TOOLS.has(entry.metadata.name))
  .map((entry) => {
    const rawSchema =
      entry.tool.schema instanceof z.ZodObject
        ? (entry.tool.schema as z.ZodObject<z.ZodRawShape>)
        : z.object({
            sourceNodeId: z.string(),
            targetNodeId: z.string(),
            sourceHandle: z.string().optional(),
            targetHandle: z.string().optional(),
          });

    const intentSchema = rawSchema
      .extend({
        sourceNodeId: z.string().optional(),
        targetNodeId: z.string().optional(),
        intent: z.string().optional(),
      })
      .passthrough();

    const requiresSourceHandle = Boolean(
      rawSchema.shape.sourceHandle && !rawSchema.shape.sourceHandle.isOptional(),
    );
    const requiresTargetHandle = Boolean(
      rawSchema.shape.targetHandle && !rawSchema.shape.targetHandle.isOptional(),
    );

    return defineActionGenerator({
      toolName: entry.metadata.name,
      intentSchema,
      outputSchema: rawSchema,
      hasRequiredStructure: (raw) =>
        hasNonEmptyStringProp(raw, "sourceNodeId") &&
        hasNonEmptyStringProp(raw, "targetNodeId") &&
        (!requiresSourceHandle || hasNonEmptyStringProp(raw, "sourceHandle")) &&
        (!requiresTargetHandle || hasNonEmptyStringProp(raw, "targetHandle")),
      generate: async (ctx) => {
        const { intentArgs, nodes, edges, endpoints, events, llm, config } = ctx;
        const semantic = await invokeSemanticGenerator({
          llm,
          toolName: entry.metadata.name,
          semanticSchema: rawSchema,
          systemPrompt:
            `Resolve exact \`sourceNodeId\`, \`targetNodeId\`, handles, and edge-specific schema metadata for \`${entry.metadata.name}\`.\n${entry.metadata.description}`,
          userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceGraphTopologyContext(nodes, edges, endpoints, events)}`,
          config,
        });

        const { intent: _dropIntent, ...directArgs } = intentArgs as Record<string, unknown>;
        return {
          ...directArgs,
          ...(semantic ?? {}),
          sourceNodeId:
            (typeof semantic?.sourceNodeId === "string" && semantic.sourceNodeId) ||
            (typeof intentArgs.sourceNodeId === "string" ? intentArgs.sourceNodeId : ""),
          targetNodeId:
            (typeof semantic?.targetNodeId === "string" && semantic.targetNodeId) ||
            (typeof intentArgs.targetNodeId === "string" ? intentArgs.targetNodeId : ""),
        };
      },
    });
  });
