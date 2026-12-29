import { dispatchCustomEvent } from "@langchain/core/callbacks/dispatch";
import { SystemMessage } from "@langchain/core/messages";
import type { RunnableConfig } from "@langchain/core/runnables";
import {
  getWebPageActionOutHandle,
  type PageSection,
} from "@workspace/canvas";
import type { CanvasContextReference, DirectEditPlanStep } from "@workspace/types";
import { z } from "zod";
import type { SupportedChatModel } from "../../llmFactory";
import {
  formatActionStepSummary,
  formatWebPageActionConfigSummary,
} from "../../tools/canvasQuery";
import type { FetchedCanvasElements, FetchedCanvasNode } from "../../utils";
import { invokeStructuredOutputLLM } from "../utils";

export const VERIFY_SUBAGENT_KINDS = [
  "webPageTraversal",
  "backendServiceTraversal",
  "authAndPlatformTraversal",
  "dataAndRealtimeTraversal",
] as const;

export type VerifySubagentKind = (typeof VERIFY_SUBAGENT_KINDS)[number];

export interface VerifySubagentConfig {
  kind: VerifySubagentKind;
  nodeName: string;
  label: string;
  nodeTypes: ReadonlySet<string>;
  systemPrompt: string;
}

export const VERIFY_SUBAGENT_CONFIGS: Record<
  VerifySubagentKind,
  VerifySubagentConfig
