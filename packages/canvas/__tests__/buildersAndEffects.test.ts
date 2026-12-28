import { describe, expect, it } from "vitest";
import {
  authDataSchema,
  browserStorageNodeDataSchema,
  buildAuthData,
  buildBrowserStorageData,
  buildDatabaseData,
  buildDbRefData,
  buildDefaultHealthEndpoint,
  buildEmailData,
  buildEntityData,
  buildExternalApiData,
  buildHookData,
  buildKafkaData,
  buildLangGraphData,
  buildPageRefData,
  buildPaymentsData,
  buildRedisCacheData,
  buildServiceData,
  buildStateStoreData,
  buildStorageData,
  buildStorageOperationRefData,
  buildTransformerData,
  buildTransformerRefData,
  buildTypesNodeData,
  buildVectorDbRefData,
  buildWebAppData,
  buildWebPageData,
  computeWebPageRenameEffects,
  ensureCanonicalLangGraphSchemaInMarkdown,
  isCanonicalLangGraphEntityName,
  nodeDataSchemas,
  planBetterAuthSchemaTables,
  planLangGraphSchemaTables,
  planWebAppAndPagesBundle,
  databaseDataSchema,
  dbRefDataSchema,
  emailDataSchema,
  entityDataSchema,
  externalDataSchema,
  findAndRemoveOrphanedGraphEdges,
  frontendActionStepSchema,
  findServicesForEmailNode,
  findWebAppsForEmailNode,
  getCreemWebhookInputFields,
  getEmailTemplateOutHandle,
  getEmailWebhookOutHandle,
  getPaymentsDiscountOutHandle,
  getPaymentsProductOutHandle,
  getPaymentsWebhookOutHandle,
  getResendWebhookInputFields,
  getSectionStateInHandle,
  getStateStoreFieldInHandle,
  getStateStoreFieldOutHandle,
  findLangGraphNodesForService,
  getWebPageActionOutHandle,
  getWebAppZoneHandleId,
  WEB_PAGE_IN_HANDLE,
  validateDatabaseEngine,
  validateEmailAddressInput,
  validateUniqueTransformerName,
  validateWebAppPageConnection,
  hookNodeDataSchema,
  kafkaDataSchema,
  langgraphDataSchema,
  pageRefDataSchema,
  paymentsDataSchema,
  redisCacheDataSchema,
  resolveConnectionSideEffects,
  serviceDataSchema,
  stateStoreNodeDataSchema,
  storageDataSchema,
  storageOperationRefDataSchema,
  transformerNodeDataSchema,
  transformerRefDataSchema,
  typesNodeDataSchema,
  vectorDbRefDataSchema,
  webAppDataSchema,
  webPageDataSchema,
} from "../index";

