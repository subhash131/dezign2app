import type {
  AgentNodeData,
  MiddlewareNodeData,
} from "@workspace/canvas";
import {
  extractJsonFromText,
  resolveConnectedLLMForNode,
  resolveConnectedToolsForNode,
  resolveEffectiveLLMConfig,
} from "../langgraph";
import { formatStreamingBatch, type StreamBatchItem } from "../streamFormatter";
import {
  annotateToolsUsage,
  buildLLMToolDefinitions,
  executeConnectedToolCall,
  type ExecutedToolCallRecord,
  type ToolChatMessage,
} from "../toolCalling";
import { callBrowserLLM } from "./llm";
import {
  clone,
  extractMessages,
  interpolateBrowserPrompt,
  getEnvKeyForProvider,
  applyAgentStateUpdates,
} from "./state";
import { transpileTypeScriptForBrowser } from "@/lib/utils/transpileTypeScriptBrowser";
import type {
  BrowserLLMStreamBatch,
  ConnectedToolInfo,
  ConnectedMiddlewareInfo,
  ExecuteBrowserAgentParams,
  ExecuteBrowserAgentResult,
  GraphChatMessage,
  LangGraphSimulationProvider,
} from "./types";

/**
 * Execute a LangGraph agent or component node in the browser preview.
 */
