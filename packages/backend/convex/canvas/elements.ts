import { ConvexError, v, type ObjectType } from "convex/values";
import { query, type QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { hashApiKey, isUserAuthorizedForOrg } from "../auth_guards";
import { log } from "../logger";
import { targetedCanvasElementsFilterValidators } from "../schema/canvasValidators";
import {
  buildLangGraphBundlesByNodeId,
  buildLangGraphSlimSummariesByNodeId,
} from "./langgraphConversion";
import {
  findCanvasNode,
  listConnectedCanvasEdges,
  type AnyCanvasEdgeDoc,
  type AnyCanvasNodeDoc,
} from "./tableRouting";

type CanvasViewMode = "architecture" | "schema" | "sequence" | "all";
type ConnectedCanvasEdgeItem =
  | { table: "canvas_schema_edges"; doc: Doc<"canvas_schema_edges"> }
  | { table: "canvas_architecture_edges"; doc: Doc<"canvas_architecture_edges"> };

const EMPTY_SCHEMA_NODES: Doc<"canvas_schema_nodes">[] = [];
const EMPTY_SCHEMA_EDGES: Doc<"canvas_schema_edges">[] = [];
const EMPTY_LG_GRAPHS: Doc<"langgraph_graphs">[] = [];
const EMPTY_LG_STEPS: Doc<"canvas_backend_langgraph_steps">[] = [];
const EMPTY_LG_AGENTS: Doc<"langgraph_agents">[] = [];
const EMPTY_CONNECTED_EDGE_LISTS: ConnectedCanvasEdgeItem[][] = [];

function overlaySlimLangGraphSummary(
  node: Doc<"canvas_architecture_nodes">,
  summary: ReturnType<typeof buildLangGraphSlimSummariesByNodeId>[string],
): Doc<"canvas_architecture_nodes"> {
  const base = node.data;
  const label =
    base && "label" in base && typeof base.label === "string"
      ? base.label
      : undefined;
  const description =
    base && "description" in base && typeof base.description === "string"
      ? base.description
      : undefined;
  const parentId =
    base && "parentId" in base && typeof base.parentId === "string"
      ? base.parentId
      : undefined;
  const position =
    base && "position" in base ? base.position : node.position;
  const style = base && "style" in base ? base.style : undefined;
  const width = base && "width" in base ? base.width : undefined;
  const height = base && "height" in base ? base.height : undefined;
  const color = base && "color" in base ? base.color : undefined;
  const envVars = base && "envVars" in base ? base.envVars : undefined;
  const stackOrder =
    base && "stackOrder" in base ? base.stackOrder : undefined;
  const recursionLimit =
    base && "recursionLimit" in base && typeof base.recursionLimit === "number"
      ? base.recursionLimit
      : undefined;
  const stepTimeoutMs =
    base && "stepTimeoutMs" in base && typeof base.stepTimeoutMs === "number"
      ? base.stepTimeoutMs
      : undefined;
  const trackTokenUsage =
    base && "trackTokenUsage" in base && typeof base.trackTokenUsage === "boolean"
      ? base.trackTokenUsage
      : undefined;
  const langGraphTrackTokenUsage =
    base &&
      "langGraphTrackTokenUsage" in base &&
      typeof base.langGraphTrackTokenUsage === "boolean"
      ? base.langGraphTrackTokenUsage
      : undefined;

  return {
    ...node,
    data: {
      ...(label !== undefined ? { label } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(parentId !== undefined ? { parentId } : {}),
      ...(position !== undefined ? { position } : {}),
      ...(style !== undefined ? { style } : {}),
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
      ...(color !== undefined ? { color } : {}),
      ...(envVars !== undefined ? { envVars } : {}),
      ...(stackOrder !== undefined ? { stackOrder } : {}),
      ...(recursionLimit !== undefined ? { recursionLimit } : {}),
      ...(stepTimeoutMs !== undefined ? { stepTimeoutMs } : {}),
      ...(trackTokenUsage !== undefined ? { trackTokenUsage } : {}),
      ...(langGraphTrackTokenUsage !== undefined
        ? { langGraphTrackTokenUsage }
        : {}),
      studioNormalized: true,
      ...(summary.inputChannels !== undefined
        ? { inputChannels: summary.inputChannels }
        : {}),
      ...(summary.stateChannels !== undefined
        ? { stateChannels: summary.stateChannels }
        : {}),
      ...(summary.outputChannels !== undefined
        ? { outputChannels: summary.outputChannels }
        : {}),
      ...(summary.memoryConfig !== undefined
        ? { memoryConfig: summary.memoryConfig }
        : {}),
      ...(summary.summarySteps.length > 0
        ? {
          graphSteps: summary.summarySteps.map((s) => ({
            id: s.id,
            name: s.name,
            type: s.type,
            ...(s.hasUpdates
              ? {
                stateUpdates: [
                  { channelKey: "messages", mode: "set" },
                ],
              }
              : {}),
          })),
        }
        : {}),
      ...(summary.summaryAgents.length > 0
        ? {
          agentDefinitions: summary.summaryAgents.map((a) => ({
            agentId: a.id,
            name: a.name,
            ...(a.hasUpdates
              ? {
                stateUpdates: [
                  { channelKey: "messages", mode: "set" },
                ],
              }
              : {}),
            ...(a.responseFormat ? { responseFormat: a.responseFormat } : {}),
          })),
        }
        : {}),
    },
  };
}

function hydrateWebPageNode(
  node: Doc<"canvas_architecture_nodes">,
  wpSections: Doc<"canvas_webpage_sections">[],
  wpActions: Doc<"canvas_webpage_actions">[],
  wpBindings: Doc<"canvas_webpage_component_bindings">[],
  wpHooks: Doc<"canvas_webpage_hooks">[],
  wpRealtimeConnections: Doc<"canvas_webpage_realtime_connections">[],
): Doc<"canvas_architecture_nodes"> {
  if (node.type !== "webPage" || !node.data) return node;
  const nodeSections = wpSections.filter((s) => s.nodeId === node.nodeId);
  const nodeActions = wpActions.filter((a) => a.nodeId === node.nodeId);
  const nodeBindings = wpBindings.filter((b) => b.nodeId === node.nodeId);
  const nodeHooks = wpHooks.filter((h) => h.nodeId === node.nodeId);
  const nodeRealtime = wpRealtimeConnections.filter(
    (r) => r.nodeId === node.nodeId,
  );

  if (
    nodeSections.length === 0 &&
    nodeActions.length === 0 &&
    nodeBindings.length === 0 &&
    nodeHooks.length === 0 &&
    nodeRealtime.length === 0
  ) {
    return node;
  }

  const sections = nodeSections
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((sec) => ({
      id: sec.sectionId,
      name: sec.name,
      order: sec.order,
      renderMode: sec.renderMode,
      loadStrategy: sec.loadStrategy,
      description: sec.description,
      uiPrompt: sec.uiPrompt,
      title: sec.title,
      libraries: sec.libraries,
      stateObjects: sec.stateObjects,
      hookRefs: sec.hookRefs,
      separateUiAndCode: sec.separateUiAndCode,
      actions: nodeActions
        .filter((a) => a.sectionId === sec.sectionId)
        .map((a) => ({ ...a.data, id: a.actionId })),
      componentBindings: nodeBindings
        .filter((b) => b.sectionId === sec.sectionId)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map((b) => ({ ...b.data, id: b.bindingId })),
      localHooks: nodeHooks
        .filter((h) => h.scope === "section" && h.sectionId === sec.sectionId)
        .map((h) => ({ ...h.data, id: h.hookId })),
    }));

  const pageEvents = nodeActions
    .filter((a) => !a.sectionId)
    .map((a) => ({ ...a.data, id: a.actionId }));
  const pageHooks = nodeHooks
    .filter((h) => h.scope === "page")
    .map((h) => ({ ...h.data, id: h.hookId }));
  const realtimeConnections = nodeRealtime.map((r) => ({
    ...r.data,
    id: r.connectionId,
  }));

  return {
    ...node,
    data: {
      ...node.data,
      ...(sections.length > 0 ? { sections } : {}),
      ...(pageEvents.length > 0 ? { events: pageEvents } : {}),
      ...(pageHooks.length > 0 ? { localHooks: pageHooks } : {}),
      ...(realtimeConnections.length > 0 ? { realtimeConnections } : {}),
    },
  };
}

async function hydrateFullLangGraphNodes(
  ctx: QueryCtx,
  projectId: Id<"projects">,
  nodes: Doc<"canvas_architecture_nodes">[],
  targetNodeIds?: Set<string>,
): Promise<Doc<"canvas_architecture_nodes">[]> {
  const langgraphNodes = nodes.filter(
    (n) =>
      n.type === "langgraph" && (!targetNodeIds || targetNodeIds.has(n.nodeId)),
  );
  if (langgraphNodes.length === 0) return nodes;

  const [graphs, tools, agents, resources, steps, edges] = await Promise.all([
    targetNodeIds
      ? Promise.all(
        langgraphNodes.map((n) =>
          ctx.db
            .query("langgraph_graphs")
            .withIndex("by_project_node", (q) =>
              q.eq("projectId", projectId).eq("nodeId", n.nodeId),
            )
            .unique(),
        ),
      ).then((rows) =>
        rows.filter((r): r is Doc<"langgraph_graphs"> => r !== null),
      )
      : ctx.db
        .query("langgraph_graphs")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
    targetNodeIds
      ? Promise.all(
        langgraphNodes.map((n) =>
          ctx.db
            .query("langgraph_tools")
            .withIndex("by_project_node", (q) =>
              q.eq("projectId", projectId).eq("nodeId", n.nodeId),
            )
            .collect(),
        ),
      ).then((lists) => lists.flat())
      : ctx.db
        .query("langgraph_tools")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
    targetNodeIds
      ? Promise.all(
        langgraphNodes.map((n) =>
          ctx.db
            .query("langgraph_agents")
            .withIndex("by_project_node", (q) =>
              q.eq("projectId", projectId).eq("nodeId", n.nodeId),
            )
            .collect(),
        ),
      ).then((lists) => lists.flat())
      : ctx.db
        .query("langgraph_agents")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
    targetNodeIds
      ? Promise.all(
        langgraphNodes.map((n) =>
          ctx.db
            .query("langgraph_resources")
            .withIndex("by_project_node", (q) =>
              q.eq("projectId", projectId).eq("nodeId", n.nodeId),
            )
            .collect(),
        ),
      ).then((lists) => lists.flat())
      : ctx.db
        .query("langgraph_resources")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
    targetNodeIds
      ? Promise.all(
        langgraphNodes.map((n) =>
          ctx.db
            .query("canvas_backend_langgraph_steps")
            .withIndex("by_project_node", (q) =>
              q.eq("projectId", projectId).eq("nodeId", n.nodeId),
            )
            .collect(),
        ),
      ).then((lists) => lists.flat())
      : ctx.db
        .query("canvas_backend_langgraph_steps")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
    targetNodeIds
      ? Promise.all(
        langgraphNodes.map((n) =>
          ctx.db
            .query("canvas_backend_langgraph_edges")
            .withIndex("by_project_node", (q) =>
              q.eq("projectId", projectId).eq("nodeId", n.nodeId),
            )
            .collect(),
        ),
      ).then((lists) => lists.flat())
      : ctx.db
        .query("canvas_backend_langgraph_edges")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
  ]);

  const graphsByNodeId = new Map(graphs.map((g) => [g.nodeId, g]));
  const toolsByNodeId = new Map<string, Doc<"langgraph_tools">[]>();
  for (const t of tools) {
    const list = toolsByNodeId.get(t.nodeId) ?? [];
    list.push(t);
    toolsByNodeId.set(t.nodeId, list);
  }
  const agentsByNodeId = new Map<string, Doc<"langgraph_agents">[]>();
  for (const a of agents) {
    const list = agentsByNodeId.get(a.nodeId) ?? [];
    list.push(a);
    agentsByNodeId.set(a.nodeId, list);
  }
  const resourcesByNodeId = new Map<string, Doc<"langgraph_resources">[]>();
  for (const r of resources) {
    const list = resourcesByNodeId.get(r.nodeId) ?? [];
    list.push(r);
    resourcesByNodeId.set(r.nodeId, list);
  }
  const stepsByNodeId = new Map<string, Doc<"canvas_backend_langgraph_steps">[]>();
  for (const s of steps) {
    const list = stepsByNodeId.get(s.nodeId) ?? [];
    list.push(s);
    stepsByNodeId.set(s.nodeId, list);
  }
  const edgesByNodeId = new Map<string, Doc<"canvas_backend_langgraph_edges">[]>();
  for (const e of edges) {
    const list = edgesByNodeId.get(e.nodeId) ?? [];
    list.push(e);
    edgesByNodeId.set(e.nodeId, list);
  }

  const bundles = buildLangGraphBundlesByNodeId({
    graphs,
    tools,
    agents,
    resources,
    steps,
    edges,
  });

  return nodes.map((node) => {
    if (node.type !== "langgraph") return node;
    if (targetNodeIds && !targetNodeIds.has(node.nodeId)) return node;

    const bundle = bundles[node.nodeId];
    if (!bundle) return node;

    const gDoc = graphsByNodeId.get(node.nodeId);
    const tDocs = toolsByNodeId.get(node.nodeId) ?? [];
    const aDocs = agentsByNodeId.get(node.nodeId) ?? [];
    const rDocs = resourcesByNodeId.get(node.nodeId) ?? [];
    const sDocs = stepsByNodeId.get(node.nodeId) ?? [];
    const eDocs = edgesByNodeId.get(node.nodeId) ?? [];

    const customLlmNodes = rDocs
      .filter(
        (
          r,
        ): r is Doc<"langgraph_resources"> & {
          payload: { kind: "llm"; llm: Extract<Doc<"langgraph_resources">["payload"], { kind: "llm" }>["llm"] };
        } => r.payload.kind === "llm",
      )
      .map((r) => r.payload.llm);

    const customLlmRefNodes = rDocs
      .filter(
        (
          r,
        ): r is Doc<"langgraph_resources"> & {
          payload: { kind: "llm_ref"; llmRef: Extract<Doc<"langgraph_resources">["payload"], { kind: "llm_ref" }>["llmRef"] };
        } => r.payload.kind === "llm_ref",
      )
      .map((r) => r.payload.llmRef);

    const customToolRefNodes = rDocs
      .filter(
        (
          r,
        ): r is Doc<"langgraph_resources"> & {
          payload: { kind: "tool_ref"; toolRef: Extract<Doc<"langgraph_resources">["payload"], { kind: "tool_ref" }>["toolRef"] };
        } => r.payload.kind === "tool_ref",
      )
      .map((r) => r.payload.toolRef);

    const middlewareDefinitions = rDocs
      .filter(
        (
          r,
        ): r is Doc<"langgraph_resources"> & {
          payload: { kind: "middleware"; middleware: Extract<Doc<"langgraph_resources">["payload"], { kind: "middleware" }>["middleware"] };
        } => r.payload.kind === "middleware",
      )
      .map((r) => r.payload.middleware);

    const customMiddlewareRefNodes = rDocs
      .filter(
        (
          r,
        ): r is Doc<"langgraph_resources"> & {
          payload: { kind: "middleware_ref"; middlewareRef: Extract<Doc<"langgraph_resources">["payload"], { kind: "middleware_ref" }>["middlewareRef"] };
        } => r.payload.kind === "middleware_ref",
      )
      .map((r) => r.payload.middlewareRef);

    const memoryDefinitions = rDocs
      .filter(
        (
          r,
        ): r is Doc<"langgraph_resources"> & {
          payload: { kind: "memory"; memory: Extract<Doc<"langgraph_resources">["payload"], { kind: "memory" }>["memory"] };
        } => r.payload.kind === "memory",
      )
      .map((r) => r.payload.memory);

    const customMemoryRefNodes = rDocs
      .filter(
        (
          r,
        ): r is Doc<"langgraph_resources"> & {
          payload: { kind: "memory_ref"; memoryRef: Extract<Doc<"langgraph_resources">["payload"], { kind: "memory_ref" }>["memoryRef"] };
        } => r.payload.kind === "memory_ref",
      )
      .map((r) => r.payload.memoryRef);

    const customAgentRefNodes = rDocs
      .filter(
        (
          r,
        ): r is Doc<"langgraph_resources"> & {
          payload: { kind: "agent_ref"; agentRef: Extract<Doc<"langgraph_resources">["payload"], { kind: "agent_ref" }>["agentRef"] };
        } => r.payload.kind === "agent_ref",
      )
      .map((r) => r.payload.agentRef);

    const customNodeRefNodes = rDocs
      .filter(
        (
          r,
        ): r is Doc<"langgraph_resources"> & {
          payload: { kind: "node_ref"; nodeRef: Extract<Doc<"langgraph_resources">["payload"], { kind: "node_ref" }>["nodeRef"] };
        } => r.payload.kind === "node_ref",
      )
      .map((r) => r.payload.nodeRef);

    const customStateReducerRefNodes = rDocs
      .filter(
        (
          r,
        ): r is Doc<"langgraph_resources"> & {
          payload: { kind: "state_reducer_ref"; stateReducerRef: Extract<Doc<"langgraph_resources">["payload"], { kind: "state_reducer_ref" }>["stateReducerRef"] };
        } => r.payload.kind === "state_reducer_ref",
      )
      .map((r) => r.payload.stateReducerRef);

    const customTransformerNodes = rDocs
      .filter(
        (
          r,
        ): r is Doc<"langgraph_resources"> & {
          payload: { kind: "transformer"; transformer: Extract<Doc<"langgraph_resources">["payload"], { kind: "transformer" }>["transformer"] };
        } => r.payload.kind === "transformer",
      )
      .map((r) => r.payload.transformer);

    const customTransformerRefNodes = rDocs
      .filter(
        (
          r,
        ): r is Doc<"langgraph_resources"> & {
          payload: { kind: "transformer_ref"; transformerRef: Extract<Doc<"langgraph_resources">["payload"], { kind: "transformer_ref" }>["transformerRef"] };
        } => r.payload.kind === "transformer_ref",
      )
      .map((r) => r.payload.transformerRef);

    const customTypesNodes = rDocs
      .filter(
        (
          r,
        ): r is Doc<"langgraph_resources"> & {
          payload: { kind: "types"; typesNode: Extract<Doc<"langgraph_resources">["payload"], { kind: "types" }>["typesNode"] };
        } => r.payload.kind === "types",
      )
      .map((r) => r.payload.typesNode);

    const customTypesRefNodes = rDocs
      .filter(
        (
          r,
        ): r is Doc<"langgraph_resources"> & {
          payload: { kind: "types_ref"; typesRef: Extract<Doc<"langgraph_resources">["payload"], { kind: "types_ref" }>["typesRef"] };
        } => r.payload.kind === "types_ref",
      )
      .map((r) => r.payload.typesRef);

    const base = node.data;
    const label =
      base && "label" in base && typeof base.label === "string"
        ? base.label
        : undefined;
    const description =
      base && "description" in base && typeof base.description === "string"
        ? base.description
        : undefined;
    const parentId =
      base && "parentId" in base && typeof base.parentId === "string"
        ? base.parentId
        : undefined;
    const position =
      base && "position" in base ? base.position : node.position;
    const style = base && "style" in base ? base.style : undefined;
    const width = base && "width" in base ? base.width : undefined;
    const height = base && "height" in base ? base.height : undefined;
    const color = base && "color" in base ? base.color : undefined;
    const envVars = base && "envVars" in base ? base.envVars : undefined;
    const stackOrder =
      base && "stackOrder" in base ? base.stackOrder : undefined;

    return {
      ...node,
      data: {
        ...(label !== undefined ? { label } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(parentId !== undefined ? { parentId } : {}),
        ...(position !== undefined ? { position } : {}),
        ...(style !== undefined ? { style } : {}),
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {}),
        ...(color !== undefined ? { color } : {}),
        ...(envVars !== undefined ? { envVars } : {}),
        ...(stackOrder !== undefined ? { stackOrder } : {}),
        studioNormalized: true,
        ...(gDoc?.version !== undefined ? { version: gDoc.version } : {}),
        ...(gDoc?.recursionLimit !== undefined
          ? { recursionLimit: gDoc.recursionLimit }
          : {}),
        ...(gDoc?.stepTimeoutMs !== undefined
          ? { stepTimeoutMs: gDoc.stepTimeoutMs }
          : {}),
        ...(gDoc?.trackTokenUsage !== undefined
          ? { trackTokenUsage: gDoc.trackTokenUsage }
          : {}),
        ...(gDoc?.langGraphTrackTokenUsage !== undefined
          ? { langGraphTrackTokenUsage: gDoc.langGraphTrackTokenUsage }
          : {}),
        ...(gDoc ? { inputChannels: gDoc.inputChannels } : {}),
        ...(gDoc ? { stateChannels: gDoc.stateChannels } : {}),
        ...(gDoc?.customReducers !== undefined
          ? { customReducers: gDoc.customReducers }
          : {}),
        ...(gDoc?.outputChannels !== undefined
          ? { outputChannels: gDoc.outputChannels }
          : {}),
        ...(gDoc?.outputPorts !== undefined
          ? { outputPorts: gDoc.outputPorts }
          : {}),
        ...(gDoc?.memoryConfig !== undefined
          ? { memoryConfig: gDoc.memoryConfig }
          : {}),
        ...(gDoc?.mcpServerConnections !== undefined
          ? { mcpServerConnections: gDoc.mcpServerConnections }
          : {}),
        ...(gDoc?.startNodePosition !== undefined
          ? { startNodePosition: gDoc.startNodePosition }
          : {}),
        ...(gDoc?.stateNodePosition !== undefined
          ? { stateNodePosition: gDoc.stateNodePosition }
          : {}),
        ...(gDoc?.checkpointerNodePosition !== undefined
          ? { checkpointerNodePosition: gDoc.checkpointerNodePosition }
          : {}),
        ...(gDoc?.endNodePosition !== undefined
          ? { endNodePosition: gDoc.endNodePosition }
          : {}),
        ...(gDoc?.agentNodePosition !== undefined
          ? { agentNodePosition: gDoc.agentNodePosition }
          : {}),
        ...(gDoc?.endNodes !== undefined ? { endNodes: gDoc.endNodes } : {}),
        ...(tDocs.length > 0
          ? {
            toolDefinitions: tDocs.map((t) => {
              const { _id, _creationTime, projectId: _p, nodeId: _n, updatedAt: _u, ...rest } = t;
              void _id;
              void _creationTime;
              void _p;
              void _n;
              void _u;
              return { ...rest, id: t.toolId };
            }),
          }
          : {}),
        ...(aDocs.length > 0
          ? {
            agentDefinitions: aDocs.map((a) => {
              const { _id, _creationTime, projectId: _p, nodeId: _n, updatedAt: _u, ...rest } = a;
              void _id;
              void _creationTime;
              void _p;
              void _n;
              void _u;
              return rest;
            }),
          }
          : {}),
        ...(sDocs.length > 0
          ? {
            graphSteps: sDocs.map((s) => {
              const { _id, _creationTime, projectId: _p, nodeId: _n, updatedAt: _u, stepId, ...rest } = s;
              void _id;
              void _creationTime;
              void _p;
              void _n;
              void _u;
              return { id: stepId, ...rest };
            }),
          }
          : {}),
        ...(eDocs.length > 0
          ? {
            graphEdges: eDocs.map((e) => {
              const { _id, _creationTime, projectId: _p, nodeId: _n, updatedAt: _u, edgeId, ...rest } = e;
              void _id;
              void _creationTime;
              void _p;
              void _n;
              void _u;
              return { id: edgeId, ...rest };
            }),
          }
          : {}),
        ...(customLlmNodes.length > 0 ? { customLlmNodes } : {}),
        ...(customLlmRefNodes.length > 0 ? { customLlmRefNodes } : {}),
        ...(customToolRefNodes.length > 0 ? { customToolRefNodes } : {}),
        ...(middlewareDefinitions.length > 0 ? { middlewareDefinitions } : {}),
        ...(customMiddlewareRefNodes.length > 0
          ? { customMiddlewareRefNodes }
          : {}),
        ...(memoryDefinitions.length > 0 ? { memoryDefinitions } : {}),
        ...(customMemoryRefNodes.length > 0 ? { customMemoryRefNodes } : {}),
        ...(customAgentRefNodes.length > 0 ? { customAgentRefNodes } : {}),
        ...(customNodeRefNodes.length > 0 ? { customNodeRefNodes } : {}),
        ...(customStateReducerRefNodes.length > 0
          ? { customStateReducerRefNodes }
          : {}),
        ...(customTransformerNodes.length > 0
          ? {
            customTransformerNodes,
            transformerDefinitions: customTransformerNodes,
          }
          : {}),
        ...(customTransformerRefNodes.length > 0
          ? { customTransformerRefNodes }
          : {}),
        ...(customTypesNodes.length > 0
          ? { customTypesNodes, typesDefinitions: customTypesNodes }
          : {}),
        ...(customTypesRefNodes.length > 0 ? { customTypesRefNodes } : {}),
      },
    };
  });
}

async function loadHydratedBackendElements(
  ctx: QueryCtx,
  projectId: Id<"projects">,
  view: CanvasViewMode = "all",
) {
  if (view === "schema") {
    const [schemaNodes, schemaEdges] = await Promise.all([
      ctx.db
        .query("canvas_schema_nodes")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
      ctx.db
        .query("canvas_schema_edges")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
    ]);

    schemaNodes.sort((a, b) => (a.fractionalIndex < b.fractionalIndex ? -1 : 1));
    schemaEdges.sort((a, b) => (a.fractionalIndex < b.fractionalIndex ? -1 : 1));

    return {
      nodes: schemaNodes,
      edges: schemaEdges,
      schemaNodes: EMPTY_SCHEMA_NODES,
      endpoints: [],
      events: [],
      testCases: [],
      identityProviders: [],
    };
  }

  const [
    archNodes,
    archEdges,
    schemaNodes,
    schemaEdges,
    endpoints,
    events,
    testCases,
    identityProviders,
    wpSections,
    wpActions,
    wpBindings,
    wpHooks,
    wpRealtimeConnections,
    lgGraphs,
    lgSteps,
    lgAgents,
  ] = await Promise.all([
    ctx.db
      .query("canvas_architecture_nodes")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_architecture_edges")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_schema_nodes")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    view === "all"
      ? ctx.db
        .query("canvas_schema_edges")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect()
      : Promise.resolve(EMPTY_SCHEMA_EDGES),
    ctx.db
      .query("canvas_backend_endpoints")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_backend_events")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_backend_test_cases")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_backend_identity_providers")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_webpage_sections")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_webpage_actions")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_webpage_component_bindings")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_webpage_hooks")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_webpage_realtime_connections")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    view === "architecture" || view === "sequence"
      ? ctx.db
        .query("langgraph_graphs")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect()
      : Promise.resolve(EMPTY_LG_GRAPHS),
    view === "architecture" || view === "sequence"
      ? ctx.db
        .query("canvas_backend_langgraph_steps")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect()
      : Promise.resolve(EMPTY_LG_STEPS),
    view === "architecture" || view === "sequence"
      ? ctx.db
        .query("langgraph_agents")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect()
      : Promise.resolve(EMPTY_LG_AGENTS),
  ]);

  let hydratedArchNodes: Doc<"canvas_architecture_nodes">[] = archNodes.map((node) =>
    hydrateWebPageNode(
      node,
      wpSections,
      wpActions,
      wpBindings,
      wpHooks,
      wpRealtimeConnections,
    ),
  );

  if (view === "all") {
    hydratedArchNodes = await hydrateFullLangGraphNodes(
      ctx,
      projectId,
      hydratedArchNodes,
    );
  } else {
    const slimSummaries = buildLangGraphSlimSummariesByNodeId({
      graphs: lgGraphs,
      steps: lgSteps,
      agents: lgAgents,
    });
    hydratedArchNodes = hydratedArchNodes.map((node) => {
      if (node.type !== "langgraph") return node;
      const summary = slimSummaries[node.nodeId];
      return summary ? overlaySlimLangGraphSummary(node, summary) : node;
    });
  }

  schemaNodes.sort((a, b) => (a.fractionalIndex < b.fractionalIndex ? -1 : 1));
  const combinedNodes: AnyCanvasNodeDoc[] =
    view === "all"
      ? [...hydratedArchNodes, ...schemaNodes]
      : hydratedArchNodes;
  combinedNodes.sort((a, b) => (a.fractionalIndex < b.fractionalIndex ? -1 : 1));

  const combinedEdges: AnyCanvasEdgeDoc[] =
    view === "all" ? [...archEdges, ...schemaEdges] : archEdges;
  combinedEdges.sort((a, b) => (a.fractionalIndex < b.fractionalIndex ? -1 : 1));

  log(
    `[loadHydratedBackendElements] Returning (${view}): ${combinedNodes.length} nodes (${schemaNodes.length} schema), ${combinedEdges.length} edges, ${endpoints.length} endpoints, ${events.length} events, ${identityProviders.length} idps, ${testCases.length} testCases for project: ${projectId}`,
  );

  return {
    nodes: combinedNodes,
    edges: combinedEdges,
    schemaNodes: view === "all" ? EMPTY_SCHEMA_NODES : schemaNodes,
    endpoints: endpoints.map((e) => ({
      ...e.data,
      nodeId: e.nodeId,
      id: e.endpointId,
    })),
    events: events.map((e) => ({
      ...e.data,
      nodeId: e.nodeId,
      variant: e.variant,
      id: e.eventId,
    })),
    testCases: testCases.map((t) => ({ ...t.data, id: t.testCaseId })),
    identityProviders: identityProviders.map((p) => ({
      ...p.data,
      nodeId: p.nodeId,
      id: p.providerId,
    })),
  };
}

