import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ConvexHttpClient } from "convex/browser";
import type { FunctionReturnType } from "convex/server";
import { api } from "@workspace/backend/_generated/api";
import { Id } from "@workspace/backend/_generated/dataModel";
import {
  buildGraph,
  traverse,
  findNodesByKeyword,
  serializeSubgraph,
  formatNodeDataLines,
  formatGroupedGraphConnections,
  extractEndpointSummaries,
  extractTestCaseSummaries,
  generateSystemOverview,
} from "../graph/engine.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { registerEngineTools } from "./registerEngineTools.js";
import {
  BACKEND_EDGE_TYPES,
  BACKEND_NODE_TYPES,
  DATABASE_ENGINE_OPTIONS,
  SERVICE_TECH_OPTIONS,
  WEB_CLIENT_TECH_OPTIONS,
  consumedEventSchema,
  endpointSchema,
  hookItemSchema,
  pageSectionSchema,
  parameterSchema,
  publishedEventSchema,
  schemaModelSchema,
  type BackendEdgeType,
  type BackendNodeType,
  type BrowserStorageKey,
  type CanvasElements,
  type CanvasEntityColumn,
  type ConsumedEventItem,
  type DatabaseEngine,
  type DatabaseEngineVersion,
  type Endpoint,
  type ExternalHeader,
  type ExternalQueryParam,
  type GlobalStoreAction,
  type GlobalStoreField,
  type GraphNode,
  type HookItem,
  type NodeDependencyItem,
  type PageSection,
  type StateRenderComponent,
  type StoreActionType,
  type Parameter,
  type PublishedEventItem,
  type RawEdgeRecord,
  type RawEndpointRecord,
  type RawEventRecord,
  type RawNodeRecord,
  type Schema,
  type ServiceTechStack,
  type ServiceTechVersion,
  type TransformerHelperNodeData,
  type UIEventItem,
  type WebClientTechStack,
  type WebClientTechVersion,
} from "@workspace/canvas";

export const MCP_NODE_TYPE_ENUM = z.enum([
  "service",
  "database",
  "redis_instance",
  "redis_schema",
  "queue",
  "pubsub",
  "eventstream",
  "kafka",
  "redis-streams",
  "sqs",
  "redis-pubsub",
  "redis-cache",
  "entity",
  "webApp",
  "webPage",
  "page_ref",
  "auth",
  "payments",
  "hook",
  "state_store",
  "browser_storage",
  "transformer",
  "transformer_ref",
  "types",
  "external",
  "group",
  "db_ref",
  "storage",
  "storage_operation_ref",
  "worker",
  "serverless",
  "search_index",
  "api_gateway",
  "load_balancer",
  "webhook",
  "llm",
  "mcp_server",
  "vector_db_ref",
  "identity_provider",
  "langgraph",
  "langgraph_step",
  "all",
]);

function mcpText(text: string, isError?: boolean): CallToolResult {
  const content: CallToolResult["content"] = [{ type: "text", text }];
  return isError ? { content, isError } : { content };
}

function isProjectId(id: string): id is Id<"projects"> {
  return id.length > 0;
}

const NODE_TYPE_LOOKUP = new Map<string, BackendNodeType>(
  Object.values(BACKEND_NODE_TYPES).map((t) => [t, t]),
);
const EDGE_TYPE_LOOKUP = new Map<string, BackendEdgeType>(
  Object.values(BACKEND_EDGE_TYPES).map((t) => [t, t]),
);
const TECH_STACK_LOOKUP = new Map<string, ServiceTechStack | WebClientTechStack>([
  ...SERVICE_TECH_OPTIONS.map((t): [string, ServiceTechStack] => [t.value, t.value]),
  ...WEB_CLIENT_TECH_OPTIONS.map((t): [string, WebClientTechStack] => [t.value, t.value]),
]);
const TECH_VERSION_LOOKUP = new Map<string, ServiceTechVersion | WebClientTechVersion>([
  ...SERVICE_TECH_OPTIONS.flatMap((t) =>
    t.versions.map((v): [string, ServiceTechVersion] => [v.value, v.value]),
  ),
  ...WEB_CLIENT_TECH_OPTIONS.flatMap((t) =>
    t.versions.map((v): [string, WebClientTechVersion] => [v.value, v.value]),
  ),
]);
const DB_ENGINE_LOOKUP = new Map<string, DatabaseEngine>(
  DATABASE_ENGINE_OPTIONS.map((e) => [e.value, e.value]),
);
const DB_ENGINE_VERSION_LOOKUP = new Map<string, DatabaseEngineVersion>(
  DATABASE_ENGINE_OPTIONS.flatMap((e) =>
    e.versions.map((v): [string, DatabaseEngineVersion] => [v.value, v.value]),
  ),
);
const BROWSER_STORAGE_KEY_TYPE_LOOKUP = new Map<string, BrowserStorageKey["type"]>([
  ["string", "string"],
  ["number", "number"],
  ["boolean", "boolean"],
  ["object", "object"],
  ["array", "array"],
]);
const DEP_SOURCE_LOOKUP = new Map<string, NonNullable<NodeDependencyItem["source"]>>([
  ["manual", "manual"],
  ["ai_inferred", "ai_inferred"],
  ["canvas_inferred", "canvas_inferred"],
]);
const DB_TYPE_LOOKUP = new Map<
  string,
  "relational" | "document" | "vector" | "key-value" | "redis"
