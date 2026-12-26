import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  buildExternalApiData,
  buildKafkaData,
  generateCanvasId,
  getConsumedEventInHandle,
  getMessagingResourceInHandle,
  getMessagingResourceOutHandle,
  getPublishedEventOutHandle,
} from "@workspace/canvas";
import { computeNextTierPosition } from "../layout/tierLayout";
import {
  convexUpsertEndpoint,
  convexUpsertEvent,
  convexUpsertNode,
  fetchCanvasElements,
} from "../utils";
import {
  applyConnectionWithEffects,
  deepMergePlainObjects,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "./shared";
import type { PipelineStepLike } from "@workspace/types";
import { enrichEndpointDbOperationSteps } from "./dbOperationBindings";
import { syncDbRefConnectionsForPipelineSteps } from "./dbRefSync";

// ─── 1. Kafka Broker & Normalized Publish/Consume Events ──────────────────────

export const upsertKafkaAndEventsTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "kafka")
      : undefined;
    const brokerId = existing?.id || generateCanvasId("kafka");

    const existingData = existing?.data as Record<string, unknown> | undefined;
    const built = buildKafkaData({
      label: input.label ?? (typeof existingData?.label === "string" ? existingData.label : undefined),
      description:
        input.description ??
        (typeof existingData?.description === "string" ? existingData.description : undefined),
      topics: input.topics ?? (existingData?.topics as typeof input.topics),
      partitions:
        input.partitions ??
        (typeof existingData?.partitions === "number" ? existingData.partitions : undefined),
      replication:
        input.replication ??
        (typeof existingData?.replication === "number" ? existingData.replication : undefined),
      delivery:
        input.delivery ??
        (typeof existingData?.delivery === "string"
          ? (existingData.delivery as NonNullable<typeof input.delivery>)
          : undefined),
    });

    const position = existing?.position || computeNextTierPosition(nodes, "kafka");
    await convexUpsertNode(
      convex,
      projectId,
      brokerId,
      "kafka",
      position,
      existing
        ? deepMergePlainObjects(existingData, built as unknown as Record<string, unknown>)
        : built,
    );

    const wiredPubs: string[] = [];
    for (const pub of input.producers || []) {
      const topic = built.topics.find((t) => t.name === pub.topicName) || built.topics[0];
      if (!topic) continue;
      const evId = pub.eventId || generateCanvasId("pubev");
      const pubPayload = {
        id: evId,
        name: pub.eventName || topic.name,
        publishedWhen: pub.publishedWhen || "On endpoint execution",
        brokerNodeId: brokerId,
        messagingResourceId: topic.id,
        resourceType: "kafka",
        payloadSchema: topic.payloadSchema || { id: generateCanvasId("ps"), fields: [] },
        version: "v1",
        category: "DOMAIN",
        delivery: "AT_LEAST_ONCE",
        ordering: "NONE",
        deprecated: false,
      };
      await convexUpsertEvent(convex, projectId, pub.serviceNodeId, evId, "publish", pubPayload);

      if (pub.endpointId) {
        const ep = snapshot.endpoints.find(
          (e) => e.id === pub.endpointId && e.nodeId === pub.serviceNodeId,
        );
        if (ep) {
          const { nodeId: _drop, ...cleanEp } = ep;
          const prevPubs = (ep.publishedEvents as Array<Record<string, unknown>> | undefined) || [];
          const nextPubs = prevPubs.some((p) => p.id === evId)
            ? prevPubs
            : [...prevPubs, pubPayload];
          await convexUpsertEndpoint(convex, projectId, pub.serviceNodeId, pub.endpointId, {
            ...cleanEp,
            publishedEvents: nextPubs,
          });
        }
      }

      await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: pub.serviceNodeId,
        targetNodeId: brokerId,
        sourceHandle: getPublishedEventOutHandle(evId),
        targetHandle: getMessagingResourceInHandle("topics", topic.id),
      });
      wiredPubs.push(evId);
    }

    const wiredSubs: string[] = [];
    for (const sub of input.consumers || []) {
      const topic = built.topics.find((t) => t.name === sub.topicName) || built.topics[0];
      if (!topic) continue;
      const evId = sub.eventId || generateCanvasId("subev");
      const rawConsumerSteps = Array.isArray(sub.pipelineSteps)
        ? (sub.pipelineSteps as PipelineStepLike[])
        : [];
      const enrichedConsumer = enrichEndpointDbOperationSteps(
        { pipelineSteps: rawConsumerSteps },
        nodes,
      );
      let finalConsumerSteps = enrichedConsumer.pipelineSteps || [];
      const consumerServiceNode = nodes.find((n) => n.id === sub.serviceNodeId);
      if (consumerServiceNode && finalConsumerSteps.length > 0) {
        const synced = await syncDbRefConnectionsForPipelineSteps({
          convex,
          projectId,
          serviceNode: consumerServiceNode,
          targetHandle: getConsumedEventInHandle(evId),
          consumedEventId: evId,
          steps: finalConsumerSteps,
          nodes,
          edges,
        });
        finalConsumerSteps = synced.steps;
      }

      await convexUpsertEvent(convex, projectId, sub.serviceNodeId, evId, "consume", {
        id: evId,
        name: sub.eventName || topic.name,
        description: sub.description || `Consumes ${topic.name}`,
        brokerNodeId: brokerId,
        messagingResourceId: topic.id,
        payloadSchema: topic.payloadSchema || { id: generateCanvasId("ps"), fields: [] },
        eventId: evId,
        retryPolicy: "NONE",
        isIdempotent: true,
        pipelineSteps: finalConsumerSteps,
      });

      await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: brokerId,
        targetNodeId: sub.serviceNodeId,
        sourceHandle: getMessagingResourceOutHandle("topics", topic.id),
        targetHandle: getConsumedEventInHandle(evId),
      });
      wiredSubs.push(evId);
    }

    return JSON.stringify({
      ok: true,
      kafkaNodeId: brokerId,
      topics: built.topics.map((t) => ({
        id: t.id,
        name: t.name,
        inHandle: getMessagingResourceInHandle("topics", t.id),
        outHandle: getMessagingResourceOutHandle("topics", t.id),
      })),
      producerEventIds: wiredPubs,
      consumerEventIds: wiredSubs,
    });
  },
  {
    name: "upsert_kafka_and_events",
    description:
      "Create or update a Kafka broker node (`topics[]` with `topics:in:<id>` / `topics:out:<id>`) and optionally wire producer Services (`publishedEvents-out-<id>` -> `topics:in:<id>`) and consumer Services (`topics:out:<id>` -> `consumedEvents-in-<id>`) via `message` edges.",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string().optional(),
      description: z.string().optional(),
      topics: z.array(
        z.object({
          id: z.string().optional(),
          name: z.string(),
          description: z.string().optional(),
          fields: z
            .array(z.object({ name: z.string(), type: z.string(), required: z.boolean().optional() }))
            .optional(),
        }),
      ),
      partitions: z.number().optional(),
      replication: z.number().optional(),
      delivery: z.enum(["At Most Once", "At Least Once", "Exactly Once"]).optional(),
      producers: z
        .array(
          z.object({
            eventId: z.string().optional(),
            serviceNodeId: z.string(),
            endpointId: z.string().optional(),
            topicName: z.string(),
            eventName: z.string().optional(),
            publishedWhen: z.string().optional(),
          }),
        )
        .optional(),
      consumers: z
        .array(
          z.object({
            eventId: z.string().optional(),
            serviceNodeId: z.string(),
            topicName: z.string(),
            eventName: z.string().optional(),
            description: z.string().optional(),
            pipelineSteps: z.array(z.any()).optional(),
          }),
        )
        .optional(),
    }),
  },
);

