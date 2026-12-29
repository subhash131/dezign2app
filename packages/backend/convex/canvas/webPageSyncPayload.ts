import {
  gridPlacementSchema,
  hookItemSchema,
  sectionGridConfigSchema,
  socketIoStepConfigSchema,
} from "@workspace/canvas/schemas";
import type { FunctionArgs } from "convex/server";
import type { api } from "../_generated/api";

type SyncWebPageArgs = FunctionArgs<typeof api.canvas.syncWebPageSubResources>;
type UpsertActionArgs = FunctionArgs<typeof api.canvas.upsertWebPageAction>;
type UpsertHookArgs = FunctionArgs<typeof api.canvas.upsertWebPageHook>;
type UpsertBindingArgs = FunctionArgs<
  typeof api.canvas.upsertWebPageComponentBinding
>;
type UpsertSectionArgs = FunctionArgs<typeof api.canvas.upsertWebPageSection>;

export type ConvexWebPageEventPayload = UpsertActionArgs["data"];
export type ConvexHookItemPayload = UpsertHookArgs["data"];
export type ConvexComponentBindingPayload = UpsertBindingArgs["data"];
export type ConvexPageSectionPayload = NonNullable<
  SyncWebPageArgs["sections"]
>[number];
export type ConvexRealtimeConnectionPayload = NonNullable<
  SyncWebPageArgs["realtimeConnections"]
>[number];
export type ConvexPageStateObjectPayload = NonNullable<
  UpsertSectionArgs["stateObjects"]
>[number];
export type ConvexHookRefPayload = NonNullable<
  UpsertSectionArgs["hookRefs"]
>[number];

type ConvexParameter = NonNullable<ConvexWebPageEventPayload["headers"]>[number];
type ConvexRequestBody = NonNullable<ConvexWebPageEventPayload["requestBody"]>;
type ConvexStoreActionBinding = NonNullable<
  ConvexWebPageEventPayload["storeActionBinding"]
>;
type ConvexFieldSource = NonNullable<
  ConvexWebPageEventPayload["navigationType"]
> extends never
  ? never
  : NonNullable<ConvexRequestBinding["source"]>;
type ConvexRequestBinding = NonNullable<
  NonNullable<ConvexRealtimeConnectionPayload["subscriptionBindings"]>[number]
>;
type ConvexStyleConfig = NonNullable<ConvexComponentBindingPayload["style"]>;
type ConvexVisibilityRule = NonNullable<
  ConvexComponentBindingPayload["visibilityRule"]
>;
type ConvexMotionPreset = NonNullable<
  ConvexComponentBindingPayload["motionPreset"]
>;
type ConvexOverlayConfig = NonNullable<
  ConvexComponentBindingPayload["overlayConfig"]
>;
type ConvexExpandableConfig = NonNullable<
  ConvexComponentBindingPayload["expandableConfig"]
>;
type ConvexComponentElement = NonNullable<
  ConvexComponentBindingPayload["elements"]
>[number];

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function readStr(rec: Record<string, unknown>, key: string): string | undefined {
  const v = rec[key];
  return typeof v === "string" ? v : undefined;
}

