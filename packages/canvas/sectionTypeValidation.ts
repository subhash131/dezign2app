import type {
  BackendNode,
  Endpoint,
  GlobalStoreField,
  PageSection,
  PageStateObject,
  SectionComponentBinding,
  UIEventItem,
} from "./types";

export interface SectionTypeMismatch {
  sectionId: string;
  sectionName: string;
  kind: "state" | "component" | "action";
  itemId?: string;
  itemName?: string;
  stepId?: string;
  expected?: string;
  actual?: string;
  message: string;
}

const PRIMITIVE_OR_BUILTIN_TYPES = new Set([
  "string",
  "number",
  "boolean",
  "unknown",
  "any",
  "void",
  "null",
  "undefined",
  "never",
  "date",
  "object",
  "array",
  "json",
]);

const UNTYPED_GENERIC_TYPES = new Set([
  "array",
  "unknown",
  "unknown[]",
  "any",
  "any[]",
  "object",
  "object[]",
]);

function normalizeTypeString(rawType: string | undefined, isArray?: boolean): string {
  const trimmed = (rawType || "").trim();
  if (!trimmed) return "";
  if (isArray && !trimmed.endsWith("[]") && trimmed.toLowerCase() !== "array") {
    return `${trimmed}[]`;
  }
  return trimmed;
}

function normalizeTypeKey(rawType: string | undefined): string {
  return (rawType || "").trim().replace(/\[\]$/, "").trim().toLowerCase();
}

function collectKnownTypes(allNodes: readonly BackendNode[]): {
  knownTypeIds: Set<string>;
  knownTypeNames: Set<string>;
} {
  const knownTypeIds = new Set<string>();
  const knownTypeNames = new Set<string>();

  for (const n of allNodes) {
    if (n.type === "types" && Array.isArray(n.data?.types)) {
      for (const item of n.data.types as Array<{ id?: string; name?: string }>) {
        if (item?.id) knownTypeIds.add(item.id);
        if (item?.name) knownTypeNames.add(item.name.trim().toLowerCase());
      }
    } else if (n.type === "entity" || n.type === "redis_schema" || n.type === "redis-cache") {
      knownTypeIds.add(`type-entity-${n.id}`);
      const lbl = String(n.data?.label || "").trim().toLowerCase();
      const tbl = String(n.data?.tableName || "").trim().toLowerCase();
      if (lbl) knownTypeNames.add(lbl);
      if (tbl) {
        knownTypeNames.add(tbl);
        if (tbl.endsWith("s") && tbl.length > 3) knownTypeNames.add(tbl.slice(0, -1));
      }
    }
  }

  return { knownTypeIds, knownTypeNames };
}

function findBackingStoreField(
  st: PageStateObject,
  allNodes: readonly BackendNode[],
): { storeName: string; field: GlobalStoreField } | undefined {
  const storeId = st.storeId || st.storeNodeId;
  const storeNameKey = (st.storeName || "").trim().toLowerCase();
  const storeNode = storeId
    ? allNodes.find((n) => n.id === storeId && n.type === "state_store")
    : storeNameKey
      ? allNodes.find(
          (n) =>
            n.type === "state_store" &&
            String(n.data?.storeName || n.data?.label || "")
              .trim()
              .toLowerCase() === storeNameKey,
        )
      : undefined;

  if (!storeNode || !Array.isArray(storeNode.data?.fields)) return undefined;
  const fields = storeNode.data.fields as GlobalStoreField[];
  const targetFieldId = st.fieldId || st.storeFieldId;
  const stateNameKey = (st.name || "").trim().toLowerCase();
  const field = targetFieldId
    ? fields.find((f) => f.id === targetFieldId)
    : fields.find((f) => String(f.name || "").trim().toLowerCase() === stateNameKey);
  if (!field) return undefined;

  return {
    storeName: String(storeNode.data?.storeName || storeNode.data?.label || storeNode.id),
    field,
  };
}