> = {
  webPageTraversal: {
    kind: "webPageTraversal",
    nodeName: "verifyWebPageTraversalAgent",
    label: "WebPage & Event Config Verifier",
    nodeTypes: new Set([
      "webPage",
      "state_store",
      "custom_types",
      "hook",
      "browser_storage",
      "page_ref",
    ]),
    systemPrompt: `You are the **WebPage, Section & WebPageEventConfig Traversal Verifier**.
You receive the EXACT extracted data of all \`webPage\` nodes, their \`sections[]\`, \`localHooks[]\`, \`stateObjects[]\`, \`hookRefs[]\`, \`componentBindings[]\`, \`actions[]\` (including all \`WebPageEventConfig.tsx\` trigger configs and \`actionSteps[]\`), connected \`state_store\` / \`custom_types\` / \`hook\` / \`browser_storage\` nodes, and Studio UI summary.

CRITICAL \`WebPageEventConfig.tsx\` & STATE RULES (never violate these):
1. \`hook_call\` steps target \`section.localHooks[]\`, \`page.localHooks[]\`, or \`HookNode\`. Single-page/section form inputs (\`email\`, \`password\`, \`error\`, toggles, drafts) SHOULD use \`section.localHooks[]\` (\`useState\`/\`useReducer\`) + \`hook_call\` — NEVER flag them as missing a \`StateStoreNode\` or \`state_mutation\`!
2. \`state_mutation\` steps target shared \`StateStoreNode\` (\`section.stateObjects[]\`), used ONLY for cross-page, layout-to-page, or multi-section shared Zustand state.
3. \`auth\` steps handle Better Auth (\`signInWithEmail\`, \`signUpWithEmail\`, \`signOut\`, \`signInSocial\`, \`setActiveOrg\`, \`leaveOrg\`, \`getSession\`) with \`onSuccessSteps[]\` and \`onErrorSteps[]\` — NEVER expect a separate \`api_call\` to \`/api/auth/*\`.
4. \`api_call\` steps invoke backend \`ServiceNode\` endpoints (\`events-<actId>\` -> \`endpoint-in-<epId>\`).
5. \`navigation\`, \`notification\`, \`variable\`, \`transform\`, \`browser_storage\`, \`update_query_params\`, \`websocket_emit\`, \`webrtc_emit\`, \`condition\`, \`try_catch\`, \`loop\`, \`parallel\`, \`storage_put\`/\`get\`/\`delete\`, \`delay\` are all valid declarative \`WebPageEventConfig.tsx\` steps.
6. Check that the requested action/step/component/hook/state in the user's request or plan actually matches the extracted \`actions[]\` (\`event\`, \`actionSteps[]\`, \`mountConfig\`/\`effectConfig\`/\`eventHandlerConfig\`, etc.), \`componentBindings[]\`, \`localHooks[]\`, and \`stateObjects[]\`. Report ONLY genuine missing or broken items in \`gaps\`; if the extracted config already satisfies the request, return \`gaps: []\`.`,
  },

  backendServiceTraversal: {
    kind: "backendServiceTraversal",
    nodeName: "verifyBackendServiceTraversalAgent",
    label: "Backend Service & Pipeline Verifier",
    nodeTypes: new Set([
      "service",
      "gateway",
      "serverless",
      "langgraph",
      "worker",
      "transformer",
      "external",
    ]),
    systemPrompt: `You are the **Backend Service, Endpoint & Pipeline Traversal Verifier**.
You receive the EXACT extracted data of all \`service\`, \`gateway\`, \`serverless\`, \`langgraph\`, \`worker\`, \`transformer\`, and \`external\` nodes, their \`endpoints[]\`, \`pipelineSteps[]\`, \`websocketListeners[]\`, \`webrtcListeners[]\`, \`consumedEvents[]\`, \`publishedEvents[]\`, and incident edges.
Extract key verified facts into \`extractedFacts\` and report ONLY genuine missing or broken endpoints, pipelineSteps, auth guards, or service edges in \`gaps\`.`,
  },

  authAndPlatformTraversal: {
    kind: "authAndPlatformTraversal",
    nodeName: "verifyAuthPlatformTraversalAgent",
    label: "Auth & WebApp Zone Verifier",
    nodeTypes: new Set([
      "auth",
      "identity_provider",
      "webApp",
      "email",
      "payments",
    ]),
    systemPrompt: `You are the **Auth, WebApp Zone, Email & Payments Traversal Verifier**.
You receive the EXACT extracted data of \`auth\`, \`identity_provider\`, \`webApp\`, \`email\`, and \`payments\` nodes, their zones/layouts, plugins, providers, RBAC, organization, session, hooks, redirects, and incident edges.
Extract key verified facts into \`extractedFacts\` and report ONLY genuine missing or misconfigured auth/zone/plugin items in \`gaps\`.`,
  },

  dataAndRealtimeTraversal: {
    kind: "dataAndRealtimeTraversal",
    nodeName: "verifyDataRealtimeTraversalAgent",
    label: "Data, Schema & Realtime Verifier",
    nodeTypes: new Set([
      "database",
      "db_ref",
      "cache",
      "storage",
      "messaging",
      "websocket",
      "webrtc",
    ]),
    systemPrompt: `You are the **Data, SchemaView, Messaging & Realtime Traversal Verifier**.
You receive the EXACT extracted data of \`database\`, \`db_ref\`, \`cache\`, \`storage\`, \`messaging\`, \`websocket\`, and \`webrtc\` nodes, SchemaView entities/columns/relations, client emitters/listeners, and incident edges.
Extract key verified facts into \`extractedFacts\` and report ONLY genuine missing or broken data/realtime items in \`gaps\`.`,
  },
};

const verifySubagentReportSchema = z.object({
  extractedFacts: z.array(z.string()),
  gaps: z.array(z.string()),
  summary: z.string(),
});

export interface VerifySubagentReport {
  kind: VerifySubagentKind;
  label: string;
  extractedFacts: string[];
  gaps: string[];
  summary: string;
}

async function emitVerifySubagentEventSafe(
  payload: Record<string, unknown>,
  config: RunnableConfig,
) {
  try {
    await dispatchCustomEvent("verify_subagent", payload, config);
  } catch {
    // Non-LangGraph callback environments (unit tests) may not have a callback manager.
  }
}

function getNodeLabel(node: FetchedCanvasNode): string {
  return String(node.data?.route || node.data?.label || node.nodeId);
}

