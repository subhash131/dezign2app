import {
  langgraphDataSchema,
  nodeDependencyItemInputSchema,
  serviceDataSchema,
  transformerNodeDataSchema,
  transformerPackageImportInputSchema,
  transformerParameterInputSchema,
} from "@workspace/canvas";
import { z } from "zod";
import {
  langGraphAgentDefInputSchema,
  langGraphEdgeInputSchema,
  langGraphInputChannelInputSchema,
  langGraphMemoryInputSchema,
  langGraphMiddlewareInputSchema,
  langGraphOutputChannelInputSchema,
  langGraphStateChannelInputSchema,
  langGraphStepInputSchema,
  langGraphToolInputSchema,
  upsertLangGraphAgentBaseSchema,
} from "../langgraph";
import { upsertLangGraphInvokeStepSchema } from "../langgraphInvokeStep";
import {
  pipelineStepToolSchema,
  upsertEndpointPipelineStepsBaseSchema,
  upsertServiceEndpointBaseSchema,
} from "../pipeline-steps/inputNormalization";
import {
  upsertServiceWebSocketListenerBaseSchema,
  upsertServiceWebSocketListenerSchema,
} from "../websocket";
import {
  WEBRTC_ATTACH_MODES,
  WEBRTC_SIGNALING_TRANSPORTS,
  WEBRTC_TOPOLOGIES,
} from "@workspace/canvas";
import { sliceBackendContext, sliceGraphTopologyContext } from "./canvasSlice";
import {
  formatSingleNodeSchemaContract,
  getAllowedNodePatchKeys,
} from "../nodeSchemaContext";
import { safeParseAuthoritativeNodeData } from "../convexSchemaAdapter";
import {
  extractAnchorDetails,
  findEndpointOnCanvas,
  findNodeByIdOrName,
  hasNonEmptyArrayProp,
  hasNonEmptyStringProp,
  hasObjectProp,
  invokeSemanticGenerator,
  normalizeRoute,
} from "./generatorRuntime";
import { defineActionGenerator, type ActionBodyGenerator } from "./types";
import {
  extractHumanConversationText,
  sanitizeServiceEndpointRoute,
} from "../routeNaming";

// ─── 1. upsert_service ────────────────────────────────────────────────────────

const upsertServiceOutputSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string(),
  description: z.string().optional(),
  techStack: z.enum(["express", "fastapi", "nextjs", "go"]).optional(),
  techVersion: z.enum(["4.x", "0.110.x", "16.x", "1.23"]).optional(),
  port: z.number().optional(),
  interServiceProtocol: z.enum(["http", "grpc"]).optional(),
  cors: z.boolean().optional(),
  enableWebSocket: z.boolean().optional(),
  enableSse: z.boolean().optional(),
  includeHealthEndpoint: z.boolean().optional(),
});

const upsertServiceIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    label: z.string().optional(),
    techStack: z.enum(["express", "fastapi", "nextjs", "go"]).optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertServiceGenerator = defineActionGenerator({
  toolName: "upsert_service",
  intentSchema: upsertServiceIntentSchema,
  outputSchema: upsertServiceOutputSchema,
  hasRequiredStructure: (raw) => hasNonEmptyStringProp(raw, "label"),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const existing = findNodeByIdOrName(nodes, "service", intentArgs.nodeId, intentArgs.label);
    const parsedService = existing
      ? safeParseAuthoritativeNodeData("service", existing.data, serviceDataSchema)
      : undefined;

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_service",
      semanticSchema: upsertServiceOutputSchema.omit({ nodeId: true }),
      systemPrompt:
        "Configure backend API Service metadata (`label`, `techStack`, `port`, `cors`, `enableWebSocket`, `enableSse`, `includeHealthEndpoint`). Never name it webApp.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceBackendContext(nodes, endpoints)}`,
      config,
    });

    return {
      ...(existing ? { nodeId: existing.id } : {}),
      ...semantic,
      label:
        semantic?.label ??
        intentArgs.label ??
        ((parsedService?.success ? parsedService.data.label : undefined) || "API Server"),
      techStack: semantic?.techStack ?? intentArgs.techStack ?? "express",
    };
  },
});

// ─── 2. upsert_service_endpoint ───────────────────────────────────────────────

const upsertServiceEndpointIntentSchema = z
  .object({
    serviceNodeId: z.string().optional(),
    endpointId: z.string().optional(),
    method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).optional(),
    route: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertServiceEndpointGenerator = defineActionGenerator({
  toolName: "upsert_service_endpoint",
  intentSchema: upsertServiceEndpointIntentSchema,
  outputSchema: upsertServiceEndpointBaseSchema,
  hasRequiredStructure: (raw) =>
    (hasNonEmptyStringProp(raw, "serviceNodeId") || hasNonEmptyStringProp(raw, "endpointId")) &&
    (hasNonEmptyArrayProp(raw, "pipelineSteps") ||
      hasNonEmptyArrayProp(raw, "requestBodyFields") ||
      hasNonEmptyArrayProp(raw, "responseBodyFields")),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const matchedService =
      findNodeByIdOrName(nodes, "service", intentArgs.serviceNodeId) ??
      nodes.find((n) => n.type === "service");
    const matchedEp = findEndpointOnCanvas(endpoints, {
      serviceNodeId: matchedService?.id ?? intentArgs.serviceNodeId,
      endpointId: intentArgs.endpointId,
      method: intentArgs.method,
      route: intentArgs.route,
    });

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_service_endpoint",
      semanticSchema: upsertServiceEndpointBaseSchema.omit({
        serviceNodeId: true,
        endpointId: true,
      }),
      systemPrompt:
        "Design the complete backend endpoint contract (`method`, `route`, `summary`, `businessLogic`, `requireAuth`, `requiredRoles`, `headers`, `pathParams`, `queryParams`, `requestBodyFields`, `responseBodyFields`) AND ordered declarative `pipelineSteps[]` (using ONLY valid `tableNodeId`, `databaseId`, `langGraphTargetNodeId`, `storageNodeId`, `brokerNodeId`, `externalNodeId` IDs from context; NO `custom_code`; emit ONLY one `db_operation` per distinct query — never duplicate DB steps; ALWAYS set `type: \"return_response\"` on the final response step, never `db_operation`; include `inputBindings[]` + `outputVariable`). Keep `route` clean for navigation/API calls — never append '-endpoint', '-route', or '-page' unless the user explicitly requested that literal route.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceBackendContext(nodes, endpoints, matchedService?.id)}`,
      config,
    });

    const method =
      semantic?.method ??
      intentArgs.method ??
      (matchedEp?.type === "GET" ||
      matchedEp?.type === "POST" ||
      matchedEp?.type === "PUT" ||
      matchedEp?.type === "PATCH" ||
      matchedEp?.type === "DELETE"
        ? matchedEp.type
        : "POST");
    const userText = extractHumanConversationText(ctx.state);
    const route = sanitizeServiceEndpointRoute(
      normalizeRoute(semantic?.route ?? intentArgs.route ?? matchedEp?.name ?? "/resource"),
      userText,
    );

    return {
      ...(matchedService ? { serviceNodeId: matchedService.id } : {}),
      ...(matchedEp ? { endpointId: matchedEp.id } : intentArgs.endpointId ? { endpointId: intentArgs.endpointId } : {}),
      ...semantic,
      method,
      route,
      pipelineSteps: semantic?.pipelineSteps ?? [
        {
          name: "Return response",
          type: "return_response",
          statusCode: 200,
        },
      ],
    };
  },
});

