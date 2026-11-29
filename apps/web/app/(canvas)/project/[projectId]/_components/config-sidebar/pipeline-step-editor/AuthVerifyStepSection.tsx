"use client";

import React from "react";
import { BackendNode, Endpoint } from "@workspace/canvas/types";
import {
  AUTH_FRAMEWORK_BETTER_AUTH,
  DEFAULT_AUTH_FRAMEWORK,
  resolveAuthRoles,
} from "@workspace/canvas";
import { Label } from "@workspace/ui/components/label";
import { Checkbox } from "@workspace/ui/components/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { AlertTriangle, Info, Plus, ShieldCheck } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/tooltip";
import { BindingSourceEditor } from "./BindingSourceEditor";
import { RoleMultiSelectDropdown } from "../RoleMultiSelectDropdown";
import { AvailableSource, PipelineStepDraft, StepBinding } from "./types";
import { getMissingEndpointHeaderFields } from "@/lib/utils/pipelineValidation";
import { generateId } from "./utils";

export interface AuthVerifyStepSectionProps {
  step: PipelineStepDraft;
  allNodes: BackendNode[];
  availableSources: AvailableSource[];
  serviceNodeId?: string;
  endpoint?: Endpoint;
  onEndpointChange?: (changes: Partial<Endpoint>) => void;
  onChange: (updated: PipelineStepDraft) => void;
}

const VERIFICATION_MODES: Array<{
  value: "jwks" | "auto" | "better_auth_session";
  label: string;
  description: string;
  betterAuthOnly?: boolean;
}> = [
  {
    value: "jwks",
    label: "JWKS (Stateless Public Key)",
    description:
      "Verifies JWT signatures locally using cached public keys from /api/auth/jwks. Zero DB coupling; best for microservices and Kafka consumers.",
  },
  {
    value: "auto",
    label: "Auto (Service Strategy)",
    description:
      "Follows the Auth Server's configured strategy (automatically chooses JWKS for multi-service or decoupled DBs, and direct DB for single-DB monoliths).",
  },
  {
    value: "better_auth_session",
    label: "Better Auth Session (DB/HTTP)",
    description:
      "Validates Better Auth session tokens directly via the Auth DB or /get-session HTTP check. Supports instant revocation without JWTs.",
    betterAuthOnly: true,
  },
];

/**
 * Step editor UI for `auth_verify` in Service B (supports both HTTP endpoints and Kafka consumers).
 *
 * Why:
 * - Allows explicit token verification inside Kafka consumer pipelines (where route-level
 *   middleware does not exist) or mid-pipeline in HTTP endpoints.
 * - Gates Better Auth–specific session mode (`better_auth_session`) behind
 *   `framework === "better_auth"` so future IdPs only see provider-agnostic JWKS mode.
 */
