import React from "react";
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  GripVertical,
  Trash2,
} from "lucide-react";
import type { DraggableProvidedDragHandleProps } from "@hello-pangea/dnd";
import type { BackendNode, Endpoint, SectionTypeMismatch } from "@workspace/canvas";
import type { FrontendActionStepDraft } from "./types";
import { FRONTEND_STEP_TYPE_META } from "./actionStepConstants";
import { formatFieldSourceSummary, sanitizeUseStateVarName } from "./fieldSourceUtils";

export interface FrontendStepRowHeaderProps {
  step: FrontendActionStepDraft;
  index: number;
  expanded: boolean;
  allNodes: BackendNode[];
  endpoints: (Endpoint & { nodeId: string })[];
  dragHandleProps?: DraggableProvidedDragHandleProps | null;
  stepErrors?: SectionTypeMismatch[];
  onToggleExpand: () => void;
  onDelete: () => void;
}

export function formatStepCodePreview(
  step: FrontendActionStepDraft,
  allNodes: BackendNode[],
  endpoints: (Endpoint & { nodeId: string })[],
): string {
  const rawToCleanStateMap: Record<string, string> = {};
  for (const node of allNodes) {
    if (node.type !== "webPage") continue;
    const sections = Array.isArray(node.data?.sections) ? node.data.sections : [];
    for (const sec of sections) {
      const hooks = Array.isArray(sec.localHooks) ? sec.localHooks : [];
      for (const h of hooks) {
        if (h.hookType === "useState" && h.name) {
          const clean = sanitizeUseStateVarName(h.name);
          if (clean && clean !== h.name.trim()) {
            rawToCleanStateMap[h.name.trim()] = clean;
          }
        }
      }
    }
  }
  const summaryCtx = { rawToCleanStateMap };

  switch (step.type) {
    case "api_call": {
      const ep = endpoints.find((e) => e.id === step.endpointId);
      const srv = allNodes.find((n) => n.id === step.serviceNodeId);
      const method = (ep?.type || "POST").toLowerCase();
      const path = ep?.name || "/api";
      const srvName = srv?.data?.label || "";
      return `const res = await ${srvName ? `${srvName}.` : ""}${method}("${path}")`;
    }

    case "storage_put": {
      const bucket = step.bucketId || "bucket";
      const fileKey = step.fileSource?.key || "file";
      return `await storage.upload("${bucket}", ${fileKey})`;
    }

    case "state_mutation": {
      const key = step.stateKey || "state";
      const op = step.stateActionName || step.stateUpdateType || "set";
      const isStore = step.stateTargetKind === "store";
      if (isStore) {
        const storeNode = allNodes.find((n) => n.id === step.stateStoreNodeId);
        const storeName = storeNode?.data?.label || storeNode?.data?.storeName || "store";
        if (op === "reset" || op === "clear") return `${storeName}.dispatch("${key}", "${op}")`;
        return `${storeName}.dispatch("${key}", { action: "${op}", ... })`;
      }
      if (op === "toggle") return `setState(${key} => !${key})`;
      if (op === "increment") return `setState(${key} => ${key} + 1)`;
      if (op === "reset") return `resetState("${key}")`;
      return `setState({ ${key}: ... })`;
    }

    case "hook_call": {
      const hookNode = step.hookNodeId
        ? allNodes.find((n) => n.id === step.hookNodeId && n.type === "hook")
        : undefined;
      const hookItem =
        hookNode && Array.isArray(hookNode.data?.reactHooks)
          ? hookNode.data.reactHooks.find((h) => h.id === step.hookId)
          : undefined;
      const hookName = hookItem?.name || step.hookName || "hook";
      const mode =
        hookItem?.hookType === "useState"
          ? "setter"
          : hookItem?.hookType === "useReducer"
            ? "dispatch"
            : step.hookCallMode || "call";
      if (mode === "setter") {
        const setter =
          hookItem?.setterName?.trim() ||
          step.hookSetterName ||
          `set${hookName.charAt(0).toUpperCase()}${hookName.slice(1)}`;
        return `${setter}(${formatFieldSourceSummary(step.hookValueSource, "value", summaryCtx)})`;
      }
      if (mode === "dispatch") {
        const actionType = step.hookActionName || "ACTION";
        return `dispatch({ type: "${actionType}" })`;
      }
      const out = step.outputVariable?.trim();
      const args = (step.hookBindings || [])
        .map((b) => formatFieldSourceSummary(b.source, "value", summaryCtx))
        .join(", ");
      return out ? `const ${out} = ${hookName}(${args})` : `${hookName}(${args})`;
    }

    case "define_hook": {
      const hookType = step.defineHookType || "useState";
      const varName = step.defineHookVarName || "value";
      if (hookType === "useState") {
        const setter =
          step.defineHookSetterName?.trim() ||
          `set${varName.charAt(0).toUpperCase()}${varName.slice(1)}`;
        return `const [${varName}, ${setter}] = useState(...)`;
      }
      if (hookType === "useEffect" || hookType === "useLayoutEffect" || hookType === "useInsertionEffect") {
        const deps = (step.defineHookDeps || []).join(", ");
        return `${hookType}(() => { ... }, [${deps}])`;
      }
      return `const ${varName} = ${hookType}(...)`;
    }

    case "navigation": {
      const route = step.targetRoute || "/";
      const bindings = step.pathParamBindings || [];
      if (bindings.length > 0) {
        let hasDynamicExpr = false;
        let templateRoute = route;
        bindings.forEach((b) => {
          const src = b.source;
          let placeholder = b.paramName;
          if (src) {
            if (src.kind === "literal") {
              placeholder = src.value || b.paramName;
            } else if (src.kind === "prev_response") {
              hasDynamicExpr = true;
              placeholder = src.fieldPath ? `step.${src.fieldPath}` : "step.id";
            } else if (src.kind === "state_var") {
              hasDynamicExpr = true;
              placeholder =
                src.fieldPath ||
                (src.storeName
                  ? `${src.storeName}.${src.stateKey}`
                  : `state.${src.stateKey}`);
            } else if (src.kind === "route_param") {
              hasDynamicExpr = true;
              placeholder = `params.${src.paramName}`;
            } else if (src.kind === "query_param") {
              hasDynamicExpr = true;
              placeholder = `query.${src.paramName}`;
            } else if (src.kind === "event_target") {
              hasDynamicExpr = true;
              const ref = src.targetRef || "currentTarget";
              placeholder = ref === "event" ? `e.${src.propPath || "type"}` : `e.${ref}.${src.propPath || "value"}`;
            }
          }
          if (hasDynamicExpr) {
            templateRoute = templateRoute.replace(
              new RegExp(`\\[${b.paramName}\\]`, "g"),
              `\${${placeholder}}`,
            );
          } else {
            templateRoute = templateRoute.replace(
              new RegExp(`\\[${b.paramName}\\]`, "g"),
              placeholder,
            );
          }
        });
        const method = step.navMethod || "router_push";
        if (method === "history_push") {
          return hasDynamicExpr
            ? `history.pushState(..., \`${templateRoute}\`)`
            : `history.pushState(..., "${templateRoute}")`;
        }
        if (method === "history_replace") {
          return hasDynamicExpr
            ? `history.replaceState(..., \`${templateRoute}\`)`
            : `history.replaceState(..., "${templateRoute}")`;
        }
        if (method === "router_replace") {
          return hasDynamicExpr
            ? `router.replace(\`${templateRoute}\`)`
            : `router.replace("${templateRoute}")`;
        }
        return hasDynamicExpr
          ? `router.push(\`${templateRoute}\`)`
          : `router.push("${templateRoute}")`;
      }
      const method = step.navMethod || "router_push";
      if (method === "history_push") return `history.pushState(..., "${route}")`;
      if (method === "history_replace") return `history.replaceState(..., "${route}")`;
      if (method === "router_replace") return `router.replace("${route}")`;
      return `router.push("${route}")`;
    }

    case "transform": {
      const varName = step.outputVariable || step.name || "transformResult";
      const fnName = step.functionRef?.name || step.transformerName || "transformer";
      return `const ${varName} = ${fnName}(...)`;
    }

    case "condition": {
      const thenCount = step.thenSteps?.length ?? 0;
      const elseCount = step.elseSteps?.length ?? 0;
      const branchSummary =
        thenCount > 0 || elseCount > 0
          ? ` (${thenCount} then, ${elseCount} else)`
          : "";
      return `if (${step.conditionExpr || "condition"})${branchSummary}`;
    }

    case "notification": {
      const lvl = step.notifyLevel || "success";
      const msg = step.notifyMessage ? `"${step.notifyMessage.slice(0, 20)}"` : '""';
      return `toast.${lvl}(${msg})`;
    }

    case "reset_form": {
      return `form.reset()`;
    }

    case "update_query_params": {
      const nav = step.queryParamNavMode || "replace";
      const updates = step.queryParamsUpdates;
      if (updates && updates.length > 1) {
        const keys = updates
          .map((u) => u.key.trim())
          .filter((k) => k.length > 0);
        const keysSummary =
          keys.length > 0 ? `: ${keys.join(", ")}` : "";
        return `queryParams.update(${updates.length} params${keysSummary}) (${nav})`;
      }

      const key = step.queryParamKey || "param";
      const mode = step.queryParamMode || "set";
      if (mode === "remove") return `queryParams.delete("${key}") (${nav})`;
      if (mode === "toggle") return `queryParams.toggle("${key}") (${nav})`;

      const val = formatFieldSourceSummary(step.queryParamValueSource);
      return `queryParams.set("${key}", ${val}) (${nav})`;
    }

    case "browser_storage": {
      const engine = step.storageEngine || "localStorage";
      const op = step.storageOperation || "set";
      const key = step.storageKey || "key";
      if (op === "clear") return `${engine}.clear()`;
      if (op === "remove") return `${engine}.removeItem("${key}")`;
      if (op === "toggle") return `${engine}.toggle("${key}")`;
      if (op === "append") return `${engine}.append("${key}", ${formatFieldSourceSummary(step.storageValueSource, "...")})`;
      return `${engine}.setItem("${key}", ${formatFieldSourceSummary(step.storageValueSource, "...")})`;
    }

    case "auth": {
      const op = step.authOperation || "signOut";
      if (op === "signOut") return "await authClient.signOut()";
      if (op === "signInSocial") return `await authClient.signIn.social({ provider: "${step.authProvider || "google"}" })`;
      if (op === "signInWithEmail" || op === "signInEmail") {
        if (!step.authEmailSource && !step.authPasswordSource) {
          return "await authClient.signIn.email({ email, password })";
        }
        const e = step.authEmailSource ? `email: ${formatFieldSourceSummary(step.authEmailSource, "value", summaryCtx)}` : "email";
        const p = step.authPasswordSource ? `password: ${formatFieldSourceSummary(step.authPasswordSource, "value", summaryCtx)}` : "password";
        return `await authClient.signIn.email({ ${e}, ${p} })`;
      }
      if (op === "signUpWithEmail" || op === "signUpEmail") {
        if (!step.authEmailSource && !step.authPasswordSource && !step.authNameSource) {
          return "await authClient.signUp.email({ email, password, name })";
        }
        const e = step.authEmailSource ? `email: ${formatFieldSourceSummary(step.authEmailSource, "value", summaryCtx)}` : "email";
        const p = step.authPasswordSource ? `password: ${formatFieldSourceSummary(step.authPasswordSource, "value", summaryCtx)}` : "password";
        const n = step.authNameSource ? `name: ${formatFieldSourceSummary(step.authNameSource, "value", summaryCtx)}` : "name";
        return `await authClient.signUp.email({ ${e}, ${p}, ${n} })`;
      }
      if (op === "setActiveOrg") {
        if (!step.authOrgIdSource) return "await authClient.organization.setActive({ organizationId })";
        return `await authClient.organization.setActive({ organizationId: ${formatFieldSourceSummary(step.authOrgIdSource, "value", summaryCtx)} })`;
      }
      if (op === "leaveOrg") {
        if (!step.authOrgIdSource) return "await authClient.organization.leave({ organizationId })";
        return `await authClient.organization.leave({ organizationId: ${formatFieldSourceSummary(step.authOrgIdSource, "value", summaryCtx)} })`;
      }
      if (op === "getSession") return "await authClient.getSession()";
      return `await authClient.${op}()`;
    }

    case "websocket_emit": {
      const varName = step.outputVariable || "wsEmitResult";
      const fnName = step.functionRef?.name || "emitMessage";
      return `const ${varName} = await ${fnName}(...)`;
    }

    case "webrtc_emit": {
      const varName = step.outputVariable || "rtcEmitResult";
      const fnName = step.functionRef?.name || "emitRtcMessage";
      return `const ${varName} = await ${fnName}(...)`;
    }

    case "variable": {
      const op = step.variableOperation || "declare";
      const varName = step.outputVariable || "myVar";
      const val = formatFieldSourceSummary(step.variableSource, '""');
      if (op === "declare") {
        const kind = step.declarationKind || "const";
        const typeSuffix = step.variableDataType ? `: ${step.variableDataType}` : "";
        return `${kind} ${varName}${typeSuffix} = ${val}`;
      }
      if (step.variableMutationKind === "array_push" || step.variableOperator === "push") {
        return `${varName}.push(${val})`;
      }
      const target = step.variablePropertyPath ? `${varName}.${step.variablePropertyPath}` : varName;
      return `${target} ${step.variableOperator || "="} ${val}`;
    }

    case "loop": {
      const kind = step.loopKind || "for_each";
      const iter = step.iteratorVariable || (kind === "for" ? "i" : "item");
      const count = step.loopSteps?.length ?? 0;
      if (kind === "while") return `while (${step.loopConditionExpr || "cond"}) (${count} steps)`;
      if (kind === "for") return `for (${iter} = ${step.loopForStart ?? 0}..${step.loopForEnd ?? 10}) (${count} steps)`;
      return `for (const ${iter} of ${formatFieldSourceSummary(step.loopSource, "items")}) (${count} steps)`;
    }

    case "try_catch": {
      const tryCount = step.trySteps?.length ?? 0;
      const catchCount = step.catchSteps?.length ?? 0;
      return `try (${tryCount}) catch (${catchCount})`;
    }

    case "parallel": {
      const mode = step.failureMode === "allSettled" ? "Promise.allSettled" : "Promise.all";
      const count = step.parallelBranches?.length ?? 0;
      return `${mode}([${count} branches])`;
    }

    case "early_return": {
      if (step.returnValueSource) {
        return `return ${formatFieldSourceSummary(step.returnValueSource)}`;
      }
      return "return;";
    }

    default:
      return step.name || step.type;
  }
}

