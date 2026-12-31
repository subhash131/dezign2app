import type {
  Endpoint,
  KafkaTopic,
  PipelineStepDraft,
  PublishedEventItem,
} from "../types";
import { toFolderName, toPascalCase, toVarName } from "../naming";
import {
  collectNestedSteps,
  flattenAllPipelineSteps,
  parseSchemaJsonObject,
} from "./bindingsAndTree";
import {
  readValidationNodeData,
  type ValidationEdgeLike,
  type ValidationEndpointLike,
  type ValidationNodeLike,
  type ValidationStepLike,
} from "./types";

export interface EndpointValidationDeps {
  isStepInputUnconfigured: (
    step: PipelineStepDraft,
    allNodes: readonly ValidationNodeLike[],
    endpoint?: ValidationEndpointLike,
  ) => boolean;
  getStepValidationIssues: (
    step: PipelineStepDraft,
    allNodes: readonly ValidationNodeLike[],
    endpoint?: ValidationEndpointLike,
  ) => string[];
}

function pushUnique(issues: string[], seen: Set<string>, msg: string): void {
  if (msg && !seen.has(msg)) {
    seen.add(msg);
    issues.push(msg);
  }
}

function matchesConsumerOrEndpointHandle(
  handle: string | null | undefined,
  id: string,
): boolean {
  if (!handle) return false;
  return (
    handle === `endpoint-out-${id}` ||
    handle === `endpoint-left-out-${id}` ||
    handle === `endpoint-in-${id}` ||
    handle === `consumedEvents-out-${id}` ||
    handle === `consumedEvents-in-${id}` ||
    handle === `routeEndpoints-in-${id}` ||
    handle === `routeEndpoints-out-${id}` ||
    handle === `endpoints-in-${id}` ||
    handle === `endpoints-out-${id}` ||
    handle === `ws-listen-in-${id}` ||
    handle === `ws-listen-out-${id}` ||
    handle === `ws-client-listen-in-${id}` ||
    handle === `ws-client-listen-out-${id}` ||
    handle === `rtc-in-${id}` ||
    handle === `rtc-out-${id}` ||
    handle === id
  );
}

type AnyEndpointRecord = {
  id?: string;
  nodeId?: string;
  name?: string;
  type?: string;
  eventName?: string;
  variant?: string;
  responseBody?: { fields?: Array<{ name?: string }>; rawJson?: string };
};

function asEpRecord(ep: ValidationEndpointLike): AnyEndpointRecord {
  return ep as AnyEndpointRecord;
}

/**
 * Checks whether an endpoint's response output schema is undefined or empty.
 */
export function isEndpointOutputSchemaMissing(
  endpoint?: ValidationEndpointLike,
): boolean {
  if (!endpoint) return true;
  const responseBody = asEpRecord(endpoint).responseBody;
  const fields = responseBody?.fields;
  if (
    Array.isArray(fields) &&
    fields.some((f) => Boolean(f?.name && f.name.trim().length > 0))
  ) {
    return false;
  }

  const rawJson = responseBody?.rawJson;
  if (typeof rawJson === "string" && rawJson.trim().length > 0) {
    const parsedObj = parseSchemaJsonObject(rawJson);
    if (parsedObj && Object.keys(parsedObj).length > 0) {
      return false;
    }
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed)) return parsed.length === 0;
      if (parsed !== null && parsed !== undefined && typeof parsed !== "object") {
        return false;
      }
    } catch {
      // ignore invalid JSON
    }
  }

  return true;
}

interface ConnectedTransformerRef {
  id: string;
  functionName: string;
}

interface ConnectedKafkaRef {
  brokerNodeId: string;
  topicId?: string;
  topicName: string;
  functionName: string;
}

interface ConnectedLangGraphRef {
  id: string;
  label: string;
}

