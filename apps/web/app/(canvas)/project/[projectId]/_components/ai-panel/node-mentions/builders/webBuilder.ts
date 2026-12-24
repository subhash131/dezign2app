import type { EndpointWithNode, EventWithNode } from "@/lib/stores/backendCanvasStore";
import type { BackendEdge, BackendNode, SimulationTestCase } from "@/types/canvas";
import type { GlobalStoreDefinition, HookItem } from "@workspace/canvas/types";
import type { MentionPartItem } from "../types";
import {
  buildEnvVarsPart,
  buildNumberedStepParts,
  buildSchemaFieldParts,
  buildSimulationTestCasesPart,
  buildWebSocketListenerSubParts,
  formatCount,
  makePart,
} from "../helpers";
import { derivePageRealtimeConnections } from "../../../config-sidebar/web-page-realtime-config/useAllPageRealtimeConnections";

function buildHookItemPart(
  prefixId: string,
  hook: HookItem,
  extraMeta?: Record<string, string>,
  detailSuffix?: string,
): MentionPartItem {
  const children: MentionPartItem[] = [];
  if (hook.inputParams?.length) {
    children.push(
      makePart(`${prefixId}-in`, "Input Params", "section", {
        detail: `${hook.inputParams.length}`,
        children: buildSchemaFieldParts(`${prefixId}-hin`, hook.inputParams),
      }),
    );
  }
  if (hook.returnSchema?.length) {
    children.push(
      makePart(`${prefixId}-out`, "Return Schema", "section", {
        detail: `${hook.returnSchema.length}`,
        children: buildSchemaFieldParts(`${prefixId}-hout`, hook.returnSchema),
      }),
    );
  }
  if (hook.actions?.length) {
    children.push(
      makePart(`${prefixId}-actions`, "Reducer Actions", "section", {
        detail: formatCount(hook.actions.length, "action"),
        children: hook.actions.map((a, idx) =>
          makePart(a.id || `${prefixId}-act-${idx}`, a.name, "action", {
            detail: a.payloadType,
          }),
        ),
      }),
    );
  }
  if (hook.actionSteps?.length) {
    children.push(
      makePart(`${prefixId}-steps`, "Action Steps", "section", {
        detail: formatCount(hook.actionSteps.length, "step"),
        children: buildNumberedStepParts(`${prefixId}-st`, hook.actionSteps, {
          kind: "action_step",
          meta: { hookId: hook.id, ...(extraMeta ?? {}) },
        }),
      }),
    );
  }
  if (hook.hasCleanup && hook.cleanupSteps?.length) {
    children.push(
      makePart(`${prefixId}-cleanup`, "Cleanup Steps", "section", {
        detail: formatCount(hook.cleanupSteps.length, "step"),
        children: buildNumberedStepParts(`${prefixId}-cl`, hook.cleanupSteps, {
          kind: "action_step",
          meta: { hookId: hook.id, ...(extraMeta ?? {}) },
        }),
      }),
    );
  }

  const detail = [hook.hookType, detailSuffix].filter(Boolean).join(" · ");
  return makePart(prefixId, hook.name || hook.hookType, "hook", {
    detail: detail || undefined,
    meta: {
      hookId: hook.id,
      ...(extraMeta ?? {}),
    },
    ...(children.length > 0 ? { children } : {}),
  });
}

