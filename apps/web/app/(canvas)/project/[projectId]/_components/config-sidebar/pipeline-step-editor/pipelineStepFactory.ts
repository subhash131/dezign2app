import {
  Endpoint,
  BackendNode,
  AnyMessagingResource,
  ServiceWebSocketListener,
} from "@workspace/canvas/types";
import {
  buildEmailTemplateSendStep,
  getPaymentsActionDefinition,
  getWebRtcEmitterFunctionName,
  getWebSocketEmitterFunctionName,
  resolveServerTargets,
} from "@workspace/canvas";
import {
  StepType,
  PipelineStepDraft,
  StepBinding,
} from "./types";
import {
  generateId,
  ensureDatabaseRefConnection,
  ensureEmailTemplateConnection,
  ensurePaymentsConnection,
  ensurePageRefConnection,
  ensureServerPushConnection,
  ensureStorageOperationRefConnection,
  ensureLangGraphConnection,
  ensureTransformerConnection,
  ensureServiceCallConnection,
  ensureWebSocketEmitConnection,
  ensureWebRtcEmitConnection,
} from "./utils";
import { upsertDerivedConnection } from "./pushToClientUtils";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { ensureWsPackageInService } from "@/lib/stores/backendCanvas/packageTypesSync";
import {
  getEntityDbOperations,
  getDbOperationExpectedArgs,
} from "@/lib/utils/entityOperationsHelper";
import {
  getStorageOperations,
  computeStorageOpBindings,
} from "@/lib/utils/storageOperationsHelper";
import { toFolderName, toPascalCase, toTableName, toVarName } from "@/lib/compiler/utils";

export interface CreateDefaultStepDraftParams {
  type: StepType;
  stepNumber: number;
  allNodes: BackendNode[];
  endpoint?: Endpoint;
  consumedEvent?: AnyMessagingResource;
  webSocketListener?: ServiceWebSocketListener;
  serviceNodeId?: string;
  canvasTargetNodeId?: string;
  canvasTargetHandle?: string;
  canvasSourceHandle?: string;
  existingSteps?: PipelineStepDraft[];
}

export function getDefaultVariableName(type: StepType, stepNumber: number): string {
  switch (type) {
    case "variable":
      return `customVar${stepNumber}`;
    case "transform":
      return `transformedData${stepNumber}`;
    case "db_operation":
      return `dbResult${stepNumber}`;
    case "redis_operation":
      return `cachedResult${stepNumber}`;
    case "storage_operation":
      return `storageResult${stepNumber}`;
    case "kafka_publish":
      return `publishResult${stepNumber}`;
    case "service_call":
      return `serviceResponse${stepNumber}`;
    case "external_call":
      return `externalResult${stepNumber}`;
    case "email_send":
      return `emailResult${stepNumber}`;
    case "payments_operation":
      return `paymentResult${stepNumber}`;
    case "condition":
      return `condition${stepNumber}Result`;
    case "try_catch":
      return `tryCatch${stepNumber}Result`;
    case "switch":
      return `switch${stepNumber}Result`;
    case "parallel":
      return `parallel${stepNumber}Results`;
    case "loop":
      return `loop${stepNumber}Results`;
    case "early_return":
      return `earlyReturn${stepNumber}`;
    case "langgraph_invoke":
      return `agentResult${stepNumber}`;
    case "return_response":
      return "";
    case "sse":
      return `sseResult${stepNumber}`;
    case "webhook_push":
      return `webhookResult${stepNumber}`;
    case "webrtc_emit":
      return `rtcEmitResult${stepNumber}`;
    case "websocket_emit":
      return `wsEmitResult${stepNumber}`;
    case "auth_verify":
      return `verifiedAuth${stepNumber}`;
    default:
      return `step${stepNumber}Result`;
  }
}

