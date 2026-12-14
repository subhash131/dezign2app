import type { BackendNode, SimulationTestCase } from "@/types/canvas";
import type { MentionPartItem } from "../types";
import {
  buildEnvVarsPart,
  buildNumberedStepParts,
  buildSchemaFieldParts,
  buildSimulationTestCasesPart,
  getNodeTypeDisplayLabel,
  getPrimaryNodeLabel,
  makePart,
} from "../helpers";

export function buildAuthChildren(node: BackendNode): MentionPartItem[] {
  const data = node.data;
  const providers: MentionPartItem[] = [];
  if (data.providers?.emailPassword?.enabled) {
    providers.push(
      makePart(`${node.id}-prov-ep`, "Email & Password", "provider"),
    );
  }
  if (data.providers?.magicLink) {
    providers.push(makePart(`${node.id}-prov-ml`, "Magic Link", "provider"));
  }
  if (data.providers?.passkey) {
    providers.push(makePart(`${node.id}-prov-pk`, "Passkey", "provider"));
  }
  for (const oauth of data.providers?.oauth ?? []) {
    providers.push(
      makePart(`${node.id}-oauth-${oauth.provider}`, oauth.provider, "provider", {
        detail: "OAuth",
      }),
    );
  }

  return [
    makePart(`${node.id}-providers`, "Providers", "section", {
      detail: providers.length > 0 ? `${providers.length} enabled` : "configure",
      children: providers,
    }),
    makePart(`${node.id}-session`, "Session & JWT", "config", {
      detail: data.serviceAuthStrategy ?? "auto",
    }),
    makePart(`${node.id}-rbac`, "RBAC", "section", {
      detail: data.rbac?.roles?.length
        ? `${data.rbac.roles.length} roles`
        : "roles",
      children: (data.rbac?.roles ?? []).map((roleName, idx) =>
        makePart(`${node.id}-role-${idx}`, roleName, "role"),
      ),
    }),
    makePart(`${node.id}-org`, "Organization", "config", {
      detail: data.organization?.enabled ? "enabled" : "disabled",
    }),
    makePart(`${node.id}-redirects`, "Redirects & Security", "config"),
    makePart(`${node.id}-hooks`, "Hooks", "section", {
      detail: data.hooks?.length ? `${data.hooks.length} hooks` : "empty",
      children: (data.hooks ?? []).map((h, idx) =>
        makePart(
          `${node.id}-hk-${idx}`,
          h.event || h.model || `hook_${idx + 1}`,
          "hook",
          { detail: h.phase },
        ),
      ),
    }),
    makePart(`${node.id}-plugins`, "Plugins", "section", {
      children: [
        makePart(`${node.id}-plug-pay`, "Payments Plugin", "config", {
          detail: data.paymentsPlugin
            ? data.paymentsPlugin.provider
            : "unconfigured",
        }),
        makePart(`${node.id}-plug-email`, "Email Plugin", "config", {
          detail: data.emailPlugin ? data.emailPlugin.provider : "unconfigured",
        }),
      ],
    }),
    makePart(`${node.id}-tables`, "Table Mappings", "config"),
  ];
}

export function buildPaymentsChildren(node: BackendNode): MentionPartItem[] {
  const data = node.data;
  return [
    makePart(`${node.id}-plans`, "Plans", "section", {
      detail: data.plans?.length ? `${data.plans.length} plans` : "empty",
      children: (data.plans ?? []).map((p, idx) =>
        makePart(p.id || `${node.id}-pl-${idx}`, p.name || `Plan ${idx + 1}`, "plan", {
          detail: `${p.price} · ${p.interval}`,
        }),
      ),
    }),
    makePart(`${node.id}-discounts`, "Discounts", "section", {
      detail: data.discounts?.length ? `${data.discounts.length}` : "empty",
      children: (data.discounts ?? []).map((d, idx) =>
        makePart(
          d.id || `${node.id}-disc-${idx}`,
          d.code || d.name,
          "discount",
          { detail: d.type },
        ),
      ),
    }),
    makePart(`${node.id}-webhooks`, "Webhook Handlers", "section", {
      detail: data.webhookHandlers?.length
        ? `${data.webhookHandlers.length}`
        : "empty",
      children: (data.webhookHandlers ?? []).map((wh, idx) =>
        makePart(
          wh.id || `${node.id}-wh-${idx}`,
          wh.name || wh.events.join(", ") || `Handler ${idx + 1}`,
          "webhook",
          {
            children: buildNumberedStepParts(
              `${wh.id}-st`,
              wh.pipelineSteps ?? [],
            ),
          },
        ),
      ),
    }),
    makePart(`${node.id}-caps`, "Capabilities", "config"),
    ...(data.meters?.length
      ? [
          makePart(`${node.id}-meters`, "Meters", "section", {
            detail: `${data.meters.length}`,
            children: data.meters.map((m, idx) =>
              makePart(m.id || `${node.id}-m-${idx}`, m.name, "meter", {
                detail: m.eventName,
              }),
            ),
          }),
        ]
      : []),
  ];
}

