import type { LayoutNode, LayoutNodeLike, NodeHandleData } from "./types";

function getEntityColumns(node: LayoutNodeLike) {
  if (
    node.data &&
    typeof node.data === "object" &&
    "columns" in node.data &&
    Array.isArray(node.data.columns)
  ) {
    return node.data.columns;
  }
  return [];
}

function getEntityIndexes(node: LayoutNodeLike) {
  if (
    node.data &&
    typeof node.data === "object" &&
    "indexes" in node.data &&
    Array.isArray(node.data.indexes)
  ) {
    return node.data.indexes;
  }
  return [];
}

function getEntityDbType(node: LayoutNodeLike): string | undefined {
  if (
    node.data &&
    typeof node.data === "object" &&
    "dbType" in node.data &&
    typeof node.data.dbType === "string"
  ) {
    return node.data.dbType;
  }
  return undefined;
}

function getRedisDataStructure(node: LayoutNodeLike): string | undefined {
  if (
    node.data &&
    typeof node.data === "object" &&
    "redisDataStructure" in node.data &&
    typeof node.data.redisDataStructure === "string"
  ) {
    return node.data.redisDataStructure;
  }
  return undefined;
}

export function getLayoutNodeData(node: LayoutNodeLike): NodeHandleData | undefined {
  if (!node.data || typeof node.data !== "object") {
    return undefined;
  }

  const endpoints =
    "endpoints" in node.data && Array.isArray(node.data.endpoints)
      ? node.data.endpoints
      : undefined;
  const events =
    "events" in node.data && Array.isArray(node.data.events)
      ? node.data.events
      : undefined;
  const topics =
    "topics" in node.data && Array.isArray(node.data.topics)
      ? node.data.topics
      : undefined;
  const consumedEvents =
    "consumedEvents" in node.data && Array.isArray(node.data.consumedEvents)
      ? node.data.consumedEvents
      : undefined;
  const publishedEvents =
    "publishedEvents" in node.data && Array.isArray(node.data.publishedEvents)
      ? node.data.publishedEvents
      : undefined;
  const zones =
    "zones" in node.data && Array.isArray(node.data.zones)
      ? node.data.zones
      : undefined;
  const sections =
    "sections" in node.data && Array.isArray(node.data.sections)
      ? node.data.sections
      : undefined;
  const fields =
    "fields" in node.data && Array.isArray(node.data.fields)
      ? node.data.fields
      : undefined;
  const actions =
    "actions" in node.data && Array.isArray(node.data.actions)
      ? node.data.actions
      : undefined;
  const plans =
    "plans" in node.data && Array.isArray(node.data.plans)
      ? node.data.plans
      : undefined;
  const discounts =
    "discounts" in node.data && Array.isArray(node.data.discounts)
      ? node.data.discounts
      : undefined;
  const webhookHandlers =
    "webhookHandlers" in node.data && Array.isArray(node.data.webhookHandlers)
      ? node.data.webhookHandlers
      : undefined;

  return {
    endpoints,
    events,
    topics,
    consumedEvents,
    publishedEvents,
    zones,
    sections,
    fields,
    actions,
    plans,
    discounts,
    webhookHandlers,
  };
}

