import { SupportedChatModel, TieredChatModels } from "../../llmFactory";
import { createCanvasBuilderNodes } from "./canvasBuilders";
import { createChatNode } from "./chat";
import { createIntentIdentifierNode } from "./intent";
import { createMiniWorkflowNodes } from "./miniWorkflow";
import { createPlanNodes } from "./plan";
import { createReflectNode } from "./reflect";
import { createRequirementsNodes } from "./requirements";
import { createSpecialistSwarmNodes } from "./specialists";
import { createToolExecutorNode } from "./tools";
import { createVerifyNode } from "./verify";

export {
  auditCanvasInvariants,
  filterAuditWarningsForDirectEdit,
  isWebPageOrAuthToolBatch,
} from "./audit";
export { createCanvasBuilderNodes } from "./canvasBuilders";
export { createChatNode } from "./chat";
export { createIntentIdentifierNode } from "./intent";
export { createPlanNodes } from "./plan";
export { createReflectNode } from "./reflect";
export {
  canonicalizeRequirementsPayload,
  createRequirementsNodes,
} from "./requirements";
export {
  compressPriorPhasesContext,
  createMiniWorkflowNodes,
  MAX_PRIOR_CONTEXT_CHARS,
  rollCompletedRequestIntoPriorContext,
} from "./miniWorkflow";
export { createSpecialistSwarmNodes } from "./specialists";
export { createToolExecutorNode } from "./tools";
export { createVerifyNode, MAX_VERIFY_RETRIES } from "./verify";

export const STREAMING_TEXT_NODES = new Set([
  "chatAgent",
  "miniDesignAgent",
  "summarizeAgent",
  "planAgent",
  "schemaBuilder",
  "frontendAuthBuilder",
  "backendBuilder",
  "clientStateBuilder",
  "wiringBuilder",
  "canvasAgent",
]);

export const FALLBACK_TEXT_NODES = new Set([
  "chatAgent",
  "miniClarifyAgent",
  "miniDesignAgent",
  "summarizeAgent",
  "requirementsAgent",
  "planAgent",
  "verifyAgent",
]);

function normalizeModels(
  llmOrModels: SupportedChatModel | TieredChatModels,
): TieredChatModels {
  if ("router" in llmOrModels && "builder" in llmOrModels) {
    return llmOrModels;
  }
  return {
    router: llmOrModels,
    chat: llmOrModels,
    verifier: llmOrModels,
    planner: llmOrModels,
    builder: llmOrModels,
  };
}

export function createAgentNodes(
  llmOrModels: SupportedChatModel | TieredChatModels,
) {
  const models = normalizeModels(llmOrModels);
  return {
    ...createToolExecutorNode(models.builder),
    ...createIntentIdentifierNode(models.router),
    ...createChatNode(models.chat),
    ...createCanvasBuilderNodes(models.builder, models.router),
    ...createSpecialistSwarmNodes(models.router, models.builder),
    ...createReflectNode(models.builder),
    ...createVerifyNode(models.verifier),
  };
}

export function createRequirementsAndPlanNodes(
  llmOrModels: SupportedChatModel | TieredChatModels,
) {
  const models = normalizeModels(llmOrModels);
  return {
    ...createRequirementsNodes(models.planner),
    ...createPlanNodes(models.planner),
    ...createMiniWorkflowNodes(models.router, models.planner),
  };
}
