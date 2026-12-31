import type {
  FrontendActionStepDraft,
  FrontendFieldSource,
  GlobalStoreField,
  HookItem,
  PageSection,
  StudioComponentNode,
  StudioFrameNode,
  StudioNode,
  UIEventItem,
} from "@workspace/canvas";
import type { BackendNode, Endpoint } from "@/types/canvas";
import { toast } from "sonner";

export function makeStoreStateKey(storeName: string, stateName: string): string {
  return `store:${storeName}:${stateName}`;
}

export function parseInitialHookValue(
  valueType?: string,
  rawInitial?: string,
): unknown {
  const lower = (valueType || "string").trim().toLowerCase();
  if (rawInitial !== undefined && rawInitial.trim() !== "") {
    const trimmed = rawInitial.trim();
    if (trimmed === "null") return null;
    if (trimmed === "undefined") return undefined;

    if (
      (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'"))
    ) {
      return trimmed.slice(1, -1);
    }

    if (["number", "int", "integer", "float", "double"].includes(lower)) {
      const n = Number(trimmed);
      return Number.isFinite(n) ? n : 0;
    }
    if (["boolean", "bool"].includes(lower)) {
      return trimmed === "true";
    }
    if (lower.endsWith("[]") || lower === "array" || lower === "object" || lower === "record") {
      try {
        return JSON.parse(trimmed);
      } catch {
        return lower.endsWith("[]") || lower === "array" ? [] : {};
      }
    }
    return trimmed;
  }

  if (["number", "int", "integer", "float", "double"].includes(lower)) return 0;
  if (["boolean", "bool"].includes(lower)) return false;
  if (lower.endsWith("[]") || lower === "array") return [];
  if (lower === "object" || lower === "record") return {};
  return "";
}

function defaultForFieldType(type?: string, rawDefault?: unknown): unknown {
  if (rawDefault !== undefined) {
    if (typeof rawDefault === "string") {
      return parseInitialHookValue(type, rawDefault);
    }
    return rawDefault;
  }
  return parseInitialHookValue(type, undefined);
}

export function buildInitialPreviewState(params: {
  sections: PageSection[];
  pageNode?: BackendNode | null;
  storeNodes: BackendNode[];
}): Record<string, unknown> {
  const { sections, pageNode, storeNodes } = params;
  const initial: Record<string, unknown> = {};

  for (const store of storeNodes) {
    const storeName = String(store.data?.storeName || store.data?.label || "Store");
    const fields: GlobalStoreField[] = Array.isArray(store.data?.fields)
      ? (store.data.fields as GlobalStoreField[])
      : [];
    for (const f of fields) {
      if (!f.name) continue;
      const val = defaultForFieldType(f.type, f.defaultValue);
      initial[makeStoreStateKey(storeName, f.name)] = val;
      if (!(f.name in initial)) {
        initial[f.name] = val;
      }
    }
  }

  for (const sec of sections) {
    for (const st of sec.states || []) {
      if (!st.name) continue;
      initial[st.name] = defaultForFieldType(st.type, st.defaultValue);
    }
    for (const st of sec.stateObjects || []) {
      if (!st.name) continue;
      const isHook = st.sourceType === "hook" || Boolean(st.hookId);
      const val = defaultForFieldType(st.type, st.defaultValue);
      if (!isHook && st.storeName) {
        const key = makeStoreStateKey(st.storeName, st.name);
        if (!(key in initial) || st.defaultValue !== undefined) {
          initial[key] = val;
        }
      }
      if (!(st.name in initial) || st.defaultValue !== undefined) {
        initial[st.name] = val;
      }
    }
    for (const h of sec.localHooks || []) {
      if ((h.hookType === "useState" || h.hookType === "useReducer") && h.name) {
        initial[h.name] = parseInitialHookValue(h.valueType, h.initialValue);
      }
    }
  }

  const pageLocalHooks: HookItem[] = Array.isArray(pageNode?.data?.localHooks)
    ? (pageNode!.data.localHooks as HookItem[])
    : [];
  for (const h of pageLocalHooks) {
    if ((h.hookType === "useState" || h.hookType === "useReducer") && h.name) {
      if (!(h.name in initial)) {
        initial[h.name] = parseInitialHookValue(h.valueType, h.initialValue);
      }
    }
  }

  for (const p of pageNode?.data?.pathParams || []) {
    if (p.name && !(p.name in initial)) {
      initial[p.name] = p.defaultValue ?? "";
    }
  }
  for (const q of pageNode?.data?.queryParams || []) {
    if (q.name && !(q.name in initial)) {
      initial[q.name] = q.defaultValue ?? "";
    }
  }

  return initial;
}

export function getPreviewStateValue(
  stateValues: Record<string, unknown>,
  stateName: string,
  storeName?: string,
): unknown {
  if (!stateName) return undefined;
  if (storeName) {
    const storeKey = makeStoreStateKey(storeName, stateName);
    if (storeKey in stateValues) {
      return stateValues[storeKey];
    }
  }
  return stateValues[stateName];
}

export function applyPreviewStateUpdate(
  prev: Record<string, unknown>,
  stateName: string,
  nextValueOrUpdater: unknown | ((current: unknown) => unknown),
  storeName?: string,
): Record<string, unknown> {
  if (!stateName) return prev;
  const current = getPreviewStateValue(prev, stateName, storeName);
  const nextVal =
    typeof nextValueOrUpdater === "function"
      ? (nextValueOrUpdater as (cur: unknown) => unknown)(current)
      : nextValueOrUpdater;

  const next = { ...prev, [stateName]: nextVal };
  if (storeName) {
    next[makeStoreStateKey(storeName, stateName)] = nextVal;
  } else {
    const suffix = `:${stateName}`;
    for (const k of Object.keys(prev)) {
      if (k.startsWith("store:") && k.endsWith(suffix)) {
        next[k] = nextVal;
      }
    }
  }
  return next;
}

function splitNormalizedFieldPath(fieldPath?: string): string[] {
  if (!fieldPath) return [];
  return fieldPath
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .filter(Boolean);
}

export function readNestedFieldPath(obj: unknown, fieldPath?: string): unknown {
  if (!fieldPath) return obj;
  const parts = splitNormalizedFieldPath(fieldPath);
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(part);
      cur = Number.isInteger(idx) ? cur[idx] : undefined;
    } else if (typeof cur === "object") {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

export function writeNestedFieldPath(
  obj: unknown,
  fieldPath: string,
  nextValue: unknown,
): unknown {
  const parts = splitNormalizedFieldPath(fieldPath);
  if (parts.length === 0) return obj;

  const setAt = (cur: unknown, depth: number): unknown => {
    const key = parts[depth]!;
    const isLast = depth === parts.length - 1;
    const numIdx = Number(key);
    const isIndex = /^\d+$/.test(key) && Number.isInteger(numIdx) && numIdx >= 0;

    if (Array.isArray(cur) || (cur === undefined && isIndex)) {
      const nextArr = Array.isArray(cur) ? [...cur] : [];
      if (isIndex) {
        nextArr[numIdx] = isLast ? nextValue : setAt(nextArr[numIdx], depth + 1);
      }
      return nextArr;
    }

    const baseObj: Record<string, unknown> =
      cur && typeof cur === "object" && !Array.isArray(cur)
        ? { ...(cur as Record<string, unknown>) }
        : {};
    baseObj[key] = isLast ? nextValue : setAt(baseObj[key], depth + 1);
    return baseObj;
  };

  return setAt(obj, 0);
}

function parseScalarLiteral(raw: string): unknown {
  const s = raw.trim();
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    return s.slice(1, -1);
  }
  if (s === "true") return true;
  if (s === "false") return false;
  if (s === "null") return null;
  if (s === "undefined") return undefined;
  if (/^-?\d+(?:\.\d+)?$/.test(s)) return Number(s);
  return undefined;
}

export function evaluatePreviewExpression(
  expr: string,
  stateValues: Record<string, unknown>,
  localVars?: Record<string, unknown>,
): unknown {
  const trimmed = expr.trim();
  if (!trimmed) return undefined;

  if (trimmed.includes("&&")) {
    const parts = trimmed.split("&&");
    return parts.every((p) =>
      Boolean(evaluatePreviewExpression(p, stateValues, localVars)),
    );
  }
  if (trimmed.includes("||")) {
    const parts = trimmed.split("||");
    return parts.some((p) =>
      Boolean(evaluatePreviewExpression(p, stateValues, localVars)),
    );
  }

  const cmpMatch = trimmed.match(
    /^(.+?)\s*(===|!==|==|!=|>=|<=|>|<)\s*(.+)$/,
  );
  if (cmpMatch?.[1] && cmpMatch[2] && cmpMatch[3]) {
    const lhs = evaluatePreviewExpression(cmpMatch[1], stateValues, localVars);
    const rhs = evaluatePreviewExpression(cmpMatch[3], stateValues, localVars);
    switch (cmpMatch[2]) {
      case "===":
        return lhs === rhs;
      case "!==":
        return lhs !== rhs;
      case "==":
        return lhs == rhs;
      case "!=":
        return lhs != rhs;
      case ">":
        return Number(lhs) > Number(rhs);
      case ">=":
        return Number(lhs) >= Number(rhs);
      case "<":
        return Number(lhs) < Number(rhs);
      case "<=":
        return Number(lhs) <= Number(rhs);
    }
  }

  if (trimmed.startsWith("!")) {
    return !Boolean(
      evaluatePreviewExpression(trimmed.slice(1), stateValues, localVars),
    );
  }

  const scalar = parseScalarLiteral(trimmed);
  if (scalar !== undefined || trimmed === "undefined" || trimmed === "null") {
    return scalar;
  }

  const normalizedPath = trimmed.replace(/\[(\d+)\]/g, ".$1");
  if (/^[A-Za-z_$][A-Za-z0-9_$.]*$/.test(normalizedPath)) {
    const [head, ...rest] = normalizedPath.split(".");
    if (head) {
      if (localVars && head in localVars) {
        return rest.length > 0
          ? readNestedFieldPath(localVars[head], rest.join("."))
          : localVars[head];
      }
      if (head in stateValues) {
        return rest.length > 0
          ? readNestedFieldPath(stateValues[head], rest.join("."))
          : stateValues[head];
      }
    }
  }

  return undefined;
}

export function collectBoundStateKeysInSection(
  studioRoot: StudioFrameNode,
  sectionId?: string,
): Set<string> {
  const keys = new Set<string>();
  const visit = (node: StudioNode, curSecId?: string) => {
    const activeSecId =
      node.nodeType === "frame" && node.sectionId ? node.sectionId : curSecId;
    if (node.nodeType === "component" && (!sectionId || activeSecId === sectionId)) {
      const valB = node.bindings?.value;
      if (valB?.kind === "state" && valB.stateName) keys.add(valB.stateName);
      if (node.valueStateName) keys.add(node.valueStateName);
    }
    if (node.nodeType === "frame") {
      node.children.forEach((c) => visit(c, activeSecId));
    } else if (node.nodeType === "component" && node.slots) {
      Object.values(node.slots).forEach((sf) => visit(sf, activeSecId));
    }
  };
  visit(studioRoot);
  return keys;
}

function resolveStoreNameByNodeId(
  allNodes: BackendNode[],
  storeNodeId?: string,
): string | undefined {
  if (!storeNodeId) return undefined;
  const node = allNodes.find((n) => n.id === storeNodeId);
  return (node?.data?.storeName || node?.data?.label) as string | undefined;
}

/**
 * Studio Preview runs against in-memory canvas JSON and raw TypeScript strings
 * before Next.js compilation (exported apps import compiled `@workspace/transformers`
 * directly). Because browsers cannot execute TypeScript syntax natively—and we avoid
 * bundling the full `typescript` compiler in this client module—this lightweight
 * stripper removes variable annotations, `interface`/`type` declarations, postfix `!`,
 * and `as T` assertions so transformer bodies can run dynamically in preview.
 */
function stripTypeScriptAnnotations(code: string): string {
  let out = "";
  let i = 0;
  const len = code.length;

  const skipQuoted = (quote: string): string => {
    let chunk = quote;
    i++;
    while (i < len) {
      const ch = code[i]!;
      chunk += ch;
      if (ch === "\\" && i + 1 < len) {
        i++;
        chunk += code[i]!;
        i++;
        continue;
      }
      if (ch === quote) {
        i++;
        break;
      }
      i++;
    }
    return chunk;
  };

  while (i < len) {
    const ch = code[i]!;
    if (ch === '"' || ch === "'" || ch === "`") {
      out += skipQuoted(ch);
      continue;
    }
    if (ch === "/" && code[i + 1] === "/") {
      const nl = code.indexOf("\n", i);
      const end = nl === -1 ? len : nl + 1;
      out += code.slice(i, end);
      i = end;
      continue;
    }
    if (ch === "/" && code[i + 1] === "*") {
      const close = code.indexOf("*/", i + 2);
      const end = close === -1 ? len : close + 2;
      out += code.slice(i, end);
      i = end;
      continue;
    }

    // Match `const|let|var <ident>: <type> (=|;)`
    const declMatch = code.slice(i).match(/^(const|let|var)\b(\s+)([A-Za-z_$][A-Za-z0-9_$]*)(\s*):/);
    if (declMatch && (i === 0 || !/[A-Za-z0-9_$]/.test(code[i - 1]!))) {
      out += `${declMatch[1]}${declMatch[2]}${declMatch[3]}`;
      i += declMatch[0].length;
      let angle = 0;
      let paren = 0;
      let bracket = 0;
      let brace = 0;
      while (i < len) {
        const c = code[i]!;
        if (c === '"' || c === "'" || c === "`") {
          skipQuoted(c);
          continue;
        }
        if (c === "<") angle++;
        else if (c === ">" && angle > 0) angle--;
        else if (c === "(") paren++;
        else if (c === ")" && paren > 0) paren--;
        else if (c === "[") bracket++;
        else if (c === "]" && bracket > 0) bracket--;
        else if (c === "{") brace++;
        else if (c === "}" && brace > 0) brace--;
        else if (angle === 0 && paren === 0 && bracket === 0 && brace === 0 && (c === "=" || c === ";")) {
          out += " ";
          break;
        }
        i++;
      }
      continue;
    }

    // Strip TypeScript postfix non-null assertions (`x!`, `arr[i]!`, `fn()!`) when not `!=`
    if (
      ch === "!" &&
      code[i + 1] !== "=" &&
      out.length > 0 &&
      /[A-Za-z0-9_$\]\)]/.test(out[out.length - 1]!)
    ) {
      i++;
      continue;
    }

    out += ch;
    i++;
  }

  return out
    .replace(/\binterface\s+[A-Za-z_$][A-Za-z0-9_$]*\s*\{[^}]*\}\s*/g, "")
    .replace(/\btype\s+[A-Za-z_$][A-Za-z0-9_$]*\s*=[^;]+;\s*/g, "")
    .replace(/\s+\bas\s+[A-Za-z_$][A-Za-z0-9_$.<>[\]|&\s]*?(?=[,;)\]}\n])/g, "");
}