// ─── 3. upsert_endpoint_pipeline_steps ────────────────────────────────────────

const upsertPipelineStepsIntentSchema = z
  .object({
    serviceNodeId: z.string().optional(),
    endpointId: z.string().optional(),
    method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).optional(),
    route: z.string().optional(),
    mode: z.enum(["replace", "append"]).optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertEndpointPipelineStepsGenerator = defineActionGenerator({
  toolName: "upsert_endpoint_pipeline_steps",
  intentSchema: upsertPipelineStepsIntentSchema,
  outputSchema: upsertEndpointPipelineStepsBaseSchema,
  hasRequiredStructure: (raw) => hasNonEmptyArrayProp(raw, "pipelineSteps"),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const matchedService =
      findNodeByIdOrName(nodes, "service", intentArgs.serviceNodeId) ??
      nodes.find((n) => n.type === "service");
    const matchedEp = findEndpointOnCanvas(endpoints, {
      serviceNodeId: matchedService?.id ?? intentArgs.serviceNodeId,
      endpointId: intentArgs.endpointId,
      method: intentArgs.method,
      route: intentArgs.route,
    });

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_endpoint_pipeline_steps",
      semanticSchema: z.object({
        mode: z.enum(["replace", "append"]).optional(),
        pipelineSteps: z.array(pipelineStepToolSchema).min(1),
      }),
      systemPrompt:
        "Generate ordered declarative `pipelineSteps[]` for this endpoint using ONLY exact `tableNodeId`, `databaseId`, `langGraphTargetNodeId`, `storageNodeId`, `brokerNodeId`, `externalNodeId` from context. Emit ONLY one `db_operation` per distinct query (no duplicate DB steps), set `type: \"return_response\"` on the final response step (never `db_operation`), and include `type`, `name`, `outputVariable`, `inputBindings[]`.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceBackendContext(nodes, endpoints, matchedService?.id)}`,
      config,
    });

    return {
      ...(matchedService ? { serviceNodeId: matchedService.id } : {}),
      ...(matchedEp ? { endpointId: matchedEp.id } : intentArgs.endpointId ? { endpointId: intentArgs.endpointId } : {}),
      ...(intentArgs.method ? { method: intentArgs.method } : {}),
      ...(intentArgs.route
        ? {
            route: sanitizeServiceEndpointRoute(
              normalizeRoute(intentArgs.route),
              extractHumanConversationText(ctx.state),
            ),
          }
        : {}),
      mode: semantic?.mode ?? intentArgs.mode ?? "replace",
      pipelineSteps: semantic?.pipelineSteps ?? [
        { name: "Return response", type: "return_response", statusCode: 200 },
      ],
    };
  },
});

// ─── 4. upsert_langgraph_invoke_step ──────────────────────────────────────────

