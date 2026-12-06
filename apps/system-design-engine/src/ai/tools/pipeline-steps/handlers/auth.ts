import type {
  NodeLike,
  ParamFieldLike,
  PipelineStepLike,
  StepInputBindingLike,
} from "@workspace/types";
import { isBindingConfigured } from "../../dbOperationBindings";
import { ensureHeaderField } from "../bindings";

export function configureAuthVerifyStep(
  step: PipelineStepLike,
  nodes: readonly NodeLike[],
  headers: ParamFieldLike[],
): PipelineStepLike {
  const authNodes = nodes.filter((n) => n.type === "auth");
  const matchedAuth =
    (step.authVerifyAuthNodeId
      ? authNodes.find((n) => n.id === step.authVerifyAuthNodeId)
      : undefined) || authNodes[0];

  const bindings = [...(step.inputBindings || [])];
  const tokenIdx = bindings.findIndex((b) => {
    const lower = (b.argName || "").trim().toLowerCase();
    return lower === "token" || lower === "authtoken" || lower === "authorization";
  });

  if (tokenIdx === -1 || !isBindingConfigured(bindings[tokenIdx])) {
    const defaultTokenBinding: StepInputBindingLike = {
      argName: "token",
      source: { kind: "req_headers", field: "Authorization" },
    };
    if (tokenIdx === -1) {
      bindings.unshift(defaultTokenBinding);
    } else {
      bindings[tokenIdx] = defaultTokenBinding;
    }
    ensureHeaderField(headers, "Authorization", true);
  } else {
    const src = bindings[tokenIdx]?.source;
    if (src?.kind === "req_headers" && src.field?.trim()) {
      ensureHeaderField(headers, src.field.trim(), true);
    }
  }

  return {
    ...step,
    ...(matchedAuth ? { authVerifyAuthNodeId: matchedAuth.id } : {}),
    authVerifyMode: (step.authVerifyMode as string | undefined) || "auto",
    outputVariable: (step.outputVariable as string | undefined)?.trim() || "authUser",
    inputBindings: bindings,
  };
}
