import {
  DEFAULT_AUTH_FRAMEWORK,
  DEFAULT_BETTER_AUTH_VERSION,
  canUseHookInScope,
  flattenAllPipelineSteps,
  getEmailTemplateOutHandle,
  getEndpointPipelineValidationIssues,
  getHookInHandle,
  getHookOutHandle,
  getSectionHookInHandle,
  getSectionStateInHandle,
  getStateStoreFieldInHandle,
  getStateStoreFieldOutHandle,
  getStepValidationIssues,
  getWebPageActionInHandle,
  getWebPageActionOutHandle,
  resolveEffectiveShareMode,
  WEBSOCKET_HANDLE_PREFIXES,
  WEBSOCKET_SECTION_METADATA,
  type PipelineStepDraft,
} from "@workspace/canvas";
import {
  findUnmappedDbOperationArgs,
  getAvailableEntityDbOperations,
} from "../tools/dbOperationBindings";
import type {
  CanvasNodeDataRecord,
  CanvasSnapshotElements,
  CanvasSnapshotEndpointRecord,
} from "./canvasSnapshot";
import { renderCompiledTransformerPreview } from "./transformerPreview";

export interface NodeFormatContext {
  nid: string;
  type: string;
  label: string;
  data: CanvasNodeDataRecord;
  position?: { x: number; y: number };
  isTopology: boolean;
  isFullDetail: boolean;
  omitDisconnectedDiagnostics: boolean;
  rawNodes: NonNullable<CanvasSnapshotElements["nodes"]>;
  rawEdges: NonNullable<CanvasSnapshotElements["edges"]>;
  allKnownNodes: ReadonlyArray<{
    id?: string;
    nodeId?: string;
    type?: string;
    data?: CanvasNodeDataRecord | Record<string, unknown>;
  }>;
  allKnownEdges: ReadonlyArray<{ source?: string; target?: string }>;
  endpoints: CanvasSnapshotEndpointRecord[];
  events: NonNullable<CanvasSnapshotElements["events"]>;
  lines: string[];
  detectedErrors: string[];
}

function summarizeConditionNode(node: unknown): string[] {
  if (!node || typeof node !== "object") return [];
  const rec = node as Record<string, unknown>;
  if (rec.kind === "leaf" && rec.condition && typeof rec.condition === "object") {
    const c = rec.condition as Record<string, unknown>;
    const t = String(c.type || "");
    if (t === "auth") return [String(c.op || "signedIn")];
    if (t === "org") return [`org:${String(c.op || "required")}`];
    if (t === "access") return [`access:${String(c.op || "granted")}`];
    if (t === "orgRole" || t === "plan" || t === "subscriptionStatus") {
      const vals = Array.isArray(c.values) ? c.values.join("|") : "";
      return [`${t}(${vals})`];
    }
    if (t === "customClaim") {
      const key = String(c.key || "claim");
      const vals = Array.isArray(c.values)
        ? c.values.join("|")
        : c.value !== undefined
          ? String(c.value)
          : String(c.op || "");
      return [`${key}=${vals}`];
    }
    if (t === "serverGuard") {
      return [`serverGuard:${String(c.entityLabel || c.entityNodeId || "")}`];
    }
    return [t];
  }
  if (rec.kind === "group" && Array.isArray(rec.children)) {
    return rec.children.flatMap(summarizeConditionNode);
  }
  return [];
}

function formatWebAppNode(ctx: NodeFormatContext): void {
  const { nid, data, isTopology, allKnownEdges, allKnownNodes, lines } = ctx;
  const connectedAuthEdge = allKnownEdges.find((e) => {
    if (e.source !== nid && e.target !== nid) return false;
    const otherId = e.source === nid ? e.target : e.source;
    const otherNode = allKnownNodes.find((kn) => (kn.nodeId || kn.id) === otherId);
    return otherNode?.type === "auth";
  });
  const connectedAuthId = connectedAuthEdge
    ? connectedAuthEdge.source === nid
      ? connectedAuthEdge.target
      : connectedAuthEdge.source
    : undefined;
  const effectiveAuthNodeId = data.authNodeId || connectedAuthId || "none";
  const connectedAuthNote = connectedAuthId ? `, authConnected=true` : "";
  lines.push(
    isTopology
      ? `  port=${data.port ?? "3000"}, authNodeId=${effectiveAuthNodeId}${connectedAuthNote}`
      : `  [WebAppNode - Next.js v16 Frontend] port=${data.port ?? "3000"}, slug=${data.appSlug ?? ""}, authNodeId=${effectiveAuthNodeId}${connectedAuthNote}, authMode=${data.authMode ?? "none"}`,
  );
  const zones = data.zones || [];
  if (zones.length > 0) {
    lines.push(
      isTopology
        ? `  zones: ${zones.map((z) => `${z.id}(handle="${z.handleId}", access=${z.accessType}${z.parentId ? `, parentId="${z.parentId}"` : ""})`).join("; ")}`
        : `  zones (wire to WebPage \`page-in\` via sourceNodeId=\`${nid}\`, sourceHandle=<handleId>): ${zones
            .map((z) => {
              const condSummary = summarizeConditionNode(z.rule?.conditions);
              const extras = [
                z.name ? `name="${z.name}"` : "",
                z.parentId ? `parentId="${z.parentId}"` : "",
                z.protectionMode ? `mode=${z.protectionMode}` : "",
                z.hasLayout ? "hasLayout" : "",
                condSummary.length > 0 ? `rules=[${condSummary.join(" & ")}]` : "",
              ]
                .filter(Boolean)
                .join(", ");
              return `${z.id}(handle="${z.handleId}", access=${z.accessType}${extras ? `, ${extras}` : ""})`;
            })
            .join("; ")}`,
    );
  }
}