const upsertLangGraphInvokeStepIntentSchema = z
  .object({
    serviceNodeId: z.string().optional(),
    endpointId: z.string().optional(),
    method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).optional(),
    route: z.string().optional(),
    langGraphTargetNodeId: z.string().optional(),
    action: z.enum(["invoke", "history"]).optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertLangGraphInvokeStepGenerator = defineActionGenerator({
  toolName: "upsert_langgraph_invoke_step",
  intentSchema: upsertLangGraphInvokeStepIntentSchema,
  outputSchema: upsertLangGraphInvokeStepSchema,
  hasRequiredStructure: (raw) =>
    (hasNonEmptyStringProp(raw, "endpointId") || hasNonEmptyStringProp(raw, "route")) &&
    (hasNonEmptyStringProp(raw, "langGraphTargetNodeId") ||
      hasNonEmptyStringProp(raw, "threadIdSource") ||
      hasObjectProp(raw, "messagesConfig")),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const matchedService =
      findNodeByIdOrName(nodes, "service", intentArgs.serviceNodeId) ??
      nodes.find((n) => n.type === "service");
    const matchedEp = findEndpointOnCanvas(endpoints, {
      serviceNodeId: matchedService?.id ?? intentArgs.serviceNodeId,
      endpointId: intentArgs.endpointId,
      method: intentArgs.method,
      route: intentArgs.route,
    });
    const lgNode =
      findNodeByIdOrName(nodes, "langgraph", intentArgs.langGraphTargetNodeId) ??
      nodes.find((n) => n.type === "langgraph");

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_langgraph_invoke_step",
      semanticSchema: upsertLangGraphInvokeStepSchema.omit({
        serviceNodeId: true,
        endpointId: true,
        langGraphTargetNodeId: true,
      }),
      systemPrompt:
        "Configure the `langgraph_invoke` pipeline step (`action`: 'invoke'|'history', `threadIdSource`, `messagesConfig`, `stateMapping`, streaming settings + `targetPageId`, or history pagination).",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceBackendContext(nodes, endpoints, matchedService?.id)}`,
      config,
    });

    return {
      ...(matchedService ? { serviceNodeId: matchedService.id } : {}),
      ...(matchedEp ? { endpointId: matchedEp.id } : intentArgs.endpointId ? { endpointId: intentArgs.endpointId } : {}),
      ...(lgNode ? { langGraphTargetNodeId: lgNode.id } : {}),
      ...semantic,
      action: semantic?.action ?? intentArgs.action ?? "invoke",
      wirePageRef: semantic?.wirePageRef ?? true,
      autoSyncEndpointFields: semantic?.autoSyncEndpointFields ?? true,
      ...(semantic?.method ?? intentArgs.method
        ? { method: semantic?.method ?? intentArgs.method }
        : {}),
      ...(semantic?.route ?? intentArgs.route
        ? {
            route: sanitizeServiceEndpointRoute(
              normalizeRoute(semantic?.route ?? intentArgs.route),
              extractHumanConversationText(ctx.state),
            ),
          }
        : {}),
    };
  },
});

// ─── 5. upsert_transformer ────────────────────────────────────────────────────

const transformerFieldSchema = transformerParameterInputSchema
  .pick({ required: true, isArray: true })
  .extend({ name: z.string(), type: z.string() });

const upsertTransformerOutputSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string().optional(),
  functionName: z.string(),
  description: z.string().optional(),
  scope: z.enum(["global", "local"]).default("global"),
  targetServiceId: z.string().optional(),
  targetWebPageId: z.string().optional(),
  inputSchema: z.array(transformerFieldSchema).optional(),
  returnSchema: z.array(transformerFieldSchema).optional(),
  logicMode: z.enum(["natural_language", "code"]).optional(),
  prompt: z.string().optional(),
  code: z.string().optional(),
  isAsync: z.boolean().optional(),
  customDependencies: z.array(nodeDependencyItemInputSchema).optional(),
  packageImports: z.array(transformerPackageImportInputSchema).optional(),
  attachToTargetNodeId: z.string().optional(),
  attachToTargetHandle: z.string().optional(),
});

const upsertTransformerIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    functionName: z.string().optional(),
    scope: z.enum(["global", "local"]).optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertTransformerGenerator = defineActionGenerator({
  toolName: "upsert_transformer",
  intentSchema: upsertTransformerIntentSchema,
  outputSchema: upsertTransformerOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "functionName") &&
    (hasNonEmptyArrayProp(raw, "inputSchema") || hasNonEmptyStringProp(raw, "prompt") || hasNonEmptyStringProp(raw, "code")),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const existing = findNodeByIdOrName(
      nodes,
      "transformer",
      intentArgs.nodeId,
      intentArgs.functionName,
    );
    const parsedExisting = existing
      ? safeParseAuthoritativeNodeData("transformer", existing.data, transformerNodeDataSchema)
      : undefined;

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_transformer",
      semanticSchema: upsertTransformerOutputSchema.omit({ nodeId: true }),
      systemPrompt:
        "Configure the pure Transformer helper (`functionName`, `inputSchema`, `returnSchema`, `logicMode`, `prompt` or `code`, and optional npm `customDependencies` / `packageImports`). When third-party npm packages are requested (e.g. `uuid`, `lodash-es`, `date-fns`, `slugify`, `zod`), set `logicMode: 'code'`, populate `customDependencies` + `packageImports` (e.g. `packageName: 'uuid'`, `namedImports: ['v4']`), and write real TypeScript body `code` calling the imported symbols (without `import` statements inside `code`).",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceBackendContext(nodes, endpoints)}`,
      config,
    });

    const functionName =
      semantic?.functionName ??
      intentArgs.functionName ??
      ((parsedExisting?.success ? parsedExisting.data.functionName : undefined) || "transformPayload");

    return {
      ...(existing ? { nodeId: existing.id } : {}),
      ...semantic,
      functionName,
      label: semantic?.label ?? functionName,
      scope: semantic?.scope ?? intentArgs.scope ?? "global",
    };
  },
});

// ─── 5b. configure_transformer_packages ─────────────────────────────────────────

const transformerPackageSpecSchema = z.object({
  packageName: z.string(),
  version: z.string().optional(),
  isDev: z.boolean().optional(),
  namedImports: z.array(z.string()).optional(),
  defaultImport: z.string().optional(),
  namespaceImport: z.string().optional(),
  isTypeOnly: z.boolean().optional(),
});

const configureTransformerPackagesOutputSchema = z.object({
  nodeId: z.string().optional(),
  functionName: z.string().optional(),
  action: z.enum(["add", "replace", "remove"]).default("add"),
  packages: z.array(transformerPackageSpecSchema).min(1),
  logicMode: z.enum(["code", "natural_language"]).optional(),
  code: z.string().optional(),
});

const configureTransformerPackagesIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    functionName: z.string().optional(),
    action: z.enum(["add", "replace", "remove"]).optional(),
    packages: z.array(transformerPackageSpecSchema).optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const configureTransformerPackagesGenerator = defineActionGenerator({
  toolName: "configure_transformer_packages",
  intentSchema: configureTransformerPackagesIntentSchema,
  outputSchema: configureTransformerPackagesOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyArrayProp(raw, "packages") &&
    (hasNonEmptyStringProp(raw, "nodeId") || hasNonEmptyStringProp(raw, "functionName")),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const existing = findNodeByIdOrName(
      nodes,
      "transformer",
      intentArgs.nodeId,
      intentArgs.functionName,
    );
    const parsedExisting = existing
      ? safeParseAuthoritativeNodeData("transformer", existing.data, transformerNodeDataSchema)
      : undefined;

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "configure_transformer_packages",
      semanticSchema: configureTransformerPackagesOutputSchema.omit({ nodeId: true }),
      systemPrompt:
        "Configure npm packages and ES/TS imports (`packages`: `packageName`, optional `version`, `namedImports`, `defaultImport`, `namespaceImport`, `isTypeOnly`) for the TransformerNode, and optionally update `code` (`logicMode: 'code'`) to call the imported symbols without writing `import` statements inside `code`.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceBackendContext(nodes, endpoints)}`,
      config,
    });

    const resolvedFunctionName =
      semantic?.functionName ??
      intentArgs.functionName ??
      (parsedExisting?.success ? parsedExisting.data.functionName : undefined);

    return {
      ...(existing ? { nodeId: existing.id } : {}),
      ...(resolvedFunctionName ? { functionName: resolvedFunctionName } : {}),
      action: semantic?.action ?? intentArgs.action ?? "add",
      packages:
        semantic?.packages && semantic.packages.length > 0
          ? semantic.packages
          : intentArgs.packages || [],
      ...(semantic?.logicMode ? { logicMode: semantic.logicMode } : {}),
      ...(semantic?.code ? { code: semantic.code } : {}),
    };
  },
});

// ─── 5c. search_npm_packages ──────────────────────────────────────────────────

const searchNpmPackagesSchema = z.object({
  query: z.string(),
  limit: z.number().int().min(1).max(20).optional(),
});

