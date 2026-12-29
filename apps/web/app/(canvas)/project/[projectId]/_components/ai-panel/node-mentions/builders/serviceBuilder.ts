import type { EndpointWithNode, EventWithNode } from "@/lib/stores/backendCanvasStore";
import type { BackendEdge, BackendNode, SimulationTestCase } from "@/types/canvas";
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
import { resolveServiceWebSocketListeners } from "../../../backend-nodes/architecture-nodes/nodes/compute/serviceWebSocketUtils";

export function buildServiceChildren(
  node: BackendNode,
  endpoints: EndpointWithNode[],
  events: EventWithNode[],
  testCases: SimulationTestCase[] = [],
  allNodes: BackendNode[] = [],
  edges: BackendEdge[] = [],
): MentionPartItem[] {
  const data = node.data;
  const nodeEndpoints = endpoints.filter((ep) => ep.nodeId === node.id);
  const fallbackEndpoints = (data.endpoints ?? []).map((ep) => ({
    ...ep,
    nodeId: node.id,
  }));
  const resolvedEndpoints =
    nodeEndpoints.length > 0 ? nodeEndpoints : fallbackEndpoints;

  const endpointItems: MentionPartItem[] = resolvedEndpoints.map((ep, idx) => {
    const method = (ep.type || "GET").toUpperCase();
    const epName = ep.name || `/endpoint-${idx + 1}`;
    const displayLabel = `${method} ${epName}`;
    const epChildren: MentionPartItem[] = [];

    const steps = (ep.pipelineSteps ?? []) as Array<{
      id?: string;
      label?: string;
      name?: string;
      type?: string;
    }>;
    epChildren.push(
      makePart(`${ep.id}-pipeline`, "Pipeline Steps", "section", {
        detail: steps.length > 0 ? formatCount(steps.length, "step") : "empty",
        meta: { endpointId: ep.id },
        children: buildNumberedStepParts(`${ep.id}-ps`, steps).map((st, sIdx) => ({
          ...st,
          meta: {
            endpointId: ep.id,
            ...(steps[sIdx]?.id ? { stepId: steps[sIdx]!.id! } : {}),
          },
        })),
      }),
    );

    const requestChildren: MentionPartItem[] = [];
    if (ep.headers?.length) {
      requestChildren.push(
        makePart(`${ep.id}-headers`, "Headers", "section", {
          detail: `${ep.headers.length}`,
          children: buildSchemaFieldParts(`${ep.id}-hdr`, ep.headers),
        }),
      );
    }
    if (ep.pathParams?.length) {
      requestChildren.push(
        makePart(`${ep.id}-path-params`, "Path Params", "section", {
          detail: `${ep.pathParams.length}`,
          children: buildSchemaFieldParts(`${ep.id}-path`, ep.pathParams),
        }),
      );
    }
    if (ep.queryParams?.length) {
      requestChildren.push(
        makePart(`${ep.id}-query-params`, "Query Params", "section", {
          detail: `${ep.queryParams.length}`,
          children: buildSchemaFieldParts(`${ep.id}-qry`, ep.queryParams),
        }),
      );
    }
    if (ep.requestBody?.fields?.length || ep.requestBody?.rawJson) {
      requestChildren.push(
        makePart(`${ep.id}-req-body`, "Request Body", "section", {
          detail: ep.requestBody.fields?.length
            ? formatCount(ep.requestBody.fields.length, "field")
            : "raw JSON",
          children: buildSchemaFieldParts(
            `${ep.id}-reqb`,
            ep.requestBody.fields,
          ),
        }),
      );
    }
    epChildren.push(
      makePart(`${ep.id}-request`, "Request", "section", {
        detail:
          requestChildren.length > 0
            ? formatCount(requestChildren.length, "part")
            : "params & body",
        meta: { endpointId: ep.id },
        children: requestChildren,
      }),
    );

    const resFields = ep.responseBody?.fields ?? [];
    epChildren.push(
      makePart(`${ep.id}-response`, "Response", "section", {
        detail:
          resFields.length > 0
            ? formatCount(resFields.length, "field")
            : (ep.responseMode ?? "schema"),
        meta: { endpointId: ep.id },
        children: buildSchemaFieldParts(`${ep.id}-res`, resFields),
      }),
    );

    epChildren.push(
      makePart(`${ep.id}-logic`, "Business Logic", "config", {
        detail: ep.businessLogic ? "configured" : "handler",
        meta: { endpointId: ep.id },
      }),
    );

    epChildren.push(
      makePart(`${ep.id}-auth`, "Auth & Roles", "config", {
        detail: ep.requireAuth ? "protected" : "public",
        meta: { endpointId: ep.id },
      }),
    );

    const epInlineCases =
      (ep as { testCases?: SimulationTestCase[] }).testCases ?? [];
    const epStoreCases = testCases.filter(
      (tc) =>
        tc.targetEventId === ep.id ||
        (tc.targetNodeId === node.id && tc.targetRouteId === ep.id),
    );
    const epTestCasesPart = buildSimulationTestCasesPart({
      prefixId: ep.id,
      cases: [...epStoreCases, ...epInlineCases],
      meta: { endpointId: ep.id },
      includeWhenEmpty: true,
    });
    if (epTestCasesPart) {
      epChildren.push(epTestCasesPart);
    }

    if (ep.publishedEvents?.length) {
      epChildren.push(
        makePart(`${ep.id}-pub-events`, "Published Events", "section", {
          detail: `${ep.publishedEvents.length}`,
          children: ep.publishedEvents.map((pe, pIdx) => {
            const topicLabel =
              "topic" in pe && typeof pe.topic === "string"
                ? pe.topic
                : "resourceType" in pe && typeof pe.resourceType === "string"
                  ? pe.resourceType
                  : "publish";
            return makePart(
              `${ep.id}-pe-${pe.id ?? pIdx}`,
              pe.name || `event_${pIdx + 1}`,
              "event",
              {
                detail: topicLabel,
                meta: {
                  endpointId: ep.id,
                  ...(pe.id ? { eventId: pe.id } : {}),
                },
              },
            );
          }),
        }),
      );
    }

    return makePart(ep.id || `${node.id}-ep-${idx}`, displayLabel, "endpoint", {
      detail: steps.length > 0 ? formatCount(steps.length, "step") : method,
      meta: { endpointId: ep.id || "" },
      children: epChildren,
    });
  });

  const publishedEvents = events.filter(
    (e) => e.nodeId === node.id && e.variant === "publish",
  );
  const consumedEvents = events.filter(
    (e) => e.nodeId === node.id && e.variant === "consume",
  );

  const parts: MentionPartItem[] = [
    makePart(`${node.id}-endpoints`, "Endpoints", "section", {
      detail:
        endpointItems.length > 0
          ? formatCount(endpointItems.length, "endpoint")
          : "empty",
      children: endpointItems,
    }),
    makePart(`${node.id}-pub-events`, "Published Events", "section", {
      detail:
        publishedEvents.length > 0
          ? formatCount(publishedEvents.length, "event")
          : "empty",
      children: publishedEvents.map((ev, idx) =>
        makePart(
          ev.id || `${node.id}-pub-${idx}`,
          ev.name || `event_${idx + 1}`,
          "event",
          {
            detail: "publish",
            meta: { eventId: ev.id },
          },
        ),
      ),
    }),
    makePart(`${node.id}-con-events`, "Consumed Events", "section", {
      detail:
        consumedEvents.length > 0
          ? formatCount(consumedEvents.length, "event")
          : "empty",
      children: consumedEvents.map((ev, idx) => {
        const evSteps =
          (
            ev as {
              pipelineSteps?: Array<{
                id?: string;
                label?: string;
                name?: string;
                type?: string;
              }>;
            }
          ).pipelineSteps ?? [];
        const evCases = testCases.filter((tc) => tc.targetEventId === ev.id);
        const evChildren: MentionPartItem[] = [];
        if (evSteps.length > 0) {
          evChildren.push(
            makePart(`${ev.id}-steps`, "Pipeline Steps", "section", {
              detail: formatCount(evSteps.length, "step"),
              children: buildNumberedStepParts(`${ev.id}-st`, evSteps),
            }),
            makePart(`${ev.id}-handler`, "Handler Logic", "config"),
          );
        }
        const evTestCasesPart = buildSimulationTestCasesPart({
          prefixId: ev.id,
          cases: evCases,
          meta: { eventId: ev.id },
        });
        if (evTestCasesPart) {
          evChildren.push(evTestCasesPart);
        }
        return makePart(
          ev.id || `${node.id}-con-${idx}`,
          ev.name || `event_${idx + 1}`,
          "event",
          {
            detail:
              evSteps.length > 0
                ? `consume · ${formatCount(evSteps.length, "step")}`
                : "consume",
            meta: { eventId: ev.id },
            children: evChildren,
          },
        );
      }),
    }),
  ];

  if (data.routeGroups?.length) {
    parts.push(
      makePart(`${node.id}-route-groups`, "Route Groups", "section", {
        detail: `${data.routeGroups.length}`,
        children: data.routeGroups.map((rg, idx) =>
          makePart(
            rg.id || `${node.id}-rg-${idx}`,
            rg.name || rg.basePath || `Group ${idx + 1}`,
            "group",
            { detail: rg.basePath },
          ),
        ),
      }),
    );
  }

  if (data.transformerHelpers?.length) {
    parts.push(
      makePart(`${node.id}-transformers`, "Transformers", "section", {
        detail: `${data.transformerHelpers.length}`,
        children: data.transformerHelpers.map((tr, idx) =>
          makePart(
            tr.id || `${node.id}-tr-${idx}`,
            tr.name || `helper_${idx + 1}`,
            "transformer",
            {
              detail: tr.logicMode ?? "helper",
              children: [
                makePart(`${tr.id}-in`, "Input Schema", "section", {
                  children: buildSchemaFieldParts(`${tr.id}-in`, tr.inputSchema),
                }),
                makePart(`${tr.id}-logic`, "Logic", "config"),
                makePart(`${tr.id}-out`, "Return Schema", "section", {
                  children: buildSchemaFieldParts(
                    `${tr.id}-out`,
                    tr.returnSchema,
                  ),
                }),
              ],
            },
          ),
        ),
      }),
    );
  }

  const hostedWsNode = allNodes.find(
    (n) =>
      n.type === "websocket" &&
      n.data?.attachMode !== "standalone" &&
      n.data?.hostServiceNodeId === node.id,
  );
  const isWsEnabled =
    data.enableWebSocket !== undefined
      ? Boolean(data.enableWebSocket)
      : Boolean(
          hostedWsNode ||
            (data.webSocketListeners && data.webSocketListeners.length > 0),
        );
  const wsEngine =
    hostedWsNode?.data?.engine === "socket.io" ? "socket.io" : "ws";
  const wsPath =
    hostedWsNode?.data?.serverConfig?.path ||
    (wsEngine === "socket.io" ? "/socket.io" : "/ws");
  const resolvedWsListeners = resolveServiceWebSocketListeners({
    nodeId: node.id,
    storedListeners: data.webSocketListeners,
    nodes: allNodes,
    edges,
    events,
    endpoints,
  });

  parts.push(
    makePart(`${node.id}-ws-listeners`, "WebSocket Listeners", "section", {
      detail:
        resolvedWsListeners.length > 0
          ? isWsEnabled
            ? formatCount(resolvedWsListeners.length, "listener")
            : `${formatCount(resolvedWsListeners.length, "listener")} · disabled`
          : isWsEnabled
            ? "enabled · empty"
            : "disabled",
      children: resolvedWsListeners.map((ws, idx) => {
        const prefix = ws.id || `${node.id}-wsl-${idx}`;
        const sourceLabel = ws.sourceServiceLabel
          ? `← ${ws.sourceServiceLabel}`
          : ws.sourceUrl?.trim()
            ? `← ${ws.sourceUrl.trim()}`
            : undefined;
        return makePart(prefix, ws.name || `listener_${idx + 1}`, "ws_server_listener", {
          detail: [ws.engine === "ws" ? "WS" : "IO", sourceLabel]
            .filter(Boolean)
            .join(" · "),
          meta: {
            wsListenerId: ws.id,
            ...(ws.websocketNodeId ? { websocketNodeId: ws.websocketNodeId } : {}),
            ...(ws.websocketListenerId
              ? { websocketListenerId: ws.websocketListenerId }
              : {}),
          },
          children: buildWebSocketListenerSubParts(prefix, ws),
        });
      }),
    }),
  );

  parts.push(
    makePart(`${node.id}-ws-config`, "WebSocket Config", "config", {
      detail: isWsEnabled
        ? `${wsEngine} · ws://localhost:${data.port ?? "8080"}${wsPath}`
        : "disabled",
    }),
  );

  parts.push(
    makePart(`${node.id}-server-config`, "Server Config", "config", {
      detail: `port ${data.port ?? "8080"} · ${data.interServiceProtocol ?? "http"}`,
    }),
  );

  parts.push(buildEnvVarsPart(node.id, data.envVars));

  if (data.customDependencies?.length) {
    parts.push(
      makePart(`${node.id}-deps`, "Dependencies", "section", {
        detail: `${data.customDependencies.length}`,
        children: data.customDependencies.map((dep, idx) =>
          makePart(`${node.id}-dep-${idx}`, dep.name, "dependency", {
            detail: dep.version,
          }),
        ),
      }),
    );
  }

  return parts;
}
