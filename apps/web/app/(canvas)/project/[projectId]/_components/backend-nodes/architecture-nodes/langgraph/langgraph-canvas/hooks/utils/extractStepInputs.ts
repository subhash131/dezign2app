import type {
  BackendNode,
  Endpoint,
  EventWithNode,
  LangGraphInputChannel,
  Parameter,
  PipelineStep,
  StartNodeConnectedCaller,
  StartNodeSuggestedParam,
  WebSocketListenerItem,
} from "@workspace/canvas";

export interface ExtractedStepInputsResult {
  suggestedParams: StartNodeSuggestedParam[];
  connectedCallers: StartNodeConnectedCaller[];
}

export interface StepInputEdgeLike {
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

function isLangGraphStepType(type: string): boolean {
  return (
    type === "langgraph_invoke" ||
    type === "langgraph_agent" ||
    type === "langgraph"
  );
}

function stepTargetsLangGraphNode(
  step: PipelineStep,
  nodeId: string,
  nodeLabel?: string,
): boolean {
  if (!isLangGraphStepType(String(step.type))) return false;
  if (step.enabled === false) return false;
  if (step.langGraphAction === "history") return false;
  return (
    step.langGraphTargetNodeId === nodeId ||
    (!step.langGraphTargetNodeId &&
      Boolean(nodeLabel) &&
      step.name?.trim().toLowerCase() === nodeLabel?.trim().toLowerCase())
  );
}

export function collectMatchingLangGraphSteps(
  steps: PipelineStep[] | undefined,
  nodeId: string,
  nodeLabel?: string,
): PipelineStep[] {
  if (!steps || steps.length === 0) return [];
  const matches: PipelineStep[] = [];

  const visit = (list?: PipelineStep[]) => {
    if (!list || list.length === 0) return;
    for (const step of list) {
      if (stepTargetsLangGraphNode(step, nodeId, nodeLabel)) {
        matches.push(step);
      }
      visit(step.thenSteps);
      visit(step.elseSteps);
      visit(step.trySteps);
      visit(step.catchSteps);
      visit(step.cacheMissSteps);
      visit(step.loopBody);
      visit(step.switchDefault);
      if (step.switchCases) {
        for (const sc of step.switchCases) visit(sc.steps);
      }
      if (step.parallelBranches) {
        for (const br of step.parallelBranches) visit(br.steps);
      }
    }
  };

  visit(steps);
  return matches;
}

function mapParamTypeToInputType(
  rawType?: string,
): LangGraphInputChannel["type"] {
  if (rawType === "number") return "number";
  if (rawType === "boolean") return "boolean";
  if (rawType === "object") return "object";
  if (rawType === "array") return "array";
  return "string";
}

function parseAccessorDetails(rawAccessor: string): {
  accessor: string;
  leafKey: string;
  isInline: boolean;
} {
  const trimmed = rawAccessor.trim();
  if (!trimmed) {
    return { accessor: "", leafKey: "", isInline: false };
  }

  const headerMatch = trimmed.match(/^(?:req\.)?headers\[['"]([^'"]+)['"]\]$/);
  if (headerMatch?.[1]) {
    return {
      accessor: `headers.${headerMatch[1]}`,
      leafKey: headerMatch[1],
      isInline: false,
    };
  }

  if (
    trimmed.startsWith("inline:") ||
    trimmed.startsWith('"') ||
    trimmed.startsWith("'") ||
    trimmed.startsWith("`")
  ) {
    return {
      accessor: trimmed,
      leafKey: "",
      isInline: true,
    };
  }

  const prefixes = [
    "body.",
    "params.",
    "query.",
    "headers.",
    "event.",
    "auth.",
    "env.",
    "process.env.",
  ];
  for (const prefix of prefixes) {
    if (trimmed.startsWith(prefix)) {
      return {
        accessor: trimmed,
        leafKey: trimmed.slice(prefix.length),
        isInline: false,
      };
    }
  }

  if (trimmed.includes(".")) {
    const parts = trimmed.split(".");
    const leaf = parts[parts.length - 1] || trimmed;
    return {
      accessor: trimmed,
      leafKey: leaf,
      isInline: false,
    };
  }

  return {
    accessor: trimmed,
    leafKey: trimmed,
    isInline: false,
  };
}

function buildSourceAccessorFromBinding(
  b: NonNullable<PipelineStep["inputBindings"]>[number],
): { accessor: string; leafKey: string; isInline: boolean } {
  const src = b.source;
  if (!src) {
    return { accessor: b.argName, leafKey: b.argName, isInline: false };
  }
  switch (src.kind) {
    case "req_body":
      return src.field
        ? { accessor: `body.${src.field}`, leafKey: src.field, isInline: false }
        : { accessor: "body", leafKey: b.argName, isInline: false };
    case "req_params":
      return src.field
        ? { accessor: `params.${src.field}`, leafKey: src.field, isInline: false }
        : { accessor: "params", leafKey: b.argName, isInline: false };
    case "req_query":
      return src.field
        ? { accessor: `query.${src.field}`, leafKey: src.field, isInline: false }
        : { accessor: "query", leafKey: b.argName, isInline: false };
    case "req_headers":
    case "event_headers":
      return src.field
        ? { accessor: `headers.${src.field}`, leafKey: src.field, isInline: false }
        : { accessor: "headers", leafKey: b.argName, isInline: false };
    case "auth":
      return src.field
        ? { accessor: `auth.${src.field}`, leafKey: src.field, isInline: false }
        : { accessor: "auth", leafKey: b.argName, isInline: false };
    case "env":
      return src.field
        ? { accessor: `env.${src.field}`, leafKey: src.field, isInline: false }
        : { accessor: "env", leafKey: b.argName, isInline: false };
    case "ws_event_meta":
      return src.field
        ? { accessor: `ws.${src.field}`, leafKey: src.field, isInline: false }
        : { accessor: "ws", leafKey: b.argName, isInline: false };
    case "step_output":
      return src.field
        ? {
            accessor: `${src.stepId}.${src.field}`,
            leafKey: src.field,
            isInline: false,
          }
        : {
            accessor: src.stepId || b.argName,
            leafKey: b.argName,
            isInline: false,
          };
    case "inline":
      return {
        accessor:
          src.value !== undefined && src.value !== ""
            ? `inline:${String(src.value)}`
            : "inline:",
        leafKey: b.argName,
        isInline: true,
      };
    default:
      return { accessor: b.argName, leafKey: b.argName, isInline: false };
  }
}

export function extractConfiguredStepInputs(params: {
  nodeId: string;
  nodeLabel?: string;
  allEdges: StepInputEdgeLike[];
  allEndpoints: Array<Endpoint & { nodeId?: string }>;
  allEvents?: EventWithNode[];
  allNodes?: BackendNode[];
}): ExtractedStepInputsResult {
  const {
    nodeId,
    nodeLabel,
    allEdges,
    allEndpoints,
    allEvents = [],
    allNodes = [],
  } = params;

  const suggested: StartNodeSuggestedParam[] = [];
  const connectedCallers: StartNodeConnectedCaller[] = [];
  const seenCallerIds = new Set<string>();

  // Track by sourceAccessor so identical sources (e.g. body.message -> messages,message) merge targets,
  // while distinct sources with identical leaf names (e.g. auth.id vs params.id) remain separate keys.
  const byAccessor = new Map<string, StartNodeSuggestedParam>();
  const usedKeys = new Set<string>();

  const nodeLabelMap = new Map<string, string>();
  for (const n of allNodes) {
    if (n?.id) {
      nodeLabelMap.set(n.id, n.data?.label || n.id);
    }
  }

  const registerParam = (candidate: {
    preferredKey: string;
    fallbackKey: string;
    type: LangGraphInputChannel["type"];
    targetStateChannel?: string;
    sourceAccessor?: string;
    callerId?: string;
    callerLabel?: string;
    description?: string;
    required?: boolean;
    transitionHint?: LangGraphInputChannel["transition"];
    messageRole?: "human" | "system" | "ai" | "bulk";
  }) => {
    const cleanTarget = candidate.targetStateChannel?.trim();
    const accessorKey =
      candidate.sourceAccessor?.trim() || `key:${candidate.preferredKey}`;

    const existingByAccessor = byAccessor.get(accessorKey);
    if (existingByAccessor) {
      if (cleanTarget) {
        const currentTargets = existingByAccessor.targetStateChannel
          ? existingByAccessor.targetStateChannel.split(",").map((s) => s.trim())
          : [];
        if (!currentTargets.includes(cleanTarget)) {
          currentTargets.push(cleanTarget);
          existingByAccessor.targetStateChannel = currentTargets.join(",");
        }
      }
      if (candidate.callerId) {
        const currentCallers = existingByAccessor.callerIds || [];
        if (!currentCallers.includes(candidate.callerId)) {
          existingByAccessor.callerIds = [...currentCallers, candidate.callerId];
        }
      }
      if (!existingByAccessor.transitionHint && candidate.transitionHint) {
        existingByAccessor.transitionHint = candidate.transitionHint;
      }
      if (!existingByAccessor.messageRole && candidate.messageRole) {
        existingByAccessor.messageRole = candidate.messageRole;
      }
      if (!existingByAccessor.callerLabel && candidate.callerLabel) {
        existingByAccessor.callerLabel = candidate.callerLabel;
      }
      return;
    }

    let finalKey = candidate.preferredKey.trim() || candidate.fallbackKey.trim();
    if (!finalKey) return;
    if (usedKeys.has(finalKey)) {
      const alt = candidate.fallbackKey.trim();
      if (alt && !usedKeys.has(alt)) {
        finalKey = alt;
      } else {
        let suffix = 2;
        while (usedKeys.has(`${finalKey}_${suffix}`)) suffix++;
        finalKey = `${finalKey}_${suffix}`;
      }
    }

    usedKeys.add(finalKey);
    const entry: StartNodeSuggestedParam = {
      key: finalKey,
      type: candidate.type,
      ...(candidate.description ? { description: candidate.description } : {}),
      required: candidate.required ?? true,
      ...(cleanTarget ? { targetStateChannel: cleanTarget } : {}),
      ...(candidate.sourceAccessor
        ? { sourceAccessor: candidate.sourceAccessor }
        : {}),
      ...(candidate.callerId
        ? { callerId: candidate.callerId, callerIds: [candidate.callerId] }
        : {}),
      ...(candidate.callerLabel ? { callerLabel: candidate.callerLabel } : {}),
      ...(candidate.transitionHint
        ? { transitionHint: candidate.transitionHint }
        : {}),
      ...(candidate.messageRole
        ? { messageRole: candidate.messageRole }
        : {}),
    };
    byAccessor.set(accessorKey, entry);
    suggested.push(entry);
  };

  const extractFromSteps = (
    lgSteps: PipelineStep[],
    callerId: string,
    callerLabel: string,
    resolveType: (name: string) => LangGraphInputChannel["type"],
  ) => {
    for (const step of lgSteps) {
      const hasMessagesCfg = Boolean(step.langGraphMessagesConfig);
      const msgCfg = step.langGraphMessagesConfig;

      // 1. Messages Channel Mapping (Single Turn or Bulk History)
      if (msgCfg) {
        if (msgCfg.mode === "bulk") {
          const rawBulk =
            msgCfg.bulkMessagesSource?.trim() ||
            step.langGraphStateMapping?.messages ||
            "body.messages";
          const parsed = parseAccessorDetails(rawBulk);
          const key = parsed.leafKey || "messages";
          registerParam({
            preferredKey: key,
            fallbackKey: "messages",
            type: "messages",
            targetStateChannel: "messages",
            sourceAccessor: parsed.accessor || "body.messages",
            callerId,
            callerLabel,
            description: `Bulk messages array · ${callerLabel}`,
            required: true,
            transitionHint: "direct",
            messageRole: "bulk",
          });
        } else {
          const rawUser =
            msgCfg.userMessageSource?.trim() ||
            step.langGraphStateMapping?.messages ||
            "body.message";
          const parsed = parseAccessorDetails(rawUser);
          const key = parsed.leafKey || "message";
          registerParam({
            preferredKey: key,
            fallbackKey: "message",
            type: resolveType(key),
            targetStateChannel: "messages",
            sourceAccessor: parsed.accessor || "body.message",
            callerId,
            callerLabel,
            description: `User Message (HumanMessage) · ${callerLabel}`,
            required: true,
            transitionHint: "as_human_message",
            messageRole: "human",
          });
        }

        if (msgCfg.systemMessageSource?.trim()) {
          const parsed = parseAccessorDetails(msgCfg.systemMessageSource);
          const key = parsed.leafKey || "systemPrompt";
          registerParam({
            preferredKey: key,
            fallbackKey: "systemPrompt",
            type: resolveType(key),
            targetStateChannel: "messages",
            sourceAccessor: parsed.accessor,
            callerId,
            callerLabel,
            description: `System Prompt (SystemMessage) · ${callerLabel}`,
            required: false,
            transitionHint: "direct",
            messageRole: "system",
          });
        }

        if (msgCfg.aiMessageSource?.trim()) {
          const parsed = parseAccessorDetails(msgCfg.aiMessageSource);
          const key = parsed.leafKey || "aiMessage";
          registerParam({
            preferredKey: key,
            fallbackKey: "aiMessage",
            type: resolveType(key),
            targetStateChannel: "messages",
            sourceAccessor: parsed.accessor,
            callerId,
            callerLabel,
            description: `AI Message (AIMessage) · ${callerLabel}`,
            required: false,
            transitionHint: "direct",
            messageRole: "ai",
          });
        }
      }

      // 2. Structured inputBindings
      const boundArgNames = new Set<string>();
      for (const b of step.inputBindings || []) {
        if (!b.argName) continue;
        boundArgNames.add(b.argName);

        const isThreadArg =
          b.argName === "thread_id" || b.argName === "threadId";
        if (isThreadArg) continue;
        if (
          hasMessagesCfg &&
          (b.argName === "messages" || b.argName === "message")
        ) {
          continue;
        }

        const built = buildSourceAccessorFromBinding(b);
        const preferredKey = built.leafKey || b.argName;
        const resolvedType =
          b.argName === "messages"
            ? built.leafKey === "messages"
              ? "messages"
              : resolveType(preferredKey)
            : resolveType(preferredKey);

        registerParam({
          preferredKey,
          fallbackKey: b.argName,
          type: resolvedType,
          targetStateChannel: b.argName,
          sourceAccessor: built.accessor,
          callerId,
          callerLabel,
          description: `Mapped to ${b.argName} · ${callerLabel}`,
          required: true,
          ...(b.argName === "messages" && resolvedType === "string"
            ? { transitionHint: "as_human_message" as const }
            : {}),
        });
      }

      // 3. Legacy / direct langGraphStateMapping entries not already covered by inputBindings
      if (step.langGraphStateMapping) {
        for (const [stKey, rawAccessor] of Object.entries(
          step.langGraphStateMapping,
        )) {
          if (!rawAccessor?.trim()) continue;
          if (stKey === "thread_id" || stKey === "threadId") continue;
          if (hasMessagesCfg && (stKey === "messages" || stKey === "message")) {
            continue;
          }
          if (boundArgNames.has(stKey)) continue;

          const parsed = parseAccessorDetails(rawAccessor);
          const preferredKey = parsed.leafKey || stKey;
          const resolvedType =
            stKey === "messages" && preferredKey === "messages"
              ? "messages"
              : resolveType(preferredKey);

          registerParam({
            preferredKey,
            fallbackKey: stKey,
            type: resolvedType,
            targetStateChannel: stKey,
            sourceAccessor: parsed.accessor,
            callerId,
            callerLabel,
            description: `Mapped to ${stKey} · ${callerLabel}`,
            required: true,
            ...(stKey === "messages" && resolvedType === "string"
              ? { transitionHint: "as_human_message" as const }
              : {}),
          });
        }
      }
    }
  };

  // ── A. Collect connected / invoking Endpoints ──
  const edgeConnectedEpIds = new Set<string>();
  const edgeConnectedEvIds = new Set<string>();
  const edgeConnectedWsListenerIds = new Set<string>();

  for (const edge of allEdges) {
    if (edge.source !== nodeId && edge.target !== nodeId) continue;
    const handles = [edge.sourceHandle, edge.targetHandle].filter(
      Boolean,
    ) as string[];
    for (const h of handles) {
      const epMatch = h.match(
        /^(?:routeEndpoints|endpoints|endpoint)(?:-left)?-(?:in|out)-(.+)$/,
      );
      if (epMatch?.[1]) {
        edgeConnectedEpIds.add(epMatch[1]);
        continue;
      }
      const evMatch = h.match(/^consumedEvents-(?:in|out)-(.+)$/);
      if (evMatch?.[1]) {
        edgeConnectedEvIds.add(evMatch[1]);
        continue;
      }
      const wsMatch = h.match(/^ws-(?:client-)?listen-(?:in|out)-(.+)$/);
      if (wsMatch?.[1]) {
        edgeConnectedWsListenerIds.add(wsMatch[1]);
        continue;
      }
      const fallbackEp = allEndpoints.find((e) => h.includes(e.id));
      if (fallbackEp) edgeConnectedEpIds.add(fallbackEp.id);
    }
  }

  for (const ep of allEndpoints) {
    const lgSteps = collectMatchingLangGraphSteps(
      ep.pipelineSteps,
      nodeId,
      nodeLabel,
    );
    const hasHistoryOnly =
      lgSteps.length === 0 &&
      (ep.pipelineSteps || []).some(
        (s) =>
          isLangGraphStepType(String(s.type)) &&
          s.langGraphTargetNodeId === nodeId &&
          s.langGraphAction === "history",
      );
    const isConnected = edgeConnectedEpIds.has(ep.id) && !hasHistoryOnly;

    if (lgSteps.length === 0 && !isConnected) continue;

    if (!seenCallerIds.has(`ep:${ep.id}`)) {
      seenCallerIds.add(`ep:${ep.id}`);
      const firstStep = lgSteps[0];
      connectedCallers.push({
        id: ep.id,
        kind: "endpoint",
        label: ep.name || ep.id,
        method: ep.type || "POST",
        sourceNodeLabel: ep.nodeId ? nodeLabelMap.get(ep.nodeId) : undefined,
        threadIdSource: firstStep?.langGraphThreadIdSource,
        messagesMode: firstStep?.langGraphMessagesConfig?.mode,
      });
    }

    const resolveEpType = (name: string): LangGraphInputChannel["type"] => {
      const bf = ep.requestBody?.fields?.find(
        (f: Parameter) => f.name === name || f.key === name,
      );
      if (bf?.type) return mapParamTypeToInputType(bf.type);
      const pf = [
        ...(ep.params || []),
        ...(ep.queryParams || []),
        ...(ep.pathParams || []),
        ...(ep.headers || []),
      ].find((p: Parameter) => p.name === name || p.key === name);
      return mapParamTypeToInputType(pf?.type);
    };

    const callerLabel = `${ep.type || "POST"} ${ep.name || ep.id}`;
    extractFromSteps(lgSteps, ep.id, callerLabel, resolveEpType);
  }

  // ── B. Collect connected / invoking Consumed Events ──
  for (const ev of allEvents) {
    const lgSteps = collectMatchingLangGraphSteps(
      ev.pipelineSteps,
      nodeId,
      nodeLabel,
    );
    const isConnected = edgeConnectedEvIds.has(ev.id);
    if (lgSteps.length === 0 && !isConnected) continue;

    if (!seenCallerIds.has(`ev:${ev.id}`)) {
      seenCallerIds.add(`ev:${ev.id}`);
      const firstStep = lgSteps[0];
      connectedCallers.push({
        id: ev.id,
        kind: "event",
        label: ev.name || ev.id,
        method: "EVENT",
        sourceNodeLabel: ev.nodeId ? nodeLabelMap.get(ev.nodeId) : undefined,
        threadIdSource: firstStep?.langGraphThreadIdSource,
        messagesMode: firstStep?.langGraphMessagesConfig?.mode,
      });
    }

    const evParams: Parameter[] = ev.payloadSchema?.fields || [];
    const resolveEvType = (name: string): LangGraphInputChannel["type"] => {
      const found = evParams.find((p) => p.name === name || p.key === name);
      return mapParamTypeToInputType(found?.type);
    };

    const callerLabel = `EVENT ${ev.name || ev.id}`;
    extractFromSteps(lgSteps, ev.id, callerLabel, resolveEvType);
  }

  // ── C. Collect WebSocket Node Listeners invoking this LangGraph agent ──
  for (const wsNode of allNodes) {
    if (wsNode.type !== "websocket") continue;
    const listeners: WebSocketListenerItem[] = [
      ...(Array.isArray(wsNode.data?.listeners) ? wsNode.data.listeners : []),
      ...(Array.isArray(wsNode.data?.clientListeners)
        ? wsNode.data.clientListeners
        : []),
    ];
    for (const listener of listeners) {
      const lgSteps = collectMatchingLangGraphSteps(
        listener.pipelineSteps,
        nodeId,
        nodeLabel,
      );
      const isConnected = edgeConnectedWsListenerIds.has(listener.id);
      if (lgSteps.length === 0 && !isConnected) continue;

      if (!seenCallerIds.has(`ws:${listener.id}`)) {
        seenCallerIds.add(`ws:${listener.id}`);
        const firstStep = lgSteps[0];
        connectedCallers.push({
          id: listener.id,
          kind: "websocket",
          label: listener.eventName || listener.id,
          method: "WS",
          sourceNodeLabel: wsNode.data?.label || wsNode.id,
          threadIdSource: firstStep?.langGraphThreadIdSource,
          messagesMode: firstStep?.langGraphMessagesConfig?.mode,
        });
      }

      const wsFields: Parameter[] = listener.payloadSchema?.fields || [];
      const resolveWsType = (name: string): LangGraphInputChannel["type"] => {
        const found = wsFields.find((f) => f.name === name || f.key === name);
        return mapParamTypeToInputType(found?.type);
      };

      const callerLabel = `WS ${listener.eventName || listener.id}`;
      extractFromSteps(lgSteps, listener.id, callerLabel, resolveWsType);
    }
  }

  return { suggestedParams: suggested, connectedCallers };
}