const searchNpmPackagesIntentSchema = z
  .object({
    query: z.string().optional(),
    limit: z.number().int().min(1).max(20).optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const searchNpmPackagesGenerator = defineActionGenerator({
  toolName: "search_npm_packages",
  intentSchema: searchNpmPackagesIntentSchema,
  outputSchema: searchNpmPackagesSchema,
  hasRequiredStructure: (raw) => hasNonEmptyStringProp(raw, "query"),
  generate: async ({ intentArgs }) => ({
    query: String(intentArgs.query || intentArgs.intent || "").trim(),
    ...(typeof intentArgs.limit === "number" ? { limit: intentArgs.limit } : {}),
  }),
});

// ─── 6. upsert_langgraph_agent ────────────────────────────────────────────────

const upsertLangGraphAgentIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    label: z.string().optional(),
    checkpointer: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertLangGraphAgentGenerator = defineActionGenerator({
  toolName: "upsert_langgraph_agent",
  intentSchema: upsertLangGraphAgentIntentSchema,
  outputSchema: upsertLangGraphAgentBaseSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "label") &&
    (hasNonEmptyArrayProp(raw, "graphSteps") || hasNonEmptyStringProp(raw, "systemPrompt")),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const existing =
      findNodeByIdOrName(nodes, "langgraph", intentArgs.nodeId, intentArgs.label) ??
      nodes.find((n) => n.type === "langgraph");
    const parsedExisting = existing
      ? safeParseAuthoritativeNodeData("langgraph", existing.data, langgraphDataSchema)
      : undefined;

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_langgraph_agent",
      semanticSchema: upsertLangGraphAgentBaseSchema.omit({ nodeId: true }),
      systemPrompt:
        "Design the LangGraph AI Agent (`label`, `provider`, `model`, `systemPrompt`, `checkpointer`, `stateChannels[]`, `inputChannels[]`, `outputChannels[]`, `graphSteps[]`, `graphEdges[]` from START to END, `toolDefinitions[]`).",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceBackendContext(nodes, endpoints)}`,
      config,
    });

    return {
      ...(existing ? { nodeId: existing.id } : {}),
      ...semantic,
      label:
        semantic?.label ??
        intentArgs.label ??
        ((parsedExisting?.success ? parsedExisting.data.label : undefined) || "AI Agent"),
      checkpointer: semantic?.checkpointer ?? intentArgs.checkpointer ?? "postgres",
    };
  },
});

// ─── 7. upsert_langgraph_studio_graph ─────────────────────────────────────────

const studioGraphOutputSchema = z.object({
  nodeId: z.string(),
  graphSteps: z.array(langGraphStepInputSchema).optional(),
  graphEdges: z.array(langGraphEdgeInputSchema).optional(),
  stateChannels: z.array(langGraphStateChannelInputSchema).optional(),
  inputChannels: z.array(langGraphInputChannelInputSchema).optional(),
  outputChannels: z.array(langGraphOutputChannelInputSchema).optional(),
  customReducers: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string(),
        code: z.string(),
        description: z.string().optional(),
      }),
    )
    .optional(),
  customLlmNodes: z
    .array(
      z.object({
        id: z.string().optional(),
        label: z.string(),
        provider: z.string(),
        model: z.string(),
        temperature: z.number().optional(),
        maxTokens: z.number().optional(),
      }),
    )
    .optional(),
  toolDefinitions: z.array(langGraphToolInputSchema).optional(),
  middlewareDefinitions: z.array(langGraphMiddlewareInputSchema).optional(),
  memoryDefinitions: z.array(langGraphMemoryInputSchema).optional(),
  agentDefinitions: z.array(langGraphAgentDefInputSchema).optional(),
});

const studioGraphIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertLangGraphStudioGraphGenerator = defineActionGenerator({
  toolName: "upsert_langgraph_studio_graph",
  intentSchema: studioGraphIntentSchema,
  outputSchema: studioGraphOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "nodeId") &&
    (hasNonEmptyArrayProp(raw, "graphSteps") || hasNonEmptyArrayProp(raw, "graphEdges")),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const lgNode =
      findNodeByIdOrName(nodes, "langgraph", intentArgs.nodeId) ??
      nodes.find((n) => n.type === "langgraph");

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_langgraph_studio_graph",
      semanticSchema: studioGraphOutputSchema.omit({ nodeId: true }),
      systemPrompt:
        "Configure the LangGraphStudioView inner workflow (`graphSteps[]`, `graphEdges[]`, `stateChannels[]`, `inputChannels[]`, `outputChannels[]`, `toolDefinitions[]`, `middlewareDefinitions[]`).",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceBackendContext(nodes, endpoints)}`,
      config,
    });

    return {
      nodeId: lgNode?.id ?? intentArgs.nodeId ?? "",
      ...semantic,
    };
  },
});

// ─── 8. connect_graph_nodes ───────────────────────────────────────────────────

const connectNodesOutputSchema = z.object({
  sourceNodeId: z.string(),
  targetNodeId: z.string(),
  sourceHandle: z.string().optional(),
  targetHandle: z.string().optional(),
  sequenceOrder: z.number().optional(),
});