function getConnectedTransformerRefs(
  endpointOrConsumerId: string,
  serviceNodeId: string,
  allNodes: readonly ValidationNodeLike[],
  allEdges: readonly ValidationEdgeLike[],
): ConnectedTransformerRef[] {
  const epHandle = `endpoint-in-${endpointOrConsumerId}`;
  const evHandle = `consumedEvents-in-${endpointOrConsumerId}`;
  const wsListenHandle = `ws-listen-in-${endpointOrConsumerId}`;
  const wsClientListenHandle = `ws-client-listen-in-${endpointOrConsumerId}`;
  const rtcHandle = `rtc-in-${endpointOrConsumerId}`;

  const connectedEdges = allEdges.filter(
    (e) =>
      e.target === serviceNodeId &&
      (e.targetHandle === epHandle ||
        e.targetHandle === evHandle ||
        e.targetHandle === wsListenHandle ||
        e.targetHandle === wsClientListenHandle ||
        e.targetHandle === rtcHandle ||
        e.targetHandle === endpointOrConsumerId),
  );

  const results: ConnectedTransformerRef[] = [];
  for (const edge of connectedEdges) {
    const sourceNode = allNodes.find((n) => n.id === edge.source);
    if (!sourceNode) continue;

    const srcData = readValidationNodeData(sourceNode);
    if (sourceNode.type === "transformer") {
      const functionName = String(
        srcData?.functionName || srcData?.label || "transformData",
      );
      results.push({ id: sourceNode.id, functionName });
    } else if (sourceNode.type === "transformer_ref") {
      const refTarget = srcData?.transformerRef;
      const master = allNodes.find((m) => {
        const mData = readValidationNodeData(m);
        return (
          m.type === "transformer" &&
          (m.id === refTarget ||
            mData?.functionName === refTarget ||
            mData?.label === refTarget)
        );
      });
      const masterData = readValidationNodeData(master);
      const functionName = String(
        masterData?.functionName ||
          masterData?.label ||
          String(srcData?.label || "").replace(/\s*\(Ref\)$/i, "") ||
          "transformData",
      );
      results.push({ id: sourceNode.id, functionName });
    }
  }
  return results;
}

