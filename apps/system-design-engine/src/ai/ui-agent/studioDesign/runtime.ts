import type { BaseMessage } from "@langchain/core/messages";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { logger } from "@workspace/logger";
import type { StudioFrameNode } from "@workspace/canvas";
import type { AgentTraceStatus } from "@workspace/types";
import {
  createTieredModels,
  resolveLlmConfig,
  type SupportedChatModel,
  type TieredChatModels,
} from "../../llmFactory";
import {
  extractChunkReasoningAndText,
  extractVisibleTextFromMessage,
  stripInlineThinkTags,
  ThinkTagStreamSplitter,
} from "../../reasoningStream";
import { invokeTextOnlyLLM } from "../../agent/utils";
import {
  fetchProjectStudioState,
  isLayoutWebPageNode,
  resolveStudioRootForNode,
  summarizeStudioTree,
} from "../../tools/gateway-and-auth/web-page/studioHelpers";
import { fetchCanvasElements, getConvexClient } from "../../utils";
import { snapshotToCanvasRecords } from "../../tools/shared";
import { formatStudioComponentCatalog } from "../componentRegistry";
import { findDefaultPlaceholderNodes } from "./audits";
import {
  formatHistory,
  formatMentionedComponents,
  inferStudioPlanFromHistory,
} from "./history";
import { buildStudioSystemPrompt } from "./prompts";
import {
  AGENT_NODE_META,
  STUDIO_DESIGN_TOOLS,
  type InferredStudioPlan,
  type StudioDesignPipelineInput,
} from "./types";

export interface LiveStudioContext {
  root: StudioFrameNode;
  studioSummaryJson: string;
  themeJson: string;
  sectionsSummaryJson: string;
}

export interface StudioToolConfig {
  signal?: AbortSignal;
  configurable: {
    state: {
      projectId: string;
      nodeId: string;
      convexUrl: string;
      token: string;
    };
  };
}

export interface StudioPipelineRuntime {
  input: StudioDesignPipelineInput;
  models: TieredChatModels;
  targetPageId: string;
  isLayout: boolean;
  historyText: string;
  mentionedText: string;
  inferred: InferredStudioPlan;
  initialStudio: LiveStudioContext;
  initialPlaceholderIds: Set<string>;
  baseSystemPrompt: string;
  toolMap: Map<string, StructuredToolInterface>;
  toolConfig: StudioToolConfig;
  getReasoning: () => string;
  getStreamedText: () => string;
  emitReasoning: (chunk: string, node?: string) => void;
  emitText: (chunk: string) => void;
  withAgentStep: <T>(
    agent: string,
    fn: (stepId: string) => Promise<{
      result: T;
      summary?: string;
      status?: AgentTraceStatus;
    }>,
    detail?: string,
  ) => Promise<T>;
  streamModelOutput: (
    model: SupportedChatModel,
    messages: BaseMessage[],
    nodeName: string,
    opts?: { forwardText?: boolean },
  ) => Promise<string>;
  fetchLiveStudioContext: () => Promise<LiveStudioContext>;
  makeSystemPrompt: (
    treeJson: string,
    themeJson: string,
    sectionsJson: string,
    opts?: { omitCatalog?: boolean },
  ) => string;
}