export const getCanvasRevision = query({
  args: { projectId: v.id("projects") },
  async handler(ctx, args) {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return { revision: 0 };
    }
    const project = await ctx.db.get(args.projectId);
    return { revision: project?.canvasRevision ?? 0 };
  },
});


const getBackendElementsArgs = {
  projectId: v.id("projects"),
  view: v.optional(
    v.union(
      v.literal("architecture"),
      v.literal("schema"),
      v.literal("sequence"),
      v.literal("all"),
    ),
  ),
};

export async function getBackendElementsHandler(
  ctx: QueryCtx,
  args: ObjectType<typeof getBackendElementsArgs>,
) {
  log(`[getBackendElements] Querying canvas elements for project: ${args.projectId}`);
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    return {
      nodes: [],
      edges: [],
      schemaNodes: [],
      endpoints: [],
      events: [],
      testCases: [],
      identityProviders: [],
    };
  }

  return loadHydratedBackendElements(ctx, args.projectId, args.view ?? "all");
}

export const getBackendElements = query({
  args: getBackendElementsArgs,
  handler: getBackendElementsHandler,
});

/**
 * Queries hydrated backend canvas elements using a validated API key for MCP clients.
 */
export const getBackendElementsByApiKey = query({
  args: {
    apiKey: v.string(),
    projectId: v.id("projects"),
    view: v.optional(
      v.union(
        v.literal("architecture"),
        v.literal("schema"),
        v.literal("sequence"),
        v.literal("all"),
      ),
    ),
  },
  async handler(ctx, args) {
    const keyHash = await hashApiKey(args.apiKey);
    const keyRecord = await ctx.db
      .query("api_keys")
      .withIndex("by_key_hash", (q) => q.eq("keyHash", keyHash))
      .unique();

    if (!keyRecord) {
      throw new ConvexError({
        code: "UNAUTHORIZED",
        message: "Invalid API key",
      });
    }

    if (keyRecord.projectId && keyRecord.projectId !== args.projectId) {
      throw new ConvexError({
        code: "UNAUTHORIZED",
        message: "API key is not authorized for this project",
      });
    }

    const project = await ctx.db.get(args.projectId);
    if (!project) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Project not found",
      });
    }

    let isAuthorized = project.isPublished === true;
    if (!isAuthorized) {
      if (project.organizationId) {
        isAuthorized =
          project.createdBy === keyRecord.userId ||
          (await isUserAuthorizedForOrg(
            ctx,
            keyRecord.userId,
            project.organizationId,
            keyRecord.orgId,
          ));
      } else {
        isAuthorized = project.createdBy === keyRecord.userId;
      }
    }

    if (!isAuthorized) {
      throw new ConvexError({
        code: "UNAUTHORIZED",
        message: "Not authorized to access this project",
      });
    }

    return loadHydratedBackendElements(ctx, args.projectId, args.view ?? "all");
  },
});