function buildStoreChildrenParts(
  storeId: string,
  store: Pick<
    GlobalStoreDefinition,
    "fields" | "actions" | "customTypes" | "testCases"
  >,
): MentionPartItem[] {
  const parts: MentionPartItem[] = [
    makePart(`${storeId}-fields`, "Fields", "section", {
      detail: store.fields?.length
        ? formatCount(store.fields.length, "field")
        : "empty",
      children: (store.fields ?? []).map((f, fIdx) =>
        makePart(f.id || `${storeId}-f-${fIdx}`, f.name, "field", {
          detail: `${f.type}${f.isArray ? "[]" : ""}`,
        }),
      ),
    }),
    makePart(`${storeId}-actions`, "Actions", "section", {
      detail: store.actions?.length
        ? formatCount(store.actions.length, "action")
        : "empty",
      children: (store.actions ?? []).map((a, aIdx) =>
        makePart(a.id || `${storeId}-a-${aIdx}`, a.name, "action", {
          detail: a.actionType,
        }),
      ),
    }),
  ];

  if (store.customTypes?.length) {
    parts.push(
      makePart(`${storeId}-types`, "Custom Types", "section", {
        detail: `${store.customTypes.length}`,
        children: store.customTypes.map((ct, idx) =>
          makePart(ct.id || `${storeId}-ct-${idx}`, ct.name, "type", {
            detail: ct.kind,
          }),
        ),
      }),
    );
  }

  if (store.testCases?.length) {
    parts.push(
      makePart(`${storeId}-test-cases`, "Test Cases", "section", {
        detail: formatCount(store.testCases.length, "case"),
        children: store.testCases.map((tc, idx) =>
          makePart(tc.id || `${storeId}-tc-${idx}`, tc.name, "test_case", {
            detail: tc.manipulatorName,
            meta: { testCaseId: tc.id },
          }),
        ),
      }),
    );
  }

  return parts;
}