export function buildEmailChildren(node: BackendNode): MentionPartItem[] {
  const data = node.data;
  return [
    makePart(`${node.id}-templates`, "Templates", "section", {
      detail: data.templates?.length ? `${data.templates.length}` : "empty",
      children: (data.templates ?? []).map((t, idx) =>
        makePart(
          t.id || `${node.id}-tpl-${idx}`,
          t.name || `Template ${idx + 1}`,
          "template",
          {
            detail: t.subject,
            children: (t.variables ?? []).map((v, vIdx) =>
              makePart(`${t.id}-v-${vIdx}`, v.name, "variable", {
                detail: v.type,
              }),
            ),
          },
        ),
      ),
    }),
    makePart(`${node.id}-webhooks`, "Webhook Handlers", "section", {
      detail: data.webhookHandlers?.length
        ? `${data.webhookHandlers.length}`
        : "empty",
      children: (data.webhookHandlers ?? []).map((wh, idx) =>
        makePart(
          wh.id || `${node.id}-ewh-${idx}`,
          wh.name || wh.events.join(", ") || `Handler ${idx + 1}`,
          "webhook",
        ),
      ),
    }),
    makePart(`${node.id}-flows`, "Auth Flows", "config"),
    makePart(`${node.id}-mailbox`, "Mailbox Config", "config"),
    makePart(`${node.id}-caps`, "Capabilities", "config"),
  ];
}

export function buildLangGraphChildren(
  node: BackendNode,
  allNodes: BackendNode[],
  testCases: SimulationTestCase[] = [],
): MentionPartItem[] {
  const data = node.data;
  const steps = data.graphSteps ?? [];
  const childStepNodes = allNodes.filter(
    (n) => n.type === "langgraph_step" && n.parentId === node.id,
  );
  const stepItems: MentionPartItem[] =
    steps.length > 0
      ? steps.map((st, idx) =>
          makePart(
            st.id || `${node.id}-gs-${idx}`,
            st.name || `Step ${idx + 1}`,
            "step",
            {
              detail: st.type,
              children: [
                makePart(`${st.id}-cfg`, "Step Config", "config", {
                  detail: st.type,
                }),
                ...(st.routerConfig?.branches?.length
                  ? [
                      makePart(
                        `${st.id}-branches`,
                        "Router Branches",
                        "section",
                        {
                          children: st.routerConfig.branches.map((b, bIdx) =>
                            makePart(
                              b.id || `${st.id}-b-${bIdx}`,
                              b.label || b.id,
                              "branch",
                            ),
                          ),
                        },
                      ),
                    ]
                  : []),
              ],
            },
          ),
        )
      : childStepNodes.map((sn) =>
          makePart(sn.id, getPrimaryNodeLabel(sn), "step", {
            detail: sn.data?.stepType ?? "step",
          }),
        );

  return [
    makePart(`${node.id}-input-ch`, "Input Channels", "section", {
      detail: data.inputChannels?.length ? `${data.inputChannels.length}` : "empty",
      children: (data.inputChannels ?? []).map((ch, idx) =>
        makePart(ch.id || `${node.id}-ic-${idx}`, ch.key, "channel", {
          detail: ch.type,
        }),
      ),
    }),
    makePart(`${node.id}-state-ch`, "State Channels", "section", {
      detail: data.stateChannels?.length ? `${data.stateChannels.length}` : "empty",
      children: (data.stateChannels ?? []).map((ch, idx) =>
        makePart(`${node.id}-sc-${idx}`, ch.key, "channel", {
          detail: `${ch.type} · ${ch.reducer}`,
        }),
      ),
    }),
    makePart(`${node.id}-steps`, "Steps", "section", {
      detail: stepItems.length > 0 ? `${stepItems.length} steps` : "empty",
      children: stepItems,
    }),
    makePart(`${node.id}-output-ch`, "Output Channels", "section", {
      detail: data.outputChannels?.length
        ? `${data.outputChannels.length}`
        : "empty",
      children: (data.outputChannels ?? []).map((ch, idx) =>
        makePart(ch.id || `${node.id}-oc-${idx}`, ch.name, "channel", {
          detail: ch.type,
        }),
      ),
    }),
    makePart(`${node.id}-tools`, "Tools", "section", {
      detail: data.tools?.length ? `${data.tools.length}` : "empty",
      children: (data.tools ?? []).map((t, idx) =>
        makePart(t.id || `${node.id}-tl-${idx}`, t.name, "tool"),
      ),
    }),
    makePart(`${node.id}-memory`, "Memory", "config"),
    makePart(`${node.id}-middleware`, "Middleware", "config"),
    ...((): MentionPartItem[] => {
      const graphCases = testCases.filter((tc) => tc.targetNodeId === node.id);
      const part = buildSimulationTestCasesPart({
        prefixId: node.id,
        cases: graphCases,
        includeWhenEmpty: true,
      });
      return part ? [part] : [];
    })(),
  ];
}