function readNum(rec: Record<string, unknown>, key: string): number | undefined {
  const v = rec[key];
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function readBool(
  rec: Record<string, unknown>,
  key: string,
): boolean | undefined {
  const v = rec[key];
  return typeof v === "boolean" ? v : undefined;
}

function readStrArr(
  rec: Record<string, unknown>,
  key: string,
): string[] | undefined {
  const v = rec[key];
  if (!Array.isArray(v)) return undefined;
  return v.filter((x): x is string => typeof x === "string");
}

function readStringRecord(
  rec: Record<string, unknown>,
  key: string,
): Record<string, string> | undefined {
  const v = rec[key];
  if (!isRecord(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, item] of Object.entries(v)) {
    if (typeof item === "string") {
      out[k] = item;
    }
  }
  return out;
}

function readLiteral<const T extends readonly string[]>(
  val: unknown,
  allowed: T,
): T[number] | undefined {
  return typeof val === "string" && allowed.includes(val)
    ? (val as T[number])
    : undefined;
}

function toParameter(raw: unknown): ConvexParameter | undefined {
  if (!isRecord(raw)) return undefined;
  return {
    ...(readStr(raw, "id") !== undefined ? { id: readStr(raw, "id") } : {}),
    ...(readStr(raw, "name") !== undefined ? { name: readStr(raw, "name") } : {}),
    ...(readStr(raw, "type") !== undefined ? { type: readStr(raw, "type") } : {}),
    ...(readBool(raw, "required") !== undefined
      ? { required: readBool(raw, "required") }
      : {}),
    ...(readStr(raw, "description") !== undefined
      ? { description: readStr(raw, "description") }
      : {}),
    ...(readStr(raw, "defaultValue") !== undefined
      ? { defaultValue: readStr(raw, "defaultValue") }
      : {}),
    ...(readStr(raw, "key") !== undefined ? { key: readStr(raw, "key") } : {}),
    ...(readStr(raw, "value") !== undefined ? { value: readStr(raw, "value") } : {}),
    ...(readBool(raw, "isArray") !== undefined
      ? { isArray: readBool(raw, "isArray") }
      : {}),
  };
}

function toParameters(raw: unknown): ConvexParameter[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.map(toParameter).filter((x): x is ConvexParameter => x !== undefined);
}

function toRequestBody(raw: unknown): ConvexRequestBody | undefined {
  if (!isRecord(raw)) return undefined;
  const mode = readLiteral(raw.mode, ["field_builder", "raw_json"] as const);
  const requestBodyMode = readLiteral(raw.requestBodyMode, [
    "field_builder",
    "raw_json",
  ] as const);
  const fields = toParameters(raw.fields);
  return {
    ...(readStr(raw, "id") !== undefined ? { id: readStr(raw, "id") } : {}),
    ...(fields !== undefined ? { fields } : {}),
    ...(readStr(raw, "rawJson") !== undefined
      ? { rawJson: readStr(raw, "rawJson") }
      : {}),
    ...(mode !== undefined ? { mode } : {}),
    ...(requestBodyMode !== undefined ? { requestBodyMode } : {}),
  };
}

function toFieldSource(raw: unknown): ConvexFieldSource {
  if (!isRecord(raw)) {
    return { kind: "literal", value: "" };
  }
  const kind = readStr(raw, "kind");
  switch (kind) {
    case "literal":
      return { kind: "literal", value: readStr(raw, "value") ?? "" };
    case "state_var": {
      const sourceType = readLiteral(raw.sourceType, [
        "store",
        "local",
      ] as const);
      return {
        kind: "state_var",
        stateKey: readStr(raw, "stateKey") ?? "",
        ...(sourceType !== undefined ? { sourceType } : {}),
        ...(readStr(raw, "storeNodeId") !== undefined
          ? { storeNodeId: readStr(raw, "storeNodeId") }
          : {}),
        ...(readStr(raw, "storeName") !== undefined
          ? { storeName: readStr(raw, "storeName") }
          : {}),
        ...(readStr(raw, "fieldPath") !== undefined
          ? { fieldPath: readStr(raw, "fieldPath") }
          : {}),
      };
    }
    case "prev_response":
      return {
        kind: "prev_response",
        stepId: readStr(raw, "stepId") ?? "",
        fieldPath: readStr(raw, "fieldPath") ?? "",
      };
    case "user_input":
      return { kind: "user_input", fieldName: readStr(raw, "fieldName") ?? "" };
    case "route_param":
      return { kind: "route_param", paramName: readStr(raw, "paramName") ?? "" };
    case "query_param":
      return { kind: "query_param", paramName: readStr(raw, "paramName") ?? "" };
    case "session_storage":
      return { kind: "session_storage", key: readStr(raw, "key") ?? "" };
    case "event_target": {
      const targetRef = readLiteral(raw.targetRef, [
        "currentTarget",
        "target",
        "event",
      ] as const);
      return {
        kind: "event_target",
        ...(targetRef !== undefined ? { targetRef } : {}),
        propPath: readStr(raw, "propPath") ?? "value",
      };
    }
    case "local_storage":
      return { kind: "local_storage", key: readStr(raw, "key") ?? "" };
    case "cookie":
      return { kind: "cookie", cookieName: readStr(raw, "cookieName") ?? "" };
    case "auth_token": {
      const tokenType = readLiteral(raw.tokenType, [
        "session",
        "cookie",
        "local_storage",
      ] as const);
      return {
        kind: "auth_token",
        ...(tokenType !== undefined ? { tokenType } : {}),
      };
    }
    case "realtime_payload":
      return {
        kind: "realtime_payload",
        ...(readStr(raw, "fieldPath") !== undefined
          ? { fieldPath: readStr(raw, "fieldPath") }
          : {}),
      };
    default:
      return { kind: "literal", value: readStr(raw, "value") ?? "" };
  }
}

function toRequestBinding(raw: unknown): ConvexRequestBinding | undefined {
  if (!isRecord(raw)) return undefined;
  const slot =
    readLiteral(raw.slot, [
      "header",
      "path_param",
      "query_param",
      "body",
    ] as const) ?? "body";
  return {
    id: readStr(raw, "id") ?? "",
    slot,
    targetField: readStr(raw, "targetField") ?? "",
    source: toFieldSource(raw.source),
  };
}

function toStoreActionBinding(
  raw: unknown,
): ConvexStoreActionBinding | undefined {
  if (!isRecord(raw)) return undefined;
  const actionType = readLiteral(raw.actionType, [
    "set",
    "append",
    "prepend",
    "pop",
    "remove",
    "toggle",
    "increment",
    "decrement",
    "update",
    "reset",
    "populate",
    "custom",
    "mutate",
    "stream",
  ] as const);
  const updateSource = readLiteral(raw.updateSource, [
    "response",
    "response_property",
    "payload",
    "direct",
    "static",
    "full_message",
    "nested_property",
  ] as const);
  const parameterMappings = readStringRecord(raw, "parameterMappings");
  return {
    ...(readStr(raw, "id") !== undefined ? { id: readStr(raw, "id") } : {}),
    ...(readStr(raw, "storeNodeId") !== undefined
      ? { storeNodeId: readStr(raw, "storeNodeId") }
      : {}),
    ...(readStr(raw, "actionId") !== undefined
      ? { actionId: readStr(raw, "actionId") }
      : {}),
    ...(readStr(raw, "storeName") !== undefined
      ? { storeName: readStr(raw, "storeName") }
      : {}),
    ...(readStr(raw, "actionName") !== undefined
      ? { actionName: readStr(raw, "actionName") }
      : {}),
    ...(actionType !== undefined ? { actionType } : {}),
    ...(readStr(raw, "targetFieldId") !== undefined
      ? { targetFieldId: readStr(raw, "targetFieldId") }
      : {}),
    ...(readStr(raw, "targetFieldName") !== undefined
      ? { targetFieldName: readStr(raw, "targetFieldName") }
      : {}),
    ...(readStr(raw, "targetFieldType") !== undefined
      ? { targetFieldType: readStr(raw, "targetFieldType") }
      : {}),
    ...(updateSource !== undefined ? { updateSource } : {}),
    ...(readStr(raw, "valuePath") !== undefined
      ? { valuePath: readStr(raw, "valuePath") }
      : {}),
    ...(readStr(raw, "customValue") !== undefined
      ? { customValue: readStr(raw, "customValue") }
      : {}),
    ...(readStr(raw, "payloadExpr") !== undefined
      ? { payloadExpr: readStr(raw, "payloadExpr") }
      : {}),
    ...(parameterMappings !== undefined ? { parameterMappings } : {}),
  };
}

function toDesignStyleConfig(raw: unknown): ConvexStyleConfig | undefined {
  if (!isRecord(raw)) return undefined;
  const borderWidth = readLiteral(raw.borderWidth, ["0", "1", "2", "4"] as const);
  const shadow = readLiteral(raw.shadow, ["none", "sm", "md", "lg"] as const);
  const fontSize = readLiteral(raw.fontSize, [
    "xs",
    "sm",
    "base",
    "lg",
    "xl",
    "2xl",
    "3xl",
  ] as const);
  const fontWeight = readLiteral(raw.fontWeight, [
    "normal",
    "medium",
    "semibold",
    "bold",
  ] as const);
  const fontStyle = readLiteral(raw.fontStyle, ["normal", "italic"] as const);
  const textDecoration = readLiteral(raw.textDecoration, [
    "none",
    "underline",
    "line-through",
  ] as const);
  const textAlign = readLiteral(raw.textAlign, [
    "left",
    "center",
    "right",
  ] as const);
  let containerLayout: ConvexStyleConfig["containerLayout"];
  if (isRecord(raw.containerLayout)) {
    const mode =
      readLiteral(raw.containerLayout.mode, ["stack", "row", "grid"] as const) ??
      "stack";
    const align = readLiteral(raw.containerLayout.align, [
      "start",
      "center",
      "end",
      "stretch",
    ] as const);
    const justify = readLiteral(raw.containerLayout.justify, [
      "start",
      "center",
      "end",
      "between",
    ] as const);
    containerLayout = {
      mode,
      ...(readNum(raw.containerLayout, "gap") !== undefined
        ? { gap: readNum(raw.containerLayout, "gap") }
        : {}),
      ...(readNum(raw.containerLayout, "columns") !== undefined
        ? { columns: readNum(raw.containerLayout, "columns") }
        : {}),
      ...(align !== undefined ? { align } : {}),
      ...(justify !== undefined ? { justify } : {}),
    };
  }
  return {
    ...(readStr(raw, "background") !== undefined
      ? { background: readStr(raw, "background") }
      : {}),
    ...(readStr(raw, "textColor") !== undefined
      ? { textColor: readStr(raw, "textColor") }
      : {}),
    ...(readStr(raw, "borderColor") !== undefined
      ? { borderColor: readStr(raw, "borderColor") }
      : {}),
    ...(borderWidth !== undefined ? { borderWidth } : {}),
    ...(readStr(raw, "borderRadius") !== undefined
      ? { borderRadius: readStr(raw, "borderRadius") }
      : {}),
    ...(shadow !== undefined ? { shadow } : {}),
    ...(readStr(raw, "padding") !== undefined
      ? { padding: readStr(raw, "padding") }
      : {}),
    ...(fontSize !== undefined ? { fontSize } : {}),
    ...(fontWeight !== undefined ? { fontWeight } : {}),
    ...(fontStyle !== undefined ? { fontStyle } : {}),
    ...(textDecoration !== undefined ? { textDecoration } : {}),
    ...(textAlign !== undefined ? { textAlign } : {}),
    ...(readNum(raw, "opacity") !== undefined
      ? { opacity: readNum(raw, "opacity") }
      : {}),
    ...(readStr(raw, "customClassName") !== undefined
      ? { customClassName: readStr(raw, "customClassName") }
      : {}),
    ...(containerLayout !== undefined ? { containerLayout } : {}),
  };
}

function toVisibilityRule(raw: unknown): ConvexVisibilityRule | undefined {
  if (!isRecord(raw)) return undefined;
  const mode = readLiteral(raw.mode, [
    "always",
    "state_truthy",
    "state_falsy",
    "equals",
    "not_equals",
    "expression",
  ] as const);
  if (!mode) return undefined;
  return {
    mode,
    ...(readStr(raw, "stateName") !== undefined
      ? { stateName: readStr(raw, "stateName") }
      : {}),
    ...(readStr(raw, "storeName") !== undefined
      ? { storeName: readStr(raw, "storeName") }
      : {}),
    ...(readStr(raw, "compareValue") !== undefined
      ? { compareValue: readStr(raw, "compareValue") }
      : {}),
    ...(readStr(raw, "expression") !== undefined
      ? { expression: readStr(raw, "expression") }
      : {}),
    ...(readBool(raw, "studioHidden") !== undefined
      ? { studioHidden: readBool(raw, "studioHidden") }
      : {}),
  };
}

function toMotionPreset(raw: unknown): ConvexMotionPreset | undefined {
  if (!isRecord(raw)) return undefined;
  const preset = readLiteral(raw.preset, [
    "none",
    "fade",
    "slide-up",
    "slide-down",
    "slide-left",
    "slide-right",
    "scale",
    "hover-lift",
    "spring",
  ] as const);
  if (!preset) return undefined;
  return {
    preset,
    ...(readNum(raw, "durationMs") !== undefined
      ? { durationMs: readNum(raw, "durationMs") }
      : {}),
    ...(readNum(raw, "delayMs") !== undefined
      ? { delayMs: readNum(raw, "delayMs") }
      : {}),
    ...(readNum(raw, "hoverScale") !== undefined
      ? { hoverScale: readNum(raw, "hoverScale") }
      : {}),
    ...(readNum(raw, "tapScale") !== undefined
      ? { tapScale: readNum(raw, "tapScale") }
      : {}),
    ...(readBool(raw, "animatePresence") !== undefined
      ? { animatePresence: readBool(raw, "animatePresence") }
      : {}),
  };
}

function toOverlayConfig(raw: unknown): ConvexOverlayConfig | undefined {
  if (!isRecord(raw)) return undefined;
  const side = readLiteral(raw.side, [
    "top",
    "right",
    "bottom",
    "left",
  ] as const);
  const size = readLiteral(raw.size, ["sm", "md", "lg", "xl"] as const);
  return {
    ...(readStr(raw, "triggerLabel") !== undefined
      ? { triggerLabel: readStr(raw, "triggerLabel") }
      : {}),
    ...(readStr(raw, "title") !== undefined
      ? { title: readStr(raw, "title") }
      : {}),
    ...(readStr(raw, "description") !== undefined
      ? { description: readStr(raw, "description") }
      : {}),
    ...(side !== undefined ? { side } : {}),
    ...(size !== undefined ? { size } : {}),
  };
}

function toComponentElement(raw: unknown): ConvexComponentElement | undefined {
  if (!isRecord(raw)) return undefined;
  const valueSourceType = readLiteral(raw.valueSourceType, [
    "store",
    "local",
  ] as const);
  const stackTier = readLiteral(raw.stackTier, [
    "flow",
    "elevated",
    "sticky",
    "overlay",
    "toast",
  ] as const);
  const interactionKind = readLiteral(raw.interactionKind, [
    "flow",
    "expandable",
    "overlay",
    "conditional",
  ] as const);
  const grid =
    raw.grid !== undefined
      ? gridPlacementSchema.safeParse(raw.grid).data
      : undefined;
  const style = toDesignStyleConfig(raw.style);
  const visibilityRule = toVisibilityRule(raw.visibilityRule);
  const motionPreset = toMotionPreset(raw.motionPreset);
  return {
    id: readStr(raw, "id") ?? "",
    name: readStr(raw, "name") ?? "",
    elementType: readStr(raw, "elementType") ?? "text",
    ...(readStr(raw, "label") !== undefined ? { label: readStr(raw, "label") } : {}),
    ...(readStr(raw, "placeholder") !== undefined
      ? { placeholder: readStr(raw, "placeholder") }
      : {}),
    ...(readStr(raw, "variant") !== undefined
      ? { variant: readStr(raw, "variant") }
      : {}),
    ...(readStr(raw, "valueStateName") !== undefined
      ? { valueStateName: readStr(raw, "valueStateName") }
      : {}),
    ...(readStr(raw, "valueStateId") !== undefined
      ? { valueStateId: readStr(raw, "valueStateId") }
      : {}),
    ...(valueSourceType !== undefined ? { valueSourceType } : {}),
    ...(readStr(raw, "valueStoreName") !== undefined
      ? { valueStoreName: readStr(raw, "valueStoreName") }
      : {}),
    ...(readStr(raw, "disabledStateName") !== undefined
      ? { disabledStateName: readStr(raw, "disabledStateName") }
      : {}),
    ...(readStr(raw, "disabledStoreName") !== undefined
      ? { disabledStoreName: readStr(raw, "disabledStoreName") }
      : {}),
    ...(readStr(raw, "loadingStateName") !== undefined
      ? { loadingStateName: readStr(raw, "loadingStateName") }
      : {}),
    ...(readStr(raw, "loadingStoreName") !== undefined
      ? { loadingStoreName: readStr(raw, "loadingStoreName") }
      : {}),
    ...(readStr(raw, "triggerEvent") !== undefined
      ? { triggerEvent: readStr(raw, "triggerEvent") }
      : {}),
    ...(readStr(raw, "actionId") !== undefined
      ? { actionId: readStr(raw, "actionId") }
      : {}),
    ...(readStr(raw, "actionName") !== undefined
      ? { actionName: readStr(raw, "actionName") }
      : {}),
    ...(readStr(raw, "description") !== undefined
      ? { description: readStr(raw, "description") }
      : {}),
    ...(raw.propMappings !== undefined ? { propMappings: raw.propMappings } : {}),
    ...(grid !== undefined ? { grid } : {}),
    ...(style !== undefined ? { style } : {}),
    ...(stackTier !== undefined ? { stackTier } : {}),
    ...(readNum(raw, "zOrder") !== undefined ? { zOrder: readNum(raw, "zOrder") } : {}),
    ...(interactionKind !== undefined ? { interactionKind } : {}),
    ...(visibilityRule !== undefined ? { visibilityRule } : {}),
    ...(motionPreset !== undefined ? { motionPreset } : {}),
    ...(readBool(raw, "locked") !== undefined
      ? { locked: readBool(raw, "locked") }
      : {}),
    ...(readStr(raw, "customComponentId") !== undefined
      ? { customComponentId: readStr(raw, "customComponentId") }
      : {}),
  };
}

function toExpandableConfig(raw: unknown): ConvexExpandableConfig | undefined {
  if (!isRecord(raw)) return undefined;
  const items = Array.isArray(raw.items)
    ? raw.items
        .filter(isRecord)
        .map((it) => {
          const els = Array.isArray(it.elements)
            ? it.elements
                .map(toComponentElement)
                .filter((x): x is ConvexComponentElement => x !== undefined)
                .map((el) => ({
                  id: el.id,
                  name: el.name,
                  elementType: el.elementType,
                  ...(el.label !== undefined ? { label: el.label } : {}),
                  ...(el.placeholder !== undefined
                    ? { placeholder: el.placeholder }
                    : {}),
                  ...(el.variant !== undefined ? { variant: el.variant } : {}),
                  ...(el.valueStateName !== undefined
                    ? { valueStateName: el.valueStateName }
                    : {}),
                  ...(el.valueSourceType !== undefined
                    ? { valueSourceType: el.valueSourceType }
                    : {}),
                  ...(el.valueStoreName !== undefined
                    ? { valueStoreName: el.valueStoreName }
                    : {}),
                  ...(el.actionId !== undefined ? { actionId: el.actionId } : {}),
                  ...(el.actionName !== undefined
                    ? { actionName: el.actionName }
                    : {}),
                  ...(el.triggerEvent !== undefined
                    ? { triggerEvent: el.triggerEvent }
                    : {}),
                  ...(el.disabledStateName !== undefined
                    ? { disabledStateName: el.disabledStateName }
                    : {}),
                  ...(el.disabledStoreName !== undefined
                    ? { disabledStoreName: el.disabledStoreName }
                    : {}),
                  ...(el.style !== undefined ? { style: el.style } : {}),
                }))
            : undefined;
          return {
            id: readStr(it, "id") ?? "",
            label: readStr(it, "label") ?? "",
            ...(readStr(it, "content") !== undefined
              ? { content: readStr(it, "content") }
              : {}),
            ...(els !== undefined ? { elements: els } : {}),
          };
        })
    : undefined;
  return {
    ...(readBool(raw, "defaultExpanded") !== undefined
      ? { defaultExpanded: readBool(raw, "defaultExpanded") }
      : {}),
    ...(readStr(raw, "defaultActiveTabId") !== undefined
      ? { defaultActiveTabId: readStr(raw, "defaultActiveTabId") }
      : {}),
    ...(items !== undefined ? { items } : {}),
  };
}

export function toConvexComponentBinding(
  raw: unknown,
): ConvexComponentBindingPayload {
  const rec = isRecord(raw) ? raw : {};
  const valueSourceType = readLiteral(rec.valueSourceType, [
    "store",
    "local",
  ] as const);
  const stackTier = readLiteral(rec.stackTier, [
    "flow",
    "elevated",
    "sticky",
    "overlay",
    "toast",
  ] as const);
  const interactionKind = readLiteral(rec.interactionKind, [
    "flow",
    "expandable",
    "overlay",
    "conditional",
  ] as const);
  const elements = Array.isArray(rec.elements)
    ? rec.elements
        .map(toComponentElement)
        .filter((x): x is ConvexComponentElement => x !== undefined)
    : undefined;
  const grid =
    rec.grid !== undefined
      ? gridPlacementSchema.safeParse(rec.grid).data
      : undefined;
  const style = toDesignStyleConfig(rec.style);
  const visibilityRule = toVisibilityRule(rec.visibilityRule);
  const motionPreset = toMotionPreset(rec.motionPreset);
  const overlayConfig = toOverlayConfig(rec.overlayConfig);
  const expandableConfig = toExpandableConfig(rec.expandableConfig);
  return {
    id: readStr(rec, "id") ?? "",
    name: readStr(rec, "name") ?? "",
    componentType: readStr(rec, "componentType") ?? "card",
    ...(readStr(rec, "label") !== undefined ? { label: readStr(rec, "label") } : {}),
    ...(readStr(rec, "variant") !== undefined
      ? { variant: readStr(rec, "variant") }
      : {}),
    ...(readStr(rec, "valueStateName") !== undefined
      ? { valueStateName: readStr(rec, "valueStateName") }
      : {}),
    ...(readStr(rec, "valueStateId") !== undefined
      ? { valueStateId: readStr(rec, "valueStateId") }
      : {}),
    ...(valueSourceType !== undefined ? { valueSourceType } : {}),
    ...(readStr(rec, "valueStoreName") !== undefined
      ? { valueStoreName: readStr(rec, "valueStoreName") }
      : {}),
    ...(readStr(rec, "disabledStateName") !== undefined
      ? { disabledStateName: readStr(rec, "disabledStateName") }
      : {}),
    ...(readStr(rec, "disabledStoreName") !== undefined
      ? { disabledStoreName: readStr(rec, "disabledStoreName") }
      : {}),
    ...(readStr(rec, "loadingStateName") !== undefined
      ? { loadingStateName: readStr(rec, "loadingStateName") }
      : {}),
    ...(readStr(rec, "loadingStoreName") !== undefined
      ? { loadingStoreName: readStr(rec, "loadingStoreName") }
      : {}),
    ...(readStr(rec, "triggerEvent") !== undefined
      ? { triggerEvent: readStr(rec, "triggerEvent") }
      : {}),
    ...(readStr(rec, "actionId") !== undefined
      ? { actionId: readStr(rec, "actionId") }
      : {}),
    ...(readStr(rec, "actionName") !== undefined
      ? { actionName: readStr(rec, "actionName") }
      : {}),
    ...(readStr(rec, "description") !== undefined
      ? { description: readStr(rec, "description") }
      : {}),
    ...(rec.propMappings !== undefined ? { propMappings: rec.propMappings } : {}),
    ...(elements !== undefined ? { elements } : {}),
    ...(grid !== undefined ? { grid } : {}),
    ...(style !== undefined ? { style } : {}),
    ...(stackTier !== undefined ? { stackTier } : {}),
    ...(readNum(rec, "zOrder") !== undefined ? { zOrder: readNum(rec, "zOrder") } : {}),
    ...(interactionKind !== undefined ? { interactionKind } : {}),
    ...(visibilityRule !== undefined ? { visibilityRule } : {}),
    ...(motionPreset !== undefined ? { motionPreset } : {}),
    ...(overlayConfig !== undefined ? { overlayConfig } : {}),
    ...(expandableConfig !== undefined ? { expandableConfig } : {}),
    ...(readBool(rec, "locked") !== undefined
      ? { locked: readBool(rec, "locked") }
      : {}),
    ...(readStr(rec, "customComponentId") !== undefined
      ? { customComponentId: readStr(rec, "customComponentId") }
      : {}),
  };
}

export function toConvexPageStateObject(
  raw: unknown,
): ConvexPageStateObjectPayload {
  const rec = isRecord(raw) ? raw : {};
  const sourceType = readLiteral(rec.sourceType, ["store", "hook"] as const);
  const hookScope = readLiteral(rec.hookScope, ["app", "zone"] as const);
  const itemSchema = Array.isArray(rec.itemSchema)
    ? rec.itemSchema
        .filter(isRecord)
        .map((it) => ({
          name: readStr(it, "name") ?? "",
          type: readStr(it, "type") ?? "string",
        }))
    : undefined;
  return {
    id: readStr(rec, "id") ?? "",
    name: readStr(rec, "name") ?? "",
    type: readStr(rec, "type") ?? "string",
    ...(rec.defaultValue !== undefined ? { defaultValue: rec.defaultValue } : {}),
    ...(sourceType !== undefined ? { sourceType } : {}),
    ...(readStr(rec, "storeId") !== undefined
      ? { storeId: readStr(rec, "storeId") }
      : {}),
    ...(readStr(rec, "storeNodeId") !== undefined
      ? { storeNodeId: readStr(rec, "storeNodeId") }
      : {}),
    ...(readStr(rec, "storeName") !== undefined
      ? { storeName: readStr(rec, "storeName") }
      : {}),
    ...(readStr(rec, "fieldId") !== undefined
      ? { fieldId: readStr(rec, "fieldId") }
      : {}),
    ...(readStr(rec, "storeFieldId") !== undefined
      ? { storeFieldId: readStr(rec, "storeFieldId") }
      : {}),
    ...(readStr(rec, "hookNodeId") !== undefined
      ? { hookNodeId: readStr(rec, "hookNodeId") }
      : {}),
    ...(readStr(rec, "hookId") !== undefined
      ? { hookId: readStr(rec, "hookId") }
      : {}),
    ...(readStr(rec, "hookName") !== undefined
      ? { hookName: readStr(rec, "hookName") }
      : {}),
    ...(hookScope !== undefined ? { hookScope } : {}),
    ...(readStr(rec, "hookType") !== undefined
      ? { hookType: readStr(rec, "hookType") }
      : {}),
    ...(readStr(rec, "customTypeId") !== undefined
      ? { customTypeId: readStr(rec, "customTypeId") }
      : {}),
    ...(readStr(rec, "customTypeGroupId") !== undefined
      ? { customTypeGroupId: readStr(rec, "customTypeGroupId") }
      : {}),
    ...(readStr(rec, "description") !== undefined
      ? { description: readStr(rec, "description") }
      : {}),
    ...(rec.renderConfig !== undefined ? { renderConfig: rec.renderConfig } : {}),
    ...(readStr(rec, "itemKeyField") !== undefined
      ? { itemKeyField: readStr(rec, "itemKeyField") }
      : {}),
    ...(itemSchema !== undefined ? { itemSchema } : {}),
    ...(Array.isArray(rec.itemEvents) ? { itemEvents: rec.itemEvents } : {}),
    ...(readBool(rec, "isArray") !== undefined
      ? { isArray: readBool(rec, "isArray") }
      : {}),
    ...(readStr(rec, "scope") !== undefined ? { scope: readStr(rec, "scope") } : {}),
    ...(readNum(rec, "order") !== undefined ? { order: readNum(rec, "order") } : {}),
    ...(readStr(rec, "suggestedComponent") !== undefined
      ? { suggestedComponent: readStr(rec, "suggestedComponent") }
      : {}),
  };
}

export function toConvexHookRef(raw: unknown): ConvexHookRefPayload {
  const rec = isRecord(raw) ? raw : {};
  const hookScope = readLiteral(rec.hookScope, ["app", "zone"] as const);
  return {
    hookNodeId: readStr(rec, "hookNodeId") ?? "",
    hookId: readStr(rec, "hookId") ?? "",
    ...(readStr(rec, "hookName") !== undefined
      ? { hookName: readStr(rec, "hookName") }
      : {}),
    ...(readStr(rec, "hookType") !== undefined
      ? { hookType: readStr(rec, "hookType") }
      : {}),
    ...(hookScope !== undefined ? { hookScope } : {}),
  };
}

const baseHookItemZodSchema = hookItemSchema.omit({
  actionSteps: true,
  cleanupSteps: true,
});

export function toConvexHookItem(raw: unknown): ConvexHookItemPayload {
  const rec = isRecord(raw) ? raw : {};
  const parsed = baseHookItemZodSchema.safeParse(rec);
  const base = parsed.success
    ? parsed.data
    : {
        id: readStr(rec, "id") ?? "",
        name: readStr(rec, "name") ?? "",
        hookType: "custom" as const,
      };
  return {
    ...base,
    ...(Array.isArray(rec.actionSteps) ? { actionSteps: rec.actionSteps } : {}),
    ...(Array.isArray(rec.cleanupSteps) ? { cleanupSteps: rec.cleanupSteps } : {}),
  };
}

export function toConvexWebPageAction(raw: unknown): ConvexWebPageEventPayload {
  const rec = isRecord(raw) ? raw : {};
  const navigationType = readLiteral(rec.navigationType, [
    "link",
    "router",
  ] as const);
  const navigationCondition = readLiteral(rec.navigationCondition, [
    "direct",
    "on_success",
    "on_condition",
    "on_error",
  ] as const);
  const requestBodyMode = readLiteral(rec.requestBodyMode, [
    "field_builder",
    "raw_json",
  ] as const);
  const renderMode = readLiteral(rec.renderMode, [
    "server",
    "client",
  ] as const);
  const headers = toParameters(rec.headers);
  const pathParams = toParameters(rec.pathParams);
  const queryParams = toParameters(rec.queryParams);
  const requestBody = toRequestBody(rec.requestBody);
  const storeActionBinding = toStoreActionBinding(rec.storeActionBinding);
  const storeActionBindings = Array.isArray(rec.storeActionBindings)
    ? rec.storeActionBindings
        .map(toStoreActionBinding)
        .filter((x): x is ConvexStoreActionBinding => x !== undefined)
    : undefined;

  let sseConfig: ConvexWebPageEventPayload["sseConfig"];
  if (isRecord(rec.sseConfig)) {
    const eventFilters = readStrArr(rec.sseConfig, "eventFilters");
    sseConfig = {
      ...(readStr(rec.sseConfig, "reconnectStrategy") !== undefined
        ? { reconnectStrategy: readStr(rec.sseConfig, "reconnectStrategy") }
        : {}),
      ...(readNum(rec.sseConfig, "maxRetries") !== undefined
        ? { maxRetries: readNum(rec.sseConfig, "maxRetries") }
        : {}),
      ...(readNum(rec.sseConfig, "retryDelayMs") !== undefined
        ? { retryDelayMs: readNum(rec.sseConfig, "retryDelayMs") }
        : {}),
      ...(eventFilters !== undefined ? { eventFilters } : {}),
      ...(readBool(rec.sseConfig, "withCredentials") !== undefined
        ? { withCredentials: readBool(rec.sseConfig, "withCredentials") }
        : {}),
    };
  }

  let wsConfig: ConvexWebPageEventPayload["wsConfig"];
  if (isRecord(rec.wsConfig)) {
    wsConfig = {
      ...(readStr(rec.wsConfig, "payloadFormat") !== undefined
        ? { payloadFormat: readStr(rec.wsConfig, "payloadFormat") }
        : {}),
      ...(readNum(rec.wsConfig, "heartbeatIntervalMs") !== undefined
        ? { heartbeatIntervalMs: readNum(rec.wsConfig, "heartbeatIntervalMs") }
        : {}),
      ...(readBool(rec.wsConfig, "autoReconnect") !== undefined
        ? { autoReconnect: readBool(rec.wsConfig, "autoReconnect") }
        : {}),
    };
  }

  let webRtcConfig: ConvexWebPageEventPayload["webRtcConfig"];
  if (isRecord(rec.webRtcConfig)) {
    webRtcConfig = {
      ...(readStr(rec.webRtcConfig, "signalingServerUrl") !== undefined
        ? { signalingServerUrl: readStr(rec.webRtcConfig, "signalingServerUrl") }
        : {}),
      ...(readStr(rec.webRtcConfig, "peerRole") !== undefined
        ? { peerRole: readStr(rec.webRtcConfig, "peerRole") }
        : {}),
      ...(readBool(rec.webRtcConfig, "audioConstraints") !== undefined
        ? { audioConstraints: readBool(rec.webRtcConfig, "audioConstraints") }
        : {}),
      ...(readBool(rec.webRtcConfig, "videoConstraints") !== undefined
        ? { videoConstraints: readBool(rec.webRtcConfig, "videoConstraints") }
        : {}),
      ...(readBool(rec.webRtcConfig, "dataChannel") !== undefined
        ? { dataChannel: readBool(rec.webRtcConfig, "dataChannel") }
        : {}),
    };
  }

  let pollingConfig: ConvexWebPageEventPayload["pollingConfig"];
  if (isRecord(rec.pollingConfig)) {
    pollingConfig = {
      ...(readNum(rec.pollingConfig, "intervalMs") !== undefined
        ? { intervalMs: readNum(rec.pollingConfig, "intervalMs") }
        : {}),
      ...(readNum(rec.pollingConfig, "maxRounds") !== undefined
        ? { maxRounds: readNum(rec.pollingConfig, "maxRounds") }
        : {}),
      ...(readBool(rec.pollingConfig, "stopOnError") !== undefined
        ? { stopOnError: readBool(rec.pollingConfig, "stopOnError") }
        : {}),
    };
  }

  let storageOperationBinding: ConvexWebPageEventPayload["storageOperationBinding"];
  if (isRecord(rec.storageOperationBinding)) {
    const b = rec.storageOperationBinding;
    storageOperationBinding = {
      ...(readStr(b, "storageNodeId") !== undefined
        ? { storageNodeId: readStr(b, "storageNodeId") }
        : {}),
      ...(readStr(b, "bucketId") !== undefined
        ? { bucketId: readStr(b, "bucketId") }
        : {}),
      ...(readStr(b, "operationName") !== undefined
        ? { operationName: readStr(b, "operationName") }
        : {}),
      ...(readStr(b, "refNodeId") !== undefined
        ? { refNodeId: readStr(b, "refNodeId") }
        : {}),
      ...(readStr(b, "endpointId") !== undefined
        ? { endpointId: readStr(b, "endpointId") }
        : {}),
      ...(readStr(b, "serviceNodeId") !== undefined
        ? { serviceNodeId: readStr(b, "serviceNodeId") }
        : {}),
    };
  }

  let uploadAcceptedMimeTypes: ConvexWebPageEventPayload["uploadAcceptedMimeTypes"];
  if (typeof rec.uploadAcceptedMimeTypes === "string") {
    uploadAcceptedMimeTypes = rec.uploadAcceptedMimeTypes;
  } else if (Array.isArray(rec.uploadAcceptedMimeTypes)) {
    uploadAcceptedMimeTypes = rec.uploadAcceptedMimeTypes.filter(
      (x): x is string => typeof x === "string",
    );
  }

  let pathParamBindings: ConvexWebPageEventPayload["pathParamBindings"];
  if (Array.isArray(rec.pathParamBindings)) {
    pathParamBindings = rec.pathParamBindings
      .filter(isRecord)
      .map((item) => ({
        paramName: readStr(item, "paramName") ?? "",
        source: toFieldSource(item.source),
      }));
  } else if (isRecord(rec.pathParamBindings)) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(rec.pathParamBindings)) {
      if (typeof v === "string") out[k] = v;
    }
    pathParamBindings = out;
  }

  let queryParamBindings: ConvexWebPageEventPayload["queryParamBindings"];
  if (Array.isArray(rec.queryParamBindings)) {
    queryParamBindings = rec.queryParamBindings
      .filter(isRecord)
      .map((item) => ({
        key: readStr(item, "key") ?? "",
        source: toFieldSource(item.source),
      }));
  } else if (isRecord(rec.queryParamBindings)) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(rec.queryParamBindings)) {
      if (typeof v === "string") out[k] = v;
    }
    queryParamBindings = out;
  }

  let eventHandlerConfig: ConvexWebPageEventPayload["eventHandlerConfig"];
  if (isRecord(rec.eventHandlerConfig)) {
    const eh = rec.eventHandlerConfig;
    const defaultTargetRef = readLiteral(eh.defaultTargetRef, [
      "currentTarget",
      "target",
      "event",
    ] as const);
    const keyFilter = readStrArr(eh, "keyFilter");
    let modifiers: NonNullable<
      ConvexWebPageEventPayload["eventHandlerConfig"]
    >["modifiers"];
    if (isRecord(eh.modifiers)) {
      modifiers = {
        ...(readBool(eh.modifiers, "ctrl") !== undefined
          ? { ctrl: readBool(eh.modifiers, "ctrl") }
          : {}),
        ...(readBool(eh.modifiers, "meta") !== undefined
          ? { meta: readBool(eh.modifiers, "meta") }
          : {}),
        ...(readBool(eh.modifiers, "shift") !== undefined
          ? { shift: readBool(eh.modifiers, "shift") }
          : {}),
        ...(readBool(eh.modifiers, "alt") !== undefined
          ? { alt: readBool(eh.modifiers, "alt") }
          : {}),
        ...(readBool(eh.modifiers, "exact") !== undefined
          ? { exact: readBool(eh.modifiers, "exact") }
          : {}),
      };
    }
    eventHandlerConfig = {
      ...(readBool(eh, "preventDefault") !== undefined
        ? { preventDefault: readBool(eh, "preventDefault") }
        : {}),
      ...(readBool(eh, "stopPropagation") !== undefined
        ? { stopPropagation: readBool(eh, "stopPropagation") }
        : {}),
      ...(readBool(eh, "stopImmediatePropagation") !== undefined
        ? { stopImmediatePropagation: readBool(eh, "stopImmediatePropagation") }
        : {}),
      ...(readBool(eh, "capture") !== undefined
        ? { capture: readBool(eh, "capture") }
        : {}),
      ...(readBool(eh, "passive") !== undefined
        ? { passive: readBool(eh, "passive") }
        : {}),
      ...(readBool(eh, "once") !== undefined ? { once: readBool(eh, "once") } : {}),
      ...(readBool(eh, "onlySelf") !== undefined
        ? { onlySelf: readBool(eh, "onlySelf") }
        : {}),
      ...(readBool(eh, "primaryButtonOnly") !== undefined
        ? { primaryButtonOnly: readBool(eh, "primaryButtonOnly") }
        : {}),
      ...(readBool(eh, "ignoreWhilePending") !== undefined
        ? { ignoreWhilePending: readBool(eh, "ignoreWhilePending") }
        : {}),
      ...(readBool(eh, "ignoreComposing") !== undefined
        ? { ignoreComposing: readBool(eh, "ignoreComposing") }
        : {}),
      ...(keyFilter !== undefined ? { keyFilter } : {}),
      ...(modifiers !== undefined ? { modifiers } : {}),
      ...(defaultTargetRef !== undefined ? { defaultTargetRef } : {}),
    };
  }

  let intervalConfig: ConvexWebPageEventPayload["intervalConfig"];
  if (isRecord(rec.intervalConfig)) {
    intervalConfig = {
      intervalMs: readNum(rec.intervalConfig, "intervalMs") ?? 5000,
      ...(readBool(rec.intervalConfig, "runImmediately") !== undefined
        ? { runImmediately: readBool(rec.intervalConfig, "runImmediately") }
        : {}),
    };
  }

  let paramChangeConfig: ConvexWebPageEventPayload["paramChangeConfig"];
  if (isRecord(rec.paramChangeConfig)) {
    const watchPathParams = readStrArr(rec.paramChangeConfig, "watchPathParams");
    const watchQueryParams = readStrArr(
      rec.paramChangeConfig,
      "watchQueryParams",
    );
    paramChangeConfig = {
      ...(watchPathParams !== undefined ? { watchPathParams } : {}),
      ...(watchQueryParams !== undefined ? { watchQueryParams } : {}),
    };
  }

  let effectConfig: ConvexWebPageEventPayload["effectConfig"];
  if (isRecord(rec.effectConfig)) {
    const dependencies = readStrArr(rec.effectConfig, "dependencies");
    const variableMappings = Array.isArray(rec.effectConfig.variableMappings)
      ? rec.effectConfig.variableMappings
          .filter(isRecord)
          .map((m) => ({
            id: readStr(m, "id") ?? "",
            source:
              readLiteral(m.source, [
                "section_state",
                "store",
                "param",
                "custom",
              ] as const) ?? "custom",
            variableName: readStr(m, "variableName") ?? "",
            ...(readStr(m, "displayName") !== undefined
              ? { displayName: readStr(m, "displayName") }
              : {}),
            ...(readStr(m, "varType") !== undefined
              ? { varType: readStr(m, "varType") }
              : {}),
            ...(readStr(m, "sectionId") !== undefined
              ? { sectionId: readStr(m, "sectionId") }
              : {}),
            ...(readStr(m, "sectionName") !== undefined
              ? { sectionName: readStr(m, "sectionName") }
              : {}),
            ...(readStr(m, "storeId") !== undefined
              ? { storeId: readStr(m, "storeId") }
              : {}),
            ...(readStr(m, "storeName") !== undefined
              ? { storeName: readStr(m, "storeName") }
              : {}),
            ...(readStr(m, "paramKey") !== undefined
              ? { paramKey: readStr(m, "paramKey") }
              : {}),
          }))
      : undefined;
    effectConfig = {
      ...(dependencies !== undefined ? { dependencies } : {}),
      ...(variableMappings !== undefined ? { variableMappings } : {}),
      ...(readNum(rec.effectConfig, "debounceMs") !== undefined
        ? { debounceMs: readNum(rec.effectConfig, "debounceMs") }
        : {}),
    };
  }

  let timingConfig: ConvexWebPageEventPayload["timingConfig"];
  if (isRecord(rec.timingConfig)) {
    timingConfig = {
      mode:
        readLiteral(rec.timingConfig.mode, [
          "none",
          "debounce",
          "throttle",
        ] as const) ?? "none",
      delayMs: readNum(rec.timingConfig, "delayMs") ?? 300,
    };
  }

  let unmountConfig: ConvexWebPageEventPayload["unmountConfig"];
  if (isRecord(rec.unmountConfig)) {
    const scope = readLiteral(rec.unmountConfig.scope, [
      "page",
      "section",
    ] as const);
    const resetStoreNodeIds = readStrArr(
      rec.unmountConfig,
      "resetStoreNodeIds",
    );
    unmountConfig = {
      ...(scope !== undefined ? { scope } : {}),
      ...(readBool(rec.unmountConfig, "keepalive") !== undefined
        ? { keepalive: readBool(rec.unmountConfig, "keepalive") }
        : {}),
      ...(resetStoreNodeIds !== undefined ? { resetStoreNodeIds } : {}),
      ...(readStr(rec.unmountConfig, "triggerEndpointId") !== undefined
        ? { triggerEndpointId: readStr(rec.unmountConfig, "triggerEndpointId") }
        : {}),
    };
  }

  let mountConfig: ConvexWebPageEventPayload["mountConfig"];
  if (isRecord(rec.mountConfig)) {
    const strategy = readLiteral(rec.mountConfig.strategy, [
      "client",
      "ssr",
    ] as const);
    const cacheMode = readLiteral(rec.mountConfig.cacheMode, [
      "no-store",
      "force-cache",
      "revalidate",
    ] as const);
    mountConfig = {
      ...(strategy !== undefined ? { strategy } : {}),
      ...(cacheMode !== undefined ? { cacheMode } : {}),
      ...(readNum(rec.mountConfig, "revalidateSeconds") !== undefined
        ? { revalidateSeconds: readNum(rec.mountConfig, "revalidateSeconds") }
        : {}),
    };
  }

  const libraries = readStrArr(rec, "libraries");

  return {
    ...(readStr(rec, "id") !== undefined ? { id: readStr(rec, "id") } : {}),
    ...(readStr(rec, "name") !== undefined ? { name: readStr(rec, "name") } : {}),
    ...(readStr(rec, "event") !== undefined ? { event: readStr(rec, "event") } : {}),
    ...(readStr(rec, "url") !== undefined ? { url: readStr(rec, "url") } : {}),
    ...(readStr(rec, "method") !== undefined
      ? { method: readStr(rec, "method") }
      : {}),
    ...(readStr(rec, "schema") !== undefined
      ? { schema: readStr(rec, "schema") }
      : {}),
    ...(navigationType !== undefined ? { navigationType } : {}),
    ...(navigationCondition !== undefined ? { navigationCondition } : {}),
    ...(readStr(rec, "targetRoute") !== undefined
      ? { targetRoute: readStr(rec, "targetRoute") }
      : {}),
    ...(readStr(rec, "targetPageId") !== undefined
      ? { targetPageId: readStr(rec, "targetPageId") }
      : {}),
    ...(readStr(rec, "conditionCode") !== undefined
      ? { conditionCode: readStr(rec, "conditionCode") }
      : {}),
    ...(readStr(rec, "targetNodeId") !== undefined
      ? { targetNodeId: readStr(rec, "targetNodeId") }
      : {}),
    ...(readStr(rec, "targetEndpointId") !== undefined
      ? { targetEndpointId: readStr(rec, "targetEndpointId") }
      : {}),
    ...(readStr(rec, "targetServiceId") !== undefined
      ? { targetServiceId: readStr(rec, "targetServiceId") }
      : {}),
    ...(readStr(rec, "serviceNodeId") !== undefined
      ? { serviceNodeId: readStr(rec, "serviceNodeId") }
      : {}),
    ...(readStr(rec, "sourceServiceNodeId") !== undefined
      ? { sourceServiceNodeId: readStr(rec, "sourceServiceNodeId") }
      : {}),
    ...(readStr(rec, "sourceItemName") !== undefined
      ? { sourceItemName: readStr(rec, "sourceItemName") }
      : {}),
    ...(readStr(rec, "sourceEventId") !== undefined
      ? { sourceEventId: readStr(rec, "sourceEventId") }
      : {}),
    ...(readStr(rec, "sourceServiceLabel") !== undefined
      ? { sourceServiceLabel: readStr(rec, "sourceServiceLabel") }
      : {}),
    ...(readStr(rec, "endpointId") !== undefined
      ? { endpointId: readStr(rec, "endpointId") }
      : {}),
    ...(readStr(rec, "targetEventId") !== undefined
      ? { targetEventId: readStr(rec, "targetEventId") }
      : {}),
    ...(readStr(rec, "eventId") !== undefined
      ? { eventId: readStr(rec, "eventId") }
      : {}),
    ...(readBool(rec, "isLangGraph") !== undefined
      ? { isLangGraph: readBool(rec, "isLangGraph") }
      : {}),
    ...(readStr(rec, "langGraphTargetNodeId") !== undefined
      ? { langGraphTargetNodeId: readStr(rec, "langGraphTargetNodeId") }
      : {}),
    ...(readStr(rec, "type") !== undefined ? { type: readStr(rec, "type") } : {}),
    ...(readStr(rec, "actionType") !== undefined
      ? { actionType: readStr(rec, "actionType") }
      : {}),
    ...(readNum(rec, "order") !== undefined ? { order: readNum(rec, "order") } : {}),
    ...(readStr(rec, "payloadExpr") !== undefined
      ? { payloadExpr: readStr(rec, "payloadExpr") }
      : {}),
    ...(headers !== undefined ? { headers } : {}),
    ...(pathParams !== undefined ? { pathParams } : {}),
    ...(queryParams !== undefined ? { queryParams } : {}),
    ...(requestBody !== undefined ? { requestBody } : {}),
    ...(requestBodyMode !== undefined ? { requestBodyMode } : {}),
    ...(Array.isArray(rec.testCases) ? { testCases: rec.testCases } : {}),
    ...(readStr(rec, "description") !== undefined
      ? { description: readStr(rec, "description") }
      : {}),
    ...(readStr(rec, "uiPrompt") !== undefined
      ? { uiPrompt: readStr(rec, "uiPrompt") }
      : {}),
    ...(renderMode !== undefined ? { renderMode } : {}),
    ...(libraries !== undefined ? { libraries } : {}),
    ...(sseConfig !== undefined ? { sseConfig } : {}),
    ...(wsConfig !== undefined ? { wsConfig } : {}),
    ...(webRtcConfig !== undefined ? { webRtcConfig } : {}),
    ...(pollingConfig !== undefined ? { pollingConfig } : {}),
    ...(storeActionBinding !== undefined ? { storeActionBinding } : {}),
    ...(storeActionBindings !== undefined ? { storeActionBindings } : {}),
    ...(storageOperationBinding !== undefined
      ? { storageOperationBinding }
      : {}),
    ...(readStr(rec, "storageNodeId") !== undefined
      ? { storageNodeId: readStr(rec, "storageNodeId") }
      : {}),
    ...(readStr(rec, "uploadBucketId") !== undefined
      ? { uploadBucketId: readStr(rec, "uploadBucketId") }
      : {}),
    ...(readNum(rec, "uploadMaxFileSizeMb") !== undefined
      ? { uploadMaxFileSizeMb: readNum(rec, "uploadMaxFileSizeMb") }
      : {}),
    ...(uploadAcceptedMimeTypes !== undefined
      ? { uploadAcceptedMimeTypes }
      : {}),
    ...(readStr(rec, "eventType") !== undefined
      ? { eventType: readStr(rec, "eventType") }
      : {}),
    ...(Array.isArray(rec.actionSteps) ? { actionSteps: rec.actionSteps } : {}),
    ...(pathParamBindings !== undefined ? { pathParamBindings } : {}),
    ...(queryParamBindings !== undefined ? { queryParamBindings } : {}),
    ...(eventHandlerConfig !== undefined ? { eventHandlerConfig } : {}),
    ...(intervalConfig !== undefined ? { intervalConfig } : {}),
    ...(paramChangeConfig !== undefined ? { paramChangeConfig } : {}),
    ...(effectConfig !== undefined ? { effectConfig } : {}),
    ...(timingConfig !== undefined ? { timingConfig } : {}),
    ...(unmountConfig !== undefined ? { unmountConfig } : {}),
    ...(mountConfig !== undefined ? { mountConfig } : {}),
  };
}