export function buildWebPageChildren(
  node: BackendNode,
  testCases: SimulationTestCase[] = [],
  allNodes: BackendNode[] = [],
  endpoints: EndpointWithNode[] = [],
  events: EventWithNode[] = [],
  edges: BackendEdge[] = [],
): MentionPartItem[] {
  const data = node.data;
  const sections = data.sections ?? [];

  const sectionItems: MentionPartItem[] = sections.map((sec, idx) => {
    const secChildren: MentionPartItem[] = [];
    const states = sec.stateObjects ?? [];
    const actions = sec.actions ?? [];
    const components = sec.componentBindings ?? [];
    const secLocalHooks: HookItem[] = Array.isArray(sec.localHooks)
      ? sec.localHooks
      : [];
    const secHookRefs = Array.isArray(sec.hookRefs) ? sec.hookRefs : [];

    secChildren.push(
      makePart(`${sec.id}-state`, "State", "section", {
        detail: states.length > 0 ? `${states.length} vars` : "empty",
        meta: { sectionId: sec.id },
        children: states.map((st, sIdx) =>
          makePart(
            st.id || `${sec.id}-st-${sIdx}`,
            st.name || `state_${sIdx + 1}`,
            "state",
            {
              detail: `${st.type}${st.isArray ? "[]" : ""}`,
              meta: { sectionId: sec.id, stateId: st.id },
              children: st.itemEvents?.length
                ? st.itemEvents.map((ie, ieIdx) =>
                    makePart(
                      ie.id || `${st.id}-ie-${ieIdx}`,
                      ie.name || `itemEvent_${ieIdx + 1}`,
                      "action",
                      { detail: ie.event ?? "click" },
                    ),
                  )
                : undefined,
            },
          ),
        ),
      }),
    );

    secChildren.push(
      makePart(`${sec.id}-actions`, "Actions", "section", {
        detail: actions.length > 0 ? `${actions.length} actions` : "empty",
        meta: { sectionId: sec.id },
        children: actions.map((act, aIdx) => {
          const actSteps = act.actionSteps ?? [];
          const actChildren: MentionPartItem[] = [];
          if (actSteps.length > 0) {
            actChildren.push(
              makePart(`${act.id}-steps`, "Action Steps", "section", {
                detail: `${actSteps.length} steps`,
                meta: { sectionId: sec.id, actionId: act.id },
                children: buildNumberedStepParts(`${act.id}-st`, actSteps, {
                  kind: "action_step",
                  meta: { sectionId: sec.id, actionId: act.id },
                }),
              }),
            );
          }
          if (act.requestBody?.fields?.length) {
            actChildren.push(
              makePart(`${act.id}-req`, "Request Body", "section", {
                children: buildSchemaFieldParts(
                  `${act.id}-rb`,
                  act.requestBody.fields,
                ),
              }),
            );
          }
          const actStoreCases = testCases.filter(
            (tc) => tc.targetEventId === act.id,
          );
          const actTestCasesPart = buildSimulationTestCasesPart({
            prefixId: act.id,
            cases: [...actStoreCases, ...(act.testCases ?? [])],
            meta: { sectionId: sec.id, actionId: act.id },
          });
          if (actTestCasesPart) {
            actChildren.push(actTestCasesPart);
          }
          return makePart(
            act.id || `${sec.id}-act-${aIdx}`,
            act.name || `action_${aIdx + 1}`,
            "action",
            {
              detail: act.event ?? act.eventType ?? "event",
              meta: { sectionId: sec.id, actionId: act.id },
              children: actChildren,
            },
          );
        }),
      }),
    );

    const secHookParts: MentionPartItem[] = [
      ...secLocalHooks.map((lh, hIdx) =>
        buildHookItemPart(
          lh.id || `${sec.id}-lh-${hIdx}`,
          lh,
          {
            sectionId: sec.id,
            hookNodeId: `local:section:${sec.id}`,
          },
          "local",
        ),
      ),
      ...secHookRefs.map((ref, rIdx) => {
        const refHookNode = allNodes.find(
          (n) => n.id === ref.hookNodeId && n.type === "hook",
        );
        const refHookItems: HookItem[] = Array.isArray(
          refHookNode?.data?.reactHooks,
        )
          ? refHookNode.data.reactHooks
          : [];
        const matchedHook = refHookItems.find((h) => h.id === ref.hookId);
        const scopeLabel = ref.hookScope || refHookNode?.data?.scope || "shared";
        const refPrefix = `${sec.id}-href-${ref.hookId || rIdx}`;
        if (matchedHook) {
          return buildHookItemPart(
            refPrefix,
            matchedHook,
            {
              sectionId: sec.id,
              hookNodeId: ref.hookNodeId,
            },
            scopeLabel,
          );
        }
        return makePart(
          refPrefix,
          ref.hookName || ref.hookId || `hook_${rIdx + 1}`,
          "hook",
          {
            detail: [ref.hookType, scopeLabel].filter(Boolean).join(" · "),
            meta: {
              sectionId: sec.id,
              hookNodeId: ref.hookNodeId,
              hookId: ref.hookId,
            },
          },
        );
      }),
    ];

    secChildren.push(
      makePart(`${sec.id}-hooks`, "Hooks", "section", {
        detail:
          secHookParts.length > 0
            ? formatCount(secHookParts.length, "hook")
            : "empty",
        meta: { sectionId: sec.id },
        children: secHookParts,
      }),
    );

    if (components.length > 0) {
      secChildren.push(
        makePart(`${sec.id}-components`, "Components", "section", {
          detail: `${components.length}`,
          meta: { sectionId: sec.id },
          children: components.map((comp, cIdx) =>
            makePart(
              comp.id || `${sec.id}-comp-${cIdx}`,
              comp.name || comp.componentType,
              "component",
              {
                detail: comp.componentType,
                meta: { sectionId: sec.id, componentId: comp.id },
                children: (comp.elements ?? []).map((el, eIdx) =>
                  makePart(
                    el.id || `${comp.id}-el-${eIdx}`,
                    el.name || el.elementType,
                    "element",
                    { detail: el.elementType },
                  ),
                ),
              },
            ),
          ),
        }),
      );
    }

    secChildren.push(
      makePart(`${sec.id}-config`, "UI Prompt & Config", "config", {
        detail: `${sec.renderMode ?? "client"} · ${sec.loadStrategy ?? "eager"}`,
        meta: { sectionId: sec.id },
      }),
    );

    return makePart(
      sec.id || `${node.id}-sec-${idx}`,
      sec.name || `Section ${idx + 1}`,
      "section",
      {
        detail: `${states.length} state · ${actions.length} actions`,
        meta: { sectionId: sec.id },
        children: secChildren,
      },
    );
  });

  const pageEvents = data.events ?? [];
  const pageLocalHooks: HookItem[] = Array.isArray(data.localHooks)
    ? data.localHooks
    : [];
  const wsListeners = data.websocketListeners ?? [];
  const storedRtcConnections = data.realtimeConnections ?? [];
  const derivedRtcConnections = derivePageRealtimeConnections({
    nodeId: node.id,
    nodes: allNodes,
    edges,
    events,
    endpoints,
    dedupeEmbeddedServiceItems: true,
  });
  const storedRtcMap = new Map(storedRtcConnections.map((c) => [c.id, c]));
  const derivedRtcIds = new Set(derivedRtcConnections.map((d) => d.id));
  const rtcConnections = [
    ...derivedRtcConnections.map((d) => {
      const match = storedRtcMap.get(d.id);
      return {
        ...d,
        actionSteps: match?.actionSteps ?? d.actionSteps,
      };
    }),
    ...storedRtcConnections.filter((c) => !derivedRtcIds.has(c.id)),
  ];
  const pageStores = data.pageStores ?? [];

  const parts: MentionPartItem[] = [
    makePart(`${node.id}-sections`, "Sections", "section", {
      detail:
        sectionItems.length > 0 ? `${sectionItems.length} sections` : "empty",
      children: sectionItems,
    }),
    makePart(`${node.id}-events`, "Events", "section", {
      detail: pageEvents.length > 0 ? formatCount(pageEvents.length, "event") : "empty",
      children: pageEvents.map((ev, idx) => {
        const evChildren: MentionPartItem[] = [
          ...buildNumberedStepParts(`${ev.id}-st`, ev.actionSteps ?? [], {
            kind: "action_step",
            meta: { eventId: ev.id },
          }),
        ];
        const evStoreCases = testCases.filter(
          (tc) => tc.targetEventId === ev.id,
        );
        const evTestCasesPart = buildSimulationTestCasesPart({
          prefixId: ev.id || `${node.id}-ev-${idx}`,
          cases: [...evStoreCases, ...(ev.testCases ?? [])],
          meta: { eventId: ev.id },
        });
        if (evTestCasesPart) {
          evChildren.push(evTestCasesPart);
        }
        return makePart(
          ev.id || `${node.id}-ev-${idx}`,
          ev.name || `event_${idx + 1}`,
          "event",
          {
            detail: ev.event ?? "lifecycle",
            children: evChildren,
          },
        );
      }),
    }),
    makePart(`${node.id}-hooks`, "Hooks", "section", {
      detail:
        pageLocalHooks.length > 0
          ? formatCount(pageLocalHooks.length, "hook")
          : "empty",
      children: pageLocalHooks.map((h, hIdx) =>
        buildHookItemPart(
          h.id || `${node.id}-lh-${hIdx}`,
          h,
          { hookNodeId: `local:page:${node.id}` },
          "local",
        ),
      ),
    }),
    makePart(`${node.id}-websockets`, "WebSockets", "section", {
      detail:
        wsListeners.length > 0
          ? data.websocketEnabled === false
            ? `${formatCount(wsListeners.length, "listener")} · paused`
            : formatCount(wsListeners.length, "listener")
          : data.websocketEnabled
            ? "enabled · empty"
            : "empty",
      children: wsListeners.map((item, idx) => {
        const wsNode = item.websocketNodeId
          ? allNodes.find(
              (n) => n.id === item.websocketNodeId && n.type === "websocket",
            )
          : undefined;
        const clientListener =
          wsNode && item.websocketListenerId
            ? (wsNode.data?.clientListeners ?? []).find(
                (l) => l.id === item.websocketListenerId,
              )
            : undefined;
        const displayName =
          clientListener?.name ||
          clientListener?.eventName ||
          item.eventName ||
          `listener_${idx + 1}`;
        const prefix = item.id || `${node.id}-ws-${idx}`;
        return makePart(prefix, displayName, "ws_client_listener", {
          detail: wsNode
            ? `WS · ← ${wsNode.data?.label || "WebSocket"}`
            : "WS · unmapped",
          meta: {
            wsMappingId: item.id,
            ...(item.websocketNodeId
              ? { websocketNodeId: item.websocketNodeId }
              : {}),
            ...(item.websocketListenerId
              ? { websocketListenerId: item.websocketListenerId }
              : {}),
          },
          children: buildWebSocketListenerSubParts(prefix, clientListener),
        });
      }),
    }),
    makePart(`${node.id}-realtime`, "Realtime Connections", "section", {
      detail: rtcConnections.length > 0 ? `${rtcConnections.length}` : "empty",
      children: rtcConnections.map((rc, idx) => {
        const prefix = rc.id || `${node.id}-rtc-${idx}`;
        const rcChildren: MentionPartItem[] = [];
        if (rc.actionSteps?.length) {
          rcChildren.push(
            makePart(`${prefix}-steps`, "Action Steps", "section", {
              detail: formatCount(rc.actionSteps.length, "step"),
              children: buildNumberedStepParts(`${prefix}-st`, rc.actionSteps),
            }),
          );
        }
        return makePart(
          prefix,
          rc.eventName || rc.room || `${rc.protocol} ${idx + 1}`,
          "realtime",
          {
            detail: rc.sourceServiceLabel
              ? `${rc.protocol} · ← ${rc.sourceServiceLabel}`
              : rc.protocol,
            children: rcChildren,
          },
        );
      }),
    }),
    makePart(`${node.id}-page-stores`, "Page Stores", "section", {
      detail: pageStores.length > 0 ? `${pageStores.length}` : "empty",
      children: pageStores.map((st, idx) =>
        makePart(
          st.id || `${node.id}-ps-${idx}`,
          st.name || `Store ${idx + 1}`,
          "store",
          {
            detail: `${st.fields?.length ?? 0} fields`,
            children: buildStoreChildrenParts(
              st.id || `${node.id}-ps-${idx}`,
              st,
            ),
          },
        ),
      ),
    }),
    makePart(`${node.id}-route-access`, "Route & Access", "config", {
      detail: `${data.route || data.label || "/"} · ${data.accessType ?? (data.zoneId ? `zone:${data.zoneId}` : "public")}`,
    }),
  ];

  const paramChildren: MentionPartItem[] = [];
  if (data.pathParams?.length) {
    paramChildren.push(
      makePart(`${node.id}-path-params`, "Path Params", "section", {
        children: buildSchemaFieldParts(`${node.id}-pp`, data.pathParams),
      }),
    );
  }
  if (data.queryParams?.length) {
    paramChildren.push(
      makePart(`${node.id}-query-params`, "Query Params", "section", {
        children: buildSchemaFieldParts(`${node.id}-qp`, data.queryParams),
      }),
    );
  }
  if (data.headers?.length) {
    paramChildren.push(
      makePart(`${node.id}-headers`, "Headers", "section", {
        children: buildSchemaFieldParts(`${node.id}-hd`, data.headers),
      }),
    );
  }
  if (paramChildren.length > 0) {
    parts.push(
      makePart(`${node.id}-params`, "Params & Request", "section", {
        detail: `${paramChildren.length} groups`,
        children: paramChildren,
      }),
    );
  }

  if (data.unmountCleanup?.enabled) {
    parts.push(
      makePart(`${node.id}-unmount`, "Unmount Cleanup", "config", {
        detail: "enabled",
      }),
    );
  }

  return parts;
}