export function buildLangGraphStepChildren(node: BackendNode): MentionPartItem[] {
  const data = node.data;
  const stepPipeline =
    (data as { pipelineSteps?: Array<{ id?: string; type?: string }> })
      .pipelineSteps ?? [];
  return [
    makePart(`${node.id}-cfg`, "Step Type & Model", "config", {
      detail: data.stepType ?? "step",
    }),
    makePart(`${node.id}-pipeline`, "Pipeline Steps", "section", {
      detail: stepPipeline.length ? `${stepPipeline.length}` : "empty",
      children: buildNumberedStepParts(`${node.id}-ps`, stepPipeline),
    }),
    ...(data.routerConfig?.branches?.length
      ? [
          makePart(`${node.id}-branches`, "Router Branches", "section", {
            children: data.routerConfig.branches.map((b, idx) =>
              makePart(b.id || `${node.id}-br-${idx}`, b.label || b.id, "branch"),
            ),
          }),
        ]
      : []),
    makePart(`${node.id}-state-upd`, "State Updates", "config"),
  ];
}

export function buildMessagingChildren(node: BackendNode): MentionPartItem[] {
  const data = node.data;
  const resources = [
    ...(data.topics ?? []).map((t) => ({ id: t.id, name: t.name, kind: "topic" })),
    ...(data.streams ?? []).map((s) => ({ id: s.id, name: s.name, kind: "stream" })),
    ...(data.queues ?? []).map((q) => ({ id: q.id, name: q.name, kind: "queue" })),
    ...(data.channels ?? []).map((c) => ({ id: c.id, name: c.name, kind: "channel" })),
    ...(data.messages ?? []).map((m) => ({ id: m.id, name: m.name, kind: "message" })),
    ...(data.eventChannels ?? []).map((ec) => ({
      id: ec.id,
      name: ec.name,
      kind: "channel",
    })),
  ];
  const resourceTitle =
    node.type === "kafka"
      ? "Topics"
      : node.type === "sqs" || node.type === "queue"
        ? "Queues"
        : node.type === "redis-streams"
          ? "Streams"
          : "Channels";
  return [
    makePart(`${node.id}-resources`, resourceTitle, "section", {
      detail: resources.length > 0 ? `${resources.length}` : "empty",
      children: resources.map((r, idx) =>
        makePart(r.id || `${node.id}-res-${idx}`, r.name, r.kind),
      ),
    }),
    makePart(`${node.id}-broker-cfg`, "Broker Config", "config", {
      detail: data.delivery ?? data.implementation ?? node.type,
    }),
  ];
}