function getConnectedKafkaRefs(
  endpointId: string,
  serviceNodeId: string,
  allNodes: readonly ValidationNodeLike[],
  allEdges: readonly ValidationEdgeLike[],
  endpoint?: ValidationEndpointLike,
): ConnectedKafkaRef[] {
  const kafkaNodes = allNodes.filter(
    (n) =>
      n.type === "kafka" ||
      n.type === "eventstream" ||
      (n.type === "queue" &&
        String(readValidationNodeData(n)?.implementation || "").toLowerCase() === "kafka"),
  );
  if (kafkaNodes.length === 0) return [];
  const kafkaNodeIds = new Set(kafkaNodes.map((k) => k.id));

  const results: ConnectedKafkaRef[] = [];
  const seen = new Set<string>();
  const epOutHandle = `endpoint-out-${endpointId}`;
  const publishedEvents = (endpoint as { publishedEvents?: PublishedEventItem[] } | undefined)
    ?.publishedEvents;

  for (const edge of allEdges) {
    if (!edge) continue;
    let isFromThisEndpoint = false;
    if (edge.source === serviceNodeId) {
      if (
        matchesConsumerOrEndpointHandle(edge.sourceHandle, endpointId) ||
        edge.sourceHandle === epOutHandle ||
        edge.sourceHandle === endpointId
      ) {
        isFromThisEndpoint = true;
      } else if (edge.sourceHandle?.startsWith("publishedEvents-out-")) {
        if (
          Array.isArray(publishedEvents) &&
          publishedEvents.some((pe) => edge.sourceHandle === `publishedEvents-out-${pe.id}`)
        ) {
          isFromThisEndpoint = true;
        }
      }
    } else if (
      edge.target === serviceNodeId &&
      (matchesConsumerOrEndpointHandle(edge.targetHandle, endpointId) ||
        edge.targetHandle === epOutHandle ||
        edge.targetHandle === endpointId)
    ) {
      isFromThisEndpoint = true;
    }

    if (!isFromThisEndpoint) continue;

    const kafkaNodeId =
      edge.target && kafkaNodeIds.has(edge.target)
        ? edge.target
        : edge.source && kafkaNodeIds.has(edge.source)
          ? edge.source
          : null;
    if (!kafkaNodeId) continue;

    const brokerNode = kafkaNodes.find((k) => k.id === kafkaNodeId);
    if (!brokerNode) continue;

    const brokerData = readValidationNodeData(brokerNode);
    const topics: KafkaTopic[] = Array.isArray(brokerData?.topics)
      ? brokerData.topics
      : [];
    const handle = edge.targetHandle || edge.sourceHandle || "";
    const matchTopicId = handle.match(/^([^:]+):in:(.+)$/)?.[2] || handle;
    const matchedTopic =
      topics.find((t) => t.id === matchTopicId || t.name === matchTopicId) ||
      topics[0];

    const topicName = matchedTopic?.name || "events";
    const topicId = matchedTopic?.id || matchTopicId;
    const packageFolder = toFolderName(String(brokerData?.label || "kafka"));
    const key = `${brokerNode.id}:${topicId || topicName}`;
    void packageFolder;

    if (!seen.has(key)) {
      seen.add(key);
      results.push({
        brokerNodeId: brokerNode.id,
        topicId,
        topicName,
        functionName: `publish${toPascalCase(topicName)}`,
      });
    }
  }

  if (Array.isArray(publishedEvents)) {
    for (const pub of publishedEvents) {
      if (!pub.brokerNodeId || !kafkaNodeIds.has(pub.brokerNodeId)) continue;
      const brokerNode = kafkaNodes.find((k) => k.id === pub.brokerNodeId);
      if (!brokerNode) continue;
      const brokerData = readValidationNodeData(brokerNode);
      const topics: KafkaTopic[] = Array.isArray(brokerData?.topics)
        ? brokerData.topics
        : [];
      const matchedTopic =
        topics.find(
          (t) => t.id === pub.messagingResourceId || t.name === pub.messagingResourceId,
        ) || topics[0];
      const topicName =
        matchedTopic?.name ||
        pub.name?.replace(/^Publish\s+/i, "") ||
        "events";
      const topicId = pub.messagingResourceId || matchedTopic?.id;
      const key = `${brokerNode.id}:${topicId || topicName}`;
      if (!seen.has(key)) {
        seen.add(key);
        results.push({
          brokerNodeId: brokerNode.id,
          topicId,
          topicName,
          functionName: `publish${toPascalCase(topicName)}`,
        });
      }
    }
  }

  return results;
}

function getConnectedLangGraphRefs(
  endpointOrConsumerId: string,
  serviceNodeId: string,
  allNodes: readonly ValidationNodeLike[],
  allEdges: readonly ValidationEdgeLike[],
): ConnectedLangGraphRef[] {
  const langGraphNodes = allNodes.filter((n) => n.type === "langgraph");
  if (langGraphNodes.length === 0) return [];
  const langGraphNodeIds = new Set(langGraphNodes.map((n) => n.id));
  const connectedIds = new Set<string>();

  for (const edge of allEdges) {
    if (!edge) continue;
    if (
      edge.source === serviceNodeId &&
      edge.target &&
      langGraphNodeIds.has(edge.target) &&
      (!edge.sourceHandle ||
        matchesConsumerOrEndpointHandle(edge.sourceHandle, endpointOrConsumerId))
    ) {
      connectedIds.add(edge.target);
    }
    if (
      edge.target === serviceNodeId &&
      edge.source &&
      langGraphNodeIds.has(edge.source) &&
      (!edge.targetHandle ||
        matchesConsumerOrEndpointHandle(edge.targetHandle, endpointOrConsumerId))
    ) {
      connectedIds.add(edge.source);
    }
  }

  return Array.from(connectedIds)
    .map((id) => langGraphNodes.find((n) => n.id === id))
    .filter((n): n is ValidationNodeLike => Boolean(n))
    .map((n) => ({
      id: n.id,
      label: String(readValidationNodeData(n)?.label || "LangGraph Agent"),
    }));
}

/**
 * Validates whether a `return_response` step's `inputBindings` contradict the
 * endpoint's declared `responseBody.fields` (for example returning `{ body }`
 * instead of `_spread` or binding the declared top-level response fields).
 */