export function getNodeDimensions(node: LayoutNodeLike): {
  width: number;
  height: number;
} {
  const measured =
    "measured" in node &&
    typeof node.measured === "object" &&
    node.measured !== null
      ? node.measured
      : undefined;

  const measuredWidth =
    measured && "width" in measured && typeof measured.width === "number"
      ? measured.width
      : undefined;
  const measuredHeight =
    measured && "height" in measured && typeof measured.height === "number"
      ? measured.height
      : undefined;

  const isMeasured = Boolean(
    measuredWidth !== undefined &&
      measuredHeight !== undefined &&
      measuredWidth > 0 &&
      measuredHeight > 0,
  );

  if (
    isMeasured &&
    node.type !== "entity" &&
    node.type !== "redis_schema" &&
    node.type !== "webPage" &&
    measuredWidth !== undefined &&
    measuredHeight !== undefined
  ) {
    return {
      width: measuredWidth,
      height: measuredHeight,
    };
  }

  switch (node.type) {
    case "start":
    case "START":
      return { width: 180, height: 70 };
    case "state_global":
    case "STATE_GLOBAL":
      return { width: 300, height: 200 };
    case "langgraph":
    case "langgraph_agent":
    case "langgraph_node":
    case "agent":
      return { width: 280, height: 240 };
    case "langgraph_llm":
      return { width: 320, height: 220 };
    case "langgraph_tool":
      return { width: 300, height: 260 };
    case "langgraph_middleware":
      return { width: 280, height: 160 };
    case "langgraph_memory":
      return { width: 300, height: 240 };
    case "langgraph_tool_ref": {
      const toolRefsCount =
        node.data &&
        typeof node.data === "object" &&
        "toolRefs" in node.data &&
        Array.isArray(node.data.toolRefs)
          ? node.data.toolRefs.length
          : node.data &&
              typeof node.data === "object" &&
              "toolRef" in node.data &&
              typeof node.data.toolRef === "string"
            ? 1
            : 0;
      return { width: 300, height: Math.max(140, 110 + toolRefsCount * 36) };
    }
    case "langgraph_middleware_ref": {
      const mwRefsCount =
        node.data &&
        typeof node.data === "object" &&
        "middlewareRefs" in node.data &&
        Array.isArray(node.data.middlewareRefs)
          ? node.data.middlewareRefs.length
          : node.data &&
              typeof node.data === "object" &&
              "middlewareRef" in node.data &&
              typeof node.data.middlewareRef === "string"
            ? 1
            : 0;
      return { width: 300, height: Math.max(140, 110 + mwRefsCount * 36) };
    }
    case "langgraph_llm_ref":
    case "langgraph_memory_ref":
    case "langgraph_agent_ref":
    case "langgraph_node_ref":
      return { width: 280, height: 110 };
    case "db_ref":
    case "vector_db_ref":
    case "redis-cache": {
      const ops =
        node.data &&
        typeof node.data === "object" &&
        "operations" in node.data &&
        Array.isArray(node.data.operations)
          ? node.data.operations
          : node.data &&
              typeof node.data === "object" &&
              "dbOperations" in node.data &&
              Array.isArray(node.data.dbOperations)
            ? node.data.dbOperations
            : [];
      const estHeight = ops.length > 0 ? Math.max(240, 160 + ops.length * 40) : 240;
      return { width: 280, height: estHeight };
    }
    case "storage_operation_ref":
    case "storage_ref":
    case "bucket_ref":
    case "storage_bucket_ref":
    case "StorageBucketRefNode":
    case "StorageOperationRefNode": {
      const ops =
        node.data &&
        typeof node.data === "object" &&
        "storageOperations" in node.data &&
        Array.isArray(node.data.storageOperations)
          ? node.data.storageOperations
          : [];
      const estHeight = Math.max(80, 70 + ops.length * 40);
      return { width: 280, height: estHeight };
    }
    case "storage": {
      const buckets =
        node.data &&
        typeof node.data === "object" &&
        "buckets" in node.data &&
        Array.isArray(node.data.buckets)
          ? node.data.buckets
          : [];
      const estHeight = Math.max(160, 140 + buckets.length * 36);
      return { width: 300, height: estHeight };
    }
    case "state_store": {
      const data = getLayoutNodeData(node);
      const fields = Array.isArray(data?.fields) ? data.fields : [];
      const arrayFieldsCount = fields.filter((f) => Boolean(f?.isArray || f?.type === "array" || f?.type?.endsWith("[]"))).length;
      const actions = Array.isArray(data?.actions) ? data.actions.length : 0;
      const manipulatorsCount = 2 + fields.length + arrayFieldsCount * 2 + actions;
      const estHeight = Math.max(160, 75 + 24 + fields.length * 28 + 24 + manipulatorsCount * 24);
      return { width: 390, height: estHeight };
    }
    case "end":
    case "END":
      return { width: 140, height: 60 };
    case "port":
      return { width: 140, height: 50 };
    case "service":
    case "external":
    case "api_gateway":
    case "express":
    case "fastapi":
    case "web_client_page":
    case "kafka":
    case "pubsub":
    case "queue":
    case "eventConsumer": {
      return { width: 280, height: 160 };
    }
    case "transformer":
    case "transformer_ref": {
      const estWidth = 260;
      const estHeight = 65;
      if (isMeasured && measuredWidth !== undefined && measuredHeight !== undefined) {
        return {
          width: Math.max(measuredWidth, estWidth),
          height: Math.max(measuredHeight, estHeight),
        };
      }
      return { width: estWidth, height: estHeight };
    }
    case "database":
    case "redis_instance": {
      return { width: 280, height: 160 };
    }
    case "redis_schema": {
      const columns = getEntityColumns(node);
      const redisStructure = getRedisDataStructure(node);
      const colCount = columns.length > 0 ? columns.length : 1;

      // Header: 68px (title + redis instance dropdown)
      const headerH = 68;
      // Description box: ~44px
      const descH = 44;
      // Redis config block: ~130px
      const redisConfigH = 130;
      // Column list (for Hash / JSON): ~24px + 42px per field
      const showColumns = redisStructure === "hash" || redisStructure === "json" || !redisStructure;
      const columnsH = showColumns ? 24 + colCount * 42 : 0;
      // DbOperations header: ~30px
      const dbOpsH = 30;
      const paddingH = 16;

      const estHeight = headerH + descH + redisConfigH + columnsH + dbOpsH + paddingH;
      const estWidth = 320;

      if (isMeasured && measuredWidth !== undefined && measuredHeight !== undefined) {
        return {
          width: Math.max(measuredWidth, estWidth),
          height: Math.max(measuredHeight, estHeight),
        };
      }
      return { width: estWidth, height: estHeight };
    }
    case "flow": {
      const data = getLayoutNodeData(node);
      const epCount = Array.isArray(data?.endpoints)
        ? data.endpoints.length
        : 1;
      const estHeight = Math.max(140, 60 + epCount * 44);
      return { width: 280, height: estHeight };
    }
    case "zone": {
      return { width: 340, height: 260 };
    }
    case "websocket": {
      const rawData =
        node.data && typeof node.data === "object"
          ? (node.data as Record<string, unknown>)
          : undefined;
      const rowCount =
        (Array.isArray(rawData?.emitters) ? rawData.emitters.length : 0) +
        (Array.isArray(rawData?.listeners) ? rawData.listeners.length : 0) +
        (Array.isArray(rawData?.clientEmitters) ? rawData.clientEmitters.length : 0) +
        (Array.isArray(rawData?.clientListeners) ? rawData.clientListeners.length : 0);
      return {
        width: 340,
        height: Math.max(240, 180 + rowCount * 32),
      };
    }
    case "event": {
      return { width: 260, height: 160 };
    }
    case "auth": {
      return { width: 300, height: 200 };
    }
    case "payments": {
      const data = getLayoutNodeData(node);
      const planCount = Array.isArray(data?.plans) ? data.plans.length : 0;
      const discountCount = Array.isArray(data?.discounts) ? data.discounts.length : 0;
      const webhookCount = Array.isArray(data?.webhookHandlers) ? data.webhookHandlers.length : 0;
      return {
        width: 310,
        height: Math.max(240, 210 + planCount * 32 + discountCount * 32 + webhookCount * 28),
      };
    }
    case "email": {
      const data = getLayoutNodeData(node);
      const templateCount = Array.isArray(data?.templates) ? data.templates.length : 0;
      return { width: 310, height: Math.max(240, 210 + templateCount * 32) };
    }
    case "app": {
      return { width: 280, height: 180 };
    }
    case "webApp": {
      const data = getLayoutNodeData(node);
      const zones = data?.zones || [];
      const estHeight = Math.max(240, 180 + zones.length * 70);
      return { width: 390, height: estHeight };
    }
    case "webPage": {
      const data = getLayoutNodeData(node);
      const sections = data?.sections || [];
      let sectionsTotalHeight = 0;
      sections.forEach((sec) => {
        const secRec = sec as {
          stateObjects?: unknown[];
          actions?: unknown[];
          componentBindings?: unknown[];
          realtimeConnections?: unknown[];
        };
        const stateCount = Array.isArray(secRec.stateObjects) ? secRec.stateObjects.length : 0;
        const actCount = Array.isArray(secRec.actions) ? secRec.actions.length : 0;
        const compCount = Array.isArray(secRec.componentBindings) ? secRec.componentBindings.length : 0;
        const rtCount = Array.isArray(secRec.realtimeConnections) ? secRec.realtimeConnections.length : 0;
        const secH =
          36 + // Section header
          (stateCount > 0 ? 26 + stateCount * 28 : 58) + // Rendered State block
          (26 + 28 + actCount * 34) + // Actions & Triggers block (+ add action button)
          (compCount > 0 ? 26 + compCount * 28 : 58) + // UI Components block
          (rtCount > 0 ? 26 + rtCount * 28 : 58); // Real-time connections block
        sectionsTotalHeight += secH;
      });

      const hasDesc = Boolean(
        node.data &&
        typeof node.data === "object" &&
        "description" in node.data &&
        node.data.description,
      );
      const baseChrome = 160 + (hasDesc ? 44 : 0);
      const estHeight = Math.max(260, baseChrome + sectionsTotalHeight);
      const estWidth = 380;
      if (isMeasured && measuredWidth !== undefined && measuredHeight !== undefined) {
        return {
          width: Math.max(measuredWidth, estWidth),
          height: Math.max(measuredHeight, estHeight),
        };
      }
      return { width: estWidth, height: estHeight };
    }
    case "hook": {
      return { width: 280, height: 120 };
    }
    case "types": {
      const typesCount =
        node.data &&
        typeof node.data === "object" &&
        "types" in node.data &&
        Array.isArray(node.data.types)
          ? node.data.types.length
          : 1;
      const estHeight = Math.max(90, 60 + typesCount * 30 + 32);
      return { width: 270, height: estHeight };
    }

    case "group": {
      const styleWidth = typeof node.style?.width === "number" ? node.style.width : undefined;
      const styleHeight = typeof node.style?.height === "number" ? node.style.height : undefined;
      const explicitW = typeof node.width === "number" ? node.width : styleWidth;
      const explicitH = typeof node.height === "number" ? node.height : styleHeight;
      if (typeof explicitW === "number" && typeof explicitH === "number") {
        return { width: explicitW, height: explicitH };
      }
      return { width: explicitW ?? 450, height: explicitH ?? 300 };
    }
    case "entity": {
      const dbType = getEntityDbType(node);
      const isVector = dbType === "vector";
      const isRedis = dbType === "redis";
      const columns = getEntityColumns(node);
      const indexes = getEntityIndexes(node);
      const redisStructure = getRedisDataStructure(node);
      const colCount = columns.length > 0 ? columns.length : 1;
      const idxCount = indexes.length;

      // Realistic DOM heights from EntityNode components:
      // - Node Header (title + icons + controls): ~44px
      // - DB Node selector row: ~36px
      // - Group selector row: ~32px
      // - Description box: ~46px
      // - Live DB sync status banner (if relational SQL): ~36px
      // - Vector config block (if vector): ~120px
      // - Redis config block (if redis): ~130px
      // - Column list: section header (34px) + each column row (~50px)
      // - Index list: section header (32px) + each index row (~42px)
      // - DB Operations header: ~38px
      // - Card borders and padding: ~28px
      const headerH = isVector || isRedis ? 48 : 112; // NodeHeader + DB row + Group row
      const descH = 46;
      const syncBannerH = !isVector && !isRedis ? 36 : 0;
      const vectorConfigH = isVector ? 120 : 0;
      const redisConfigH = isRedis ? 130 : 0;
      const showColumns =
        !isRedis ||
        redisStructure === "hash" ||
        redisStructure === "json" ||
        !redisStructure;
      const columnsH = showColumns ? 34 + colCount * 50 : 0;
      const indexesH = !isRedis && !isVector && idxCount > 0 ? 32 + idxCount * 42 : 0;
      const dbOpsH = 38;
      const paddingH = 28;

      const estHeight =
        headerH + descH + syncBannerH + vectorConfigH + redisConfigH + columnsH + indexesH + dbOpsH + paddingH;
      const estWidth = 320;

      const realMeasuredHeight =
        measured && "height" in measured && typeof measured.height === "number" && measured.height > 0
          ? measured.height
          : typeof (node).height === "number" && (node).height > 0
            ? (node).height
            : undefined;

      const realMeasuredWidth =
        measured && "width" in measured && typeof measured.width === "number" && measured.width > 0
          ? measured.width
          : typeof (node).width === "number" && (node).width > 0
            ? (node).width
            : undefined;

      const finalWidth =
        realMeasuredWidth !== undefined
          ? Math.max(realMeasuredWidth, estWidth)
          : estWidth;

      const finalHeight =
        realMeasuredHeight !== undefined
          ? Math.max(realMeasuredHeight, estHeight)
          : Math.max(260, estHeight);

      return { width: finalWidth, height: finalHeight };
    }
    default:
      if (isMeasured && measuredWidth !== undefined && measuredHeight !== undefined) {
        return {
          width: measuredWidth,
          height: measuredHeight,
        };
      }
      return { width: 300, height: 200 };
  }
}