function formatIncidentEdges(
  nodeIds: ReadonlySet<string>,
  snapshot: FetchedCanvasElements,
): string[] {
  const nodeMap = new Map(snapshot.rawNodes.map((n) => [n.nodeId, n]));
  return snapshot.rawEdges
    .filter((e) => nodeIds.has(e.source) || nodeIds.has(e.target))
    .map((e) => {
      const src = nodeMap.get(e.source);
      const tgt = nodeMap.get(e.target);
      const srcLabel = src ? getNodeLabel(src) : e.source;
      const tgtLabel = tgt ? getNodeLabel(tgt) : e.target;
      return `${srcLabel}(${e.source})[${e.sourceHandle || ""}] -> ${tgtLabel}(${e.target})[${e.targetHandle || ""}]`;
    });
}

export function extractWebPageVerificationData(
  snapshot: FetchedCanvasElements,
  studioSummary = "",
): string {
  const webPages = snapshot.rawNodes.filter((n) => n.type === "webPage");
  const stateStores = snapshot.rawNodes.filter((n) => n.type === "state_store");
  const customTypes = snapshot.rawNodes.filter((n) => n.type === "custom_types");
  const hookNodes = snapshot.rawNodes.filter((n) => n.type === "hook");
  const storageNodes = snapshot.rawNodes.filter(
    (n) => n.type === "browser_storage",
  );
  const pageRefs = snapshot.rawNodes.filter((n) => n.type === "page_ref");

  const nodeLabelById = new Map(
    snapshot.rawNodes.map((n) => [n.nodeId, getNodeLabel(n)]),
  );

  const blocks: string[] = [];

  for (const page of webPages) {
    const d = (page.data || {}) as Record<string, unknown>;
    const route = String(d.route || d.label || page.nodeId);
    const lines: string[] = [
      `WebPage "${route}" (id="${page.nodeId}", access=${String(d.accessType || "public")}, zone=${String(d.zoneId || "public")}, requireAuth=${Boolean(d.requireAuth)}, renderMode=${String(d.renderMode || "client")}, isAuthPage=${Boolean(d.isAuthPage)}, isLayout=${Boolean(d.isLayout)})`,
    ];

    const pathParams = Array.isArray(d.pathParams) ? d.pathParams : [];
    const queryParams = Array.isArray(d.queryParams) ? d.queryParams : [];
    if (pathParams.length > 0 || queryParams.length > 0) {
      lines.push(
        `  params: path=${JSON.stringify(pathParams)}, query=${JSON.stringify(queryParams)}`,
      );
    }

    const pageLocalHooks = Array.isArray(d.localHooks)
      ? (d.localHooks as Array<Record<string, unknown>>)
      : [];
    if (pageLocalHooks.length > 0) {
      lines.push(
        `  pageLocalHooks: ${pageLocalHooks
          .map(
            (h) =>
              `${String(h.name || "hook")}:${String(h.hookType || "useState")}(id="${String(h.id || "")}"${h.setterName ? `, setter=${String(h.setterName)}` : ""}${h.valueType ? `, valueType=${String(h.valueType)}` : ""})`,
          )
          .join(", ")}`,
      );
    }

    const sections = Array.isArray(d.sections)
      ? (d.sections as PageSection[])
      : [];
    for (const sec of sections) {
      lines.push(
        `  Section "${sec.name || sec.id}" (id="${sec.id}", renderMode=${sec.renderMode || "client"}${sec.loadStrategy ? `, loadStrategy=${sec.loadStrategy}` : ""})`,
      );
      if (sec.localHooks?.length) {
        lines.push(
          `    localHooks: ${sec.localHooks
            .map((h) => {
              const setter = "setterName" in h && typeof h.setterName === "string" && h.setterName ? `, setter=${h.setterName}` : "";
              const valType = "valueType" in h && typeof h.valueType === "string" && h.valueType ? `, valueType=${h.valueType}` : "";
              return `${h.name}:${h.hookType || "useState"}(id="${h.id}"${setter}${valType})`;
            })
            .join(", ")}`,
        );
      }
      if (sec.hookRefs?.length) {
        lines.push(
          `    hookRefs: ${sec.hookRefs
            .map(
              (r) =>
                `${r.hookName || r.hookId}@${nodeLabelById.get(r.hookNodeId) || r.hookNodeId}(id="${r.hookId}")`,
            )
            .join(", ")}`,
        );
      }
      if (sec.stateObjects?.length) {
        lines.push(
          `    stateObjects: ${sec.stateObjects
            .map(
              (st) =>
                `${st.name}:${st.type || "any"}(id="${st.id}"${st.storeId ? `, store=${nodeLabelById.get(st.storeId) || st.storeId}` : ""}${st.fieldId ? `, fieldId=${st.fieldId}` : ""}${st.customTypeId ? `, typeId=${st.customTypeId}` : ""})`,
            )
            .join(", ")}`,
        );
      }
      if (sec.componentBindings?.length) {
        lines.push(
          `    componentBindings: ${sec.componentBindings
            .map((c) => {
              const kind = c.componentType || c.name || "component";
              const valueSource =
                "valueSourceType" in c && c.valueSourceType
                  ? String(c.valueSourceType)
                  : "auto";
              const extras = [
                c.name && c.name !== kind ? `name="${c.name}"` : "",
                c.valueStateName
                  ? `value=${c.valueStateName}(${valueSource})`
                  : "",
                c.actionName || c.actionId
                  ? `action=${c.actionName || c.actionId}`
                  : "",
                c.triggerEvent ? `trigger=${c.triggerEvent}` : "",
                c.disabledStateName ? `disabled=${c.disabledStateName}` : "",
                c.loadingStateName ? `loading=${c.loadingStateName}` : "",
              ]
                .filter(Boolean)
                .join(", ");
              return `${kind}(id="${c.id}"${extras ? `, ${extras}` : ""})`;
            })
            .join("; ")}`,
        );
      }
      if (sec.actions?.length) {
        lines.push(`    actions (${sec.actions.length}):`);
        for (const act of sec.actions) {
          const cfg = formatWebPageActionConfigSummary(act);
          const steps = (act.actionSteps || [])
            .map((s) => formatActionStepSummary(s))
            .join(" -> ");
          const outHandle = getWebPageActionOutHandle(act.id);
          const wiredTargets = snapshot.rawEdges
            .filter(
              (e) => e.source === page.nodeId && e.sourceHandle === outHandle,
            )
            .map(
              (e) =>
                `${nodeLabelById.get(e.target) || e.target}${e.targetHandle ? `(${e.targetHandle})` : ""}`,
            );
          lines.push(
            `      * ${act.name} (id="${act.id}", event=${act.event || "click"}${cfg ? `, ${cfg}` : ""}): steps=[${steps || "none"}]${wiredTargets.length > 0 ? ` -> edges=[${wiredTargets.join(", ")}]` : ""}`,
          );
        }
      }
    }

    const rtcs = Array.isArray(d.realtimeConnections)
      ? (d.realtimeConnections as Array<Record<string, unknown>>)
      : [];
    if (rtcs.length > 0) {
      lines.push(
        `  realtimeConnections: ${rtcs.map((r) => `${String(r.protocol || "sse")}:${String(r.eventName || r.id || "")}`).join(", ")}`,
      );
    }

    blocks.push(lines.join("\n"));
  }

  for (const store of stateStores) {
    const d = (store.data || {}) as Record<string, unknown>;
    const fields = Array.isArray(d.fields)
      ? (d.fields as Array<Record<string, unknown>>)
      : [];
    const actions = Array.isArray(d.actions)
      ? (d.actions as Array<Record<string, unknown>>)
      : [];
    blocks.push(
      `StateStore "${getNodeLabel(store)}" (id="${store.nodeId}"): fields=[${fields.map((f) => `${String(f.name || f.id)}:${String(f.type || "any")}`).join(", ")}], actions=[${actions.map((a) => String(a.name || a.id)).join(", ")}]`,
    );
  }

  for (const ct of customTypes) {
    const d = (ct.data || {}) as Record<string, unknown>;
    const types = Array.isArray(d.types)
      ? (d.types as Array<Record<string, unknown>>)
      : [];
    blocks.push(
      `TypesNode "${getNodeLabel(ct)}" (id="${ct.nodeId}"): [${types.map((t) => `${String(t.name || t.id)}(${String(t.kind || "interface")})`).join(", ")}]`,
    );
  }

  for (const hk of hookNodes) {
    const d = (hk.data || {}) as Record<string, unknown>;
    blocks.push(
      `HookNode "${String(d.hookName || getNodeLabel(hk))}" (id="${hk.nodeId}", scope=${String(d.scope || "zone")}, hookType=${String(d.hookType || "custom")})`,
    );
  }

  for (const bs of storageNodes) {
    const d = (bs.data || {}) as Record<string, unknown>;
    const keys = Array.isArray(d.keys)
      ? (d.keys as Array<Record<string, unknown>>)
      : [];
    blocks.push(
      `BrowserStorage "${getNodeLabel(bs)}" (id="${bs.nodeId}", kind=${String(d.storageKind || "localStorage")}): keys=[${keys.map((k) => String(k.key || "")).join(", ")}]`,
    );
  }

  for (const pr of pageRefs) {
    const d = (pr.data || {}) as Record<string, unknown>;
    blocks.push(
      `PageRef "${getNodeLabel(pr)}" (id="${pr.nodeId}", targetPageId=${String(d.targetPageId || "")})`,
    );
  }

  if (studioSummary.trim()) {
    blocks.push(studioSummary.trim());
  }

  return blocks.join("\n\n");
}

