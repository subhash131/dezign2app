import {
  AIMessage,
  BaseMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
} from "@langchain/core/messages";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { logger } from "@workspace/logger";
import { createChatModel } from "../llmFactory";
import {
  getMessageToolCalls,
  invokeTextOnlyLLM,
  invokeWithToolsRecovery,
} from "../agent/utils";
import {
  addWebPageActionTool,
  inspectStudioTreeTool,
  mutateStudioNodeTool,
  upsertStateStoreTool,
  upsertStudioThemeAndComponentsTool,
  upsertStudioTreeTool,
  upsertWebPageSectionTool,
} from "../tools";
import {
  fetchProjectStudioState,
  isLayoutWebPageNode,
  resolveStudioRootForNode,
  summarizeStudioTree,
} from "../tools/gateway-and-auth/web-page/studioHelpers";
import { fetchCanvasElements, getConvexClient } from "../utils";
import { snapshotToCanvasRecords } from "../tools/shared";
import { formatStudioComponentCatalog } from "./componentRegistry";

export interface StudioDesignPipelineInput {
  projectId: string;
  nodeId: string;
  pageName: string;
  pageRoute: string;
  prompt: string;
  convexUrl: string;
  token?: string;
  viewport?: "desktop" | "tablet" | "mobile";
  chatHistory?: Array<{ role: string; content: string }>;
  signal?: AbortSignal;
  onStatus?: (message: string) => void;
  onPlan?: (chunk: string) => void;
}

export interface StudioDesignPipelineResult {
  plan: string;
  summary: string;
  studioUpdated: boolean;
  targetNodeId: string;
}

const STUDIO_DESIGN_TOOLS: StructuredToolInterface[] = [
  inspectStudioTreeTool,
  upsertStudioTreeTool,
  mutateStudioNodeTool,
  upsertStudioThemeAndComponentsTool,
  upsertWebPageSectionTool,
  addWebPageActionTool,
  upsertStateStoreTool,
];

function formatHistory(history?: Array<{ role: string; content: string }>): string {
  if (!history || history.length === 0) return "";
  return history
    .slice(-8)
    .map((m) => `- **${m.role.toUpperCase()}**: ${m.content}`)
    .join("\n");
}

function buildStudioSystemPrompt(params: {
  pageId: string;
  pageName: string;
  pageRoute: string;
  isLayout: boolean;
  viewport?: string;
  studioSummaryJson: string;
  themeJson: string;
  sectionsSummaryJson: string;
  catalog: string;
  historyText: string;
}): string {
  const {
    pageId,
    pageName,
    pageRoute,
    isLayout,
    viewport,
    studioSummaryJson,
    themeJson,
    sectionsSummaryJson,
    catalog,
    historyText,
  } = params;

  return `You are a Principal Product Designer & Frontend Studio Architect editing a live **Webpage Studio v2** visual tree.

### Target Node
- Page/Layout ID: \`${pageId}\`
- Name: "${pageName}"
- Route: "${pageRoute}"
- Kind: ${isLayout ? "Next.js Zone Layout (MUST preserve at least one \`nodeType: 'children-slot'\` node!)" : "Next.js Page"}
- Active Viewport Focus: ${viewport || "desktop"}

### Current Studio v2 Tree
\`\`\`json
${studioSummaryJson}
\`\`\`

### Current WebApp Theme Tokens
\`\`\`json
${themeJson}
\`\`\`

### Available Page Sections, Actions & State Catalog
\`\`\`json
${sectionsSummaryJson}
\`\`\`

${historyText ? `### Recent Conversation\n${historyText}\n` : ""}
${catalog}

### Operating Rules
1. Use real tool calls to mutate the Studio tree — never claim an edit without calling a Studio tool.
2. For small, localized edits (changing text, styling, spacing, responsive tablet/mobile overrides, adding/moving/wrapping/deleting a node), prefer \`mutate_studio_node\`.
3. For full page/section layout builds or redesigns, use \`upsert_studio_tree\` with clean \`stack-v\` / \`stack-h\` / \`grid\` frames, semantic spacing (\`gap\`, \`padding\`), and \`fill\`/\`hug\` sizing.
4. For theme palette, typography, border radius, or dark-mode changes, use \`upsert_studio_theme_and_components\`.
5. If the user asks for new interactive behavior (new button action, API call, or new state variable), create/update the action or state via \`upsert_web_page_section\` / \`add_web_page_action\` / \`upsert_state_store\` FIRST, then bind \`actionName\`/\`actionId\`/\`valueStateName\`/\`bindings\`/\`eventBindings\` on the Studio component.
6. Preserve \`children-slot\` on layout nodes and keep \`sidebar\` positions consistent with \`sidebarSide\`.
7. After completing tool calls, reply concisely summarizing the Studio changes made.`;
}

