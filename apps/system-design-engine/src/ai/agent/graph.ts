import { StateGraph } from "@langchain/langgraph";
import { GraphAnnotation } from "../state";
import {
  createAgentNodes,
  createRequirementsAndPlanNodes,
} from "./nodes";
import {
  routeAfterArchitect,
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
  const reqPlanNodes = createRequirementsAndPlanNodes(models);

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
    .addNode("transformerAgent", agentNodes.transformerAgent)
    .addNode("langgraphAgent", agentNodes.langgraphAgent)
    .addNode("serviceAgent", agentNodes.serviceAgent)
    .addNode("authGatewayAgent", agentNodes.authGatewayAgent)
    .addNode("webPageAgent", agentNodes.webPageAgent)
    .addNode("clientStateAgent", agentNodes.clientStateAgent)
    .addNode("edgeWiringAgent", agentNodes.edgeWiringAgent)
    .addNode("summarizeAgent", agentNodes.summarizeAgent)
    .addNode("canvasAgent", agentNodes.canvasAgent)
    .addNode("tools", agentNodes.customToolNode)
    .addNode("reflectAgent", agentNodes.reflectAgent)
    .addNode("verifyAgent", agentNodes.verifyAgent)

    .addEdge("__start__", "intentIdentifier")
    .addConditionalEdges("intentIdentifier", routeAfterIntent)

    .addEdge("chatAgent", "__end__")
    .addConditionalEdges("miniClarifyAgent", routeAfterMiniClarify)
    .addEdge("miniDesignAgent", "__end__")
    .addEdge("approveMiniDesign", "architectOrchestrator")
    .addConditionalEdges("architectOrchestrator", routeAfterArchitect)
    .addConditionalEdges("databaseAgent", shouldContinueSpecialist)
    .addConditionalEdges("cacheAgent", shouldContinueSpecialist)
    .addConditionalEdges("storageAgent", shouldContinueSpecialist)
    .addConditionalEdges("messagingAgent", shouldContinueSpecialist)
    .addConditionalEdges("websocketAgent", shouldContinueSpecialist)
    .addConditionalEdges("transformerAgent", shouldContinueSpecialist)
    .addConditionalEdges("langgraphAgent", shouldContinueSpecialist)
    .addConditionalEdges("serviceAgent", shouldContinueSpecialist)
    .addConditionalEdges("authGatewayAgent", shouldContinueSpecialist)
    .addConditionalEdges("webPageAgent", shouldContinueSpecialist)
    .addConditionalEdges("clientStateAgent", shouldContinueSpecialist)
    .addConditionalEdges("edgeWiringAgent", shouldContinueSpecialist)
    .addEdge("summarizeAgent", "__end__")

    .addConditionalEdges("canvasAgent", shouldContinue)
    .addConditionalEdges("tools", afterTools)
    .addConditionalEdges("reflectAgent", shouldContinueReflect)
    .addConditionalEdges("verifyAgent", routeAfterVerify);

  return workflow.compile();
}
