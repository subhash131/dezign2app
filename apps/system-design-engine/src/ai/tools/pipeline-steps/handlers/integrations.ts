import {
  buildEmailTemplateSendStep,
  getPaymentsActionDefinition,
  resolveMessagingPublisherImportPath,
  toPascalCase,
  toVarName,
  type EmailTemplateConfig,
  type PaymentsAction,
} from "@workspace/canvas";
import type {
  EndpointDataForBinding,
  NodeLike,
  ParamFieldLike,
  PipelineStepLike,
  StepInputBindingLike,
} from "@workspace/types";
import { normalizeIdentifier } from "../../dbOperationBindings";
import { autoMapArgsForStep } from "../bindings";

export function configureKafkaPublishStep(
  step: PipelineStepLike,
  nodes: readonly NodeLike[],
  priorSteps: readonly PipelineStepLike[],
  endpointData: EndpointDataForBinding,
): PipelineStepLike {
  const brokerTypes = new Set([
    "kafka",
    "eventstream",
    "sqs",
    "redis-streams",
    "redis-pubsub",
    "queue",
    "pubsub",
  ]);
  const brokers = nodes.filter((n) => Boolean(n.type && brokerTypes.has(n.type)));
  const matchedBroker =
    (step.brokerNodeId
      ? brokers.find((n) => n.id === step.brokerNodeId)
      : undefined) || brokers[0];

  const resources: Array<{
    id?: string;
    name?: string;
    payloadSchema?: {
      fields?: Array<{ name?: string; type?: string; required?: boolean }>;
    };
  }> = [];

  if (matchedBroker?.data) {
    for (const key of ["topics", "streams", "queues", "channels"] as const) {
      const arr = matchedBroker.data[key];
      if (Array.isArray(arr)) {
        for (const r of arr) {
          if (r && typeof r === "object") resources.push(r as typeof resources[number]);
        }
      }
    }
  }

  const resNorm = normalizeIdentifier(
    String(step.messagingResourceId || step.operationId || step.name || ""),
  );
  const matchedResource =
    resources.find(
      (r) =>
        (step.messagingResourceId &&
          (r.id === step.messagingResourceId || r.name === step.messagingResourceId)) ||
        (resNorm &&
          (normalizeIdentifier(r.id) === resNorm ||
            normalizeIdentifier(r.name) === resNorm)),
    ) || (resources.length === 1 ? resources[0] : undefined);

  const schemaFields = (matchedResource?.payloadSchema?.fields || [])
    .filter((f): f is { name: string; type?: string; required?: boolean } =>
      Boolean(f.name?.trim()),
    )
    .map((f) => ({ name: f.name.trim(), type: f.type, required: f.required }));

  const mappedBindings =
    schemaFields.length > 0
      ? autoMapArgsForStep(
          schemaFields,
          step.inputBindings || [],
          priorSteps,
          endpointData,
          nodes,
        )
      : step.inputBindings || [];

  const fnName =
    step.functionRef?.name ||
    (matchedResource?.name ? `publish${toPascalCase(matchedResource.name)}` : undefined);

  const brokerLabel = matchedBroker?.data?.label ? String(matchedBroker.data.label) : undefined;

  return {
    ...step,
    ...(matchedBroker ? { brokerNodeId: matchedBroker.id } : {}),
    ...(matchedResource?.id ? { messagingResourceId: matchedResource.id } : {}),
    ...(fnName
      ? {
          functionRef: {
            ...(step.functionRef || {}),
            name: fnName,
            importPath: resolveMessagingPublisherImportPath(
              brokerLabel,
              step.functionRef?.importPath,
            ),
          },
        }
      : {}),
    inputBindings: mappedBindings,
  };
}