export const FrontendStepRowHeader: React.FC<FrontendStepRowHeaderProps> = ({
  step,
  index,
  expanded,
  allNodes,
  endpoints,
  dragHandleProps,
  stepErrors = [],
  onToggleExpand,
  onDelete,
}) => {
  const meta = FRONTEND_STEP_TYPE_META[step.type];
  const codePreview = formatStepCodePreview(step, allNodes, endpoints);
  const hasErrors = stepErrors.length > 0;

  return (
    <div
      className={`flex items-center gap-1.5 px-2.5 py-1.5 cursor-pointer select-none transition-colors ${hasErrors
        ? "bg-destructive/10 hover:bg-destructive/15"
        : "bg-muted/20 hover:bg-muted/40"
        }`}
      onClick={onToggleExpand}
    >
      {/* Drag Grip */}
      <div
        {...dragHandleProps}
        className="text-muted-foreground/40 hover:text-muted-foreground transition-colors cursor-grab active:cursor-grabbing p-1 -ml-1 rounded hover:bg-muted/40"
        title="Drag to reorder"
        onClick={(e) => e.stopPropagation()}
      >
        <GripVertical size={13} className="shrink-0" />
      </div>

      {/* Step Number */}
      <span className="text-[11px] text-muted-foreground/60 w-3.5 shrink-0 font-mono">
        {index + 1}
      </span>

      {/* Type Badge */}
      <span
        className={`flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border shrink-0 ${meta.color}`}
      >
        {meta.icon}
        {meta.label}
      </span>

      {/* Inline Code Preview */}
      <span className="text-xs font-mono font-medium text-foreground/90 flex-1 truncate min-w-0">
        {codePreview}
      </span>

      {hasErrors && (
        <span
          className="flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border bg-destructive/15 text-destructive border-destructive/30 shrink-0"
          title={stepErrors.map((e) => e.message).join("\n")}
        >
          <AlertCircle size={11} className="shrink-0" />
          {stepErrors.length}
        </span>
      )}

      {/* Delete Button */}
      <button
        type="button"
        className="p-1 text-muted-foreground/40 hover:text-destructive transition-colors rounded hover:bg-destructive/10 shrink-0"
        title="Delete step"
        onClick={(e) => {
          e.stopPropagation();
          onDelete();
        }}
      >
        <Trash2 size={12} />
      </button>

      {/* Expand / Collapse Chevron */}
      <div className="text-muted-foreground shrink-0 ml-0.5">
        {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
      </div>
    </div>
  );
};
