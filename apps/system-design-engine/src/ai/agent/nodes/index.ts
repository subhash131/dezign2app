import { SupportedChatModel } from "../../llmFactory";
import { createCanvasBuilderNodes } from "./canvasBuilders";
import { createChatNode } from "./chat";
import { createIntentIdentifierNode } from "./intent";
import { createPlanNodes } from "./plan";
import { createReflectNode } from "./reflect";
import { createRequirementsNodes } from "./requirements";
import { createToolExecutorNode } from "./tools";

export { auditCanvasInvariants } from "./audit";
export { createCanvasBuilderNodes } from "./canvasBuilders";
export { createChatNode } from "./chat";
export { createIntentIdentifierNode } from "./intent";
export { createPlanNodes } from "./plan";
export { createReflectNode } from "./reflect";
export { createRequirementsNodes } from "./requirements";
export { createToolExecutorNode } from "./tools";

export const STREAMING_TEXT_NODES = new Set([
  "chatAgent",
  "requirementsAgent",
  "planAgent",
  "reflectAgent",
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
  "reflectAgent",
]);

export function createAgentNodes(llm: SupportedChatModel) {
  return {
    ...createToolExecutorNode(),
    ...createIntentIdentifierNode(llm),
    ...createChatNode(llm),
    ...createCanvasBuilderNodes(llm),
    ...createReflectNode(llm),
  };
}

export function createRequirementsAndPlanNodes(llm: SupportedChatModel) {
  return {
    ...createRequirementsNodes(llm),
    ...createPlanNodes(llm),
  };
}