export const getTargetedBackendElements = query({
  args: {
    projectId: v.id("projects"),
    ...targetedCanvasElementsFilterValidators,
  },
  async handler(ctx, args) {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return {
        nodes: [],
        edges: [],
        endpoints: [],
        events: [],
        testCases: [],
        identityProviders: [],
      };
    }

    const explicitNodeIds = new Set(
      (args.nodeIds ?? []).map((id) => id.trim()).filter(Boolean),
    );
    const uniqueTestCaseIds = Array.from(
      new Set((args.testCaseIds ?? []).map((id) => id.trim()).filter(Boolean)),
    );

    // 1. Fetch targeted test cases first so any targetNodeId can join the node fetch set
    const testCaseDocs = (
      await Promise.all(
        uniqueTestCaseIds.map((testCaseId) =>
          ctx.db
            .query("canvas_backend_test_cases")
            .withIndex("by_project_test_case", (q) =>
              q.eq("projectId", args.projectId).eq("testCaseId", testCaseId),
            )
            .unique(),
        ),
      )
    ).filter((doc): doc is Doc<"canvas_backend_test_cases"> => doc !== null);

    const allNodeIdsToFetch = new Set<string>(explicitNodeIds);
    for (const ref of args.endpointRefs ?? []) {
      if (ref.nodeId.trim()) allNodeIdsToFetch.add(ref.nodeId.trim());
    }
    for (const ref of args.eventRefs ?? []) {
      if (ref.nodeId.trim()) allNodeIdsToFetch.add(ref.nodeId.trim());
    }
    for (const ref of args.identityProviderRefs ?? []) {
      if (ref.nodeId.trim()) allNodeIdsToFetch.add(ref.nodeId.trim());
    }
    for (const tc of testCaseDocs) {
      if (tc.data.targetNodeId?.trim()) {
        allNodeIdsToFetch.add(tc.data.targetNodeId.trim());
      }
    }

    // 2. Fetch targeted nodes + child sub-items for explicitly referenced nodes + specific sub-item refs
    const includeEdges = args.includeConnectedEdges !== false;

    const [
      explicitAndParentNodeDocs,
      nodeEndpointLists,
      specificEndpointDocs,
      nodeEventLists,
      specificEventDocs,
      nodeProviderLists,
      specificProviderDocs,
      outgoingEdgeLists,
    ] = await Promise.all([
      Promise.all(
        Array.from(allNodeIdsToFetch).map((nodeId) =>
          findCanvasNode(ctx, args.projectId, nodeId).then((res) => res?.doc ?? null),
        ),
      ),
      Promise.all(
        Array.from(explicitNodeIds).map((nodeId) =>
          ctx.db
            .query("canvas_backend_endpoints")
            .withIndex("by_project_node", (q) =>
              q.eq("projectId", args.projectId).eq("nodeId", nodeId),
            )
            .collect(),
        ),
      ),
      Promise.all(
        (args.endpointRefs ?? [])
          .filter((r) => !explicitNodeIds.has(r.nodeId))
          .map((r) =>
            ctx.db
              .query("canvas_backend_endpoints")
              .withIndex("by_node_endpoint", (q) =>
                q.eq("nodeId", r.nodeId).eq("endpointId", r.endpointId),
              )
              .first(),
          ),
      ),
      Promise.all(
        Array.from(explicitNodeIds).map((nodeId) =>
          ctx.db
            .query("canvas_backend_events")
            .withIndex("by_project_node", (q) =>
              q.eq("projectId", args.projectId).eq("nodeId", nodeId),
            )
            .collect(),
        ),
      ),
      Promise.all(
        (args.eventRefs ?? [])
          .filter((r) => !explicitNodeIds.has(r.nodeId))
          .map((r) =>
            ctx.db
              .query("canvas_backend_events")
              .withIndex("by_node_event", (q) =>
                q.eq("nodeId", r.nodeId).eq("eventId", r.eventId),
              )
              .first(),
          ),
      ),
      Promise.all(
        Array.from(explicitNodeIds).map((nodeId) =>
          ctx.db
            .query("canvas_backend_identity_providers")
            .withIndex("by_project_node", (q) =>
              q.eq("projectId", args.projectId).eq("nodeId", nodeId),
            )
            .collect(),
        ),
      ),
      Promise.all(
        (args.identityProviderRefs ?? [])
          .filter((r) => !explicitNodeIds.has(r.nodeId))
          .map((r) =>
            ctx.db
              .query("canvas_backend_identity_providers")
              .withIndex("by_node_provider", (q) =>
                q.eq("nodeId", r.nodeId).eq("providerId", r.providerId),
              )
              .unique(),
          ),
      ),
      includeEdges
        ? Promise.all(
          Array.from(allNodeIdsToFetch).map((nodeId) =>
            listConnectedCanvasEdges(ctx, args.projectId, nodeId),
          ),
        )
        : Promise.resolve(EMPTY_CONNECTED_EDGE_LISTS),
    ]);

    const nodeMap = new Map<string, AnyCanvasNodeDoc>();
    for (const doc of explicitAndParentNodeDocs) {
      if (doc) nodeMap.set(doc.nodeId, doc);
    }

    const edgeMap = new Map<string, AnyCanvasEdgeDoc>();
    for (const item of outgoingEdgeLists.flat()) {
      edgeMap.set(item.doc.edgeId, item.doc);
    }

    // Fetch 1-hop neighbor nodes referenced by connected edges so connections format with labels
    if (includeEdges && edgeMap.size > 0) {
      const neighborNodeIds = new Set<string>();
      for (const edge of edgeMap.values()) {
        if (!nodeMap.has(edge.source)) neighborNodeIds.add(edge.source);
        if (!nodeMap.has(edge.target)) neighborNodeIds.add(edge.target);
      }
      if (neighborNodeIds.size > 0) {
        const neighborDocs = await Promise.all(
          Array.from(neighborNodeIds).map((nodeId) =>
            findCanvasNode(ctx, args.projectId, nodeId).then((res) => res?.doc ?? null),
          ),
        );
        for (const doc of neighborDocs) {
          if (doc) nodeMap.set(doc.nodeId, doc);
        }

        // For any 1-hop parent WebApp neighbor (e.g. when the user @-references a WebPage),
        // also include its auth/payments/email integration edges and nodes so callers never
        // conclude that AuthNode is disconnected from the WebApp.
        const neighborWebApps = neighborDocs.filter(
          (doc): doc is Doc<"canvas_architecture_nodes"> =>
            doc !== null && doc.type === "webApp",
        );
        if (neighborWebApps.length > 0) {
          const [webAppOutLists, webAppInLists] = await Promise.all([
            Promise.all(
              neighborWebApps.map((app) =>
                ctx.db
                  .query("canvas_architecture_edges")
                  .withIndex("by_project_source", (q) =>
                    q.eq("projectId", args.projectId).eq("source", app.nodeId),
                  )
                  .collect(),
              ),
            ),
            Promise.all(
              neighborWebApps.map((app) =>
                ctx.db
                  .query("canvas_architecture_edges")
                  .withIndex("by_project_target", (q) =>
                    q.eq("projectId", args.projectId).eq("target", app.nodeId),
                  )
                  .collect(),
              ),
            ),
          ]);
          const webAppNodeIds = new Set(neighborWebApps.map((w) => w.nodeId));
          const candidateEdges = [...webAppOutLists.flat(), ...webAppInLists.flat()];
          const secondHopNodeIds = new Set<string>();
          for (const edge of candidateEdges) {
            const otherId = webAppNodeIds.has(edge.source) ? edge.target : edge.source;
            if (!nodeMap.has(otherId)) secondHopNodeIds.add(otherId);
          }
          const integrationTypes = new Set([
            "auth",
            "payments",
            "email",
            "identity_provider",
          ]);
          const includedSecondHopIds = new Set<string>();
          if (secondHopNodeIds.size > 0) {
            const secondHopDocs = await Promise.all(
              Array.from(secondHopNodeIds).map((nodeId) =>
                ctx.db
                  .query("canvas_architecture_nodes")
                  .withIndex("by_project_node", (q) =>
                    q.eq("projectId", args.projectId).eq("nodeId", nodeId),
                  )
                  .unique(),
              ),
            );
            for (const doc of secondHopDocs) {
              if (doc && integrationTypes.has(String(doc.type || ""))) {
                nodeMap.set(doc.nodeId, doc);
                includedSecondHopIds.add(doc.nodeId);
              }
            }
          }
          for (const edge of candidateEdges) {
            const otherId = webAppNodeIds.has(edge.source) ? edge.target : edge.source;
            const existingOther = nodeMap.get(otherId);
            if (
              includedSecondHopIds.has(otherId) ||
              (existingOther && integrationTypes.has(String(existingOther.type || "")))
            ) {
              edgeMap.set(edge.edgeId, edge);
            }
          }
        }
      }
    }

    const endpointMap = new Map<string, Doc<"canvas_backend_endpoints">>();
    for (const ep of [
      ...nodeEndpointLists.flat(),
      ...specificEndpointDocs.filter(
        (d): d is Doc<"canvas_backend_endpoints"> =>
          d !== null && d.projectId === args.projectId,
      ),
    ]) {
      endpointMap.set(`${ep.nodeId}:${ep.endpointId}`, ep);
    }

    const eventMap = new Map<string, Doc<"canvas_backend_events">>();
    for (const ev of [
      ...nodeEventLists.flat(),
      ...specificEventDocs.filter(
        (d): d is Doc<"canvas_backend_events"> =>
          d !== null && d.projectId === args.projectId,
      ),
    ]) {
      eventMap.set(`${ev.nodeId}:${ev.eventId}`, ev);
    }

    const providerMap = new Map<string, Doc<"canvas_backend_identity_providers">>();
    for (const prov of [
      ...nodeProviderLists.flat(),
      ...specificProviderDocs.filter(
        (d): d is Doc<"canvas_backend_identity_providers"> =>
          d !== null && d.projectId === args.projectId,
      ),
    ]) {
      providerMap.set(`${prov.nodeId}:${prov.providerId}`, prov);
    }

    const rawNodes = Array.from(nodeMap.values()).sort((a, b) =>
      a.fractionalIndex < b.fractionalIndex ? -1 : 1,
    );
    const rawArchNodes = rawNodes.filter(
      (n): n is Doc<"canvas_architecture_nodes"> => n.type === "langgraph",
    );
    const hydratedLangGraphNodes = await hydrateFullLangGraphNodes(
      ctx,
      args.projectId,
      rawArchNodes,
      new Set(rawArchNodes.map((n) => n.nodeId)),
    );
    const hydratedLangGraphById = new Map(
      hydratedLangGraphNodes.map((n) => [n.nodeId, n]),
    );
    const nodes: AnyCanvasNodeDoc[] = rawNodes.map(
      (n) => hydratedLangGraphById.get(n.nodeId) ?? n,
    );
    const edges = Array.from(edgeMap.values()).sort((a, b) =>
      a.fractionalIndex < b.fractionalIndex ? -1 : 1,
    );

    log(
      `[getTargetedBackendElements] Returning ${nodes.length} nodes, ${edges.length} edges, ${endpointMap.size} endpoints, ${eventMap.size} events, ${providerMap.size} idps, ${testCaseDocs.length} testCases for project: ${args.projectId}`,
    );

    return {
      nodes,
      edges,
      endpoints: Array.from(endpointMap.values()).map((e) => ({
        ...e.data,
        nodeId: e.nodeId,
        id: e.endpointId,
      })),
      events: Array.from(eventMap.values()).map((e) => ({
        ...e.data,
        nodeId: e.nodeId,
        variant: e.variant,
        id: e.eventId,
      })),
      testCases: testCaseDocs.map((t) => ({ ...t.data, id: t.testCaseId })),
      identityProviders: Array.from(providerMap.values()).map((p) => ({
        ...p.data,
        nodeId: p.nodeId,
        id: p.providerId,
      })),
    };
  },
});