describe("@workspace/canvas builders & effects", () => {
  it("validates all Cluster 1 builders against canonical Zod schemas", () => {
    const authData = buildAuthData({ label: "BetterAuth" });
    expect(() => authDataSchema.parse(authData)).not.toThrow();
    expect(authData.framework).toBe("better_auth");
    expect(authData.provider).toBe("Better Auth");
    expect(authData.version).toBe("v1.4");

    const normalizedAuthData = buildAuthData({
      label: "BetterAuth",
      framework: "better-auth" as never,
      version: "v1.6",
    });
    expect(normalizedAuthData.framework).toBe("better_auth");
    expect(normalizedAuthData.provider).toBe("Better Auth");
    expect(normalizedAuthData.version).toBe("v1.4");

    const paymentsData = buildPaymentsData({ label: "Creem Billing" });
    expect(() => paymentsDataSchema.parse(paymentsData)).not.toThrow();

    const emailData = buildEmailData({ label: "Resend Mail" });
    expect(() => emailDataSchema.parse(emailData)).not.toThrow();
    expect(emailData.provider).toBe("resend");
    expect(emailData.capabilities?.receiving).toBe(true);
    expect(emailData.capabilities?.mailbox).toBe(true);

    const emailAuthEffect = resolveConnectionSideEffects({
      nodes: [
        { id: "email-1", type: "email", position: { x: 0, y: 0 }, data: emailData },
        { id: "auth-1", type: "auth", position: { x: 300, y: 0 }, data: authData },
      ],
      edges: [],
      sourceNode: { id: "email-1", type: "email", position: { x: 0, y: 0 }, data: emailData },
      targetNode: { id: "auth-1", type: "auth", position: { x: 300, y: 0 }, data: authData },
    });
    expect(emailAuthEffect.valid).toBe(true);
    expect(emailAuthEffect.edgeType).toBe("identity-connection");
    expect(emailAuthEffect.nodePatches[0]?.dataPatch.emailPlugin).toBeDefined();

    const webAppData = buildWebAppData({
      label: "SaaS Portal",
      authNodeId: "auth-1",
      existingNodes: [],
    });
    expect(() => webAppDataSchema.parse(webAppData)).not.toThrow();
    expect(webAppData.port).toBe("3000");

    const pageData = buildWebPageData({
      label: "Orders",
      route: "/orders/[orderId]?tab=summary",
      zoneId: "private",
      accessType: "private",
    });
    expect(() => webPageDataSchema.parse(pageData)).not.toThrow();
    expect(pageData.label).toBe("/orders/[orderId]");
    expect(pageData.route).toBe("/orders/[orderId]");
    expect(pageData.pathParams?.some((p) => p.name === "orderId")).toBe(true);
    expect(pageData.queryParams?.some((q) => q.name === "tab" && q.defaultValue === "summary")).toBe(true);

    const syncedParamPage = buildWebPageData({
      label: "/c",
      route: "/c",
      pathParams: [{ name: "id", type: "string", required: true, description: "Thread ID" }],
      queryParams: [{ name: "mode", type: "string", defaultValue: "stream", required: false }],
    });
    expect(() => webPageDataSchema.parse(syncedParamPage)).not.toThrow();
    expect(syncedParamPage.label).toBe("/c/[id]");
    expect(syncedParamPage.route).toBe("/c/[id]");
    expect(syncedParamPage.pathParams?.find((p) => p.name === "id")?.description).toBe("Thread ID");
    expect(syncedParamPage.queryParams?.find((q) => q.name === "mode")?.defaultValue).toBe("stream");

    const layoutData = buildWebPageData({
      label: "layout",
      isLayout: true,
      layoutSidebarInitialized: true,
      zoneId: "private",
      accessType: "private",
    });
    expect(() => webPageDataSchema.parse(layoutData)).not.toThrow();
    expect(layoutData.isLayout).toBe(true);

    const pageRefData = buildPageRefData({ targetPageId: "page-1", targetPageLabel: "Orders" });
    expect(() => pageRefDataSchema.parse(pageRefData)).not.toThrow();

    const storeData = buildStateStoreData({
      storeName: "useCartStore",
      fields: [{ id: "f-items", name: "items", type: "string[]", isArray: true }],
      actions: [{ id: "a-add", name: "addItem", targetFieldId: "f-items", actionType: "append" }],
    });
    expect(() => stateStoreNodeDataSchema.parse(storeData)).not.toThrow();

    const browserStorage = buildBrowserStorageData({
      storageName: "prefs",
      keys: [{ id: "k-theme", name: "theme", type: "string", defaultValue: "dark" }],
    });
    expect(() => browserStorageNodeDataSchema.parse(browserStorage)).not.toThrow();

    const hookData = buildHookData({
      scope: "zone",
      zoneId: "zone-private",
      hooks: [
        {
          name: "useOrders",
          hookType: "custom",
          inputParams: [{ name: "userId", type: "string" }],
          returnSchema: [{ name: "orders", type: "Order[]" }],
        },
      ],
    });
    expect(() => hookNodeDataSchema.parse(hookData)).not.toThrow();
  });

  it("validates all Cluster 2-5 builders against strict & canonical Zod schemas", () => {
    const serviceData = buildServiceData({
      label: "Orders Service",
      existingNodes: [{ id: "web-1", type: "webApp", data: { port: "3000" } }],
    });
    expect(() => serviceDataSchema.parse(serviceData)).not.toThrow();
    expect(serviceData.port).toBe("3001");
    expect(buildDefaultHealthEndpoint("srv-1").name).toBe("/health");

    const transformerData = buildTransformerData({
      functionName: "normalizeOrder",
      scope: "global",
      inputSchema: [{ name: "raw", type: "object" }],
      returnSchema: [{ name: "order", type: "Order" }],
      prompt: "Convert raw payload to normalized Order",
      customDependencies: [{ name: "lodash-es", version: "^4.17.21" }],
      packageImports: [
        { packageName: "lodash-es", namedImports: ["pick"] },
        { packageName: "uuid", namedImports: ["v4"] },
      ],
    });
    expect(() => transformerNodeDataSchema.parse(transformerData)).not.toThrow();
    expect(transformerData.packageImports).toHaveLength(2);
    expect(transformerData.packageImports?.[0]?.id).toMatch(/^pkgimp-/);
    expect(transformerData.customDependencies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "lodash-es", version: "^4.17.21" }),
        expect.objectContaining({ name: "uuid", version: "latest" }),
      ]),
    );

    const transformerRefData = buildTransformerRefData({
      transformerRef: "tr-1",
      targetServiceId: "srv-1",
    });
    expect(() => transformerRefDataSchema.parse(transformerRefData)).not.toThrow();

    const typesData = buildTypesNodeData({
      label: "Shared Types",
      types: [{ name: "Order", fields: [{ name: "id", type: "string" }] }],
    });
    expect(() => typesNodeDataSchema.parse(typesData)).not.toThrow();

    const dbData = buildDatabaseData({ label: "Postgres", dbEngine: "postgres" });
    expect(() => databaseDataSchema.parse(dbData)).not.toThrow();

    const entityData = buildEntityData({ label: "orders", databaseId: "db-1" });
    expect(() => entityDataSchema.parse(entityData)).not.toThrow();

    const dbRefData = buildDbRefData({ tableRef: "ent-1", databaseId: "db-1" });
    expect(() => dbRefDataSchema.parse(dbRefData)).not.toThrow();

    const redisCacheData = buildRedisCacheData({ schemaRef: "rschema-1", databaseId: "redis-1" });
    expect(() => redisCacheDataSchema.parse(redisCacheData)).not.toThrow();

    const vectorRef = buildVectorDbRefData({ collectionRef: "vec-ent-1", dbRef: "vec-db-1" });
    expect(() => vectorDbRefDataSchema.parse(vectorRef)).not.toThrow();

    const storageData = buildStorageData({ label: "Assets", buckets: [{ name: "avatars", public: true }] });
    expect(() => storageDataSchema.parse(storageData)).not.toThrow();

    const storageRef = buildStorageOperationRefData({
      storageNodeId: "stor-1",
      bucketId: storageData.buckets[0]!.id,
      bucketName: "avatars",
    });
    expect(() => storageOperationRefDataSchema.parse(storageRef)).not.toThrow();

    const kafkaData = buildKafkaData({ topics: [{ name: "order.created" }] });
    expect(() => kafkaDataSchema.parse(kafkaData)).not.toThrow();

    const externalData = buildExternalApiData({
      label: "Stripe Checkout",
      url: "https://api.stripe.com/v1/checkout/sessions",
      authType: "bearer",
    });
    expect(() => externalDataSchema.parse(externalData)).not.toThrow();

    const lgData = buildLangGraphData({ label: "Support Copilot" });
    expect(() => langgraphDataSchema.parse(lgData)).not.toThrow();

    const multiStepLgData = buildLangGraphData({
      label: "Multi-step Agent",
      graphSteps: [
        { name: "Router", type: "router" },
        { name: "Responder", type: "llm_call" },
      ],
      graphEdges: [
        { source: "START", targets: [{ id: "Router", kind: "step" }], isDefault: true },
        { source: "Router", targets: [{ id: "Responder", kind: "step" }], isDefault: true },
        { source: "Responder", targets: [{ id: "END", kind: "end" }], isDefault: true },
      ],
    });
    expect(() => langgraphDataSchema.parse(multiStepLgData)).not.toThrow();
    expect(multiStepLgData.graphSteps.length).toBe(2);
    expect(multiStepLgData.graphEdges[0]?.targets[0]?.id).toBe(multiStepLgData.graphSteps[0]?.id);
  });

  it("derives Cluster 1 state binding & action side-effects that survive orphan healing", () => {
    const webApp = { id: "app-1", type: "webApp", data: buildWebAppData({ label: "App" }) };
    const auth = { id: "auth-1", type: "auth", data: buildAuthData() };
    const authToApp = resolveConnectionSideEffects({
      nodes: [auth, webApp],
      edges: [],
      sourceNode: auth,
      targetNode: webApp,
    });
    expect(authToApp.valid).toBe(true);
    expect(authToApp.edgeType).toBe("identity-connection");
    expect(authToApp.nodePatches[0]?.dataPatch.authNodeId).toBe("auth-1");

    const store = {
      id: "store-1",
      type: "state_store",
      data: buildStateStoreData({
        storeName: "useOrdersStore",
        fields: [{ id: "f-orders", name: "orders", type: "string[]", isArray: true }],
      }),
    };
    const page = {
      id: "page-1",
      type: "webPage",
      data: {
        ...buildWebPageData({ label: "Dashboard", route: "/dashboard", zoneId: "private" }),
        sections: [
          {
            id: "sec-1",
            name: "Orders",
            actions: [{ id: "act-load", name: "fetchOrders", event: "onMount", actionSteps: [] }],
            stateObjects: [],
            componentBindings: [],
          },
        ],
      },
    };
    const service = {
      id: "srv-1",
      type: "service",
      data: buildServiceData({ label: "Orders API" }),
    };

    const storeToPage = resolveConnectionSideEffects({
      nodes: [store, page],
      edges: [],
      sourceNode: store,
      targetNode: page,
      sourceHandle: getStateStoreFieldOutHandle("f-orders"),
      targetHandle: getSectionStateInHandle("sec-1", "st-orders"),
    });
    expect(storeToPage.valid).toBe(true);
    expect(storeToPage.nodePatches).toHaveLength(1);
    const patchedSections = storeToPage.nodePatches[0]!.dataPatch.sections as Array<{
      id: string;
      stateObjects: Array<{ id: string; storeId?: string; fieldId?: string }>;
    }>;
    expect(patchedSections[0]!.stateObjects[0]!.id).toBe("st-orders");
    expect(patchedSections[0]!.stateObjects[0]!.storeId).toBe("store-1");
    expect(patchedSections[0]!.stateObjects[0]!.fieldId).toBe("f-orders");

    // TypesNode item -> StateStore field and WebPage section stateObject
    const typesNode = {
      id: "types-1",
      type: "types",
      data: {
        types: [{ id: "type-order", name: "OrderDTO", kind: "interface", fields: [] }],
      },
    };
    const typeToStore = resolveConnectionSideEffects({
      nodes: [typesNode, store],
      edges: [],
      sourceNode: typesNode,
      targetNode: store,
      sourceHandle: "type-out-type-order",
      targetHandle: getStateStoreFieldInHandle("f-orders"),
    });
    expect(typeToStore.valid).toBe(true);
    const patchedStoreFields = typeToStore.nodePatches[0]!.dataPatch.fields as Array<{
      id: string;
      type: string;
      customTypeId?: string;
    }>;
    expect(patchedStoreFields[0]?.type).toBe("OrderDTO[]");
    expect(patchedStoreFields[0]?.customTypeId).toBe("type-order");

    const typeToPage = resolveConnectionSideEffects({
      nodes: [typesNode, { ...page, data: { ...page.data, sections: patchedSections } }],
      edges: [],
      sourceNode: typesNode,
      targetNode: { ...page, data: { ...page.data, sections: patchedSections } },
      sourceHandle: "type-out-type-order",
      targetHandle: getSectionStateInHandle("sec-1", "st-orders"),
    });
    expect(typeToPage.valid).toBe(true);
    const typedPageSections = typeToPage.nodePatches[0]!.dataPatch.sections as Array<{
      stateObjects: Array<{ type: string; customTypeId?: string }>;
    }>;
    expect(typedPageSections[0]!.stateObjects[0]!.type).toBe("OrderDTO[]");
    expect(typedPageSections[0]!.stateObjects[0]!.customTypeId).toBe("type-order");

    const healed = findAndRemoveOrphanedGraphEdges({
      nodes: [store, { ...page, data: { ...page.data, sections: patchedSections } }],
      edges: [
        {
          id: "e-store-page",
          source: "store-1",
          target: "page-1",
          sourceHandle: getStateStoreFieldOutHandle("f-orders"),
          targetHandle: getSectionStateInHandle("sec-1", "st-orders"),
          type: "connection",
        },
      ],
    });
    expect(healed.changed).toBe(false);
    expect(healed.orphanedEdgeIds).toHaveLength(0);

    const actionToService = resolveConnectionSideEffects({
      nodes: [webApp, page, service],
      edges: [{ id: "e-zone", source: "app-1", target: "page-1", sourceHandle: "private-in", targetHandle: "page-in" }],
      endpoints: [{ id: "ep-1", nodeId: "srv-1", name: "/api/orders", type: "GET" }],
      sourceNode: page,
      targetNode: service,
      sourceHandle: getWebPageActionOutHandle("act-load"),
      targetHandle: "endpoint-in-ep-1",
    });
    expect(actionToService.valid).toBe(true);
    expect(actionToService.nodePatches.some((p) => p.nodeId === "app-1")).toBe(true);
  });

  it("auto-bridges global transformer -> service via transformer_ref", () => {
    const tr = {
      id: "tr-1",
      type: "transformer",
      position: { x: 60, y: 100 },
      data: buildTransformerData({ functionName: "formatOrder", scope: "global" }),
    };
    const srv = {
      id: "srv-1",
      type: "service",
      position: { x: 600, y: 100 },
      data: buildServiceData({ label: "Orders" }),
    };
    const res = resolveConnectionSideEffects({
      nodes: [tr, srv],
      edges: [],
      sourceNode: tr,
      targetNode: srv,
      sourceHandle: "transformer-out",
      targetHandle: "endpoint-in-ep-1",
    });
    expect(res.valid).toBe(true);
    expect(res.skipOriginalEdge).toBe(true);
    expect(res.createdNodes).toHaveLength(1);
    expect(res.createdNodes[0]?.type).toBe("transformer_ref");
    expect(res.createdEdges).toHaveLength(2);
  });

  it("connects Email template right handle to invoking Service endpoint and provisions email_send step", () => {
    const emailNode = {
      id: "email-1",
      type: "email",
      position: { x: 0, y: 0 },
      data: buildEmailData({ label: "Email" }),
    };
    const srvNode = {
      id: "srv-1",
      type: "service",
      position: { x: 400, y: 0 },
      data: buildServiceData({ label: "Users" }),
    };
    const res = resolveConnectionSideEffects({
      nodes: [emailNode, srvNode],
      edges: [],
      endpoints: [{ id: "ep-signup", nodeId: "srv-1", name: "/signup", type: "POST" }],
      sourceNode: emailNode,
      targetNode: srvNode,
      sourceHandle: getEmailTemplateOutHandle("tpl-welcome"),
      targetHandle: "endpoint-in-ep-signup",
    });
    expect(res.valid).toBe(true);
    expect(res.edgeData?.emailTemplateId).toBe("tpl-welcome");
    expect(res.edgeData?.emailTemplateName).toBe("welcome");
    expect(res.endpointPatches).toHaveLength(1);
    const steps = res.endpointPatches[0]?.patch.pipelineSteps as Array<Record<string, unknown>>;
    expect(steps).toHaveLength(1);
    expect(steps[0]?.type).toBe("email_send");
    expect(steps[0]?.emailNodeId).toBe("email-1");
    expect(steps[0]?.emailTemplateId).toBe("tpl-welcome");
    const bindings = steps[0]?.inputBindings as Array<{ argName: string }>;
    expect(bindings.some((b) => b.argName === "email")).toBe(true);
    expect(bindings.some((b) => b.argName === "appName")).toBe(true);
    expect(bindings.some((b) => b.argName === "name")).toBe(true);
    expect(bindings.some((b) => b.argName === "to")).toBe(false);
    expect(bindings.some((b) => b.argName === "subject")).toBe(false);
    expect(bindings.some((b) => b.argName === "html")).toBe(false);
  });

  it("connects Email webhook handler group to Service endpoint without creating an email_send step", () => {
    const emailNode = {
      id: "email-1",
      type: "email",
      position: { x: 0, y: 0 },
      data: {
        ...buildEmailData({ label: "Email" }),
        webhookHandlers: [
          {
            id: "wh-failures",
            events: ["email.bounced", "email.complained"],
          },
        ],
      },
    };
    const srvNode = {
      id: "srv-1",
      type: "service",
      position: { x: 400, y: 0 },
      data: buildServiceData({ label: "Users" }),
    };
    const res = resolveConnectionSideEffects({
      nodes: [emailNode, srvNode],
      edges: [],
      endpoints: [{ id: "ep-bounce", nodeId: "srv-1", name: "/email-bounced", type: "POST" }],
      sourceNode: emailNode,
      targetNode: srvNode,
      sourceHandle: getEmailWebhookOutHandle("wh-failures"),
      targetHandle: "endpoint-in-ep-bounce",
    });
    expect(res.valid).toBe(true);
    expect(res.edgeType).toBe("message");
    expect(res.edgeData?.emailWebhookHandlerId).toBe("wh-failures");
    expect(res.edgeData?.emailWebhookEvents).toEqual(["email.bounced", "email.complained"]);
    expect(res.edgeLabel).toBeUndefined();
    expect(res.edgeData?.label).toBeUndefined();
    expect(res.endpointPatches).toHaveLength(0);
  });

  it("connects Payments product and webhook handler handles to Service endpoints", () => {
    const paymentsNode = {
      id: "pay-1",
      type: "payments",
      position: { x: 0, y: 0 },
      data: {
        ...buildPaymentsData({
          label: "Creem Billing",
          discounts: [
            {
              id: "disc-launch",
              name: "Launch 20",
              code: "LAUNCH20",
              type: "percentage",
              percentage: 20,
              appliesToProducts: ["plan-pro"],
            },
          ],
        }),
        webhookHandlers: [
          {
            id: "pwh-subs",
            events: ["subscription.active", "subscription.canceled"],
          },
        ],
      },
    };
    const srvNode = {
      id: "srv-1",
      type: "service",
      position: { x: 400, y: 0 },
      data: buildServiceData({ label: "Billing" }),
    };

    const prodRes = resolveConnectionSideEffects({
      nodes: [paymentsNode, srvNode],
      edges: [],
      endpoints: [{ id: "ep-checkout", nodeId: "srv-1", name: "/checkout", type: "POST" }],
      sourceNode: paymentsNode,
      targetNode: srvNode,
      sourceHandle: getPaymentsProductOutHandle("plan-pro"),
      targetHandle: "endpoint-in-ep-checkout",
    });
    expect(prodRes.valid).toBe(true);
    expect(prodRes.edgeData?.paymentsProductId).toBe("plan-pro");
    expect(prodRes.edgeData?.paymentsProductName).toBe("Pro Plan");

    const discRes = resolveConnectionSideEffects({
      nodes: [paymentsNode, srvNode],
      edges: [],
      endpoints: [{ id: "ep-checkout", nodeId: "srv-1", name: "/checkout", type: "POST" }],
      sourceNode: paymentsNode,
      targetNode: srvNode,
      sourceHandle: getPaymentsDiscountOutHandle("disc-launch"),
      targetHandle: "endpoint-in-ep-checkout",
    });
    expect(discRes.valid).toBe(true);
    expect(discRes.edgeData?.paymentsDiscountId).toBe("disc-launch");
    expect(discRes.edgeData?.paymentsDiscountCode).toBe("LAUNCH20");

    const webhookRes = resolveConnectionSideEffects({
      nodes: [paymentsNode, srvNode],
      edges: [],
      endpoints: [{ id: "ep-webhook", nodeId: "srv-1", name: "/creem-hook", type: "POST" }],
      sourceNode: paymentsNode,
      targetNode: srvNode,
      sourceHandle: getPaymentsWebhookOutHandle("pwh-subs"),
      targetHandle: "endpoint-in-ep-webhook",
    });
    expect(webhookRes.valid).toBe(true);
    expect(webhookRes.edgeType).toBe("message");
    expect(webhookRes.edgeData?.paymentsWebhookHandlerId).toBe("pwh-subs");
    expect(webhookRes.edgeData?.paymentsWebhookEvents).toEqual([
      "subscription.active",
      "subscription.canceled",
    ]);

    const refundFields = getCreemWebhookInputFields(["refund.created"]).map((f) => f.name);
    expect(refundFields).toContain("object.refund_amount");
    expect(refundFields).toContain("object.refund_currency");
    expect(refundFields).toContain("object.reason");
    expect(refundFields).not.toContain("object.product.id");

    const disputeFields = getCreemWebhookInputFields(["dispute.created"]).map((f) => f.name);
    expect(disputeFields).toContain("object.amount");
    expect(disputeFields).toContain("object.currency");
    expect(disputeFields).toContain("object.transaction.id");

    const checkoutFields = getCreemWebhookInputFields(["checkout.completed"]).map((f) => f.name);
    expect(checkoutFields).toContain("object.product.id");
    expect(checkoutFields).toContain("object.order.amount_paid");
    expect(checkoutFields).toContain("object.feature");

    const receivedEmailFields = getResendWebhookInputFields(["email.received"]).map((f) => f.name);
    expect(receivedEmailFields).toContain("data.received_for");
    expect(receivedEmailFields).toContain("data.cc");
    expect(receivedEmailFields).toContain("data.bcc");
    expect(receivedEmailFields).not.toContain("data.text");
    expect(receivedEmailFields).not.toContain("data.html");

    const clickedEmailFields = getResendWebhookInputFields(["email.clicked"]).map((f) => f.name);
    expect(clickedEmailFields).toContain("data.click.timestamp");
    expect(clickedEmailFields).toContain("data.message_id");
    expect(clickedEmailFields).toContain("data.tags");

    const complainedFields = getResendWebhookInputFields(["email.complained"]).map((f) => f.name);
    expect(complainedFields).not.toContain("data.complaint");
    const openedFields = getResendWebhookInputFields(["email.opened"]).map((f) => f.name);
    expect(openedFields).not.toContain("data.open");
  });

  it("propagates Creem .env variables to connected WebApps when wiring Payments -> Auth or Payments -> WebApp", () => {
    const paymentsNode = {
      id: "pay-1",
      type: "payments",
      position: { x: -300, y: 0 },
      data: {
        label: "Billing",
        apiKeyEnv: "CREEM_API_KEY",
        webhookSecretEnv: "CREEM_WEBHOOK_SECRET",
        testModeEnv: "CREEM_TEST_MODE",
      },
    };
    const authNode = {
      id: "auth-1",
      type: "auth",
      position: { x: 0, y: 0 },
      data: { label: "Auth" },
    };
    const webAppNode = {
      id: "web-1",
      type: "webApp",
      position: { x: 300, y: 0 },
      data: { label: "SaaS App", envVars: [] },
    };

    // 1. Direct Payments -> WebApp
    const directRes = resolveConnectionSideEffects({
      nodes: [paymentsNode, webAppNode],
      edges: [],
      sourceNode: paymentsNode,
      targetNode: webAppNode,
    });
    expect(directRes.valid).toBe(true);
    const directPatch = directRes.nodePatches.find((p) => p.nodeId === "web-1");
    expect(directPatch?.dataPatch.paymentsNodeId).toBe("pay-1");
    const directEnvNames = ((directPatch?.dataPatch.envVars as Array<{ name: string }>) || []).map(
      (v) => v.name,
    );
    expect(directEnvNames).toEqual(
      expect.arrayContaining(["CREEM_API_KEY", "CREEM_WEBHOOK_SECRET", "CREEM_TEST_MODE"]),
    );

    // 2. Payments -> Auth when WebApp is already wired to Auth
    const existingAuthWebEdge = {
      id: "e-auth-web",
      source: "auth-1",
      target: "web-1",
      sourceHandle: "auth-out",
      targetHandle: "auth-in",
    };
    const viaAuthRes = resolveConnectionSideEffects({
      nodes: [paymentsNode, authNode, { ...webAppNode, data: { ...webAppNode.data, authNodeId: "auth-1" } }],
      edges: [existingAuthWebEdge],
      sourceNode: paymentsNode,
      targetNode: authNode,
    });
    expect(viaAuthRes.valid).toBe(true);
    expect(viaAuthRes.nodePatches.find((p) => p.nodeId === "auth-1")?.dataPatch.paymentsPlugin).toBeTruthy();
    const webEnvViaAuth = (
      (viaAuthRes.nodePatches.find((p) => p.nodeId === "web-1")?.dataPatch.envVars as Array<{ name: string }>) ||
      []
    ).map((v) => v.name);
    expect(webEnvViaAuth).toEqual(
      expect.arrayContaining(["CREEM_API_KEY", "CREEM_WEBHOOK_SECRET", "CREEM_TEST_MODE"]),
    );

    // 3. Auth -> WebApp when Payments is already wired to Auth
    const existingPayAuthEdge = {
      id: "e-pay-auth",
      source: "pay-1",
      target: "auth-1",
      sourceHandle: "injects-plugin-out",
      targetHandle: "payments-plugin-in",
    };
    const authToWebRes = resolveConnectionSideEffects({
      nodes: [paymentsNode, authNode, webAppNode],
      edges: [existingPayAuthEdge],
      sourceNode: authNode,
      targetNode: webAppNode,
    });
    expect(authToWebRes.valid).toBe(true);
    const webEnvOnAuthConnect = (
      (authToWebRes.nodePatches.find((p) => p.nodeId === "web-1")?.dataPatch.envVars as Array<{ name: string }>) ||
      []
    ).map((v) => v.name);
    expect(webEnvOnAuthConnect).toEqual(
      expect.arrayContaining([
        "BETTER_AUTH_SECRET",
        "BETTER_AUTH_URL",
        "AUTH_SERVICE_URL",
        "CREEM_API_KEY",
        "CREEM_WEBHOOK_SECRET",
        "CREEM_TEST_MODE",
      ]),
    );
  });

  it("propagates Resend email env vars onto connected Service, Auth, and WebApp nodes", () => {
    const emailNode = {
      id: "email-1",
      type: "email",
      position: { x: 0, y: 0 },
      data: {
        ...buildEmailData({
          label: "Resend Mail",
        }),
        apiKeyEnv: "CUSTOM_RESEND_KEY",
        fromEmailEnv: "CUSTOM_EMAIL_FROM",
        webhookSecretEnv: "CUSTOM_RESEND_WHSEC",
        receivingDomainEnv: "CUSTOM_RECEIVING_DOMAIN",
      },
    };
    const serviceNode = {
      id: "srv-1",
      type: "service",
      position: { x: 250, y: 0 },
      data: { label: "Notifications Service", envVars: [] },
    };
    const authNode = {
      id: "auth-1",
      type: "auth",
      position: { x: 200, y: 120 },
      data: { label: "Auth Server" },
    };
    const webAppNode = {
      id: "web-1",
      type: "webApp",
      position: { x: 450, y: 120 },
      data: { label: "SaaS App", envVars: [] },
    };

    const templateId = (emailNode.data.templates as Array<{ id: string }>)[0]!.id;
    const srvEndpointId = "ep-send";

    // 1. Email template -> Service endpoint adds email_send step and Resend env vars
    const srvRes = resolveConnectionSideEffects({
      nodes: [emailNode, serviceNode],
      edges: [],
      endpoints: [
        {
          id: srvEndpointId,
          nodeId: "srv-1",
          name: "/notify",
          type: "POST",
          pipelineSteps: [],
        },
      ],
      sourceNode: emailNode,
      targetNode: serviceNode,
      sourceHandle: getEmailTemplateOutHandle(templateId),
      targetHandle: `endpoint-in-${srvEndpointId}`,
    });
    expect(srvRes.valid).toBe(true);
    const srvPatch = srvRes.nodePatches.find((p) => p.nodeId === "srv-1");
    const srvEnvNames = ((srvPatch?.dataPatch.envVars as Array<{ name: string }>) || []).map(
      (v) => v.name,
    );
    expect(srvEnvNames).toEqual(
      expect.arrayContaining([
        "CUSTOM_RESEND_KEY",
        "CUSTOM_EMAIL_FROM",
        "CUSTOM_RESEND_WHSEC",
      ]),
    );

    // 2. Email -> Auth propagates Resend env vars onto WebApp wired to Auth
    const existingAuthWebEdge = {
      id: "e-auth-web",
      source: "auth-1",
      target: "web-1",
      sourceHandle: "auth-out",
      targetHandle: "auth-in",
    };
    const viaAuthRes = resolveConnectionSideEffects({
      nodes: [
        emailNode,
        authNode,
        { ...webAppNode, data: { ...webAppNode.data, authNodeId: "auth-1" } },
      ],
      edges: [existingAuthWebEdge],
      sourceNode: emailNode,
      targetNode: authNode,
      sourceHandle: "injects-plugin-out",
      targetHandle: "email-plugin-in",
    });
    expect(viaAuthRes.valid).toBe(true);
    expect(
      viaAuthRes.nodePatches.find((p) => p.nodeId === "auth-1")?.dataPatch.emailPlugin,
    ).toBeTruthy();
    const webEnvViaAuth = (
      (viaAuthRes.nodePatches.find((p) => p.nodeId === "web-1")?.dataPatch.envVars as Array<{
        name: string;
      }>) || []
    ).map((v) => v.name);
    expect(webEnvViaAuth).toEqual(
      expect.arrayContaining([
        "CUSTOM_RESEND_KEY",
        "CUSTOM_EMAIL_FROM",
        "CUSTOM_RESEND_WHSEC",
      ]),
    );

    // 3. Discovery helpers find connected service (via step or edge) and webApp (via auth)
    const edges = [
      existingAuthWebEdge,
      {
        id: "e-email-auth",
        source: "email-1",
        target: "auth-1",
        sourceHandle: "injects-plugin-out",
        targetHandle: "email-plugin-in",
      },
    ];
    const discoveredWebApps = findWebAppsForEmailNode(
      "email-1",
      [emailNode, authNode, webAppNode],
      edges,
    );
    expect(discoveredWebApps.map((w) => w.id)).toEqual(["web-1"]);

    const discoveredServices = findServicesForEmailNode(
      "email-1",
      [emailNode, serviceNode],
      [],
      [
        {
          nodeId: "srv-1",
          pipelineSteps: [{ type: "email_send", emailNodeId: "email-1", enabled: true }],
        },
      ],
    );
    expect(discoveredServices.map((s) => s.id)).toEqual(["srv-1"]);
  });

  it("validates single and semicolon-separated email address inputs", () => {
    // Valid single sender formats
    expect(validateEmailAddressInput("noreply@acme.com").valid).toBe(true);
    expect(validateEmailAddressInput("Acme <noreply@acme.com>").valid).toBe(true);
    expect(validateEmailAddressInput('"Acme, Inc." <noreply@acme.com>').valid).toBe(true);
    expect(validateEmailAddressInput("{{fromEmail}}").valid).toBe(true);
    expect(validateEmailAddressInput("").valid).toBe(true);

    // Invalid single sender formats
    expect(validateEmailAddressInput("not-an-email").valid).toBe(false);
    expect(validateEmailAddressInput("a@b.com; c@d.com", { allowMultiple: false }).valid).toBe(false);
    expect(validateEmailAddressInput("a@b.com, c@d.com", { allowMultiple: false }).valid).toBe(false);
    expect(validateEmailAddressInput("{{fromEmail}}", { allowTemplateVars: false }).valid).toBe(false);
    expect(validateEmailAddressInput("{{broken").valid).toBe(false);

    // Valid multiple semicolon-separated recipients
    const multiOk = validateEmailAddressInput(
      "ops@acme.com; Support <support@acme.com>; {{cc}}",
      { allowMultiple: true },
    );
    expect(multiOk.valid).toBe(true);
    expect(multiOk.addresses).toEqual([
      "ops@acme.com",
      "Support <support@acme.com>",
      "{{cc}}",
    ]);
    expect(validateEmailAddressInput("ops@acme.com;", { allowMultiple: true }).valid).toBe(true);

    // Invalid multiple recipient formats
    expect(validateEmailAddressInput("ops@acme.com, lead@acme.com", { allowMultiple: true }).valid).toBe(false);
    expect(validateEmailAddressInput("ops@acme.com;;lead@acme.com", { allowMultiple: true }).valid).toBe(false);
    expect(validateEmailAddressInput("; ops@acme.com", { allowMultiple: true }).valid).toBe(false);
    expect(validateEmailAddressInput("ops@acme.com; bad-addr", { allowMultiple: true }).valid).toBe(false);
  });

  it("plans public and hybrid WebApp + WebPage bundles deterministically without dangling redirects", () => {
    const publicBundle = planWebAppAndPagesBundle({
      appName: "Public Docs",
      securityPosture: "public",
      pages: [
        { route: "/", label: "Home" },
        { route: "/about", label: "About" },
      ],
    });
    expect(publicBundle.securityPosture).toBe("public");
    expect(publicBundle.webAppData.authMode).toBe("none");
    expect(publicBundle.webAppData.zones.map((z) => z.id)).toEqual(["public"]);
    expect(publicBundle.pages.some((p) => !p.data.isLayout && p.data.route === "/not-found")).toBe(true);
    expect(publicBundle.pages.some((p) => p.data.route === "/login")).toBe(false);

    const hybridBundle = planWebAppAndPagesBundle({
      appName: "SaaS Portal",
      protectionMode: "server-guard",
      authNodeId: "auth-1",
      pages: [
        { route: "/", label: "Landing", accessType: "public" },
        { route: "/dashboard", label: "Dashboard", accessType: "private" },
        { route: "/admin", label: "Admin", accessType: "role-gated", allowedRoles: ["admin"] },
        { route: "/team", label: "Team", accessType: "org-gated", allowedOrgRoles: ["owner", "admin"] },
      ],
    });
    expect(hybridBundle.securityPosture).toBe("hybrid");
    expect(hybridBundle.webAppData.authMode).toBe("better_auth");
    expect(hybridBundle.webAppData.zones.map((z) => z.id)).toEqual(
      expect.arrayContaining(["public", "private", "roles", "org"]),
    );
    const privateZone = hybridBundle.webAppData.zones.find((z) => z.id === "private");
    expect(privateZone?.protectionMode).toBe("server-guard");
    expect(privateZone?.parentId).toBeUndefined();
    const rolesZone = hybridBundle.webAppData.zones.find((z) => z.id === "roles");
    const orgZone = hybridBundle.webAppData.zones.find((z) => z.id === "org");
    expect(rolesZone?.parentId).toBe("private");
    expect(orgZone?.parentId).toBe("private");
    expect(rolesZone?.rule?.conditions).toEqual({
      kind: "group",
      op: "AND",
      children: [{ kind: "leaf", condition: { type: "customClaim", key: "role", op: "in", values: ["admin"] } }],
    });
    expect(orgZone?.rule?.conditions).toEqual({
      kind: "group",
      op: "AND",
      children: [
        { kind: "leaf", condition: { type: "org", op: "required" } },
        { kind: "leaf", condition: { type: "orgRole", op: "in", values: ["owner", "admin"] } },
      ],
    });
    // Auto-adds /not-found, /login, /register, and /unauthorized for role/org zones
    expect(hybridBundle.pages.some((p) => !p.data.isLayout && p.data.route === "/not-found")).toBe(true);
    expect(hybridBundle.pages.some((p) => !p.data.isLayout && p.data.route === "/login")).toBe(true);
    expect(hybridBundle.pages.some((p) => !p.data.isLayout && p.data.route === "/register")).toBe(true);
    expect(hybridBundle.pages.some((p) => !p.data.isLayout && p.data.route === "/unauthorized")).toBe(true);
    expect(hybridBundle.pages.some((p) => p.data.isLayout && p.zoneId === "private")).toBe(true);
  });

  it("plans canonical BetterAuth SchemaView tables, indexes, and FKs for Postgres and SQLite", () => {
    const pgPlan = planBetterAuthSchemaTables({
      databaseId: "db-pg",
      dbEngine: "postgres",
      isOrgEnabled: true,
      teamsEnabled: true,
      enabledPlugins: ["bearer", "jwt", "organization", "admin", "passkey", "twoFactor"],
      providers: { passkey: true },
    });

    expect(pgPlan.tableMappings.userEntityId).toBeDefined();
    expect(pgPlan.tableMappings.orgEntityId).toBeDefined();
    expect(pgPlan.tableMappings.teamEntityId).toBeDefined();
    expect(pgPlan.tableMappings.passkeyEntityId).toBeDefined();
    expect(pgPlan.tableMappings.twoFactorEntityId).toBeDefined();
    expect(pgPlan.tableMappings.jwksEntityId).toBeDefined();

    const pgUser = pgPlan.entities.find((e) => e.tableName === "user");
    expect(pgUser?.columns.find((c) => c.name === "id")?.type).toBe("UUID");
    expect(pgUser?.indexes.length).toBeGreaterThan(0);
    expect(pgPlan.foreignKeys.some((fk) => fk.targetTable === "session" && fk.sourceTable === "user")).toBe(true);
    expect(pgPlan.foreignKeys.some((fk) => fk.targetTable === "member" && fk.sourceTable === "organization")).toBe(true);

    const sqlitePlan = planBetterAuthSchemaTables({
      databaseId: "db-sqlite",
      dbEngine: "sqlite",
      isOrgEnabled: false,
      enabledPlugins: ["bearer"],
    });
    const sqliteUser = sqlitePlan.entities.find((e) => e.tableName === "user");
    expect(sqliteUser?.columns.find((c) => c.name === "id")?.type).toBe("TEXT");
    expect(sqlitePlan.tableMappings.orgEntityId).toBeUndefined();
  });

  it("enriches existing api_call actionSteps and db_operation pipelineSteps without duplicating on edge connection", () => {
    const pageNode = {
      id: "page-orders",
      type: "webPage",
      position: { x: 0, y: 0 },
      data: {
        label: "Orders",
        route: "/orders",
        sections: [
          {
            id: "sec-1",
            name: "Create Order Form",
            actions: [
              {
                id: "act-submit",
                name: "submitOrder",
                event: "submit",
                actionSteps: [
                  { id: "astep-1", order: 1, type: "api_call", method: "POST", route: "/api/orders" },
                  { id: "astep-2", order: 2, type: "state_mutation", stateTargetKind: "local", stateKey: "orders" },
                ],
              },
            ],
          },
        ],
      },
    };
    const serviceNode = {
      id: "srv-orders",
      type: "service",
      position: { x: 400, y: 0 },
      data: { label: "Orders Service", port: "3001" },
    };
    const dbRefNode = {
      id: "dbref-orders",
      type: "db_ref",
      position: { x: 800, y: 0 },
      data: { label: "Order", tableRef: "ent-orders", databaseId: "db-1" },
    };
    const endpoints = [
      {
        id: "ep-create-order",
        nodeId: "srv-orders",
        name: "/api/orders",
        type: "POST",
        pipelineSteps: [
          {
            id: "step-auth",
            name: "Verify Session",
            type: "auth_verify",
            enabled: true,
            outputVariable: "session",
          },
          {
            id: "step-db-1",
            name: "createOrder",
            type: "db_operation",
            enabled: true,
            tableNodeId: "ent-orders",
            operationId: "createOrder",
            outputVariable: "createdOrder",
            inputBindings: [{ argName: "total", source: { kind: "req_body", field: "total" } }],
          },
          {
            id: "step-ret",
            name: "Return Created Order",
            type: "return_response",
            enabled: true,
            statusCode: 201,
          },
        ],
      },
    ];

    const pageToService = resolveConnectionSideEffects({
      nodes: [pageNode, serviceNode],
      edges: [],
      endpoints,
      sourceNode: pageNode,
      targetNode: serviceNode,
      sourceHandle: "events-act-submit",
      targetHandle: "endpoint-in-ep-create-order",
    });
    expect(pageToService.valid).toBe(true);
    const patchedSections = pageToService.nodePatches.find((p) => p.nodeId === "page-orders")?.dataPatch
      .sections as Array<{ actions: Array<{ actionSteps: Array<Record<string, unknown>> }> }>;
    const updatedActionSteps = patchedSections[0]!.actions[0]!.actionSteps;
    expect(updatedActionSteps).toHaveLength(2);
    expect(updatedActionSteps[0]!.id).toBe("astep-1");
    expect(updatedActionSteps[0]!.endpointId).toBe("ep-create-order");
    expect(updatedActionSteps[0]!.serviceNodeId).toBe("srv-orders");
    expect(updatedActionSteps[0]!).not.toHaveProperty("endpointEnvVarName");
    expect(updatedActionSteps[0]!).not.toHaveProperty("method");
    expect(updatedActionSteps[0]!).not.toHaveProperty("url");
    expect(updatedActionSteps[0]!).not.toHaveProperty("route");
    expect(updatedActionSteps[0]!).not.toHaveProperty("targetNodeId");
    expect(updatedActionSteps[0]!).not.toHaveProperty("targetEndpointId");
    expect(frontendActionStepSchema.safeParse(updatedActionSteps[0]).success).toBe(true);
    expect(updatedActionSteps[1]!.type).toBe("state_mutation");

    const dbToService = resolveConnectionSideEffects({
      nodes: [dbRefNode, serviceNode],
      edges: [],
      endpoints,
      sourceNode: dbRefNode,
      targetNode: serviceNode,
      sourceHandle: "func-out-createOrder",
      targetHandle: "endpoint-in-ep-create-order",
    });
    expect(dbToService.valid).toBe(true);
    const patchedPipeline = dbToService.endpointPatches[0]?.patch.pipelineSteps as Array<
      Record<string, unknown>
    >;
    expect(patchedPipeline).toHaveLength(3);
    expect(patchedPipeline[1]!.id).toBe("step-db-1");
    expect(patchedPipeline[1]!.dbRefNodeId).toBe("dbref-orders");
    expect(patchedPipeline[1]!.databaseId).toBe("db-1");
    expect(patchedPipeline[1]!.outputVariable).toBe("createdOrder");
  });

  it("plans canonical LangGraph checkpointer SchemaView tables and injects predefined DB schema config in Design Docs", () => {
    expect(isCanonicalLangGraphEntityName("checkpoints")).toBe(true);
    expect(isCanonicalLangGraphEntityName("checkpoint_blobs")).toBe(true);
    expect(isCanonicalLangGraphEntityName("checkpoint_writes")).toBe(true);
    expect(isCanonicalLangGraphEntityName("checkpoint_migrations")).toBe(true);
    expect(isCanonicalLangGraphEntityName("langgraph_checkpoints")).toBe(true);
    expect(isCanonicalLangGraphEntityName("messages")).toBe(false);

    const pgPlan = planLangGraphSchemaTables({
      databaseId: "db-pg",
      checkpointerType: "postgres",
    });
    expect(pgPlan.checkpointerType).toBe("postgres");
    expect(pgPlan.entities.map((e) => e.tableName)).toEqual([
      "checkpoints",
      "checkpoint_blobs",
      "checkpoint_writes",
      "checkpoint_migrations",
    ]);
    expect(pgPlan.entities[0]?.nodeType).toBe("entity");
    expect(pgPlan.entities[0]?.indexes.length).toBeGreaterThan(0);

    const redisPlan = planLangGraphSchemaTables({
      databaseId: "redis-1",
      checkpointerType: "redis",
    });
    expect(redisPlan.checkpointerType).toBe("redis");
    expect(redisPlan.entities.map((e) => e.tableName)).toEqual([
      "langgraph_checkpoints",
      "langgraph_checkpoint_writes",
      "langgraph_checkpoint_blobs",
    ]);
    expect(redisPlan.entities[0]?.nodeType).toBe("redis_schema");

    const rawPlan = [
      "## Architecture",
      "- **Pattern**: Agentic monolith",
      "",
      "## SchemaView (Data Storage & Auth Tables)",
      "### PostgreSQL — App Tables",
      "- `conversations` (id PK, userId FK->user.id, title) | Indexes: idx_conversations_userId(userId)",
      "",
      "## LangGraphStudioView",
      "- Agent Graph (`SupportAgent`): LLM reasoning + tool calls, checkpointer: `postgres`",
    ].join("\n");

    const ensured = ensureCanonicalLangGraphSchemaInMarkdown(rawPlan);
    expect(ensured.checkpointer).toBe("postgres");
    expect(ensured.addedTables).toEqual([
      "checkpoints",
      "checkpoint_blobs",
      "checkpoint_writes",
      "checkpoint_migrations",
    ]);
    expect(ensured.markdown).toContain("### PostgreSQL — LangGraph Checkpointer Tables");
    expect(ensured.markdown).toContain("- **`checkpoints`** [langgraph]");
    expect(ensured.markdown).toContain("- **`checkpoint_migrations`** [langgraph]");

    const memoryPlan = rawPlan.replace("checkpointer: `postgres`", "checkpointer: `memory`");
    const memoryResult = ensureCanonicalLangGraphSchemaInMarkdown(memoryPlan);
    expect(memoryResult.checkpointer).toBe("memory");
    expect(memoryResult.addedTables).toEqual([]);
  });

  it("preserves granular role-gated, org-gated, and payment-gated accessType when wiring WebApp protected zones to WebPages", () => {
    const appData = buildWebAppData({
      label: "Portal",
      zones: [
        { id: "public", name: "Public", handleId: "public-in", accessType: "public" },
        { id: "roles", name: "Roles", handleId: "roles-in", accessType: "protected" },
      ],
      existingNodes: [],
    });
    const rolePageData = buildWebPageData({
      label: "Admin",
      route: "/admin",
      zoneId: "roles",
      accessType: "role-gated",
      allowedRoles: ["admin"],
    });
    const appNode = { id: "app-1", type: "webApp", position: { x: 0, y: 0 }, data: appData };
    const rolePageNode = { id: "page-admin", type: "webPage", position: { x: 300, y: 0 }, data: rolePageData };

    const effect = resolveConnectionSideEffects({
      nodes: [appNode, rolePageNode],
      edges: [],
      sourceNode: appNode,
      targetNode: rolePageNode,
      sourceHandle: "roles-in",
      targetHandle: WEB_PAGE_IN_HANDLE,
    });
    expect(effect.valid).toBe(true);
    expect(effect.nodePatches[0]?.dataPatch.accessType).toBe("role-gated");
    expect(effect.nodePatches[0]?.dataPatch.requireAuth).toBe(true);
    expect(effect.nodePatches[0]?.dataPatch.useZoneDefault).toBe(false);

    // UI-created zones use id="zone-public"/"zone-private" with handleId="public-in"/"private-in"
    expect(getWebAppZoneHandleId("zone-public")).toBe("public-in");
    expect(getWebAppZoneHandleId("zone-private")).toBe("private-in");

    const uiAppNode = {
      id: "app-ui",
      type: "webApp",
      position: { x: 0, y: 0 },
      data: {
        label: "UI App",
        zones: [
          { id: "zone-public", handleId: "public-in", accessType: "public" },
          { id: "zone-private", handleId: "private-in", accessType: "protected" },
        ],
      },
    };
    const settingsPage = {
      id: "page-settings",
      type: "webPage",
      position: { x: 300, y: 0 },
      data: buildWebPageData({ label: "Settings", route: "/settings", zoneId: "zone-private", accessType: "private" }),
    };
    const uiEffect = resolveConnectionSideEffects({
      nodes: [uiAppNode, settingsPage],
      edges: [],
      sourceNode: uiAppNode,
      targetNode: settingsPage,
      sourceHandle: "zone-private-in",
      targetHandle: WEB_PAGE_IN_HANDLE,
    });
    expect(uiEffect.valid).toBe(true);
    expect(uiEffect.sourceHandle).toBe("private-in");
    expect(uiEffect.nodePatches[0]?.dataPatch.accessType).toBe("private");

    const publicLayout = buildWebPageData({
      label: "layout",
      isLayout: true,
      zoneId: "public",
      accessType: "public",
    });
    expect(publicLayout.sections).toHaveLength(2);
    expect((publicLayout.sections[0] as { componentBindings?: Array<{ componentType?: string }> }).componentBindings?.[0]?.componentType).toBe("topbar");

    const privateLayout = buildWebPageData({
      label: "layout",
      isLayout: true,
      zoneId: "private",
      accessType: "private",
    });
    expect(privateLayout.sections).toHaveLength(2);
    expect((privateLayout.sections[0] as { componentBindings?: Array<{ componentType?: string }> }).componentBindings?.[0]?.componentType).toBe("sidebar");

    // Partial handles and zone.id -> zone.handleId resolution (e.g. id="protected", handleId="protected-in")
    const protectedAppNode = {
      id: "app-protected",
      type: "webApp",
      position: { x: 0, y: 0 },
      data: {
        label: "Protected App",
        zones: [
          { id: "protected", handleId: "protected-in", accessType: "protected" },
          { id: "public-in", handleId: "public-in", accessType: "public" },
        ],
      },
    };
    const dashboardPage = {
      id: "page-dashboard",
      type: "webPage",
      position: { x: 300, y: 0 },
      data: buildWebPageData({ label: "/dashboard", route: "/dashboard" }),
    };
    const partialEffect = resolveConnectionSideEffects({
      nodes: [protectedAppNode, dashboardPage],
      edges: [],
      sourceNode: protectedAppNode,
      targetNode: dashboardPage,
      sourceHandle: "protected",
    });
    expect(partialEffect.valid).toBe(true);
    expect(partialEffect.sourceHandle).toBe("protected-in");
    expect(partialEffect.targetHandle).toBe(WEB_PAGE_IN_HANDLE);
    expect(partialEffect.nodePatches[0]?.dataPatch.zoneId).toBe("protected");
    expect(partialEffect.nodePatches[0]?.dataPatch.accessType).toBe("private");
    expect(partialEffect.nodePatches[0]?.dataPatch.requireAuth).toBe(true);
  });

  it("connects WebPage action (events-*) to WebSocketNode client emitter (ws-client-emit-in-*) and provisions websocket_emit + websocketEnabled", () => {
    const page = {
      id: "page-chat",
      type: "webPage",
      position: { x: 0, y: 0 },
      data: buildWebPageData({
        label: "/chat",
        route: "/chat",
        sections: [
          {
            id: "sec-main",
            name: "Main Content",
            actions: [
              {
                id: "act-send",
                name: "sendMessage",
                event: "submit",
                actionSteps: [],
              },
            ],
          },
        ],
      }),
    };
    const wsNode = {
      id: "ws-1",
      type: "websocket",
      position: { x: 400, y: 0 },
      data: {
        label: "Chat Socket",
        clientEmitters: [
          {
            id: "wsce-send",
            name: "sendMessage",
            payloadSchema: {
              fields: [{ name: "text", type: "string", required: true }],
            },
          },
        ],
      },
    };

    const effect = resolveConnectionSideEffects({
      nodes: [page, wsNode],
      edges: [],
      sourceNode: page,
      targetNode: wsNode,
      sourceHandle: "events-act-send",
      targetHandle: "ws-client-emit-in-wsce-send",
    });

    expect(effect.valid).toBe(true);
    expect(effect.edgeType).toBe("connection");
    expect(effect.sourceHandle).toBe("events-act-send");
    expect(effect.targetHandle).toBe("ws-client-emit-in-wsce-send");
    const pagePatch = effect.nodePatches.find((p) => p.nodeId === "page-chat");
    expect(pagePatch?.dataPatch.websocketEnabled).toBe(true);
    const updatedSections = pagePatch?.dataPatch.sections as Array<{
      actions: Array<{ id: string; actionSteps: Array<Record<string, unknown>> }>;
    }>;
    const steps = updatedSections[0]?.actions[0]?.actionSteps ?? [];
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({
      type: "websocket_emit",
      websocketNodeId: "ws-1",
      websocketEmitterId: "wsce-send",
      websocketEmitterName: "sendMessage",
    });

    const subPage = {
      id: "page-sub",
      type: "webPage",
      position: { x: 0, y: 200 },
      data: {
        ...buildWebPageData({
          label: "/feed",
          route: "/feed",
        }),
        websocketEnabled: false,
        websocketListeners: [
          {
            id: "wscl-feed-1",
            websocketNodeId: "ws-1",
            websocketListenerId: "wscl-srv-1",
          },
        ],
      },
    };
    const subWsNode = {
      id: "ws-1",
      type: "websocket",
      position: { x: 400, y: 200 },
      data: {
        label: "Feed Socket",
        clientListeners: [{ id: "wscl-srv-1", name: "feed.updated" }],
      },
    };
    const subEffect = resolveConnectionSideEffects({
      nodes: [subPage, subWsNode],
      edges: [],
      sourceNode: subWsNode,
      targetNode: subPage,
      sourceHandle: "ws-client-listen-out-wscl-srv-1",
      targetHandle: "ws-client-listen-in-wscl-feed-1",
    });
    expect(subEffect.valid).toBe(true);
    expect(subEffect.nodePatches.find((p) => p.nodeId === "page-sub")?.dataPatch.websocketEnabled).toBe(true);

    const orphanRes = findAndRemoveOrphanedGraphEdges({
      nodes: [
        {
          id: subPage.id,
          type: subPage.type,
          data: { websocketListeners: subPage.data.websocketListeners },
        },
        {
          id: subWsNode.id,
          type: subWsNode.type,
        },
      ],
      edges: [
        {
          id: "e-ws-valid",
          source: "ws-1",
          target: "page-sub",
          sourceHandle: "ws-client-listen-out-wscl-srv-1",
          targetHandle: "ws-client-listen-in-wscl-feed-1",
        },
        {
          id: "e-ws-stale-rtc",
          source: "page-sub",
          target: "ws-1",
          sourceHandle: "rtc-out-wscl-feed-1",
          targetHandle: "ws-client-listen-in-wscl-srv-1",
        },
        {
          id: "e-ws-missing-wl",
          source: "page-sub",
          target: "ws-1",
          sourceHandle: "ws-client-listen-out-wscl-missing",
          targetHandle: "ws-client-listen-in-wscl-srv-1",
        },
      ],
    });
    expect(orphanRes.orphanedEdgeIds).toEqual(["e-ws-stale-rtc", "e-ws-missing-wl"]);
    expect(orphanRes.edges.map((e) => e.id)).toEqual(["e-ws-valid"]);
  });

  it("enforces shared DB engine, WebApp layout/route uniqueness, transformer uniqueness, and WebPage rename cascades", () => {
    expect(nodeDataSchemas.webApp).toBe(webAppDataSchema);
    expect(nodeDataSchemas.types).toBe(typesNodeDataSchema);

    const redisDb = {
      id: "redis-1",
      type: "redis_instance",
      data: buildDatabaseData({ label: "Redis", dbEngine: "redis" }),
    };
    const sqlDb = {
      id: "db-1",
      type: "database",
      data: buildDatabaseData({ label: "Postgres", dbEngine: "postgres" }),
    };
    const sqlEntity = {
      id: "ent-1",
      type: "entity",
      data: buildEntityData({ label: "users", dbType: "relational" }),
    };
    const redisEntity = {
      id: "rschema-1",
      type: "redis_schema",
      data: buildEntityData({ label: "session", dbType: "redis" }),
    };

    expect(validateDatabaseEngine(redisDb, sqlEntity).valid).toBe(false);
    expect(validateDatabaseEngine(sqlDb, redisEntity).valid).toBe(false);
    expect(validateDatabaseEngine(sqlDb, sqlEntity).valid).toBe(true);
    expect(validateDatabaseEngine(redisDb, redisEntity).valid).toBe(true);

    const mismatchEffect = resolveConnectionSideEffects({
      nodes: [redisDb, sqlEntity],
      edges: [],
      sourceNode: redisDb,
      targetNode: sqlEntity,
      sourceHandle: "database-source",
      targetHandle: "database-entity-target",
    });
    expect(mismatchEffect.valid).toBe(false);
    expect(mismatchEffect.reason).toContain("Redis");

    const webApp = {
      id: "app-1",
      type: "webApp",
      data: buildWebAppData({ label: "Portal" }),
    };
    const layout1 = {
      id: "page-layout-1",
      type: "webPage",
      data: buildWebPageData({ label: "layout", isLayout: true, zoneId: "private" }),
    };
    const layout2 = {
      id: "page-layout-2",
      type: "webPage",
      data: buildWebPageData({ label: "layout", isLayout: true, zoneId: "private" }),
    };
    const orders1 = {
      id: "page-orders-1",
      type: "webPage",
      data: buildWebPageData({ label: "Orders", route: "/orders", zoneId: "private" }),
    };
    const orders2 = {
      id: "page-orders-2",
      type: "webPage",
      data: buildWebPageData({ label: "Orders Copy", route: "orders", zoneId: "public" }),
    };
    const existingAppEdges = [
      {
        id: "e-layout",
        source: "app-1",
        target: "page-layout-1",
        sourceHandle: "private-in",
        targetHandle: "page-in",
      },
      {
        id: "e-orders",
        source: "app-1",
        target: "page-orders-1",
        sourceHandle: "private-in",
        targetHandle: "page-in",
      },
    ];

    const dupLayout = resolveConnectionSideEffects({
      nodes: [webApp, layout1, layout2],
      edges: existingAppEdges,
      sourceNode: webApp,
      targetNode: layout2,
      sourceHandle: "private-in",
      targetHandle: "page-in",
    });
    expect(dupLayout.valid).toBe(false);

    const dupRoute = validateWebAppPageConnection({
      webAppNode: webApp,
      pageNode: orders2,
      zoneHandle: "public-in",
      nodes: [webApp, orders1, orders2],
      edges: existingAppEdges,
    });
    expect(dupRoute.valid).toBe(false);
    expect(dupRoute.code).toBe("DUPLICATE_PAGE_ROUTE");

    const transformers = [
      { id: "tr-1", type: "transformer", data: { functionName: "formatOrder", label: "formatOrder" } },
    ];
    expect(
      validateUniqueTransformerName({ nodes: transformers, rawName: "Format Order" }).valid,
    ).toBe(false);
    expect(
      validateUniqueTransformerName({
        nodes: transformers,
        rawName: "Format Order",
        excludeNodeId: "tr-1",
      }),
    ).toEqual({ valid: true, formattedName: "formatOrder" });

    const authNode = {
      id: "auth-1",
      type: "auth",
      data: {
        redirects: {
          signInPageUrl: "/login",
          signInPageNodeId: "page-login",
          signInRedirectUrl: "/dashboard",
        },
      },
    };
    const rename = computeWebPageRenameEffects({
      pageNodeId: "page-login",
      existingPageData: { label: "/login", route: "/login" },
      newLabel: "/sign-in",
      nodes: [authNode],
    });
    expect(rename.pageDataPatch).toMatchObject({
      label: "/sign-in",
      path: "/sign-in",
      pageSlug: "sign-in",
      route: "/sign-in",
      isRoot: false,
    });
    expect(rename.authNodePatches).toEqual([
      {
        nodeId: "auth-1",
        redirects: {
          signInPageUrl: "/sign-in",
          signInPageNodeId: "page-login",
          signInRedirectUrl: "/dashboard",
        },
      },
    ]);
  });

  it("propagates LangGraph env vars to ServiceNode on connection and finds connected LangGraph nodes", () => {
    const lgNode = {
      id: "lg-1",
      type: "langgraph",
      data: {
        label: "Channel Assistant",
        envVars: [
          { id: "v1", name: "GROQ_API_KEY", description: "Groq key" },
          { id: "v2", name: "DATABASE_URL", description: "Checkpointer DB" },
        ],
      },
    };
    const svcNode = {
      id: "svc-1",
      type: "service",
      data: {
        label: "API Service",
        envVars: [{ id: "s1", name: "PORT" }],
      },
    };
    const ep = {
      id: "ep-1",
      nodeId: "svc-1",
      name: "/api/channels/:channelId/ai",
      type: "POST",
      pipelineSteps: [],
    };

    const effect = resolveConnectionSideEffects({
      nodes: [lgNode, svcNode],
      edges: [],
      endpoints: [ep],
      sourceNode: lgNode,
      targetNode: svcNode,
      sourceHandle: "langgraph-out",
      targetHandle: "endpoint-in-ep-1",
    });

    expect(effect.valid).toBe(true);
    expect(effect.endpointPatches).toHaveLength(1);
    const svcPatch = effect.nodePatches.find((p) => p.nodeId === "svc-1");
    expect(svcPatch).toBeDefined();
    const patchedEnvNames = (svcPatch?.dataPatch.envVars as Array<{ name: string }>).map(
      (v) => v.name,
    );
    expect(patchedEnvNames).toEqual(["PORT", "GROQ_API_KEY", "DATABASE_URL"]);

    const foundByStep = findLangGraphNodesForService(
      svcNode,
      [lgNode, svcNode],
      [],
      [{ nodeId: "svc-1", pipelineSteps: [{ type: "langgraph_invoke", langGraphTargetNodeId: "lg-1" }] }],
    );
    expect(foundByStep.map((n) => n.id)).toEqual(["lg-1"]);
  });
});
