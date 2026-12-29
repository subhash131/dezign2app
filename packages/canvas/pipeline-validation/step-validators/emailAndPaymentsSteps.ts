import type {
  BindingCheckItem,
  EmailTemplateConfig,
  PipelineStepDraft,
  StepBinding,
} from "../../types";
import {
  extractEmailTemplateVariables,
  validateEmailAddressInput,
} from "../../constants/email";
import { getPaymentsActionDefinition } from "../../constants/payments";
import {
  collectDuplicateArgBindingIssues,
  hasConfiguredBinding,
  isBindingSourceConfigured,
} from "../bindingsAndTree";
import { getEndpointSourceFieldError } from "../endpointContract";
import {
  readValidationNodeData,
  type ValidationEndpointLike,
  type ValidationNodeLike,
  type ValidationStepLike,
} from "../types";

const EMAIL_ENVELOPE_OVERRIDE_ARGS = new Set([
  "to",
  "cc",
  "bcc",
  "replyto",
  "from",
]);

function getEmailBindingEndpointSourceError(
  binding: StepBinding,
  endpoint?: ValidationEndpointLike,
): string | null {
  if (!binding.source) return null;
  const field =
    "field" in binding.source ? (binding.source.field || "").trim() : "";
  if (!field) return null;
  return getEndpointSourceFieldError(binding.source, endpoint, {
    allowWholeBody: true,
  });
}

/**
 * Returns human-readable validation errors for an `email_send` pipeline step
 * (missing Email node/template, missing required variables, empty/duplicate
 * bindings, or references to undeclared endpoint fields).
 */
export function getEmailSendStepValidationIssues(
  step: ValidationStepLike,
  allNodes: ValidationNodeLike[] = [],
  endpoint?: ValidationEndpointLike,
): string[] {
  const s = step as PipelineStepDraft;
  if (s.enabled === false) return [];
  const issues: string[] = [];
  const bindings = s.inputBindings || [];

  const targetEmailId = s.emailNodeId || s.databaseId;
  const emailNode = targetEmailId
    ? allNodes.find((n) => n.id === targetEmailId && n.type === "email")
    : allNodes.find((n) => n.type === "email");

  if (!emailNode) {
    issues.push("Email Service node is missing or disconnected.");
    return issues;
  }

  const emailData = readValidationNodeData(emailNode);
  const templates = Array.isArray(emailData?.templates)
    ? (emailData.templates as EmailTemplateConfig[])
    : [];
  const matchedTpl = s.emailTemplateId
    ? templates.find((t) => t.id === s.emailTemplateId)
    : undefined;

  if (s.emailTemplateId && !matchedTpl) {
    issues.push("Selected email template no longer exists on the Email node.");
  }

  issues.push(...collectDuplicateArgBindingIssues(bindings, "argument"));

  for (const b of bindings) {
    if (!b.argName?.trim()) continue;
    if (!isBindingSourceConfigured(b)) {
      issues.push(`Missing source mapping for "${b.argName}".`);
      continue;
    }
    const sourceErr = getEmailBindingEndpointSourceError(b, endpoint);
    if (sourceErr) {
      issues.push(`${b.argName}: ${sourceErr}`);
      continue;
    }
    if (b.source?.kind === "inline" && typeof b.source.value === "string") {
      const normArg = b.argName.trim().toLowerCase();
      if (
        normArg === "from" ||
        normArg === "fromemail" ||
        normArg === "to" ||
        normArg === "cc" ||
        normArg === "bcc" ||
        normArg === "replyto" ||
        normArg === "email"
      ) {
        const allowMultiple = normArg !== "from" && normArg !== "fromemail";
        const addrCheck = validateEmailAddressInput(b.source.value, {
          allowMultiple,
          allowTemplateVars: false,
        });
        if (!addrCheck.valid && addrCheck.error) {
          issues.push(`${b.argName}: ${addrCheck.error}`);
        }
      }
    }
  }

  if (matchedTpl) {
    const headerChecks: Array<{
      label: string;
      val: string | undefined;
      allowMultiple: boolean;
    }> = [
      { label: "Sender Email (From)", val: matchedTpl.from, allowMultiple: false },
      { label: "Send To (To)", val: matchedTpl.to, allowMultiple: true },
      { label: "CC", val: matchedTpl.cc, allowMultiple: true },
      { label: "BCC", val: matchedTpl.bcc, allowMultiple: true },
      { label: "Reply-To", val: matchedTpl.replyTo, allowMultiple: true },
    ];
    for (const hc of headerChecks) {
      const res = validateEmailAddressInput(hc.val, {
        allowMultiple: hc.allowMultiple,
        allowTemplateVars: true,
      });
      if (!res.valid && res.error) {
        issues.push(`Template "${matchedTpl.name}" ${hc.label}: ${res.error}`);
      }
    }

    const tplVars = extractEmailTemplateVariables(matchedTpl);
    const allowedNormArgs = new Set<string>(EMAIL_ENVELOPE_OVERRIDE_ARGS);
    if (s.emailMode === "reply") {
      allowedNormArgs.add("inreplyto");
    }
    for (const v of tplVars) {
      if (v.name?.trim()) {
        allowedNormArgs.add(v.name.trim().toLowerCase());
      }
      if (v.required !== false) {
        const binding = bindings.find(
          (b) =>
            (b.argName || "").trim().toLowerCase() ===
            v.name.trim().toLowerCase(),
        );
        if (!binding) {
          issues.push(`Missing required template variable "${v.name}".`);
        }
      }
    }

    if (!matchedTpl.to?.trim() && !hasConfiguredBinding(bindings, "to")) {
      issues.push(
        `Template "${matchedTpl.name}" has no recipient ("to") configured.`,
      );
    }

    for (const b of bindings) {
      const norm = (b.argName || "").trim().toLowerCase();
      if (norm && !allowedNormArgs.has(norm)) {
        issues.push(
          `"${b.argName}" is not an input variable of template "${matchedTpl.name}".`,
        );
      }
    }
  } else if (!s.emailTemplateId) {
    if (s.emailMode === "batch") {
      if (!hasConfiguredBinding(bindings, "emails") && bindings.length === 0) {
        issues.push('Batch email send requires an "emails" array mapping.');
      }
    } else {
      if (!hasConfiguredBinding(bindings, "to")) {
        issues.push('Missing required "to" recipient mapping.');
      }
      if (!hasConfiguredBinding(bindings, "subject")) {
        issues.push('Missing required "subject" mapping.');
      }
    }
  }

  return issues;
}