export function buildWebSocketChildren(node: BackendNode): MentionPartItem[] {
  const data = node.data;
  const engine = data.engine === "socket.io" ? "socket.io" : "ws";
  const serverPath =
    data.serverConfig?.path || (engine === "ws" ? "/ws" : "/socket.io");

  const clientEmitters = data.clientEmitters ?? [];
  const clientListeners = data.clientListeners ?? [];
  const emitters = data.emitters ?? [];
  const listeners = data.listeners ?? [];
  const rooms = data.rooms ?? [];

  const buildEmitterPart = (
    item: NonNullable<BackendNode["data"]["emitters"]>[number],
    idx: number,
    sectionKey: "clientEmitters" | "emitters",
    kind: string,
  ): MentionPartItem => {
    const label =
      item.name || item.eventName || `${sectionKey === "clientEmitters" ? "clientEmit" : "emit"}_${idx + 1}`;
    const payloadFields = item.payloadSchema?.fields ?? [];
    const ackFields = item.ackSchema?.fields ?? [];
    const children: MentionPartItem[] = [];
    if (payloadFields.length > 0) {
      children.push(
        makePart(`${item.id || `${node.id}-${sectionKey}-${idx}`}-payload`, "Payload", "section", {
          detail: `${payloadFields.length} fields`,
          children: buildSchemaFieldParts(`${item.id || idx}-pf`, payloadFields),
        }),
      );
    }
    if (ackFields.length > 0) {
      children.push(
        makePart(`${item.id || `${node.id}-${sectionKey}-${idx}`}-ack`, "Ack Schema", "section", {
          detail: `${ackFields.length} fields`,
          children: buildSchemaFieldParts(`${item.id || idx}-af`, ackFields),
        }),
      );
    }
    return makePart(
      item.id || `${node.id}-${sectionKey}-${idx}`,
      label,
      kind,
      {
        detail: item.action || "emit",
        meta: item.id ? { wsSection: sectionKey, wsItemId: item.id } : undefined,
        ...(children.length > 0 ? { children } : {}),
      },
    );
  };

  const buildListenerPart = (
    item: NonNullable<BackendNode["data"]["listeners"]>[number],
    idx: number,
    sectionKey: "clientListeners" | "listeners",
    kind: string,
  ): MentionPartItem => {
    const label =
      item.name || item.eventName || `${sectionKey === "clientListeners" ? "clientListen" : "listen"}_${idx + 1}`;
    const steps = item.pipelineSteps ?? [];
    const children: MentionPartItem[] = [];
    if (steps.length > 0) {
      children.push(
        makePart(`${item.id || `${node.id}-${sectionKey}-${idx}`}-steps`, "Pipeline Steps", "section", {
          detail: `${steps.length}`,
          children: buildNumberedStepParts(`${item.id || idx}-ps`, steps),
        }),
      );
    }
    return makePart(
      item.id || `${node.id}-${sectionKey}-${idx}`,
      label,
      kind,
      {
        detail: item.listenerMode || "on",
        meta: item.id ? { wsSection: sectionKey, wsItemId: item.id } : undefined,
        ...(children.length > 0 ? { children } : {}),
      },
    );
  };

  const parts: MentionPartItem[] = [
    makePart(`${node.id}-client-emitters`, "Client Emitters", "section", {
      detail: clientEmitters.length > 0 ? `${clientEmitters.length}` : "empty",
      children: clientEmitters.map((em, idx) =>
        buildEmitterPart(em, idx, "clientEmitters", "ws_client_emitter"),
      ),
    }),
    makePart(`${node.id}-client-consumers`, "Client Consumers", "section", {
      detail: clientListeners.length > 0 ? `${clientListeners.length}` : "empty",
      children: clientListeners.map((ls, idx) =>
        buildListenerPart(ls, idx, "clientListeners", "ws_client_listener"),
      ),
    }),
    makePart(`${node.id}-server-emitters`, "Server Emitters", "section", {
      detail: emitters.length > 0 ? `${emitters.length}` : "empty",
      children: emitters.map((em, idx) =>
        buildEmitterPart(em, idx, "emitters", "ws_server_emitter"),
      ),
    }),
    makePart(`${node.id}-server-consumers`, "Server Consumers", "section", {
      detail: listeners.length > 0 ? `${listeners.length}` : "empty",
      children: listeners.map((ls, idx) =>
        buildListenerPart(ls, idx, "listeners", "ws_server_listener"),
      ),
    }),
  ];

  if (rooms.length > 0) {
    parts.push(
      makePart(`${node.id}-rooms`, "Rooms", "section", {
        detail: `${rooms.length}`,
        children: rooms.map((rm, idx) =>
          makePart(
            typeof rm === "string" ? `${node.id}-rm-${idx}` : rm.id || `${node.id}-rm-${idx}`,
            typeof rm === "string" ? rm : rm.name || rm.id || `Room ${idx + 1}`,
            "ws_room",
          ),
        ),
      }),
    );
  }

  parts.push(
    makePart(`${node.id}-client-cfg`, "Client Config", "config", {
      detail: data.clientConfig?.enabled === false ? "disabled" : "enabled",
    }),
    makePart(`${node.id}-server-cfg`, "Server Config", "config", {
      detail: `${engine} · ${serverPath}`,
    }),
  );

  return parts;
}

