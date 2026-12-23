import { StateGraph } from "@langchain/langgraph";
import { GraphAnnotation } from "../state";
import {
  createAgentNodes,
  createRequirementsAndPlanNodes,
} from "./nodes";
import {
  routeAfterArchitect,
  routeAfterChat,
  routeAfterIntent,
  routeAfterMiniClarify,
  shouldContinue,
  shouldContinueSpecialist,
  afterTools,
  shouldContinueReflect,
  routeAfterVerify,
} from "./router";
import { createTieredModels, type LlmRuntimeOverride } from "../llmFactory";

export function createGraph(llmOverride?: LlmRuntimeOverride) {
  const models = createTieredModels(llmOverride);

  const agentNodes = createAgentNodes(models);
  const reqPlanNodes = createRequirementsAndPlanNodes(models, llmOverride);

  const workflow = new StateGraph(GraphAnnotation)
    .addNode("intentIdentifier", agentNodes.intentIdentifier)
    .addNode("chatAgent", agentNodes.chatAgent)
    .addNode("miniClarifyAgent", reqPlanNodes.miniClarifyAgent)
    .addNode("miniDesignAgent", reqPlanNodes.miniDesignAgent)
    .addNode("approveMiniDesign", reqPlanNodes.approveMiniDesign)
    .addNode("architectOrchestrator", agentNodes.architectOrchestrator)
    .addNode("databaseAgent", agentNodes.databaseAgent)
    .addNode("cacheAgent", agentNodes.cacheAgent)
    .addNode("storageAgent", agentNodes.storageAgent)
    .addNode("messagingAgent", agentNodes.messagingAgent)
    .addNode("websocketAgent", agentNodes.websocketAgent)
    .addNode("webrtcAgent", agentNodes.webrtcAgent)
    .addNode("transformerAgent", agentNodes.transformerAgent)
    .addNode("langgraphAgent", agentNodes.langgraphAgent)
    .addNode("serviceAgent", agentNodes.serviceAgent)
    .addNode("authAgent", agentNodes.authAgent)
    .addNode("paymentsAgent", agentNodes.paymentsAgent)
    .addNode("emailAgent", agentNodes.emailAgent)
    .addNode("gatewayExternalAgent", agentNodes.gatewayExternalAgent)
    .addNode("webAppAgent", agentNodes.webAppAgent)
    .addNode("webPageAgent", agentNodes.webPageAgent)
    .addNode("stateStoreAgent", agentNodes.stateStoreAgent)
    .addNode("browserStorageAgent", agentNodes.browserStorageAgent)
    .addNode("typesAgent", agentNodes.typesAgent)
    .addNode("customHookAgent", agentNodes.customHookAgent)
    .addNode("edgeWiringAgent", agentNodes.edgeWiringAgent)
    .addNode("summarizeAgent", agentNodes.summarizeAgent)
    .addNode("canvasAgent", agentNodes.canvasAgent)
    .addNode("tools", agentNodes.customToolNode)
    .addNode("reflectAgent", agentNodes.reflectAgent)
    .addNode("verifyAgent", agentNodes.verifyAgent)

    .addEdge("__start__", "intentIdentifier")
    .addConditionalEdges("intentIdentifier", routeAfterIntent)

    .addConditionalEdges("chatAgent", routeAfterChat)
    .addConditionalEdges("miniClarifyAgent", routeAfterMiniClarify)
    .addEdge("miniDesignAgent", "__end__")
    .addEdge("approveMiniDesign", "architectOrchestrator")
    .addConditionalEdges("architectOrchestrator", routeAfterArchitect)
    .addConditionalEdges("databaseAgent", shouldContinueSpecialist)
    .addConditionalEdges("cacheAgent", shouldContinueSpecialist)
    .addConditionalEdges("storageAgent", shouldContinueSpecialist)
    .addConditionalEdges("messagingAgent", shouldContinueSpecialist)
    .addConditionalEdges("websocketAgent", shouldContinueSpecialist)
    .addConditionalEdges("webrtcAgent", shouldContinueSpecialist)
    .addConditionalEdges("transformerAgent", shouldContinueSpecialist)
    .addConditionalEdges("langgraphAgent", shouldContinueSpecialist)
    .addConditionalEdges("serviceAgent", shouldContinueSpecialist)
    .addConditionalEdges("authAgent", shouldContinueSpecialist)
    .addConditionalEdges("paymentsAgent", shouldContinueSpecialist)
    .addConditionalEdges("emailAgent", shouldContinueSpecialist)
    .addConditionalEdges("gatewayExternalAgent", shouldContinueSpecialist)
    .addConditionalEdges("webAppAgent", shouldContinueSpecialist)
    .addConditionalEdges("webPageAgent", shouldContinueSpecialist)
    .addConditionalEdges("stateStoreAgent", shouldContinueSpecialist)
    .addConditionalEdges("browserStorageAgent", shouldContinueSpecialist)
    .addConditionalEdges("typesAgent", shouldContinueSpecialist)
    .addConditionalEdges("customHookAgent", shouldContinueSpecialist)
    .addConditionalEdges("edgeWiringAgent", shouldContinueSpecialist)
    .addEdge("summarizeAgent", "__end__")

    .addConditionalEdges("canvasAgent", shouldContinue)
    .addConditionalEdges("tools", afterTools)
    .addConditionalEdges("reflectAgent", shouldContinueReflect)
    .addConditionalEdges("verifyAgent", routeAfterVerify);

  return workflow.compile();
}
