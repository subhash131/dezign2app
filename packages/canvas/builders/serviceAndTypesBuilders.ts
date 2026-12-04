import { getDefaultNodeEnvVars } from "../constants/envVars";
import { generateCanvasId, toFolderName } from "../naming";
import type { CustomTypeField, CustomTypeItem } from "../types/custom-types";
import type { NodeLike } from "./types";
import { allocateNextPort } from "./ports";

export function buildServiceData(input: {
  label: string;
  description?: string;
  techStack?: "express" | "fastapi" | "nextjs" | "go";
  techVersion?: "4.x" | "0.110.x" | "16.x" | "1.23";
  port?: string | number;
  grpcPort?: string;
  interServiceProtocol?: "http" | "grpc";
  cors?: boolean;
  corsOrigins?: string;
  enableWebSocket?: boolean;
  enableSse?: boolean;
  existingNodes?: readonly NodeLike[];
}) {
  const techStack = input.techStack || "express";
  const defaultVersionMap = {
    express: "4.x",
    fastapi: "0.110.x",
    nextjs: "16.x",
    go: "1.23",
  } as const;
  const port = allocateNextPort(input.existingNodes ?? [], "service", input.port);

  return {
    label: input.label || "Service",
    serviceFolder: toFolderName(input.label || "service"),
    ...(input.description ? { description: input.description } : {}),
    techStack,
    techVersion: input.techVersion || defaultVersionMap[techStack],
    port,
    ...(input.grpcPort ? { grpcPort: input.grpcPort } : {}),
    interServiceProtocol: input.interServiceProtocol || ("http" as const),
    cors: input.cors ?? true,
    ...(input.corsOrigins ? { corsOrigins: input.corsOrigins } : {}),
    ...(input.enableWebSocket !== undefined ? { enableWebSocket: input.enableWebSocket } : {}),
    ...(input.enableSse !== undefined ? { enableSse: input.enableSse } : {}),
    envVars: getDefaultNodeEnvVars("service", {
      port,
      grpcPort: input.grpcPort,
      interServiceProtocol: input.interServiceProtocol,
    }),
  };
}

export function buildDefaultHealthEndpoint(nodeId: string, existingEndpointId?: string) {
  const endpointId = existingEndpointId || generateCanvasId("ep");
  const data = {
    id: endpointId,
    name: "/health",
    type: "GET",
    summary: "Health check endpoint",
    headers: [],
    pathParams: [],
    queryParams: [],
    requestBody: { id: generateCanvasId("req"), fields: [] },
    responseBody: {
      id: generateCanvasId("res"),
      fields: [
        { id: generateCanvasId("f"), name: "status", type: "string", required: true },
        { id: generateCanvasId("f"), name: "uptime", type: "number", required: true },
      ],
    },
    pipelineSteps: [
      {
        id: generateCanvasId("step"),
        name: "Health OK",
        type: "return_response" as const,
        enabled: true,
        statusCode: 200,
      },
    ],
  };
  return {
    ...data,
    nodeId,
    data,
  };
}

export function buildTransformerData(input: {
  label?: string;
  functionName: string;
  description?: string;
  scope?: "global" | "local";
  targetServiceId?: string;
  targetWebPageId?: string;
  targetActionIds?: string[];
  targetEndpointIds?: string[];
  inputSchema?: Array<{ id?: string; name: string; type: string; required?: boolean; isArray?: boolean; description?: string }>;
  returnSchema?: Array<{ id?: string; name: string; type: string; required?: boolean; isArray?: boolean; description?: string }>;
  logicMode?: "natural_language" | "code";
  prompt?: string;
  code?: string;
  isAsync?: boolean;
}) {
  return {
    label: input.label || input.functionName,
    functionName: input.functionName,
    ...(input.description ? { description: input.description } : {}),
    scope: input.scope || ("global" as const),
    ...(input.targetServiceId ? { targetServiceId: input.targetServiceId } : {}),
    ...(input.targetWebPageId ? { targetWebPageId: input.targetWebPageId } : {}),
    ...(input.targetActionIds ? { targetActionIds: input.targetActionIds } : {}),
    ...(input.targetEndpointIds ? { targetEndpointIds: input.targetEndpointIds } : {}),
    inputSchema: (input.inputSchema || []).map((f) => ({
      id: f.id || generateCanvasId("tparam"),
      name: f.name,
      type: f.type,
      required: f.required ?? true,
      ...(f.isArray !== undefined ? { isArray: f.isArray } : {}),
      ...(f.description ? { description: f.description } : {}),
    })),
    returnSchema: (input.returnSchema || []).map((f) => ({
      id: f.id || generateCanvasId("tret"),
      name: f.name,
      type: f.type,
      required: f.required ?? true,
      ...(f.isArray !== undefined ? { isArray: f.isArray } : {}),
      ...(f.description ? { description: f.description } : {}),
    })),
    logicMode: input.logicMode || (input.code ? "code" : "natural_language"),
    ...(input.prompt ? { prompt: input.prompt } : {}),
    ...(input.code ? { code: input.code } : {}),
    isAsync: input.isAsync ?? false,
  };
}

