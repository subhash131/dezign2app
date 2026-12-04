import { getDefaultNodeEnvVars } from "../constants/envVars";
import { generateCanvasId, toVarName } from "../naming";

export function buildKafkaData(input: {
  label?: string;
  description?: string;
  topics: Array<{ id?: string; name: string; description?: string; fields?: Array<{ name: string; type: string; required?: boolean }> }>;
  partitions?: number;
  replication?: number;
  delivery?: "At Most Once" | "At Least Once" | "Exactly Once";
  ordering?: string;
  retention?: string;
}) {
  return {
    label: input.label || "Kafka Broker",
    ...(input.description ? { description: input.description } : {}),
    topics: input.topics.map((t) => ({
      id: t.id || generateCanvasId("topic"),
      name: t.name,
      ...(t.description ? { description: t.description } : {}),
      ...(t.fields
        ? {
            payloadSchema: {
              id: generateCanvasId("ps"),
              fields: t.fields.map((f) => ({
                id: generateCanvasId("pf"),
                name: f.name,
                type: f.type,
                required: f.required ?? true,
              })),
            },
          }
        : {}),
    })),
    kafkaBroker: {
      partitions: input.partitions ?? 3,
      replication: input.replication ?? 1,
    },
    delivery: input.delivery || "At Least Once",
    ordering: input.ordering || "Per Partition Key",
    retention: input.retention || "7 days",
    envVars: getDefaultNodeEnvVars("kafka"),
  };
}

export function buildExternalApiData(input: {
  label: string;
  functionName?: string;
  description?: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;
  authType?: "none" | "bearer" | "apiKey" | "basic" | "custom";
  apiKeyEnv?: string;
  inputVariables?: Array<{ id?: string; name: string; type?: "string" | "number" | "boolean" | "object" | "array"; required?: boolean; description?: string }>;
  headers?: Array<{ key: string; value: string }>;
  queryParams?: Array<{ key: string; value: string }>;
  bodyType?: "json" | "text" | "raw" | "none";
  bodyContent?: string;
}) {
  const fnName = input.functionName || toVarName(input.label || "callExternalApi");
  const apiEnv =
    input.apiKeyEnv ||
    (input.authType && input.authType !== "none"
      ? `${toVarName(input.label).toUpperCase()}_API_KEY`
      : undefined);

  return {
    label: input.label,
    functionName: fnName,
    ...(input.description ? { description: input.description } : {}),
    method: input.method || ("POST" as const),
    url: input.url,
    authType: input.authType || ("none" as const),
    ...(input.inputVariables
      ? {
          inputVariables: input.inputVariables.map((v) => ({
            id: v.id || generateCanvasId("ivar"),
            name: v.name,
            type: v.type || ("string" as const),
            required: v.required ?? true,
            ...(v.description ? { description: v.description } : {}),
          })),
        }
      : { inputVariables: [] }),
    ...(input.headers
      ? {
          headers: input.headers.map((h) => ({
            id: generateCanvasId("ehdr"),
            key: h.key,
            value: h.value,
            enabled: true,
          })),
        }
      : {}),
    ...(input.queryParams
      ? {
          queryParams: input.queryParams.map((q) => ({
            id: generateCanvasId("eqry"),
            key: q.key,
            value: q.value,
            enabled: true,
          })),
        }
      : {}),
    ...(input.bodyType ? { bodyType: input.bodyType } : {}),
    ...(input.bodyContent ? { bodyContent: input.bodyContent } : {}),
    ...(apiEnv
      ? {
          envVars: [
            {
              id: generateCanvasId("env"),
              name: apiEnv,
              description: `API credential for ${input.label}`,
            },
          ],
        }
      : {}),
  };
}