function resolveTransformerNode(
  allNodes: BackendNode[],
  step: FrontendActionStepDraft,
): BackendNode | undefined {
  const direct = allNodes.find(
    (n) =>
      n.id === step.transformerNodeId ||
      n.id === step.transformerRefNodeId ||
      (n.type === "transformer_ref" && n.data?.transformerRef === step.transformerNodeId) ||
      (n.type === "transformer" &&
        ((step.transformerName &&
          (n.data?.functionName === step.transformerName || n.data?.label === step.transformerName)) ||
          (step.functionRef?.name && n.data?.functionName === step.functionRef.name))),
  );
  if (direct?.type === "transformer_ref" && direct.data?.transformerRef) {
    return allNodes.find((n) => n.id === direct.data?.transformerRef) ?? direct;
  }
  return direct;
}

async function executePreviewTransformerCode(
  code: string,
  inputs: Record<string, unknown>,
  isAsync: boolean,
): Promise<{ ok: true; value: unknown } | { ok: false }> {
  const argNames = Object.keys(inputs);
  const argValues = Object.values(inputs);
  const buildRunner = (body: string) => {
    const wrapped = isAsync ? `return (async () => {\n${body}\n})();` : body;
    return new Function(...argNames, wrapped) as (...args: unknown[]) => unknown;
  };

  let runner: ((...args: unknown[]) => unknown) | undefined;
  try {
    runner = buildRunner(code);
  } catch {
    try {
      runner = buildRunner(stripTypeScriptAnnotations(code));
    } catch {
      return { ok: false };
    }
  }

  try {
    const res = runner(...argValues);
    const awaited = isAsync ? await res : res;
    return { ok: true, value: awaited };
  } catch {
    return { ok: false };
  }
}