>([
  ["relational", "relational"],
  ["document", "document"],
  ["vector", "vector"],
  ["key-value", "key-value"],
  ["redis", "redis"],
]);

const VALID_STATE_RENDER_COMPONENTS: readonly StateRenderComponent[] = [
  "badge",
  "card",
  "button",
  "switch",
  "checkbox",
  "progress",
  "input",
  "alert",
  "alert-title",
  "alert-description",
  "alert-action",
  "avatar",
  "skeleton",
  "table",
  "table-header",
  "table-body",
  "table-footer",
  "table-row",
  "table-head",
  "table-cell",
  "table-caption",
  "code",
  "text",
  "sidebar",
  "sidebar-group",
  "sidebar-item",
  "sidebar-trigger",
  "topbar",
  "chat",
];
const STATE_RENDER_COMPONENT_LOOKUP = new Map<string, StateRenderComponent>(
  VALID_STATE_RENDER_COMPONENTS.map((c) => [c, c]),
);
const VALID_FIELD_ACTION_TYPES: readonly ("none" | StoreActionType)[] = [
  "none",
  "set",
  "append",
  "prepend",
  "pop",
  "remove",
  "toggle",
  "increment",
  "decrement",
  "update",
  "reset",
  "populate",
  "custom",
  "mutate",
  "stream",
];
const FIELD_ACTION_TYPE_LOOKUP = new Map<string, "none" | StoreActionType>(
  VALID_FIELD_ACTION_TYPES.map((a) => [a, a]),
);

function toDependencies(
  deps: Array<{
    name: string;
    description?: string;
    category?: string;
    source?: string;
    version?: string;
    isDev?: boolean;
  }>,
): NodeDependencyItem[] {
  return deps.map((d) => ({
    name: d.name,
    description: d.description,
    category: d.category,
    version: d.version,
    isDev: d.isDev,
    source: d.source ? DEP_SOURCE_LOOKUP.get(d.source) : undefined,
  }));
}

function toParameter(item: {
  id?: string;
  name?: string;
  type?: string;
  required?: boolean;
  description?: string;
  defaultValue?: string;
  key?: string;
  value?: string;
}): Parameter {
  const parsed = parameterSchema.safeParse(item);
  if (parsed.success) return parsed.data;
  return {
    id: item.id ?? item.name ?? "param",
    name: item.name ?? item.id ?? "param",
    type: item.type ?? "string",
    required: Boolean(item.required),
    description: item.description,
    defaultValue: item.defaultValue,
    key: item.key,
    value: item.value,
    enabled: true,
    isArray: "isArray" in item && typeof item.isArray === "boolean" ? item.isArray : undefined,
  };
}

function toNamedItems(
  list: Array<{ id?: string; name?: string }> | undefined,
  fallbackPrefix: string,
): Array<{ id: string; name: string }> | undefined {
  if (!Array.isArray(list)) return undefined;
  return list.map((item, idx) => ({
    id: item.id ?? item.name ?? `${fallbackPrefix}-${idx}`,
    name: item.name ?? item.id ?? fallbackPrefix,
  }));
}

function toUiEvent(
  ev: Record<string, unknown> & {
    id?: string;
    name?: string;
    description?: string;
  },
): UIEventItem {
  return {
    ...ev,
    id: ev.id ?? ev.name ?? "event",
    name: ev.name ?? ev.id ?? "Event",
    description: ev.description,
  } as UIEventItem;
}

function toSchemaModel(raw: {
  id?: string;
  rawJson?: string;
  mode?: "field_builder" | "raw_json";
  requestBodyMode?: "field_builder" | "raw_json";
  fields?: Array<{
    id?: string;
    name?: string;
    type?: string;
    required?: boolean;
    description?: string;
    defaultValue?: string;
    key?: string;
    value?: string;
  }>;
}): Schema {
  const parsed = schemaModelSchema.safeParse({
    ...raw,
    fields: raw.fields?.map(toParameter),
  });
  if (parsed.success) return parsed.data;
  return {
    id: raw.id ?? "schema",
    fields: raw.fields?.map(toParameter),
    rawJson: raw.rawJson,
    mode: raw.mode,
    requestBodyMode: raw.requestBodyMode,
  };
}