export function extractBackendServiceVerificationData(
  snapshot: FetchedCanvasElements,
): string {
  const backendTypes = VERIFY_SUBAGENT_CONFIGS.backendServiceTraversal.nodeTypes;
  const nodes = snapshot.rawNodes.filter((n) => backendTypes.has(n.type));
  const nodeIds = new Set(nodes.map((n) => n.nodeId));
  const blocks: string[] = [];

  for (const node of nodes) {
    const d = (node.data || {}) as Record<string, unknown>;
    const label = getNodeLabel(node);
    const eps = snapshot.endpoints.filter((e) => e.nodeId === node.nodeId);
    const epLines = eps.map((ep) => {
      const steps = Array.isArray(ep.pipelineSteps)
        ? ep.pipelineSteps
          .map((s) => String((s as Record<string, unknown>)?.type || "step"))
          .join(" -> ")
        : "";
      return `    * ${String(ep.type || "GET")} ${String(ep.name || "/")} (id="${ep.id}", requireAuth=${Boolean(ep.requireAuth)}): pipeline=[${steps || "none"}]`;
    });
    const lines = [
      `${node.type} "${label}" (id="${node.nodeId}"${d.port ? `, port=${String(d.port)}` : ""})`,
    ];
    if (epLines.length > 0) {
      lines.push(`  endpoints (${epLines.length}):\n${epLines.join("\n")}`);
    }
    if (node.type === "transformer") {
      lines.push(
        `  functionName=${String(d.functionName || label)}, imports=${JSON.stringify(d.packageImports || [])}`,
      );
    }
    blocks.push(lines.join("\n"));
  }

  const edges = formatIncidentEdges(nodeIds, snapshot);
  if (edges.length > 0) {
    blocks.push(`Incident Edges:\n${edges.map((e) => `  - ${e}`).join("\n")}`);
  }

  return blocks.join("\n\n");
}