function formatActionStepFlow(steps: Array<Record<string, unknown>>): string {
  return steps
    .map((st) => {
      const stType = typeof st.type === "string" ? st.type : "step";
      if (stType === "api_call") {
        const legacy = st as { method?: string; route?: string; url?: string };
        const m = typeof legacy.method === "string" ? legacy.method.toUpperCase() : "";
        const r =
          typeof legacy.route === "string"
            ? legacy.route
            : typeof legacy.url === "string"
              ? legacy.url
              : "";
        return [stType, m, r].filter(Boolean).join(" ");
      }
      if (stType === "auth") {
        const aStep = st as {
          authOperation?: string;
          onExecutingSteps?: unknown[];
          onSuccessSteps?: unknown[];
          onErrorSteps?: unknown[];
        };
        const op = aStep.authOperation || "auth";
        const execCount = Array.isArray(aStep.onExecutingSteps) ? aStep.onExecutingSteps.length : 0;
        const okCount = Array.isArray(aStep.onSuccessSteps) ? aStep.onSuccessSteps.length : 0;
        const errCount = Array.isArray(aStep.onErrorSteps) ? aStep.onErrorSteps.length : 0;
        return `auth(${op}${execCount > 0 ? `, onExecuting=${execCount}` : ""}, onSuccess=${okCount}, onError=${errCount})`;
      }
      if (stType === "hook_call") {
        const hStep = st as {
          hookName?: string;
          hookCallMode?: string;
          hookSetterName?: string;
          hookScope?: string;
          hookValueSource?: {
            kind?: string;
            targetRef?: string;
            propPath?: string;
            value?: unknown;
          };
        };
        const hTarget = hStep.hookSetterName || hStep.hookName || "hook";
        const hMode = hStep.hookCallMode ? `(${hStep.hookCallMode})` : "";
        const hScope = hStep.hookScope ? `[${hStep.hookScope}]` : "";
        const valKind = hStep.hookValueSource?.kind
          ? hStep.hookValueSource.kind === "event_target"
            ? `<-e.${hStep.hookValueSource.targetRef || "target"}.${hStep.hookValueSource.propPath || "value"}`
            : `<-${hStep.hookValueSource.kind}`
          : "";
        return `hook_call${hScope} ${hTarget}${hMode}${valKind}`;
      }
      if (stType === "state_mutation") {
        const sStep = st as {
          storeName?: string;
          stateKey?: string;
          stateActionName?: string;
          stateUpdateType?: string;
        };
        const prefix = sStep.storeName ? `${sStep.storeName}.` : "";
        const key = sStep.stateKey || "state";
        const op = sStep.stateActionName || sStep.stateUpdateType || "set";
        return `state_mutation(${prefix}${key}.${op})`;
      }
      if (stType === "navigation" && typeof st.targetRoute === "string") {
        return `navigation ${st.targetRoute}`;
      }
      if (stType === "websocket_emit") {
        const targetEm =
          typeof st.websocketEmitterName === "string" && st.websocketEmitterName
            ? st.websocketEmitterName
            : typeof st.websocketEmitterId === "string"
              ? st.websocketEmitterId
              : "";
        return targetEm ? `${stType} ${targetEm}` : stType;
      }
      if (stType === "webrtc_emit") {
        const targetEm =
          typeof st.webrtcEmitterName === "string" && st.webrtcEmitterName
            ? st.webrtcEmitterName
            : typeof st.webrtcEmitterId === "string"
              ? st.webrtcEmitterId
              : "";
        return targetEm ? `${stType} ${targetEm}` : stType;
      }
      return stType;
    })
    .join(" -> ");
}

