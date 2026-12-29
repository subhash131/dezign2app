/**
 * Canonical handle ID formatters matching every ReactFlow <Handle id="..." />
 * rendered across ArchitectureView and SchemaView nodes.
 */

// ─── WebApp, WebPage, PageRef & Auth ──────────────────────────────────────────

export const WEB_APP_AUTH_IN_HANDLE = "auth-in" as const;
export const WEB_APP_TYPES_IN_HANDLE = "types-in" as const;
export const WEB_PAGE_IN_HANDLE = "page-in" as const;

export function getWebAppZoneHandleId(zoneId: string): string {
  const clean = (zoneId || "public").trim();
  if (clean === "public" || clean === "zone-public" || clean === "public-in") {
    return "public-in";
  }
  if (clean === "private" || clean === "zone-private" || clean === "private-in") {
    return "private-in";
  }
  return clean.endsWith("-in") ? clean : `${clean}-in`;
}

export function getSectionStateInHandle(sectionId: string, stateId: string): string {
  return `section-state-in-${sectionId}-${stateId}`;
}

export const SECTION_COMPONENT_IN_HANDLE_PREFIX = "component-in:" as const;

export function getSectionComponentInHandle(
  sectionId: string,
  componentId: string,
  elementId?: string,
): string {
  return elementId
    ? `${SECTION_COMPONENT_IN_HANDLE_PREFIX}${sectionId}:${componentId}:${elementId}`
    : `${SECTION_COMPONENT_IN_HANDLE_PREFIX}${sectionId}:${componentId}`;
}

export function parseSectionComponentInHandle(
  handleId?: string | null,
): { sectionId: string; componentId: string; elementId?: string } | null {
  if (!handleId || !handleId.startsWith(SECTION_COMPONENT_IN_HANDLE_PREFIX)) {
    return null;
  }
  const rest = handleId.slice(SECTION_COMPONENT_IN_HANDLE_PREFIX.length);
  const parts = rest.split(":");
  if (parts.length === 2) {
    const [sectionId, componentId] = parts;
    if (!sectionId || !componentId) return null;
    return { sectionId, componentId };
  }
  if (parts.length === 3) {
    const [sectionId, componentId, elementId] = parts;
    if (!sectionId || !componentId || !elementId) return null;
    return { sectionId, componentId, elementId };
  }
  return null;
}

export function getWebPageActionOutHandle(actionId: string): string {
  return `events-${actionId}`;
}

export function getWebPageActionInHandle(
  actionId: string,
  eventType?: string,
): string {
  const evt = (eventType || "").trim().toLowerCase();
  if (evt === "onmount" || evt === "mount" || evt === "pageload" || actionId === "pageLoad") {
    return `pageload-in-${actionId}`;
  }
  if (evt === "unmount") {
    return `unmount-in-${actionId}`;
  }
  if (evt === "interval") {
    return `interval-in-${actionId}`;
  }
  if (
    evt === "effect" ||
    evt === "paramchange" ||
    evt === "visibilitychange" ||
    evt === "beforeunload"
  ) {
    return `effect-in-${actionId}`;
  }
  if (evt === "sse" || evt === "ssemessage") {
    return `sse-in-${actionId}`;
  }
  if (evt === "websocket" || evt === "ws" || evt === "websocketmessage") {
    return `websocket-in-${actionId}`;
  }
  if (evt === "webrtc") {
    return `webrtc-in-${actionId}`;
  }
  return `event-in-${actionId}`;
}

export function getWebPageRtcInHandle(connectionId: string): string {
  return `rtc-in-${connectionId}`;
}

export function getWebPageRtcRightInHandle(connectionId: string): string {
  return `rtc-right-in-${connectionId}`;
}

export function getWebPageRtcOutHandle(connectionId: string): string {
  return `rtc-out-${connectionId}`;
}

export const AUTH_OUT_HANDLE = "auth-out" as const;
export const AUTH_IN_HANDLE = "auth-in" as const;
export const PAYMENTS_PLUGIN_IN_HANDLE = "payments-plugin-in" as const;
export const PAYMENTS_PLUGIN_OUT_HANDLE = "injects-plugin-out" as const;
export const PAYMENTS_OUT_HANDLE = "payments-out" as const;
export const PAYMENTS_PRODUCT_OUT_PREFIX = "payments-out-product-" as const;
export const PAYMENTS_DISCOUNT_OUT_PREFIX = "payments-out-discount-" as const;
export const PAYMENTS_WEBHOOK_OUT_PREFIX = "payments-out-webhook-" as const;

export function getPaymentsProductOutHandle(planId: string): string {
  return `${PAYMENTS_PRODUCT_OUT_PREFIX}${planId}`;
}

export function parsePaymentsProductOutHandle(
  handleId?: string | null,
): string | null {
  if (!handleId || !handleId.startsWith(PAYMENTS_PRODUCT_OUT_PREFIX)) {
    return null;
  }
  return handleId.slice(PAYMENTS_PRODUCT_OUT_PREFIX.length) || null;
}