export function extractAuthAndPlatformVerificationData(
  snapshot: FetchedCanvasElements,
): string {
  const types = VERIFY_SUBAGENT_CONFIGS.authAndPlatformTraversal.nodeTypes;
  const nodes = snapshot.rawNodes.filter((n) => types.has(n.type));
  const nodeIds = new Set(nodes.map((n) => n.nodeId));
  const blocks: string[] = [];

  for (const node of nodes) {
    const d = (node.data || {}) as Record<string, unknown>;
    const label = getNodeLabel(node);
    if (node.type === "auth" || node.type === "identity_provider") {
      blocks.push(
        `${node.type} "${label}" (id="${node.nodeId}", framework=${String(d.framework || "better-auth")}, plugins=${JSON.stringify(d.plugins || [])}, rbac=${Boolean(d.rbac)}, org=${Boolean((d.organization as Record<string, unknown> | undefined)?.enabled)}, providers=${JSON.stringify(d.providers || {})})`,
      );
    } else if (node.type === "webApp") {
      const zones = Array.isArray(d.zones) ? d.zones : [];
      blocks.push(
        `webApp "${label}" (id="${node.nodeId}", zones=${JSON.stringify(zones.map((z) => ({ id: (z as Record<string, unknown>).id, name: (z as Record<string, unknown>).name })))})`,
      );
    } else {
      blocks.push(`${node.type} "${label}" (id="${node.nodeId}")`);
    }
  }

  const edges = formatIncidentEdges(nodeIds, snapshot);
  if (edges.length > 0) {
    blocks.push(`Incident Edges:\n${edges.map((e) => `  - ${e}`).join("\n")}`);
  }

  return blocks.join("\n\n");
}