export function buildTransformerRefData(input: {
  label?: string;
  transformerRef: string;
  targetServiceId?: string;
  targetWebPageId?: string;
  targetEndpointIds?: string[];
  targetActionIds?: string[];
  targetEventIds?: string[];
}) {
  return {
    label: input.label || "Transformer (Ref)",
    transformerRef: input.transformerRef,
    ...(input.targetServiceId ? { targetServiceId: input.targetServiceId } : {}),
    ...(input.targetWebPageId ? { targetWebPageId: input.targetWebPageId } : {}),
    ...(input.targetEndpointIds ? { targetEndpointIds: input.targetEndpointIds } : {}),
    ...(input.targetEndpointIds?.[0] ? { targetEndpointId: input.targetEndpointIds[0] } : {}),
    ...(input.targetActionIds ? { targetActionIds: input.targetActionIds } : {}),
    ...(input.targetActionIds?.[0] ? { targetActionId: input.targetActionIds[0] } : {}),
    ...(input.targetEventIds ? { targetEventIds: input.targetEventIds } : {}),
    ...(input.targetEventIds?.[0] ? { targetEventId: input.targetEventIds[0] } : {}),
  };
}

export function buildTypesNodeData(input: {
  label: string;
  description?: string;
  scope?: "global" | "local";
  targetServiceId?: string;
  targetWebAppId?: string;
  definitionMode?: "visual" | "raw";
  rawTypeScript?: string;
  types?: Array<{
    id?: string;
    name: string;
    kind?: CustomTypeItem["kind"];
    fields?: Array<{
      id?: string;
      name: string;
      type: string;
      required?: boolean;
      isArray?: boolean;
      description?: string;
    }>;
    rawDefinition?: string;
    enumValues?: string[];
    description?: string;
  }>;
}) {
  const types: CustomTypeItem[] = (input.types || []).map((t) => ({
    id: t.id || generateCanvasId("type"),
    name: t.name,
    kind: t.kind || "interface",
    fields: (t.fields || []).map(
      (f): CustomTypeField => ({
        id: f.id || generateCanvasId("tf"),
        name: f.name,
        type: f.type,
        required: f.required ?? true,
        isArray: f.isArray ?? false,
        description: f.description,
      }),
    ),
    rawDefinition: t.rawDefinition,
    enumValues: t.enumValues,
    description: t.description,
  }));

  return {
    label: input.label || "Types",
    ...(input.description ? { description: input.description } : {}),
    scope: input.scope || ("global" as const),
    ...(input.targetServiceId ? { targetServiceId: input.targetServiceId } : {}),
    ...(input.targetWebAppId ? { targetWebAppId: input.targetWebAppId } : {}),
    definitionMode: input.definitionMode || ("visual" as const),
    ...(input.rawTypeScript ? { rawTypeScript: input.rawTypeScript } : {}),
    types,
  };
}

export function createNavItemCustomType(): CustomTypeItem {
  return {
    id: "type-builtin-nav-item",
    name: "NavItem",
    kind: "interface",
    description: "Sidebar & navigation link descriptor",
    fields: [
      { id: "nav-f-id", name: "id", type: "string", required: true },
      { id: "nav-f-label", name: "label", type: "string", required: true },
      { id: "nav-f-href", name: "href", type: "string", required: true },
      { id: "nav-f-icon", name: "icon", type: "string", required: false },
      { id: "nav-f-badge", name: "badge", type: "string", required: false },
    ],
  };
}

export function createChatMessageCustomType(): CustomTypeItem {
  return {
    id: "type-builtin-chat-message",
    name: "ChatMessage",
    kind: "interface",
    description: "Structured AI chat message payload",
    fields: [
      { id: "chat-f-id", name: "id", type: "string", required: true },
      { id: "chat-f-role", name: "role", type: "'user' | 'assistant' | 'system'", required: true },
      { id: "chat-f-content", name: "content", type: "string", required: true },
      { id: "chat-f-ts", name: "createdAt", type: "string", required: false },
    ],
  };
}