export function buildWebAppChildren(node: BackendNode): MentionPartItem[] {
  const data = node.data;
  const zones = data.zones ?? [];
  const stores = data.globalStores ?? [];
  const routes = data.routes ?? [];

  const parts: MentionPartItem[] = [
    makePart(`${node.id}-zones`, "Zones", "section", {
      detail: zones.length > 0 ? `${zones.length} zones` : "empty",
      children: zones.map((z, idx) =>
        makePart(
          z.id || `${node.id}-z-${idx}`,
          z.name || z.id || `Zone ${idx + 1}`,
          "zone",
          {
            detail: `${z.accessType}${z.protectionMode ? ` · ${z.protectionMode}` : ""}`,
            meta: { zoneId: z.id },
            children: [
              makePart(`${z.id}-rule`, "Access Rule", "config"),
              ...(z.protectionMode === "server-guard" || z.serverGuard
                ? [makePart(`${z.id}-guard`, "Server Guard", "config")]
                : []),
              ...(z.hasLayout
                ? [makePart(`${z.id}-layout`, "Layout", "config")]
                : []),
            ],
          },
        ),
      ),
    }),
    makePart(`${node.id}-global-stores`, "Global Stores", "section", {
      detail: stores.length > 0 ? `${stores.length} stores` : "empty",
      children: stores.map((st, idx) =>
        makePart(
          st.id || `${node.id}-gs-${idx}`,
          st.name || `Store ${idx + 1}`,
          "store",
          {
            detail: `${st.fields?.length ?? 0} fields · ${st.actions?.length ?? 0} actions`,
            children: buildStoreChildrenParts(
              st.id || `${node.id}-gs-${idx}`,
              st,
            ),
          },
        ),
      ),
    }),
    makePart(`${node.id}-auth-config`, "Auth Config", "config", {
      detail: data.authMode ?? "none",
    }),
    buildEnvVarsPart(node.id, data.envVars),
  ];

  if (routes.length > 0) {
    parts.push(
      makePart(`${node.id}-routes`, "Routes", "section", {
        detail: `${routes.length}`,
        children: routes.map((r, idx) =>
          makePart(r.id || `${node.id}-rt-${idx}`, r.name || r.path, "route", {
            detail: r.path,
          }),
        ),
      }),
    );
  }

  return parts;
}

