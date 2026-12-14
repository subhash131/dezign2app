import {
  BACKEND_EDGE_CONNECTION,
  BACKEND_EDGE_DATABASE_CONNECTION,
} from "@workspace/canvas";
import { databaseEdgeDataSchema } from "@workspace/canvas/schemas";
import { z } from "zod";
import {
  baseEdgeEndpointSchema,
  defineEdgeTool,
  pickDefinedEdgeData,
} from "./registry";

const DATABASE_EDGE_PARTICIPANT_TYPES = [
  "database",
  "redis_instance",
  "entity",
  "redis_schema",
  "db_ref",
  "redis-cache",
  "vector_db_ref",
  "search_index",
] as const;

export const databaseEdgeEntry = defineEdgeTool({
  kind: "database",
  name: "connect_database_edge",
  description:
    "Create or update a Database/Redis Schema or Data-Access edge: `database`/`redis_instance` -> `entity`/`redis_schema` (`database-connection`, enforces SQL vs Redis engine match and syncs `databaseId`), or `db_ref` (`func-out-<op>`) / `service` (`endpoint-out-<epId>`) <-> `database`/`redis-cache`/`vector_db_ref`/`search_index` (`database-target`). Supports `isDbOperation`, `dbRefNodeId`, `tableRef`, `stepId`, `endpointId`.",
  edgeTypes: [BACKEND_EDGE_DATABASE_CONNECTION, BACKEND_EDGE_CONNECTION],
  requireAnyNodeTypes: DATABASE_EDGE_PARTICIPANT_TYPES,
  schema: z.object({
    ...baseEdgeEndpointSchema,
    ...databaseEdgeDataSchema.shape,
  }),
  beforeConnect: ({ sourceNode, targetNode, sourceHandle, targetHandle }) => {
    const sType = sourceNode.type || "";
    const tType = targetNode.type || "";
    let effSourceHandle = sourceHandle;
    let effTargetHandle = targetHandle;

    if (
      (sType === "database" || sType === "redis_instance") &&
      (tType === "entity" || tType === "redis_schema")
    ) {
      if (!effSourceHandle) effSourceHandle = "database-source";
      if (!effTargetHandle) effTargetHandle = "entity-top-target";
    }

    if (
      sType === "service" &&
      (tType === "redis-cache" || tType === "database" || tType === "vector_db_ref") &&
      !effTargetHandle
    ) {
      effTargetHandle = "database-target";
    }

    return {
      valid: true,
      sourceHandle: effSourceHandle,
      targetHandle: effTargetHandle,
    };
  },
  extractEdgeData: (input) =>
    pickDefinedEdgeData({
      isDbOperation: input.isDbOperation,
      dbRefNodeId: input.dbRefNodeId,
      tableRef: input.tableRef,
      stepId: input.stepId,
      endpointId: input.endpointId,
      label: input.label,
    }),
  formatLog: (args) => {
    const src = typeof args.sourceNodeId === "string" ? args.sourceNodeId : "source";
    const tgt = typeof args.targetNodeId === "string" ? args.targetNodeId : "target";
    return `Database Wire: ${src} -> ${tgt}`;
  },
});

export const connectDatabaseEdgeTool = databaseEdgeEntry.tool;