export function getReturnResponseMismatchIssue(
  returnResponseStep: ValidationStepLike,
  endpointOrConsumer: ValidationEndpointLike | undefined,
): string | null {
  if (!endpointOrConsumer) return null;
  const s = returnResponseStep as PipelineStepDraft;
  if (s.enabled === false || s.type !== "return_response") return null;

  const rootSteps = (endpointOrConsumer.pipelineSteps || []) as PipelineStepDraft[];
  const steps = flattenAllPipelineSteps(rootSteps);
  const hasStreamingLangGraph = steps.some(
    (step) =>
      step.enabled !== false &&
      Boolean((step as { langGraphStreamingEnabled?: boolean }).langGraphStreamingEnabled),
  );
  if (hasStreamingLangGraph) return null;

  if (
    !Array.isArray(s.inputBindings) ||
    s.inputBindings.length === 0 ||
    isEndpointOutputSchemaMissing(endpointOrConsumer)
  ) {
    return null;
  }

  const returnBindings = s.inputBindings;
  const isSpread =
    returnBindings.length === 1 &&
    returnBindings[0] &&
    (returnBindings[0].argName === "_spread" || !returnBindings[0].argName?.trim());
  if (isSpread) return null;

  const returnedKeys = returnBindings
    .map((b) => b.argName?.trim())
    .filter((k): k is string => Boolean(k));
  const returnedKeySet = new Set(returnedKeys);
  const declaredFields = (
    asEpRecord(endpointOrConsumer).responseBody?.fields || []
  )
    .map((f) => f?.name?.trim())
    .filter((k): k is string => Boolean(k));
  if (declaredFields.length > 0 && returnedKeys.length > 0) {
    const missingDeclared = declaredFields.filter((f) => !returnedKeySet.has(f));
    if (missingDeclared.length === declaredFields.length) {
      return `Response step "${s.name || "return_response"}" returns { ${returnedKeys.join(", ")} }, which mismatches declared responseBody fields [${declaredFields.join(", ")}] (use "_spread" or bind each declared response field).`;
    }
  }
  return null;
}

/**
 * Shared validation issues for an endpoint or event consumer pipeline (mirrors UI node/endpoint red-badge checks).
 */