function toEndpoint(
  ep: Record<string, unknown> & {
    id: string;
    name: string;
    type: string;
    summary?: string;
    businessLogic?: string;
    route?: string;
  },
): Endpoint {
  const parsed = endpointSchema.safeParse(ep);
  if (parsed.success) {
    return {
      ...ep,
      ...parsed.data,
    } as Endpoint;
  }
  return {
    ...ep,
    id: ep.id,
    name: ep.name,
    type: ep.type,
    summary: ep.summary,
    businessLogic: ep.businessLogic,
    route: ep.route,
  } as Endpoint;
}

export async function fetchMcpCanvasElements(
  projectId: string,
  authToken?: string,
  view?: "all" | "architecture" | "schema",
): Promise<CanvasElements> {
  const convexUrl = process.env.CONVEX_URL;
  if (!convexUrl) throw new Error("CONVEX_URL environment variable is not set.");
  if (!isProjectId(projectId)) throw new Error("projectId must not be empty.");

  const token =
    authToken ||
    process.env.DEZIGN2APP_API_KEY?.trim() ||
    process.env.SYSTEM_DESIGN_ENGINE_API_KEY?.trim() ||
    process.env.MCP_API_KEY?.trim();

  const client = new ConvexHttpClient(convexUrl);
  let raw: FunctionReturnType<typeof api.canvas.getBackendElements>;

  if (token && (token.startsWith("sk_live_") || token.startsWith("sk_test_"))) {
    raw = await client.query(api.canvas.getBackendElementsByApiKey, {
      apiKey: token,
      projectId,
      ...(view ? { view } : {}),
    });
  } else if (token && token.includes(".")) {
    client.setAuth(token);
    raw = await client.query(api.canvas.getBackendElements, {
      projectId,
      ...(view ? { view } : {}),
    });
  } else if (process.env.ALLOW_UNAUTHENTICATED === "true") {
    raw = await client.query(api.canvas.getBackendElements, {
      projectId,
      ...(view ? { view } : {}),
    });
  } else {
    throw new Error(
      "Authentication token is required (provide Authorization: Bearer <token> or set DEZIGN2APP_API_KEY).",
    );
  }

  const nodes: RawNodeRecord[] = (raw.nodes ?? []).map((n) => {
    const rawData = n.data;
    const nodeType =
      NODE_TYPE_LOOKUP.get(n.type) ??
      (n.type ? (n.type as BackendNodeType) : undefined);
    if (!rawData) {
      return { nodeId: n.nodeId, type: nodeType, data: undefined };
    }
    const techStack =
      "techStack" in rawData && typeof rawData.techStack === "string"
        ? TECH_STACK_LOOKUP.get(rawData.techStack)
        : undefined;
    const techVersion =
      "techVersion" in rawData && typeof rawData.techVersion === "string"
        ? TECH_VERSION_LOOKUP.get(rawData.techVersion)
        : undefined;
    const dbEngine =
      "dbEngine" in rawData && typeof rawData.dbEngine === "string"
        ? DB_ENGINE_LOOKUP.get(rawData.dbEngine)
        : undefined;
    const dbEngineVersion =
      "dbEngineVersion" in rawData && typeof rawData.dbEngineVersion === "string"
        ? DB_ENGINE_VERSION_LOOKUP.get(rawData.dbEngineVersion)
        : undefined;
    const events: UIEventItem[] | undefined =
      "events" in rawData && Array.isArray(rawData.events)
        ? rawData.events.map(toUiEvent)
        : undefined;
    const sections: PageSection[] | undefined =
      "sections" in rawData && Array.isArray(rawData.sections)
        ? rawData.sections.map((sec): PageSection => {
            const normalizedActions = Array.isArray(sec.actions)
              ? sec.actions.map((a) => toUiEvent(a))
              : [];
            const normalizedStateObjects = Array.isArray(sec.stateObjects)
              ? sec.stateObjects.map((so) => ({
                  ...so,
                  id: so.id,
                  name: so.name,
                  type: so.type,
                  description: so.description,
                  isArray: so.isArray,
                  storeName: so.storeName,
                  storeNodeId: so.storeNodeId,
                }))
              : undefined;
            const parsedSecLocalHooks =
              "localHooks" in sec && Array.isArray(sec.localHooks)
                ? z.array(hookItemSchema).safeParse(sec.localHooks)
                : undefined;
            const secLocalHooks: HookItem[] | undefined = parsedSecLocalHooks?.success
              ? parsedSecLocalHooks.data
              : undefined;
            const secHookRefs =
              "hookRefs" in sec && Array.isArray(sec.hookRefs) ? sec.hookRefs : undefined;
            const parsedSec = pageSectionSchema.safeParse({
              ...sec,
              actions: normalizedActions,
              stateObjects: normalizedStateObjects,
              ...(secLocalHooks ? { localHooks: secLocalHooks } : {}),
              ...(secHookRefs ? { hookRefs: secHookRefs } : {}),
            });
            if (parsedSec.success) {
              return {
                ...sec,
                ...parsedSec.data,
                actions: normalizedActions,
                stateObjects: normalizedStateObjects,
                ...(secLocalHooks ? { localHooks: secLocalHooks } : {}),
                ...(secHookRefs ? { hookRefs: secHookRefs } : {}),
              } as PageSection;
            }
            return {
              ...sec,
              id: sec.id ?? "section",
              name: sec.name ?? "Section",
              renderMode: sec.renderMode ?? "client",
              loadStrategy: sec.loadStrategy ?? "eager",
              description: sec.description,
              actions: normalizedActions,
              stateObjects: normalizedStateObjects,
              ...(secLocalHooks ? { localHooks: secLocalHooks } : {}),
              ...(secHookRefs ? { hookRefs: secHookRefs } : {}),
            } as PageSection;
          })
        : undefined;
    const queryParams: ExternalQueryParam[] | undefined =
      "queryParams" in rawData && Array.isArray(rawData.queryParams)
        ? rawData.queryParams.map(toParameter)
        : undefined;
    const headers: ExternalHeader[] | undefined =
      "headers" in rawData && Array.isArray(rawData.headers)
        ? rawData.headers.map(toParameter)
        : undefined;
    const pathParams: Parameter[] | undefined =
      "pathParams" in rawData && Array.isArray(rawData.pathParams)
        ? rawData.pathParams.map(toParameter)
        : undefined;
    const requestBody: Schema | undefined =
      "requestBody" in rawData && rawData.requestBody ? toSchemaModel(rawData.requestBody) : undefined;
    const version =
      "version" in rawData && rawData.version !== undefined ? String(rawData.version) : undefined;
    const fields: GlobalStoreField[] | undefined =
      "fields" in rawData && Array.isArray(rawData.fields)
        ? rawData.fields.map((f): GlobalStoreField => {
            const { suggestedComponent, actionType, ...rest } = f;
            const resolvedSuggested =
              suggestedComponent !== undefined
                ? STATE_RENDER_COMPONENT_LOOKUP.get(suggestedComponent)
                : undefined;
            const resolvedActionType =
              actionType !== undefined
                ? FIELD_ACTION_TYPE_LOOKUP.get(actionType)
                : undefined;
            return {
              ...rest,
              id: f.id,
              name: f.name,
              type: f.type,
              isArray: f.isArray,
              required: f.required,
              description: f.description,
              actions: f.actions,
              actionId: f.actionId,
              reducer: f.reducer,
              customReducerCode: f.customReducerCode,
              customTypeId: f.customTypeId,
              customTypeGroupId: f.customTypeGroupId,
              ...(resolvedSuggested !== undefined
                ? { suggestedComponent: resolvedSuggested }
                : {}),
              ...(resolvedActionType !== undefined
                ? { actionType: resolvedActionType }
                : {}),
            };
          })
        : undefined;
    const actions: GlobalStoreAction[] | undefined =
      "actions" in rawData && Array.isArray(rawData.actions)
        ? rawData.actions.flatMap((a): GlobalStoreAction[] => {
            if (!("actionType" in a)) return [];
            return [
              {
                ...a,
                id: a.id ?? a.name ?? "action",
                name: a.name ?? a.id ?? "action",
                actionType: a.actionType,
                targetFieldId: a.targetFieldId,
                targetFieldName: a.targetFieldName,
                code: a.code,
                description: a.description,
                prompt: a.prompt,
                connectedEndpointId: a.connectedEndpointId,
                parameters: Array.isArray(a.parameters) ? a.parameters.map(toParameter) : undefined,
              },
            ];
          })
        : undefined;
    const keys: BrowserStorageKey[] | undefined =
      "keys" in rawData && Array.isArray(rawData.keys)
        ? rawData.keys.map((k): BrowserStorageKey => ({
            ...k,
            id: k.id,
            name: k.name,
            type:
              (k.type ? BROWSER_STORAGE_KEY_TYPE_LOOKUP.get(k.type) : undefined) ??
              "string",
            description: k.description,
          }))
        : undefined;
    const nodeEndpoints: Endpoint[] | undefined =
      "endpoints" in rawData && Array.isArray(rawData.endpoints)
        ? rawData.endpoints.map(toEndpoint)
        : undefined;
    const routeGroups =
      "routeGroups" in rawData && Array.isArray(rawData.routeGroups)
        ? rawData.routeGroups.map((rg) => ({
            ...rg,
            endpoints: rg.endpoints.map(toEndpoint),
          }))
        : undefined;
    const inputs = "inputs" in rawData ? toNamedItems(rawData.inputs, "input") : undefined;
    const logic = "logic" in rawData ? toNamedItems(rawData.logic, "logic") : undefined;
    const outputs = "outputs" in rawData ? toNamedItems(rawData.outputs, "output") : undefined;
    const publishedEvents: PublishedEventItem[] | undefined =
      "publishedEvents" in rawData && Array.isArray(rawData.publishedEvents)
        ? rawData.publishedEvents.flatMap((ev): PublishedEventItem[] => {
            const parsed = publishedEventSchema.safeParse(ev);
            return parsed.success ? [parsed.data] : [];
          })
        : undefined;
    const consumedEvents: ConsumedEventItem[] | undefined =
      "consumedEvents" in rawData && Array.isArray(rawData.consumedEvents)
        ? rawData.consumedEvents.flatMap((ev): ConsumedEventItem[] => {
            const parsed = consumedEventSchema.safeParse({
              ...ev,
              name: ev.name ?? ev.id ?? "",
            });
            return parsed.success ? [parsed.data] : [];
          })
        : undefined;
    const customDependencies: NodeDependencyItem[] | undefined =
      "customDependencies" in rawData && Array.isArray(rawData.customDependencies)
        ? toDependencies(rawData.customDependencies)
        : undefined;
    const transformerHelpers: TransformerHelperNodeData[] | undefined =
      "transformerHelpers" in rawData && Array.isArray(rawData.transformerHelpers)
        ? rawData.transformerHelpers.map((th): TransformerHelperNodeData => ({
            ...th,
            customDependencies: Array.isArray(th.customDependencies)
              ? toDependencies(th.customDependencies)
              : undefined,
          }))
        : undefined;
    const description =
      "description" in rawData && typeof rawData.description === "string"
        ? rawData.description
        : undefined;
    const port =
      "port" in rawData && (typeof rawData.port === "string" || typeof rawData.port === "number")
        ? rawData.port
        : undefined;
    const dbType =
      "dbType" in rawData && typeof rawData.dbType === "string"
        ? DB_TYPE_LOOKUP.get(rawData.dbType)
        : undefined;
    const tableName =
      "tableName" in rawData && typeof rawData.tableName === "string"
        ? rawData.tableName
        : undefined;
    const tableRef =
      "tableRef" in rawData && typeof rawData.tableRef === "string" ? rawData.tableRef : undefined;
    const databaseId =
      "databaseId" in rawData && typeof rawData.databaseId === "string"
        ? rawData.databaseId
        : undefined;
    const columns: CanvasEntityColumn[] | undefined =
      "columns" in rawData && Array.isArray(rawData.columns)
        ? rawData.columns.map((c): CanvasEntityColumn => ({
            ...c,
            name: c.name,
            type: c.type,
            isPrimaryKey: c.isPrimaryKey,
            isPrimary: "isPrimary" in c && typeof c.isPrimary === "boolean" ? c.isPrimary : undefined,
            isForeignKey: c.isForeignKey,
            isLogical: "isLogical" in c && typeof c.isLogical === "boolean" ? c.isLogical : undefined,
            isNotNull: c.isNotNull,
            isUnique: c.isUnique,
            references: c.references,
            enumValues: c.enumValues,
            defaultValue: c.defaultValue,
            description: c.description,
            required: c.required,
          }))
        : undefined;
    const indexes =
      "indexes" in rawData && Array.isArray(rawData.indexes) ? rawData.indexes : undefined;
    const path = "path" in rawData && typeof rawData.path === "string" ? rawData.path : undefined;
    const route =
      "route" in rawData && typeof rawData.route === "string" ? rawData.route : undefined;
    const url = "url" in rawData && typeof rawData.url === "string" ? rawData.url : undefined;
    const method =
      "method" in rawData && typeof rawData.method === "string" ? rawData.method : undefined;
    const scope =
      "scope" in rawData &&
      (rawData.scope === "global" ||
        rawData.scope === "local" ||
        rawData.scope === "app" ||
        rawData.scope === "zone")
        ? rawData.scope
        : undefined;
    const functionName =
      "functionName" in rawData && typeof rawData.functionName === "string"
        ? rawData.functionName
        : undefined;
    const targetServiceId =
      "targetServiceId" in rawData && typeof rawData.targetServiceId === "string"
        ? rawData.targetServiceId
        : undefined;
    const serviceNodeId =
      "serviceNodeId" in rawData && typeof rawData.serviceNodeId === "string"
        ? rawData.serviceNodeId
        : undefined;
    const envVars =
      "envVars" in rawData && Array.isArray(rawData.envVars) ? rawData.envVars : undefined;
    const topics =
      "topics" in rawData && Array.isArray(rawData.topics)
        ? rawData.topics.map((t) => ({ ...t, id: t.id ?? t.name }))
        : undefined;
    const framework =
      "framework" in rawData && rawData.framework === "better_auth" ? "better_auth" : undefined;
    const parsedReactHooks =
      "reactHooks" in rawData && Array.isArray(rawData.reactHooks)
        ? z.array(hookItemSchema).safeParse(rawData.reactHooks)
        : undefined;
    const reactHooks: HookItem[] | undefined = parsedReactHooks?.success
      ? parsedReactHooks.data
      : undefined;
    const parsedLocalHooks =
      "localHooks" in rawData && Array.isArray(rawData.localHooks)
        ? z.array(hookItemSchema).safeParse(rawData.localHooks)
        : undefined;
    const localHooks: HookItem[] | undefined = parsedLocalHooks?.success
      ? parsedLocalHooks.data
      : undefined;
    const zoneId =
      "zoneId" in rawData && typeof rawData.zoneId === "string" ? rawData.zoneId : undefined;
    const targetWebAppId =
      "targetWebAppId" in rawData && typeof rawData.targetWebAppId === "string"
        ? rawData.targetWebAppId
        : undefined;

    const normalized: NonNullable<RawNodeRecord["data"]> = {
      ...(rawData as Record<string, unknown>),
      label: rawData.label ?? n.nodeId,
      ...(description !== undefined ? { description } : {}),
      ...(port !== undefined ? { port } : {}),
      ...(dbType !== undefined ? { dbType } : {}),
      ...(tableName !== undefined ? { tableName } : {}),
      ...(tableRef !== undefined ? { tableRef } : {}),
      ...(databaseId !== undefined ? { databaseId } : {}),
      ...(columns !== undefined ? { columns } : {}),
      ...(indexes !== undefined ? { indexes } : {}),
      ...(path !== undefined ? { path } : {}),
      ...(route !== undefined ? { route } : {}),
      ...(url !== undefined ? { url } : {}),
      ...(method !== undefined ? { method } : {}),
      ...(scope !== undefined ? { scope } : {}),
      ...(functionName !== undefined ? { functionName } : {}),
      ...(targetServiceId !== undefined ? { targetServiceId } : {}),
      ...(serviceNodeId !== undefined ? { serviceNodeId } : {}),
      ...(envVars !== undefined ? { envVars } : {}),
      ...(topics !== undefined ? { topics } : {}),
      ...(techStack !== undefined ? { techStack } : {}),
      ...(techVersion !== undefined ? { techVersion } : {}),
      ...(dbEngine !== undefined ? { dbEngine } : {}),
      ...(dbEngineVersion !== undefined ? { dbEngineVersion } : {}),
      ...(events !== undefined ? { events } : {}),
      ...(sections !== undefined ? { sections } : {}),
      ...(queryParams !== undefined ? { queryParams } : {}),
      ...(headers !== undefined ? { headers } : {}),
      ...(pathParams !== undefined ? { pathParams } : {}),
      ...(requestBody !== undefined ? { requestBody } : {}),
      ...(version !== undefined ? { version } : {}),
      ...(fields !== undefined ? { fields } : {}),
      ...(actions !== undefined ? { actions } : {}),
      ...(keys !== undefined ? { keys } : {}),
      ...(nodeEndpoints !== undefined ? { endpoints: nodeEndpoints } : {}),
      ...(routeGroups !== undefined ? { routeGroups } : {}),
      ...(inputs !== undefined ? { inputs } : {}),
      ...(logic !== undefined ? { logic } : {}),
      ...(outputs !== undefined ? { outputs } : {}),
      ...(publishedEvents !== undefined ? { publishedEvents } : {}),
      ...(consumedEvents !== undefined ? { consumedEvents } : {}),
      ...(customDependencies !== undefined ? { customDependencies } : {}),
      ...(transformerHelpers !== undefined ? { transformerHelpers } : {}),
      ...(framework !== undefined ? { framework } : {}),
      ...(reactHooks ? { reactHooks } : {}),
      ...(localHooks ? { localHooks } : {}),
      ...(zoneId ? { zoneId } : {}),
      ...(targetWebAppId ? { targetWebAppId } : {}),
    } as NonNullable<RawNodeRecord["data"]>;

    return {
      nodeId: n.nodeId,
      type: nodeType,
      data: normalized,
    };
  });

  const edges: RawEdgeRecord[] = (raw.edges ?? []).map((e) => ({
    edgeId: e.edgeId,
    source: e.source,
    target: e.target,
    type:
      EDGE_TYPE_LOOKUP.get(e.type) ??
      (e.type ? (e.type as BackendEdgeType) : undefined),
    sourceHandle: e.sourceHandle,
    targetHandle: e.targetHandle,
    data: e.data,
  }));

  const endpoints: RawEndpointRecord[] = (raw.endpoints ?? []).map((ep) => ({
    ...toEndpoint(ep),
    nodeId: ep.nodeId,
  }));

  const events: RawEventRecord[] = (raw.events ?? []).map((ev) => ({
    ...ev,
    name: ev.name ?? ev.id,
  }));

  return {
    nodes,
    edges,
    endpoints,
    events,
    testCases: raw.testCases ?? [],
  };
}

