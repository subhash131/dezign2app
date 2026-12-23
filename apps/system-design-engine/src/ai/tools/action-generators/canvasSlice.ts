import {
  authDataSchema,
  databaseDataSchema,
  endpointSchema,
  entityDataSchema,
  getHookOutHandle,
  getSectionHookInHandle,
  getSectionStateInHandle,
  getStateStoreFieldInHandle,
  getStateStoreFieldOutHandle,
  getWebPageActionInHandle,
  getWebPageActionOutHandle,
  hookNodeDataSchema,
  kafkaDataSchema,
  stateStoreNodeDataSchema,
  storageDataSchema,
  typesNodeDataSchema,
  webAppDataSchema,
  WEBSOCKET_HANDLE_PREFIXES,
  WEBSOCKET_SECTION_METADATA,
  type EdgeLike,
  type EndpointLikeRecord,
  type EventLikeRecord,
  type NodeLike,
} from "@workspace/canvas";
import {
  safeParseAuthoritativeEndpoint,
  safeParseAuthoritativeNodeData,
  safeParseWebPageData,
} from "../convexSchemaAdapter";

function truncate(text: unknown, max = 140): string {
  if (typeof text !== "string") return "";
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)}...` : clean;
}

export function sliceSchemaContext(nodes: readonly NodeLike[]): string {
  const lines: string[] = [];
  const dbs = nodes.filter((n) => n.type === "database");
  if (dbs.length > 0) {
    const dbParts = dbs.map((d) => {
      const parsed = safeParseAuthoritativeNodeData("database", d.data, databaseDataSchema);
      const label = parsed.success ? parsed.data.label : "DB";
      const engine = parsed.success ? parsed.data.dbEngine ?? parsed.data.dbType ?? "postgres" : "postgres";
      return `${d.id} ("${label}", engine=${engine})`;
    });
    lines.push(`Databases: ${dbParts.join("; ")}`);
  }

  const entities = nodes.filter((n) => n.type === "entity");
  if (entities.length > 0) {
    lines.push("Entities:");
    for (const e of entities) {
      const parsed = safeParseAuthoritativeNodeData("entity", e.data, entityDataSchema);
      const tableName = parsed.success ? parsed.data.tableName || parsed.data.label : e.id;
      const dbId = parsed.success ? parsed.data.databaseId ?? "" : "";
      const cols = parsed.success
        ? parsed.data.columns
            .map((c) => `${c.name}:${c.type}${c.isPrimaryKey ? "(PK)" : ""}`)
            .join(", ")
        : "";
      lines.push(`- ${e.id} table="${tableName}" db=${dbId} cols=[${cols}]`);
    }
  }

  const redisNodes = nodes.filter((n) => n.type === "redis_instance" || n.type === "redis_schema");
  if (redisNodes.length > 0) {
    lines.push(
      "Redis: " +
        redisNodes
          .map((r) => `${r.id} (${r.type}: "${truncate(r.data?.label, 50)}")`)
          .join("; "),
    );
  }
  return lines.join("\n") || "(no SchemaView nodes yet)";
}

export function sliceAuthAndWebAppContext(nodes: readonly NodeLike[]): string {
  const relevant = nodes.filter(
    (n) => n.type !== undefined && ["auth", "payments", "email", "webApp", "webPage"].includes(n.type),
  );
  if (relevant.length === 0) return "(no auth/webApp/webPage nodes yet)";

  const lines: string[] = [];
  for (const n of relevant) {
    if (n.type === "webApp") {
      const parsed = safeParseAuthoritativeNodeData("webApp", n.data, webAppDataSchema);
      const label = parsed.success ? parsed.data.label : n.id;
      const zones = parsed.success && parsed.data.zones
        ? parsed.data.zones
            .map((z) => `${z.id}(handleId="${z.handleId}", name="${z.name}", access=${z.accessType}${z.parentId ? `, parentId="${z.parentId}"` : ""})`)
            .join(", ")
        : "";
      lines.push(`- webApp ${n.id} "${label}" zones=[${zones}]`);
    } else if (n.type === "webPage") {
      const parsed = safeParseWebPageData(n.data);
      const label = parsed.success ? parsed.data.label : n.id;
      const route = parsed.success ? parsed.data.route ?? "" : "";
      const zoneId = parsed.success ? parsed.data.zoneId ?? "" : "";
      const isLayout = parsed.success ? Boolean(parsed.data.isLayout) : false;
      const accessType = parsed.success ? parsed.data.accessType ?? "public" : "public";
      const isAuthPage = parsed.success ? Boolean(parsed.data.isAuthPage) : false;
      const pathParams = parsed.success && parsed.data.pathParams?.length
        ? ` pathParams=[${parsed.data.pathParams.map((pp) => `${pp.name}:${pp.type || "string"}`).join(",")}]`
        : "";
      const queryParams = parsed.success && parsed.data.queryParams?.length
        ? ` queryParams=[${parsed.data.queryParams.map((qp) => `${qp.name}:${qp.type || "string"}`).join(",")}]`
        : "";
      const localHooks = parsed.success && parsed.data.localHooks?.length
        ? ` localHooks=[${parsed.data.localHooks.map((h) => `${h.name}:${h.hookType}`).join(",")}]`
        : "";
      lines.push(`- webPage ${n.id} "${label}" route="${route}" zone=${zoneId} access=${accessType} isLayout=${isLayout}${isAuthPage ? " isAuthPage=true" : ""}${pathParams}${queryParams}${localHooks}`);
    } else if (n.type === "auth") {
      const parsed = safeParseAuthoritativeNodeData("auth", n.data, authDataSchema);
      if (!parsed.success) {
        lines.push(`- auth ${n.id} "${truncate(n.data?.label, 60)}"`);
      } else {
        const d = parsed.data;
        const oauthList = (d.providers?.oauth ?? []).map((o) => o.provider).join(",");
        const claimsList = (d.session?.claims ?? []).map((c) => `${c.key}:${c.source}`).join(",");
        lines.push(
          `- auth ${n.id} "${truncate(d.label, 60)}" framework=${d.framework ?? "better_auth"} version=${d.version ?? "1.6"} plugins=[${(d.plugins ?? []).join(",")}] oauth=[${oauthList}] magicLink=${Boolean(d.providers?.magicLink)} passkey=${Boolean(d.providers?.passkey)} rbac=${JSON.stringify(d.rbac ?? {})} org=${JSON.stringify(d.organization ?? {})} serviceAuthStrategy=${d.serviceAuthStrategy ?? "auto"} claims=[${claimsList}] trustedOrigins=${JSON.stringify(d.trustedOrigins ?? [])} hooksCount=${d.hooks?.length ?? 0} redirects=${JSON.stringify(d.redirects ?? {})}`,
        );
      }
    } else {
      lines.push(`- ${n.type} ${n.id} "${truncate(n.data?.label, 60)}"`);
    }
  }
  return lines.join("\n");
}

export function sliceFrontendContext(
  nodes: readonly NodeLike[],
  endpoints: readonly EndpointLikeRecord[],
  targetPageId?: string,
): string {
  const lines: string[] = [];
  const pages = nodes.filter((n) => n.type === "webPage");
  const targetPage = targetPageId ? pages.find((p) => p.id === targetPageId) : undefined;
  const shownPages = targetPage ? [targetPage] : pages;

  for (const p of shownPages) {
    const parsed = safeParseWebPageData(p.data);
    const label = parsed.success ? parsed.data.label : p.id;
    const route = parsed.success ? parsed.data.route ?? "" : "";
    const sections = parsed.success && parsed.data.sections
      ? parsed.data.sections
          .map((s) => {
              const states = (s.stateObjects ?? [])
                .map((st) => `${st.id}:${st.name}:${st.type || "string"}${st.storeName ? `@${st.storeName}` : ""}`)
                .join(",");
              const hookRefs = (s.hookRefs ?? [])
                .map(
                  (r) =>
                    `${r.hookName || r.hookId}(node=${r.hookNodeId}, in="${getSectionHookInHandle(s.id, r.hookId)}")`,
                )
                .join(",");
              const localHooks = (s.localHooks ?? [])
                .map((h) => `${h.id}:${h.name}:${h.hookType}`)
                .join(",");
              const acts = (s.actions ?? [])
                .map((a) => {
                  const stepTypes = Array.isArray(a.actionSteps)
                    ? a.actionSteps.map((st) => String((st as { type?: unknown }).type || "")).filter(Boolean).join("|")
                    : "";
                  const meta = `event=${a.event || "click"}${a.scope === "item" ? ",scope=item" : ""}${stepTypes ? `,steps=[${stepTypes}]` : ""}`;
                  return a.id
                    ? `${a.id}:${a.name}(${meta},out="${getWebPageActionOutHandle(a.id)}")`
                    : `${a.name}(${meta})`;
                })
                .join(",");
              const comps = (s.componentBindings ?? [])
                .map((c) => {
                  const vis = (c as { visibilityRule?: { mode?: string } }).visibilityRule?.mode;
                  const details = [
                    c.componentType || "card",
                    c.valueStateName ? `val=${c.valueStateName}` : "",
                    c.actionName ? `act=${c.actionName}` : "",
                    c.triggerEvent ? `evt=${c.triggerEvent}` : "",
                    vis && vis !== "always" ? `vis=${vis}` : "",
                  ].filter(Boolean).join(",");
                  return `${c.id}:${c.name || c.componentType}(${details})`;
                })
                .join(",");
              const libs = Array.isArray((s as { libraries?: unknown }).libraries) && (s as { libraries?: string[] }).libraries!.length
                ? `,libs=[${(s as { libraries?: string[] }).libraries!.join(",")}]`
                : "";
              const renderMode = s.renderMode ? `,render=${s.renderMode}` : "";
              const loadStrategy = s.loadStrategy ? `,load=${s.loadStrategy}` : "";
              const uiPrompt = typeof s.uiPrompt === "string" && s.uiPrompt.trim()
                ? `,uiPrompt="${truncate(s.uiPrompt, 50)}"`
                : "";
              return `${s.id}:"${s.name}"(states=[${states}],hookRefs=[${hookRefs}],localHooks=[${localHooks}],actions=[${acts}],components=[${comps}]${renderMode}${loadStrategy}${libs}${uiPrompt})`;
            })
            .join("; ")
      : "";
    const pageLocalHooks =
      parsed.success && parsed.data.localHooks?.length
        ? ` localHooks=[${parsed.data.localHooks.map((h) => `${h.id}:${h.name}:${h.hookType}`).join(",")}]`
        : "";
    const pagePathParams =
      parsed.success && parsed.data.pathParams?.length
        ? ` pathParams=[${parsed.data.pathParams.map((pp) => `${pp.name}:${pp.type || "string"}`).join(",")}]`
        : "";
    const pageQueryParams =
      parsed.success && parsed.data.queryParams?.length
        ? ` queryParams=[${parsed.data.queryParams.map((qp) => `${qp.name}:${qp.type || "string"}`).join(",")}]`
        : "";
    const wsListenersRaw = Array.isArray(p.data?.websocketListeners)
      ? (p.data.websocketListeners as Array<{ id?: string; eventName?: string; websocketNodeId?: string; websocketListenerId?: string }>)
      : [];
    const wsListeners = wsListenersRaw.length
      ? ` wsListeners=[${wsListenersRaw.map((l) => `${l.id}:${l.eventName || l.websocketListenerId || "?"}@${l.websocketNodeId || "?"}`).join(",")}]`
      : "";
    const rtcListenersRaw = Array.isArray(p.data?.webrtcListeners)
      ? (p.data.webrtcListeners as Array<{ id?: string; eventName?: string; webrtcNodeId?: string; webrtcListenerId?: string }>)
      : [];
    const rtcListeners = rtcListenersRaw.length
      ? ` rtcListeners=[${rtcListenersRaw.map((l) => `${l.id}:${l.eventName || l.webrtcListenerId || "?"}@${l.webrtcNodeId || "?"}`).join(",")}]`
      : "";
    const realtimeConns =
      parsed.success && parsed.data.realtimeConnections?.length
        ? ` realtimeConnections=[${parsed.data.realtimeConnections.map((r) => `${r.id}:${r.protocol}:${r.eventName || ""}`).join(",")}]`
        : "";
    const unmountCleanup =
      p.data?.unmountCleanup && typeof p.data.unmountCleanup === "object"
        ? ` unmountCleanup=${JSON.stringify(p.data.unmountCleanup).slice(0, 120)}`
        : "";
    const accessType = parsed.success ? parsed.data.accessType ?? "public" : "public";
    const isAuthPage = parsed.success ? Boolean(parsed.data.isAuthPage) : false;
    lines.push(
      `WebPage ${p.id} "${label}" route="${route}" zone=${parsed.success ? parsed.data.zoneId ?? "" : ""} access=${accessType}${isAuthPage ? " isAuthPage=true" : ""}${pagePathParams}${pageQueryParams}${pageLocalHooks}${wsListeners}${rtcListeners}${realtimeConns}${unmountCleanup} sections=[${sections}]`,
    );
  }
  if (targetPage && pages.length > 1) {
    const otherSummaries = pages
      .filter((p) => p.id !== targetPage.id)
      .slice(0, 12)
      .map((p) => {
        const lbl = typeof p.data?.route === "string" && p.data.route
          ? p.data.route
          : typeof p.data?.label === "string"
            ? p.data.label
            : p.id;
        return `${p.id}:"${lbl}"`;
      });
    if (otherSummaries.length > 0) {
      lines.push(
        `Other WebPages on canvas (do NOT copy their features onto target ${targetPage.id}): [${otherSummaries.join(", ")}]`,
      );
    }
  }

  const hookNodes = nodes.filter((n) => n.type === "hook");
  if (hookNodes.length > 0) {
    lines.push("HookNodes:");
    for (const h of hookNodes) {
      const parsed = safeParseAuthoritativeNodeData("hook", h.data, hookNodeDataSchema);
      const scope = parsed.success ? parsed.data.scope ?? "zone" : "zone";
      const zoneId = parsed.success ? parsed.data.zoneId ?? "" : "";
      const items = parsed.success && parsed.data.reactHooks
        ? parsed.data.reactHooks
            .map((item) => `${item.id}:${item.name}:${item.hookType}(out="${getHookOutHandle(item.id)}")`)
            .join(", ")
        : "";
      lines.push(`- ${h.id} scope=${scope} zoneId=${zoneId} reactHooks=[${items}]`);
    }
  }

  const stores = nodes.filter((n) => n.type === "state_store");
  if (stores.length > 0) {
    lines.push("StateStores:");
    for (const s of stores) {
      const parsed = safeParseAuthoritativeNodeData("state_store", s.data, stateStoreNodeDataSchema);
      const storeName = parsed.success ? parsed.data.storeName : s.id;
      const fields = parsed.success && parsed.data.fields
        ? parsed.data.fields.map((f) => `${f.id}:${f.name}:${f.type}`).join(", ")
        : "";
      lines.push(`- ${s.id} storeName="${storeName}" fields=[${fields}]`);
    }
  }

  const typesNode = nodes.find((n) => n.type === "types");
  if (typesNode) {
    const parsed = safeParseAuthoritativeNodeData("types", typesNode.data, typesNodeDataSchema);
    if (parsed.success && parsed.data.types && parsed.data.types.length > 0) {
      const items = parsed.data.types.slice(0, 20).map((t) => `${t.id}:${t.name}`).join(", ");
      lines.push(`TypesNode ${typesNode.id}: [${items}]`);
    }
  }

  const serviceIds = new Set(nodes.filter((n) => n.type === "service").map((n) => n.id));
  const svcEndpoints = endpoints.filter((e) => serviceIds.has(e.nodeId));
  if (svcEndpoints.length > 0) {
    lines.push("Service Endpoints:");
    for (const ep of svcEndpoints.slice(0, 30)) {
      const parsedEp = safeParseAuthoritativeEndpoint(ep);
      const pathParams = parsedEp.success ? (parsedEp.data.pathParams ?? []).map((f) => f.name).join(",") : "";
      const queryParams = parsedEp.success ? (parsedEp.data.queryParams ?? []).map((f) => f.name).join(",") : "";
      const bodyFields = parsedEp.success ? (parsedEp.data.requestBody?.fields ?? []).map((f) => f.name).join(",") : "";
      lines.push(
        `- endpointId=${ep.id} serviceNodeId=${ep.nodeId} ${ep.type} ${ep.name} params=[${pathParams}] query=[${queryParams}] body=[${bodyFields}]`,
      );
    }
  }

  const wsNodes = nodes.filter((n) => n.type === "websocket");
  if (wsNodes.length > 0) {
    lines.push("WebSocket Nodes:");
    for (const w of wsNodes) {
      const engine = typeof w.data?.engine === "string" ? w.data.engine : "socket.io";
      const clientListeners = Array.isArray(w.data?.clientListeners)
        ? (w.data.clientListeners as Array<{ id?: string; name?: string }>)
            .map((l) => `${l.id}:${l.name || "message"}`)
            .join(",")
        : "";
      const clientEmitters = Array.isArray(w.data?.clientEmitters)
        ? (w.data.clientEmitters as Array<{ id?: string; name?: string }>)
            .map((e) => `${e.id}:${e.name || "message"}`)
            .join(",")
        : "";
      lines.push(
        `- websocket ${w.id} "${truncate(w.data?.label, 50)}" engine=${engine} clientEmitters=[${clientEmitters}] clientListeners=[${clientListeners}]`,
      );
    }
  }

  return lines.join("\n") || "(no frontend context yet)";
}

export function sliceBackendContext(
  nodes: readonly NodeLike[],
  endpoints: readonly EndpointLikeRecord[],
  targetServiceId?: string,
): string {
  const lines: string[] = [];
  const services = nodes.filter((n) => n.type === "service");
  if (services.length > 0) {
    lines.push(
      "Services: " +
        services.map((s) => `${s.id} ("${truncate(s.data?.label, 50)}")`).join("; "),
    );
  }

  const eps = targetServiceId
    ? endpoints.filter((e) => e.nodeId === targetServiceId)
    : endpoints;
  if (eps.length > 0) {
    lines.push("Existing Endpoints:");
    for (const ep of eps.slice(0, 25)) {
      const parsedEp = safeParseAuthoritativeEndpoint(ep);
      const stepCount = parsedEp.success ? parsedEp.data.pipelineSteps?.length ?? 0 : 0;
      lines.push(`- ${ep.id} (svc=${ep.nodeId}) ${ep.type} ${ep.name} steps=${stepCount}`);
    }
  }

  const entities = nodes.filter((n) => n.type === "entity");
  if (entities.length > 0) {
    lines.push("Schema Entities:");
    for (const e of entities) {
      const parsed = safeParseAuthoritativeNodeData("entity", e.data, entityDataSchema);
      const tableName = parsed.success ? parsed.data.tableName || parsed.data.label : e.id;
      const dbId = parsed.success ? parsed.data.databaseId ?? "" : "";
      const cols = parsed.success
        ? parsed.data.columns
            .map((c) => `${c.name}:${c.type}${c.isPrimaryKey ? "(PK)" : ""}`)
            .join(", ")
        : "";
      lines.push(`- tableNodeId=${e.id} table="${tableName}" db=${dbId} cols=[${cols}]`);
    }
  }

  const supportingTypes = new Set([
    "auth",
    "payments",
    "email",
    "db_ref",
    "redis_schema",
    "redis_instance",
    "storage",
    "kafka",
    "external",
    "langgraph",
    "transformer",
    "websocket",
    "webPage",
  ]);
  const infraNodes = nodes.filter((n) => n.type !== undefined && supportingTypes.has(n.type));
  if (infraNodes.length > 0) {
    lines.push("Supporting Nodes:");
    for (const n of infraNodes) {
      let extra = "";
      if (n.type === "db_ref") {
        const tableRef = typeof n.data?.tableRef === "string" ? n.data.tableRef : "";
        const dbId = typeof n.data?.databaseId === "string" ? n.data.databaseId : "";
        extra = `${tableRef ? ` tableRef=${tableRef}` : ""}${dbId ? ` db=${dbId}` : ""}`;
      } else if (n.type === "webPage") {
        const parsed = safeParseWebPageData(n.data);
        if (parsed.success) {
          const routePart = parsed.data.route ? ` route="${parsed.data.route}"` : "";
          const actionSummaries = (parsed.data.sections ?? []).flatMap((sec) =>
            (sec.actions ?? []).map((a) => `${a.id}:${a.name}`),
          );
          const actionsPart =
            actionSummaries.length > 0 ? ` actions=[${actionSummaries.join(",")}]` : "";
          extra = `${routePart}${actionsPart}`;
        }
      } else if (n.type === "storage") {
        const parsed = safeParseAuthoritativeNodeData("storage", n.data, storageDataSchema);
        if (parsed.success && parsed.data.buckets?.length) {
          extra = ` buckets=[${parsed.data.buckets.map((b) => `${b.id}:${b.name}`).join(",")}]`;
        }
      } else if (n.type === "kafka") {
        const parsed = safeParseAuthoritativeNodeData("kafka", n.data, kafkaDataSchema);
        if (parsed.success && parsed.data.topics?.length) {
          extra = ` topics=[${parsed.data.topics.map((t) => `${t.id}:${t.name}`).join(",")}]`;
        }
      } else if (n.type === "websocket") {
        const engine = typeof n.data?.engine === "string" ? n.data.engine : "socket.io";
        const attachMode = typeof n.data?.attachMode === "string" ? n.data.attachMode : "attach";
        const hostSvc = typeof n.data?.hostServiceNodeId === "string" ? n.data.hostServiceNodeId : "";
        const emitters = Array.isArray(n.data?.emitters)
          ? (n.data.emitters as Array<{ id?: string; name?: string }>).map((e) => `${e.id}:${e.name || "message"}`).join(",")
          : "";
        const listeners = Array.isArray(n.data?.listeners)
          ? (n.data.listeners as Array<{ id?: string; name?: string }>).map((l) => `${l.id}:${l.name || "message"}`).join(",")
          : "";
        const clientEmitters = Array.isArray(n.data?.clientEmitters)
          ? (n.data.clientEmitters as Array<{ id?: string; name?: string }>).map((e) => `${e.id}:${e.name || "message"}`).join(",")
          : "";
        const clientListeners = Array.isArray(n.data?.clientListeners)
          ? (n.data.clientListeners as Array<{ id?: string; name?: string }>).map((l) => `${l.id}:${l.name || "message"}`).join(",")
          : "";
        extra = ` engine=${engine} attachMode=${attachMode}${hostSvc ? ` hostService=${hostSvc}` : ""} emitters=[${emitters}] listeners=[${listeners}] clientEmitters=[${clientEmitters}] clientListeners=[${clientListeners}]`;
      }
      lines.push(`- ${n.type} ${n.id} "${truncate(n.data?.label, 60)}"${extra}`);
    }
  }

  return lines.join("\n") || "(no backend context yet)";
}

export function sliceGraphTopologyContext(
  nodes: readonly NodeLike[],
  edges: readonly EdgeLike[],
  endpoints: readonly EndpointLikeRecord[],
  events: readonly EventLikeRecord[],
): string {
  const lines: string[] = ["Nodes:"];
  const webAppZoneLines: string[] = [];
  for (const n of nodes.slice(0, 60)) {
    const routeSuffix =
      n.type === "webPage" && typeof n.data?.route === "string" && n.data.route
        ? ` route="${truncate(n.data.route, 50)}"`
        : "";
    lines.push(
      `- ${n.id} [${n.type ?? "unknown"}] "${truncate(n.data?.label || n.data?.tableName || n.data?.route, 50)}"${routeSuffix}`,
    );
    if (n.type === "webApp") {
      const parsed = safeParseAuthoritativeNodeData("webApp", n.data, webAppDataSchema);
      if (parsed.success && parsed.data.zones?.length) {
        for (const z of parsed.data.zones) {
          webAppZoneLines.push(
            `- sourceNodeId=${n.id} sourceHandle="${z.handleId}" (zoneId="${z.id}", name="${truncate(z.name, 40)}", access=${z.accessType}) -> targetHandle="page-in"`,
          );
        }
      }
    } else if (n.type === "webPage") {
      const parsed = safeParseWebPageData(n.data);
      if (parsed.success) {
        for (const sec of parsed.data.sections ?? []) {
          const actParts = (sec.actions ?? []).map((a) => {
            const actId = a.id || "";
            return actId
              ? `${a.name}[id="${actId}", event=${a.event || "click"}](out="${getWebPageActionOutHandle(actId)}", in="${getWebPageActionInHandle(actId, a.event)}")`
              : `${a.name}[event=${a.event || "click"}]`;
          });
          const stateParts = (sec.stateObjects ?? []).map(
            (st) => `${st.name}(in="${getSectionStateInHandle(sec.id, st.id)}")`,
          );
          if (actParts.length > 0 || stateParts.length > 0) {
            lines.push(
              `  section ${sec.id} "${truncate(sec.name, 40)}":${actParts.length > 0 ? ` actions=[${actParts.join(", ")}]` : ""}${stateParts.length > 0 ? ` states=[${stateParts.join(", ")}]` : ""}`,
            );
          }
        }
        const wsListeners = Array.isArray(n.data?.websocketListeners)
          ? (n.data.websocketListeners as Array<{
              id?: string;
              eventName?: string;
              websocketListenerId?: string;
            }>)
          : [];
        if (wsListeners.length > 0) {
          lines.push(
            `  websocketListeners: ${wsListeners
              .map(
                (wl) =>
                  `${wl.eventName || wl.id}(in="${WEBSOCKET_HANDLE_PREFIXES.PAGE_WS_LISTENER_IN}${wl.id}", out="${WEBSOCKET_HANDLE_PREFIXES.PAGE_WS_LISTENER_OUT}${wl.id}"${wl.websocketListenerId ? `, clientListenerId="${wl.websocketListenerId}"` : ""})`,
              )
              .join(", ")}`,
          );
        }
        const rtcs = parsed.data.realtimeConnections ?? [];
        if (rtcs.length > 0) {
          lines.push(
            `  realtimeConnections: ${rtcs.map((r) => `${r.protocol}:${r.eventName || r.id}(rightIn="rtc-right-in-${r.id}")`).join(", ")}`,
          );
        }
      }
    } else if (n.type === "websocket") {
      const formatItems = (key: keyof typeof WEBSOCKET_SECTION_METADATA) => {
        const meta = WEBSOCKET_SECTION_METADATA[key];
        const items = Array.isArray(n.data?.[meta.dataKey])
          ? (n.data[meta.dataKey] as Array<{ id?: string; name?: string; eventName?: string }>)
          : [];
        return items
          .map((item) => {
            const itemId = String(item.id || "");
            const itemName = String(item.name || item.eventName || itemId);
            return `${itemName}(id="${itemId}", in="${meta.inHandlePrefix}${itemId}", out="${meta.outHandlePrefix}${itemId}")`;
          })
          .join(", ");
      };
      const ce = formatItems("clientEmitter");
      const sl = formatItems("listener");
      const se = formatItems("emitter");
      const cl = formatItems("clientListener");
      lines.push(`  wsHandleIn="${WEBSOCKET_HANDLE_PREFIXES.NODE_IN}"`);
      if (ce) lines.push(`  clientEmitters: ${ce}`);
      if (sl) lines.push(`  serverListeners: ${sl}`);
      if (se) lines.push(`  serverEmitters: ${se}`);
      if (cl) lines.push(`  clientListeners: ${cl}`);
    } else if (n.type === "state_store") {
      const parsed = safeParseAuthoritativeNodeData("state_store", n.data, stateStoreNodeDataSchema);
      if (parsed.success && parsed.data.fields?.length) {
        lines.push(
          `  fields: ${parsed.data.fields
            .map(
              (f) =>
                `${f.name}:${f.type}(in="${getStateStoreFieldInHandle(f.id)}", out="${getStateStoreFieldOutHandle(f.id)}")`,
            )
            .join(", ")}`,
        );
      }
    } else if (n.type === "storage") {
      const parsed = safeParseAuthoritativeNodeData("storage", n.data, storageDataSchema);
      if (parsed.success && parsed.data.buckets?.length) {
        lines.push(
          `  buckets: ${parsed.data.buckets.map((b) => `${b.name}(out="buckets:out:${b.id}")`).join(", ")}`,
        );
      }
    } else if (n.type === "kafka") {
      const parsed = safeParseAuthoritativeNodeData("kafka", n.data, kafkaDataSchema);
      if (parsed.success && parsed.data.topics?.length) {
        lines.push(
          `  topics: ${parsed.data.topics.map((t) => `${t.name}(in="topics:in:${t.id}", out="topics:out:${t.id}")`).join(", ")}`,
        );
      }
    } else if (n.type === "types") {
      const parsed = safeParseAuthoritativeNodeData("types", n.data, typesNodeDataSchema);
      if (parsed.success && parsed.data.types?.length) {
        lines.push(
          `  types: ${parsed.data.types.slice(0, 20).map((t) => `${t.name}(out="type-out-${t.id}")`).join(", ")}`,
        );
      }
    }
  }
  if (webAppZoneLines.length > 0) {
    lines.push("WebApp Zones (source=webApp, target=webPage page-in):");
    lines.push(...webAppZoneLines);
  }
  if (endpoints.length > 0) {
    lines.push("Endpoints:");
    for (const ep of endpoints.slice(0, 30)) {
      lines.push(
        `- ${ep.id} on ${ep.nodeId}: ${ep.type} ${ep.name} (in="endpoint-in-${ep.id}", out="endpoint-out-${ep.id}")`,
      );
    }
  }
  if (events.length > 0) {
    lines.push("Events:");
    for (const ev of events.slice(0, 20)) {
      const handleHint =
        ev.variant === "consume"
          ? `in="consumedEvents-in-${ev.id}"`
          : `out="publishedEvents-out-${ev.id}"`;
      lines.push(`- ${ev.id} on ${ev.nodeId}: ${ev.name} (${ev.variant ?? ""}, ${handleHint})`);
    }
  }
  if (edges.length > 0) {
    lines.push("Existing Edges:");
    for (const e of edges.slice(0, 40)) {
      lines.push(
        `- ${e.id}: ${e.source} (${e.sourceHandle || "?"}) -> ${e.target} (${e.targetHandle || "?"})`,
      );
    }
  }
  return lines.join("\n");
}