export function buildStateStoreChildren(node: BackendNode): MentionPartItem[] {
  const data = node.data;
  return [
    ...buildStoreChildrenParts(node.id, {
      fields: data.fields ?? [],
      actions: data.actions,
      customTypes: data.customTypes,
      testCases: data.testCases,
    }),
    makePart(`${node.id}-config`, "Config", "config", {
      detail: `${data.scope ?? "global"} · ${data.storage ?? "memory"}`,
    }),
  ];
}

export function buildBrowserStorageChildren(node: BackendNode): MentionPartItem[] {
  const data = node.data;
  return [
    makePart(`${node.id}-keys`, "Keys", "section", {
      detail: data.keys?.length ? `${data.keys.length} keys` : "empty",
      children: (data.keys ?? []).map((k, idx) =>
        makePart(k.id || `${node.id}-k-${idx}`, k.name, "key", {
          detail: k.type,
        }),
      ),
    }),
    makePart(`${node.id}-config`, "Config", "config", {
      detail: data.storageEngine ?? "localStorage",
    }),
  ];
}

export function buildTypesChildren(node: BackendNode): MentionPartItem[] {
  const data = node.data;
  return [
    makePart(`${node.id}-types`, "Types", "section", {
      detail: data.types?.length ? `${data.types.length} types` : "empty",
      children: (data.types ?? []).map((t, idx) => {
        const typeChildren: MentionPartItem[] = [];
        if (t.fields?.length) {
          typeChildren.push(
            makePart(`${t.id}-fields`, "Fields", "section", {
              detail: `${t.fields.length}`,
              children: t.fields.map((f, fIdx) =>
                makePart(f.id || `${t.id}-f-${fIdx}`, f.name, "field", {
                  detail: `${f.type}${f.isArray ? "[]" : ""}`,
                }),
              ),
            }),
          );
        }
        if (t.enumValues?.length) {
          typeChildren.push(
            makePart(`${t.id}-enum`, "Enum Values", "section", {
              detail: `${t.enumValues.length}`,
              children: t.enumValues.map((val, vIdx) =>
                makePart(`${t.id}-ev-${vIdx}`, val, "enum_value"),
              ),
            }),
          );
        }
        return makePart(t.id || `${node.id}-t-${idx}`, t.name, "type", {
          detail: t.kind,
          children: typeChildren,
        });
      }),
    }),
    makePart(`${node.id}-raw`, "Raw TypeScript", "config", {
      detail: data.definitionMode ?? "visual",
    }),
  ];
}