const connectNodesIntentSchema = z
  .object({
    sourceNodeId: z.string().optional(),
    targetNodeId: z.string().optional(),
    sourceHandle: z.string().optional(),
    targetHandle: z.string().optional(),
    sequenceOrder: z.number().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const connectGraphNodesGenerator = defineActionGenerator({
  toolName: "connect_graph_nodes",
  intentSchema: connectNodesIntentSchema,
  outputSchema: connectNodesOutputSchema,
  hasRequiredStructure: (raw) => {
    if (
      !hasNonEmptyStringProp(raw, "sourceNodeId") ||
      !hasNonEmptyStringProp(raw, "targetNodeId") ||
      !hasNonEmptyStringProp(raw, "sourceHandle") ||
      !hasNonEmptyStringProp(raw, "targetHandle")
    ) {
      return false;
    }
    const rec = raw as Record<string, unknown>;
    return rec.sourceNodeId !== rec.targetNodeId;
  },
  generate: async (ctx) => {
    const { intentArgs, nodes, edges, endpoints, events, llm, config } = ctx;
    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "connect_graph_nodes",
      semanticSchema: connectNodesOutputSchema,
      systemPrompt:
        "Resolve exact `sourceNodeId`, `targetNodeId`, `sourceHandle`, and `targetHandle` using canonical handle IDs from the canvas topology:\n- NEVER connect a node to itself (e.g. NEVER wire a `webPage` action `events-<actId>` to the same page's `page-in` handle — auth/navigation/state updates are declarative `actionSteps[]` inside `upsert_web_page_action`).\n- WebApp -> WebPage: `sourceNodeId` is the `webApp` node ID, `sourceHandle` is the exact `zone.handleId` (e.g. `public-in`, `private-in`, `protected-in`), `targetNodeId` is the `webPage` node ID, and `targetHandle` is `page-in` (NEVER pass a `sec-...` section ID as a node ID).\n- WebPage action -> Service endpoint: `events-<actId>` -> `endpoint-in-<epId>`.\n- WebPage action -> WebSocket client emit: `sourceNodeId` is the `webPage` ID, `sourceHandle` is `events-<actId>`, `targetNodeId` is the `websocket` ID, `targetHandle` is `ws-client-emit-in-<clientEmitterId>`.\n- WebSocket client listen -> WebPage subscription: `ws-client-listen-out-<clientListenerId>` -> `ws-client-listen-in-<wlId>`.\n- WebSocket internal flow: client emit -> server listen (`ws-client-emit-out-<ceId>` -> `ws-listen-in-<lsId>`); server emit -> client listen (`ws-emit-out-<emId>` -> `ws-client-listen-in-<clId>`).\n- WebSocket server listener -> host Service: `ws-listen-out-<lsId>` -> `ws-listen-in-wsl-<wsId>-<lsId>`.\n- Service endpoint -> WebSocket emit/node: `endpoint-out-<epId>` -> `ws-emit-in-<emId>` or `ws-node-in` (ServiceNode has NO `service-out`).\n- Other canonical handles: `auth-out`->`auth-in`, `store-field-out-<fId>`->`section-state-in-<secId>-<stId>`, `events-<actId>`->`store-field-in-<fId>`, `func-out-<op>`->`endpoint-in-<epId>`, `endpoint-out-<epId>`->`database-target`, `langgraph-out`->`endpoint-in-<epId>`, `ref-out`->`rtc-right-in-<rtcId>`, `topics:out:<tId>`->`consumedEvents-in-<evId>`, `publishedEvents-out-<evId>`->`topics:in:<tId>`.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceGraphTopologyContext(nodes, edges, endpoints, events)}`,
      config,
    });

    return {
      sourceNodeId: semantic?.sourceNodeId ?? intentArgs.sourceNodeId ?? "",
      targetNodeId: semantic?.targetNodeId ?? intentArgs.targetNodeId ?? "",
      ...(semantic?.sourceHandle ?? intentArgs.sourceHandle
        ? { sourceHandle: semantic?.sourceHandle ?? intentArgs.sourceHandle }
        : {}),
      ...(semantic?.targetHandle ?? intentArgs.targetHandle
        ? { targetHandle: semantic?.targetHandle ?? intentArgs.targetHandle }
        : {}),
      ...(semantic?.sequenceOrder ?? intentArgs.sequenceOrder
        ? { sequenceOrder: semantic?.sequenceOrder ?? intentArgs.sequenceOrder }
        : {}),
    };
  },
});

// ─── 9. delete_graph_edge ─────────────────────────────────────────────────────

const deleteEdgeOutputSchema = z.object({
  edgeId: z.string(),
});

const deleteEdgeIntentSchema = z
  .object({
    edgeId: z.string().optional(),
    sourceNodeId: z.string().optional(),
    targetNodeId: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const deleteGraphEdgeGenerator = defineActionGenerator({
  toolName: "delete_graph_edge",
  intentSchema: deleteEdgeIntentSchema,
  outputSchema: deleteEdgeOutputSchema,
  hasRequiredStructure: (raw) => hasNonEmptyStringProp(raw, "edgeId"),
  generate: async (ctx) => {
    const { intentArgs, nodes, edges, endpoints, events, llm, config } = ctx;
    const matchedByEndpoints =
      !intentArgs.edgeId && intentArgs.sourceNodeId && intentArgs.targetNodeId
        ? edges.find(
            (e) =>
              e.source === intentArgs.sourceNodeId && e.target === intentArgs.targetNodeId,
          )
        : undefined;
    if (intentArgs.edgeId || matchedByEndpoints) {
      return { edgeId: intentArgs.edgeId ?? matchedByEndpoints?.id ?? "" };
    }

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "delete_graph_edge",
      semanticSchema: deleteEdgeOutputSchema,
      systemPrompt: "Select the exact `edgeId` from Existing Edges to remove.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceGraphTopologyContext(nodes, edges, endpoints, events)}`,
      config,
    });
    return { edgeId: semantic?.edgeId ?? "" };
  },
});

// ─── 10. patch_node_data ──────────────────────────────────────────────────────

const patchNodeDataOutputSchema = z.object({
  nodeId: z.string(),
  dataPatch: z.record(z.unknown()),
});

const patchNodeDataIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    label: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const patchNodeDataGenerator = defineActionGenerator({
  toolName: "patch_node_data",
  intentSchema: patchNodeDataIntentSchema,
  outputSchema: patchNodeDataOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "nodeId") && hasObjectProp(raw, "dataPatch"),
  generate: async (ctx) => {
    const { intentArgs, nodes, edges, endpoints, events, llm, config } = ctx;
    if (nodes.length === 0) {
      return {
        nodeId: intentArgs.nodeId ?? "",
        dataPatch: {},
      };
    }

    const targetNode = intentArgs.nodeId
      ? nodes.find((n) => n.id === intentArgs.nodeId)
      : intentArgs.label
        ? nodes.find(
            (n) =>
              typeof n.data?.label === "string" &&
              n.data.label.trim().toLowerCase() === intentArgs.label?.trim().toLowerCase(),
          )
        : undefined;

    if (intentArgs.nodeId && !targetNode) {
      return {
        nodeId: intentArgs.nodeId,
        dataPatch: {},
      };
    }

    const targetDataPreview = targetNode?.data
      ? `\nTarget Node Current Data (${targetNode.id}, type=${targetNode.type}):\n${JSON.stringify(targetNode.data).slice(0, 3500)}`
      : "";
    const targetSchemaContract = targetNode?.type
      ? formatSingleNodeSchemaContract(targetNode.type, 2400)
      : null;
    const schemaGuidance = targetSchemaContract
      ? `\n\nAllowed target node schema fields:\n${targetSchemaContract}`
      : "";
    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "patch_node_data",
      semanticSchema: patchNodeDataOutputSchema,
      systemPrompt:
        `Build the exact \`nodeId\` (MUST be an existing node ID from Existing Canvas Nodes — never invent a new ID) and minimal \`dataPatch\` object using ONLY valid schema fields of the target node. NEVER include meta-keys like \`intent\` inside \`dataPatch\`. If no matching existing node exists on the canvas, return an empty \`nodeId\` (\`""\`). Do NOT replace whole \`sections[]\` blindly if preserving existing sections/actions, and do NOT use \`patch_node_data\` for edge wiring.${schemaGuidance}`,
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}${targetDataPreview}\n\n${sliceGraphTopologyContext(nodes, edges, endpoints, events)}`,
      config,
    });

    const verifiedSemanticNodeId =
      semantic?.nodeId && nodes.some((n) => n.id === semantic.nodeId)
        ? semantic.nodeId
        : undefined;
    const resolvedTargetType =
      targetNode?.type ??
      (verifiedSemanticNodeId
        ? nodes.find((n) => n.id === verifiedSemanticNodeId)?.type
        : undefined);
    const rawPatch: Record<string, unknown> = { ...(semantic?.dataPatch ?? {}) };
    if (
      "intent" in rawPatch &&
      (!resolvedTargetType || !getAllowedNodePatchKeys(resolvedTargetType).has("intent"))
    ) {
      delete rawPatch.intent;
    }

    return {
      nodeId: targetNode?.id ?? verifiedSemanticNodeId ?? intentArgs.nodeId ?? "",
      dataPatch: rawPatch,
    };
  },
});

// ─── 11. remove_graph_element ─────────────────────────────────────────────────

const removeElementOutputSchema = z.object({
  nodeId: z.string().optional(),
  edgeId: z.string().optional(),
});

const removeElementIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    edgeId: z.string().optional(),
    label: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const removeGraphElementGenerator = defineActionGenerator({
  toolName: "remove_graph_element",
  intentSchema: removeElementIntentSchema,
  outputSchema: removeElementOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "nodeId") || hasNonEmptyStringProp(raw, "edgeId"),
  generate: async (ctx) => {
    const { intentArgs, nodes, edges, endpoints, events, llm, config } = ctx;
    if (intentArgs.nodeId || intentArgs.edgeId) {
      return {
        ...(intentArgs.nodeId ? { nodeId: intentArgs.nodeId } : {}),
        ...(intentArgs.edgeId ? { edgeId: intentArgs.edgeId } : {}),
      };
    }

    const refs = ctx.state.referencedEntities ?? [];
    const hasExplicitNodeRef = refs.some((r) => r.kind === "node");
    const hasChildOnlyRef = refs.some((r) => r.kind !== "node");
    if (hasChildOnlyRef && !hasExplicitNodeRef) {
      return {};
    }

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "remove_graph_element",
      semanticSchema: removeElementOutputSchema,
      systemPrompt:
        "Select the exact `nodeId` or `edgeId` to remove from the graph. NEVER select a parent `nodeId` if the user only asked to remove a sub-item inside it (such as a section action, button, endpoint, step, or column).",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceGraphTopologyContext(nodes, edges, endpoints, events)}`,
      config,
    });
    return semantic ?? {};
  },
});

export const connectWebPageToZoneGenerator = defineActionGenerator({
  toolName: "connect_web_page_to_zone",
  intentSchema: z
    .object({
      webPageNodeId: z.string().optional(),
      zone: z.string().optional(),
      webAppNodeId: z.string().optional(),
      intent: z.string().optional(),
    })
    .passthrough(),
  outputSchema: z.object({
    webPageNodeId: z.string(),
    zone: z.string(),
    webAppNodeId: z.string().optional(),
  }),
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "webPageNodeId") && hasNonEmptyStringProp(raw, "zone"),
  generate: async (ctx) => {
    const { intentArgs, nodes, edges, endpoints, events, llm, config } = ctx;
    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "connect_web_page_to_zone",
      semanticSchema: z.object({
        webPageNodeId: z.string(),
        zone: z.string(),
        webAppNodeId: z.string().optional(),
      }),
      systemPrompt:
        "Connect a WebApp zone (source) to a WebPage (target, handle `'page-in'`). Pick the exact `zone.handleId` from `WebApp Zones` (e.g. `'zone-...-in'`, `'protected-in'`, `'private-in'`, `'public-in'`; NEVER a `'sec-...'` section ID) for `zone`, the target `webPage` node ID (or route) for `webPageNodeId`, and optional `webAppNodeId`.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceGraphTopologyContext(nodes, edges, endpoints, events)}`,
      config,
    });
    const resolvedWebApp =
      findNodeByIdOrName(
        nodes,
        "webApp",
        semantic?.webAppNodeId ?? intentArgs.webAppNodeId,
      ) ?? nodes.find((n) => n.type === "webApp");
    const webAppNodeId =
      resolvedWebApp?.id ?? semantic?.webAppNodeId ?? intentArgs.webAppNodeId;
    return {
      webPageNodeId: semantic?.webPageNodeId ?? intentArgs.webPageNodeId ?? "",
      zone: semantic?.zone ?? intentArgs.zone ?? "",
      ...(webAppNodeId ? { webAppNodeId } : {}),
    };
  },
});

export const runTransformerTestsGenerator = defineActionGenerator({
  toolName: "run_transformer_tests",
  intentSchema: z
    .object({
      nodeId: z.string().optional(),
      functionName: z.string().optional(),
      saveResults: z.boolean().optional(),
    })
    .passthrough(),
  outputSchema: z.object({
    nodeId: z.string().optional(),
    functionName: z.string().optional(),
    saveResults: z.boolean().optional(),
  }),
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "nodeId") || hasNonEmptyStringProp(raw, "functionName"),
  generate: async ({ intentArgs, nodes }) => {
    const existing = findNodeByIdOrName(
      nodes,
      "transformer",
      intentArgs.nodeId,
      intentArgs.functionName,
    );
    return {
      ...(existing ? { nodeId: existing.id } : intentArgs.nodeId ? { nodeId: intentArgs.nodeId } : {}),
      ...(intentArgs.functionName ? { functionName: intentArgs.functionName } : {}),
      ...(intentArgs.saveResults !== undefined ? { saveResults: intentArgs.saveResults } : {}),
    };
  },
});