function formatWebPageNode(ctx: NodeFormatContext): void {
  const {
    nid,
    label,
    data,
    isTopology,
    omitDisconnectedDiagnostics,
    allKnownEdges,
    allKnownNodes,
    lines,
    detectedErrors,
  } = ctx;

  const connectedWebAppEdge = allKnownEdges.find((e) => {
    const isTarget = e.target === nid;
    const isSource = e.source === nid;
    if (!isTarget && !isSource) return false;
    const otherId = isSource ? e.target : e.source;
    const otherNode = allKnownNodes.find((node) => (node.nodeId || node.id) === otherId);
    return otherNode?.type === "webApp";
  });
  const connectedWebAppId = connectedWebAppEdge
    ? connectedWebAppEdge.source === nid
      ? connectedWebAppEdge.target
      : connectedWebAppEdge.source
    : null;
  const isDisconnected = !connectedWebAppId;
  if (isDisconnected && !omitDisconnectedDiagnostics) {
    detectedErrors.push(
      `WebPage "${label}" [id: \`${nid}\`, route: ${data.route ?? "/"}] is DISCONNECTED (not connected to any WebApp node — call \`connect_web_page_to_zone(webPageNodeId='${nid}', zone='<zoneId or handleId>')\` to connect it).`,
    );
  }
  const connectionLabel = !isDisconnected
    ? `connectedWebAppId=${connectedWebAppId}`
    : omitDisconnectedDiagnostics
      ? "connected=unknown (edges omitted)"
      : isTopology
        ? "connected=false (DISCONNECTED)"
        : "connected=false (DISCONNECTED: not connected to any WebApp node)";
  lines.push(
    isTopology
      ? `  route=${data.route ?? "/"}, isLayout=${Boolean(data.isLayout)}, zoneId=${data.zoneId ?? "none"}, access=${data.accessType ?? "public"}, ${connectionLabel}`
      : `  route=${data.route ?? "/"}, isLayout=${Boolean(data.isLayout)}, zoneId=${data.zoneId ?? "none"}, access=${data.accessType ?? "public"}, renderMode=${data.renderMode ?? "client"}, ${connectionLabel}`,
  );
  if (!isTopology) {
    lines.push(`  handles: target=\`page-in\``);
    const wsListeners = Array.isArray(data.websocketListeners)
      ? data.websocketListeners
      : [];
    if (data.websocketEnabled === true || wsListeners.length > 0) {
      lines.push(
        `  websocket: enabled=${Boolean(data.websocketEnabled)}, listeners=[${wsListeners.map((l) => String(l.eventName || l.id || "ws")).join(", ")}]`,
      );
    }
    const rtcListeners = Array.isArray(data.webrtcListeners)
      ? data.webrtcListeners
      : [];
    if (data.webrtcEnabled === true || rtcListeners.length > 0) {
      lines.push(
        `  webrtc: enabled=${Boolean(data.webrtcEnabled)}, listeners=[${rtcListeners.map((l) => String(l.eventName || l.id || "rtc")).join(", ")}]`,
      );
    }
  }
  const pageLocalHooks = Array.isArray(data.localHooks) ? data.localHooks : [];
  if (!isTopology && pageLocalHooks.length > 0) {
    lines.push(
      `  localHooks: ${pageLocalHooks
        .map(
          (h) =>
            `${h.name}:${h.hookType || "useState"}(id="${h.id}"${h.valueType ? `, valueType="${h.valueType}"` : ""}${h.setterName ? `, setter="${h.setterName}"` : ""})`,
        )
        .join(", ")}`,
    );
  }
  const sections = data.sections || [];
  if (isTopology) {
    if (sections.length > 0) {
      lines.push(
        `  sections: ${sections
          .map((sec) => {
            const acts = (sec.actions || [])
              .map((a) => `${a.name}:${a.event || "click"}`)
              .join(",");
            const comps = (sec.componentBindings || [])
              .map((c) => {
                const compKind = c.componentType || c.name || "component";
                const compLabel = c.name && c.name !== compKind ? `:${c.name}` : "";
                return `${compKind}${compLabel}`;
              })
              .join(",");
            return `${sec.name}(id="${sec.id}", states=${sec.stateObjects?.length ?? 0}, actions=[${acts}]${comps ? `, components=[${comps}]` : ""})`;
          })
          .join("; ")}`,
      );
    }
  } else {
    for (const sec of sections) {
      lines.push(`  section "${sec.name}" [secId: \`${sec.id}\`]`);
      if (sec.stateObjects?.length) {
        lines.push(
          `    stateObjects: ${sec.stateObjects
            .map(
              (st) =>
                `${st.name}:${st.type || "any"}(id="${st.id}", inHandle="${getSectionStateInHandle(sec.id, st.id)}")`,
            )
            .join(", ")}`,
        );
      }
      if (Array.isArray(sec.hookRefs) && sec.hookRefs.length > 0) {
        lines.push(
          `    hookRefs: ${sec.hookRefs
            .map(
              (ref) =>
                `${ref.hookName || ref.hookId}[hookNodeId="${ref.hookNodeId}", hookId="${ref.hookId}", scope=${ref.hookScope || "zone"}, inHandle="${getSectionHookInHandle(sec.id, ref.hookId)}"]`,
            )
            .join(", ")}`,
        );
      }
      if (Array.isArray(sec.localHooks) && sec.localHooks.length > 0) {
        lines.push(
          `    localHooks: ${sec.localHooks
            .map(
              (h) =>
                `${h.name}:${h.hookType || "useState"}(id="${h.id}"${h.valueType ? `, valueType="${h.valueType}"` : ""}${h.setterName ? `, setter="${h.setterName}"` : ""}${h.effectTrigger ? `, trigger=${h.effectTrigger}` : ""})`,
            )
            .join(", ")}`,
        );
      }
      if (sec.actions?.length) {
        lines.push(
          `    actions: ${sec.actions
            .map((a) => {
              const steps = Array.isArray(a.actionSteps) ? a.actionSteps : [];
              const flow = formatActionStepFlow(steps as Array<Record<string, unknown>>);
              return `${a.name}[id="${a.id}", event=${a.event || "click"}](outHandle="${getWebPageActionOutHandle(a.id)}", inHandle="${getWebPageActionInHandle(a.id, a.event)}", steps=${steps.length}${flow ? `, flow=[${flow}]` : ""})`;
            })
            .join(", ")}`,
        );
      }
      if (sec.componentBindings?.length) {
        lines.push(
          `    components: ${sec.componentBindings
            .map((c) => {
              const pm = c.propMappings as Record<string, unknown> | undefined;
              const extraKeys =
                pm?.extraProps && typeof pm.extraProps === "object"
                  ? Object.keys(pm.extraProps as Record<string, unknown>)
                  : [];
              const labelBind =
                typeof pm?.labelBinding === "string" && pm.labelBinding.trim()
                  ? pm.labelBinding.trim()
                  : "";
              return `${c.componentType || c.name || "component"}(id="${c.id}"${c.name && c.name !== c.componentType ? `, name="${c.name}"` : ""}${labelBind ? `, label=${labelBind}` : ""}${c.valueStateName && c.componentType !== "button" ? `, value=${c.valueStateName}` : ""}${c.disabledStateName ? `, disabled=${c.disabledStateName}` : ""}${c.loadingStateName ? `, loading=${c.loadingStateName}` : ""}${c.actionId ? `, action=${c.actionId}` : ""}${extraKeys.length > 0 ? `, props=[${extraKeys.join(",")}]` : ""})`;
            })
            .join(", ")}`,
        );
      }
    }
  }
  const rtcs = data.realtimeConnections || [];
  if (rtcs.length > 0) {
    lines.push(
      `  realtimeConnections: ${rtcs.map((r) => `${r.protocol}:${r.eventName || r.id}(rtcId="${r.id}")`).join(", ")}`,
    );
  }
}