interface RegisterMcpToolsOptions {
  /** When set, projectId is fixed by the API-key session and omitted from tool schemas. */
  boundProjectId?: string;
  boundAuthToken?: string;
  requireBoundProject?: boolean;
}

export function registerMcpTools(server: McpServer, opts: RegisterMcpToolsOptions = {}) {
  const { boundProjectId, boundAuthToken, requireBoundProject = false } = opts;

  const resolveProjectId = (argProjectId?: string): string | { error: string } => {
    if (requireBoundProject) {
      if (!boundProjectId) {
        return {
          error:
            "Unauthorized: this session is not bound to a project. Please regenerate your API key or pass a projectId.",
        };
      }
      return boundProjectId;
    }
    const resolved = argProjectId || boundProjectId || "";
    if (!resolved) {
      return { error: "projectId is required." };
    }
    return resolved;
  };

  const runContextTool = async (args: { projectId?: string; query?: string }): Promise<CallToolResult> => {
    const projectId = resolveProjectId(args.projectId);
    if (typeof projectId !== "string") {
      return mcpText(projectId.error, true);
    }
    try {
      const elements = await fetchMcpCanvasElements(projectId, boundAuthToken);
      return mcpText(generateSystemOverview(elements, args.query));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return mcpText(`Error retrieving context: ${message}`, true);
    }
  };

  const contextDesc =
    "PRIMARY TOOL FOR AI CODING AGENTS. Call this tool FIRST to retrieve structured architectural context (database entity schemas/relations, services, web pages, endpoints, data schemas, and test cases) directly from the project database." +
    (requireBoundProject ? " The project is determined automatically from your API key." : "");
  const querySchema = z
    .string()
    .optional()
    .describe(
      "Optional specific query or topic to filter the system design context (e.g., 'auth', 'user', 'kafka')",
    );

  if (requireBoundProject) {
    server.registerTool(
      "get_system_design_context",
      { description: contextDesc, inputSchema: { query: querySchema } },
      (args) => runContextTool(args),
    );
  } else {
    server.registerTool(
      "get_system_design_context",
      {
        description: contextDesc,
        inputSchema: {
          projectId: z.string().describe("The ID of the project to retrieve context for"),
          query: querySchema,
        },
      },
      (args) => runContextTool(args),
    );
  }

  const runTraverseTool = async (args: {
    projectId?: string;
    topic: string;
    depth?: number;
  }): Promise<CallToolResult> => {
    const projectId = resolveProjectId(args.projectId);
    if (typeof projectId !== "string") {
      return mcpText(projectId.error, true);
    }
    try {
      const elements = await fetchMcpCanvasElements(
        projectId,
        boundAuthToken,
        "all",
      );
      const graph = buildGraph(elements);
      const maxDepth = args.depth ?? 2;
      const seeds = findNodesByKeyword(graph, args.topic);

      const visitedIds = new Set<string>();
      const reachable: GraphNode[] = [];
      for (const seed of seeds) {
        for (const hit of traverse(graph, seed.nodeId, "both", maxDepth)) {
          if (!visitedIds.has(hit.node.nodeId)) {
            visitedIds.add(hit.node.nodeId);
            reachable.push(hit.node);
          }
        }
      }

      const relevantNodes = reachable.length > 0 ? reachable : Array.from(graph.nodes.values());
      const nodeIdSet = new Set<string>(relevantNodes.map((n) => n.nodeId));
      const text = serializeSubgraph(
        graph,
        relevantNodes,
        extractEndpointSummaries(elements.endpoints, nodeIdSet),
        extractTestCaseSummaries(elements.testCases, nodeIdSet),
        elements,
      );
      return mcpText(text);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return mcpText(`Error: ${message}`, true);
    }
  };

  const traverseDesc =
    "Graph-traversal tool (no LLM, no vector search). Reads the live canvas directly from Convex, performs keyword matching on node labels/descriptions/types, then BFS-traverses the graph from those seed nodes.";
  const topicSchema = z
    .string()
    .describe(
      "Topic to search for — matched case-insensitively against node labels, descriptions, and types. E.g. 'payment service', 'user auth', 'kafka', 'redis'.",
    );
  const depthSchema = z.number().int().min(1).max(4).optional().describe("BFS traversal depth. Default: 2.");

  if (requireBoundProject) {
    server.registerTool(
      "traverse_architecture_graph",
      { description: traverseDesc, inputSchema: { topic: topicSchema, depth: depthSchema } },
      (args) => runTraverseTool(args),
    );
  } else {
    server.registerTool(
      "traverse_architecture_graph",
      {
        description: traverseDesc,
        inputSchema: {
          projectId: z.string().describe("The ID of the project to traverse"),
          topic: topicSchema,
          depth: depthSchema,
        },
      },
      (args) => runTraverseTool(args),
    );
  }

  const runSearchTool = async (args: {
    projectId?: string;
    nodeType?: z.infer<typeof MCP_NODE_TYPE_ENUM>;
    keyword?: string;
    includeEdges?: boolean;
  }): Promise<CallToolResult> => {
    const projectId = resolveProjectId(args.projectId);
    if (typeof projectId !== "string") {
      return mcpText(projectId.error, true);
    }
    try {
      const elements = await fetchMcpCanvasElements(
        projectId,
        boundAuthToken,
        "all",
      );
      const graph = buildGraph(elements);

      let candidates = Array.from(graph.nodes.values());
      if (args.nodeType && args.nodeType !== "all") {
        candidates = candidates.filter((n) => n.type === args.nodeType);
      }
      if (args.keyword) {
        const lower = args.keyword.toLowerCase();
        candidates = candidates.filter(
          (n) => n.label.toLowerCase().includes(lower) || n.description.toLowerCase().includes(lower),
        );
      }

      const shouldIncludeEdges = args.includeEdges !== false;
      const displayedNodeIds = new Set(candidates.map((n) => n.nodeId));
      const lines: string[] = [
        `# Architecture Node Catalogue (${candidates.length} node${candidates.length === 1 ? "" : "s"})`,
        "",
      ];
      for (const node of candidates) {
        lines.push(...formatNodeDataLines(node));
        if (shouldIncludeEdges) {
          lines.push(
            ...formatGroupedGraphConnections({
              node,
              graph,
              displayedNodeIds,
              elements,
            }),
          );
        }
        lines.push("");
      }

      return mcpText(lines.join("\n"));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return mcpText(`Error: ${message}`, true);
    }
  };

  const searchDesc =
    "Filtered node catalogue (no LLM, no vector search). Returns all canvas nodes matching a specific node type and/or keyword, together with their direct neighbours (1-hop).";
  const nodeTypeSchema = MCP_NODE_TYPE_ENUM.optional().describe(
    "Filter by canvas node type. Omit or use 'all' to include every type.",
  );
  const keywordSchema = z.string().optional().describe("Additional keyword filter on label/description.");
  const includeEdgesSchema = z.boolean().optional().describe("Include direct neighbour connections. Default: true.");

  if (requireBoundProject) {
    server.registerTool(
      "search_architecture_nodes",
      {
        description: searchDesc,
        inputSchema: { nodeType: nodeTypeSchema, keyword: keywordSchema, includeEdges: includeEdgesSchema },
      },
      (args) => runSearchTool(args),
    );
  } else {
    server.registerTool(
      "search_architecture_nodes",
      {
        description: searchDesc,
        inputSchema: {
          projectId: z.string().describe("The ID of the project to query"),
          nodeType: nodeTypeSchema,
          keyword: keywordSchema,
          includeEdges: includeEdgesSchema,
        },
      },
      (args) => runSearchTool(args),
    );
  }

  const registeredNames = new Set<string>([
    "get_system_design_context",
    "traverse_architecture_graph",
    "search_architecture_nodes",
  ]);

  registerEngineTools(server, {
    resolveProjectId,
    boundAuthToken,
    requireBoundProject,
    registeredNames,
  });
}