export function collectEndpointPipelineValidationIssues(
  endpointOrConsumer: ValidationEndpointLike,
  serviceNodeId: string,
  allNodes: readonly ValidationNodeLike[],
  allEdges: readonly ValidationEdgeLike[],
  deps: EndpointValidationDeps,
): string[] {
  const issues: string[] = [];
  const seen = new Set<string>();
  const currentNode = allNodes.find((n) => n.id === serviceNodeId);

  if (currentNode?.type === "external") {
    if (!String(readValidationNodeData(currentNode)?.baseUrl || "").trim()) {
      pushUnique(issues, seen, "External service Base URL is not configured.");
    }
    if (isEndpointOutputSchemaMissing(endpointOrConsumer)) {
      pushUnique(issues, seen, "External endpoint output schema is missing.");
    }
    return issues;
  }

  const rootSteps = (endpointOrConsumer.pipelineSteps || []) as PipelineStepDraft[];
  const steps = flattenAllPipelineSteps(rootSteps);

  const returnResponseStep = steps.find(
    (s) => s.enabled !== false && s.type === "return_response",
  );
  if (returnResponseStep) {
    const returnMismatch = getReturnResponseMismatchIssue(
      returnResponseStep,
      endpointOrConsumer,
    );
    if (returnMismatch) {
      pushUnique(issues, seen, returnMismatch);
    }
  }

  for (const s of steps) {
    if (s.enabled === false) continue;
    const stepIssues = deps.getStepValidationIssues(s, allNodes, endpointOrConsumer);
    if (stepIssues.length > 0) {
      stepIssues.forEach((msg) => pushUnique(issues, seen, msg));
    } else if (deps.isStepInputUnconfigured(s, allNodes, endpointOrConsumer)) {
      pushUnique(
        issues,
        seen,
        `Step "${s.name || s.type}" has unconfigured inputs.`,
      );
    }

    if (s.type === "external_call") {
      const targetNodeId = s.externalNodeId || s.databaseId;
      const targetNode = targetNodeId
        ? allNodes.find((n) => n.id === targetNodeId)
        : undefined;
      const targetData = readValidationNodeData(targetNode);
      if (targetNode && !String(targetData?.baseUrl || "").trim()) {
        pushUnique(
          issues,
          seen,
          `Step "${s.name || s.type}" targets External API "${String(targetData?.label || targetNode.id)}" which is missing a Base URL.`,
        );
      }
      if (targetNode) {
        const targetEpId = s.externalEndpointId || s.tableNodeId || s.operationId;
        const targetEndpoints: Endpoint[] = Array.isArray(targetData?.endpoints)
          ? targetData.endpoints
          : [];
        const targetEp = targetEndpoints.find(
          (ep) => ep.id === targetEpId || ep.name === targetEpId,
        );
        if (targetEp && isEndpointOutputSchemaMissing(targetEp)) {
          pushUnique(
            issues,
            seen,
            `Step "${s.name || s.type}" calls external endpoint "${targetEp.type} ${targetEp.name}" whose output schema is missing.`,
          );
        }
      }
    }
  }

  const epId = endpointOrConsumer.id || "";
  if (epId) {
    for (const ct of getConnectedTransformerRefs(epId, serviceNodeId, allNodes, allEdges)) {
      const matchingStep = steps.find(
        (s) =>
          s.enabled !== false &&
          s.type === "transform" &&
          (s.functionRef?.name === ct.functionName || s.transformerNodeId === ct.id),
      );
      if (!matchingStep) {
        pushUnique(
          issues,
          seen,
          `Connected transformer "${ct.functionName}" (${ct.id}) is missing a \`transform\` pipeline step.`,
        );
      } else if (deps.isStepInputUnconfigured(matchingStep, allNodes, endpointOrConsumer)) {
        pushUnique(
          issues,
          seen,
          `Connected transformer step "${matchingStep.name || ct.functionName}" has unconfigured inputs.`,
        );
      }
    }

    for (const ck of getConnectedKafkaRefs(
      epId,
      serviceNodeId,
      allNodes,
      allEdges,
      endpointOrConsumer,
    )) {
      const matchingStep = steps.find(
        (s) =>
          s.enabled !== false &&
          s.type === "kafka_publish" &&
          (s.functionRef?.name === ck.functionName ||
            s.brokerNodeId === ck.brokerNodeId ||
            s.messagingResourceId === ck.topicId),
      );
      if (!matchingStep) {
        pushUnique(
          issues,
          seen,
          `Connected Kafka topic "${ck.topicName}" (${ck.brokerNodeId}) is missing a \`kafka_publish\` pipeline step.`,
        );
      } else if (deps.isStepInputUnconfigured(matchingStep, allNodes, endpointOrConsumer)) {
        pushUnique(
          issues,
          seen,
          `Connected Kafka step "${matchingStep.name || ck.topicName}" has unconfigured inputs.`,
        );
      }
    }

    for (const clg of getConnectedLangGraphRefs(epId, serviceNodeId, allNodes, allEdges)) {
      const matchingStep = steps.find(
        (s) =>
          s.enabled !== false &&
          s.type === "langgraph_invoke" &&
          (s.langGraphTargetNodeId === clg.id || s.name === clg.label),
      );
      if (!matchingStep) {
        pushUnique(
          issues,
          seen,
          `Connected LangGraph agent "${clg.label}" (${clg.id}) is missing a \`langgraph_invoke\` pipeline step.`,
        );
      } else if (deps.isStepInputUnconfigured(matchingStep, allNodes, endpointOrConsumer)) {
        pushUnique(
          issues,
          seen,
          `Connected LangGraph step "${matchingStep.name || clg.label}" has unconfigured inputs.`,
        );
      }
    }
  }

  return issues;
}

