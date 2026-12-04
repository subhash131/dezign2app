import { RunnableConfig } from "@langchain/core/runnables";
import { SystemMessage } from "@langchain/core/messages";
import { DEFAULT_PLAN, GraphAnnotation } from "../../state";
import {
  CLUSTER1_FRONTEND_AND_AUTH_TOOLS,
  CLUSTER2_TO_5_BACKEND_TOOLS,
  connectGraphNodesTool,
  patchNodeDataTool,
  removeGraphElementTool,
  SCHEMA_FOUNDATION_TOOLS,
  selectToolsForPlanStatus,
  UNIVERSAL_WIRING_AND_EDIT_TOOLS,
} from "../../tools";
import { systemPromptTemplate } from "../../prompts";
import {
  fetchCanvasElements,
  formatSnapshotCanvasState,
  getConvexClient,
} from "../../utils";
import { SupportedChatModel } from "../../llmFactory";
import { invokeWithToolsRecovery } from "../utils";

const CLUSTER1_FOCUS =
  "Focus THIS pass strictly on **Cluster 1 (Auth, Payments, Email, WebApp, WebPages, Sections/Actions, StateStores, BrowserStorage, CustomHooks)**. Create the Next.js v16 `webApp` (`WebAppNode` via `design_web_app_and_pages` / `upsert_web_app`) and all `webPage`s in this pass alongside `configure_auth`. Do NOT create backend Services (`upsert_service`), DB Refs, Kafka, or LangGraph nodes yet — the backend builder pass runs right after this.";

const BACKEND_CLUSTERS_FOCUS =
  "Cluster 1 nodes (Auth, WebApp, WebPages) belong to Cluster 1. Focus THIS pass strictly on **Clusters 2–5 (Backend API Services via `upsert_service`, Service Endpoints with businessLogic & pipelineSteps, DB/Redis/Vector/Storage Refs, Transformers, Kafka, External APIs, and LangGraph Agents)** matching the endpoints referenced by Cluster 1 WebPages. NEVER call `upsert_service` to create or represent the Next.js `webApp` (or a node named `webApp` / describing public & private zones) — if a `webApp` node is missing, leave it for reflection instead of creating a `service` node.";

export function createCanvasBuilderNodes(llm: SupportedChatModel) {
  if (!llm.bindTools) {
    throw new Error("Configured LLM model does not support tool calling.");
  }

  async function runCanvasBuilder(
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
    opts: {
      nodeName: string;
      tools: ReturnType<typeof selectToolsForPlanStatus>;
      focusDirective?: string;
    },
  ) {
    const plan = state.implementationPlan ?? DEFAULT_PLAN;

    let liveCanvasContext = state.canvasStateContext ?? "";
    if (state.projectId && state.convexUrl) {
      try {
        const convex = getConvexClient(state);
        const snapshot = await fetchCanvasElements(convex, state.projectId);
        liveCanvasContext = formatSnapshotCanvasState(snapshot);
      } catch {
        // Fallback to initial context
      }
    }

    const verification = state.verificationResult;
    const verificationDirective =
      verification &&
      !verification.passed &&
      verification.missingItems.length > 0
        ? `\n\nVERIFICATION FEEDBACK (fix ONLY these missing/broken items from the previous pass):\n- ${verification.missingItems.join("\n- ")}`
        : "";
    const combinedFocusDirective =
      [opts.focusDirective, verificationDirective].filter(Boolean).join("") ||
      undefined;

    const systemMsg = new SystemMessage(
      systemPromptTemplate(
        liveCanvasContext,
        state.requirements,
        plan,
        state.phase,
        state.priorPhasesContext,
        combinedFocusDirective,
      ),
    );
    const response = await invokeWithToolsRecovery(
      llm,
      opts.tools,
      [systemMsg, ...state.messages],
      config,
    );
    return { messages: [response], activeBuilder: opts.nodeName };
  }

  const schemaBuilder = (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) =>
    runCanvasBuilder(state, config, {
      nodeName: "schemaBuilder",
      tools: [
        ...SCHEMA_FOUNDATION_TOOLS,
        connectGraphNodesTool,
        patchNodeDataTool,
        removeGraphElementTool,
      ],
    });

  const frontendAuthBuilder = (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) =>
    runCanvasBuilder(state, config, {
      nodeName: "frontendAuthBuilder",
      tools: [
        ...CLUSTER1_FRONTEND_AND_AUTH_TOOLS,
        ...UNIVERSAL_WIRING_AND_EDIT_TOOLS,
      ],
      focusDirective: CLUSTER1_FOCUS,
    });

  const backendBuilder = (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) =>
    runCanvasBuilder(state, config, {
      nodeName: "backendBuilder",
      tools: [
        ...CLUSTER2_TO_5_BACKEND_TOOLS,
        ...UNIVERSAL_WIRING_AND_EDIT_TOOLS,
      ],
      focusDirective: BACKEND_CLUSTERS_FOCUS,
    });

  const wiringBuilder = (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) =>
    runCanvasBuilder(state, config, {
      nodeName: "wiringBuilder",
      tools: selectToolsForPlanStatus("nodes_approved"),
    });

  const canvasAgent = (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const plan = state.implementationPlan ?? DEFAULT_PLAN;
    return runCanvasBuilder(state, config, {
      nodeName: "canvasAgent",
      tools: selectToolsForPlanStatus(plan.status),
    });
  };

  return {
    schemaBuilder,
    frontendAuthBuilder,
    backendBuilder,
    wiringBuilder,
    canvasAgent,
  };
}