function formatAuthNode(ctx: NodeFormatContext): void {
  const { data, isTopology, lines } = ctx;
  if (isTopology) {
    const oauthList = (data.providers?.oauth || []).map((o) => o.provider).filter(Boolean);
    lines.push(
      `  framework=${data.framework || DEFAULT_AUTH_FRAMEWORK}, plugins=[${(data.plugins || []).join(",")}], oauth=[${oauthList.join(",")}], rbac=${Boolean(data.rbac)}, org=${Boolean(data.organization?.enabled)}, magicLink=${Boolean(data.providers?.magicLink)}`,
    );
    return;
  }
  lines.push(
    `  framework=${data.framework || DEFAULT_AUTH_FRAMEWORK}, version=${data.version || DEFAULT_BETTER_AUTH_VERSION}, dbAdapter=${data.dbAdapter || "drizzle"}, plugins=[${(data.plugins || []).join(",")}], dbId=${data.databaseId ?? "none"}, serviceAuthStrategy=${data.serviceAuthStrategy || "auto"}`,
  );
  if (data.providers) {
    const ep = data.providers.emailPassword;
    const oauthList = (data.providers.oauth || []).map((o) => o.provider).filter(Boolean);
    lines.push(
      `  providers: emailPassword=${ep ? `{enabled:${Boolean(ep.enabled)},requireVerification:${Boolean(ep.requireVerification)},minLength:${ep.minLength ?? 8},upper:${Boolean(ep.requireUppercase)},num:${Boolean(ep.requireNumbers)},special:${Boolean(ep.requireSpecialChars)}${ep.rateLimit ? `,rateLimit:${JSON.stringify(ep.rateLimit)}` : ""}}` : "default"}, oauth=[${oauthList.join(",")}], magicLink=${Boolean(data.providers.magicLink)}, passkey=${Boolean(data.providers.passkey)}${data.providers.accountLinking ? `, accountLinking=${JSON.stringify(data.providers.accountLinking)}` : ""}`,
    );
  }
  if (data.rbac) lines.push(`  rbac=${JSON.stringify(data.rbac)}`);
  if (data.organization) lines.push(`  organization=${JSON.stringify(data.organization)}`);
  if (data.session) lines.push(`  session=${JSON.stringify(data.session)}`);
  if (data.secondaryStorage?.enabled) {
    lines.push(`  secondaryStorage=${JSON.stringify(data.secondaryStorage)}`);
  }
  if (data.jwtConfig && Object.keys(data.jwtConfig).length > 0) {
    lines.push(`  jwtConfig=${JSON.stringify(data.jwtConfig)}`);
  }
  if (data.revocationCheck?.enabled) {
    lines.push(`  revocationCheck=${JSON.stringify(data.revocationCheck)}`);
  }
  if (Array.isArray(data.trustedOrigins) && data.trustedOrigins.length > 0) {
    lines.push(`  trustedOrigins=${JSON.stringify(data.trustedOrigins)}`);
  }
  if (Array.isArray(data.hooks) && data.hooks.length > 0) {
    lines.push(
      `  hooks=[${data.hooks
        .map((h) =>
          h.hookType === "db"
            ? `db:${h.phase || "after"}:${h.model || "user"}.${h.operation || "create"}(enabled=${h.enabled ?? true})`
            : `endpoint:${h.phase || "after"}:${h.event || "/sign-up"}(enabled=${h.enabled ?? true})`,
        )
        .join(", ")}]`,
    );
  }
  if (data.tableMappings) lines.push(`  tableMappings=${JSON.stringify(data.tableMappings)}`);
  if (Array.isArray(data.additionalUserTables) && data.additionalUserTables.length > 0) {
    lines.push(`  additionalUserTables=${JSON.stringify(data.additionalUserTables)}`);
  }
  if (Array.isArray(data.additionalTables) && data.additionalTables.length > 0) {
    lines.push(`  additionalTables=${JSON.stringify(data.additionalTables)}`);
  }
  if (data.redirects) lines.push(`  redirects=${JSON.stringify(data.redirects)}`);
  if (data.paymentsPlugin) lines.push(`  paymentsPlugin=${JSON.stringify(data.paymentsPlugin)}`);
  if (data.emailPlugin) lines.push(`  emailPlugin=${JSON.stringify(data.emailPlugin)}`);
  lines.push(`  handles: targets=\`payments-plugin-in\`, \`email-plugin-in\`; source=\`auth-out\``);
}

function formatHookNode(ctx: NodeFormatContext): void {
  const { nid, label, data, lines, detectedErrors } = ctx;
  const hookScope = data.scope === "app" ? "app" : "zone";
  const hookItems = Array.isArray(data.reactHooks) ? data.reactHooks : [];
  const hooks = hookItems
    .map((h) => {
      const hId = h.id ?? "";
      const hName = h.name ?? hId;
      const hType = h.hookType ?? "custom";
      const isValidScope = canUseHookInScope(hType, hookScope);
      if (!isValidScope) {
        detectedErrors.push(
          `HookNode "${label}" [id: \`${nid}\`] contains component-local hook "${hName}" (${hType}) which is disallowed at ${hookScope} scope (move to WebPage/Section localHooks).`,
        );
      }
      const shareMode = isValidScope
        ? resolveEffectiveShareMode(
            {
              hookType: hType,
              shareMode: h.shareMode,
              targetEndpointId: h.targetEndpointId,
              name: hName,
            },
            hookScope,
          )
        : h.shareMode || "inline";
      const handles = hId ? `, out="${getHookOutHandle(hId)}", in="${getHookInHandle(hId)}"` : "";
      const stepFlow =
        Array.isArray(h.actionSteps) && h.actionSteps.length > 0
          ? `, steps=[${h.actionSteps
              .map((st: { type?: string; defineHookType?: string; defineHookVarName?: string }) =>
                st.type === "define_hook"
                  ? `define_hook ${st.defineHookType || "useState"}(${st.defineHookVarName || "value"})`
                  : st.type || "step",
              )
              .join(" -> ")}]`
          : "";
      return `${hName}:${hType}(id="${hId}", mode=${shareMode}${h.valueType ? `, valueType="${h.valueType}"` : ""}${stepFlow}${handles})`;
    })
    .join(", ");
  lines.push(
    `  scope=${hookScope}, zoneId=${data.zoneId ?? ""}${data.targetWebAppId ? `, targetWebAppId=${data.targetWebAppId}` : ""}, reactHooks=[${hooks}]`,
  );
}

function readFieldNames(arr: unknown): string[] {
  return Array.isArray(arr)
    ? arr
        .map((item) =>
          item && typeof item === "object" && "name" in item
            ? String((item as { name?: unknown }).name || "").trim()
            : "",
        )
        .filter(Boolean)
    : [];
}

function readRawJsonKeys(raw: unknown): string[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return Object.keys(parsed as Record<string, unknown>);
    }
  } catch {
    // ignore non-JSON raw preview
  }
  return [];
}

