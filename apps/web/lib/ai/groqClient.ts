import Groq from "groq-sdk";
import { CanvasOperation, CanvasAdapter } from "@/types/canvas";
import { recordGroqSdkUsage } from "@/lib/ai/usageTracker";

// Instantiate Groq client lazily to avoid build-time errors when GROQ_API_KEY is not set
let groq: Groq;
function getGroqClient() {
  if (!groq) {
    groq = new Groq({
      apiKey: process.env.GROQ_API_KEY || "dummy_key",
    });
  }
  return groq;
}

const frontendTools: Groq.Chat.Completions.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "add_shape",
      description: "Add a new UI element to the frontend canvas.",
      parameters: {
        type: "object",
        properties: {
          type: {
            type: "string",
            description:
              "Shape type, e.g., 'rectangle', 'ellipse', 'text', 'arrow', 'frame'",
          },
          x: { type: "number", description: "X coordinate" },
          y: { type: "number", description: "Y coordinate" },
          props: {
            type: "object",
            description:
              "Additional properties for the shape, such as w, h, text, color, etc.",
          },
        },
        required: ["type", "x", "y"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "update_shape",
      description: "Update an existing UI element on the frontend canvas.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string", description: "The ID of the shape to update" },
          props: { type: "object", description: "The properties to update" },
        },
        required: ["id", "props"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "delete_shape",
      description: "Delete a UI element from the frontend canvas.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string", description: "The ID of the shape to delete" },
        },
        required: ["id"],
      },
    },
  },
];