export function getHandleYRatio(
  node: LayoutNode,
  handleId?: string | null,
): number {
  if (!handleId) return 0.5;

  if (
    handleId === "injects-plugin-out" ||
    handleId === "payments-plugin-in" ||
    handleId === "email-in"
  ) {
    const { height } = getNodeDimensions(node);
    return Math.min(0.95, Math.max(0.05, 18 / height));
  }
  if (handleId === "email-plugin-in") {
    const { height } = getNodeDimensions(node);
    return Math.min(0.95, Math.max(0.05, 36 / height));
  }
  if (handleId === "email-received-out") {
    const { height } = getNodeDimensions(node);
    return Math.min(0.95, Math.max(0.05, 54 / height));
  }
  if (node.type === "payments" && handleId.startsWith("payments-out-product-")) {
    const { height } = getNodeDimensions(node);
    const data = getLayoutNodeData(node);
    const plans = Array.isArray(data?.plans) ? data.plans : [];
    const planId = handleId.replace("payments-out-product-", "");
    const idx = plans.findIndex((p) => p && p.id === planId);
    if (idx !== -1) {
      const targetY = 175 + idx * 32 + 15;
      return Math.min(0.95, Math.max(0.05, targetY / height));
    }
  }
  if (node.type === "payments" && handleId.startsWith("payments-out-discount-")) {
    const { height } = getNodeDimensions(node);
    const data = getLayoutNodeData(node);
    const plans = Array.isArray(data?.plans) ? data.plans : [];
    const discounts = Array.isArray(data?.discounts) ? data.discounts : [];
    const discId = handleId.replace("payments-out-discount-", "");
    const idx = discounts.findIndex((d) => d && d.id === discId);
    if (idx !== -1) {
      const productsHeight = Math.max(1, plans.length) * 32 + 24;
      const targetY = 175 + productsHeight + idx * 32 + 15;
      return Math.min(0.95, Math.max(0.05, targetY / height));
    }
  }
  if (node.type === "payments" && handleId.startsWith("payments-out-webhook-")) {
    const { height } = getNodeDimensions(node);
    const data = getLayoutNodeData(node);
    const plans = Array.isArray(data?.plans) ? data.plans : [];
    const discounts = Array.isArray(data?.discounts) ? data.discounts : [];
    const webhookHandlers = Array.isArray(data?.webhookHandlers)
      ? data.webhookHandlers
      : [];
    const key = handleId.replace("payments-out-webhook-", "");
    const idx = webhookHandlers.findIndex((h) => h && h.id === key);
    if (idx !== -1) {
      const productsHeight = Math.max(1, plans.length) * 32 + 24;
      const discountsHeight = discounts.length > 0 ? discounts.length * 32 + 24 : 0;
      const targetY = 175 + productsHeight + discountsHeight + idx * 28 + 14;
      return Math.min(0.95, Math.max(0.05, targetY / height));
    }
  }
  if (node.type === "email" && handleId.startsWith("email-out-template-")) {
    const { height } = getNodeDimensions(node);
    const data = getLayoutNodeData(node);
    const templates = Array.isArray(data?.templates) ? data.templates : [];
    const tplId = handleId.replace("email-out-template-", "");
    const idx = templates.findIndex((t) => t && t.id === tplId);
    if (idx !== -1) {
      const targetY = 165 + idx * 32 + 15;
      return Math.min(0.95, Math.max(0.05, targetY / height));
    }
  }
  if (node.type === "email" && handleId.startsWith("email-out-webhook-")) {
    const { height } = getNodeDimensions(node);
    const data = getLayoutNodeData(node);
    const templates = Array.isArray(data?.templates) ? data.templates : [];
    const webhookHandlers = Array.isArray(data?.webhookHandlers)
      ? data.webhookHandlers
      : [];
    const key = handleId.replace("email-out-webhook-", "");
    const idx = webhookHandlers.findIndex((h) => h && h.id === key);
    if (idx !== -1) {
      const templatesHeight = Math.max(1, templates.length) * 32 + 24;
      const targetY = 165 + templatesHeight + idx * 28 + 14;
      return Math.min(0.95, Math.max(0.05, targetY / height));
    }
  }
  if (handleId === "auth-in") {
    const { height } = getNodeDimensions(node);
    return Math.min(0.95, Math.max(0.05, 18 / height));
  }
  if (handleId === "storage-ref-header" || handleId === "storage-ref-header-out") {
    const { height } = getNodeDimensions(node);
    return Math.min(0.95, Math.max(0.05, 18 / height));
  }
  if (handleId === "types-in") {
    const { height } = getNodeDimensions(node);
    return Math.min(0.95, Math.max(0.05, 36 / height));
  }
  if (handleId === "auth-out") {
    return 0.5;
  }

  if (node.type === "webApp") {
    const { height } = getNodeDimensions(node);
    const zones =
      node.data &&
      typeof node.data === "object" &&
      "zones" in node.data &&
      Array.isArray(node.data.zones) &&
      node.data.zones.length > 0
        ? node.data.zones
        : [
            { id: "zone-public", handleId: "public-in", name: "Public Section", accessType: "public" },
            { id: "zone-private", handleId: "private-in", name: "Private Section", accessType: "protected" },
          ];

    const zoneIndex = zones.findIndex((z) => z.handleId === handleId);
    if (zoneIndex >= 0) {
      const headerH = 78;
      const paddingH = 10;
      const availableH = Math.max(60, height - headerH - paddingH - 10);
      const estZoneH = Math.max(45, (availableH - (zones.length - 1) * 8) / zones.length);
      const targetY = headerH + paddingH + zoneIndex * (estZoneH + 8) + estZoneH / 2;
      return Math.min(0.95, Math.max(0.05, targetY / height));
    }
  }

  if (node.type === "state_store") {
    const { height } = getNodeDimensions(node);
    if (!handleId || handleId === "store-in") {
      return Math.min(0.95, Math.max(0.05, 28 / height));
    }
    const data = getLayoutNodeData(node);
    const fields = Array.isArray(data?.fields) ? data.fields : [];
    if (handleId.startsWith("store-field-out-") || handleId.startsWith("store-field-in-")) {
      const fId = handleId.replace(/^store-field-(out|in)-/, "");
      const idx = fields.findIndex((f) => f && f.id === fId);
      if (idx !== -1) {
        const targetY = 75 + 24 + idx * 28 + 14;
        return Math.min(0.95, Math.max(0.05, targetY / height));
      }
    }
    if (handleId.startsWith("populate-")) {
      const targetY = 75 + 24 + fields.length * 28 + 24 + 12;
      return Math.min(0.95, Math.max(0.05, targetY / height));
    }
    if (
      handleId.startsWith("setter-") ||
      handleId.startsWith("mutate-") ||
      handleId.startsWith("append-") ||
      handleId.startsWith("pop-")
    ) {
      let handleType: "setter" | "append" | "pop" = "setter";
      let fId = "";
      if (handleId.startsWith("append-")) {
        handleType = "append";
        fId = handleId.replace(/^append-(in-left-|in-|out-)?/, "");
      } else if (handleId.startsWith("pop-")) {
        handleType = "pop";
        fId = handleId.replace(/^pop-(in-left-|in-|out-)?/, "");
      } else {
        handleType = "setter";
        fId = handleId.replace(/^(setter-|mutate-)(in-left-|in-|out-)?/, "");
      }

      let manipulatorIndex = 0;
      let found = false;
      for (const f of fields) {
        if (!f) continue;
        const isArr = Boolean(f.isArray || f.type === "array" || f.type?.endsWith("[]"));
        if (f.id === fId && handleType === "setter") {
          found = true;
          break;
        }
        manipulatorIndex++;
        if (isArr) {
          if (f.id === fId && handleType === "append") {
            found = true;
            break;
          }
          manipulatorIndex++;
          if (f.id === fId && handleType === "pop") {
            found = true;
            break;
          }
          manipulatorIndex++;
        }
      }

      const targetY = 75 + 24 + fields.length * 28 + 24 + 24 + (found ? manipulatorIndex : 0) * 24 + 12;
      return Math.min(0.95, Math.max(0.05, targetY / height));
    }
    if (handleId.startsWith("reset-")) {
      let totalFieldManipulators = 0;
      for (const f of fields) {
        if (!f) continue;
        totalFieldManipulators += Boolean(f.isArray || f.type === "array" || f.type?.endsWith("[]")) ? 3 : 1;
      }
      const targetY = 75 + 24 + fields.length * 28 + 24 + 24 + totalFieldManipulators * 24 + 12;
      return Math.min(0.95, Math.max(0.05, targetY / height));
    }
    return 0.5;
  }

  if (node.type === "webPage") {
    const { height } = getNodeDimensions(node);
    if (handleId === "page-in") {
      return Math.min(0.95, Math.max(0.02, 18 / height));
    }
    if (handleId && handleId.startsWith("section-state-in-")) {
      const data = getLayoutNodeData(node);
      const sections = Array.isArray(data?.sections) ? data.sections : [];
      let currentY = 115;
      for (const sec of sections) {
        const stList = Array.isArray(sec.stateObjects) ? sec.stateObjects : [];
        const actList = Array.isArray(sec.actions) ? sec.actions : [];
        const stIdx = stList.findIndex((st) => handleId === `section-state-in-${sec.id}-${st.id}`);
        if (stIdx !== -1) {
          const targetY = currentY + 36 + 26 + stIdx * 28 + 14;
          return Math.min(0.95, Math.max(0.05, targetY / height));
        }
        currentY += 36 + (stList.length > 0 ? 26 + stList.length * 28 : 0) + (actList.length > 0 ? 26 + actList.length * 28 : 0);
      }
    }
  }

  if (node.type === "entity" || node.type === "redis_schema") {
    const colMatch = handleId.match(/^(?:source|target)-(\d+)$/);
    if (colMatch) {
      const colIndex = parseInt(colMatch[1]!, 10);
      const dbType = getEntityDbType(node);
      const { height } = getNodeDimensions(node);

      const isVector = dbType === "vector";
      const isRedis = node.type === "redis_schema" || dbType === "redis";
      const headerH = isVector ? 44 : 68;
      const descH = 44;
      const vectorConfigH = isVector ? 120 : 0;
      const redisConfigH = isRedis ? 130 : 0;
      const columnHeaderH = 24;

      const topOffset = headerH + descH + vectorConfigH + redisConfigH + columnHeaderH;
      const targetY = topOffset + colIndex * 42 + 21;

      return Math.min(0.95, Math.max(0.05, targetY / height));
    }
  }

  const data = getLayoutNodeData(node);
  if (!data) return 0.5;

  if (Array.isArray(data.endpoints) && data.endpoints.length > 0) {
    const idx = data.endpoints.findIndex((ep) => {
      const id = ep && typeof ep === "object" && ("id" in ep && ep.id || "_id" in ep && ep._id);
      return Boolean(id && handleId.includes(String(id)));
    });
    if (idx !== -1) {
      return (idx + 0.5) / data.endpoints.length;
    }
  }

  if (Array.isArray(data.events) && data.events.length > 0) {
    const idx = data.events.findIndex((ev) => {
      const id = ev && typeof ev === "object" && ("id" in ev && ev.id || "_id" in ev && ev._id);
      return Boolean(id && handleId.includes(String(id)));
    });
    if (idx !== -1) {
      return (idx + 0.5) / data.events.length;
    }
  }

  if (Array.isArray(data.topics) && data.topics.length > 0) {
    const idx = data.topics.findIndex((tp) => {
      const id =
        tp &&
        typeof tp === "object" &&
        ("id" in tp && tp.id || "_id" in tp && tp._id || "name" in tp && tp.name);
      return Boolean(id && handleId.includes(String(id)));
    });
    if (idx !== -1) {
      return (idx + 0.5) / data.topics.length;
    }
  }

  if (Array.isArray(data.consumedEvents) && data.consumedEvents.length > 0) {
    const idx = data.consumedEvents.findIndex((ev) => {
      const id =
        typeof ev === "string"
          ? ev
          : ev && typeof ev === "object" && ("id" in ev && ev.id || "_id" in ev && ev._id);
      return Boolean(id && handleId.includes(String(id)));
    });
    if (idx !== -1) {
      return (idx + 0.5) / data.consumedEvents.length;
    }
  }

  if (Array.isArray(data.publishedEvents) && data.publishedEvents.length > 0) {
    const idx = data.publishedEvents.findIndex((ev) => {
      const id =
        typeof ev === "string"
          ? ev
          : ev && typeof ev === "object" && ("id" in ev && ev.id || "_id" in ev && ev._id);
      return Boolean(id && handleId.includes(String(id)));
    });
    if (idx !== -1) {
      return (idx + 0.5) / data.publishedEvents.length;
    }
  }

  const match = handleId.match(/(\d+)$/);
  if (match) {
    const parsedIdx = parseInt(match[1]!, 10);
    if (!isNaN(parsedIdx) && parsedIdx < 10) {
      return (parsedIdx + 0.5) / 5;
    }
  }

  return 0.5;
}

export function getIsPkNode(
  node?: LayoutNode,
  handleId?: string | null,
): boolean {
  if (!node || !handleId) return false;
  const columns = getEntityColumns(node);
  if (columns.length === 0) return false;
  const match = handleId.match(/^(?:source|target)-(\d+)$/);
  if (!match) return false;
  const idx = parseInt(match[1]!, 10);
  const col = columns[idx];
  return Boolean(
    col &&
      typeof col === "object" &&
      (("isPrimaryKey" in col && col.isPrimaryKey) ||
        ("name" in col && col.name === "_id")),
  );
}

export function getHandleYOffset(
  node: LayoutNode,
  handleId?: string | null,
): number {
  const { height } = getNodeDimensions(node);
  const ratio = getHandleYRatio(node, handleId);
  return height * ratio;
}

export function getHandleXOffset(
  node: LayoutNode,
  handleId?: string | null,
): number {
  const { width } = getNodeDimensions(node);
  const ratio = getHandleYRatio(node, handleId);
  return width * ratio;
}