// ─── 2. Modern Dynamic External API Node ──────────────────────────────────────

export const upsertExternalApiTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "external")
      : undefined;
    const nodeId = existing?.id || generateCanvasId("external");

    const built = buildExternalApiData({
      label: input.label,
      functionName: input.functionName,
      description: input.description,
      method: input.method,
      url: input.url,
      authType: input.authType,
      apiKeyEnv: input.apiKeyEnv,
      inputVariables: input.inputVariables,
      headers: input.headers,
      queryParams: input.queryParams,
      bodyType: input.bodyType,
      bodyContent: input.bodyContent,
    });

    const position = existing?.position || computeNextTierPosition(nodes, "external");
    await convexUpsertNode(convex, projectId, nodeId, "external", position, {
      ...(existing?.data || {}),
      ...built,
    });

    return JSON.stringify({
      ok: true,
      nodeId,
      functionName: built.functionName,
      inHandle: "input-vars-in",
      outHandle: "external-out",
    });
  },
  {
    name: "upsert_external_api",
    description:
      "Create or update a modern External API Function Card (`functionName`, `method`, `url`, `inputVariables`, `authType`, `envVars`, `headers`, `bodyContent`) with handles `input-vars-in`, `external-in`, `external-out`.",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string(),
      functionName: z.string().optional(),
      description: z.string().optional(),
      method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("POST"),
      url: z.string().describe("Full endpoint URL e.g. 'https://api.stripe.com/v1/checkout/sessions'"),
      authType: z.enum(["none", "bearer", "apiKey", "basic", "custom"]).optional(),
      apiKeyEnv: z.string().optional(),
      inputVariables: z
        .array(
          z.object({
            name: z.string(),
            type: z.enum(["string", "number", "boolean", "object", "array"]).default("string"),
            required: z.boolean().optional(),
            description: z.string().optional(),
          }),
        )
        .optional(),
      headers: z.array(z.object({ key: z.string(), value: z.string() })).optional(),
      queryParams: z.array(z.object({ key: z.string(), value: z.string() })).optional(),
      bodyType: z.enum(["json", "text", "raw", "none"]).optional(),
      bodyContent: z.string().optional(),
    }),
  },
);
