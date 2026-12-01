// ═══════════════════════════════════════════════════════════════
// MODULE: EmailSendStepRenderer
// LAYER:  generators / routeGenerator / pipeline / renderers
// EMITS:  Resend email send / batch / threaded reply statements
// ═══════════════════════════════════════════════════════════════

import { PipelineStep } from "@workspace/canvas/types";
import { PipelineRenderContext } from "../types";
import { resolveBinding } from "../sourceResolver";

function interpolateEmailTemplateExpr(
  expr: string,
  bindingMap: Map<string, string>,
): string {
  if (!expr.startsWith('"') || !expr.endsWith('"') || !expr.includes("{{")) {
    return expr;
  }
  let raw: string;
  try {
    raw = JSON.parse(expr) as string;
  } catch {
    return expr;
  }
  let hasInterpolation = false;
  const escaped = raw
    .replace(/\\/g, "\\\\")
    .replace(/`/g, "\\`")
    .replace(/\$\{/g, "\\${");
  const interpolated = escaped.replace(
    /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g,
    (match, key: string) => {
      const boundExpr = bindingMap.get(key);
      if (!boundExpr) return match;
      hasInterpolation = true;
      return `\${${boundExpr}}`;
    },
  );
  return hasInterpolation ? `\`${interpolated}\`` : expr;
}

/**
 * Renders an `email_send` pipeline step using `sendEmail`, `sendBatchEmails`,
 * or `replyToEmail` from the generated Resend helper module.
 */
export function renderEmailSendStep(
  step: PipelineStep,
  ctx: PipelineRenderContext,
): string[] {
  const { outputVariable, inputBindings = [], emailMode = "send" } = step;
  const declPrefix =
    step.declarationKind === "reassign"
      ? ""
      : `${step.declarationKind || "const"} `;

  const bindingMap = new Map<string, string>();
  for (const b of inputBindings) {
    if (!b.argName) continue;
    bindingMap.set(b.argName, resolveBinding(b, ctx));
  }

  if (emailMode === "batch") {
    const emailsExpr = bindingMap.get("emails") || "[]";
    return [`${declPrefix}${outputVariable} = await sendBatchEmails(${emailsExpr});`];
  }

  const fnName = emailMode === "reply" ? "replyToEmail" : "sendEmail";
  const fields: string[] = [];
  fields.push(`to: ${bindingMap.get("to") || '""'}`);
  fields.push(
    `subject: ${interpolateEmailTemplateExpr(bindingMap.get("subject") || '"Notification"', bindingMap)}`,
  );
  if (bindingMap.has("html")) {
    fields.push(
      `html: ${interpolateEmailTemplateExpr(bindingMap.get("html")!, bindingMap)}`,
    );
  }
  if (bindingMap.has("text")) {
    fields.push(
      `text: ${interpolateEmailTemplateExpr(bindingMap.get("text")!, bindingMap)}`,
    );
  }
  if (bindingMap.has("replyTo")) fields.push(`replyTo: ${bindingMap.get("replyTo")}`);
  if (emailMode === "reply" && bindingMap.has("inReplyTo")) {
    fields.push(`inReplyTo: ${bindingMap.get("inReplyTo")}`);
  }
  if (!bindingMap.has("html") && !bindingMap.has("text")) {
    fields.push(`text: "Notification"`);
  }

  return [
    `${declPrefix}${outputVariable} = await ${fnName}({`,
    ...fields.map((f) => `  ${f},`),
    `});`,
  ];
}