export const AuthVerifyStepSection: React.FC<AuthVerifyStepSectionProps> = ({
  step,
  allNodes,
  availableSources,
  serviceNodeId,
  endpoint,
  onEndpointChange,
  onChange,
}) => {
  const authNodes = allNodes.filter((n) => n.type === "auth");
  const selectedAuthNode =
    authNodes.find((a) => a.id === step.authVerifyAuthNodeId) || authNodes[0];
  const isBetterAuth =
    (selectedAuthNode?.data?.framework || DEFAULT_AUTH_FRAMEWORK) ===
    AUTH_FRAMEWORK_BETTER_AUTH;

  const { orgRoles } = resolveAuthRoles(selectedAuthNode?.data);
  const showOrgRoleSelector =
    orgRoles.length > 0 || (step.authVerifyRequiredOrgRoles?.length ?? 0) > 0;
  const hasBothRoleChecks =
    (step.authVerifyRequiredRoles?.length ?? 0) > 0 &&
    (step.authVerifyRequiredOrgRoles?.length ?? 0) > 0;

  const tokenBinding: StepBinding = step.inputBindings?.[0] || {
    argName: "token",
    source: endpoint
      ? { kind: "req_headers", field: "Authorization" }
      : { kind: "event_headers", field: "authorization" },
  };

  const handleTokenBindingChange = (updatedBinding: StepBinding) => {
    const rest = (step.inputBindings || []).slice(1);
    onChange({
      ...step,
      inputBindings: [{ ...updatedBinding, argName: "token" }, ...rest],
    });
  };

  const missingHeaders = React.useMemo(
    () => getMissingEndpointHeaderFields({ ...step, inputBindings: [tokenBinding] }, endpoint),
    [step, tokenBinding, endpoint],
  );

  const handleAddMissingHeader = (headerField: string) => {
    if (!endpoint || !onEndpointChange) return;
    const lower = headerField.trim().toLowerCase();
    const displayName = lower === "authorization" ? "Authorization" : headerField.trim();
    const existing = endpoint.headers || [];
    if (
      existing.some(
        (h) =>
          (h.name || "").trim().toLowerCase() === lower ||
          (h.key || "").trim().toLowerCase() === lower,
      )
    ) {
      return;
    }
    onEndpointChange({
      headers: [
        ...existing,
        {
          id: generateId(),
          name: displayName,
          type: "string",
          required: true,
          ...(lower === "authorization"
            ? {
                description: "Bearer <token>",
                defaultValue: "Bearer <token>",
                key: "Authorization",
                value: "Bearer <token>",
              }
            : { key: displayName, value: "" }),
        },
      ],
    });
  };

  return (
    <div className="flex flex-col gap-2.5 p-2.5 rounded-lg bg-indigo-500/[0.04] border border-indigo-500/20">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-indigo-500 flex items-center gap-1">
          <ShieldCheck size={11} /> Token Verification Step
        </span>
        <span className="text-[9px] font-mono text-muted-foreground">
          Outputs AuthUser ({step.outputVariable || "verifiedAuth"})
        </span>
      </div>

      {/* 1. Token Source Binding (Kafka header, payload field, or HTTP header) */}
      <div className="flex flex-col gap-1">
        <Label className="text-[10px] text-muted-foreground">
          Token Source (e.g. Kafka <code className="font-mono">headers.authorization</code> or <code className="font-mono">payload.authToken</code>)
        </Label>
        <BindingSourceEditor
          binding={tokenBinding}
          availableSources={availableSources}
          onChange={handleTokenBindingChange}
          serviceNodeId={serviceNodeId}
          placeholder="Bearer token or expression..."
        />
        {missingHeaders.length > 0 && (
          <div className="flex items-center justify-between gap-2 px-2 py-1.5 mt-0.5 rounded-md border border-destructive/40 bg-destructive/10 text-destructive text-[10px]">
            <span className="flex items-center gap-1.5 leading-tight">
              <AlertTriangle size={11} className="shrink-0" />
              <span>
                Header <code className="font-mono font-semibold">{missingHeaders[0]}</code> is not defined in this endpoint&apos;s Headers.
              </span>
            </span>
            {onEndpointChange && (
              <button
                type="button"
                onClick={() => handleAddMissingHeader(missingHeaders[0]!)}
                className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-destructive/15 hover:bg-destructive/25 border border-destructive/30 font-medium transition-colors cursor-pointer"
              >
                <Plus size={10} />
                Add Header
              </button>
            )}
          </div>
        )}
      </div>

      {/* 2. Target Auth Provider & Verification Mode */}
      <div className="grid grid-cols-2 gap-2">
        {authNodes.length > 0 && (
          <div className="flex flex-col gap-1">
            <Label className="text-[10px] text-muted-foreground">Auth Provider</Label>
            <Select
              value={selectedAuthNode?.id || ""}
              onValueChange={(val) =>
                onChange({ ...step, authVerifyAuthNodeId: val })
              }
            >
              <SelectTrigger className="h-7 text-xs bg-background/70 border-border/60 font-mono">
                <SelectValue placeholder="Select Auth Server..." />
              </SelectTrigger>
              <SelectContent className="font-mono">
                {authNodes.map((a) => (
                  <SelectItem key={a.id} value={a.id} className="text-xs font-mono">
                    {a.data?.label || "Auth Server"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1">
            <Label className="text-[10px] text-muted-foreground">Verification Mode</Label>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label="Verification mode strategy details"
                  className="text-muted-foreground/70 hover:text-foreground transition-colors rounded-full p-0.5 cursor-help"
                >
                  <Info size={11} />
                </button>
              </TooltipTrigger>
              <TooltipContent
                side="top"
                align="end"
                className="max-w-[290px] p-2.5 text-[11px] leading-snug z-[110] bg-popover text-popover-foreground border border-border shadow-xl"
                arrowClassName="bg-popover fill-popover"
              >
                <div className="flex flex-col gap-2">
                  {VERIFICATION_MODES.filter((m) => !m.betterAuthOnly || isBetterAuth).map((mode) => (
                    <div key={mode.value} className="flex flex-col gap-0.5">
                      <span className="font-semibold text-foreground">{mode.label}</span>
                      <span className="text-[10px] text-muted-foreground">{mode.description}</span>
                    </div>
                  ))}
                </div>
              </TooltipContent>
            </Tooltip>
          </div>
          <Select
            value={
              !isBetterAuth && step.authVerifyMode === "better_auth_session"
                ? "jwks"
                : step.authVerifyMode || "jwks"
            }
            onValueChange={(val: "auto" | "jwks" | "better_auth_session") =>
              onChange({ ...step, authVerifyMode: val })
            }
          >
            <SelectTrigger className="h-7 text-xs bg-background/70 border-border/60 font-mono">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="font-mono">
              {VERIFICATION_MODES.filter((m) => !m.betterAuthOnly || isBetterAuth).map((mode) => (
                <SelectItem key={mode.value} value={mode.value} className="text-xs font-mono">
                  {mode.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* 3. Expiration Policy (especially for async Kafka queues/DLQs) */}
      <div className="flex flex-col gap-1">
        <Label className="text-[10px] text-muted-foreground">Expiration Policy</Label>
        <Select
          value={step.authVerifyExpirationPolicy || "strict"}
          onValueChange={(val: "strict" | "verify_signature_ignore_exp") =>
            onChange({ ...step, authVerifyExpirationPolicy: val })
          }
        >
          <SelectTrigger className="h-7 text-xs bg-background/70 border-border/60 font-mono">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="font-mono">
            <SelectItem value="strict" className="text-xs font-mono">
              Strict (Reject Expired JWT)
            </SelectItem>
            <SelectItem
              value="verify_signature_ignore_exp"
              className="text-xs font-mono"
            >
              Async Kafka (Verify Sig, Ignore Exp)
            </SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* 4. Separate Global User Roles & Organization Roles checks (prevents "admin" ambiguity) */}
      <div className={showOrgRoleSelector ? "grid grid-cols-2 gap-2" : "flex flex-col gap-1"}>
        <div className="flex flex-col gap-1">
          <Label className="text-[10px] text-muted-foreground">
            Required User Roles
          </Label>
          <RoleMultiSelectDropdown
            scope="user"
            selectedRoles={step.authVerifyRequiredRoles || []}
            onChange={(roles) =>
              onChange({
                ...step,
                authVerifyRequiredRoles: roles,
              })
            }
            authNode={selectedAuthNode}
            placeholder="Any user role"
          />
        </div>

        {showOrgRoleSelector && (
          <div className="flex flex-col gap-1">
            <Label className="text-[10px] text-muted-foreground">
              Required Org Roles
            </Label>
            <RoleMultiSelectDropdown
              scope="org"
              selectedRoles={step.authVerifyRequiredOrgRoles || []}
              onChange={(orgRolesSelected) =>
                onChange({
                  ...step,
                  authVerifyRequiredOrgRoles: orgRolesSelected,
                })
              }
              authNode={selectedAuthNode}
              placeholder="Any org role"
            />
          </div>
        )}
      </div>

      {/* Show match policy only when both global User Roles and Org Roles are specified */}
      {hasBothRoleChecks && (
        <div className="flex flex-col gap-1">
          <Label className="text-[10px] text-muted-foreground">
            Dual Role Enforcement (User + Org)
          </Label>
          <Select
            value={step.authVerifyRoleMatchMode || "all"}
            onValueChange={(val: "all" | "any") =>
              onChange({ ...step, authVerifyRoleMatchMode: val })
            }
          >
            <SelectTrigger className="h-7 text-xs bg-background/70 border-border/60 font-mono">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="font-mono">
              <SelectItem value="all" className="text-xs font-mono">
                Require BOTH User Role AND Org Role
              </SelectItem>
              <SelectItem value="any" className="text-xs font-mono">
                Match EITHER User Role OR Org Role
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      <div className="flex items-center gap-2 pt-0.5">
        <Checkbox
          id={`auth-verify-revocation-${step.id}`}
          checked={step.authVerifyCheckRedisRevocation ?? false}
          onCheckedChange={(checked) =>
            onChange({
              ...step,
              authVerifyCheckRedisRevocation: Boolean(checked),
            })
          }
        />
        <Label
          htmlFor={`auth-verify-revocation-${step.id}`}
          className="text-[10px] text-muted-foreground font-normal cursor-pointer"
        >
          Check Redis revocation blocklist (recommended with Async Kafka signature verification)
        </Label>
      </div>
    </div>
  );
};