function findLinkedEndpoint(
  step: Record<string, unknown>,
  allNodes: readonly BackendNode[],
): Endpoint | undefined {
  const endpointId = typeof step.endpointId === "string" ? step.endpointId : undefined;
  const serviceNodeId = typeof step.serviceNodeId === "string" ? step.serviceNodeId : undefined;
  const route = typeof step.route === "string" ? step.route.trim() : undefined;
  const method = typeof step.method === "string" ? step.method.trim().toUpperCase() : undefined;

  const serviceNodes = serviceNodeId
    ? allNodes.filter((n) => n.id === serviceNodeId)
    : allNodes.filter((n) => n.type === "service" || n.type === "serverless" || n.type === "api_gateway");

  for (const svc of serviceNodes) {
    const eps = Array.isArray(svc.data?.endpoints) ? (svc.data.endpoints as Endpoint[]) : [];
    for (const ep of eps) {
      if (endpointId && ep.id === endpointId) return ep;
      if (route && ep.name?.trim() === route && (!method || (ep.type || "GET").toUpperCase() === method)) {
        return ep;
      }
    }
  }
  return undefined;
}

function hasAnySourceConfigured(src: unknown): boolean {
  if (!src || typeof src !== "object") return false;
  const s = src as Record<string, unknown>;
  return typeof s.kind === "string" && s.kind.trim().length > 0;
}