export function configureEmailSendStep(
  step: PipelineStepLike,
  nodes: readonly NodeLike[],
  priorSteps: readonly PipelineStepLike[],
  endpointData: EndpointDataForBinding,
): PipelineStepLike {
  const emailNodes = nodes.filter((n) => n.type === "email");
  const targetEmailId = (step.emailNodeId as string | undefined) || step.databaseId;
  const matchedEmail =
    (targetEmailId ? emailNodes.find((n) => n.id === targetEmailId) : undefined) ||
    emailNodes[0];

  const templates =
    (matchedEmail?.data?.templates as EmailTemplateConfig[] | undefined) || [];
  const tplRefNorm = normalizeIdentifier(
    String(step.emailTemplateId || step.emailTemplateName || step.operationId || step.name || ""),
  );
  const matchedTemplate =
    templates.find(
      (t) =>
        (step.emailTemplateId && t.id === step.emailTemplateId) ||
        (tplRefNorm &&
          (normalizeIdentifier(t.id) === tplRefNorm ||
            normalizeIdentifier(t.name) === tplRefNorm)),
    ) || (templates.length === 1 ? templates[0] : undefined);

  let bindings = [...(step.inputBindings || [])];
  if (matchedEmail && matchedTemplate) {
    const built = buildEmailTemplateSendStep({
      stepId: step.id || "tmp",
      emailNodeId: matchedEmail.id,
      template: matchedTemplate,
    });
    const builtBindings = (built.inputBindings || []) as StepInputBindingLike[];
    const existingNames = new Set(bindings.map((b) => normalizeIdentifier(b.argName)));
    for (const bb of builtBindings) {
      if (!existingNames.has(normalizeIdentifier(bb.argName))) {
        bindings.push(bb);
      }
    }
  } else if (bindings.length === 0) {
    bindings = autoMapArgsForStep(
      [
        { name: "to", type: "string", required: true },
        { name: "subject", type: "string", required: true },
        { name: "html", type: "string", required: false },
      ],
      bindings,
      priorSteps,
      endpointData,
      nodes,
    );
  }

  return {
    ...step,
    ...(matchedEmail ? { emailNodeId: matchedEmail.id } : {}),
    ...(matchedTemplate
      ? {
          emailTemplateId: matchedTemplate.id,
          emailTemplateName: matchedTemplate.name,
        }
      : {}),
    emailMode: (step.emailMode as string | undefined) || "send",
    outputVariable:
      step.outputVariable?.trim() ||
      toVarName(matchedTemplate?.name ? `${matchedTemplate.name}EmailResult` : step.name || "emailResult"),
    inputBindings: bindings,
  };
}

export function configurePaymentsOperationStep(
  step: PipelineStepLike,
  nodes: readonly NodeLike[],
  priorSteps: readonly PipelineStepLike[],
  endpointData: EndpointDataForBinding,
): PipelineStepLike {
  const paymentsNodes = nodes.filter((n) => n.type === "payments");
  const targetId = (step.paymentsNodeId as string | undefined) || step.databaseId;
  const matchedPayments =
    (targetId ? paymentsNodes.find((n) => n.id === targetId) : undefined) ||
    paymentsNodes[0];

  const action = ((step.paymentsAction as string | undefined) ||
    step.operationId ||
    "create_checkout") as PaymentsAction;
  const def = getPaymentsActionDefinition(action);

  const argSpecs = (def?.args || []).map((a) => ({
    name: a.name,
    type: "string",
    required: a.required,
  }));

  let bindings = [...(step.inputBindings || [])];
  if (argSpecs.length > 0) {
    bindings = autoMapArgsForStep(argSpecs, bindings, priorSteps, endpointData, nodes);
  }

  const plans = (matchedPayments?.data?.plans as Array<{ id?: string; creemProductIdEnv?: string; creemProductId?: string }> | undefined) || [];
  let paymentsProductId = step.paymentsProductId as string | undefined;
  if (!paymentsProductId && plans[0]?.id && def?.args.some((a) => a.name === "productId")) {
    paymentsProductId = plans[0].id;
    if (!bindings.some((b) => b.argName === "productId")) {
      bindings.push({
        argName: "productId",
        source: plans[0].creemProductIdEnv
          ? { kind: "env", field: plans[0].creemProductIdEnv }
          : { kind: "inline", value: plans[0].creemProductId || plans[0].id },
      });
    }
  }

  return {
    ...step,
    ...(matchedPayments ? { paymentsNodeId: matchedPayments.id } : {}),
    paymentsAction: def?.action || action,
    ...(paymentsProductId ? { paymentsProductId } : {}),
    outputVariable:
      step.outputVariable?.trim() ||
      toVarName(def?.action || step.name || "paymentsResult"),
    inputBindings: bindings,
  };
}

interface EndpointLike {
  id?: string;
  name?: string;
  type?: string;
  pathParams?: ParamFieldLike[];
  queryParams?: ParamFieldLike[];
  requestBody?: { fields?: ParamFieldLike[] };
}