export function toConvexRealtimeConnection(
  raw: unknown,
): ConvexRealtimeConnectionPayload {
  const rec = isRecord(raw) ? raw : {};
  const protocol =
    readLiteral(rec.protocol, [
      "SSE",
      "WEBSOCKET",
      "WEBRTC",
      "POLLING",
      "API_PUSH",
    ] as const) ?? "SSE";
  const mediaMode = readLiteral(rec.mediaMode, [
    "data",
    "audio",
    "video",
    "audio-video",
  ] as const);
  const peerRole = readLiteral(rec.peerRole, [
    "peer",
    "initiator",
    "responder",
  ] as const);
  const sourceItemType = readLiteral(rec.sourceItemType, [
    "endpoint",
    "event",
  ] as const);
  const storeActionBinding = toStoreActionBinding(rec.storeActionBinding);
  const storeActionBindings = Array.isArray(rec.storeActionBindings)
    ? rec.storeActionBindings
        .map(toStoreActionBinding)
        .filter((x): x is ConvexStoreActionBinding => x !== undefined)
    : undefined;
  const subscriptionBindings = Array.isArray(rec.subscriptionBindings)
    ? rec.subscriptionBindings
        .map(toRequestBinding)
        .filter((x): x is ConvexRequestBinding => x !== undefined)
    : undefined;
  const pathParamBindings = readStringRecord(rec, "pathParamBindings");
  const queryParamBindings = readStringRecord(rec, "queryParamBindings");
  const langGraphStreamModes = readStrArr(rec, "langGraphStreamModes");
  const langGraphStreamingFields = readStrArr(rec, "langGraphStreamingFields");
  const socketIo =
    rec.socketIo !== undefined
      ? socketIoStepConfigSchema.safeParse(rec.socketIo).data
      : undefined;
  const headers = toParameters(rec.headers);
  const pathParams = toParameters(rec.pathParams);
  const queryParams = toParameters(rec.queryParams);
  const requestBody = toRequestBody(rec.requestBody);

  return {
    id: readStr(rec, "id") ?? "",
    protocol,
    ...(readStr(rec, "eventName") !== undefined
      ? { eventName: readStr(rec, "eventName") }
      : {}),
    ...(readStr(rec, "room") !== undefined ? { room: readStr(rec, "room") } : {}),
    ...(mediaMode !== undefined ? { mediaMode } : {}),
    ...(readBool(rec, "enableDataChannel") !== undefined
      ? { enableDataChannel: readBool(rec, "enableDataChannel") }
      : {}),
    ...(readBool(rec, "enableAudio") !== undefined
      ? { enableAudio: readBool(rec, "enableAudio") }
      : {}),
    ...(readBool(rec, "enableMic") !== undefined
      ? { enableMic: readBool(rec, "enableMic") }
      : {}),
    ...(readBool(rec, "enableSpeaker") !== undefined
      ? { enableSpeaker: readBool(rec, "enableSpeaker") }
      : {}),
    ...(readBool(rec, "enableVideo") !== undefined
      ? { enableVideo: readBool(rec, "enableVideo") }
      : {}),
    ...(readBool(rec, "enableCamera") !== undefined
      ? { enableCamera: readBool(rec, "enableCamera") }
      : {}),
    ...(readBool(rec, "enableScreenShare") !== undefined
      ? { enableScreenShare: readBool(rec, "enableScreenShare") }
      : {}),
    ...(readBool(rec, "enableRemoteVideo") !== undefined
      ? { enableRemoteVideo: readBool(rec, "enableRemoteVideo") }
      : {}),
    ...(peerRole !== undefined ? { peerRole } : {}),
    ...(readStr(rec, "iceServerUrl") !== undefined
      ? { iceServerUrl: readStr(rec, "iceServerUrl") }
      : {}),
    ...(readNum(rec, "pollingIntervalMs") !== undefined
      ? { pollingIntervalMs: readNum(rec, "pollingIntervalMs") }
      : {}),
    ...(readStr(rec, "streamUrl") !== undefined
      ? { streamUrl: readStr(rec, "streamUrl") }
      : {}),
    ...(readStr(rec, "description") !== undefined
      ? { description: readStr(rec, "description") }
      : {}),
    ...(readStr(rec, "sourceServiceNodeId") !== undefined
      ? { sourceServiceNodeId: readStr(rec, "sourceServiceNodeId") }
      : {}),
    ...(readStr(rec, "sourceServiceLabel") !== undefined
      ? { sourceServiceLabel: readStr(rec, "sourceServiceLabel") }
      : {}),
    ...(readStr(rec, "sourceServiceName") !== undefined
      ? { sourceServiceName: readStr(rec, "sourceServiceName") }
      : {}),
    ...(readStr(rec, "sourceServicePort") !== undefined
      ? { sourceServicePort: readStr(rec, "sourceServicePort") }
      : {}),
    ...(readStr(rec, "sourceEventId") !== undefined
      ? { sourceEventId: readStr(rec, "sourceEventId") }
      : {}),
    ...(readStr(rec, "sourceItemName") !== undefined
      ? { sourceItemName: readStr(rec, "sourceItemName") }
      : {}),
    ...(sourceItemType !== undefined ? { sourceItemType } : {}),
    ...(readStr(rec, "sourceStepName") !== undefined
      ? { sourceStepName: readStr(rec, "sourceStepName") }
      : {}),
    ...(readStr(rec, "sourceStepType") !== undefined
      ? { sourceStepType: readStr(rec, "sourceStepType") }
      : {}),
    ...(readNum(rec, "sourceStepIndex") !== undefined
      ? { sourceStepIndex: readNum(rec, "sourceStepIndex") }
      : {}),
    ...(storeActionBinding !== undefined ? { storeActionBinding } : {}),
    ...(storeActionBindings !== undefined ? { storeActionBindings } : {}),
    ...(subscriptionBindings !== undefined ? { subscriptionBindings } : {}),
    ...(pathParamBindings !== undefined ? { pathParamBindings } : {}),
    ...(queryParamBindings !== undefined ? { queryParamBindings } : {}),
    ...(Array.isArray(rec.actionSteps) ? { actionSteps: rec.actionSteps } : {}),
    ...(readBool(rec, "isLangGraph") !== undefined
      ? { isLangGraph: readBool(rec, "isLangGraph") }
      : {}),
    ...(langGraphStreamModes !== undefined ? { langGraphStreamModes } : {}),
    ...(langGraphStreamingFields !== undefined
      ? { langGraphStreamingFields }
      : {}),
    ...(readBool(rec, "langGraphStreamIncludeReasoning") !== undefined
      ? {
          langGraphStreamIncludeReasoning: readBool(
            rec,
            "langGraphStreamIncludeReasoning",
          ),
        }
      : {}),
    ...(readStr(rec, "langGraphTargetNodeId") !== undefined
      ? { langGraphTargetNodeId: readStr(rec, "langGraphTargetNodeId") }
      : {}),
    ...(socketIo !== undefined ? { socketIo } : {}),
    ...(readStr(rec, "websocketNodeId") !== undefined
      ? { websocketNodeId: readStr(rec, "websocketNodeId") }
      : {}),
    ...(readStr(rec, "websocketEmitterId") !== undefined
      ? { websocketEmitterId: readStr(rec, "websocketEmitterId") }
      : {}),
    ...(readStr(rec, "webrtcNodeId") !== undefined
      ? { webrtcNodeId: readStr(rec, "webrtcNodeId") }
      : {}),
    ...(readStr(rec, "webrtcEmitterId") !== undefined
      ? { webrtcEmitterId: readStr(rec, "webrtcEmitterId") }
      : {}),
    ...(readStr(rec, "targetNodeId") !== undefined
      ? { targetNodeId: readStr(rec, "targetNodeId") }
      : {}),
    ...(readStr(rec, "targetEndpointId") !== undefined
      ? { targetEndpointId: readStr(rec, "targetEndpointId") }
      : {}),
    ...(readStr(rec, "targetServiceId") !== undefined
      ? { targetServiceId: readStr(rec, "targetServiceId") }
      : {}),
    ...(readStr(rec, "serviceNodeId") !== undefined
      ? { serviceNodeId: readStr(rec, "serviceNodeId") }
      : {}),
    ...(readStr(rec, "url") !== undefined ? { url: readStr(rec, "url") } : {}),
    ...(readStr(rec, "method") !== undefined
      ? { method: readStr(rec, "method") }
      : {}),
    ...(readStr(rec, "name") !== undefined ? { name: readStr(rec, "name") } : {}),
    ...(headers !== undefined ? { headers } : {}),
    ...(pathParams !== undefined ? { pathParams } : {}),
    ...(queryParams !== undefined ? { queryParams } : {}),
    ...(requestBody !== undefined ? { requestBody } : {}),
  };
}