export function getActionStepTypeMismatches(
  steps: readonly unknown[],
  allNodes: readonly BackendNode[],
  options?: {
    sectionId?: string;
    sectionName?: string;
    actionId?: string;
    actionName?: string;
    hasPriorProducerStep?: boolean;
    localHooks?: ReadonlyArray<{
      id?: string;
      name?: string;
      hookType?: string;
      valueType?: string;
      setterName?: string;
    }>;
  },
): SectionTypeMismatch[] {
  const mismatches: SectionTypeMismatch[] = [];
  const sectionId = options?.sectionId || "";
  const sectionName = options?.sectionName || "";
  const actionId = options?.actionId;
  const actionName = options?.actionName || "action";
  let sawProducerStep = Boolean(options?.hasPriorProducerStep);

  const sorted = [...steps].sort((a, b) => {
    const ao = typeof (a as Record<string, unknown>)?.order === "number" ? ((a as Record<string, unknown>).order as number) : 0;
    const bo = typeof (b as Record<string, unknown>)?.order === "number" ? ((b as Record<string, unknown>).order as number) : 0;
    return ao - bo;
  });

  for (const rawStep of sorted) {
    if (!rawStep || typeof rawStep !== "object") continue;
    const step = rawStep as Record<string, unknown>;
    const stepType = typeof step.type === "string" ? step.type : "";
    const stepId = typeof step.id === "string" ? step.id : undefined;

    if (stepType === "api_call") {
      const ep = findLinkedEndpoint(step, allNodes);
      if (ep) {
        const pathParams = ep.pathParams || [];
        const bindings = (step.paramBindings || step.pathParamBindings || {}) as Record<string, unknown>;
        const apiBindings = Array.isArray(step.apiBindings)
          ? (step.apiBindings as Array<{ name?: string; argName?: string; source?: unknown }>)
          : [];
        for (const p of pathParams) {
          if (!p?.name) continue;
          const boundVal = bindings[p.name];
          const apiBinding = apiBindings.find(
            (ab) => ab.name === p.name || ab.argName === p.name,
          );
          const hasDirectVal =
            boundVal !== undefined && boundVal !== null && String(boundVal).trim() !== "";
          const hasApiBinding = apiBinding && hasAnySourceConfigured(apiBinding.source);
          if (!hasDirectVal && !hasApiBinding) {
            mismatches.push({
              sectionId,
              sectionName,
              kind: "action",
              itemId: actionId,
              itemName: actionName,
              stepId,
              expected: p.type || "string",
              actual: "undefined",
              message: `Action "${actionName}" is missing required path param "${p.name}" (${p.type || "string"}) for ${ep.name}.`,
            });
          }
        }
      }
      sawProducerStep = true;
    } else if (stepType === "transform") {
      const tBindings = Array.isArray(step.transformBindings)
        ? (step.transformBindings as Array<{ argName?: string; source?: Record<string, unknown> }>)
        : [];
      for (const b of tBindings) {
        const argLabel = b.argName || "arg";
        if (!hasAnySourceConfigured(b.source)) {
          mismatches.push({
            sectionId,
            sectionName,
            kind: "action",
            itemId: actionId,
            itemName: actionName,
            stepId,
            expected: "string",
            actual: "undefined",
            message: `Action "${actionName}" transform arg "${argLabel}" has no source (passes undefined).`,
          });
        } else if (b.source?.kind === "prev_response" && !sawProducerStep) {
          mismatches.push({
            sectionId,
            sectionName,
            kind: "action",
            itemId: actionId,
            itemName: actionName,
            stepId,
            expected: "string",
            actual: "undefined",
            message: `Action "${actionName}" transform arg "${argLabel}" uses prev_response with no preceding step (passes undefined).`,
          });
        }
      }
      sawProducerStep = true;
    } else if (stepType === "websocket_emit") {
      const wsBindings = Array.isArray(step.websocketBindings)
        ? (step.websocketBindings as Array<{ argName?: string; source?: Record<string, unknown> }>)
        : [];
      for (const b of wsBindings) {
        const argLabel = b.argName || "arg";
        if (!hasAnySourceConfigured(b.source)) {
          mismatches.push({
            sectionId,
            sectionName,
            kind: "action",
            itemId: actionId,
            itemName: actionName,
            stepId,
            expected: "string",
            actual: "undefined",
            message: `Action "${actionName}" websocket arg "${argLabel}" has no source (passes undefined).`,
          });
        } else if (b.source?.kind === "prev_response" && !sawProducerStep) {
          mismatches.push({
            sectionId,
            sectionName,
            kind: "action",
            itemId: actionId,
            itemName: actionName,
            stepId,
            expected: "string",
            actual: "undefined",
            message: `Action "${actionName}" websocket arg "${argLabel}" uses prev_response with no preceding step (passes undefined).`,
          });
        }
      }
      sawProducerStep = true;
    } else if (stepType === "state_mutation") {
      const src = step.stateValueSource as Record<string, unknown> | undefined;
      if (src?.kind === "literal" && (src.value === undefined || src.value === null || String(src.value).trim() === "")) {
        mismatches.push({
          sectionId,
          sectionName,
          kind: "action",
          itemId: actionId,
          itemName: actionName,
          stepId,
          expected: "string",
          actual: "undefined",
          message: `Action "${actionName}" state mutation "${String(step.stateKey || "state")}" has empty literal value (passes undefined).`,
        });
      } else if (src?.kind === "prev_response" && !sawProducerStep) {
        mismatches.push({
          sectionId,
          sectionName,
          kind: "action",
          itemId: actionId,
          itemName: actionName,
          stepId,
          expected: "string",
          actual: "undefined",
          message: `Action "${actionName}" state mutation "${String(step.stateKey || "state")}" uses prev_response with no preceding step (passes undefined).`,
        });
      }
    } else if (stepType === "hook_call") {
      const hookNodeId = typeof step.hookNodeId === "string" ? step.hookNodeId : undefined;
      const hookId = typeof step.hookId === "string" ? step.hookId : undefined;
      const isLocalSectionHook = Boolean(hookNodeId?.startsWith("local:section:"));
      const isLocalPageHook = Boolean(hookNodeId?.startsWith("local:page:"));

      let hookSourceExists = false;
      let hookItem:
        | {
            id?: string;
            name?: string;
            hookType?: string;
            valueType?: string;
            setterName?: string;
          }
        | undefined;

      if (isLocalSectionHook) {
        const targetSecId = hookNodeId!.slice("local:section:".length);
        if (options?.localHooks && (!sectionId || targetSecId === sectionId)) {
          hookSourceExists = true;
          hookItem = hookId
            ? options.localHooks.find((h) => h.id === hookId)
            : undefined;
        } else {
          for (const n of allNodes) {
            if (n.type !== "webPage" || !Array.isArray(n.data?.sections)) continue;
            const sec = (n.data.sections as PageSection[]).find(
              (s) => s.id === targetSecId,
            );
            if (sec) {
              hookSourceExists = true;
              const secHooks = Array.isArray(sec.localHooks) ? sec.localHooks : [];
              hookItem = hookId ? secHooks.find((h) => h.id === hookId) : undefined;
              break;
            }
          }
        }
      } else if (isLocalPageHook) {
        const targetPageId = hookNodeId!.slice("local:page:".length);
        const pageNode = allNodes.find(
          (n) => n.id === targetPageId && n.type === "webPage",
        );
        if (pageNode) {
          hookSourceExists = true;
          const pageHooks = Array.isArray(pageNode.data?.localHooks)
            ? (pageNode.data.localHooks as Array<{
                id?: string;
                name?: string;
                hookType?: string;
                valueType?: string;
                setterName?: string;
              }>)
            : [];
          hookItem = hookId ? pageHooks.find((h) => h.id === hookId) : undefined;
        }
      } else {
        const hookNode = hookNodeId
          ? allNodes.find((n) => n.id === hookNodeId && n.type === "hook")
          : undefined;
        hookSourceExists = Boolean(hookNode);
        const reactHooks =
          hookNode && Array.isArray(hookNode.data?.reactHooks)
            ? (hookNode.data.reactHooks as Array<{
                id?: string;
                name?: string;
                hookType?: string;
                valueType?: string;
                setterName?: string;
              }>)
            : [];
        hookItem = hookId
          ? reactHooks.find((h) => h.id === hookId)
          : undefined;
      }

      const hookName = hookItem?.name || String(step.hookName || "hook");
      const mode =
        hookItem?.hookType === "useState"
          ? "setter"
          : hookItem?.hookType === "useReducer"
            ? "dispatch"
            : typeof step.hookCallMode === "string"
              ? step.hookCallMode
              : "call";

      if (hookNodeId && !hookSourceExists) {
        mismatches.push({
          sectionId,
          sectionName,
          kind: "action",
          itemId: actionId,
          itemName: actionName,
          stepId,
          expected: "hook",
          actual: "missing",
          message: `Action "${actionName}" hook call "${hookName}" references a missing ${isLocalSectionHook ? "section" : isLocalPageHook ? "page" : "Hook"} hook source.`,
        });
      } else if (hookSourceExists && hookId && !hookItem) {
        mismatches.push({
          sectionId,
          sectionName,
          kind: "action",
          itemId: actionId,
          itemName: actionName,
          stepId,
          expected: "hook",
          actual: "missing",
          message: `Action "${actionName}" hook call "${hookName}" references a missing hook variable.`,
        });
      } else if (mode === "setter") {
        const expectedType = (hookItem?.valueType || "").trim();
        const setterLabel =
          hookItem?.setterName?.trim() ||
          String(
            step.hookSetterName ||
              `set${hookName.charAt(0).toUpperCase()}${hookName.slice(1)}`,
          );
        const src = step.hookValueSource as Record<string, unknown> | undefined;

        if (!hasAnySourceConfigured(src)) {
          mismatches.push({
            sectionId,
            sectionName,
            kind: "action",
            itemId: actionId,
            itemName: actionName,
            stepId,
            expected: expectedType || "value",
            actual: "undefined",
            message: `Action "${actionName}" ${setterLabel}() has no value source configured.`,
          });
        } else if (src?.kind === "literal") {
          const rawVal =
            src.value === undefined || src.value === null
              ? ""
              : String(src.value).trim();
          if (!rawVal) {
            mismatches.push({
              sectionId,
              sectionName,
              kind: "action",
              itemId: actionId,
              itemName: actionName,
              stepId,
              expected: expectedType || "value",
              actual: "empty",
              message: `Action "${actionName}" ${setterLabel}() has an empty literal value${expectedType ? ` (expected ${expectedType})` : ""}.`,
            });
          } else if (expectedType) {
            const lower = expectedType.toLowerCase();
            let literalError: string | null = null;
            if (lower === "number" && Number.isNaN(Number(rawVal))) {
              literalError = `expected number, got literal "${rawVal}"`;
            } else if (lower === "boolean" && rawVal !== "true" && rawVal !== "false") {
              literalError = `expected boolean, got literal "${rawVal}"`;
            } else if (
              expectedType.endsWith("[]") ||
              lower === "array" ||
              lower.startsWith("array<")
            ) {
              try {
                const parsed = JSON.parse(rawVal);
                if (!Array.isArray(parsed)) {
                  literalError = `expected ${expectedType} (JSON array), got non-array`;
                }
              } catch {
                literalError = `expected ${expectedType} (valid JSON array), got literal "${rawVal}"`;
              }
            } else if (lower === "object" || lower.startsWith("record<")) {
              try {
                const parsed = JSON.parse(rawVal);
                if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
                  literalError = `expected ${expectedType} (JSON object), got non-object`;
                }
              } catch {
                literalError = `expected ${expectedType} (valid JSON object), got literal "${rawVal}"`;
              }
            }

            if (literalError) {
              mismatches.push({
                sectionId,
                sectionName,
                kind: "action",
                itemId: actionId,
                itemName: actionName,
                stepId,
                expected: expectedType,
                actual: "literal",
                message: `Action "${actionName}" ${setterLabel}() type mismatch: ${literalError}.`,
              });
            }
          }
        } else if (src?.kind === "prev_response" && !sawProducerStep) {
          mismatches.push({
            sectionId,
            sectionName,
            kind: "action",
            itemId: actionId,
            itemName: actionName,
            stepId,
            expected: expectedType || "value",
            actual: "undefined",
            message: `Action "${actionName}" ${setterLabel}() uses prev_response with no preceding step.`,
          });
        } else if (src?.kind === "state_var" && expectedType) {
          const stateKey = typeof src.stateKey === "string" ? src.stateKey : "";
          const storeNodeId =
            typeof src.storeNodeId === "string" ? src.storeNodeId : undefined;
          let actualType: string | undefined;

          if (storeNodeId) {
            const storeNode = allNodes.find(
              (n) => n.id === storeNodeId && n.type === "state_store",
            );
            const field = (
              (storeNode?.data?.fields || []) as Array<{ name?: string; type?: string }>
            ).find((f) => f.name === stateKey);
            actualType = field?.type;
          } else {
            for (const n of allNodes) {
              if (n.type === "state_store") {
                const field = (
                  (n.data?.fields || []) as Array<{ name?: string; type?: string }>
                ).find((f) => f.name === stateKey);
                if (field?.type) {
                  actualType = field.type;
                  break;
                }
              }
            }
          }

          if (actualType) {
            const normExp = expectedType.replace(/\s+/g, "").toLowerCase();
            const normAct = actualType.replace(/\s+/g, "").toLowerCase();
            const compatible =
              normExp === normAct ||
              normExp === "any" ||
              normAct === "any" ||
              normExp === "unknown" ||
              (normExp === "array" && normAct.endsWith("[]")) ||
              (normAct === "array" && normExp.endsWith("[]"));
            if (!compatible) {
              mismatches.push({
                sectionId,
                sectionName,
                kind: "action",
                itemId: actionId,
                itemName: actionName,
                stepId,
                expected: expectedType,
                actual: actualType,
                message: `Action "${actionName}" ${setterLabel}() type mismatch: expected ${expectedType}, got ${actualType} from "${stateKey}".`,
              });
            }
          }
        }
      } else if (mode === "dispatch") {
        const src = step.hookValueSource as Record<string, unknown> | undefined;
        if (src?.kind === "prev_response" && !sawProducerStep) {
          mismatches.push({
            sectionId,
            sectionName,
            kind: "action",
            itemId: actionId,
            itemName: actionName,
            stepId,
            expected: "payload",
            actual: "undefined",
            message: `Action "${actionName}" dispatch payload uses prev_response with no preceding step.`,
          });
        }
      } else {
        const hBindings = Array.isArray(step.hookBindings)
          ? (step.hookBindings as Array<{ paramName?: string; argName?: string; source?: Record<string, unknown> }>)
          : [];
        for (const b of hBindings) {
          const argLabel = b.paramName || b.argName || "arg";
          if (!hasAnySourceConfigured(b.source)) {
            mismatches.push({
              sectionId,
              sectionName,
              kind: "action",
              itemId: actionId,
              itemName: actionName,
              stepId,
              expected: "string",
              actual: "undefined",
              message: `Action "${actionName}" hook "${hookName}" arg "${argLabel}" has no source configured.`,
            });
          } else if (b.source?.kind === "prev_response" && !sawProducerStep) {
            mismatches.push({
              sectionId,
              sectionName,
              kind: "action",
              itemId: actionId,
              itemName: actionName,
              stepId,
              expected: "string",
              actual: "undefined",
              message: `Action "${actionName}" hook "${hookName}" arg "${argLabel}" uses prev_response with no preceding step.`,
            });
          }
        }
        sawProducerStep = true;
      }
    }

    for (const nestedKey of ["thenSteps", "elseSteps", "onExecutingSteps", "onSuccessSteps", "onErrorSteps"]) {
      if (Array.isArray(step[nestedKey])) {
        mismatches.push(
          ...getActionStepTypeMismatches(step[nestedKey] as unknown[], allNodes, {
            sectionId,
            sectionName,
            actionId,
            actionName,
            hasPriorProducerStep: sawProducerStep,
          }),
        );
      }
    }
  }

  return mismatches;
}