export async function runStudioDesignPipeline(
  input: StudioDesignPipelineInput,
): Promise<StudioDesignPipelineResult> {
  const {
    projectId,
    nodeId,
    pageName,
    pageRoute,
    prompt,
    convexUrl,
    token,
    viewport,
    chatHistory,
    signal,
    onStatus,
    onPlan,
  } = input;

  onStatus?.("Inspecting current Studio v2 tree & design tokens...");

  const convex = getConvexClient({ convexUrl, token });
  const snapshot = await fetchCanvasElements(convex, projectId);
  const { nodes, edges } = snapshotToCanvasRecords(snapshot);
  const targetPage = nodes.find((n) => n.id === nodeId && n.type === "webPage");
  if (!targetPage) {
    throw new Error(`WebPage node "${nodeId}" not found on canvas.`);
  }

  const { studioDocsMap } = await fetchProjectStudioState(convex, projectId);
  const { root } = resolveStudioRootForNode(targetPage, studioDocsMap);

  const webAppEdge = edges.find(
    (e) =>
      (e.target === targetPage.id &&
        nodes.find((n) => n.id === e.source)?.type === "webApp") ||
      (e.source === targetPage.id &&
        nodes.find((n) => n.id === e.target)?.type === "webApp"),
  );
  const webAppNode = webAppEdge
    ? nodes.find(
        (n) =>
          n.type === "webApp" &&
          (n.id === webAppEdge.source || n.id === webAppEdge.target),
      )
    : nodes.find((n) => n.type === "webApp");

  const themeTokens =
    (webAppNode ? studioDocsMap[webAppNode.id]?.themeTokens : undefined) ??
    webAppNode?.data?.themeTokens ??
    {};

  const sections = Array.isArray(targetPage.data?.sections)
    ? targetPage.data.sections
    : [];
  const sectionsSummary = sections.map((sec: Record<string, unknown>) => ({
    id: sec.id,
    name: sec.name,
    actions: Array.isArray(sec.actions)
      ? sec.actions.map((a: Record<string, unknown>) => ({
          id: a.id,
          name: a.name,
          event: a.event,
        }))
      : [],
    stateObjects: Array.isArray(sec.stateObjects)
      ? sec.stateObjects.map((s: Record<string, unknown>) => ({
          id: s.id,
          name: s.name,
          type: s.type,
          storeName: s.storeName,
        }))
      : [],
  }));

  const catalog = formatStudioComponentCatalog();
  const systemPrompt = buildStudioSystemPrompt({
    pageId: targetPage.id,
    pageName,
    pageRoute,
    isLayout: isLayoutWebPageNode(targetPage),
    viewport,
    studioSummaryJson: JSON.stringify(summarizeStudioTree(root, 6), null, 2).slice(
      0,
      12000,
    ),
    themeJson: JSON.stringify(themeTokens, null, 2).slice(0, 3000),
    sectionsSummaryJson: JSON.stringify(sectionsSummary, null, 2).slice(0, 4000),
    catalog,
    historyText: formatHistory(chatHistory),
  });

  // 1. Plan the Studio edits concisely
  onStatus?.("Planning Studio layout & component updates...");
  const planner = createChatModel({
    role: "planner",
    temperature: 0.2,
    maxTokens: 1200,
    streaming: false,
  });

  const planPrompt = `Create a brief, concrete 3-5 bullet Studio v2 edit plan for the user request below (listing target frames/components, layout properties, theme tokens, or bindings to update).

User Request: ${prompt}`;

  const planMsg = await invokeTextOnlyLLM(
    planner,
    [new SystemMessage(systemPrompt), new HumanMessage(planPrompt)],
    { signal },
  );
  const planText =
    typeof planMsg.content === "string" ? planMsg.content.trim() : "";
  if (planText) {
    onPlan?.(planText);
  }

  // 2. Execute Studio tools via tool-calling loop
  onStatus?.("Applying Studio v2 updates...");
  const builder = createChatModel({
    role: "builder",
    temperature: 0.15,
    maxTokens: 6144,
    streaming: false,
  });

  const toolMap = new Map<string, StructuredToolInterface>(
    STUDIO_DESIGN_TOOLS.map((t) => [t.name, t]),
  );
  const toolConfig = {
    signal,
    configurable: {
      state: {
        projectId,
        convexUrl,
        token: token || "",
      },
    },
  };

  const messages: BaseMessage[] = [
    new SystemMessage(systemPrompt),
    new HumanMessage(
      `${prompt}\n\nExecution Plan:\n${planText || "Apply the requested Studio changes directly."}`,
    ),
  ];

  const MAX_TOOL_ROUNDS = 8;
  let studioUpdated = false;
  let finalSummary = "";

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    if (signal?.aborted) break;

    const aiResponse = await invokeWithToolsRecovery(
      builder,
      STUDIO_DESIGN_TOOLS,
      messages,
      toolConfig,
    );
    messages.push(aiResponse);

    const toolCalls = getMessageToolCalls(aiResponse);
    if (toolCalls.length === 0) {
      finalSummary =
        typeof aiResponse.content === "string" ? aiResponse.content.trim() : "";
      break;
    }

    for (const tc of toolCalls) {
      if (signal?.aborted) break;
      const toolImpl = toolMap.get(tc.name);
      if (!toolImpl) {
        messages.push(
          new ToolMessage({
            content: JSON.stringify({
              ok: false,
              error: `Unknown tool: ${tc.name}`,
            }),
            tool_call_id: tc.id || `${tc.name}-${round}`,
            name: tc.name,
          }),
        );
        continue;
      }

      onStatus?.(`Running ${tc.name}...`);
      try {
        const result = await toolImpl.invoke(tc.args, toolConfig);
        const resultStr =
          typeof result === "string" ? result : JSON.stringify(result);
        if (
          tc.name !== "inspect_studio_tree" &&
          /"ok"\s*:\s*true/.test(resultStr)
        ) {
          studioUpdated = true;
        }
        messages.push(
          new ToolMessage({
            content: resultStr,
            tool_call_id: tc.id || `${tc.name}-${round}`,
            name: tc.name,
          }),
        );
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        logger.warn(`[studioDesignAgent] Tool ${tc.name} failed:`, errMsg);
        messages.push(
          new ToolMessage({
            content: JSON.stringify({ ok: false, error: errMsg }),
            tool_call_id: tc.id || `${tc.name}-${round}`,
            name: tc.name,
          }),
        );
      }
    }
  }

  if (!finalSummary && !signal?.aborted) {
    const fallbackReply = await invokeTextOnlyLLM(
      builder,
      [
        ...messages,
        new HumanMessage("Summarize the Studio updates completed in 1-2 sentences."),
      ],
      { signal },
    );
    const fallbackText =
      typeof fallbackReply.content === "string"
        ? fallbackReply.content.trim()
        : "";
    finalSummary =
      fallbackText ||
      `Updated Webpage Studio for **${pageName || targetPage.id}**.`;
  }

  return {
    plan: planText,
    summary:
      finalSummary ||
      `Updated Webpage Studio for **${pageName || targetPage.id}**.`,
    studioUpdated,
    targetNodeId: targetPage.id,
  };
}