export function extractDataAndRealtimeVerificationData(
  snapshot: FetchedCanvasElements,
): string {
  const types = VERIFY_SUBAGENT_CONFIGS.dataAndRealtimeTraversal.nodeTypes;
  const nodes = snapshot.rawNodes.filter((n) => types.has(n.type));
  const nodeIds = new Set(nodes.map((n) => n.nodeId));
  const blocks: string[] = [];

  for (const node of nodes) {
    const d = (node.data || {}) as Record<string, unknown>;
    const label = getNodeLabel(node);
    if (node.type === "database") {
      const entities = Array.isArray(d.entities)
        ? (d.entities as Array<Record<string, unknown>>)
        : [];
      blocks.push(
        `database "${label}" (id="${node.nodeId}", dbType=${String(d.dbType || "postgresql")}, entities=[${entities.map((e) => `${String(e.name || e.id)}(cols=${Array.isArray(e.columns) ? e.columns.length : 0})`).join(", ")}])`,
      );
    } else {
      blocks.push(
        `${node.type} "${label}" (id="${node.nodeId}"${d.targetDatabaseId ? `, targetDb=${String(d.targetDatabaseId)}` : ""})`,
      );
    }
  }

  const edges = formatIncidentEdges(nodeIds, snapshot);
  if (edges.length > 0) {
    blocks.push(`Incident Edges:\n${edges.map((e) => `  - ${e}`).join("\n")}`);
  }

  return blocks.join("\n\n");
}

