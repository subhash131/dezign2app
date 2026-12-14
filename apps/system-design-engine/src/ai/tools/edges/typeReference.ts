import {
  BACKEND_EDGE_REFERENCE,
  BACKEND_EDGE_TYPE_REFERENCE,
  getTypeItemOutHandle,
  TYPES_IN_HANDLE,
} from "@workspace/canvas";
import { typeReferenceEdgeDataSchema } from "@workspace/canvas/schemas";
import { z } from "zod";
import {
  baseEdgeEndpointSchema,
  defineEdgeTool,
  pickDefinedEdgeData,
} from "./registry";

export const typeReferenceEdgeEntry = defineEdgeTool({
  kind: "type_reference",
  name: "connect_type_reference_edge",
  description:
    "Create or update a TypeReference edge (`type-reference` / `reference`): `types` (`type-out-<typeId>`) -> `state_store` (`store-field-in-<fieldId>`), `webPage` (`section-state-in-<secId>-<stId>` / `page-in`), `service` (`endpoint-in-<epId>`), `transformer`, `types` (`type-in`, for extensions), or `entity` -> `types` (`type-in`). Auto-syncs `customTypeId` on state fields and objects.",
  edgeTypes: [BACKEND_EDGE_TYPE_REFERENCE, BACKEND_EDGE_REFERENCE],
  requireAnyNodeTypes: ["types"],
  schema: z.object({
    ...baseEdgeEndpointSchema,
    typeItemId: z
      .string()
      .optional()
      .describe("Optional type item ID on source TypesNode (auto-resolves 'type-out-<typeItemId>')"),
    ...typeReferenceEdgeDataSchema.shape,
  }),
  beforeConnect: ({ input, sourceNode, targetNode, sourceHandle, targetHandle }) => {
    const sType = sourceNode.type || "";
    const tType = targetNode.type || "";
    let effSourceHandle = sourceHandle;
    let effTargetHandle = targetHandle;

    if (sType === "types" && !effSourceHandle) {
      if (input.typeItemId) {
        effSourceHandle = getTypeItemOutHandle(input.typeItemId);
      } else if (input.baseTypeName && Array.isArray(sourceNode.data?.types)) {
        const norm = input.baseTypeName.trim().toLowerCase();
        const matched = (
          sourceNode.data.types as Array<{ id?: string; name?: string }>
        ).find((t) => String(t?.name || "").trim().toLowerCase() === norm);
        if (matched?.id) {
          effSourceHandle = getTypeItemOutHandle(matched.id);
        }
      }
    }

    if (tType === "types" && !effTargetHandle) {
      effTargetHandle = TYPES_IN_HANDLE;
    }

    return {
      valid: true,
      sourceHandle: effSourceHandle,
      targetHandle: effTargetHandle,
    };
  },
  extractEdgeData: (input) =>
    pickDefinedEdgeData({
      isTypeReference: input.isTypeReference ?? true,
      isExtensionEdge: input.isExtensionEdge,
      baseTypeName: input.baseTypeName,
      extendedTypeName: input.extendedTypeName,
      packageName: input.packageName,
      label:
        input.label ??
        (input.isExtensionEdge ? "extends" : undefined),
    }),
  formatLog: (args) => {
    const src = typeof args.sourceNodeId === "string" ? args.sourceNodeId : "types";
    const tgt = typeof args.targetNodeId === "string" ? args.targetNodeId : "target";
    return `Type Ref: ${src} -> ${tgt}`;
  },
});

export const connectTypeReferenceEdgeTool = typeReferenceEdgeEntry.tool;
