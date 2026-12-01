import { getPaymentsActionDefinition } from "@workspace/canvas";
import { AvailablePath, PipelineStepDraft } from "../../types";

/**
 * Resolves output paths exposed by a `payments_operation` step for downstream autocomplete.
 */
export function resolvePaymentsStepPaths(
  step: PipelineStepDraft,
  stepPaths: AvailablePath[],
): void {
  if (step.type !== "payments_operation") return;

  const def = getPaymentsActionDefinition(step.paymentsAction || "create_checkout");
  if (!def) return;

  for (const field of def.outputFields) {
    if (!stepPaths.some((p) => p.path === field.name)) {
      stepPaths.push({
        path: field.name,
        type: field.type,
        description: field.description,
      });
    }
  }
}
