import type { BindingCheckSource, PipelineStepDraft } from "../../types";
import {
  collectSourcesFromConditionExpr,
  isBindingSourceConfigured,
  isWholeObjectBindingArg,
} from "../bindingsAndTree";
import {
  getDeclaredBodySchemaPaths,
  getEndpointSourceFieldError,
  hasHttpEndpointContract,
  matchesDeclaredPath,
  parseStepAccessorToSource,
} from "../endpointContract";
import {
  readValidationNodeData,
  type ValidationEndpointLike,
  type ValidationNodeLike,
  type ValidationStepLike,
} from "../types";

/**
 * Returns human-readable validation errors for a `langgraph_invoke` pipeline step
 * (missing agent node, missing/invalid `thread_id` mapping against endpoint contract,
 * missing/invalid message or state channel mappings, or unmapped required inputChannels).
 */
export function getLangGraphStepValidationIssues(
  step: ValidationStepLike,
  allNodes: ValidationNodeLike[] = [],
  endpoint?: ValidationEndpointLike,
): string[] {
  const s = step as PipelineStepDraft;
  if (s.enabled === false) return [];
  const issues: string[] = [];
  const seen = new Set<string>();
  const pushIssue = (msg: string) => {
    if (!seen.has(msg)) {
      seen.add(msg);
      issues.push(msg);
    }
  };

  if (!s.langGraphTargetNodeId) {
    pushIssue("Target LangGraph agent is not selected.");
    return issues;
  }
  const targetNode = allNodes.find((n) => n.id === s.langGraphTargetNodeId);
  if (!targetNode) {
    pushIssue("Target LangGraph agent node is missing or deleted.");
    return issues;
  }

  const checkAccessor = (
    label: string,
    accessor: string | undefined,
    allowWholeBody = false,
  ) => {
    const trimmed = accessor?.trim();
    if (!trimmed) return;
    const src = parseStepAccessorToSource(trimmed);
    if (!src) return;
    const err = getEndpointSourceFieldError(src, endpoint, { allowWholeBody });
    if (err) {
      pushIssue(`${label}: ${err}`);
    }
  };

  // Check runIf guard source errors if any
  if (s.runIf) {
    const guardSources: BindingCheckSource[] = [];
    collectSourcesFromConditionExpr(s.runIf, guardSources);
    for (const src of guardSources) {
      const err = getEndpointSourceFieldError(src, endpoint, {
        allowWholeBody: true,
      });
      if (err) pushIssue(err);
    }
  }

  // History mode: only requires target LangGraph node, valid threadId source, and optional pagination sources
  if (s.langGraphAction === "history") {
    const threadSrc = s.langGraphThreadIdSource?.trim();
    if (!threadSrc) {
      pushIssue("Session thread_id source is missing.");
    } else {
      checkAccessor("thread_id", threadSrc, false);
    }

    if (s.langGraphHistoryPaginationEnabled) {
      const limitSrc = s.langGraphHistoryLimitSource?.trim() || "query.limit";
      checkAccessor("limit", limitSrc, false);
      const beforeSrc =
        s.langGraphHistoryBeforeSource?.trim() || "query.before";
      checkAccessor("before", beforeSrc, false);
    }

    return issues;
  }

  // 1. Session Thread ID (Checkpointer Memory)
  const targetData = readValidationNodeData(targetNode);
  const rawMemoryConfig = targetData?.memoryConfig;
  const memoryConfig =
    rawMemoryConfig ?? { checkpointer: "memory", enabled: true };
  const hasMemory =
    !(rawMemoryConfig && rawMemoryConfig.enabled === false) &&
    Boolean(memoryConfig.checkpointer);
  const hasExplicitMemory = Boolean(
    rawMemoryConfig &&
      rawMemoryConfig.enabled !== false &&
      rawMemoryConfig.checkpointer,
  );
  const threadSrc = s.langGraphThreadIdSource?.trim();

  if (hasMemory) {
    if (!threadSrc) {
      if (hasHttpEndpointContract(endpoint) || hasExplicitMemory) {
        pushIssue("Session thread_id source is not configured.");
      }
    } else if (endpoint) {
      checkAccessor("thread_id", threadSrc, false);
    }
  } else if (threadSrc && endpoint) {
    checkAccessor("thread_id", threadSrc, false);
  }

  const inputBindings = s.inputBindings || [];
  const stateMapping = s.langGraphStateMapping || {};

  // 2. Conversation / Messages Channel Mapping
  if (s.langGraphMessagesConfig) {
    const msgCfg = s.langGraphMessagesConfig;
    if (msgCfg.mode === "bulk") {
      if (!msgCfg.bulkMessagesSource?.trim()) {
        pushIssue("Messages array source is not configured.");
      } else {
        checkAccessor("messages", msgCfg.bulkMessagesSource, true);
      }
    } else {
      if (!msgCfg.userMessageSource?.trim()) {
        pushIssue("User Message source is not configured.");
      } else {
        checkAccessor("User Message", msgCfg.userMessageSource, false);
      }
    }
    if (msgCfg.systemMessageSource?.trim()) {
      checkAccessor("System Prompt", msgCfg.systemMessageSource, false);
    }
    if (msgCfg.aiMessageSource?.trim()) {
      checkAccessor("AI Message", msgCfg.aiMessageSource, false);
    }
  } else if (
    hasHttpEndpointContract(endpoint) &&
    Object.keys(stateMapping).length === 0 &&
    inputBindings.length === 0
  ) {
    // When nothing is explicitly mapped, runtime falls back to body.messages ?? body.message
    const declaredBody = getDeclaredBodySchemaPaths(endpoint);
    const hasMessageField =
      matchesDeclaredPath("message", declaredBody) && declaredBody.length > 0;
    const hasMessagesField =
      matchesDeclaredPath("messages", declaredBody) && declaredBody.length > 0;
    if (!hasMessageField && !hasMessagesField) {
      pushIssue(
        declaredBody.length === 0
          ? 'User Message: Request Body has no declared fields; "message" does not exist.'
          : 'User Message: Field "message" is not declared in Request Body.',
      );
    }
  }

  // 3. Explicit inputBindings
  const validatedBindingKeys = new Set<string>();
  for (const b of inputBindings) {
    const argName = b.argName?.trim();
    if (!argName) continue;
    validatedBindingKeys.add(argName);
    if (!isBindingSourceConfigured(b)) {
      pushIssue(`Missing source mapping for "${argName}".`);
      continue;
    }
    if (endpoint && b.source) {
      const err = getEndpointSourceFieldError(b.source, endpoint, {
        allowWholeBody: isWholeObjectBindingArg(argName),
      });
      if (err) {
        pushIssue(`${argName}: ${err}`);
      }
    }
  }

  // 4. langGraphStateMapping entries
  for (const [key, rawAccessor] of Object.entries(stateMapping)) {
    if (key === "thread_id" || key === "threadId") continue;
    if (
      s.langGraphMessagesConfig &&
      (key === "messages" || key === "message")
    ) {
      continue;
    }
    if (validatedBindingKeys.has(key)) continue;
    if (!rawAccessor?.trim()) {
      pushIssue(`Missing source mapping for "${key}".`);
      continue;
    }
    checkAccessor(key, rawAccessor, true);
  }

  // 5. Required inputChannels declared by target agent
  const hasMessagesConfigured = Boolean(
    (s.langGraphMessagesConfig?.mode === "bulk"
      ? s.langGraphMessagesConfig.bulkMessagesSource?.trim()
      : s.langGraphMessagesConfig?.userMessageSource?.trim()) ||
      (stateMapping["messages"] !== undefined &&
        stateMapping["messages"] !== "") ||
      (stateMapping["message"] !== undefined &&
        stateMapping["message"] !== "") ||
      inputBindings.some(
        (b) =>
          (b.argName === "messages" || b.argName === "message") &&
          isBindingSourceConfigured(b),
      ),
  );

  const isChannelMapped = (req: { key?: string; stateChannelKey?: string }) => {
    const key = req.key || "";
    const stateKey = req.stateChannelKey;
    const lowerKey = key.toLowerCase();

    const isMessagesChannel =
      lowerKey === "messages" ||
      lowerKey === "message" ||
      (stateKey !== undefined &&
        stateKey
          .split(",")
          .map((item) => item.trim().toLowerCase())
          .includes("messages"));

    if (isMessagesChannel && hasMessagesConfigured) {
      return true;
    }

    const keysToCheck = [key];
    if (stateKey) {
      for (const sk of stateKey.split(",")) {
        const trimmed = sk.trim();
        if (trimmed && !keysToCheck.includes(trimmed)) {
          keysToCheck.push(trimmed);
        }
      }
    }

    return keysToCheck.some((k) => {
      const hasInMapping =
        k in stateMapping &&
        stateMapping[k] !== undefined &&
        stateMapping[k] !== "";
      const hasInBindings = inputBindings.some(
        (b) => b.argName === k && isBindingSourceConfigured(b),
      );
      return hasInMapping || hasInBindings;
    });
  };

  const inputChannels = targetData?.inputChannels;
  if (Array.isArray(inputChannels) && inputChannels.length > 0) {
    const requiredChannels = inputChannels.filter(
      (c: { required?: boolean; key?: string }) => c.required && c.key,
    );
    for (const req of requiredChannels) {
      if (req.key === "thread_id" || req.key === "threadId") continue;
      if (!isChannelMapped(req)) {
        pushIssue(`Missing required input channel "${req.key}" mapping.`);
      }
    }
  }

  return issues;
}

export function isLangGraphStepUnconfigured(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
  endpoint?: ValidationEndpointLike,
): boolean {
  return getLangGraphStepValidationIssues(step, allNodes, endpoint).length > 0;
}
