import type { FrontendActionStepDraft, FrontendFieldSource } from "./action-flow/types";
import type { ActionStepItem } from "./TargetEndpointSection";

export interface SsrBlocker {
  stepId?: string;
  stepType: string;
  label: string;
  reason: string;
}

const CLIENT_ONLY_STEP_DETAILS: Record<string, { label: string; reason: string }> = {
  state_mutation: {
    label: "Mutate State",
    reason: "mutates React state or Zustand stores in the browser",
  },
  hook_call: {
    label: "Call Hook",
    reason: "invokes a React hook setter, dispatch, or custom hook",
  },
  define_hook: {
    label: "Define Hook",
    reason: "declares a client React hook",
  },
  browser_storage: {
    label: "Browser Storage",
    reason: "accesses browser localStorage or sessionStorage",
  },
  websocket_emit: {
    label: "WebSocket Emit",
    reason: "emits over a client WebSocket connection",
  },
  webrtc_emit: {
    label: "WebRTC Emit",
    reason: "emits over a browser WebRTC peer connection",
  },
  storage_put: {
    label: "Storage Upload",
    reason: "uploads files from the browser",
  },
  navigation: {
    label: "Navigate",
    reason: "triggers client-side router or window history navigation",
  },
  update_query_params: {
    label: "Query Params",
    reason: "updates URL query parameters in the browser",
  },
  notification: {
    label: "Toast / Alert",
    reason: "displays a browser toast or alert notification",
  },
  reset_form: {
    label: "Reset Form",
    reason: "resets client form state",
  },
  auth: {
    label: "Auth",
    reason: "calls the client-side Better Auth SDK",
  },
  custom_code: {
    label: "Custom Code",
    reason: "executes client-side JavaScript/TypeScript",
  },
};

function getClientOnlySourceReason(source?: FrontendFieldSource): string | null {
  if (!source) return null;
  switch (source.kind) {
    case "local_storage":
      return "reads from browser localStorage";
    case "session_storage":
      return "reads from browser sessionStorage";
    case "auth_token":
      if (source.tokenType === "local_storage") {
        return "reads auth token from browser localStorage";
      }
      return null;
    case "user_input":
      return "reads browser form input";
    case "realtime_payload":
      return "reads a client realtime stream payload";
    case "event_target":
      return "reads browser DOM event target";
    case "state_var":
      if (source.stateKey?.trim()) {
        return "reads client state or Zustand store";
      }
      return null;
    default:
      return null;
  }
}

function collectSourcesFromStep(step: FrontendActionStepDraft): Array<FrontendFieldSource | undefined> {
  const sources: Array<FrontendFieldSource | undefined> = [];
  if (Array.isArray(step.requestBindings)) {
    for (const b of step.requestBindings) {
      sources.push(b?.source);
    }
  }
  if (Array.isArray(step.transformBindings)) {
    for (const b of step.transformBindings) {
      sources.push(b?.source);
    }
  }
  if (step.variableSource) sources.push(step.variableSource);
  if (step.returnValueSource) sources.push(step.returnValueSource);
  if (step.loopSource) sources.push(step.loopSource);
  return sources;
}

