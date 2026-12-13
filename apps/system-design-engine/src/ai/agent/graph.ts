import { StateGraph } from "@langchain/langgraph";
import { GraphAnnotation } from "../state";
import {
  createAgentNodes,
  createRequirementsAndPlanNodes,
} from "./nodes";
import {
  routeAfterIntent,
  routeAfterMiniClarify,
  shouldContinue,
  shouldContinueClientState,
  shouldContinueFrontend,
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
    .addNode("requirementsAgent", reqPlanNodes.requirementsAgent)
    .addNode("syncRequirements", reqPlanNodes.syncRequirements)
    .addNode("planAgent", reqPlanNodes.planAgent)
    .addNode("approvePlan", reqPlanNodes.approvePlan)
    .addNode("approveSchema", reqPlanNodes.approveSchema)
    .addNode("approveNodes", reqPlanNodes.approveNodes)
    .addNode("schemaBuilder", agentNodes.schemaBuilder)
    .addNode("frontendAuthBuilder", agentNodes.frontendAuthBuilder)
    .addNode("backendBuilder", agentNodes.backendBuilder)
    .addNode("clientStateBuilder", agentNodes.clientStateBuilder)
    .addNode("wiringBuilder", agentNodes.wiringBuilder)
    .addNode("canvasAgent", agentNodes.canvasAgent)
    .addNode("tools", agentNodes.customToolNode)
    .addNode("reflectAgent", agentNodes.reflectAgent)
    .addNode("verifyAgent", agentNodes.verifyAgent)

    .addEdge("__start__", "intentIdentifier")
    .addConditionalEdges("intentIdentifier", routeAfterIntent)

    .addEdge("chatAgent", "__end__")
    .addConditionalEdges("miniClarifyAgent", routeAfterMiniClarify)
    .addEdge("miniDesignAgent", "__end__")
    .addEdge("approveMiniDesign", "canvasAgent")
    .addEdge("requirementsAgent", "__end__")
    .addEdge("syncRequirements", "planAgent")
    .addEdge("planAgent", "__end__")
    .addEdge("approvePlan", "schemaBuilder")
    .addEdge("approveSchema", "frontendAuthBuilder")
    .addEdge("approveNodes", "wiringBuilder")

    .addConditionalEdges("schemaBuilder", shouldContinue)
    .addConditionalEdges("frontendAuthBuilder", shouldContinueFrontend)
    .addConditionalEdges("backendBuilder", shouldContinue)
    .addConditionalEdges("clientStateBuilder", shouldContinueClientState)
    .addConditionalEdges("wiringBuilder", shouldContinue)
    .addConditionalEdges("canvasAgent", shouldContinue)
    .addConditionalEdges("tools", afterTools)
    .addConditionalEdges("reflectAgent", shouldContinueReflect)
    .addConditionalEdges("verifyAgent", routeAfterVerify);

  return workflow.compile();
}
