// ═══════════════════════════════════════════════════════════════
// MODULE: PaymentsOperationStepRenderer
// LAYER:  generators / routeGenerator / pipeline / renderers
// EMITS:  Creem.io billing & payments helper calls
// ═══════════════════════════════════════════════════════════════

import { getPaymentsActionDefinition } from "@workspace/canvas";
import { PipelineStep } from "@workspace/canvas/types";
import { PipelineRenderContext } from "../types";
import { resolveBinding } from "../sourceResolver";

/**
 * Renders a `payments_operation` pipeline step using the typed Creem helper
 * functions generated in `../lib/creem` (or `@/lib/creem`).
 */
export function renderPaymentsOperationStep(
  step: PipelineStep,
  ctx: PipelineRenderContext,
): string[] {
  const { outputVariable, inputBindings = [] } = step;
  const actionDef = getPaymentsActionDefinition(
    step.paymentsAction || "create_checkout",
  );
  const fnName = actionDef?.helperName || step.functionRef?.name || "createCheckout";
  const argDefMap = new Map(
    (actionDef?.args || []).map((a) => [a.name, a]),
  );

  const declPrefix = !outputVariable
    ? ""
    : step.declarationKind === "reassign"
      ? `${outputVariable} = `
      : `${step.declarationKind || "const"} ${outputVariable} = `;

  const fields: string[] = [];
  const seenArgs = new Set<string>();

  for (const b of inputBindings) {
    const argName = b.argName?.trim();
    if (!argName || seenArgs.has(argName)) continue;
    seenArgs.add(argName);

    const argDef = argDefMap.get(argName);
    let expr = resolveBinding(b, ctx);
    if (
      argDef?.type === "number" &&
      b.source?.kind === "inline" &&
      typeof b.source.value === "string"
    ) {
      const trimmed = b.source.value.trim();
      if (trimmed !== "" && Number.isFinite(Number(trimmed))) {
        expr = String(Number(trimmed));
      }
    }
    fields.push(`${argName}: ${expr}`);
  }

  // Fallback to selected PaymentsNode plan/discount/meter if not explicitly bound
  const paymentsNode =
    (step.paymentsNodeId || step.databaseId
      ? ctx.allNodes?.find(
          (n) =>
            n.id === (step.paymentsNodeId || step.databaseId) &&
            n.type === "payments",
        )
      : undefined) || ctx.allNodes?.find((n) => n.type === "payments");

  if (!seenArgs.has("productId") && step.paymentsProductId && paymentsNode?.data?.plans) {
    const plan = paymentsNode.data.plans.find((p) => p.id === step.paymentsProductId);
    if (plan) {
      const prodExpr = plan.creemProductIdEnv
        ? `(process.env.${plan.creemProductIdEnv} || ${JSON.stringify(plan.creemProductId || plan.id)})`
        : JSON.stringify(plan.creemProductId || plan.id);
      fields.push(`productId: ${prodExpr}`);
      seenArgs.add("productId");
    }
  }

  if (
    !seenArgs.has("discountCode") &&
    step.paymentsDiscountId &&
    paymentsNode?.data?.discounts
  ) {
    const discount = paymentsNode.data.discounts.find(
      (d) => d.id === step.paymentsDiscountId,
    );
    if (discount?.code) {
      fields.push(`discountCode: ${JSON.stringify(discount.code)}`);
      seenArgs.add("discountCode");
    }
  }

  if (!seenArgs.has("eventName") && step.paymentsMeterId && paymentsNode?.data?.meters) {
    const meter = paymentsNode.data.meters.find((m) => m.id === step.paymentsMeterId);
    if (meter?.eventName) {
      fields.push(`eventName: ${JSON.stringify(meter.eventName)}`);
      seenArgs.add("eventName");
    }
  }

  if (fields.length === 0) {
    return [`${declPrefix}await ${fnName}({});`];
  }

  return [
    `${declPrefix}await ${fnName}({`,
    ...fields.map((f) => `  ${f},`),
    `});`,
  ];
}