export function getPaymentsDiscountOutHandle(discountId: string): string {
  return `${PAYMENTS_DISCOUNT_OUT_PREFIX}${discountId}`;
}

export function parsePaymentsDiscountOutHandle(
  handleId?: string | null,
): string | null {
  if (!handleId || !handleId.startsWith(PAYMENTS_DISCOUNT_OUT_PREFIX)) {
    return null;
  }
  return handleId.slice(PAYMENTS_DISCOUNT_OUT_PREFIX.length) || null;
}

export function getPaymentsWebhookOutHandle(event: string): string {
  return `${PAYMENTS_WEBHOOK_OUT_PREFIX}${event}`;
}

export function parsePaymentsWebhookOutHandle(
  handleId?: string | null,
): string | null {
  if (!handleId || !handleId.startsWith(PAYMENTS_WEBHOOK_OUT_PREFIX)) {
    return null;
  }
  return handleId.slice(PAYMENTS_WEBHOOK_OUT_PREFIX.length) || null;
}
export const EMAIL_PLUGIN_IN_HANDLE = "email-plugin-in" as const;
export const EMAIL_PLUGIN_OUT_HANDLE = "injects-plugin-out" as const;
export const EMAIL_IN_HANDLE = "email-in" as const;
export const EMAIL_OUT_HANDLE = "email-out" as const;
export const EMAIL_RECEIVED_OUT_HANDLE = "email-received-out" as const;
export const EMAIL_TEMPLATE_OUT_PREFIX = "email-out-template-" as const;
export const EMAIL_WEBHOOK_OUT_PREFIX = "email-out-webhook-" as const;

export function getEmailTemplateOutHandle(templateId: string): string {
  return `${EMAIL_TEMPLATE_OUT_PREFIX}${templateId}`;
}

export function parseEmailTemplateOutHandle(
  handleId?: string | null,
): string | null {
  if (!handleId || !handleId.startsWith(EMAIL_TEMPLATE_OUT_PREFIX)) {
    return null;
  }
  return handleId.slice(EMAIL_TEMPLATE_OUT_PREFIX.length) || null;
}

export function getEmailWebhookOutHandle(event: string): string {
  return `${EMAIL_WEBHOOK_OUT_PREFIX}${event}`;
}

export function parseEmailWebhookOutHandle(
  handleId?: string | null,
): string | null {
  if (!handleId || !handleId.startsWith(EMAIL_WEBHOOK_OUT_PREFIX)) {
    return null;
  }
  return handleId.slice(EMAIL_WEBHOOK_OUT_PREFIX.length) || null;
}

export const PAGE_REF_IN_HANDLE = "page-ref-in" as const;
export const PAGE_REF_OUT_HANDLE = "ref-out" as const;

// ─── Client State, Storage & Hooks ────────────────────────────────────────────

export const HOOK_IN_HANDLE = "hook-in" as const;
export const HOOK_OUT_HANDLE = "hook-out" as const;

export const STATE_STORE_IN_HANDLE = "store-in" as const;
export const STATE_STORE_OUT_HANDLE = "store-out" as const;

export function getStateStoreFieldInHandle(fieldId: string): string {
  return `store-field-in-${fieldId}`;
}

export function getStateStoreFieldOutHandle(fieldId: string): string {
  return `store-field-out-${fieldId}`;
}

export const BROWSER_STORAGE_IN_HANDLE = "storage-in" as const;
export const BROWSER_STORAGE_OUT_HANDLE = "storage-out" as const;

export function getBrowserStorageKeyInHandle(keyId: string): string {
  return `storage-key-in-${keyId}`;
}

export function getBrowserStorageKeyOutHandle(keyId: string): string {
  return `storage-key-out-${keyId}`;
}

// ─── Compute, Transformers & Types ────────────────────────────────────────────

export function getEndpointInHandle(endpointId: string): string {
  return `endpoint-in-${endpointId}`;
}

export function getEndpointOutHandle(endpointId: string): string {
  return `endpoint-out-${endpointId}`;
}

export function getEndpointLeftOutHandle(endpointId: string): string {
  return `endpoint-left-out-${endpointId}`;
}

export function getPublishedEventOutHandle(eventId: string): string {
  return `publishedEvents-out-${eventId}`;
}

export function getConsumedEventInHandle(eventId: string): string {
  return `consumedEvents-in-${eventId}`;
}

export function getConsumedEventOutHandle(eventId: string): string {
  return `consumedEvents-out-${eventId}`;
}

export const TYPES_IN_HANDLE = "types-in" as const;
export const TYPES_OUT_HANDLE = "types-out" as const;

export function getTypeItemInHandle(typeId: string): string {
  return `type-in-${typeId}`;
}

