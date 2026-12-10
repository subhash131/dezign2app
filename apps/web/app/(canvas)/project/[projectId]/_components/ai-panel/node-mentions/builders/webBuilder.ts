import type { BackendNode, SimulationTestCase } from "@/types/canvas";
import type { GlobalStoreDefinition } from "@workspace/canvas/types";
import type { MentionPartItem } from "../types";
import {
  buildEnvVarsPart,
  buildNumberedStepParts,
  buildSchemaFieldParts,
  buildSimulationTestCasesPart,
  formatCount,
  makePart,
} from "../helpers";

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
): MentionPartItem[] {
  const data = node.data;
  const sections = data.sections ?? [];

  const sectionItems: MentionPartItem[] = sections.map((sec, idx) => {
    const secChildren: MentionPartItem[] = [];
    const states = sec.stateObjects ?? [];
    const actions = sec.actions ?? [];
    const components = sec.componentBindings ?? [];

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
                children: buildNumberedStepParts(`${act.id}-st`, actSteps),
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
  const rtcConnections = data.realtimeConnections ?? [];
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
          ...buildNumberedStepParts(`${ev.id}-st`, ev.actionSteps ?? []),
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
    makePart(`${node.id}-realtime`, "Realtime Connections", "section", {
      detail: rtcConnections.length > 0 ? `${rtcConnections.length}` : "empty",
      children: rtcConnections.map((rc, idx) =>
        makePart(
          rc.id || `${node.id}-rtc-${idx}`,
          rc.eventName || rc.room || `${rc.protocol} ${idx + 1}`,
          "realtime",
          { detail: rc.protocol },
        ),
      ),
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

export function buildHookChildren(node: BackendNode): MentionPartItem[] {
  const data = node.data;
  return [
    makePart(`${node.id}-in`, "Input Params", "section", {
      detail: data.inputParams?.length ? `${data.inputParams.length}` : "empty",
      children: buildSchemaFieldParts(`${node.id}-hin`, data.inputParams),
    }),
    makePart(`${node.id}-logic`, "Logic", "config", {
      detail: data.hookType ?? "custom",
    }),
    makePart(`${node.id}-out`, "Return Schema", "section", {
      detail: data.returnSchema?.length
        ? `${data.returnSchema.length}`
        : "empty",
      children: buildSchemaFieldParts(`${node.id}-hout`, data.returnSchema),
    }),
  ];
}
