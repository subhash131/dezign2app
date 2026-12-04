import { SupportedChatModel } from "../../llmFactory";
import { createCanvasBuilderNodes } from "./canvasBuilders";
import { createChatNode } from "./chat";
import { createIntentIdentifierNode } from "./intent";
import { createPlanNodes } from "./plan";
import { createReflectNode } from "./reflect";
import { createRequirementsNodes } from "./requirements";
import { createToolExecutorNode } from "./tools";
import { createVerifyNode } from "./verify";

export { auditCanvasInvariants } from "./audit";
export { createCanvasBuilderNodes } from "./canvasBuilders";
export { createChatNode } from "./chat";
export { createIntentIdentifierNode } from "./intent";
export { createPlanNodes } from "./plan";
export { createReflectNode } from "./reflect";
export { createRequirementsNodes } from "./requirements";
export { createToolExecutorNode } from "./tools";
export { createVerifyNode, MAX_VERIFY_RETRIES } from "./verify";

export const STREAMING_TEXT_NODES = new Set([
  "chatAgent",
  "requirementsAgent",
  "planAgent",
  "schemaBuilder",
  "frontendAuthBuilder",
  "backendBuilder",
  "wiringBuilder",
  "canvasAgent",
]);

export const FALLBACK_TEXT_NODES = new Set([
  "chatAgent",
  "requirementsAgent",
  "planAgent",
  "verifyAgent",
]);

export function createAgentNodes(llm: SupportedChatModel) {
  return {
    ...createToolExecutorNode(),
    ...createIntentIdentifierNode(llm),
    ...createChatNode(llm),
    ...createCanvasBuilderNodes(llm),
    ...createReflectNode(llm),
    ...createVerifyNode(llm),
  };
}

export function createRequirementsAndPlanNodes(llm: SupportedChatModel) {
  return {
    ...createRequirementsNodes(llm),
    ...createPlanNodes(llm),
  };
}
