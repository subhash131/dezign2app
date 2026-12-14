import {
  BACKEND_EDGE_MESSAGE,
  MESSAGING_RESOURCE_TYPES,
} from "@workspace/canvas";
import { messagingEdgeDataSchema } from "@workspace/canvas/schemas";
import { z } from "zod";
import {
  baseEdgeEndpointSchema,
  defineEdgeTool,
  pickDefinedEdgeData,
} from "./registry";

const ASYNC_BROKER_TYPES = new Set([
  "kafka",
  "sqs",
  "pubsub",
  "queue",
  "eventstream",
  "redis-pubsub",
  "redis-streams",
]);

interface BrokerResourceItem {
  id?: string;
  name?: string;
}

function resolveBrokerResourceId(
  nodeData: Record<string, unknown> | undefined,
  resourceType: string,
  resourceId?: string,
  resourceName?: string,
): string | undefined {
  const list = Array.isArray(nodeData?.[resourceType])
    ? (nodeData?.[resourceType] as BrokerResourceItem[])
    : [];
  if (resourceId) {
    const exact = list.find((r) => r?.id === resourceId);
    if (exact?.id) return exact.id;
    return resourceId;
  }
  if (resourceName) {
    const norm = resourceName.trim().toLowerCase();
    const matched = list.find(
      (r) => String(r?.name || "").trim().toLowerCase() === norm,
    );
    if (matched?.id) return matched.id;
  }
  return list[0]?.id;
}

export const messagingEdgeEntry = defineEdgeTool({
  kind: "messaging",
  name: "connect_messaging_edge",
  description:
    "Create or update an async messaging/broker edge (`message`): producer (`publishedEvents-out-<evId>`) -> broker (`topics:in:<id>`, `queues:in:<id>`, `streams:in:<id>`, `channels:in:<id>`), or broker (`<resourceType>:out:<id>`) -> consumer (`consumedEvents-in-<evId>`). ALWAYS use plural resource prefixes (`topics:in:`, NEVER singular `topic:in:`).",
  edgeTypes: [BACKEND_EDGE_MESSAGE],
  schema: z.object({
    ...baseEdgeEndpointSchema,
    resourceType: z
      .enum(MESSAGING_RESOURCE_TYPES)
      .optional()
      .describe("Plural broker resource type (e.g. 'topics', 'queues', 'streams', 'channels')"),
    resourceId: z
      .string()
      .optional()
      .describe("Optional topic/queue/stream ID to construct `<resourceType>:in/out:<resourceId>` if handle omitted"),
    resourceName: z
      .string()
      .optional()
      .describe("Optional topic/queue/stream name to auto-resolve handle ID on the broker node"),
    ...messagingEdgeDataSchema.shape,
  }),
  beforeConnect: ({ input, sourceNode, targetNode, sourceHandle, targetHandle }) => {
    const sType = sourceNode.type || "";
    const tType = targetNode.type || "";
    const hasBroker = ASYNC_BROKER_TYPES.has(sType) || ASYNC_BROKER_TYPES.has(tType);
    const hasEventHandle = Boolean(
      sourceHandle?.startsWith("publishedEvents-out-") ||
        sourceHandle?.startsWith("consumedEvents-out-") ||
        targetHandle?.startsWith("consumedEvents-in-"),
    );

    if (!hasBroker && !hasEventHandle) {
      return {
        valid: false,
        error: "invalid_messaging_participants",
        message: `connect_messaging_edge requires an async broker node (${Array.from(ASYNC_BROKER_TYPES).join(", ")}) or service event handle ('publishedEvents-out-*' / 'consumedEvents-in-*').`,
      };
    }

    if (
      sourceHandle?.startsWith("topic:") ||
      targetHandle?.startsWith("topic:") ||
      sourceHandle?.startsWith("queue:") ||
      targetHandle?.startsWith("queue:")
    ) {
      return {
        valid: false,
        error: "invalid_singular_messaging_handle",
        message: `Messaging handles must use plural prefixes ('topics:in:<id>', 'topics:out:<id>', 'queues:in:<id>'), never singular 'topic:' or 'queue:'.`,
      };
    }

    let effSourceHandle = sourceHandle;
    let effTargetHandle = targetHandle;
    const defaultResourceType =
      input.resourceType ||
      (sType === "sqs" || tType === "sqs" || sType === "queue" || tType === "queue"
        ? "queues"
        : sType === "redis-streams" || tType === "redis-streams" || sType === "eventstream" || tType === "eventstream"
          ? "streams"
          : sType === "redis-pubsub" || tType === "redis-pubsub"
            ? "channels"
            : "topics");

    if (!effTargetHandle && ASYNC_BROKER_TYPES.has(tType)) {
      const resId = resolveBrokerResourceId(
        targetNode.data,
        defaultResourceType,
        input.resourceId,
        input.resourceName,
      );
      if (resId) {
        effTargetHandle = `${defaultResourceType}:in:${resId}`;
      }
    }

    if (!effSourceHandle && ASYNC_BROKER_TYPES.has(sType)) {
      const resId = resolveBrokerResourceId(
        sourceNode.data,
        defaultResourceType,
        input.resourceId,
        input.resourceName,
      );
      if (resId) {
        effSourceHandle = `${defaultResourceType}:out:${resId}`;
      }
    }

    return {
      valid: true,
      sourceHandle: effSourceHandle,
      targetHandle: effTargetHandle,
    };
  },
  extractEdgeData: (input) =>
    pickDefinedEdgeData({
      resourceKind: input.resourceKind,
      label: input.label,
    }),
  formatLog: (args) => {
    const src = typeof args.sourceNodeId === "string" ? args.sourceNodeId : "producer";
    const tgt = typeof args.targetNodeId === "string" ? args.targetNodeId : "consumer";
    return `Messaging Wire: ${src} -> ${tgt}`;
  },
});

export const connectMessagingEdgeTool = messagingEdgeEntry.tool;