function formatServiceNode(ctx: NodeFormatContext): void {
  const {
    nid,
    type,
    label,
    data,
    isTopology,
    isFullDetail,
    omitDisconnectedDiagnostics,
    rawNodes,
    rawEdges,
    endpoints,
    events,
    lines,
    detectedErrors,
  } = ctx;

  const roleLabel =
    type === "serverless"
      ? "ServerlessNode"
      : type === "api_gateway"
        ? "APIGatewayNode"
        : "ServiceNode - Backend API";
  lines.push(
    `  [${roleLabel}] port=${data.port ?? ""}, tech=${data.techStack ?? "express"}${data.techVersion ? `@${data.techVersion}` : ""}; target=\`types-in\``,
  );
  const nodeEps = endpoints.filter((e) => e.nodeId === nid);
  const formatNodes = rawNodes.map((n) => ({
    id: n.nodeId || n.id || "unknown",
    type: n.type,
    position: n.position,
    data: n.data || {},
  }));

  if (nodeEps.length > 0) {
    lines.push(
      `  endpoints: ${nodeEps
        .map((ep) => {
          const steps = Array.isArray(ep.pipelineSteps)
            ? (ep.pipelineSteps as PipelineStepDraft[])
            : [];
          const allSteps = flattenAllPipelineSteps(steps);
          const unmapped = allSteps
            .filter((s) => s.enabled !== false && s.type === "db_operation")
            .map((s) => {
              const missing = findUnmappedDbOperationArgs(s, formatNodes);
              if (missing.length > 0) {
                detectedErrors.push(
                  `**${label}** (serviceNodeId=\`${nid}\`, endpointId=\`${ep.id}\`) \`${ep.type} ${ep.name}\` step "${s.name}": unmapped db_operation args [${missing.join(", ")}]`,
                );
                return `${s.name}(missing=[${missing.join(",")}])`;
              }
              return null;
            })
            .filter((v): v is string => Boolean(v));
          const stepErrors = allSteps
            .filter((s) => s.enabled !== false)
            .map((s) => {
              const issues = getStepValidationIssues(s, formatNodes, ep);
              if (issues.length > 0) {
                detectedErrors.push(
                  `**${label}** (serviceNodeId=\`${nid}\`, endpointId=\`${ep.id}\`) \`${ep.type} ${ep.name}\` step "${s.name || s.type}": ${issues.join(" | ")}`,
                );
                return `${s.name || s.type}(${issues.join(" | ")})`;
              }
              return null;
            })
            .filter((v): v is string => Boolean(v));
          const epPipelineIssues = !omitDisconnectedDiagnostics
            ? getEndpointPipelineValidationIssues(ep, nid, formatNodes, rawEdges)
            : [];
          const extraEpErrors: string[] = [];
          for (const epIssue of epPipelineIssues) {
            const alreadyRecorded =
              stepErrors.some((se) => se.includes(epIssue)) ||
              (unmapped.length > 0 && epIssue.includes("has unconfigured inputs"));
            if (!alreadyRecorded) {
              detectedErrors.push(
                `**${label}** (serviceNodeId=\`${nid}\`, endpointId=\`${ep.id}\`) \`${ep.type} ${ep.name}\`: ${epIssue}`,
              );
              extraEpErrors.push(epIssue);
            }
          }
          const combinedEpErrors = [...stepErrors, ...extraEpErrors];
          const pathNames = readFieldNames(ep.pathParams);
          const queryNames = readFieldNames(ep.queryParams);
          const headerNames = readFieldNames(ep.headers);
          const reqBody = ep.requestBody as { fields?: unknown; rawJson?: unknown } | undefined;
          const bodyNames = Array.from(
            new Set([
              ...readFieldNames(reqBody?.fields),
              ...readRawJsonKeys(reqBody?.rawJson),
            ]),
          );
          const resBody = (
            ep as { responseBody?: { fields?: unknown; rawJson?: unknown }; responseFields?: unknown }
          ).responseBody;
          const resFields = (ep as { responseFields?: unknown }).responseFields;
          const responseNames = Array.from(
            new Set([
              ...readFieldNames(resBody?.fields),
              ...readFieldNames(resFields),
              ...readRawJsonKeys(resBody?.rawJson),
            ]),
          );
          const contractParts = [
            pathNames.length > 0 ? `params=[${pathNames.join(",")}]` : "",
            queryNames.length > 0 ? `query=[${queryNames.join(",")}]` : "",
            headerNames.length > 0 ? `headers=[${headerNames.join(",")}]` : "",
            bodyNames.length > 0 ? `body=[${bodyNames.join(",")}]` : "",
            responseNames.length > 0 ? `response=[${responseNames.join(",")}]` : "",
          ].filter(Boolean);
          const contractSuffix = contractParts.length > 0 ? `, ${contractParts.join(", ")}` : "";
          const unmappedSuffix =
            unmapped.length > 0 ? `, unmappedDbSteps=[${unmapped.join("; ")}]` : "";
          const stepErrorsSuffix =
            combinedEpErrors.length > 0 ? `, stepErrors=[${combinedEpErrors.join("; ")}]` : "";
          const pipelineSummary =
            (isFullDetail || combinedEpErrors.length > 0 || unmapped.length > 0) &&
            steps.length > 0
              ? `, pipeline=[${steps
                  .map((s, idx) => {
                    const outVar =
                      typeof s.outputVariable === "string" && s.outputVariable.trim()
                        ? `->${s.outputVariable.trim()}`
                        : "";
                    const tgt =
                      s.type === "langgraph_invoke" && typeof s.langGraphTargetNodeId === "string"
                        ? `(target=${s.langGraphTargetNodeId})`
                        : "";
                    return `${idx + 1}:${s.type}:${s.name || s.type}${tgt}${outVar}`;
                  })
                  .join(", ")}]`
              : "";
          const stepDetailsSummary =
            isFullDetail && steps.length > 0
              ? `, stepDetails=[${steps
                  .map((s) => {
                    const bindings = Array.isArray(s.inputBindings)
                      ? s.inputBindings
                          .map((b) => {
                            const src = b?.source;
                            if (!src) return `${b?.argName || ""}=?`;
                            if (src.kind === "step_output") {
                              return `${b.argName}<=step:${src.stepId || "?"}${src.field ? `.${src.field}` : ""}`;
                            }
                            if (src.kind === "inline") {
                              return `${b.argName}=${JSON.stringify(src.value)}`;
                            }
                            return `${b.argName}<=${src.kind}${src.field ? `.${src.field}` : ""}`;
                          })
                          .join(",")
                      : "";
                    return `${s.id || ""}:${s.type}${s.outputVariable ? `->${s.outputVariable}` : ""}${bindings ? `(${bindings})` : ""}`;
                  })
                  .join("; ")}]`
              : "";
          const lgSteps = steps.filter((s) => s.type === "langgraph_invoke");
          const langGraphSummary =
            lgSteps.length > 0
              ? `, langgraph=[${lgSteps
                  .map((s) => {
                    const lgParts: string[] = [];
                    if (typeof s.langGraphTargetNodeId === "string" && s.langGraphTargetNodeId) {
                      lgParts.push(`target=${s.langGraphTargetNodeId}`);
                    }
                    lgParts.push(`action=${s.langGraphAction === "history" ? "history" : "invoke"}`);
                    if (typeof s.langGraphThreadIdSource === "string" && s.langGraphThreadIdSource) {
                      lgParts.push(`thread=${s.langGraphThreadIdSource}`);
                    }
                    if (s.langGraphAction === "history") {
                      if (typeof s.langGraphHistoryFormat === "string") {
                        lgParts.push(`format=${s.langGraphHistoryFormat}`);
                      }
                      if (s.langGraphHistoryPaginationEnabled) {
                        lgParts.push("paginated=true");
                      }
                    } else if (s.langGraphStreamingEnabled) {
                      const proto = String(s.langGraphStreamingProtocol || "sse");
                      const modes = Array.isArray(s.langGraphStreamModes)
                        ? s.langGraphStreamModes.join("+")
                        : "messages";
                      lgParts.push(`stream=${proto}[${modes}]`);
                      if (
                        typeof s.clientDeliveryTargetPageId === "string" &&
                        s.clientDeliveryTargetPageId
                      ) {
                        lgParts.push(`targetPage=${s.clientDeliveryTargetPageId}`);
                      }
                      if (
                        typeof s.clientDeliveryEventName === "string" &&
                        s.clientDeliveryEventName
                      ) {
                        lgParts.push(`event=${s.clientDeliveryEventName}`);
                      }
                      if (s.langGraphStreamIncludeReasoning === false) {
                        lgParts.push("reasoning=off");
                      }
                      if (s.langGraphStreamSubgraphs) {
                        lgParts.push("subgraphs=true");
                      }
                    } else if (typeof s.langGraphOutputMode === "string") {
                      lgParts.push(`output=${s.langGraphOutputMode}`);
                    }
                    if (s.langGraphTrackTokenUsage) {
                      lgParts.push("tokenUsage=true");
                    }
                    return `${s.name || "langgraph_invoke"}(${lgParts.join(", ")})`;
                  })
                  .join("; ")}]`
              : "";
          return isTopology
            ? `${ep.type} ${ep.name}(id="${ep.id}", steps=${steps.length}${unmappedSuffix}${stepErrorsSuffix})`
            : `${ep.type} ${ep.name}(id="${ep.id}", in="endpoint-in-${ep.id}", out="endpoint-out-${ep.id}", steps=${steps.length}${contractSuffix}${pipelineSummary}${stepDetailsSummary}${langGraphSummary}${unmappedSuffix}${stepErrorsSuffix})`;
        })
        .join("; ")}`,
    );
  }
  const nodeEvs = events.filter((ev) => ev.nodeId === nid);
  if (nodeEvs.length > 0) {
    lines.push(
      `  events: ${nodeEvs
        .map((ev) => {
          const evIssues =
            ev.variant === "consume" && !omitDisconnectedDiagnostics
              ? getEndpointPipelineValidationIssues(ev, nid, formatNodes, rawEdges)
              : [];
          for (const msg of evIssues) {
            detectedErrors.push(
              `**${label}** (nodeId=\`${nid}\`, eventId=\`${ev.id}\`) consumer \`${ev.name || ev.id}\`: ${msg}`,
            );
          }
          const errSuffix = evIssues.length > 0 ? `, errors=[${evIssues.join(" | ")}]` : "";
          return `${ev.variant || "event"}:${ev.name}(id="${ev.id}"${errSuffix})`;
        })
        .join(", ")}`,
    );
  }
}

function formatEntityNode(ctx: NodeFormatContext): void {
  const { nid, type, label, data, position, isTopology, lines } = ctx;
  const cols = data.columns || [];
  const idxs = data.indexes || [];
  const colStr = cols
    .map((c) => {
      const tags: string[] = [];
      if (c.isPrimaryKey) tags.push("PK");
      if (c.isUnique) tags.push("UQ");
      if (c.isForeignKey && c.references?.table) {
        tags.push(`FK->${c.references.table}.${c.references.column || "id"}`);
      } else if (c.isForeignKey) {
        tags.push("FK");
      }
      return `${c.name}:${c.type}${tags.length > 0 ? `(${tags.join(",")})` : ""}`;
    })
    .join(", ");
  const idxStr = idxs
    .map((i) => `${i.name || "idx"}(${i.columns || ""}${i.isUnique ? ",unique" : ""})`)
    .join(", ");
  const ops =
    type === "entity"
      ? getAvailableEntityDbOperations({
          id: nid,
          type,
          position: position || { x: 0, y: 0 },
          data,
        })
      : [];
  const opsStr =
    ops.length > 0
      ? `, ops=[${ops
          .map(
            (o) =>
              `${o.name}(${o.args.map((a) => `${a.name}${a.required ? "" : "?"}`).join(",")})`,
          )
          .join(", ")}]`
      : "";
  lines.push(
    isTopology
      ? `  [SchemaView] dbId=${data.databaseId ?? "none"}, table=${data.tableName ?? label}, cols=[${cols.map((c) => c.name).join(", ")}], ops=[${ops.map((o) => o.name).join(", ")}]`
      : `  [SchemaView] dbId=${data.databaseId ?? "none"}, table=${data.tableName ?? label}, dbType=${data.dbType ?? "relational"}, cols=[${colStr}]${idxStr ? `, indexes=[${idxStr}]` : ", indexes=[]"}${opsStr}`,
  );
}

function formatWebSocketNode(ctx: NodeFormatContext): void {
  const { data, lines } = ctx;
  const serverCfg = data.serverConfig;
  const clientCfg = data.clientConfig;
  const formatSectionItems = (key: keyof typeof WEBSOCKET_SECTION_METADATA) => {
    const meta = WEBSOCKET_SECTION_METADATA[key];
    const items = data[meta.dataKey] || [];
    return items.map((item) => {
      const itemId = item.id || "";
      const eventName =
        "eventName" in item && typeof item.eventName === "string" ? item.eventName : undefined;
      const itemName = item.name || eventName || itemId;
      const action = "action" in item && item.action ? `, action=${item.action}` : "";
      const rooms =
        Array.isArray(item.rooms) && item.rooms.length > 0
          ? `, rooms=[${item.rooms.join(",")}]`
          : "";
      const stepsCount =
        "pipelineSteps" in item && Array.isArray(item.pipelineSteps)
          ? `, steps=${item.pipelineSteps.length}`
          : "";
      return `${itemName}(id="${itemId}", in="${meta.inHandlePrefix}${itemId}", out="${meta.outHandlePrefix}${itemId}"${action}${rooms}${stepsCount})`;
    });
  };
  const ce = formatSectionItems("clientEmitter");
  const sl = formatSectionItems("listener");
  const se = formatSectionItems("emitter");
  const cl = formatSectionItems("clientListener");
  lines.push(
    `  [WebSocketNode] attachMode=${data.attachMode || "attach"}, hostServiceNodeId=${data.hostServiceNodeId || "none"}, serverEnabled=${serverCfg?.enabled !== false}, serverPath=${serverCfg?.path || "/ws"}, clientEnabled=${clientCfg?.enabled !== false}, handleIn=\`${WEBSOCKET_HANDLE_PREFIXES.NODE_IN}\``,
  );
  if (ce.length > 0) lines.push(`  clientEmitters: ${ce.join(", ")}`);
  if (sl.length > 0) lines.push(`  serverListeners: ${sl.join(", ")}`);
  if (se.length > 0) lines.push(`  serverEmitters: ${se.join(", ")}`);
  if (cl.length > 0) lines.push(`  clientListeners: ${cl.join(", ")}`);
}