export function getTypeItemOutHandle(typeId: string): string {
  return `type-out-${typeId}`;
}

export const TRANSFORMER_IN_HANDLE = "transformer-in" as const;
export const TRANSFORMER_OUT_HANDLE = "transformer-out" as const;

// ─── Storage, Cache, Database Refs & Vector Refs ──────────────────────────────

export function getDbRefOpInHandle(opNameOrId: string): string {
  return `func-${opNameOrId}`;
}

export function getDbRefOpOutHandle(opNameOrId: string): string {
  return `func-out-${opNameOrId}`;
}

export const REDIS_CACHE_TARGET_HANDLE = "database-target" as const;
export const VECTOR_DB_TARGET_HANDLE = "database-target" as const;

export const STORAGE_REF_HEADER_HANDLE = "storage-ref-header" as const;

export function getStorageBucketInHandle(bucketId: string): string {
  return `buckets:in:${bucketId}`;
}

export function getStorageBucketOutHandle(bucketId: string): string {
  return `buckets:out:${bucketId}`;
}

// ─── Messaging, External & LangGraph ──────────────────────────────────────────

export function getMessagingResourceInHandle(
  resourceType: "topics" | "queues" | "streams" | "channels" | "caches" | "buckets",
  resourceId: string,
): string {
  return `${resourceType}:in:${resourceId}`;
}

export function getMessagingResourceOutHandle(
  resourceType: "topics" | "queues" | "streams" | "channels" | "caches" | "buckets",
  resourceId: string,
): string {
  return `${resourceType}:out:${resourceId}`;
}

export const EXTERNAL_INPUT_VARS_IN_HANDLE = "input-vars-in" as const;
export const EXTERNAL_IN_HANDLE = "external-in" as const;
export const EXTERNAL_OUT_HANDLE = "external-out" as const;

export const LANGGRAPH_OUT_HANDLE = "langgraph-out" as const;

export function getLangGraphChannelOutHandle(channelId: string): string {
  return `channel-out-${channelId}`;
}

export const WS_NODE_IN_HANDLE = "ws-node-in" as const;

export function getWsEmitInHandle(emitterId: string): string {
  return `ws-emit-in-${emitterId}`;
}

export function getWsEmitOutHandle(emitterId: string): string {
  return `ws-emit-out-${emitterId}`;
}

export function getWsClientEmitInHandle(emitterId: string): string {
  return `ws-client-emit-in-${emitterId}`;
}

export function getWsClientEmitOutHandle(emitterId: string): string {
  return `ws-client-emit-out-${emitterId}`;
}

export function getWsListenInHandle(listenerId: string): string {
  return `ws-listen-in-${listenerId}`;
}

export function getWsListenOutHandle(listenerId: string): string {
  return `ws-listen-out-${listenerId}`;
}

export function getWsClientListenInHandle(listenerId: string): string {
  return `ws-client-listen-in-${listenerId}`;
}

export function getWsClientListenOutHandle(listenerId: string): string {
  return `ws-client-listen-out-${listenerId}`;
}

export function getServiceWsListenerInHandle(listenerId: string): string {
  return `ws-listen-in-${listenerId}`;
}

export function getWebPageWsListenerInHandle(listenerMappingId: string): string {
  return `ws-client-listen-in-${listenerMappingId}`;
}

export function getWebPageWsListenerOutHandle(listenerMappingId: string): string {
  return `ws-client-listen-out-${listenerMappingId}`;
}

export const WEBRTC_NODE_IN_HANDLE = "webrtc-node-in" as const;

export function getWebRtcEmitInHandle(emitterId: string): string {
  return `webrtc-emit-in-${emitterId}`;
}

export function getWebRtcEmitOutHandle(emitterId: string): string {
  return `webrtc-emit-out-${emitterId}`;
}

export function getWebRtcClientEmitInHandle(emitterId: string): string {
  return `webrtc-client-emit-in-${emitterId}`;
}

export function getWebRtcClientEmitOutHandle(emitterId: string): string {
  return `webrtc-client-emit-out-${emitterId}`;
}

export function getWebRtcListenInHandle(listenerId: string): string {
  return `webrtc-listen-in-${listenerId}`;
}

export function getWebRtcListenOutHandle(listenerId: string): string {
  return `webrtc-listen-out-${listenerId}`;
}

export function getWebRtcClientListenInHandle(listenerId: string): string {
  return `webrtc-client-listen-in-${listenerId}`;
}

export function getWebRtcClientListenOutHandle(listenerId: string): string {
  return `webrtc-client-listen-out-${listenerId}`;
}

export function getWebPageWebRtcListenerInHandle(listenerMappingId: string): string {
  return `webrtc-client-listen-in-${listenerMappingId}`;
}

export function getWebPageWebRtcListenerOutHandle(listenerMappingId: string): string {
  return `webrtc-client-listen-out-${listenerMappingId}`;
}