export function getWebPageSectionTypeMismatches(
  section: PageSection,
  allNodes: readonly BackendNode[],
): SectionTypeMismatch[] {
  const mismatches: SectionTypeMismatch[] = [];
  const sectionName = section.name || section.id;
  const { knownTypeIds, knownTypeNames } = collectKnownTypes(allNodes);
  const hasTypeRegistry = knownTypeIds.size > 0 || knownTypeNames.size > 0;
  const states = section.stateObjects || [];

  // 1. Check stateObjects against TypesNode / entities and backing StateStore fields
  for (const st of states) {
    const rawType = normalizeTypeString(st.type, st.isArray);
    const baseKey = normalizeTypeKey(st.type);

    if (
      hasTypeRegistry &&
      baseKey &&
      !PRIMITIVE_OR_BUILTIN_TYPES.has(baseKey) &&
      !/^record<|[\s|&{}<>()=>]/.test(baseKey) &&
      !(st.customTypeId && knownTypeIds.has(st.customTypeId)) &&
      !knownTypeNames.has(baseKey)
    ) {
      mismatches.push({
        sectionId: section.id,
        sectionName,
        kind: "state",
        itemId: st.id,
        itemName: st.name,
        expected: "Defined custom type in TypesNode or Entity",
        actual: rawType,
        message: `State "${st.name}" uses undefined type "${rawType}".`,
      });
    }

    const backing = findBackingStoreField(st, allNodes);
    if (backing) {
      const storeFieldType = normalizeTypeString(backing.field.type, backing.field.isArray);
      if (
        rawType &&
        storeFieldType &&
        rawType.toLowerCase() !== storeFieldType.toLowerCase()
      ) {
        mismatches.push({
          sectionId: section.id,
          sectionName,
          kind: "state",
          itemId: st.id,
          itemName: st.name,
          expected: storeFieldType,
          actual: rawType,
          message: `State "${st.name}" (${rawType}) mismatches store "${backing.storeName}.${backing.field.name}" (${storeFieldType}).`,
        });
      }
    }
  }

  // 2. Check componentBindings against their bound stateObjects / store fields
  const checkComponentBinding = (comp: SectionComponentBinding) => {
    const pm = comp.propMappings as Record<string, unknown> | undefined;
    const expectedType =
      comp.componentType === "chat"
        ? "ChatMessage[]"
        : comp.componentType === "sidebar" || comp.componentType === "topbar"
          ? "NavItem[]"
          : undefined;
    if (!expectedType) return;

    const boundStateName =
      comp.componentType === "chat"
        ? (typeof pm?.chatMessagesBinding === "string" && pm.chatMessagesBinding.trim()) ||
          comp.valueStateName
        : (typeof pm?.sidebarNavBinding === "string" && pm.sidebarNavBinding.trim()) ||
          comp.valueStateName;
    if (!boundStateName) return;

    const boundState = states.find(
      (st) =>
        (comp.valueStateId && st.id === comp.valueStateId) ||
        st.name.trim().toLowerCase() === boundStateName.trim().toLowerCase(),
    );
    if (!boundState) return;

    const actualType = normalizeTypeString(boundState.type, boundState.isArray);
    const expectedBase = normalizeTypeKey(expectedType);
    const actualBase = normalizeTypeKey(boundState.type);
    if (UNTYPED_GENERIC_TYPES.has(actualType.toLowerCase()) || actualBase !== expectedBase) {
      mismatches.push({
        sectionId: section.id,
        sectionName,
        kind: "component",
        itemId: comp.id,
        itemName: comp.name || comp.componentType,
        expected: expectedType,
        actual: actualType || "unknown",
        message: `${comp.componentType} "${comp.name || comp.componentType}" expects ${expectedType}, but "${boundState.name}" is ${actualType || "untyped"}.`,
      });
    }
  };

  for (const comp of section.componentBindings || []) {
    checkComponentBinding(comp);
  }

  for (const act of section.actions || []) {
    const storeBindings = [
      ...(Array.isArray(act.storeActionBindings) ? act.storeActionBindings : []),
      ...(act.storeActionBinding && !act.storeActionBindings?.length ? [act.storeActionBinding] : []),
    ];
    for (const sb of storeBindings) {
      if (sb.updateSource === "static" && (!sb.customValue || !String(sb.customValue).trim())) {
        mismatches.push({
          sectionId: section.id,
          sectionName,
          kind: "action",
          itemId: act.id,
          itemName: act.name,
          expected: sb.targetFieldType || "string",
          actual: "undefined",
          message: `Action "${act.name}" store update "${sb.actionName || sb.targetFieldName || "action"}" has static source with empty value (passes undefined).`,
        });
      }
      if (sb.actionType === "custom" && sb.parameterMappings) {
        for (const [paramKey, paramPath] of Object.entries(sb.parameterMappings)) {
          if (!paramPath || !String(paramPath).trim()) {
            mismatches.push({
              sectionId: section.id,
              sectionName,
              kind: "action",
              itemId: act.id,
              itemName: act.name,
              expected: "string",
              actual: "undefined",
              message: `Action "${act.name}" store action "${sb.actionName || "custom"}" param "${paramKey}" is unbound (passes undefined).`,
            });
          }
        }
      }
    }

    if (Array.isArray(act.actionSteps)) {
      mismatches.push(
        ...getActionStepTypeMismatches(act.actionSteps, allNodes, {
          sectionId: section.id,
          sectionName,
          actionId: act.id,
          actionName: act.name,
          localHooks: section.localHooks,
        }),
      );
    }
  }

  return mismatches;
}

export function getWebPageTypeMismatches(
  sections: readonly PageSection[],
  allNodes: readonly BackendNode[],
): SectionTypeMismatch[] {
  const all: SectionTypeMismatch[] = [];
  for (const sec of sections) {
    all.push(...getWebPageSectionTypeMismatches(sec, allNodes));
  }
  return all;
}