function collectStepBlockers(
  steps: readonly FrontendActionStepDraft[],
  blockers: SsrBlocker[],
  seenKeys: Set<string>,
): void {
  const pushUnique = (blocker: SsrBlocker) => {
    const key = `${blocker.stepType}:${blocker.reason}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    blockers.push(blocker);
  };

  for (const step of steps) {
    if (!step) continue;

    const directMeta = CLIENT_ONLY_STEP_DETAILS[step.type];
    if (directMeta) {
      pushUnique({
        stepId: step.id,
        stepType: step.type,
        label: directMeta.label,
        reason: directMeta.reason,
      });
    } else {
      for (const src of collectSourcesFromStep(step)) {
        const srcReason = getClientOnlySourceReason(src);
        if (srcReason) {
          const stepLabel =
            step.type === "api_call"
              ? "Request"
              : step.type === "transform"
                ? "Transformer"
                : step.type === "variable"
                  ? "Variable"
                  : step.type === "loop"
                    ? "Loop"
                    : step.type === "early_return"
                      ? "Early Return"
                      : step.name || step.type;
          pushUnique({
            stepId: step.id,
            stepType: step.type,
            label: stepLabel,
            reason: srcReason,
          });
        }
      }
    }

    if (Array.isArray(step.thenSteps) && step.thenSteps.length > 0) {
      collectStepBlockers(step.thenSteps, blockers, seenKeys);
    }
    if (Array.isArray(step.elseSteps) && step.elseSteps.length > 0) {
      collectStepBlockers(step.elseSteps, blockers, seenKeys);
    }
    if (Array.isArray(step.loopSteps) && step.loopSteps.length > 0) {
      collectStepBlockers(step.loopSteps, blockers, seenKeys);
    }
    if (Array.isArray(step.trySteps) && step.trySteps.length > 0) {
      collectStepBlockers(step.trySteps, blockers, seenKeys);
    }
    if (Array.isArray(step.catchSteps) && step.catchSteps.length > 0) {
      collectStepBlockers(step.catchSteps, blockers, seenKeys);
    }
    if (Array.isArray(step.parallelBranches)) {
      for (const branch of step.parallelBranches) {
        if (Array.isArray(branch?.steps) && branch.steps.length > 0) {
          collectStepBlockers(branch.steps, blockers, seenKeys);
        }
      }
    }
    if (Array.isArray(step.onExecutingSteps) && step.onExecutingSteps.length > 0) {
      collectStepBlockers(step.onExecutingSteps, blockers, seenKeys);
    }
    if (Array.isArray(step.onSuccessSteps) && step.onSuccessSteps.length > 0) {
      collectStepBlockers(step.onSuccessSteps, blockers, seenKeys);
    }
    if (Array.isArray(step.onErrorSteps) && step.onErrorSteps.length > 0) {
      collectStepBlockers(step.onErrorSteps, blockers, seenKeys);
    }
  }
}

/**
 * Inspects an action's configured pipeline steps and canvas edges to determine
 * whether any step requires browser/client execution and therefore blocks SSR.
 */
export function getClientOnlySsrBlockers(
  actionSteps?: readonly FrontendActionStepDraft[],
  canvasSteps?: readonly ActionStepItem[],
): SsrBlocker[] {
  const blockers: SsrBlocker[] = [];
  const seenKeys = new Set<string>();
  const representedEdgeIds = new Set<string>();

  if (Array.isArray(actionSteps) && actionSteps.length > 0) {
    for (const s of actionSteps) {
      if (s?.edgeId) representedEdgeIds.add(s.edgeId);
      if (s?.id) representedEdgeIds.add(s.id);
    }
    collectStepBlockers(actionSteps, blockers, seenKeys);
  }

  if (Array.isArray(canvasSteps) && canvasSteps.length > 0) {
    for (const cStep of canvasSteps) {
      if (!cStep || representedEdgeIds.has(cStep.edgeId)) continue;
      let inferredType: string | undefined;
      if (cStep.isStorageRef) {
        inferredType = "storage_put";
      } else if (cStep.targetNode?.type === "websocket") {
        inferredType = "websocket_emit";
      } else if (cStep.targetNode?.type === "webrtc") {
        inferredType = "webrtc_emit";
      } else if (cStep.targetNode?.type === "state_store") {
        inferredType = "state_mutation";
      } else if (cStep.targetNode?.type === "browser_storage") {
        inferredType = "browser_storage";
      }
      if (inferredType) {
        const meta = CLIENT_ONLY_STEP_DETAILS[inferredType];
        if (meta) {
          const key = `${inferredType}:${meta.reason}`;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            blockers.push({
              stepId: cStep.edgeId,
              stepType: inferredType,
              label: meta.label,
              reason: meta.reason,
            });
          }
        }
      }
    }
  }

  return blockers;
}

/**
 * Formats a concise human-readable reason explaining why SSR cannot be used.
 */
export function formatSsrDisabledReason(blockers: readonly SsrBlocker[]): string {
  if (blockers.length === 0) return "";
  const summary = blockers
    .slice(0, 3)
    .map((b) => `${b.label} (${b.reason})`)
    .join(", ");
  const suffix = blockers.length > 3 ? `, and ${blockers.length - 3} more` : "";
  return `Requires browser execution because pipeline uses ${summary}${suffix}.`;
}