export function buildExternalChildren(node: BackendNode): MentionPartItem[] {
  const data = node.data;
  return [
    makePart(`${node.id}-endpoint`, "Endpoint & URL", "config", {
      detail: `${data.method ?? "GET"} ${data.endpointPath ?? data.url ?? ""}`.trim(),
    }),
    makePart(`${node.id}-in-vars`, "Input Variables", "section", {
      detail: data.inputVariables?.length
        ? `${data.inputVariables.length}`
        : "empty",
      children: buildSchemaFieldParts(`${node.id}-iv`, data.inputVariables),
    }),
    makePart(`${node.id}-qparams`, "Query Params", "section", {
      detail: data.queryParams?.length ? `${data.queryParams.length}` : "empty",
      children: buildSchemaFieldParts(`${node.id}-eqp`, data.queryParams),
    }),
    makePart(`${node.id}-headers`, "Headers", "section", {
      detail: (data.headers ?? data.defaultHeaders)?.length
        ? `${(data.headers ?? data.defaultHeaders)?.length}`
        : "empty",
      children: buildSchemaFieldParts(
        `${node.id}-ehd`,
        data.headers ?? data.defaultHeaders,
      ),
    }),
    makePart(`${node.id}-body`, "Body", "config", {
      detail: data.bodyType ?? "json",
    }),
    makePart(`${node.id}-auth`, "Auth", "config", {
      detail: data.authType ?? "none",
    }),
    makePart(`${node.id}-response`, "Response Schema", "config"),
    buildEnvVarsPart(node.id, data.envVars, "empty"),
  ];
}

