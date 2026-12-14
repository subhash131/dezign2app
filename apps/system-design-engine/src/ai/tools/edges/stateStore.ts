import {
  BACKEND_EDGE_CONNECTION,
  BACKEND_EDGE_REFERENCE,
  getStateStoreFieldInHandle,
  getStateStoreFieldOutHandle,
} from "@workspace/canvas";
import { stateStoreEdgeDataSchema } from "@workspace/canvas/schemas";
import { z } from "zod";
import {
  baseEdgeEndpointSchema,
  defineEdgeTool,
  pickDefinedEdgeData,
} from "./registry";

const STATE_PARTICIPANT_TYPES = ["state_store", "browser_storage"] as const;

export const stateStoreEdgeEntry = defineEdgeTool({
  kind: "state_store",
  name: "connect_state_store_edge",
  description:
    "Create or update a StateStore / BrowserStorage edge: subscription (`state_store` `store-field-out-<fieldId>` -> `webPage` `section-state-in-<secId>-<stId>`), mutation (`webPage` `events-<actId>` -> `state_store` `store-field-in-<fieldId>` or `browser_storage` `storage-key-in-<keyId>`), or shared ref (`state_store` -> `hook`/`state_store`).",
  edgeTypes: [BACKEND_EDGE_CONNECTION, BACKEND_EDGE_REFERENCE],
  requireAnyNodeTypes: STATE_PARTICIPANT_TYPES,
  schema: z.object({
    ...baseEdgeEndpointSchema,
    ...stateStoreEdgeDataSchema.shape,
  }),
  beforeConnect: ({ input, sourceNode, targetNode, sourceHandle, targetHandle }) => {
    const sType = sourceNode.type || "";
    const tType = targetNode.type || "";
    let effSourceHandle = sourceHandle;
    let effTargetHandle = targetHandle;

    if (sType === "state_store" && !effSourceHandle && input.fieldId) {
      effSourceHandle = getStateStoreFieldOutHandle(input.fieldId);
    }
    if (tType === "state_store" && !effTargetHandle && (input.targetFieldId || input.fieldId)) {
      effTargetHandle = getStateStoreFieldInHandle(input.targetFieldId || input.fieldId!);
    }

    const derivedSubscription =
      input.isStateSubscription ??
      (sType === "state_store" &&
        tType === "webPage" &&
        Boolean(effTargetHandle?.startsWith("section-state-in-")));
    const derivedMutation =
      input.isStateMutation ??
      (sType === "webPage" &&
        (tType === "state_store" || tType === "browser_storage") &&
        Boolean(effSourceHandle?.startsWith("events-")));

    return {
      valid: true,
      sourceHandle: effSourceHandle,
      targetHandle: effTargetHandle,
      extraEdgeData: pickDefinedEdgeData({
        isStateSubscription: derivedSubscription || undefined,
        isStateMutation: derivedMutation || undefined,
      }),
    };
  },
  extractEdgeData: (input) =>
    pickDefinedEdgeData({
      sequenceOrder: input.sequenceOrder,
      isStateSubscription: input.isStateSubscription,
      isStateMutation: input.isStateMutation,
      isStoreActionBinding: input.isStoreActionBinding,
      isStoreAction: input.isStoreAction,
      storeName: input.storeName,
      fieldName: input.fieldName,
      storeId: input.storeId,
      fieldId: input.fieldId,
      sectionId: input.sectionId,
      stateObjectId: input.stateObjectId,
      actionName: input.actionName,
      actionType: input.actionType,
      bindingId: input.bindingId,
      targetFieldId: input.targetFieldId,
      targetFieldName: input.targetFieldName,
      label: input.label,
    }),
  formatLog: (args) => {
    const src = typeof args.sourceNodeId === "string" ? args.sourceNodeId : "store";
    const tgt = typeof args.targetNodeId === "string" ? args.targetNodeId : "target";
    return `State Wire: ${src} -> ${tgt}`;
  },
});

export const connectStateStoreEdgeTool = stateStoreEdgeEntry.tool;