export function configureServiceCallStep(
  step: PipelineStepLike,
  nodes: readonly NodeLike[],
  priorSteps: readonly PipelineStepLike[],
  endpointData: EndpointDataForBinding,
  currentServiceNodeId?: string,
): PipelineStepLike {
  const serviceNodes = nodes.filter(
    (n) =>
      (n.type === "service" || n.type === "serverless" || n.type === "worker") &&
      (!currentServiceNodeId || n.id !== currentServiceNodeId),
  );
  const nameNorm = normalizeIdentifier(step.name);
  const matchedService =
    (step.databaseId ? serviceNodes.find((n) => n.id === step.databaseId) : undefined) ||
    serviceNodes.find((n) => nameNorm && normalizeIdentifier(String(n.data?.label || "")) === nameNorm) ||
    serviceNodes[0];

  const endpoints = (matchedService?.data?.endpoints as EndpointLike[] | undefined) || [];
  const epRef = String(step.tableNodeId || step.operationId || step.name || "");
  const epNorm = normalizeIdentifier(epRef);
  const matchedEp =
    endpoints.find(
      (ep) =>
        (step.tableNodeId && (ep.id === step.tableNodeId || ep.name === step.tableNodeId)) ||
        (epNorm && (normalizeIdentifier(ep.id) === epNorm || normalizeIdentifier(ep.name) === epNorm)),
    ) || endpoints[0];

  const expectedArgs = [
    ...(matchedEp?.pathParams || []),
    ...(matchedEp?.queryParams || []),
    ...(matchedEp?.requestBody?.fields || []),
  ].map((f) => ({ name: f.name, type: f.type, required: f.required }));

  const bindings =
    expectedArgs.length > 0
      ? autoMapArgsForStep(expectedArgs, step.inputBindings || [], priorSteps, endpointData, nodes)
      : step.inputBindings || [];

  const serviceLabel = String(matchedService?.data?.label || "service");
  return {
    ...step,
    ...(matchedService ? { databaseId: matchedService.id } : {}),
    ...(matchedEp?.id ? { tableNodeId: matchedEp.id } : {}),
    outputVariable:
      step.outputVariable?.trim() || toVarName(`${serviceLabel}Response`),
    inputBindings: bindings,
  };
}

export function configureExternalCallStep(
  step: PipelineStepLike,
  nodes: readonly NodeLike[],
  priorSteps: readonly PipelineStepLike[],
  endpointData: EndpointDataForBinding,
): PipelineStepLike {
  const externalNodes = nodes.filter((n) => n.type === "external");
  const targetId = (step.externalNodeId as string | undefined) || step.databaseId;
  const nameNorm = normalizeIdentifier(step.name);
  const matchedExt =
    (targetId ? externalNodes.find((n) => n.id === targetId) : undefined) ||
    externalNodes.find((n) => nameNorm && normalizeIdentifier(String(n.data?.label || "")) === nameNorm) ||
    externalNodes[0];

  const endpoints = (matchedExt?.data?.endpoints as EndpointLike[] | undefined) || [];
  const epRef = String(step.externalEndpointId || step.tableNodeId || step.operationId || "");
  const epNorm = normalizeIdentifier(epRef);
  const matchedEp =
    endpoints.find(
      (ep) =>
        (epRef && (ep.id === epRef || ep.name === epRef)) ||
        (epNorm && (normalizeIdentifier(ep.id) === epNorm || normalizeIdentifier(ep.name) === epNorm)),
    ) || endpoints[0];

  const expectedArgs = [
    ...(matchedEp?.pathParams || []),
    ...(matchedEp?.queryParams || []),
    ...(matchedEp?.requestBody?.fields || []),
  ].map((f) => ({ name: f.name, type: f.type, required: f.required }));

  const bindings =
    expectedArgs.length > 0
      ? autoMapArgsForStep(expectedArgs, step.inputBindings || [], priorSteps, endpointData, nodes)
      : step.inputBindings || [];

  const fnName =
    step.functionRef?.name ||
    toVarName(String(matchedExt?.data?.functionName || matchedExt?.data?.label || "callExternalApi"));

  return {
    ...step,
    ...(matchedExt
      ? { databaseId: matchedExt.id, externalNodeId: matchedExt.id }
      : {}),
    ...(matchedEp?.id
      ? {
          tableNodeId: matchedEp.id,
          externalEndpointId: matchedEp.id,
          operationId: step.operationId || `${matchedEp.type || "POST"}_${matchedEp.name}`,
        }
      : {}),
    outputVariable:
      step.outputVariable?.trim() || toVarName(`${fnName}Response`),
    functionRef: {
      ...(step.functionRef || {}),
      name: fnName,
      importPath: step.functionRef?.importPath || "@workspace/external-apis",
    },
    inputBindings: bindings,
  };
}