export function buildInfraOrMiscChildren(
  node: BackendNode,
  allNodes: BackendNode[],
): MentionPartItem[] {
  const data = node.data;

  switch (node.type) {
    case "api_gateway":
      return [
        makePart(`${node.id}-routes`, "Routes", "section", {
          detail: data.routes?.length ? `${data.routes.length}` : "empty",
          children: (data.routes ?? []).map((r, idx) => {
            const routeDetail =
              "method" in r && typeof r.method === "string"
                ? r.method
                : "path" in r && typeof r.path === "string"
                  ? r.path
                  : undefined;
            return makePart(r.id || `${node.id}-gr-${idx}`, r.name, "route", {
              detail: routeDetail,
            });
          }),
        }),
        makePart(`${node.id}-auth-rules`, "Auth Rules", "section", {
          detail: data.authRules?.length ? `${data.authRules.length}` : "empty",
          children: (data.authRules ?? []).map((ar, idx) =>
            makePart(ar.id || `${node.id}-ar-${idx}`, ar.name, "rule", {
              detail: ar.type,
            }),
          ),
        }),
      ];

    case "load_balancer":
      return [
        makePart(`${node.id}-targets`, "Target Groups", "section", {
          detail: data.targetGroups?.length
            ? `${data.targetGroups.length}`
            : "empty",
          children: (data.targetGroups ?? []).map((tg, idx) =>
            makePart(tg.id || `${node.id}-tg-${idx}`, tg.name, "target_group"),
          ),
        }),
        makePart(`${node.id}-cfg`, "Config", "config", {
          detail: data.algorithm ?? "round_robin",
        }),
      ];

    case "worker":
      return [
        makePart(`${node.id}-tasks`, "Tasks", "section", {
          detail: data.tasks?.length ? `${data.tasks.length}` : "empty",
          children: (data.tasks ?? []).map((t, idx) =>
            makePart(t.id || `${node.id}-tk-${idx}`, t.name, "task"),
          ),
        }),
        makePart(`${node.id}-cfg`, "Config", "config", {
          detail: data.concurrency
            ? `concurrency: ${data.concurrency}`
            : undefined,
        }),
      ];

    case "search_index":
      return [
        makePart(`${node.id}-sources`, "Search Sources", "section", {
          detail: data.searchSources?.length
            ? `${data.searchSources.length}`
            : "empty",
          children: (data.searchSources ?? []).map((ss, idx) =>
            makePart(
              ss.id || `${node.id}-ss-${idx}`,
              ss.dbTable || `Source ${idx + 1}`,
              "source",
            ),
          ),
        }),
        makePart(`${node.id}-cfg`, "Index Config", "config", {
          detail: data.analyzer,
        }),
      ];

    case "vector_db_ref":
      return [
        makePart(`${node.id}-collection`, "Collection Ref", "config", {
          detail: data.collectionRef ?? "unlinked",
        }),
        makePart(`${node.id}-embedding`, "Embedding Config", "config", {
          detail: data.embeddingModel ?? data.metric,
        }),
      ];

    case "identity_provider":
      return [
        makePart(`${node.id}-cfg`, "Provider Config", "config", {
          detail: data.provider,
        }),
        makePart(`${node.id}-caps`, "Capabilities", "config"),
        makePart(`${node.id}-outputs`, "Outputs", "config"),
      ];

    case "llm":
      return [
        makePart(`${node.id}-cfg`, "Model Config", "config", {
          detail: data.model,
        }),
        makePart(`${node.id}-prompts`, "Prompts", "section", {
          children: (data.prompts ?? []).map((p, idx) =>
            makePart(p.id || `${node.id}-pr-${idx}`, p.name, "prompt"),
          ),
        }),
        makePart(`${node.id}-tools`, "Tools", "section", {
          children: (data.tools ?? []).map((t, idx) =>
            makePart(t.id || `${node.id}-lt-${idx}`, t.name, "tool"),
          ),
        }),
      ];

    case "mcp_server":
      return [
        makePart(`${node.id}-resources`, "Resources", "section", {
          children: (data.resources ?? []).map((r, idx) =>
            makePart(r.id || `${node.id}-mr-${idx}`, r.name, "resource"),
          ),
        }),
        makePart(`${node.id}-conn`, "Connection", "config", {
          detail: data.connectionType,
        }),
      ];

    case "page_ref":
      return [
        makePart(`${node.id}-target`, "Target Page", "config", {
          detail:
            data.targetPageLabel ?? data.targetPageSlug ?? data.targetPageId,
        }),
      ];

    case "group":
    case "webAppGroup": {
      const childNodes = allNodes.filter(
        (n) => n.parentId === node.id || n.data?.groupId === node.id,
      );
      return [
        makePart(`${node.id}-children`, "Child Nodes", "section", {
          detail:
            childNodes.length > 0 ? `${childNodes.length} nodes` : "empty",
          children: childNodes.map((cn) =>
            makePart(cn.id, getPrimaryNodeLabel(cn), cn.type, {
              detail: getNodeTypeDisplayLabel(cn.type),
            }),
          ),
        }),
        makePart(`${node.id}-cfg`, "Group Config", "config"),
      ];
    }

    default:
      return [
        makePart(`${node.id}-overview`, "Configuration", "config", {
          detail: data.description
            ? "configured"
            : getNodeTypeDisplayLabel(node.type),
        }),
      ];
  }
}