const backendTools = [
  {
    type: "function",
    function: {
      name: "add_node",
      description: `Add a node to the backend canvas. Node types:
- 'service': A backend API / microservice
- 'database': A database reference node
- 'sqs': Amazon SQS broker (stores queues in data.queues)
- 'redis-pubsub': Redis Pub/Sub broker (stores channels in data.channels)
- 'kafka': Apache Kafka broker (stores topics in data.topics)
- 'redis-streams': Redis Streams broker (stores streams in data.streams)
- 'entity': A database table/schema entity
- 'webPage': A frontend client or page
- 'external': An external third-party API
- 'group': A logical grouping node`,
      parameters: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: [
              "service",
              "database",
              "sqs",
              "redis-pubsub",
              "kafka",
              "redis-streams",
              "entity",
              "group",
              "webPage",
              "external",
            ],
          },
          label: { type: "string", description: "Name of the node" },
          data: {
            type: "object",
            description:
              "Additional data for the node. For 'sqs': { queues: [{ id, name, description, schema, version, kind: 'queue' }], sqsBroker: { visibilityTimeout, delay, fifo: boolean }, delivery, failureHandling }. For 'redis-pubsub': { channels: [{ id, name, description, schema, version, kind: 'channel' }], redisPubSubBroker: {}, delivery }. For 'kafka': { topics: [{ id, name, description, schema, version, kind: 'topic' }], kafkaBroker: { partitions, replication, compression, ttl, batchSize }, delivery, ordering, retention }. For 'redis-streams': { streams: [{ id, name, description, schema, version, kind: 'stream' }], redisBroker: { consumerGroup }, delivery, ordering, retention }. For 'entity': { columns: [{ name, type, isPrimaryKey, isForeignKey, isNotNull, isUnique }] }.",
          },
        },
        required: ["type", "label"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "update_node",
      description: "Update an existing node on the backend canvas.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string" },
          changes: { type: "object" },
        },
        required: ["id", "changes"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "delete_node",
      description: "Delete a node from the backend canvas.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string" },
        },
        required: ["id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "add_edge",
      description: "Connect two nodes on the backend canvas.",
      parameters: {
        type: "object",
        properties: {
          source: { type: "string", description: "Source node ID" },
          target: { type: "string", description: "Target node ID" },
          type: {
            type: "string",
            enum: ["connection", "foreign-key", "message"],
          },
          data: {
            type: "object",
            description: "Optional data like label or sequenceOrder",
          },
        },
        required: ["source", "target", "type"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_auto_layout",
      description: "Automatically arrange nodes on the backend canvas.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
];

export async function* streamCanvasAI(
  messages: Groq.Chat.Completions.ChatCompletionMessageParam[],
  canvasStateContext: string,
) {
  const tools = backendTools;
  const systemPrompt = `You are an expert AI software architect and UI designer. 
Your job is to assist the user in designing their system using the provided tools.
You are currently viewing the system design canvas.

If working on a Database Schema, use 'entity' nodes and populate 'data.columns' with an array of { name, type, isPrimaryKey, isForeignKey, isNotNull, isUnique }. Use 'group' nodes to group tables, and 'foreign-key' edges to connect tables, specifying 'sourceCardinality' and 'targetCardinality' (1 or N) in 'data'.

When adding messaging infrastructure, choose the correct node type based on the messaging pattern:
- Use 'sqs' for Amazon SQS message queues. Store queues in 'data.queues'. Set broker settings under 'data.sqsBroker'. Valid fields: delivery, failureHandling, and sqsBroker: { visibilityTimeout, delay, fifo: boolean }.
- Use 'redis-pubsub' for Redis Pub/Sub channels. Store channels in 'data.channels'. Valid fields: delivery, and redisPubSubBroker.
- Use 'kafka' for Apache Kafka messaging brokers. Store topics in 'data.topics'. Set broker configuration under 'data.kafkaBroker' (partitions, replication, compression, ttl, batchSize). Valid fields: delivery, ordering, retention.
- Use 'redis-streams' for Redis Streams messaging brokers. Store streams in 'data.streams'. Set broker configuration under 'data.redisBroker' (consumerGroup). Valid fields: delivery, ordering, retention.
NEVER mix implementation fields across node types.

Current Canvas State:
${canvasStateContext}

Be concise in your textual responses. Prefer using tools to update the canvas to match the user's intent.`;

  const client = getGroqClient();
  const model = "openai/gpt-oss-20b";
  const startedAt = Date.now();
  const response = await client.chat.completions.create({
    model,
    messages: [{ role: "system", content: systemPrompt }, ...messages],
    tools,
    tool_choice: "auto",
    stream: true,
  });

  let functionCallName = "";
  let functionCallArguments = "";
  let finalUsagePayload: unknown = null;

  try {
  for await (const chunk of response) {
    const chunkUsage = "usage" in chunk ? chunk.usage : undefined;
    const xGroq =
      "x_groq" in chunk && chunk.x_groq && typeof chunk.x_groq === "object"
        ? chunk.x_groq
        : undefined;
    const xGroqUsage = xGroq && "usage" in xGroq ? xGroq.usage : undefined;
    if (chunkUsage || xGroqUsage) {
      finalUsagePayload = chunk;
    }

    const delta = chunk.choices[0]?.delta;
    if (!delta) continue;

    if (delta.content) {
      yield { type: "text", content: delta.content };
    }

    if (delta.tool_calls) {
      for (const toolCall of delta.tool_calls) {
        if (toolCall.function?.name) {
          functionCallName = toolCall.function.name;
        }
        if (toolCall.function?.arguments) {
          functionCallArguments += toolCall.function.arguments;
        }
      }
    }

    // When the stream finishes a tool call
    if (chunk.choices[0]?.finish_reason === "tool_calls") {
      try {
        const args = JSON.parse(functionCallArguments);
        let op: CanvasOperation | null = null;

        if (functionCallName === "add_shape") {
          op = {
            op: "add_shape",
            type: args.type,
            x: args.x,
            y: args.y,
            props: args.props,
          };
        } else if (functionCallName === "update_shape") {
          op = { op: "update_shape", id: args.id, props: args.props };
        } else if (functionCallName === "delete_shape") {
          op = { op: "delete_shape", id: args.id };
        } else if (functionCallName === "add_node") {
          op = {
            op: "add_node",
            type: args.type,
            label: args.label,
            data: args.data,
          };
        } else if (functionCallName === "update_node") {
          op = { op: "update_node", id: args.id, changes: args.changes };
        } else if (functionCallName === "delete_node") {
          op = { op: "delete_node", id: args.id };
        } else if (functionCallName === "add_edge") {
          op = {
            op: "add_edge",
            source: args.source,
            target: args.target,
            type: args.type,
            data: args.data,
          };
        } else if (functionCallName === "run_auto_layout") {
          op = { op: "run_auto_layout" };
        }

        if (op) {
          yield { type: "tool_call", op, name: functionCallName };
        }
      } catch (err) {
        console.error("Failed to parse tool call arguments", err);
      }
    }
  }
  } finally {
    void recordGroqSdkUsage({
      ctx: {},
      feature: "canvas_ai",
      operation: "stream_canvas_ai_legacy",
      defaultModel: model,
      payload: finalUsagePayload,
      latencyMs: Date.now() - startedAt,
      status: "success",
    });
  }
}