export async function createStudioPipelineRuntime(
  input: StudioDesignPipelineInput,
): Promise<StudioPipelineRuntime> {
  const {
    projectId,
    nodeId,
    pageName,
    pageRoute,
    convexUrl,
    token,
    viewport,
    chatHistory,
    mentionedComponents,
    llmOverride,
    signal,
    onStatus,
    onText,
    onReasoning,
    onAgentEvent,
  } = input;

  const resolvedLlm = resolveLlmConfig(process.env, llmOverride);
  const models = createTieredModels(llmOverride);
  const allowReasoning = Boolean(resolvedLlm.thinkingEnabled);

  let accumulatedReasoning = "";
  let streamedVisibleText = "";
  let agentStepSeq = 0;

  const emitReasoning = (chunk: string, node?: string) => {
    if (!chunk || !allowReasoning || node === "intentIdentifier") return;
    accumulatedReasoning += chunk;
    onReasoning?.(chunk, node);
  };

  const emitText = (chunk: string) => {
    if (!chunk) return;
    streamedVisibleText += chunk;
    onText?.(chunk);
  };

  const withAgentStep = async <T>(
    agent: string,
    fn: (stepId: string) => Promise<{
      result: T;
      summary?: string;
      status?: AgentTraceStatus;
    }>,
    detail?: string,
  ): Promise<T> => {
    const meta = AGENT_NODE_META[agent] ?? { label: agent, isSubagent: false };
    const stepId = `studio_${++agentStepSeq}_${agent}`;
    const startedAt = Date.now();
    onStatus?.(`${meta.label}...`);
    onAgentEvent?.({
      phase: "start",
      id: stepId,
      agent,
      label: meta.label,
      isSubagent: meta.isSubagent,
      status: "running",
      ...(detail ? { detail: detail.slice(0, 180) } : {}),
      startedAt,
    });
    try {
      const { result, summary, status } = await fn(stepId);
      onAgentEvent?.({
        phase: "end",
        id: stepId,
        agent,
        label: meta.label,
        isSubagent: meta.isSubagent,
        status: status ?? "done",
        ...(summary ? { summary } : {}),
        startedAt,
        finishedAt: Date.now(),
      });
      return result;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      onAgentEvent?.({
        phase: "end",
        id: stepId,
        agent,
        label: meta.label,
        isSubagent: meta.isSubagent,
        status: "error",
        summary: errMsg.slice(0, 140),
        startedAt,
        finishedAt: Date.now(),
      });
      throw err;
    }
  };

  const streamModelOutput = async (
    model: SupportedChatModel,
    messages: BaseMessage[],
    nodeName: string,
    opts?: { forwardText?: boolean },
  ): Promise<string> => {
    const forwardText = opts?.forwardText ?? false;
    const splitter = new ThinkTagStreamSplitter();
    let fullText = "";

    const handleChunkText = (raw: string, explicitReasoning: string) => {
      const split = raw ? splitter.push(raw) : { reasoning: "", text: "" };
      const reasoningPart = explicitReasoning + split.reasoning;
      if (reasoningPart) {
        emitReasoning(reasoningPart, nodeName);
      }
      if (split.text) {
        fullText += split.text;
        if (forwardText) {
          emitText(split.text);
        }
      }
    };

    try {
      const stream = await model.stream(messages, { signal });
      for await (const chunk of stream) {
        if (signal?.aborted) break;
        const { reasoning, rawText } = extractChunkReasoningAndText(chunk);
        handleChunkText(rawText, reasoning);
      }
      const leftover = splitter.flush();
      if (leftover.reasoning) {
        emitReasoning(leftover.reasoning, nodeName);
      }
      if (leftover.text) {
        fullText += leftover.text;
        if (forwardText) {
          emitText(leftover.text);
        }
      }
      if (fullText.trim()) {
        return stripInlineThinkTags(fullText).trim();
      }
    } catch (streamErr) {
      if (signal?.aborted) throw streamErr;
      logger.warn(
        `[studioDesignAgent] Streaming failed in ${nodeName}, falling back to non-streaming invoke:`,
        streamErr instanceof Error ? streamErr.message : String(streamErr),
      );
    }

    const fallbackMsg = await invokeTextOnlyLLM(model, messages, { signal });
    const extracted = extractChunkReasoningAndText(fallbackMsg);
    if (extracted.reasoning) {
      emitReasoning(extracted.reasoning, nodeName);
    }
    const visible = extractVisibleTextFromMessage(fallbackMsg);
    if (visible && forwardText && !fullText.trim()) {
      emitText(visible);
    }
    return visible.trim();
  };

  onStatus?.("Inspecting current Studio v2 tree & design tokens...");

  const convex = getConvexClient({ convexUrl, token });
  const snapshot = await fetchCanvasElements(convex, projectId);
  const { nodes, edges } = snapshotToCanvasRecords(snapshot);
  const targetPage = nodes.find((n) => n.id === nodeId && n.type === "webPage");
  if (!targetPage) {
    throw new Error(`WebPage node "${nodeId}" not found on canvas.`);
  }
  const isLayout = isLayoutWebPageNode(targetPage);

  const fetchLiveStudioContext = async (): Promise<LiveStudioContext> => {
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

    return {
      root,
      studioSummaryJson: JSON.stringify(summarizeStudioTree(root, 10), null, 2).slice(
        0,
        16000,
      ),
      themeJson: JSON.stringify(themeTokens, null, 2).slice(0, 3000),
      sectionsSummaryJson: JSON.stringify(sectionsSummary, null, 2).slice(0, 4000),
    };
  };

  const initialStudio = await fetchLiveStudioContext();
  const initialPlaceholderIds = new Set(
    findDefaultPlaceholderNodes(initialStudio.root).map((p) => p.nodeId),
  );
  const catalog = formatStudioComponentCatalog();
  const historyText = formatHistory(chatHistory);
  const mentionedText = formatMentionedComponents(mentionedComponents);
  const inferred = inferStudioPlanFromHistory(chatHistory);

  const makeSystemPrompt = (
    treeJson: string,
    themeJson: string,
    sectionsJson: string,
    opts?: { omitCatalog?: boolean },
  ) =>
    buildStudioSystemPrompt({
      pageId: targetPage.id,
      pageName,
      pageRoute,
      isLayout,
      viewport,
      studioSummaryJson: treeJson,
      themeJson,
      sectionsSummaryJson: sectionsJson,
      catalog,
      omitCatalog: opts?.omitCatalog,
      historyText,
      mentionedText,
    });

  const baseSystemPrompt = makeSystemPrompt(
    initialStudio.studioSummaryJson,
    initialStudio.themeJson,
    initialStudio.sectionsSummaryJson,
  );

  const toolMap = new Map<string, StructuredToolInterface>(
    STUDIO_DESIGN_TOOLS.map((t) => [t.name, t]),
  );
  const toolConfig: StudioToolConfig = {
    signal,
    configurable: {
      state: {
        projectId,
        nodeId: targetPage.id,
        convexUrl,
        token: token || "",
      },
    },
  };

  return {
    input,
    models,
    targetPageId: targetPage.id,
    isLayout,
    historyText,
    mentionedText,
    inferred,
    initialStudio,
    initialPlaceholderIds,
    baseSystemPrompt,
    toolMap,
    toolConfig,
    getReasoning: () => accumulatedReasoning,
    getStreamedText: () => streamedVisibleText,
    emitReasoning,
    emitText,
    withAgentStep,
    streamModelOutput,
    fetchLiveStudioContext,
    makeSystemPrompt,
  };
}