export function createDefaultStepDraft({
  type,
  stepNumber,
  allNodes,
  endpoint,
  consumedEvent,
  webSocketListener,
  serviceNodeId,
  canvasTargetNodeId,
  canvasTargetHandle,
  canvasSourceHandle,
  existingSteps,
}: CreateDefaultStepDraftParams): PipelineStepDraft {
  const id = generateId();
  const defaultVar = getDefaultVariableName(type, stepNumber);
  const isConsumer = Boolean(consumedEvent || webSocketListener);
  const effectiveConsumedEventId = consumedEvent?.id || webSocketListener?.id;
  const attachNodeId = canvasTargetNodeId || serviceNodeId;

  let initialFields: Partial<PipelineStepDraft> = {};

  if (type === "auth_verify") {
    const firstAuthNode = allNodes.find((n) => n.type === "auth");
    const declaredAuthHeader = endpoint?.headers?.find(
      (h) =>
        (h.name || "").trim().toLowerCase() === "authorization" ||
        (h.key || "").trim().toLowerCase() === "authorization",
    );
    const defaultHttpHeaderField =
      declaredAuthHeader?.name?.trim() || declaredAuthHeader?.key?.trim() || "Authorization";
    // Default token binding to Kafka event_headers.authorization in consumers,
    // or req.headers.Authorization in HTTP endpoints.
    initialFields = {
      name: "Verify Auth Token",
      outputVariable: defaultVar,
      authVerifyAuthNodeId: firstAuthNode?.id,
      authVerifyMode: "jwks",
      authVerifyExpirationPolicy: isConsumer ? "verify_signature_ignore_exp" : "strict",
      inputBindings: [
        {
          argName: "token",
          source: isConsumer
            ? { kind: "event_headers", field: "authorization" }
            : { kind: "req_headers", field: defaultHttpHeaderField },
        },
      ],
    };
  } else if (type === "variable") {
    initialFields = {
      name: `Variable: ${defaultVar}`,
      outputVariable: defaultVar,
      declarationKind: "let",
      variableOperation: "declare",
      variableDataType: "string",
      variableSource: { kind: "inline", value: "" },
      variableOperator: "=",
    };
  } else if (type === "transform") {
    const allTransformerNodes = allNodes.filter(
      (n) => n.type === "transformer" || n.type === "transformer_ref",
    );
    const firstTransformer = allTransformerNodes[0];
    const rawFnName =
      firstTransformer?.data?.functionName ||
      firstTransformer?.data?.label ||
      "transformData";
    const fnName = toVarName(rawFnName);
    const varName = `${fnName}Result`;

    let connectionResult;
    if (firstTransformer && attachNodeId && (endpoint?.id || effectiveConsumedEventId || canvasTargetHandle)) {
      connectionResult = ensureTransformerConnection({
        transformerNodeId: firstTransformer.id,
        functionName: rawFnName,
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        consumedEventId: effectiveConsumedEventId,
        targetHandle: canvasTargetHandle,
        allNodes,
      });
    }

    const tNodeId = connectionResult?.transformerNodeId || firstTransformer?.id;
    const isGlobal =
      firstTransformer?.type === "transformer_ref" ||
      firstTransformer?.data?.scope === "global" ||
      firstTransformer?.data?.isGlobal === true;

    const returnSchema = Array.isArray(firstTransformer?.data?.returnSchema)
      ? firstTransformer.data.returnSchema
      : [{ name: "result", type: "string", required: true }];

    initialFields = {
      name: varName,
      outputVariable: varName,
      transformerNodeId: tNodeId,
      functionRef: firstTransformer
        ? {
            name: fnName,
            importPath: isGlobal
              ? "@workspace/transformers"
              : `../transformers/${fnName}`,
            isGlobal,
            inputSchema: firstTransformer.data?.inputSchema || [],
            returnSchema,
          }
        : undefined,
      outputSchema: returnSchema,
      inputBindings: [],
    };
  } else if (type === "db_operation") {
    const allEntityNodes = allNodes.filter(
      (n) => (n.type === "entity" || n.type === "db_ref") && n.data?.dbType !== "redis",
    );
    const dbNodes = allNodes.filter(
      (n) =>
        n.type === "database" &&
        n.data?.dbEngine !== "redis" &&
        n.data?.dbType !== "redis",
    );
    const firstEntity = allEntityNodes[0];
    const targetDbId = firstEntity?.data?.databaseId || dbNodes[0]?.id;

    let defaultOp;
    let importPath: string | undefined;
    let varName = defaultVar;

    if (firstEntity) {
      const ops = getEntityDbOperations(firstEntity, allNodes);
      defaultOp = ops[0];
      const tableLabel = firstEntity.data?.label || firstEntity.data?.tableRef || "table";
      importPath = `@workspace/db/helpers/${toTableName(tableLabel)}`;
      if (defaultOp) {
        varName = `${toVarName(defaultOp.name)}Result`;
      }
    }

    let initialBindings: StepBinding[] = [];
    if (firstEntity && defaultOp) {
      const expected = getDbOperationExpectedArgs(defaultOp, firstEntity);
      initialBindings = expected.map((arg) => ({
        argName: arg.name,
        source: { kind: "req_body", field: "" },
      }));
    }

    const connectionResult = ensureDatabaseRefConnection({
      stepId: id,
      tableNodeId: firstEntity?.id,
      databaseId: targetDbId,
      serviceNodeId: attachNodeId,
      endpointId: endpoint?.id,
      consumedEventId: effectiveConsumedEventId,
      targetHandle: canvasTargetHandle,
      functionName: defaultOp?.name,
    });

    const isArrayOp = Boolean(
      defaultOp &&
        (defaultOp.kind === "findAll" ||
          (defaultOp.name || "").toLowerCase().includes("findall") ||
          (defaultOp.returnType && (defaultOp.returnType.includes("[]") || defaultOp.returnType.includes("Array<")))),
    );

    const schemaFields = isArrayOp
      ? []
      : defaultOp?.kind === "delete"
      ? [
          { name: "success", type: "boolean", required: true },
          { name: "message", type: "string", required: true },
        ]
      : (firstEntity?.data?.columns || []).map((c: any) => ({
          name: c.name,
          type: c.type || "string",
          required: Boolean(c.isPrimaryKey || c.isNotNull),
        }));

    initialFields = {
      databaseId: targetDbId,
      tableNodeId: firstEntity?.id || connectionResult?.dbRefNodeId,
      dbRefNodeId: connectionResult?.dbRefNodeId,
      operationId: defaultOp?.id,
      functionRef: defaultOp && importPath
        ? {
            name: defaultOp.name,
            importPath,
            signature: defaultOp.signature,
            returnIsArray: isArrayOp,
          }
        : undefined,
      outputSchema: schemaFields,
      name: varName,
      outputVariable: varName,
      inputBindings: initialBindings,
    };
  } else if (type === "redis_operation") {
    const redisCacheNodes = allNodes.filter((n) => n.type === "redis-cache");
    const firstCache = redisCacheNodes[0];
    const schemaRef = firstCache?.data?.schemaRef;
    const targetSchemaNode = allNodes.find((n) => n.id === schemaRef) || firstCache;
    const instanceId = firstCache?.data?.databaseId || targetSchemaNode?.data?.databaseId;
    const targetInstanceNode = allNodes.find((n) => n.id === instanceId);
    const instanceLabel = targetInstanceNode?.data?.label || "primary-redis-cache";
    const importPath = `@workspace/${toFolderName(instanceLabel)}`;

    const ops = targetSchemaNode ? getEntityDbOperations(targetSchemaNode, allNodes) : [];
    const defaultOp = ops[0];
    const tableNodeId = schemaRef || firstCache?.id;
    const varName = defaultOp
      ? `${toVarName(defaultOp.name)}Result`
      : defaultVar;

    initialFields = {
      databaseId: instanceId,
      tableNodeId: tableNodeId,
      operationId: defaultOp?.id,
      functionRef: defaultOp
        ? {
            name: defaultOp.name,
            importPath,
            signature: defaultOp.signature,
          }
        : undefined,
      name: varName,
      outputVariable: varName,
      inputBindings: [],
    };
  } else if (type === "storage_operation") {
    const storageNodes = allNodes.filter((n) => n.type === "storage");
    const firstStorage = storageNodes[0];
    const targetStorageId = firstStorage?.id;
    const buckets = firstStorage?.data?.buckets || [];
    const firstBucket = buckets[0]?.name || "default-bucket";
    const rawLabel = firstStorage?.data?.label || "storage";
    const packageFolder = toFolderName(rawLabel) || "storage";

    const ops = getStorageOperations(firstStorage);
    const defaultOp = ops[0];
    const varName = defaultOp?.kind === "presign_upload" ? "uploadUrl" : defaultVar;
    const nextBindings = computeStorageOpBindings(defaultOp, [], firstBucket);

    const connectionResult = ensureStorageOperationRefConnection({
      storageNodeId: targetStorageId,
      bucketId: firstBucket,
      serviceNodeId: attachNodeId,
      endpointId: endpoint?.id,
      consumedEventId: effectiveConsumedEventId,
      targetHandle: canvasTargetHandle,
      functionName: defaultOp?.name || "getUploadPresignedUrl",
    });

    initialFields = {
      name: defaultOp?.label || "Storage Operation",
      storageNodeId: targetStorageId || connectionResult?.storageRefNodeId,
      brokerNodeId: targetStorageId || connectionResult?.storageRefNodeId,
      bucketId: firstBucket,
      operationId: defaultOp?.id,
      outputVariable: varName,
      functionRef: {
        name: defaultOp?.name || "getUploadPresignedUrl",
        importPath: `@workspace/${packageFolder}/operations`,
        signature: defaultOp?.signature,
      },
      inputBindings: nextBindings,
    };
  } else if (type === "service_call") {
    const availableServices = allNodes.filter(
      (n) =>
        (n.type === "service" || n.type === "serverless" || n.type === "worker") &&
        (!serviceNodeId || n.id !== serviceNodeId),
    );
    const firstService = availableServices[0];
    const allStoreEndpoints = useBackendCanvasStore.getState().endpoints;
    const serviceEndpoints: Endpoint[] = firstService
      ? allStoreEndpoints.filter((e) => e.nodeId === firstService.id).length > 0
        ? allStoreEndpoints.filter((e) => e.nodeId === firstService.id)
        : firstService.data?.endpoints || []
      : [];
    const firstEp = serviceEndpoints[0];
    const serviceLabel = firstService?.data?.label || "service";
    const pascalService = toPascalCase(serviceLabel);
    const folderName = firstService?.data?.serviceFolder || toFolderName(serviceLabel);
    const rawEpName = firstEp?.name?.replace(/[^a-zA-Z0-9]/g, "") || "call";
    const method = firstEp?.type || "GET";
    const methodLower = method.toLowerCase();
    const cleanedEpName = rawEpName.toLowerCase().startsWith(methodLower)
      ? rawEpName.slice(methodLower.length)
      : rawEpName;
    const pascalEp = toPascalCase(`${methodLower}_${cleanedEpName || "call"}`);
    const fnName = `call${pascalService}${pascalEp}`;
    const varName = firstService ? `${toVarName(serviceLabel)}Response` : defaultVar;

    if (firstService && firstEp) {
      ensureServiceCallConnection({
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        sourceHandle: canvasSourceHandle,
        targetServiceId: firstService.id,
        targetEndpointId: firstEp.id,
      });
    }

    initialFields = {
      name: varName,
      outputVariable: varName,
      databaseId: firstService?.id,
      tableNodeId: firstEp?.id,
      operationId: firstEp ? `call-${serviceLabel}-${firstEp.name || "call"}` : undefined,
      functionRef: firstService
        ? {
            name: fnName,
            importPath: `@workspace/services/${folderName}`,
            signature: `call${pascalService}${pascalEp}(params?: Record<string, unknown>, body?: Record<string, unknown>): Promise<unknown>`,
          }
        : undefined,
      inputBindings: [],
    };
  } else if (type === "external_call") {
    const extNodes = allNodes.filter((n) => n.type === "external");
    const firstExt = extNodes[0];
    const fnName = toVarName(firstExt?.data?.functionName || firstExt?.data?.label || "callExternalApi");
    const varName = `${fnName}Response`;
    const allStoreEndpoints = useBackendCanvasStore.getState().endpoints;
    const extEndpoints = firstExt ? allStoreEndpoints.filter((e) => e.nodeId === firstExt.id) : [];
    const firstEp = extEndpoints[0] || firstExt?.data?.endpoints?.[0];
    const inputBindings: StepBinding[] = (firstExt?.data?.inputVariables || []).map((v) => ({
      argName: v.name,
      source: { kind: "req_body", field: v.name },
    }));
    initialFields = {
      databaseId: firstExt?.id,
      externalNodeId: firstExt?.id,
      tableNodeId: firstEp?.id,
      externalEndpointId: firstEp?.id,
      operationId: firstEp ? `${firstEp.type || "POST"}_${firstEp.name}` : undefined,
      name: varName,
      outputVariable: varName,
      functionRef: firstExt
        ? {
            name: fnName,
            importPath: "@workspace/external-apis",
          }
        : undefined,
      inputBindings,
    };
  } else if (type === "email_send") {
    const emailNodes = allNodes.filter((n) => n.type === "email");
    const firstEmail = emailNodes[0];
    const firstTemplate = firstEmail?.data?.templates?.[0];
    if (firstEmail) {
      const built = buildEmailTemplateSendStep({
        stepId: id,
        emailNodeId: firstEmail.id,
        template: firstTemplate,
        existingOutputVariables: (existingSteps || [])
          .map((s) => s.outputVariable)
          .filter((v): v is string => Boolean(v)),
      });
      initialFields = {
        ...built,
      };
      if (attachNodeId) {
        ensureEmailTemplateConnection({
          emailNodeId: firstEmail.id,
          emailTemplateId: firstTemplate?.id,
          serviceNodeId: attachNodeId,
          endpointId: endpoint?.id,
          consumedEventId: effectiveConsumedEventId,
          targetHandle: canvasTargetHandle,
        });
      }
    } else {
      initialFields = {
        emailMode: "send",
        functionRef: {
          name: "sendEmail",
          importPath: "@/lib/resend",
        },
        inputBindings: [
          { argName: "to", source: { kind: "req_body", field: "email" } },
          { argName: "subject", source: { kind: "req_body", field: "subject" } },
          { argName: "html", source: { kind: "req_body", field: "html" } },
        ],
      };
    }
  } else if (type === "payments_operation") {
    const paymentsNodes = allNodes.filter((n) => n.type === "payments");
    const firstPayments = paymentsNodes[0];
    const firstPlan = firstPayments?.data?.plans?.[0];
    const actionDef = getPaymentsActionDefinition("create_checkout");
    const initialBindings: StepBinding[] = [];
    if (firstPlan) {
      initialBindings.push({
        argName: "productId",
        source: firstPlan.creemProductIdEnv
          ? { kind: "env", field: firstPlan.creemProductIdEnv }
          : { kind: "inline", value: firstPlan.creemProductId || firstPlan.id },
      });
    } else {
      initialBindings.push({
        argName: "productId",
        source: { kind: "req_body", field: "productId" },
      });
    }
    initialBindings.push({
      argName: "units",
      source: { kind: "inline", value: "1" },
    });
    initialFields = {
      paymentsNodeId: firstPayments?.id,
      databaseId: firstPayments?.id,
      paymentsAction: "create_checkout",
      ...(firstPlan ? { paymentsProductId: firstPlan.id } : {}),
      functionRef: {
        name: actionDef?.helperName || "createCheckout",
        importPath: "../lib/creem",
      },
      inputBindings: initialBindings,
    };
    if (firstPayments && attachNodeId) {
      ensurePaymentsConnection({
        paymentsNodeId: firstPayments.id,
        paymentsProductId: firstPlan?.id,
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        consumedEventId: effectiveConsumedEventId,
        targetHandle: canvasTargetHandle,
      });
    }
  } else if (type === "condition") {
    initialFields = {
      conditionExpr: {
        left: { kind: "req_body", field: "" },
        operator: "truthy",
      },
      thenSteps: [],
      elseSteps: [],
    };
  } else if (type === "try_catch") {
    initialFields = {
      trySteps: [],
      catchSteps: [],
    };
  } else if (type === "switch") {
    initialFields = {
      switchSource: { kind: "req_body", field: "" },
      switchCases: [
        {
          id: generateId(),
          value: "option_1",
          label: "Option 1",
          steps: [],
        },
      ],
      switchDefault: [],
    };
  } else if (type === "parallel") {
    initialFields = {
      parallelBranches: [
        { id: generateId(), label: "Branch 1", steps: [] },
        { id: generateId(), label: "Branch 2", steps: [] },
      ],
      failureMode: "all",
    };
  } else if (type === "loop") {
    initialFields = {
      loopSource: { kind: "req_body", field: "" },
      iteratorVariable: "item",
      loopBody: [],
    };
  } else if (type === "early_return") {
    initialFields = {
      statusCode: 404,
      inputBindings: [],
    };
  } else if (type === "langgraph_invoke") {
    const allLangGraphNodes = allNodes.filter((n) => n.type === "langgraph");
    const usedTargetIds = new Set(
      existingSteps
        ?.filter((s) => s.type === "langgraph_invoke")
        .map((s) => s.langGraphTargetNodeId)
        .filter(Boolean),
    );
    const chosenAgent =
      allLangGraphNodes.find((n) => !usedTargetIds.has(n.id)) ||
      allLangGraphNodes[0];
    const connectionResult = ensureLangGraphConnection({
      langGraphNodeId: chosenAgent?.id,
      serviceNodeId: attachNodeId,
      endpointId: endpoint?.id,
      consumedEventId: effectiveConsumedEventId,
      targetHandle: canvasTargetHandle,
    });
    const effectiveLgId = connectionResult?.langGraphNodeId || chosenAgent?.id;
    const effectiveLgNode =
      allNodes.find((n) => n.id === effectiveLgId) ||
      useBackendCanvasStore.getState().nodes.find((n) => n.id === effectiveLgId) ||
      chosenAgent;
    const agentLabel = effectiveLgNode?.data?.label || "AI Agent";
    const varName = `${toVarName(agentLabel)}Result`;
    const stateChannels = effectiveLgNode?.data?.stateChannels || [];
    const defaultStateMapping: Record<string, string> = {};
    if (stateChannels.length > 0) {
      stateChannels.forEach((ch) => {
        if (ch.key === "thread_id" || ch.key === "threadId") return;
        if (ch.key === "messages") {
          defaultStateMapping[ch.key] = isConsumer ? "event.message" : "body.message";
        } else {
          defaultStateMapping[ch.key] = isConsumer ? `event.${ch.key}` : `body.${ch.key}`;
        }
      });
    } else {
      defaultStateMapping["messages"] = isConsumer ? "event.message" : "body.message";
    }

    const isGetOrHistory =
      !isConsumer &&
      Boolean(
        endpoint &&
          (endpoint.type === "GET" ||
            (endpoint.name &&
              (endpoint.name.toLowerCase().includes("history") ||
                endpoint.name.toLowerCase().includes("messages")))),
      );

    let defaultThreadSource = isConsumer ? "event.thread_id" : "body.thread_id";
    if (isGetOrHistory) {
      const epPath = endpoint?.name || "";
      if (epPath.includes(":threadId")) {
        defaultThreadSource = "params.threadId";
      } else if (epPath.includes(":id")) {
        defaultThreadSource = "params.id";
      } else {
        defaultThreadSource = "query.thread_id";
      }
    }

    const memoryConfig = effectiveLgNode?.data?.memoryConfig;
    const hasMemory = Boolean(
      memoryConfig &&
      memoryConfig.enabled !== false &&
      memoryConfig.checkpointer,
    );

    initialFields = {
      name: isGetOrHistory ? `${agentLabel} History` : agentLabel,
      outputVariable: isGetOrHistory ? "chatHistory" : varName,
      langGraphAction: isGetOrHistory ? "history" : "invoke",
      langGraphHistoryFormat: "chat_messages",
      langGraphTargetNodeId: effectiveLgId,
      langGraphStreamingEnabled: false,
      langGraphStreamingProtocol: "sse",
      langGraphStreamModes: ["messages"],
      langGraphStreamIncludeReasoning: true,
      langGraphStreamSubgraphs: false,
      langGraphOutputMode: "full_state",
      langGraphStateMapping: isGetOrHistory ? {} : defaultStateMapping,
      ...(hasMemory || isGetOrHistory
        ? {
            langGraphThreadIdSource: defaultThreadSource,
          }
        : {}),
      inputBindings: [],
    };
  } else if (type === "sse" || type === "webhook_push") {
    const isWebhook = type === "webhook_push";
    const allWebPageNodes = allNodes.filter((n) => n.type === "webPage");
    const firstPage = isWebhook ? undefined : allWebPageNodes[0];
    const serverTargets = resolveServerTargets(allNodes, serviceNodeId);
    const firstServer = serverTargets[0];

    const varName =
      type === "sse"
        ? `sseResult${stepNumber}`
        : `webhookResult${stepNumber}`;
    const deliveryProto = isWebhook ? "API_PUSH" : "SSE";
    if (firstPage) {
      const connectionResult = ensurePageRefConnection({
        targetPageId: firstPage.id,
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        consumedEventId: effectiveConsumedEventId,
        sourceHandle: canvasSourceHandle,
        stepId: id,
      });

      initialFields = {
        name: varName,
        outputVariable: varName,
        clientDeliveryProtocol: deliveryProto,
        clientDeliveryTargetType: "web_app",
        clientDeliveryTargetPageId: connectionResult?.targetPageId || firstPage.id,
        clientDeliveryPageRefNodeId: connectionResult?.pageRefNodeId,
        clientDeliveryTargetWebAppId: firstPage.data?.appSlug || undefined,
        inputBindings: [],
      };

      const store = useBackendCanvasStore.getState();
      const sourceItemName = endpoint
        ? endpoint.name || "Endpoint"
        : consumedEvent
        ? consumedEvent.name
        : webSocketListener
        ? webSocketListener.name
        : undefined;
      const sourceItemId = endpoint
        ? endpoint.id
        : consumedEvent
        ? consumedEvent.id
        : webSocketListener
        ? webSocketListener.id
        : undefined;
      const sourceItemType = endpoint ? "endpoint" : (consumedEvent || webSocketListener) ? "event" : undefined;
      const pushStepToRegister: PipelineStepDraft = {
        id,
        name: varName,
        type,
        enabled: true,
        inputBindings: [],
        outputVariable: varName,
        ...initialFields,
      };
      upsertDerivedConnection(
        store,
        firstPage.id,
        pushStepToRegister,
        serviceNodeId || attachNodeId,
        sourceItemName,
        sourceItemId,
        sourceItemType,
      );
    } else if (firstServer) {
      ensureServerPushConnection({
        targetServerId: firstServer.id,
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        consumedEventId: effectiveConsumedEventId,
        sourceHandle: canvasSourceHandle,
        stepId: id,
      });

      initialFields = {
        name: varName,
        outputVariable: varName,
        clientDeliveryProtocol: deliveryProto,
        clientDeliveryTargetType: "server",
        clientDeliveryTargetServerId: firstServer.id,
        inputBindings: [],
      };
    } else {
      initialFields = {
        name: varName,
        outputVariable: varName,
        clientDeliveryProtocol: deliveryProto,
        inputBindings: [],
      };
    }
  } else if (type === "webrtc_emit") {
    const rtcNodes = allNodes.filter((n) => n.type === "webrtc");
    const targetRtcNode =
      rtcNodes.find(
        (n) => serviceNodeId && n.data?.hostServiceNodeId === serviceNodeId,
      ) || rtcNodes[0];
    const firstEmitter = targetRtcNode?.data?.rtcEmitters?.[0];
    const evName = firstEmitter?.name?.trim() || undefined;
    const fnName = firstEmitter
      ? getWebRtcEmitterFunctionName(firstEmitter.name, "server")
      : undefined;
    const fields = firstEmitter?.payloadSchema?.fields || [];

    if (targetRtcNode) {
      if (
        serviceNodeId &&
        targetRtcNode.data?.signalingTransport !== "http-sse"
      ) {
        ensureWsPackageInService({
          serviceNodeId,
          engine: "ws",
        });
      }
      if (attachNodeId) {
        ensureWebRtcEmitConnection({
          webrtcNodeId: targetRtcNode.id,
          emitterId: firstEmitter?.id,
          serviceNodeId: attachNodeId,
          endpointId: endpoint?.id,
          consumedEventId: effectiveConsumedEventId,
          sourceHandle: canvasSourceHandle,
        });
      }
    }

    initialFields = {
      name: evName ? `RTC Emit ${evName}` : `WebRTC Emit ${stepNumber}`,
      outputVariable: defaultVar,
      webrtcNodeId: targetRtcNode?.id,
      webrtcResourceId: firstEmitter?.id,
      functionRef: fnName
        ? {
            name: fnName,
            importPath: "../lib/rtcEmitters",
            inputSchema: fields
              .filter((f) => Boolean(f.name?.trim()))
              .map((f) => ({
                name: f.name.trim(),
                type: f.type || "string",
                required: f.required !== false,
              })),
          }
        : undefined,
      inputBindings: fields
        .filter((f) => Boolean(f.name?.trim()))
        .map((f) => ({
          argName: f.name.trim(),
          source: { kind: "req_body" as const, field: f.name.trim() },
        })),
    };
  } else if (type === "websocket_emit") {
    const wsNodes = allNodes.filter((n) => n.type === "websocket");
    const targetWsNode =
      wsNodes.find(
        (n) => serviceNodeId && n.data?.hostServiceNodeId === serviceNodeId,
      ) || wsNodes[0];
    const firstEmitter = targetWsNode?.data?.emitters?.[0];
    const evName = firstEmitter?.name?.trim() || undefined;
    const fnName = firstEmitter
      ? getWebSocketEmitterFunctionName(firstEmitter.name, "server")
      : undefined;
    const fields = firstEmitter?.payloadSchema?.fields || [];

    if (targetWsNode) {
      if (serviceNodeId) {
        ensureWsPackageInService({
          serviceNodeId,
          engine: targetWsNode.data?.engine === "ws" ? "ws" : "socket.io",
        });
      }
      if (attachNodeId) {
        ensureWebSocketEmitConnection({
          websocketNodeId: targetWsNode.id,
          emitterId: firstEmitter?.id,
          serviceNodeId: attachNodeId,
          endpointId: endpoint?.id,
          consumedEventId: effectiveConsumedEventId,
          stepId: id,
          sourceHandle: canvasSourceHandle,
        });
      }
    }

    initialFields = {
      name: evName ? `Emit ${evName}` : `WebSocket Emit ${stepNumber}`,
      outputVariable: defaultVar,
      websocketNodeId: targetWsNode?.id,
      websocketResourceId: firstEmitter?.id,
      functionRef: fnName
        ? {
            name: fnName,
            importPath: "../lib/wsEmitters",
            inputSchema: fields
              .filter((f) => Boolean(f.name?.trim()))
              .map((f) => ({
                name: f.name.trim(),
                type: f.type || "string",
                required: f.required !== false,
              })),
            returnSchema: firstEmitter?.ackSchema?.fields?.map((f) => ({
              name: f.name,
              type: f.type || "string",
              required: f.required !== false,
            })),
          }
        : undefined,
      inputBindings: fields
        .filter((f) => Boolean(f.name?.trim()))
        .map((f) => ({
          argName: f.name.trim(),
          source: { kind: "req_body" as const, field: f.name.trim() },
        })),
    };
  }

  const draft: PipelineStepDraft = {
    id,
    name: defaultVar,
    type,
    enabled: true,
    inputBindings: [],
    outputVariable: defaultVar,
    ...initialFields,
  };

  if (existingSteps && existingSteps.length > 0) {
    if (draft.outputVariable) {
      const usedVars = new Set(existingSteps.map((s) => s.outputVariable).filter(Boolean));
      if (usedVars.has(draft.outputVariable)) {
        let counter = 2;
        while (usedVars.has(`${draft.outputVariable}${counter}`)) {
          counter++;
        }
        draft.outputVariable = `${draft.outputVariable}${counter}`;
      }
    }
    if (draft.name) {
      const usedNames = new Set(existingSteps.map((s) => s.name).filter(Boolean));
      if (usedNames.has(draft.name)) {
        let counter = 2;
        while (usedNames.has(`${draft.name} ${counter}`)) {
          counter++;
        }
        draft.name = `${draft.name} ${counter}`;
      }
    }
  }

  return draft;
}