function readCookieValue(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  const match = document.cookie
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${encodeURIComponent(name)}=`) || c.startsWith(`${name}=`));
  if (!match) return undefined;
  const eq = match.indexOf("=");
  return eq >= 0 ? decodeURIComponent(match.slice(eq + 1)) : undefined;
}

export interface PreviewActionExecutionParams {
  action: UIEventItem;
  sectionId?: string;
  studioRoot: StudioFrameNode;
  sections: PageSection[];
  allNodes: BackendNode[];
  endpoints: (Endpoint & { nodeId: string })[];
  initialDefaults: Record<string, unknown>;
  getStateSnapshot: () => Record<string, unknown>;
  setStateValue: (
    stateName: string,
    valueOrUpdater: unknown | ((cur: unknown) => unknown),
    storeName?: string,
  ) => void;
  eventPayload?: {
    value?: unknown;
    checked?: boolean;
    row?: unknown;
    extra?: Record<string, unknown>;
  };
  onNavigateRoute?: (href: string) => void;
}

export async function executePreviewActionItem(
  params: PreviewActionExecutionParams,
): Promise<void> {
  const {
    action,
    sectionId,
    studioRoot,
    sections,
    allNodes,
    endpoints,
    initialDefaults,
    getStateSnapshot,
    setStateValue,
    eventPayload,
    onNavigateRoute,
  } = params;

  const stepResponses: Record<string, unknown> = {};
  const localVars: Record<string, unknown> = {
    ...(eventPayload?.extra || {}),
    ...(eventPayload?.row !== undefined ? { row: eventPayload.row } : {}),
  };
  let aborted = false;

  const resolveSource = (source?: FrontendFieldSource): unknown => {
    if (!source) return undefined;
    const snap = getStateSnapshot();
    switch (source.kind) {
      case "literal":
        return source.value;
      case "state_var": {
        const sName =
          source.storeName || resolveStoreNameByNodeId(allNodes, source.storeNodeId);
        const base = getPreviewStateValue(snap, source.stateKey, sName);
        return source.fieldPath ? readNestedFieldPath(base, source.fieldPath) : base;
      }
      case "prev_response": {
        const resp = stepResponses[source.stepId];
        return source.fieldPath ? readNestedFieldPath(resp, source.fieldPath) : resp;
      }
      case "event_target": {
        const extra = eventPayload?.extra as
          | {
              targetId?: string;
              targetText?: string;
              dataset?: Record<string, string>;
              tagName?: string;
            }
          | undefined;
        if (source.propPath === "checked") return eventPayload?.checked;
        if (source.propPath === "value") {
          return eventPayload?.value ?? extra?.dataset?.value ?? extra?.targetText;
        }
        if (source.propPath === "textContent" || source.propPath === "targetText") {
          return extra?.targetText ?? eventPayload?.value;
        }
        if (source.propPath === "id" || source.propPath === "targetId") {
          return extra?.targetId;
        }
        if (source.propPath === "tagName") {
          return extra?.tagName;
        }
        if (source.propPath?.startsWith("dataset.")) {
          const key = source.propPath.slice("dataset.".length);
          return extra?.dataset?.[key];
        }
        if (source.propPath) {
          return readNestedFieldPath(extra, source.propPath) ?? eventPayload?.value;
        }
        return eventPayload?.value ?? extra?.dataset?.value ?? extra?.targetText;
      }
      case "user_input":
        return getPreviewStateValue(snap, source.fieldName);
      case "route_param":
      case "query_param":
        return getPreviewStateValue(snap, source.paramName);
      case "local_storage":
        try {
          return typeof window !== "undefined"
            ? window.localStorage.getItem(source.key)
            : undefined;
        } catch {
          return undefined;
        }
      case "session_storage":
        try {
          return typeof window !== "undefined"
            ? window.sessionStorage.getItem(source.key)
            : undefined;
        } catch {
          return undefined;
        }
      case "cookie":
        return readCookieValue(source.cookieName);
      case "auth_token":
        try {
          if (typeof window !== "undefined") {
            const tok =
              window.localStorage.getItem("auth_token") ||
              window.sessionStorage.getItem("auth_token") ||
              readCookieValue("better-auth.session_token");
            if (tok) return tok.startsWith("Bearer ") ? tok : `Bearer ${tok}`;
          }
        } catch {
          // ignore
        }
        return undefined;
      case "realtime_payload":
        return source.fieldPath
          ? readNestedFieldPath(eventPayload?.extra, source.fieldPath)
          : eventPayload?.extra;
    }
  };

  const applyMutation = (opts: {
    stateName?: string;
    storeName?: string;
    storeNodeId?: string;
    actionName?: string;
    nextValRaw: unknown;
  }) => {
    const fKey = opts.stateName;
    if (!fKey) return;
    const resolvedStore =
      opts.storeName || resolveStoreNameByNodeId(allNodes, opts.storeNodeId);
    const op = opts.actionName || "set";

    setStateValue(
      fKey,
      (prevVal: unknown) => {
        if (op === "toggle") return !prevVal;
        if (op === "increment" || op === "add") {
          return (Number(prevVal) || 0) + (Number(opts.nextValRaw) || 1);
        }
        if (op === "decrement" || op === "subtract") {
          return (Number(prevVal) || 0) - (Number(opts.nextValRaw) || 1);
        }
        if (op === "append") {
          return Array.isArray(prevVal)
            ? [...prevVal, opts.nextValRaw]
            : `${String(prevVal ?? "")}${String(opts.nextValRaw ?? "")}`;
        }
        if (op === "prepend") {
          return Array.isArray(prevVal)
            ? [opts.nextValRaw, ...prevVal]
            : `${String(opts.nextValRaw ?? "")}${String(prevVal ?? "")}`;
        }
        if (op === "pop") {
          return Array.isArray(prevVal) ? prevVal.slice(0, -1) : prevVal;
        }
        if (op === "reset" || op === "clear") {
          if (Array.isArray(prevVal)) return [];
          if (typeof prevVal === "number") return 0;
          if (typeof prevVal === "boolean") return false;
          return "";
        }
        return opts.nextValRaw !== undefined ? opts.nextValRaw : prevVal;
      },
      resolvedStore,
    );
  };

  // Apply direct storeActionBindings only when actionSteps does not already define state mutations.
  const hasStepStateMutations = Boolean(
    action.actionSteps?.some((s) => s.type === "state_mutation"),
  );
  const storeBindings =
    action.storeActionBindings && action.storeActionBindings.length > 0
      ? action.storeActionBindings
      : action.storeActionBinding
        ? [action.storeActionBinding]
        : [];
  if (!hasStepStateMutations) {
    for (const sb of storeBindings) {
      if (
        (action.actionSteps?.length ?? 0) > 0 &&
        (sb.updateSource === "response" || sb.updateSource === "response_property")
      ) {
        continue;
      }
      const fieldName = sb.targetFieldName || sb.actionName;
      if (fieldName) {
        applyMutation({
          stateName: fieldName,
          storeName: sb.storeName,
          storeNodeId: sb.storeNodeId,
          actionName: sb.actionType || sb.actionName || "set",
          nextValRaw: eventPayload?.value,
        });
      }
    }
  }

  const runSteps = async (steps: FrontendActionStepDraft[]): Promise<void> => {
    for (const step of steps) {
      if (aborted) return;

      switch (step.type) {
        case "state_mutation": {
          const val = resolveSource(step.stateValueSource);
          const targetKind = step.stateTargetKind;
          applyMutation({
            stateName: step.stateKey,
            storeName:
              targetKind === "store"
                ? resolveStoreNameByNodeId(allNodes, step.stateStoreNodeId)
                : undefined,
            storeNodeId: targetKind === "store" ? step.stateStoreNodeId : undefined,
            actionName: step.stateActionName || step.stateUpdateType || "set",
            nextValRaw: val,
          });
          break;
        }

        case "hook_call": {
          const val = resolveSource(step.hookValueSource);
          const setter = step.hookSetterName?.trim();
          const derivedName = setter?.startsWith("set") && setter.length > 3
            ? setter.charAt(3).toLowerCase() + setter.slice(4)
            : step.hookName;
          if (derivedName) {
            applyMutation({
              stateName: derivedName,
              actionName: step.hookCallMode === "dispatch" ? step.hookActionName : "set",
              nextValRaw: val,
            });
          }
          break;
        }

        case "define_hook": {
          if (step.defineHookVarName) {
            setStateValue(
              step.defineHookVarName,
              parseInitialHookValue(
                step.defineHookValueType,
                step.defineHookInitialValue,
              ),
            );
          }
          break;
        }

        case "variable": {
          if (step.outputVariable) {
            const val = resolveSource(step.variableSource);
            const op = step.variableOperator || "=";
            const cur = localVars[step.outputVariable];
            if (op === "+=") {
              localVars[step.outputVariable] =
                typeof cur === "number" && typeof val === "number"
                  ? cur + val
                  : `${String(cur ?? "")}${String(val ?? "")}`;
            } else if (op === "-=") {
              localVars[step.outputVariable] = (Number(cur) || 0) - (Number(val) || 0);
            } else if (op === "push") {
              const arr = Array.isArray(cur) ? [...cur] : [];
              arr.push(val);
              localVars[step.outputVariable] = arr;
            } else {
              localVars[step.outputVariable] = val;
            }
          }
          break;
        }

        case "notification": {
          const msg = step.notifyMessage || "Action completed";
          const lvl = step.notifyLevel || "success";
          if (lvl === "error") toast.error(msg);
          else if (lvl === "warning") toast.warning(msg);
          else if (lvl === "info") toast.info(msg);
          else toast.success(msg);
          break;
        }

        case "navigation": {
          let route = step.targetRoute || "/";
          for (const b of step.pathParamBindings || []) {
            const v = resolveSource(b.source);
            if (v !== undefined && v !== null) {
              route = route
                .replace(new RegExp(`\\[${b.paramName}\\]`, "g"), String(v))
                .replace(new RegExp(`:${b.paramName}\\b`, "g"), String(v));
            }
          }
          if (onNavigateRoute) {
            onNavigateRoute(route);
          }
          break;
        }

        case "reset_form": {
          const boundKeys = collectBoundStateKeysInSection(studioRoot, sectionId);
          for (const key of boundKeys) {
            setStateValue(key, key in initialDefaults ? initialDefaults[key] : "");
          }
          break;
        }

        case "browser_storage": {
          if (typeof window === "undefined") break;
          const storage =
            step.storageEngine === "sessionStorage"
              ? window.sessionStorage
              : window.localStorage;
          const op = step.storageOperation || "set";
          const key = step.storageKey || "app_state";
          try {
            if (op === "clear") {
              storage.clear();
            } else if (op === "remove") {
              storage.removeItem(key);
            } else if (op === "toggle") {
              const cur = storage.getItem(key) === "true";
              storage.setItem(key, String(!cur));
            } else if (op === "append") {
              const val = resolveSource(step.storageValueSource);
              let arr: unknown[] = [];
              try {
                const parsed = JSON.parse(storage.getItem(key) || "[]");
                if (Array.isArray(parsed)) arr = parsed;
              } catch {
                arr = [];
              }
              arr.push(val);
              storage.setItem(key, JSON.stringify(arr));
            } else {
              const val = resolveSource(step.storageValueSource);
              storage.setItem(
                key,
                typeof val === "object" && val !== null
                  ? JSON.stringify(val)
                  : String(val ?? ""),
              );
            }
          } catch {
            // Ignore storage quota / security errors in preview
          }
          break;
        }

        case "transform": {
          const inputs: Record<string, unknown> = {};
          for (const b of step.transformBindings || []) {
            inputs[b.argName] = resolveSource(b.source);
          }
          const trNode = resolveTransformerNode(allNodes, step);
          const rawCode = typeof trNode?.data?.code === "string" ? trNode.data.code.trim() : "";
          let out: unknown = { ...inputs };
          if (rawCode) {
            const execResult = await executePreviewTransformerCode(
              rawCode,
              inputs,
              Boolean(trNode?.data?.isAsync),
            );
            out = execResult.ok ? execResult.value : undefined;
          }
          stepResponses[step.id] = out;
          if (step.outputVariable) localVars[step.outputVariable] = out;
          break;
        }

        case "api_call": {
          const ep = endpoints.find((e) => e.id === step.endpointId);
          const svcNode = step.serviceNodeId
            ? allNodes.find((n) => n.id === step.serviceNodeId)
            : ep
              ? allNodes.find((n) => n.id === ep.nodeId)
              : undefined;
          const port = svcNode?.data?.port || "4000";
          const rawPath = ep?.name || "/api/endpoint";
          let url = rawPath.startsWith("http")
            ? rawPath
            : `http://localhost:${port}${rawPath.startsWith("/") ? rawPath : `/${rawPath}`}`;
          const method = (ep?.type || "POST").toUpperCase();
          const headers: Record<string, string> = { "Content-Type": "application/json" };
          const body: Record<string, unknown> = {};
          const qp = new URLSearchParams();

          for (const b of step.requestBindings || []) {
            if (!b.targetField) continue;
            const v = resolveSource(b.source);
            if (b.slot === "header" && v !== undefined) {
              headers[b.targetField] = String(v);
            } else if (b.slot === "path_param" && v !== undefined) {
              url = url
                .replace(`:${b.targetField}`, encodeURIComponent(String(v)))
                .replace(`{${b.targetField}}`, encodeURIComponent(String(v)));
            } else if (b.slot === "query_param" && v !== undefined) {
              qp.set(b.targetField, String(v));
            } else if (b.slot === "body" && v !== undefined) {
              body[b.targetField] = v;
            }
          }
          const qs = qp.toString();
          if (qs) url += (url.includes("?") ? "&" : "?") + qs;

          if (step.enableOnExecuting !== false && step.onExecutingSteps?.length) {
            await runSteps(step.onExecutingSteps);
          }

          let succeeded = false;
          let responseData: unknown = undefined;
          let errorMsg = "";

          const isTestEnv =
            typeof process !== "undefined" && process.env?.NODE_ENV === "test";
          const canAttemptFetch =
            typeof fetch === "function" && (!isTestEnv || Boolean(Reflect.get(fetch, "mock")));

          if (canAttemptFetch) {
            try {
              const res = await fetch(url, {
                method,
                headers,
                ...(method !== "GET" && method !== "HEAD" && Object.keys(body).length > 0
                  ? { body: JSON.stringify(body) }
                  : {}),
              });
              const parsed = await res.json().catch(() => null);
              if (res.ok) {
                succeeded = true;
                responseData = parsed ?? { ok: true };
              } else {
                errorMsg =
                  (parsed && typeof parsed === "object" && "message" in parsed
                    ? String((parsed as { message: unknown }).message)
                    : "") || `HTTP ${res.status}`;
                responseData = parsed;
              }
            } catch {
              // Backend service offline -> fall through to endpoint simulation output
            }
          }

          if (!succeeded && !errorMsg) {
            if (ep?.simulationOutput !== undefined) {
              responseData = JSON.parse(JSON.stringify(ep.simulationOutput));
            } else if (ep?.responseBody?.rawJson) {
              try {
                responseData = JSON.parse(ep.responseBody.rawJson);
              } catch {
                responseData = { success: true, ...body };
              }
            } else {
              responseData = { success: true, ...body };
            }
            succeeded = true;
          }

          stepResponses[step.id] = responseData;
          if (succeeded) {
            if (step.enableOnSuccess !== false && step.onSuccessSteps?.length) {
              await runSteps(step.onSuccessSteps);
            }
          } else {
            localVars.error = errorMsg;
            if (step.enableOnError !== false && step.onErrorSteps?.length) {
              await runSteps(step.onErrorSteps);
            } else {
              toast.error(errorMsg || "Request failed");
            }
          }
          break;
        }

        case "auth": {
          const op = step.authOperation || "signInWithEmail";
          if (step.enableOnExecuting !== false && step.onExecutingSteps?.length) {
            await runSteps(step.onExecutingSteps);
          }

          if (op === "signOut") {
            try {
              if (typeof window !== "undefined") {
                window.localStorage.removeItem("auth_token");
              }
            } catch {
              // ignore
            }
            if (step.authOutputVariable) {
              setStateValue(step.authOutputVariable, null);
            }
            stepResponses[step.id] = { signedOut: true };
            if (step.enableOnSuccess !== false && step.onSuccessSteps?.length) {
              await runSteps(step.onSuccessSteps);
            }
            break;
          }

          const emailVal = step.authEmailSource
            ? resolveSource(step.authEmailSource)
            : getPreviewStateValue(getStateSnapshot(), "email");
          const passVal = step.authPasswordSource
            ? resolveSource(step.authPasswordSource)
            : getPreviewStateValue(getStateSnapshot(), "password");
          const nameVal = step.authNameSource
            ? resolveSource(step.authNameSource)
            : getPreviewStateValue(getStateSnapshot(), "name");

          const isEmailAuth =
            op === "signInWithEmail" ||
            op === "signUpWithEmail" ||
            op === "signInEmail" ||
            op === "signUpEmail";

          if (isEmailAuth && (!String(emailVal ?? "").trim() || !String(passVal ?? "").trim())) {
            const err = "Email and password are required";
            localVars.error = err;
            stepResponses[step.id] = { error: err };
            if (step.enableOnError !== false && step.onErrorSteps?.length) {
              await runSteps(step.onErrorSteps);
            } else {
              toast.error(err);
            }
            break;
          }

          const userObj = {
            id: "user_preview_1",
            email: String(emailVal || "user@example.com"),
            name: String(nameVal || "Preview User"),
          };
          const authPayload = { user: userObj, session: { id: "sess_preview_1" } };
          try {
            if (typeof window !== "undefined") {
              window.localStorage.setItem("auth_token", "Bearer preview-session-token");
            }
          } catch {
            // ignore
          }
          if (step.authOutputVariable) {
            setStateValue(step.authOutputVariable, authPayload);
          }
          stepResponses[step.id] = { data: authPayload, ...authPayload };
          if (step.enableOnSuccess !== false && step.onSuccessSteps?.length) {
            await runSteps(step.onSuccessSteps);
          }
          break;
        }

        case "condition": {
          const ok = step.conditionExpr
            ? Boolean(
                evaluatePreviewExpression(
                  step.conditionExpr,
                  getStateSnapshot(),
                  localVars,
                ),
              )
            : true;
          if (ok && step.thenSteps?.length) {
            await runSteps(step.thenSteps);
          } else if (!ok && step.elseSteps?.length) {
            await runSteps(step.elseSteps);
          }
          break;
        }

        case "loop": {
          const maxIters = Math.min(step.loopMaxIterations ?? 50, 100);
          const iterVar = step.iteratorVariable || "item";
          if (step.loopKind === "for_each") {
            const arr = resolveSource(step.loopSource);
            if (Array.isArray(arr) && step.loopSteps?.length) {
              for (let i = 0; i < Math.min(arr.length, maxIters); i++) {
                if (aborted) break;
                localVars[iterVar] = arr[i];
                localVars[`${iterVar}Idx`] = i;
                await runSteps(step.loopSteps);
              }
            }
          } else if (step.loopKind === "for" && step.loopSteps?.length) {
            const start = step.loopForStart ?? 0;
            const end = step.loopForEnd ?? 0;
            const delta = step.loopForStep || 1;
            let count = 0;
            for (let i = start; delta > 0 ? i < end : i > end; i += delta) {
              if (aborted || count >= maxIters) break;
              localVars[iterVar] = i;
              await runSteps(step.loopSteps);
              count += 1;
            }
          }
          break;
        }

        case "try_catch": {
          try {
            if (step.trySteps?.length) await runSteps(step.trySteps);
          } catch (err) {
            if (step.catchErrorVariable) {
              localVars[step.catchErrorVariable] =
                err instanceof Error ? err.message : String(err);
            }
            if (step.catchSteps?.length) await runSteps(step.catchSteps);
          }
          break;
        }

        case "parallel": {
          const branches = step.parallelBranches || [];
          const tasks = branches.map((b) => runSteps(b.steps || []));
          if (step.failureMode === "allSettled") {
            await Promise.allSettled(tasks);
          } else {
            await Promise.all(tasks);
          }
          break;
        }

        case "early_return": {
          aborted = true;
          return;
        }

        case "update_query_params": {
          const updates =
            step.queryParamsUpdates && step.queryParamsUpdates.length > 0
              ? step.queryParamsUpdates
              : step.queryParamKey
                ? [
                    {
                      key: step.queryParamKey,
                      mode: step.queryParamMode || "set",
                      valueSource: step.queryParamValueSource,
                    },
                  ]
                : [];
          for (const u of updates) {
            if (u.mode === "remove") {
              setStateValue(u.key, undefined);
            } else if (u.mode === "toggle") {
              const v = resolveSource(u.valueSource);
              setStateValue(u.key, (cur: unknown) => (cur === v ? undefined : v));
            } else {
              setStateValue(u.key, resolveSource(u.valueSource));
            }
          }
          break;
        }

        default:
          break;
      }
    }
  };

  if (action.actionSteps && action.actionSteps.length > 0) {
    await runSteps(action.actionSteps);
  } else if (action.url && (!storeBindings || storeBindings.length === 0)) {
    toast.info(`Triggered ${action.name || action.event}: ${action.method || "POST"} ${action.url}`);
  }

  // Fallback for sections that define hook variable names matching action name conventions
  void sections;
}
