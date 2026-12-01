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
  const singleVarMatch = /^\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}$/.exec(raw.trim());
  if (singleVarMatch?.[1]) {
    const directExpr = bindingMap.get(singleVarMatch[1]);
    if (directExpr) return directExpr;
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

function renderRecipientListExpr(
  expr: string,
  bindingMap: Map<string, string>,
): string {
  if (!expr.startsWith('"') || !expr.endsWith('"')) {
    return expr;
  }
  let raw: string;
  try {
    raw = JSON.parse(expr) as string;
  } catch {
    return expr;
  }
  const singleVarMatch = /^\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}$/.exec(raw.trim());
  if (singleVarMatch?.[1]) {
    const directExpr = bindingMap.get(singleVarMatch[1]);
    if (directExpr) return directExpr;
  }
  const separator = raw.includes(";")
    ? ";"
    : raw.includes(",") && !raw.includes('"')
      ? ","
      : null;
  if (!separator) {
    return interpolateEmailTemplateExpr(expr, bindingMap);
  }
  const parts = raw
    .split(separator)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '""';
  if (parts.length === 1) {
    return interpolateEmailTemplateExpr(JSON.stringify(parts[0]), bindingMap);
  }
  return `[${parts.map((p) => interpolateEmailTemplateExpr(JSON.stringify(p), bindingMap)).join(", ")}]`;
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
  const matchedEmailNode = step.emailTemplateId
    ? (step.emailNodeId || step.databaseId
        ? ctx.allNodes?.find(
            (n) => n.id === (step.emailNodeId || step.databaseId) && n.type === "email",
          )
        : ctx.allNodes?.find((n) => n.type === "email"))
    : undefined;
  const matchedTemplate = step.emailTemplateId
    ? matchedEmailNode?.data?.templates?.find((t) => t.id === step.emailTemplateId)
    : undefined;

  const toRaw =
    bindingMap.get("to") ??
    (matchedTemplate?.to ? JSON.stringify(matchedTemplate.to) : undefined);
  const ccRaw =
    bindingMap.get("cc") ??
    (matchedTemplate?.cc ? JSON.stringify(matchedTemplate.cc) : undefined);
  const bccRaw =
    bindingMap.get("bcc") ??
    (matchedTemplate?.bcc ? JSON.stringify(matchedTemplate.bcc) : undefined);
  const replyToRaw =
    bindingMap.get("replyTo") ??
    (matchedTemplate?.replyTo ? JSON.stringify(matchedTemplate.replyTo) : undefined);
  const fromRaw =
    bindingMap.get("from") ??
    (matchedTemplate?.from ? JSON.stringify(matchedTemplate.from) : undefined);
  const subjectRaw =
    bindingMap.get("subject") ||
    (matchedTemplate?.subject ? JSON.stringify(matchedTemplate.subject) : '"Notification"');
  const htmlRaw =
    bindingMap.get("html") ??
    (matchedTemplate?.html ? JSON.stringify(matchedTemplate.html) : undefined);
  const textRaw =
    bindingMap.get("text") ??
    (matchedTemplate?.text ? JSON.stringify(matchedTemplate.text) : undefined);

  const fields: string[] = [];
  if (fromRaw !== undefined) {
    fields.push(`from: ${interpolateEmailTemplateExpr(fromRaw, bindingMap)}`);
  }
  fields.push(`to: ${toRaw !== undefined ? renderRecipientListExpr(toRaw, bindingMap) : '""'}`);
  if (ccRaw !== undefined) {
    fields.push(`cc: ${renderRecipientListExpr(ccRaw, bindingMap)}`);
  }
  if (bccRaw !== undefined) {
    fields.push(`bcc: ${renderRecipientListExpr(bccRaw, bindingMap)}`);
  }
  fields.push(`subject: ${interpolateEmailTemplateExpr(subjectRaw, bindingMap)}`);
  if (htmlRaw !== undefined) {
    fields.push(`html: ${interpolateEmailTemplateExpr(htmlRaw, bindingMap)}`);
  }
  if (textRaw !== undefined) {
    fields.push(`text: ${interpolateEmailTemplateExpr(textRaw, bindingMap)}`);
  }
  if (replyToRaw !== undefined) {
    fields.push(`replyTo: ${renderRecipientListExpr(replyToRaw, bindingMap)}`);
  }
  if (emailMode === "reply" && bindingMap.has("inReplyTo")) {
    fields.push(`inReplyTo: ${bindingMap.get("inReplyTo")}`);
  }
  if (htmlRaw === undefined && textRaw === undefined) {
    fields.push(`text: "Notification"`);
  }

  return [
    `${declPrefix}${outputVariable} = await ${fnName}({`,
    ...fields.map((f) => `  ${f},`),
    `});`,
  ];
}