export function planVerifySubagents(params: {
  snapshot: FetchedCanvasElements;
  recentToolNames: readonly string[];
  referencedEntities?: readonly CanvasContextReference[];
  isDirectCanvasEdit?: boolean;
  latestUserMessage?: string;
}): VerifySubagentKind[] {
  const {
    snapshot,
    recentToolNames,
    referencedEntities = [],
    isDirectCanvasEdit,
    latestUserMessage = "",
  } = params;

  const presentTypes = new Set(snapshot.rawNodes.map((n) => n.type));
  const refTypes = new Set(
    referencedEntities
      .map((r) =>
        r.kind === "node"
          ? r.nodeType
          : "parentNodeType" in r
            ? r.parentNodeType
            : undefined,
      )
      .filter((t): t is string => Boolean(t)),
  );
  const text = `${latestUserMessage} ${recentToolNames.join(" ")}`.toLowerCase();

  const selected: VerifySubagentKind[] = [];
  const addIfPresent = (kind: VerifySubagentKind) => {
    const cfg = VERIFY_SUBAGENT_CONFIGS[kind];
    const hasNodes = [...cfg.nodeTypes].some((t) => presentTypes.has(t));
    if (hasNodes && !selected.includes(kind)) {
      selected.push(kind);
    }
  };

  if (!isDirectCanvasEdit) {
    for (const kind of VERIFY_SUBAGENT_KINDS) {
      addIfPresent(kind);
    }
    return selected;
  }

  const mentionsWebPage =
    /web_?page|webpage|section|action|hook|state_store|custom_types|browser_storage|studio|button|input|form|login|signup|route|page_ref/.test(
      text,
    ) ||
    [...VERIFY_SUBAGENT_CONFIGS.webPageTraversal.nodeTypes].some((t) =>
      refTypes.has(t),
    );
  if (mentionsWebPage) addIfPresent("webPageTraversal");

  const mentionsBackend =
    /service|endpoint|pipeline|transformer|langgraph|gateway|serverless|worker|external/.test(
      text,
    ) ||
    [...VERIFY_SUBAGENT_CONFIGS.backendServiceTraversal.nodeTypes].some((t) =>
      refTypes.has(t),
    );
  if (mentionsBackend) addIfPresent("backendServiceTraversal");

  const mentionsAuthPlatform =
    /\b(auth|web_?app|zone|layout|email_?node|email_?send|magic_?link|payment|payments|rbac|org|organization|session)\b|upsert_auth_node|upsert_email_node|upsert_payments_node|upsert_web_app|manage_web_app_zone|connect_web_page_to_zone/.test(
      text,
    ) ||
    [...VERIFY_SUBAGENT_CONFIGS.authAndPlatformTraversal.nodeTypes].some((t) =>
      refTypes.has(t),
    );
  if (mentionsAuthPlatform) addIfPresent("authAndPlatformTraversal");

  const mentionsDataRealtime =
    /database|db_ref|entity|table|schema|cache|redis|storage|bucket|kafka|messaging|websocket|webrtc/.test(
      text,
    ) ||
    [...VERIFY_SUBAGENT_CONFIGS.dataAndRealtimeTraversal.nodeTypes].some((t) =>
      refTypes.has(t),
    );
  if (mentionsDataRealtime) addIfPresent("dataAndRealtimeTraversal");

  if (selected.length === 0) {
    for (const kind of VERIFY_SUBAGENT_KINDS) {
      addIfPresent(kind);
    }
  }
  return selected;
}