export function isEmailSendStepUnconfigured(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
  endpoint?: ValidationEndpointLike,
): boolean {
  return getEmailSendStepValidationIssues(step, allNodes, endpoint).length > 0;
}

/**
 * Returns human-readable validation errors for a `payments_operation` pipeline step
 * (missing Payments node, invalid/missing action, missing required args, or empty/duplicate bindings).
 */
export function getPaymentsOperationStepValidationIssues(
  step: ValidationStepLike,
  allNodes: ValidationNodeLike[] = [],
): string[] {
  const s = step as PipelineStepDraft;
  if (s.enabled === false) return [];
  const issues: string[] = [];
  const bindings = s.inputBindings || [];

  const targetPaymentsId = s.paymentsNodeId || s.databaseId;
  const paymentsNode = targetPaymentsId
    ? allNodes.find((n) => n.id === targetPaymentsId && n.type === "payments")
    : allNodes.find((n) => n.type === "payments");

  if (!paymentsNode) {
    issues.push("Payments (Creem) node is missing or disconnected.");
    return issues;
  }

  const actionName = s.paymentsAction || "create_checkout";
  const actionDef = getPaymentsActionDefinition(actionName);
  if (!actionDef) {
    issues.push(`Unsupported payments action "${actionName}".`);
    return issues;
  }

  issues.push(...collectDuplicateArgBindingIssues(bindings, "argument"));

  const configuredByName = new Map<string, BindingCheckItem>();
  for (const b of bindings) {
    const name = (b.argName || "").trim();
    if (!name) continue;
    if (!isBindingSourceConfigured(b)) {
      issues.push(`Missing source mapping for "${name}".`);
      continue;
    }
    configuredByName.set(name, b);
  }

  for (const arg of actionDef.args) {
    if (arg.required && !configuredByName.has(arg.name)) {
      issues.push(`Missing required "${arg.name}" mapping for ${actionDef.label}.`);
    }
  }

  if (
    actionName === "get_customer" &&
    !configuredByName.has("customerId") &&
    !configuredByName.has("email")
  ) {
    issues.push('Get Customer requires either "customerId" or "email" mapping.');
  }

  if (
    actionName === "get_discount" &&
    !configuredByName.has("discountCode") &&
    !configuredByName.has("discountId")
  ) {
    issues.push('Get Discount requires either "discountCode" or "discountId" mapping.');
  }

  if (actionName === "create_discount") {
    const typeBinding = configuredByName.get("type");
    const inlineType =
      typeBinding?.source?.kind === "inline"
        ? String(typeBinding.source.value || "").toLowerCase()
        : undefined;
    if (inlineType === "percentage" && !configuredByName.has("percentage")) {
      issues.push('Percentage discount requires "percentage" mapping.');
    }
    if (inlineType === "fixed") {
      if (!configuredByName.has("amount")) {
        issues.push('Fixed discount requires "amount" mapping.');
      }
      if (!configuredByName.has("currency")) {
        issues.push('Fixed discount requires "currency" mapping.');
      }
    }
  }

  return issues;
}

export function isPaymentsOperationStepUnconfigured(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
): boolean {
  return getPaymentsOperationStepValidationIssues(step, allNodes).length > 0;
}
