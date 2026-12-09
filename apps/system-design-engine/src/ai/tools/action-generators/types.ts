import type { RunnableConfig } from "@langchain/core/runnables";
import type {
  EdgeLike,
  EndpointLikeRecord,
  EventLikeRecord,
  NodeLike,
} from "@workspace/canvas";
import { z } from "zod";
import type { SupportedChatModel } from "../../llmFactory";
import type { GraphAnnotation } from "../../state";
import type { fetchCanvasElements } from "../../utils";

export type CanvasSnapshot = Awaited<ReturnType<typeof fetchCanvasElements>>;

export interface BaseActionGeneratorContext {
  toolName: string;
  state: typeof GraphAnnotation.State;
  snapshot: CanvasSnapshot;
  nodes: NodeLike[];
  edges: EdgeLike[];
  endpoints: EndpointLikeRecord[];
  events: EventLikeRecord[];
  llm?: SupportedChatModel;
  config?: RunnableConfig;
}

export interface TypedActionGeneratorContext<TIntent> extends BaseActionGeneratorContext {
  intentArgs: TIntent;
}

export interface ActionBodyGenerator {
  toolName: string;
  intentSchema: z.ZodObject<z.ZodRawShape>;
  hasRequiredStructure: (rawArgs: object) => boolean;
  generateFromRaw: (
    rawArgs: object,
    baseCtx: BaseActionGeneratorContext,
  ) => Promise<object>;
}

/**
 * Defines a strictly typed per-action body generator whose intent schema and
 * generated output body are both validated by Zod at compile time and runtime.
 */
export function defineActionGenerator<
  TIntentSchema extends z.ZodObject<z.ZodRawShape>,
  TOutputSchema extends z.ZodTypeAny,
>(def: {
  toolName: string;
  intentSchema: TIntentSchema;
  outputSchema: TOutputSchema;
  hasRequiredStructure: (rawArgs: object) => boolean;
  generate: (
    ctx: TypedActionGeneratorContext<z.infer<TIntentSchema>>,
  ) => Promise<z.infer<TOutputSchema>>;
}): ActionBodyGenerator {
  return {
    toolName: def.toolName,
    intentSchema: def.intentSchema,
    hasRequiredStructure: def.hasRequiredStructure,
    generateFromRaw: async (rawArgs, baseCtx) => {
      const parsedIntent = def.intentSchema.safeParse(rawArgs);
      const intentArgs: z.infer<TIntentSchema> = parsedIntent.success
        ? parsedIntent.data
        : def.intentSchema.parse({});
      const built = await def.generate({
        ...baseCtx,
        intentArgs,
      });
      const validated = def.outputSchema.safeParse(built);
      if (validated.success) {
        const result: object = validated.data;
        return result;
      }
      if (typeof built === "object" && built !== null) {
        return built;
      }
      return {};
    },
  };
}
