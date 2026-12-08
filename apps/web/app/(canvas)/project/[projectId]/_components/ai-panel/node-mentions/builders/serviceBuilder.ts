import type { EndpointWithNode, EventWithNode } from "@/lib/stores/backendCanvasStore";
import type { BackendNode } from "@/types/canvas";
import type { MentionPartItem } from "../types";
import {
  buildEnvVarsPart,
  buildNumberedStepParts,
  buildSchemaFieldParts,
  makePart,
} from "../helpers";

export function buildServiceChildren(
  node: BackendNode,
  endpoints: EndpointWithNode[],
  events: EventWithNode[],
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
        detail: steps.length > 0 ? `${steps.length} steps` : "empty",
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
            ? `${ep.requestBody.fields.length} fields`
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
            ? `${requestChildren.length} parts`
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
            ? `${resFields.length} fields`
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
      detail: steps.length > 0 ? `${steps.length} steps` : method,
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
          ? `${endpointItems.length} endpoints`
          : "empty",
      children: endpointItems,
    }),
    makePart(`${node.id}-pub-events`, "Published Events", "section", {
      detail:
        publishedEvents.length > 0
          ? `${publishedEvents.length} events`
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
          ? `${consumedEvents.length} events`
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
        return makePart(
          ev.id || `${node.id}-con-${idx}`,
          ev.name || `event_${idx + 1}`,
          "event",
          {
            detail:
              evSteps.length > 0 ? `consume · ${evSteps.length} steps` : "consume",
            meta: { eventId: ev.id },
            children:
              evSteps.length > 0
                ? [
                    makePart(`${ev.id}-steps`, "Pipeline Steps", "section", {
                      detail: `${evSteps.length} steps`,
                      children: buildNumberedStepParts(`${ev.id}-st`, evSteps),
                    }),
                    makePart(`${ev.id}-handler`, "Handler Logic", "config"),
                  ]
                : undefined,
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