export function formatCanvasNodeDetails(ctx: NodeFormatContext): void {
  const { type, label, data, isTopology, rawNodes, lines } = ctx;

  if (type === "webApp") {
    formatWebAppNode(ctx);
  } else if (type === "webPage") {
    formatWebPageNode(ctx);
  } else if (type === "auth") {
    formatAuthNode(ctx);
  } else if (type === "payments") {
    const plans = data.plans || [];
    lines.push(
      `  plans: ${plans.map((p) => `${p.name}(${p.price})`).join(", ")}; source=\`injects-plugin-out\``,
    );
  } else if (type === "email") {
    const templates = data.templates || [];
    lines.push(
      `  provider=${data.provider || "resend"}, templates=[${templates
        .map((t) => `${t.name}(out="${getEmailTemplateOutHandle(t.id)}")`)
        .join(", ")}]; handles: target=\`email-in\`, sources=\`injects-plugin-out\`, \`email-received-out\``,
    );
  } else if (type === "page_ref") {
    lines.push(
      `  targetPageId=${data.targetPageId ?? "none"}; handles: target=\`page-ref-in\`, source=\`ref-out\``,
    );
  } else if (type === "state_store") {
    const fields = data.fields || [];
    lines.push(
      `  storeName=${data.storeName || label}, fields=[${fields
        .map(
          (f) =>
            `${f.name}:${f.type}(in="${getStateStoreFieldInHandle(f.id)}", out="${getStateStoreFieldOutHandle(f.id)}"${f.customTypeId ? `, customTypeId="${f.customTypeId}"` : ""})`,
        )
        .join(", ")}]`,
    );
  } else if (type === "browser_storage") {
    const keys = data.keys || [];
    lines.push(
      `  engine=${data.storageEngine || "localStorage"}, keys=[${keys.map((k) => `${k.name}:${k.type}(id="${k.id}")`).join(", ")}]`,
    );
  } else if (type === "hook") {
    formatHookNode(ctx);
  } else if (type === "service" || type === "serverless" || type === "api_gateway") {
    formatServiceNode(ctx);
  } else if (type === "transformer") {
    const installedPkgs = Array.isArray(data.customDependencies)
      ? data.customDependencies
          .filter((d) => Boolean(d?.name?.trim()))
          .map((d) => `${d.name.trim()}@${d.version?.trim() || "latest"}`)
      : [];
    const installedSuffix =
      installedPkgs.length > 0 ? `, installedPackages=[${installedPkgs.join(", ")}]` : "";
    lines.push(
      `  fn=${data.functionName ?? label}, scope=${data.scope ?? "global"}, ref=${data.transformerRef ?? ""}${installedSuffix}${isTopology ? "" : "; handles=`transformer-in`, `transformer-out`"}`,
    );
    if (!isTopology) {
      lines.push(`  data: ${JSON.stringify(data)}`);
      lines.push(
        `  compiledCode:\n\`\`\`ts\n${renderCompiledTransformerPreview(data, label)}\n\`\`\``,
      );
    }
  } else if (type === "transformer_ref") {
    lines.push(
      `  fn=${data.functionName ?? label}, scope=${data.scope ?? "global"}, ref=${data.transformerRef ?? ""}${isTopology ? "" : "; handles=`transformer-in`, `transformer-out`"}`,
    );
    if (!isTopology) {
      lines.push(`  data: ${JSON.stringify(data)}`);
    }
  } else if (type === "types") {
    const typesList = data.types || [];
    lines.push(
      isTopology
        ? `  scope=${data.scope ?? "global"}, types=[${typesList.map((t) => t.name).join(", ")}]`
        : `  scope=${data.scope ?? "global"}, types=[${typesList
            .map((t) => {
              const sourceTag = t.id.startsWith("type-entity-")
                ? "entity"
                : t.id.startsWith("type-endpoint-")
                  ? "endpoint"
                  : "custom";
              const preview = t.enumValues?.length
                ? `enum[${t.enumValues.slice(0, 4).join("|")}]`
                : t.fields?.length
                  ? `{${t.fields.slice(0, 4).map((f) => `${f.name}:${f.type ?? "string"}`).join(", ")}${t.fields.length > 4 ? ", ..." : ""}}`
                  : t.kind || "interface";
              return `${t.name}(${sourceTag}: ${preview}, out="type-out-${t.id}")`;
            })
            .join(", ")}]`,
    );
  } else if (type === "database" || type === "redis_instance") {
    lines.push(
      `  [SchemaView] engine=${data.dbEngine || "postgres"}, type=${data.dbType || "relational"}`,
    );
  } else if (type === "entity" || type === "redis_schema") {
    formatEntityNode(ctx);
  } else if (type === "db_ref") {
    const targetEntity = rawNodes.find(
      (n) => (n.nodeId || n.id) === data.tableRef && n.type === "entity",
    );
    const refOps = targetEntity
      ? getAvailableEntityDbOperations({
          id: targetEntity.nodeId || targetEntity.id || "unknown",
          type: targetEntity.type,
          position: targetEntity.position || { x: 0, y: 0 },
          data: targetEntity.data || {},
        })
      : [];
    const refOpsStr =
      refOps.length > 0 ? `; ops=[${refOps.map((o) => o.name).join(", ")}]` : "";
    lines.push(`  tableRef=${data.tableRef ?? "none"}, dbId=${data.databaseId ?? "none"}${refOpsStr}`);
  } else if (type === "redis-cache") {
    lines.push(
      `  schemaRef=${data.schemaRef ?? "none"}, dbId=${data.databaseId ?? "none"}; target=\`database-target\``,
    );
  } else if (type === "vector_db_ref") {
    lines.push(
      `  collectionRef=${data.collectionRef ?? "none"}, dbRef=${data.dbRef ?? "none"}; target=\`database-target\``,
    );
  } else if (type === "storage") {
    const buckets = data.buckets || [];
    lines.push(
      `  provider=${data.storageProvider || "s3"}, buckets=[${buckets.map((b) => `${b.name}(out="buckets:out:${b.id}")`).join(", ")}]`,
    );
  } else if (type === "storage_operation_ref") {
    lines.push(
      `  storageNodeId=${data.storageNodeId ?? ""}, bucket=${data.bucketName ?? ""}; target=\`storage-ref-header\``,
    );
  } else if (type === "kafka") {
    const topics = data.topics || [];
    lines.push(
      `  topics=[${topics.map((t) => `${t.name}(in="topics:in:${t.id}", out="topics:out:${t.id}")`).join(", ")}]`,
    );
  } else if (type === "external") {
    lines.push(
      `  fn=${data.functionName ?? label}, ${data.method || "POST"} ${data.url || ""}; targets=\`input-vars-in\`, \`external-in\`; source=\`external-out\``,
    );
  } else if (type === "langgraph") {
    const steps = data.graphSteps || [];
    const graphEdges = data.graphEdges || [];
    const stateChs = data.stateChannels || [];
    const inChs = data.inputChannels || [];
    const outChs = data.outputChannels || [];
    const toolDefs = data.toolDefinitions || [];
    const mwDefs = data.middlewareDefinitions || [];
    const memCfg = data.memoryConfig;
    const edgeSummary = graphEdges
      .map((e) => `${e.source}->${(e.targets || []).map((t) => t.id).join("|")}`)
      .join(", ");
    lines.push(
      `  checkpointer=${memCfg?.enabled === false ? "none" : memCfg?.checkpointer || "postgres"}, stateChannels=[${stateChs.map((c) => `${c.key}:${c.type}`).join(", ")}], inputChannels=[${inChs.map((c) => (c.required ? `${c.key}*` : c.key)).join(", ")}], steps=[${steps.map((s) => `${s.name}:${s.type}(${s.id})`).join(", ")}], graphEdges=[${edgeSummary}], tools=[${toolDefs.map((t) => t.name || t.id).join(", ")}], middleware=[${mwDefs.map((m) => m.name || m.type).join(", ")}], outputChannels=[${outChs.map((c) => `${c.name}(out="channel-out-${c.id}")`).join(", ")}]; source=\`langgraph-out\``,
    );
  } else if (type === "websocket") {
    formatWebSocketNode(ctx);
  } else if (
    type === "sqs" ||
    type === "pubsub" ||
    type === "queue" ||
    type === "eventstream" ||
    type === "redis-pubsub" ||
    type === "redis-streams"
  ) {
    const queues = data.queues || [];
    const channels = data.channels || [];
    const streams = data.streams || [];
    const resourceItems = queues.length > 0 ? queues : channels.length > 0 ? channels : streams;
    const itemsStr = resourceItems
      .map((r) => `${r.name || r.id || "item"}(id="${r.id || ""}")`)
      .join(", ");
    const sqsBroker = data.sqsBroker;
    const brokerMeta = [
      sqsBroker?.fifo !== undefined ? `fifo=${Boolean(sqsBroker.fifo)}` : "",
      data.delivery ? `delivery=${String(data.delivery)}` : "",
      data.failureHandling ? `failureHandling=${String(data.failureHandling)}` : "",
    ]
      .filter(Boolean)
      .join(", ");
    lines.push(
      `  [Messaging:${type}]${brokerMeta ? ` ${brokerMeta},` : ""} items=[${itemsStr}]`,
    );
  } else if (
    type === "worker" ||
    type === "load_balancer" ||
    type === "webhook" ||
    type === "search_index" ||
    type === "identity_provider" ||
    type === "llm" ||
    type === "mcp_server"
  ) {
    const extraParts: string[] = [];
    if (data.provider) extraParts.push(`provider=${String(data.provider)}`);
    if (data.model) extraParts.push(`model=${String(data.model)}`);
    if (data.algorithm) extraParts.push(`algorithm=${String(data.algorithm)}`);
    if (data.concurrency !== undefined) extraParts.push(`concurrency=${String(data.concurrency)}`);
    if (Array.isArray(data.webhookEvents) && data.webhookEvents.length > 0) {
      extraParts.push(`events=[${data.webhookEvents.join(",")}]`);
    }
    if (Array.isArray(data.indexes) && data.indexes.length > 0) {
      extraParts.push(`indexes=${data.indexes.length}`);
    }
    lines.push(
      `  [Node:${type}]${extraParts.length > 0 ? ` ${extraParts.join(", ")}` : ""}`,
    );
  }
}