export function buildTransformerChildren(node: BackendNode): MentionPartItem[] {
  const data = node.data;
  const customDependencies = data.customDependencies ?? [];
  const packageImports = data.packageImports ?? [];
  return [
    makePart(`${node.id}-in`, "Input Schema", "section", {
      detail: data.inputSchema?.length ? `${data.inputSchema.length}` : "empty",
      children: buildSchemaFieldParts(`${node.id}-in`, data.inputSchema),
    }),
    makePart(`${node.id}-logic`, "Logic", "config", {
      detail: data.logicMode ?? "natural_language",
    }),
    makePart(`${node.id}-out`, "Return Schema", "section", {
      detail: data.returnSchema?.length
        ? `${data.returnSchema.length}`
        : "empty",
      children: buildSchemaFieldParts(`${node.id}-out`, data.returnSchema),
    }),
    makePart(`${node.id}-packages`, "Packages", "section", {
      detail: customDependencies.length ? `${customDependencies.length}` : "empty",
      children: customDependencies.map((dep, idx) =>
        makePart(`${node.id}-pkg-${idx}`, dep.name, "dependency", {
          detail: dep.version || "latest",
        }),
      ),
    }),
    ...(packageImports.length
      ? [
          makePart(`${node.id}-pkg-imports`, "Package Imports", "section", {
            detail: `${packageImports.length}`,
            children: packageImports.map((imp, idx) => {
              const symbols = [
                ...(imp.defaultImport ? [imp.defaultImport] : []),
                ...(imp.namedImports ?? []),
                ...(imp.namespaceImport ? [`* as ${imp.namespaceImport}`] : []),
              ].join(", ");
              return makePart(
                imp.id || `${node.id}-pkgimp-${idx}`,
                imp.packageName,
                "dependency",
                { detail: symbols || undefined },
              );
            }),
          }),
        ]
      : []),
    ...(data.transformerTestCases?.length
      ? [
          makePart(`${node.id}-tests`, "Test Cases", "section", {
            detail: `${data.transformerTestCases.length}`,
            children: data.transformerTestCases.map((tc, idx) =>
              makePart(tc.id || `${node.id}-tc-${idx}`, tc.label, "test"),
            ),
          }),
        ]
      : []),
  ];
}

export function buildHookChildren(
  node: BackendNode,
  allNodes: BackendNode[] = [],
): MentionPartItem[] {
  const data = node.data;
  const scope = data.scope === "app" ? "app" : "zone";
  const resolvedZoneName =
    scope === "zone"
      ? allNodes
          .find((n) => n.id === data.targetWebAppId && n.type === "webApp")
          ?.data?.zones?.find((z) => z.id === data.zoneId)?.name ?? data.zoneId
      : undefined;
  const hooks: HookItem[] = Array.isArray(data.reactHooks)
    ? data.reactHooks
    : [];
  return [
    makePart(`${node.id}-hooks`, "Hooks", "section", {
      detail:
        hooks.length > 0 ? formatCount(hooks.length, "hook") : "empty",
      children: hooks.map((h, idx) =>
        buildHookItemPart(
          h.id || `${node.id}-hook-${idx}`,
          h,
          { hookNodeId: node.id },
          h.shareMode,
        ),
      ),
    }),
    makePart(`${node.id}-scope`, "Scope", "config", {
      detail:
        scope === "app"
          ? "app"
          : resolvedZoneName
            ? `zone (${resolvedZoneName})`
            : "zone",
    }),
  ];
}