function collectAllStepsAcrossEndpointsAndEvents(
  allEndpoints: readonly ValidationEndpointLike[],
  allEvents: readonly ValidationEndpointLike[],
): PipelineStepDraft[] {
  const allSteps: PipelineStepDraft[] = [];
  for (const item of [...allEndpoints, ...allEvents]) {
    const raw = (item.pipelineSteps || []) as PipelineStepDraft[];
    for (const step of raw) {
      allSteps.push(step, ...collectNestedSteps(step));
    }
  }
  return allSteps;
}

/**
 * Computes all UI-level validation issues for a specific canvas node (mirrors `isNodePipelineUnconfigured`).
 */
export function collectNodePipelineValidationIssues(
  nodeId: string,
  allNodes: readonly ValidationNodeLike[],
  allEdges: readonly ValidationEdgeLike[],
  allEndpoints: readonly ValidationEndpointLike[],
  allEvents: readonly ValidationEndpointLike[],
  deps: EndpointValidationDeps,
): string[] {
  const targetNode = allNodes.find((n) => n.id === nodeId);
  if (!targetNode) return [];

  const issues: string[] = [];
  const seen = new Set<string>();

  if (
    targetNode.type === "service" ||
    targetNode.type === "serverless" ||
    targetNode.type === "api_gateway"
  ) {
    for (const ep of allEndpoints.filter((e) => asEpRecord(e).nodeId === nodeId)) {
      const epRec = asEpRecord(ep);
      const epIssues = collectEndpointPipelineValidationIssues(
        ep,
        nodeId,
        allNodes,
        allEdges,
        deps,
      );
      for (const issue of epIssues) {
        pushUnique(issues, seen, `${epRec.type || ""} ${epRec.name || epRec.id || "endpoint"}: ${issue}`);
      }
    }
    for (const ev of allEvents.filter(
      (e) => asEpRecord(e).nodeId === nodeId && asEpRecord(e).variant === "consume",
    )) {
      const evRec = asEpRecord(ev);
      const evIssues = collectEndpointPipelineValidationIssues(
        ev,
        nodeId,
        allNodes,
        allEdges,
        deps,
      );
      for (const issue of evIssues) {
        pushUnique(issues, seen, `Event "${evRec.name || evRec.id || "consume"}": ${issue}`);
      }
    }
    return issues;
  }

  const allSteps = collectAllStepsAcrossEndpointsAndEvents(allEndpoints, allEvents);

  const targetData = readValidationNodeData(targetNode);
  if (
    targetNode.type === "kafka" ||
    targetNode.type === "eventstream" ||
    (targetNode.type === "queue" &&
      String(targetData?.implementation || "").toLowerCase() === "kafka")
  ) {
    const topics: KafkaTopic[] = Array.isArray(targetData?.topics)
      ? targetData.topics
      : [];
    const topicIds = new Set(topics.map((t) => t.id).filter(Boolean));
    for (const step of allSteps) {
      if (step.enabled === false || step.type !== "kafka_publish") continue;
      const matchesBroker =
        step.brokerNodeId === nodeId ||
        (step.messagingResourceId && topicIds.has(step.messagingResourceId)) ||
        (step.operationId && topicIds.has(step.operationId)) ||
        (step.functionRef?.name &&
          topics.some(
            (t) =>
              step.functionRef?.name?.toLowerCase() ===
                `publish${t.name?.toLowerCase()}` ||
              (step.functionRef?.name?.toLowerCase() === "publishkafkaevent" &&
                step.brokerNodeId === nodeId),
          ));
      if (matchesBroker && deps.isStepInputUnconfigured(step, allNodes)) {
        pushUnique(
          issues,
          seen,
          `Kafka publish step "${step.name || step.id}" has unconfigured inputs.`,
        );
      }
    }
    return issues;
  }

  if (targetNode.type === "redis-cache") {
    const schemaRef = targetData?.schemaRef;
    const dbId = targetData?.databaseId;
    for (const step of allSteps) {
      if (step.enabled === false || step.type !== "redis_operation") continue;
      if (
        (step.tableNodeId === nodeId ||
          step.tableNodeId === schemaRef ||
          step.databaseId === nodeId ||
          step.databaseId === dbId) &&
        deps.isStepInputUnconfigured(step, allNodes)
      ) {
        pushUnique(
          issues,
          seen,
          `Redis step "${step.name || step.id}" has unconfigured inputs.`,
        );
      }
    }
    return issues;
  }

  if (targetNode.type === "db_ref") {
    const tableRef = targetData?.tableRef || targetNode.id;
    for (const step of allSteps) {
      if (step.enabled === false || step.type !== "db_operation") continue;
      if (
        (step.tableNodeId === nodeId ||
          step.tableNodeId === tableRef ||
          step.databaseId === nodeId) &&
        deps.isStepInputUnconfigured(step, allNodes)
      ) {
        pushUnique(
          issues,
          seen,
          `DB operation step "${step.name || step.id}" is missing table/operation/input bindings.`,
        );
      }
    }
    return issues;
  }

  if (
    targetNode.type === "storage_operation_ref" ||
    targetNode.type === "storage_ref" ||
    targetNode.type === "bucket_ref"
  ) {
    const storageNodeId = targetData?.storageNodeId || targetNode.id;
    const bucketId = targetData?.bucketId || targetData?.bucketName;
    for (const step of allSteps) {
      if (step.enabled === false || step.type !== "storage_operation") continue;
      if (
        (step.storageNodeId === nodeId ||
          step.storageNodeId === storageNodeId ||
          step.brokerNodeId === storageNodeId) &&
        (!bucketId || step.bucketId === bucketId) &&
        deps.isStepInputUnconfigured(step, allNodes)
      ) {
        pushUnique(
          issues,
          seen,
          `Storage step "${step.name || step.id}" has unconfigured inputs.`,
        );
      }
    }
    return issues;
  }

  if (targetNode.type === "transformer" || targetNode.type === "transformer_ref") {
    let effectiveInputSchema = targetData?.inputSchema as
      | Array<{ name?: string; required?: boolean }>
      | undefined;
    if (targetNode.type === "transformer_ref" && targetData?.transformerRef) {
      const refStr = String(targetData.transformerRef);
      const master = allNodes.find((m) => {
        const mData = readValidationNodeData(m);
        return (
          m.type === "transformer" &&
          (m.id === refStr ||
            mData?.functionName === refStr ||
            mData?.label === refStr ||
            toVarName(String(mData?.functionName || "")) === toVarName(refStr) ||
            toVarName(String(mData?.label || "")) === toVarName(refStr))
        );
      });
      const masterData = readValidationNodeData(master);
      if (masterData) {
        effectiveInputSchema = masterData.inputSchema as typeof effectiveInputSchema;
      }
    }
    const hasConfiguredInputFields =
      Array.isArray(effectiveInputSchema) &&
      effectiveInputSchema.some(
        (f) => Boolean(f?.name && f.name.trim().length > 0 && f.required !== false),
      );
    if (!hasConfiguredInputFields) return issues;

    const fnName = String(targetData?.functionName || targetData?.label || "");
    const masterRef = String(targetData?.transformerRef || "");
    for (const step of allSteps) {
      if (step.enabled === false || step.type !== "transform") continue;
      const matchesTx =
        step.transformerNodeId === nodeId ||
        (fnName &&
          (step.functionRef?.name === fnName ||
            toVarName(step.functionRef?.name || "") === toVarName(fnName))) ||
        (masterRef &&
          (step.functionRef?.name === masterRef ||
            toVarName(step.functionRef?.name || "") === toVarName(masterRef)));
      if (matchesTx && deps.isStepInputUnconfigured(step, allNodes)) {
        pushUnique(
          issues,
          seen,
          `Transform step "${step.name || fnName || step.id}" has unconfigured inputs.`,
        );
      }
    }
    return issues;
  }

  if (targetNode.type === "page_ref") {
    const targetPageId = targetData?.targetPageId;
    for (const step of allSteps) {
      if (step.enabled === false || step.type !== "sse") continue;
      if (
        (step.clientDeliveryPageRefNodeId === nodeId ||
          step.clientDeliveryTargetPageId === nodeId ||
          (targetPageId && step.clientDeliveryTargetPageId === targetPageId)) &&
        deps.isStepInputUnconfigured(step, allNodes)
      ) {
        pushUnique(
          issues,
          seen,
          `SSE push step "${step.name || step.id}" has unconfigured target/inputs.`,
        );
      }
    }
    return issues;
  }

  if (targetNode.type === "websocket") {
    for (const step of allSteps) {
      if (
        step.enabled !== false &&
        step.type === "websocket_emit" &&
        step.websocketNodeId === nodeId &&
        deps.isStepInputUnconfigured(step, allNodes)
      ) {
        pushUnique(
          issues,
          seen,
          `WebSocket emit step "${step.name || step.id}" has unconfigured target/inputs.`,
        );
      }
    }
    for (const listKey of ["listeners", "clientListeners"] as const) {
      const list = targetData?.[listKey];
      if (!Array.isArray(list)) continue;
      for (const listener of list as ValidationEndpointLike[]) {
        const lRec = asEpRecord(listener);
        const lIssues = collectEndpointPipelineValidationIssues(
          { ...listener, variant: "consume" },
          nodeId,
          allNodes,
          allEdges,
          deps,
        );
        for (const msg of lIssues) {
          pushUnique(
            issues,
            seen,
            `WebSocket listener "${lRec.eventName || lRec.name || lRec.id || "listener"}": ${msg}`,
          );
        }
      }
    }
    return issues;
  }

  if (targetNode.type === "webrtc") {
    for (const step of allSteps) {
      if (
        step.enabled !== false &&
        step.type === "webrtc_emit" &&
        step.webrtcNodeId === nodeId &&
        deps.isStepInputUnconfigured(step, allNodes)
      ) {
        pushUnique(
          issues,
          seen,
          `WebRTC emit step "${step.name || step.id}" has unconfigured target/inputs.`,
        );
      }
    }
    for (const listKey of ["listeners", "clientListeners"] as const) {
      const list = targetData?.[listKey];
      if (!Array.isArray(list)) continue;
      for (const listener of list as ValidationEndpointLike[]) {
        const lRec = asEpRecord(listener);
        const lIssues = collectEndpointPipelineValidationIssues(
          { ...listener, variant: "consume" },
          nodeId,
          allNodes,
          allEdges,
          deps,
        );
        for (const msg of lIssues) {
          pushUnique(
            issues,
            seen,
            `WebRTC listener "${lRec.eventName || lRec.name || lRec.id || "listener"}": ${msg}`,
          );
        }
      }
    }
    return issues;
  }

  if (targetNode.type === "external") {
    if (!String(targetData?.baseUrl || "").trim()) {
      pushUnique(issues, seen, "External service Base URL is not configured.");
    }
    const extEps = targetData?.endpoints;
    if (Array.isArray(extEps)) {
      for (const ep of extEps as ValidationEndpointLike[]) {
        const epRec = asEpRecord(ep);
        if (isEndpointOutputSchemaMissing(ep)) {
          pushUnique(
            issues,
            seen,
            `External endpoint "${epRec.type || ""} ${epRec.name || epRec.id || "endpoint"}" is missing an output schema.`,
          );
        }
      }
    }
    for (const step of allSteps) {
      if (
        step.enabled !== false &&
        step.type === "external_call" &&
        (step.externalNodeId === nodeId || step.databaseId === nodeId) &&
        deps.isStepInputUnconfigured(step, allNodes)
      ) {
        pushUnique(
          issues,
          seen,
          `External call step "${step.name || step.id}" has unconfigured inputs.`,
        );
      }
    }
    return issues;
  }

  if (targetNode.type === "langgraph") {
    for (const step of allSteps) {
      if (
        step.enabled !== false &&
        step.type === "langgraph_invoke" &&
        step.langGraphTargetNodeId === nodeId &&
        deps.isStepInputUnconfigured(step, allNodes)
      ) {
        pushUnique(
          issues,
          seen,
          `LangGraph invoke step "${step.name || step.id}" has unconfigured inputs.`,
        );
      }
    }
    return issues;
  }

  return issues;
}