export const updateTransformerFunctionGenerator = defineActionGenerator({
  toolName: "update_transformer_function",
  intentSchema: z
    .object({
      nodeId: z.string().optional(),
      functionName: z.string().optional(),
      functionBody: z.string().optional(),
      intent: z.string().optional(),
    })
    .passthrough(),
  outputSchema: z.object({
    nodeId: z.string().optional(),
    functionName: z.string().optional(),
    functionBody: z.string(),
    isAsync: z.boolean().optional(),
  }),
  hasRequiredStructure: (raw) =>
    (hasNonEmptyStringProp(raw, "nodeId") || hasNonEmptyStringProp(raw, "functionName")) &&
    hasNonEmptyStringProp(raw, "functionBody"),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const existing = findNodeByIdOrName(
      nodes,
      "transformer",
      intentArgs.nodeId,
      intentArgs.functionName,
    );
    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "update_transformer_function",
      semanticSchema: z.object({
        functionBody: z.string(),
        isAsync: z.boolean().optional(),
      }),
      systemPrompt:
        "Write ONLY the inner TypeScript function body (`functionBody`) matching the TransformerNode's existing `inputSchema` and `returnSchema` (no `import`, `export interface`, or `export function`).",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceBackendContext(nodes, endpoints)}`,
      config,
    });
    return {
      ...(existing ? { nodeId: existing.id } : intentArgs.nodeId ? { nodeId: intentArgs.nodeId } : {}),
      ...(intentArgs.functionName ? { functionName: intentArgs.functionName } : {}),
      functionBody: semantic?.functionBody ?? intentArgs.functionBody ?? "return {};",
      ...(semantic?.isAsync !== undefined ? { isAsync: semantic.isAsync } : {}),
    };
  },
});

const upsertWebSocketOutputSchema = z
  .object({
    nodeId: z.string().optional(),
    label: z.string(),
    description: z.string().optional(),
    attachMode: z.enum(["attach", "standalone"]).optional(),
    hostServiceNodeId: z.string().optional(),
    standalonePort: z.union([z.number(), z.string()]).optional(),
    engine: z.enum(["socket.io", "ws"]).optional(),
    path: z.string().optional(),
    namespace: z.string().optional(),
    adapter: z.enum(["memory", "redis", "custom"]).optional(),
    corsOrigin: z.string().optional(),
    serverConfig: z.record(z.unknown()).optional(),
    clientConfig: z.record(z.unknown()).optional(),
    emitters: z.array(z.record(z.unknown())).optional(),
    listeners: z.array(z.record(z.unknown())).optional(),
    clientEmitters: z.array(z.record(z.unknown())).optional(),
    clientListeners: z.array(z.record(z.unknown())).optional(),
  })
  .passthrough();

export const upsertWebSocketGenerator = defineActionGenerator({
  toolName: "upsert_websocket",
  intentSchema: z
    .object({
      nodeId: z.string().optional(),
      label: z.string().optional(),
      hostServiceNodeId: z.string().optional(),
      engine: z.enum(["socket.io", "ws"]).optional(),
      attachMode: z.enum(["attach", "standalone"]).optional(),
      intent: z.string().optional(),
    })
    .passthrough(),
  outputSchema: upsertWebSocketOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "label") &&
    (hasNonEmptyArrayProp(raw, "emitters") ||
      hasNonEmptyArrayProp(raw, "listeners") ||
      hasNonEmptyArrayProp(raw, "clientEmitters") ||
      hasNonEmptyArrayProp(raw, "clientListeners") ||
      hasObjectProp(raw, "serverConfig") ||
      hasObjectProp(raw, "clientConfig")),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const existing = findNodeByIdOrName(nodes, "websocket", intentArgs.nodeId, intentArgs.label);
    const hostService =
      findNodeByIdOrName(nodes, "service", intentArgs.hostServiceNodeId) ??
      nodes.find((n) => n.type === "service");

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_websocket",
      semanticSchema: upsertWebSocketOutputSchema.omit({ nodeId: true }),
      systemPrompt:
        "Configure or update a WebSocketNode (`label`, `engine`: 'socket.io'|'ws', `attachMode`: 'attach'|'standalone', `hostServiceNodeId`, `serverConfig`, `clientConfig`, plus `emitters[]`, `listeners[]` with `pipelineSteps[]`, `clientEmitters[]`, and `clientListeners[]` with `pipelineSteps[]`). When renaming or updating an existing emitter/listener item, ALWAYS include its existing `id` (and optional `previousName`) alongside the updated `name` so its handle, `pipelineSteps[]`, and edges are preserved in place.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceBackendContext(nodes, endpoints, hostService?.id)}`,
      config,
    });

    return {
      ...(existing ? { nodeId: existing.id } : {}),
      ...(hostService ? { hostServiceNodeId: hostService.id } : {}),
      ...semantic,
      label:
        semantic?.label ??
        intentArgs.label ??
        (typeof existing?.data?.label === "string" ? existing.data.label : "Realtime WebSocket"),
    };
  },
});