export async function executeBrowserAgentNode(
  params: ExecuteBrowserAgentParams,
): Promise<ExecuteBrowserAgentResult> {
  const {
    node,
    nodeName,
    state,
    nodes,
    edges,
    stateChannels,
    threadId,
    provider = "groq",
    apiKey,
    modelName,
    addLog,
  } = params;

  let latestAssistantResponse = params.latestAssistantResponse;
  let latestStructuredResponse = params.latestStructuredResponse;
  const outputDelta: Record<string, unknown> = {};

  const agentData = node.data as AgentNodeData;
  const pipelineSteps = agentData.pipelineSteps;
  const hasPipelineSteps = Array.isArray(pipelineSteps) && pipelineSteps.length > 0;

  // Detect LLM node connected to this agent on the canvas (dereferencing langgraph_llm_ref if needed)
  const { node: llmNode, data: llmData } = resolveConnectedLLMForNode(
    node.id,
    nodes,
    edges,
  );

  // Is LLM actually enabled/configured for this node?
  const isExplicitlyDisabled = agentData.llmConfig?.enabled === false;
  const hasConnectedLlm = Boolean(llmNode && llmData?.enabled !== false);
  const isLlmActive = hasPipelineSteps
    ? pipelineSteps.some((s) => s.type === "llm_call" && s.enabled !== false)
    : !isExplicitlyDisabled &&
      (hasConnectedLlm || agentData.llmConfig?.enabled === true);

  const rawSystemPrompt = agentData.systemPrompt?.trim() || "";
  const systemPrompt = rawSystemPrompt || (isLlmActive ? "You are a helpful assistant." : "");

  // Gather real conversation messages with strict typing (no any)
  let messages: GraphChatMessage[] = extractMessages(state.messages);

  // If messages is empty, inspect state channels for user prompt
  if (messages.length === 0) {
    const candidateKeys = ["input", "prompt", "query", "question", "text", "message"];
    for (const key of candidateKeys) {
      const val = state[key];
      if (typeof val === "string" && val.trim()) {
        messages = [{ role: "user", content: val.trim() }];
        break;
      }
    }
    if (messages.length === 0) {
      for (const [k, v] of Object.entries(state)) {
        if (typeof v === "string" && v.trim() && k !== "id") {
          messages = [{ role: "user", content: v.trim() }];
          break;
        }
      }
    }
  }

  if (isLlmActive && messages.length === 0) {
    throw new Error(
      `Agent "${nodeName}" execution failed: No user input message or prompt was provided. Please type a message in the input box before running the graph.`,
    );
  }

  const resolvedLlm = resolveEffectiveLLMConfig({
    llmData,
    nodeModelConfig: {
      provider: agentData.llmConfig?.provider || agentData.modelConfig?.provider,
      model: agentData.llmConfig?.model || agentData.modelConfig?.model,
      temperature:
        agentData.llmConfig?.temperature ?? agentData.modelConfig?.temperature,
      apiKeyHeader: agentData.modelConfig?.apiKeyHeader,
    },
    fallbackProvider: provider,
    fallbackModelName: modelName,
    fallbackApiKey: apiKey,
  });

  const effectiveProvider: LangGraphSimulationProvider = resolvedLlm.provider;
  const effectiveModel = resolvedLlm.model;

  // Prefer explicit node/compatible key, then localStorage, then NEXT_PUBLIC env
  let effectiveApiKey = resolvedLlm.explicitApiKey;
  if (!effectiveApiKey && typeof window !== "undefined") {
    const envKey = getEnvKeyForProvider(effectiveProvider);
    effectiveApiKey =
      localStorage.getItem(`dezign2app_lg_key_${effectiveProvider}`) ||
      localStorage.getItem(`dezign2app_env_${envKey}`) ||
      undefined;
  }

  if (!effectiveApiKey && effectiveProvider === "groq") {
    effectiveApiKey = process.env.NEXT_PUBLIC_GROQ_API_KEY;
  }

  if (isLlmActive && !effectiveApiKey && effectiveProvider !== "custom" && effectiveProvider !== "ollama") {
    throw new Error(
      `Missing API Key: Agent node "${nodeName}" requires a valid ${effectiveProvider.toUpperCase()} API key. Please enter your API key in the toolbar.`,
    );
  }

  // Extract connected tools (expanding ToolRef lists via edges and agent data)
  const resolvedToolsRaw = resolveConnectedToolsForNode(
    node.id,
    nodes,
    edges,
    Array.isArray(agentData.tools) ? agentData.tools : undefined,
  );
  const toolDefs = buildLLMToolDefinitions(resolvedToolsRaw);
  const connectedTools: ConnectedToolInfo[] = resolvedToolsRaw.map(
    ({ id, name }) => ({
      id,
      name,
    }),
  );

  // Extract connected middleware
  const connectedMiddleware: ConnectedMiddlewareInfo[] = [];
  const seenMwIds = new Set<string>();
  const mwEdges = edges.filter(
    (e) =>
      e.target === node.id &&
      (e.targetHandle === "middleware_in" ||
        e.targetHandle?.includes("middleware")),
  );
  for (const e of mwEdges) {
    const mn = nodes.find((n) => n.id === e.source);
    const mnData = mn?.data as MiddlewareNodeData | undefined;
    const mId = mn?.id || e.source;
    if (!seenMwIds.has(mId)) {
      seenMwIds.add(mId);
      connectedMiddleware.push({
        id: mId,
        name: mnData?.name || mnData?.label || "Middleware",
        type: mnData?.type,
      });
    }
  }
  if (Array.isArray(agentData.middleware)) {
    for (const item of agentData.middleware) {
      const mName =
        typeof item === "string"
          ? item
          : (item as { name?: string; id?: string })?.name ||
            (item as { name?: string; id?: string })?.id;
      const mId =
        typeof item === "string"
          ? item
          : (item as { name?: string; id?: string })?.id || mName;
      if (mId && !seenMwIds.has(mId)) {
        seenMwIds.add(mId);
        connectedMiddleware.push({ id: mId, name: mName || "Middleware" });
      }
    }
  }

  if (connectedTools.length > 0) {
    outputDelta.tools = annotateToolsUsage(connectedTools, []).tools;
  }
  if (connectedMiddleware.length > 0) {
    outputDelta.middleware = connectedMiddleware;
  }

  // STEP-BASED EXECUTION LOGGING
  const agentName = agentData.name || agentData.label || nodeName;
  const configuredUpdates = agentData.stateUpdates || [];

  if (hasPipelineSteps) {
    addLog(
      "config",
      `[Pipeline Steps] ${pipelineSteps.length} step(s) configured: ${pipelineSteps.map((s, i) => `${i + 1}. ${s.label || s.name || s.type}`).join(" → ")}`,
      { pipelineSteps },
    );

    const hasLlmInSteps = pipelineSteps.some((s) => s.type === "llm_call" && s.enabled !== false);
    if (hasLlmInSteps) {
      addLog(
        "config",
        `[Step: LLM Agent] Model: ${effectiveProvider.toUpperCase()} / ${effectiveModel}${systemPrompt ? ` | System Prompt: "${systemPrompt.length > 90 ? systemPrompt.slice(0, 90) + "..." : systemPrompt}"` : ""} | Tools: ${connectedTools.length} | Middleware: ${connectedMiddleware.length}`,
        {
          provider: effectiveProvider,
          model: effectiveModel,
          systemPrompt,
          tools: connectedTools,
          middleware: connectedMiddleware,
        },
      );
    }

    if (configuredUpdates.length > 0) {
      addLog(
        "config",
        `[State Updates] ${configuredUpdates.length} channel update(s) configured: ${configuredUpdates.map((u) => `${u.channelKey} <- ${u.source === "structured_field" ? `structuredResponse.${u.schemaField || u.value}` : u.source || "value"} [mode: ${u.mode || "replace"}]`).join(", ")}`,
        { stateUpdates: configuredUpdates },
      );
    }
  } else {
    // Legacy fallback: only log active components
    if (isLlmActive) {
      addLog(
        "config",
        `[Config - LLM Agent] Node: "${agentName}" | Model: ${effectiveProvider.toUpperCase()} / ${effectiveModel}${systemPrompt ? ` | System Prompt: "${systemPrompt.length > 90 ? systemPrompt.slice(0, 90) + "..." : systemPrompt}"` : ""} | Tools: ${connectedTools.length} | Middleware: ${connectedMiddleware.length}`,
        {
          provider: effectiveProvider,
          model: effectiveModel,
          systemPrompt,
          tools: connectedTools,
          middleware: connectedMiddleware,
        },
      );
    }

    if (configuredUpdates.length > 0) {
      addLog(
        "config",
        `[State Updates] ${configuredUpdates.length} channel update(s) configured: ${configuredUpdates.map((u) => `${u.channelKey} <- ${u.source === "structured_field" ? `structuredResponse.${u.schemaField || u.value}` : u.source || "value"} [mode: ${u.mode || "replace"}]`).join(", ")}`,
        { stateUpdates: configuredUpdates },
      );
    }
  }

  if (isLlmActive) {
    // Call the real LLM endpoint directly in the browser
    const streamConfig = agentData.streamConfig;
    const isStreamActive = streamConfig?.enabled !== false;
    const streamEnabled = isStreamActive;
    const responseFormat = agentData.responseFormat;
    const isStructured = Boolean(responseFormat?.enabled);
    const schemaJsonStr = responseFormat?.schemaJson?.trim() || "";
    const parsedSchemaFields: Array<{ name: string; type?: string; required?: boolean }> = [];
    if (isStructured && schemaJsonStr) {
      try {
        const parsedJson = JSON.parse(schemaJsonStr);
        if (parsedJson && typeof parsedJson === "object" && "properties" in parsedJson) {
          const properties = parsedJson.properties;
          if (properties && typeof properties === "object") {
            const reqs: string[] =
              "required" in parsedJson && Array.isArray(parsedJson.required) ? parsedJson.required : [];
            for (const [k, def] of Object.entries(properties)) {
              const propType =
                def && typeof def === "object" && "type" in def && typeof def.type === "string"
                  ? def.type
                  : "string";
              parsedSchemaFields.push({
                name: k,
                type: propType,
                required: reqs.includes(k),
              });
            }
          }
        }
      } catch {}
    }
    addLog("llm", `Calling LLM: ${effectiveProvider.toUpperCase()} / ${effectiveModel} (${messages.length} message(s))`);

    const MAX_TOOL_ITERATIONS = 8;
    const conversationMessages: ToolChatMessage[] = [...messages];
    const executedToolCalls: ExecutedToolCallRecord[] = [];
    const collectedBatches: BrowserLLMStreamBatch[] = [];
    let responseText = "";
    const interpolatedPrompt = interpolateBrowserPrompt(systemPrompt, state);

    for (let iter = 0; iter < MAX_TOOL_ITERATIONS; iter++) {
      const llmResult = await callBrowserLLM({
        provider: effectiveProvider,
        apiKey: effectiveApiKey,
        modelName: effectiveModel,
        systemPrompt: interpolatedPrompt,
        messages: conversationMessages,
        customUrl: resolvedLlm.customUrl,
        method: resolvedLlm.method,
        headersJson: resolvedLlm.headersJson,
        temperature: resolvedLlm.temperature,
        maxTokens: resolvedLlm.maxTokens,
        responseFormat,
        streamEnabled,
        tools: toolDefs.length > 0 ? toolDefs : undefined,
      });

      if (llmResult.streamBatches.length > 0) {
        collectedBatches.push(...llmResult.streamBatches);
      }

      if (llmResult.toolCalls && llmResult.toolCalls.length > 0) {
        conversationMessages.push({
          role: "assistant",
          content: llmResult.text || "",
          tool_calls: llmResult.toolCalls.map((tc) => ({
            id: tc.id,
            type: "function",
            function: {
              name: tc.name,
              arguments: tc.arguments,
            },
          })),
        });

        for (const tc of llmResult.toolCalls) {
          const record = await executeConnectedToolCall({
            toolCall: tc,
            toolDefs,
            state,
            cloneFn: clone,
            nodes,
            edges,
          });
          executedToolCalls.push(record);
          const resultStr =
            record.status === "error"
              ? JSON.stringify({ error: record.error })
              : typeof record.result === "string"
                ? record.result
                : JSON.stringify(record.result ?? null);
          const preview =
            resultStr.length > 120 ? `${resultStr.slice(0, 120)}...` : resultStr;
          addLog(
            "tool",
            `Tool "${record.name}"(${JSON.stringify(record.args)}) → ${
              record.status === "error" ? `ERROR: ${record.error}` : preview
            }`,
            record,
          );
          conversationMessages.push({
            role: "tool",
            tool_call_id: tc.id,
            name: record.name,
            content: resultStr,
          });
        }
        continue;
      }

      responseText = llmResult.text;
      break;
    }

    const streamBatches = collectedBatches;
    if (connectedTools.length > 0) {
      const usageSummary = annotateToolsUsage(connectedTools, executedToolCalls);
      outputDelta.tools = usageSummary.tools;
      outputDelta.toolCalls = executedToolCalls;
      addLog(
        "config",
        `Tool usage: ${usageSummary.usedTools.length} used (${
          usageSummary.usedTools.map((t) => `${t.name}×${t.callCount}`).join(", ") || "none"
        }) | ${usageSummary.unusedTools.length} unused (${
          usageSummary.unusedTools.map((t) => t.name).join(", ") || "none"
        })`,
        usageSummary,
      );
    }

    latestAssistantResponse = responseText;
    addLog("llm", `Received LLM response (${responseText.length} chars, ${streamBatches.length} streaming batch(es))`);

    const agentTokenCfg = agentData as typeof agentData & {
      trackTokenUsage?: boolean;
      langGraphTrackTokenUsage?: boolean;
    };
    const isTokenUsageActive =
      agentTokenCfg.trackTokenUsage !== false &&
      agentTokenCfg.langGraphTrackTokenUsage !== false;

    let tokenUsage: { prompt_tokens: number; completion_tokens: number; total_tokens: number } | undefined;

    if (isTokenUsageActive) {
      const allPromptText =
        (systemPrompt || "") +
        " " +
        messages
          .map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content)))
          .join(" ");
      const prompt_tokens = Math.max(1, Math.ceil(allPromptText.length / 4));
      const completion_tokens = Math.max(1, Math.ceil((responseText || "").length / 4));
      tokenUsage = {
        prompt_tokens,
        completion_tokens,
        total_tokens: prompt_tokens + completion_tokens,
      };
      outputDelta.usage = tokenUsage;
      outputDelta.tokenUsage = tokenUsage;
    }

    const aiMessageUsage =
      isTokenUsageActive && tokenUsage
        ? {
            input_tokens: tokenUsage.prompt_tokens,
            output_tokens: tokenUsage.completion_tokens,
            total_tokens: tokenUsage.total_tokens,
          }
        : undefined;

    if (responseFormat?.enabled) {
      let parsed: Record<string, unknown> | null = extractJsonFromText(responseText);
      if (!parsed) {
        const trimmedClean = responseText.trim().replace(/^["']|["']$/g, "");
        if (
          parsedSchemaFields.length === 1 &&
          parsedSchemaFields[0]?.name &&
          trimmedClean.length < 100 &&
          !trimmedClean.startsWith("{")
        ) {
          parsed = { [parsedSchemaFields[0].name]: trimmedClean };
        } else {
          parsed = { raw: responseText };
        }
      }
      latestStructuredResponse = parsed ?? undefined;
      state.structuredResponse = parsed;
      outputDelta.structuredResponse = parsed;
      const formattedContent = JSON.stringify(parsed, null, 2);
      const newMessages = [
        ...messages,
        {
          role: "assistant",
          content: formattedContent,
          ...(aiMessageUsage ? { usage_metadata: aiMessageUsage } : {}),
        },
      ];
      state.messages = newMessages;
      outputDelta.messages = newMessages;
      outputDelta.response = formattedContent;
      addLog("llm", `Structured Output Parsed: ${JSON.stringify(parsed)}`, { structuredResponse: parsed });
    } else {
      const newMessages = [
        ...messages,
        {
          role: "assistant",
          content: responseText,
          ...(aiMessageUsage ? { usage_metadata: aiMessageUsage } : {}),
        },
      ];
      state.messages = newMessages;
      outputDelta.messages = newMessages;
      outputDelta.response = responseText;
    }

    const effectiveStreamConfig = agentData.streamConfig
      ? {
          ...agentData.streamConfig,
          envelope: {
            ...agentData.streamConfig.envelope,
            includeUsage: isTokenUsageActive,
          },
        }
      : isTokenUsageActive
      ? {
          enabled: true,
          envelope: {
            includeUsage: true,
          },
        }
      : undefined;

    outputDelta.llmRequest = {
      provider: effectiveProvider,
      model: effectiveModel,
      stream: streamEnabled,
      systemPrompt: interpolateBrowserPrompt(systemPrompt, state),
      messageCount: messages.length,
      ...(isTokenUsageActive && tokenUsage ? { usage: tokenUsage } : {}),
    };

    if (streamBatches && streamBatches.length > 0) {
      const runId = `run_${threadId.slice(0, 8)}_${Math.random().toString(36).slice(2, 6)}`;
      const stripEmpty = effectiveStreamConfig?.envelope?.stripEmptyDeltas !== false;
      const filtered = streamBatches.filter((b) => (stripEmpty ? Boolean(b.delta) : true));
      const formattedBatches: StreamBatchItem[] = filtered.map((b, newIdx) => {
        const rawWithUsage =
          isTokenUsageActive && tokenUsage
            ? (b.raw && typeof b.raw === "object" ? { ...b.raw, usage: tokenUsage } : { usage: tokenUsage })
            : b.raw;
        const batchItem = { ...b, raw: rawWithUsage };
        return {
          ...batchItem,
          index: newIdx,
          formatted: formatStreamingBatch({
            batch: batchItem,
            nodeName,
            runId,
            streamConfig: effectiveStreamConfig,
          }),
        };
      });

      outputDelta.streamBatches = formattedBatches;
      outputDelta.streamBatchCount = formattedBatches.length;
      if (effectiveStreamConfig) {
        outputDelta.streamConfig = effectiveStreamConfig;
      }
    }
  } else {
    // If custom code was configured on this node, execute it
    if (agentData.customCode?.body?.trim()) {
      const { jsCode } = transpileTypeScriptForBrowser(agentData.customCode.body);
      const runner = new Function("state", "clone", jsCode);
      const res = await runner(state, clone);
      if (res && typeof res === "object") {
        Object.assign(outputDelta, res);
        Object.assign(state, res);
      }
    }
  }

  // Apply stateUpdates configured on agent
  const appliedStateUpdates = applyAgentStateUpdates({
    stateUpdates: agentData.stateUpdates,
    state,
    stateChannels,
    outputDelta,
    latestAssistantResponse,
    latestStructuredResponse,
    addLog,
  });

  if (appliedStateUpdates.length > 0) {
    outputDelta.stateUpdates = appliedStateUpdates;
  }

  return {
    outputDelta,
    latestAssistantResponse,
    latestStructuredResponse,
  };
}