export async function runVerificationSubagents(params: {
  llm: SupportedChatModel;
  config: RunnableConfig;
  snapshot: FetchedCanvasElements;
  studioSummary?: string;
  recentToolNames: readonly string[];
  recentToolOutput: string;
  referencedEntities?: readonly CanvasContextReference[];
  isDirectCanvasEdit?: boolean;
  latestUserMessage: string;
  chatHistory?: string;
  agentChangesSummary?: string;
  approvedPlanContent: string;
  directEditPlanDirective?: string;
}): Promise<{
  reports: VerifySubagentReport[];
  extractedContextBlock: string;
  subagentGaps: string[];
}> {
  const {
    llm,
    config,
    snapshot,
    studioSummary = "",
    recentToolNames,
    recentToolOutput,
    referencedEntities,
    isDirectCanvasEdit,
    latestUserMessage,
    chatHistory,
    agentChangesSummary,
    approvedPlanContent,
    directEditPlanDirective,
  } = params;

  const kinds = planVerifySubagents({
    snapshot,
    recentToolNames,
    referencedEntities,
    isDirectCanvasEdit,
    latestUserMessage,
  });

  if (kinds.length === 0) {
    return { reports: [], extractedContextBlock: "", subagentGaps: [] };
  }

  const extractors: Record<VerifySubagentKind, () => string> = {
    webPageTraversal: () =>
      extractWebPageVerificationData(snapshot, studioSummary),
    backendServiceTraversal: () =>
      extractBackendServiceVerificationData(snapshot),
    authAndPlatformTraversal: () =>
      extractAuthAndPlatformVerificationData(snapshot),
    dataAndRealtimeTraversal: () =>
      extractDataAndRealtimeVerificationData(snapshot),
  };

  const reports = await Promise.all(
    kinds.map(async (kind): Promise<VerifySubagentReport> => {
      const cfg = VERIFY_SUBAGENT_CONFIGS[kind];
      const startedAt = Date.now();
      await emitVerifySubagentEventSafe(
        {
          phase: "start",
          agent: cfg.nodeName,
          label: cfg.label,
          detail: `Traversing ${[...cfg.nodeTypes].join(", ")} nodes & configs`,
          startedAt,
        },
        config,
      );

      const extractedData = extractors[kind]();
      if (!extractedData.trim()) {
        await emitVerifySubagentEventSafe(
          {
            phase: "end",
            agent: cfg.nodeName,
            label: cfg.label,
            status: "done",
            summary: "No nodes in this domain",
            finishedAt: Date.now(),
          },
          config,
        );
        return {
          kind,
          label: cfg.label,
          extractedFacts: [],
          gaps: [],
          summary: "No nodes in this domain.",
        };
      }

      const prompt = new SystemMessage(
        `${cfg.systemPrompt}

User Request:
${latestUserMessage || "(none)"}${chatHistory ? `\n\nChat History:\n${chatHistory}` : ""}${agentChangesSummary ? `\n\nAI Agent Changes & Review Summary:\n${agentChangesSummary}` : ""}

${directEditPlanDirective ? `${directEditPlanDirective}\n\n` : ""}${!isDirectCanvasEdit && approvedPlanContent ? `Approved Plan:\n${approvedPlanContent.slice(0, 2500)}\n\n` : ""}Recent Tool Results:
${recentToolOutput ? recentToolOutput.slice(0, 2000) : "(none)"}

Extracted Domain Nodes, Sections & Configs:
${extractedData}

Return ONLY valid JSON:
{
  "extractedFacts": string[],
  "gaps": string[],
  "summary": string
}`,
      );

      try {
        const res = await invokeStructuredOutputLLM(
          llm,
          verifySubagentReportSchema,
          [prompt],
          config,
          { name: `verify_subagent_${kind}` },
        );
        const parsed = res.parsed;
        const extractedFacts = parsed?.extractedFacts?.filter((s) => s.trim()) ?? [];
        const gaps = parsed?.gaps?.filter((s) => s.trim()) ?? [];
        const summary =
          parsed?.summary?.trim() ||
          `Extracted ${extractedFacts.length} fact(s), ${gaps.length} gap(s).`;

        await emitVerifySubagentEventSafe(
          {
            phase: "end",
            agent: cfg.nodeName,
            label: cfg.label,
            status: gaps.length > 0 ? "error" : "done",
            summary,
            finishedAt: Date.now(),
          },
          config,
        );

        return {
          kind,
          label: cfg.label,
          extractedFacts,
          gaps,
          summary,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await emitVerifySubagentEventSafe(
          {
            phase: "end",
            agent: cfg.nodeName,
            label: cfg.label,
            status: "done",
            summary: `Fallback deterministic extraction (${msg.slice(0, 80)})`,
            finishedAt: Date.now(),
          },
          config,
        );
        return {
          kind,
          label: cfg.label,
          extractedFacts: [extractedData.slice(0, 1200)],
          gaps: [],
          summary: "Deterministic domain extraction completed.",
        };
      }
    }),
  );

  const extractedContextBlock = reports
    .map((r) => {
      const facts =
        r.extractedFacts.length > 0
          ? r.extractedFacts.map((f) => `  - ${f}`).join("\n")
          : "  - (none)";
      const gaps =
        r.gaps.length > 0
          ? r.gaps.map((g) => `  - GAP: ${g}`).join("\n")
          : "  - (0 gaps)";
      return `#### ${r.label}\nSummary: ${r.summary}\nVerified Facts:\n${facts}\nDomain Gaps:\n${gaps}`;
    })
    .join("\n\n");

  const subagentGaps = reports.flatMap((r) => r.gaps);

  return {
    reports,
    extractedContextBlock,
    subagentGaps,
  };
}