export const upsertServiceWebSocketListenerGenerator = defineActionGenerator({
  toolName: "upsert_service_websocket_listener",
  intentSchema: z
    .object({
      serviceNodeId: z.string().optional(),
      listenerId: z.string().optional(),
      name: z.string().optional(),
      websocketNodeId: z.string().optional(),
      websocketListenerId: z.string().optional(),
      intent: z.string().optional(),
    })
    .passthrough(),
  outputSchema: upsertServiceWebSocketListenerSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "serviceNodeId") &&
    hasNonEmptyStringProp(raw, "name"),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const matchedService =
      findNodeByIdOrName(nodes, "service", intentArgs.serviceNodeId) ??
      nodes.find((n) => n.type === "service");

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_service_websocket_listener",
      semanticSchema: upsertServiceWebSocketListenerBaseSchema.omit({
        serviceNodeId: true,
        listenerId: true,
      }),
      systemPrompt:
        "Configure a ServiceNode WebSocket listener (`name`, `engine`, `listenerMode`, `namespace`, `rooms`, `ackEnabled`, `websocketNodeId`, `websocketListenerId`, `payloadFields[]`, and ordered declarative `pipelineSteps[]` with `inputBindings[]`).",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceBackendContext(nodes, endpoints, matchedService?.id)}`,
      config,
    });

    return {
      serviceNodeId: matchedService?.id ?? intentArgs.serviceNodeId ?? "",
      ...(intentArgs.listenerId ? { listenerId: intentArgs.listenerId } : {}),
      ...semantic,
      name: semantic?.name ?? intentArgs.name ?? "message",
    };
  },
});

const upsertWebRtcOutputSchema = z
  .object({
    nodeId: z.string().optional(),
    label: z.string(),
    description: z.string().optional(),
    hostServiceNodeId: z.string().optional(),
    topology: z.enum(WEBRTC_TOPOLOGIES).optional(),
    signalingTransport: z.enum(WEBRTC_SIGNALING_TRANSPORTS).optional(),
    attachMode: z.enum(WEBRTC_ATTACH_MODES).optional(),
    standalonePort: z.union([z.number(), z.string()]).optional(),
    path: z.string().optional(),
    rtcServerConfig: z.record(z.unknown()).optional(),
    rtcClientConfig: z.record(z.unknown()).optional(),
    rtcEmitters: z.array(z.record(z.unknown())).optional(),
    rtcListeners: z.array(z.record(z.unknown())).optional(),
    rtcClientEmitters: z.array(z.record(z.unknown())).optional(),
    rtcClientListeners: z.array(z.record(z.unknown())).optional(),
  })
  .passthrough();

export const upsertWebRtcGenerator = defineActionGenerator({
  toolName: "upsert_webrtc",
  intentSchema: z
    .object({
      nodeId: z.string().optional(),
      label: z.string().optional(),
      hostServiceNodeId: z.string().optional(),
      topology: z.enum(WEBRTC_TOPOLOGIES).optional(),
      signalingTransport: z.enum(WEBRTC_SIGNALING_TRANSPORTS).optional(),
      attachMode: z.enum(WEBRTC_ATTACH_MODES).optional(),
      intent: z.string().optional(),
    })
    .passthrough(),
  outputSchema: upsertWebRtcOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "label") &&
    (hasNonEmptyArrayProp(raw, "rtcEmitters") ||
      hasNonEmptyArrayProp(raw, "rtcListeners") ||
      hasNonEmptyArrayProp(raw, "rtcClientEmitters") ||
      hasNonEmptyArrayProp(raw, "rtcClientListeners") ||
      hasObjectProp(raw, "rtcServerConfig") ||
      hasObjectProp(raw, "rtcClientConfig")),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const existing = findNodeByIdOrName(nodes, "webrtc", intentArgs.nodeId, intentArgs.label);
    const hostService =
      findNodeByIdOrName(nodes, "service", intentArgs.hostServiceNodeId) ??
      nodes.find((n) => n.type === "service");

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_webrtc",
      semanticSchema: upsertWebRtcOutputSchema.omit({ nodeId: true }),
      systemPrompt:
        "Configure or update a WebRtcNode (`label`, `topology`: 'mesh'|'sfu', `signalingTransport`: 'websocket'|'http-sse', `attachMode`: 'attach'|'standalone', `hostServiceNodeId`, `rtcServerConfig`, `rtcClientConfig`, plus `rtcEmitters[]`, `rtcListeners[]` with `pipelineSteps[]`, `rtcClientEmitters[]`, and `rtcClientListeners[]`). Preserve existing IDs when renaming items.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceBackendContext(nodes, endpoints, hostService?.id)}`,
      config,
    });

    return {
      ...(existing ? { nodeId: existing.id } : {}),
      ...(hostService ? { hostServiceNodeId: hostService.id } : {}),
      ...semantic,
      label:
        semantic?.label ??
        intentArgs.label ??
        (typeof existing?.data?.label === "string" ? existing.data.label : "Realtime WebRTC"),
    };
  },
});

const upsertServiceWebRtcListenerBaseOutputSchema = z
  .object({
    serviceNodeId: z.string(),
    listenerId: z.string().optional(),
    name: z.string(),
    signalingTransport: z.enum(WEBRTC_SIGNALING_TRANSPORTS).optional(),
    webrtcNodeId: z.string().optional(),
    webrtcListenerId: z.string().optional(),
    rooms: z.array(z.string()).optional(),
    dataChannelLabel: z.string().optional(),
    payloadFields: z.array(z.record(z.unknown())).optional(),
    pipelineSteps: z.array(z.record(z.unknown())).optional(),
  })
  .passthrough();

export const upsertServiceWebRtcListenerGenerator = defineActionGenerator({
  toolName: "upsert_service_webrtc_listener",
  intentSchema: z
    .object({
      serviceNodeId: z.string().optional(),
      listenerId: z.string().optional(),
      name: z.string().optional(),
      webrtcNodeId: z.string().optional(),
      webrtcListenerId: z.string().optional(),
      intent: z.string().optional(),
    })
    .passthrough(),
  outputSchema: upsertServiceWebRtcListenerBaseOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "serviceNodeId") &&
    hasNonEmptyStringProp(raw, "name"),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const matchedService =
      findNodeByIdOrName(nodes, "service", intentArgs.serviceNodeId) ??
      nodes.find((n) => n.type === "service");

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_service_webrtc_listener",
      semanticSchema: upsertServiceWebRtcListenerBaseOutputSchema.omit({
        serviceNodeId: true,
        listenerId: true,
      }),
      systemPrompt:
        "Configure a ServiceNode WebRTC signaling listener (`name`, `signalingTransport`, `webrtcNodeId`, `webrtcListenerId`, `rooms`, `dataChannelLabel`, `payloadFields[]`, and ordered declarative `pipelineSteps[]`).",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceBackendContext(nodes, endpoints, matchedService?.id)}`,
      config,
    });

    return {
      serviceNodeId: matchedService?.id ?? intentArgs.serviceNodeId ?? "",
      ...(intentArgs.listenerId ? { listenerId: intentArgs.listenerId } : {}),
      ...semantic,
      name: semantic?.name ?? intentArgs.name ?? "offer",
    };
  },
});

export const BACKEND_LANGGRAPH_EDIT_GENERATORS: ActionBodyGenerator[] = [
  upsertServiceGenerator,
  upsertServiceEndpointGenerator,
  upsertEndpointPipelineStepsGenerator,
  upsertLangGraphInvokeStepGenerator,
  upsertTransformerGenerator,
  updateTransformerFunctionGenerator,
  configureTransformerPackagesGenerator,
  searchNpmPackagesGenerator,
  runTransformerTestsGenerator,
  upsertWebSocketGenerator,
  upsertServiceWebSocketListenerGenerator,
  upsertWebRtcGenerator,
  upsertServiceWebRtcListenerGenerator,
  upsertLangGraphAgentGenerator,
  upsertLangGraphStudioGraphGenerator,
  connectGraphNodesGenerator,
  connectWebPageToZoneGenerator,
  deleteGraphEdgeGenerator,
  patchNodeDataGenerator,
  removeGraphElementGenerator,
];