export function toConvexPageSection(raw: unknown): ConvexPageSectionPayload {
  const rec = isRecord(raw) ? raw : {};
  const renderMode = readLiteral(rec.renderMode, [
    "server",
    "client",
  ] as const);
  const loadStrategy = readLiteral(rec.loadStrategy, [
    "eager",
    "dynamic",
    "dynamic-no-ssr",
  ] as const);
  const actions = Array.isArray(rec.actions)
    ? rec.actions.map(toConvexWebPageAction)
    : [];
  const states = Array.isArray(rec.states)
    ? rec.states
        .filter(isRecord)
        .map((st) => {
          const dv = st.defaultValue;
          const scalarDv =
            typeof dv === "string" ||
            typeof dv === "number" ||
            typeof dv === "boolean" ||
            dv === null
              ? dv
              : undefined;
          return {
            id: readStr(st, "id") ?? "",
            name: readStr(st, "name") ?? "",
            type: readStr(st, "type") ?? "string",
            ...(scalarDv !== undefined ? { defaultValue: scalarDv } : {}),
            ...(readStr(st, "description") !== undefined
              ? { description: readStr(st, "description") }
              : {}),
          };
        })
    : undefined;
  const stateObjects = Array.isArray(rec.stateObjects)
    ? rec.stateObjects.map(toConvexPageStateObject)
    : undefined;
  const hookRefs = Array.isArray(rec.hookRefs)
    ? rec.hookRefs.map(toConvexHookRef)
    : undefined;
  const localHooks = Array.isArray(rec.localHooks)
    ? rec.localHooks.map(toConvexHookItem)
    : undefined;
  const componentBindings = Array.isArray(rec.componentBindings)
    ? rec.componentBindings.map(toConvexComponentBinding)
    : undefined;
  const libraries = readStrArr(rec, "libraries");
  const images = readStrArr(rec, "images");
  const gridConfig =
    rec.gridConfig !== undefined
      ? sectionGridConfigSchema.safeParse(rec.gridConfig).data
      : undefined;

  return {
    id: readStr(rec, "id") ?? "",
    name: readStr(rec, "name") ?? "",
    ...(renderMode !== undefined ? { renderMode } : {}),
    ...(loadStrategy !== undefined ? { loadStrategy } : {}),
    actions,
    ...(states !== undefined ? { states } : {}),
    ...(stateObjects !== undefined ? { stateObjects } : {}),
    ...(hookRefs !== undefined ? { hookRefs } : {}),
    ...(localHooks !== undefined ? { localHooks } : {}),
    ...(componentBindings !== undefined ? { componentBindings } : {}),
    ...(readStr(rec, "description") !== undefined
      ? { description: readStr(rec, "description") }
      : {}),
    ...(readStr(rec, "uiPrompt") !== undefined
      ? { uiPrompt: readStr(rec, "uiPrompt") }
      : {}),
    ...(libraries !== undefined ? { libraries } : {}),
    ...(images !== undefined ? { images } : {}),
    ...(readStr(rec, "primaryImageUrl") !== undefined
      ? { primaryImageUrl: readStr(rec, "primaryImageUrl") }
      : {}),
    ...(readStr(rec, "title") !== undefined
      ? { title: readStr(rec, "title") }
      : {}),
    ...(readNum(rec, "order") !== undefined ? { order: readNum(rec, "order") } : {}),
    ...(readStr(rec, "icon") !== undefined ? { icon: readStr(rec, "icon") } : {}),
    ...(readStr(rec, "badge") !== undefined ? { badge: readStr(rec, "badge") } : {}),
    ...(readStr(rec, "color") !== undefined ? { color: readStr(rec, "color") } : {}),
    ...(rec.style !== undefined ? { style: rec.style } : {}),
    ...(rec.position !== undefined ? { position: rec.position } : {}),
    ...(readNum(rec, "width") !== undefined ? { width: readNum(rec, "width") } : {}),
    ...(readNum(rec, "height") !== undefined
      ? { height: readNum(rec, "height") }
      : {}),
    ...(rec.customProps !== undefined ? { customProps: rec.customProps } : {}),
    ...(readStr(rec, "componentType") !== undefined
      ? { componentType: readStr(rec, "componentType") }
      : {}),
    ...(rec.components !== undefined ? { components: rec.components } : {}),
    ...(rec.subSections !== undefined ? { subSections: rec.subSections } : {}),
    ...(gridConfig !== undefined ? { gridConfig } : {}),
    ...(readBool(rec, "separateUiAndCode") !== undefined
      ? { separateUiAndCode: readBool(rec, "separateUiAndCode") }
      : {}),
  };
}
