// ═══════════════════════════════════════════════════════════════
// MODULE: EmailSendStepRenderer
// LAYER:  generators / routeGenerator / pipeline / renderers
// EMITS:  Resend email send / batch / threaded reply statements
// ═══════════════════════════════════════════════════════════════

import { PipelineStep } from "@workspace/canvas/types";
import { PipelineRenderContext } from "../types";
import { resolveBinding } from "../sourceResolver";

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
  fields.push(`subject: ${bindingMap.get("subject") || '"Notification"'}`);
  if (bindingMap.has("html")) fields.push(`html: ${bindingMap.get("html")}`);
  if (bindingMap.has("text")) fields.push(`text: ${bindingMap.get("text")}`);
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
