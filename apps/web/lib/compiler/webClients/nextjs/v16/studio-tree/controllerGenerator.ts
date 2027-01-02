import {
  CompiledFile,
  PageSection,
  StudioComponentNode,
  StudioFrameNode,
  StudioNode,
  type EventHandlerConfig,
} from "@workspace/canvas";
import { EventComponentMeta } from "../eventGenerators";
import { collectHookCallCallbacks } from "../event-generators/hookCallStepResolver";
import {
  buildEventTargetSnapshotCode,
  buildEventTargetType,
  collectEventTargetRefs,
} from "../event-generators/transformerStepResolver";
import { SectionUnmountOptions } from "../sectionGenerators";
import { createEventTimingEmitter, resolveEventTiming } from "../eventTiming";
import { toStoreHookName } from "../storeGenerators";
import {
  buildVisibilityExpr,
  collectStudioFrameNodes,
  findMatchingEventComponent,
  formatStateDefaultValue,
  hasEventHandlerDomGuards,
  mapStateTypeToTs,
  resolveActionTriggerUrl,
  toCamelCase,
  toPascalCase,
  toSafeCssIdent,
} from "./utils";

export interface GenerateStudioControllerParams {
  rootFrame: StudioFrameNode;
  allComponents: StudioComponentNode[];
  allFrames?: StudioFrameNode[];
  outputDir: string;
  compName: string;
  isLayout: boolean;
  sections: PageSection[];
  eventComponents: EventComponentMeta[];
  sectionUnmountOptions?: SectionUnmountOptions;
}

export interface StudioControllerResult {
  file: CompiledFile | null;
  needsController: boolean;
  controllerHookName: string;
}

/**
 * Generates `use<CompName>Controller.ts` containing local/store state bindings,
 * action handlers, visibility predicates, and unmount cleanup hooks.
 */
export function generateStudioController(
  params: GenerateStudioControllerParams,
): StudioControllerResult {
  const {
    rootFrame,
    allComponents,
    allFrames,
    outputDir,
    compName,
    isLayout,
    sections,
    eventComponents,
    sectionUnmountOptions,
  } = params;
  const frames = allFrames ?? collectStudioFrameNodes(rootFrame);

  const controllerHookName = `use${compName}Controller`;
  const allSectionStates = sections.flatMap((s) => s.states || []);
  const allSectionStateObjects = sections.flatMap((s) => s.stateObjects || []);
  const allSectionActions = sections.flatMap((s) => s.actions || []);

  const declaredVars = new Set<string>();
  const declaredSetters = new Set<string>();
  const declaredPrimitiveLocalVars = new Set<string>();
  const storeNames = new Set<string>();
  const stateLines: string[] = [];
  const usedActionHandlers = new Set<string>();

  const findStoreNameForState = (stateName?: string, stateId?: string): string | undefined => {
    if (!stateName && !stateId) return undefined;
    const found = allSectionStateObjects.find(
      (s) => (stateId && s.id === stateId) || (stateName && s.name === stateName),
    );
    return found?.storeName;
  };

  allSectionStates.forEach((st) => {
    const varName = toCamelCase(st.name || "state");
    const setterName = `set${toPascalCase(st.name || "state")}`;
    if (!declaredVars.has(varName)) {
      declaredVars.add(varName);
      declaredSetters.add(setterName);
      const tsType = mapStateTypeToTs(st.type || "string");
      const defVal = formatStateDefaultValue(st.type || "string", st.defaultValue);
      if (tsType === "string" || tsType === "number" || tsType === "boolean") {
        declaredPrimitiveLocalVars.add(varName);
      }
      stateLines.push(`  const [${varName}, ${setterName}] = useState<${tsType}>(${defVal});`);
    }
  });

  const hookVarNames = new Set<string>();
  const hookSourceNames = new Set<string>(["section hooks", "app hooks", "zone hooks"]);
  sections.forEach((sec) => {
    if (sec.name) hookSourceNames.add(`${sec.name} hooks`.trim().toLowerCase());
    (sec.localHooks || []).forEach((h) => {
      if (h.name) hookVarNames.add(toCamelCase(h.name));
      if (h.setterName) hookVarNames.add(toCamelCase(h.setterName));
    });
    (sec.hookRefs || []).forEach((r) => {
      if (r.hookName) hookVarNames.add(toCamelCase(r.hookName));
    });
    (sec.stateObjects || []).forEach((st) => {
      if (st.sourceType === "hook" || Boolean(st.hookId)) {
        if (st.name) hookVarNames.add(toCamelCase(st.name));
        if (st.hookName) {
          const lower = st.hookName.trim().toLowerCase();
          hookSourceNames.add(lower);
          hookSourceNames.add(`${lower} hooks`);
        }
      }
    });
  });
  const isHookBackedStore = (storeName?: string, stateName?: string): boolean => {
    if (stateName && hookVarNames.has(toCamelCase(stateName))) return true;
    if (!storeName) return false;
    const trimmed = storeName.trim().toLowerCase();
    if (!trimmed) return false;
    return (
      hookSourceNames.has(trimmed) ||
      trimmed.startsWith("local:section:") ||
      /\s+hooks?$/i.test(trimmed)
    );
  };

  allSectionStateObjects.forEach((st) => {
    const varName = toCamelCase(st.name || "state");
    const setterName = `set${toPascalCase(st.name || "state")}`;
    if (st.sourceType === "hook" || Boolean(st.hookId) || hookVarNames.has(varName)) {
      declaredVars.add(varName);
      declaredSetters.add(setterName);
      return;
    }
    if (st.storeName && !isHookBackedStore(st.storeName, st.name)) {
      storeNames.add(st.storeName);
      const hookName = toStoreHookName(st.storeName);
      if (!declaredVars.has(varName)) {
        declaredVars.add(varName);
        stateLines.push(`  const ${varName} = ${hookName}((s) => s.${st.name});`);
      }
      if (!declaredSetters.has(setterName)) {
        declaredSetters.add(setterName);
        stateLines.push(`  const ${setterName} = ${hookName}((s) => s.${setterName});`);
      }
    } else if (!declaredVars.has(varName)) {
      declaredVars.add(varName);
      declaredSetters.add(setterName);
      const tsType = mapStateTypeToTs(st.type || "string");
      const defVal = formatStateDefaultValue(st.type || "string", st.defaultValue);
      if (tsType === "string" || tsType === "number" || tsType === "boolean") {
        declaredPrimitiveLocalVars.add(varName);
      }
      stateLines.push(`  const [${varName}, ${setterName}] = useState<${tsType}>(${defVal});`);
    }
  });

  const ensureBindingStateVar = (
    stateName?: string,
    storeName?: string,
    stateId?: string,
    typeHint?: string,
  ) => {
    if (!stateName) return;
    const varName = toCamelCase(stateName);
    const setterName = `set${toPascalCase(stateName)}`;
    if (isHookBackedStore(storeName, stateName)) {
      declaredVars.add(varName);
      declaredSetters.add(setterName);
      return;
    }
    const resolvedStore = storeName || findStoreNameForState(stateName, stateId);
    if (resolvedStore && !isHookBackedStore(resolvedStore, stateName)) {
      storeNames.add(resolvedStore);
      const hookName = toStoreHookName(resolvedStore);
      if (!declaredVars.has(varName)) {
        declaredVars.add(varName);
        stateLines.push(`  const ${varName} = ${hookName}((s) => s.${stateName});`);
      }
      if (!declaredSetters.has(setterName)) {
        declaredSetters.add(setterName);
        stateLines.push(`  const ${setterName} = ${hookName}((s) => s.${setterName});`);
      }
    } else if (!declaredVars.has(varName)) {
      declaredVars.add(varName);
      declaredSetters.add(setterName);
      const isBool = typeHint === "switch" || typeHint === "checkbox";
      const isArr = typeHint === "table";
      const tsType: string = isBool ? "boolean" : isArr ? "unknown[]" : "string";
      const defVal = isBool ? "false" : isArr ? "[]" : '""';
      if (tsType === "string" || tsType === "number" || tsType === "boolean") {
        declaredPrimitiveLocalVars.add(varName);
      }
      stateLines.push(`  const [${varName}, ${setterName}] = useState<${tsType}>(${defVal});`);
    }
  };

  allComponents.forEach((item) => {
    const valState =
      item.valueStateName ||
      item.propMappings?.valueBinding;
    const valStore = item.valueStoreName;
    ensureBindingStateVar(valState, valStore, item.valueStateId, item.componentType);
    ensureBindingStateVar(item.disabledStateName, item.disabledStoreName, undefined, "switch");
    ensureBindingStateVar(item.loadingStateName, item.loadingStoreName, undefined, "switch");
    if (item.propMappings?.labelMode === "store_var" && item.propMappings?.labelBinding) {
      ensureBindingStateVar(
        item.propMappings.labelBinding,
        item.propMappings.labelStoreName,
        undefined,
        "text",
      );
    }
    Object.values(item.propMappings?.extraProps || {}).forEach((ep) => {
      if (ep?.mode === "store_var" && ep.value) {
        ensureBindingStateVar(
          ep.value.replace(/^!/, ""),
          ep.storeName,
          undefined,
          ep.valueType === "boolean" ? "switch" : "text",
        );
      }
    });
    if (item.visibilityRule?.stateName) {
      ensureBindingStateVar(
        item.visibilityRule.stateName,
        item.visibilityRule.storeName,
        undefined,
        "switch",
      );
    }

    if (item.bindings) {
      for (const [propKey, src] of Object.entries(item.bindings)) {
        if (src.kind === "state" && src.stateName) {
          const hint =
            propKey === "checked" ||
            propKey === "pressed" ||
            propKey === "open" ||
            propKey === "disabled" ||
            propKey === "readOnly" ||
            propKey === "loading"
              ? "switch"
              : propKey === "rows" || propKey === "messages"
                ? "table"
                : item.componentType;
          ensureBindingStateVar(src.stateName, src.storeName, undefined, hint);
        }
      }
    }
    if (
      item.collectionConfig?.itemsBinding?.kind === "state" &&
      item.collectionConfig.itemsBinding.stateName
    ) {
      ensureBindingStateVar(
        item.collectionConfig.itemsBinding.stateName,
        item.collectionConfig.itemsBinding.storeName,
        undefined,
        "table",
      );
    }
  });

  const collectNodeStatesRecursive = (node: StudioNode) => {
    if (node.repeat?.enabled && node.repeat.arrayStateName) {
      ensureBindingStateVar(
        node.repeat.arrayStateName,
        node.repeat.storeName,
        undefined,
        "table",
      );
    }
    if (node.visibilityRule?.stateName) {
      ensureBindingStateVar(
        node.visibilityRule.stateName,
        node.visibilityRule.storeName,
        undefined,
        "switch",
      );
    }
    if (node.nodeType === "frame") {
      node.children.forEach(collectNodeStatesRecursive);
    } else if (node.nodeType === "component" && node.slots) {
      Object.values(node.slots).forEach(collectNodeStatesRecursive);
    }
  };
  collectNodeStatesRecursive(rootFrame);

  const actionEntries: string[] = [];
  const emittedActionKeys = new Set<string>();
  const timingEmitter = createEventTimingEmitter();
  let needsActionRouter = false;
  let needsSyntheticEventType = false;

  const pushRawActionEntry = (handlerKey: string, body: string) => {
    if (emittedActionKeys.has(handlerKey)) return;
    emittedActionKeys.add(handlerKey);
    actionEntries.push(body);
  };

  const registerActionHandler = (
    handlerKey: string,
    actionId?: string,
    actionName?: string,
    fallbackEvent: string = "click",
  ) => {
    if ((!actionId && !actionName) || emittedActionKeys.has(handlerKey)) return;
    emittedActionKeys.add(handlerKey);
    const act = allSectionActions.find(
      (a) => a.id === actionId || a.name === actionName,
    );
    const actName = act?.name || actionName || "action";
    const actEvent = act?.event || fallbackEvent;
    const actUrl = act?.url || "";
    const actMethod = act?.method || "POST";
    const matchedAct = findMatchingEventComponent(eventComponents, actionId, actionName);
    const timing = resolveEventTiming(act);

    const payloadExpr =
      declaredPrimitiveLocalVars.size > 0
        ? `{ ${Array.from(declaredPrimitiveLocalVars).join(", ")}, ...(extraPayload || {}) }`
        : `extraPayload`;

    if (matchedAct) {
      usedActionHandlers.add(matchedAct.componentName);
      const hookKeys = collectHookCallCallbacks(matchedAct.eventItem?.actionSteps).map((c) => c.key);
      const hookArg = hookKeys.length > 0 ? `, hooks: { ${hookKeys.join(", ")} }` : "";
      const eventTargetRefs = collectEventTargetRefs(matchedAct.eventItem?.actionSteps || act?.actionSteps);
      const hasEventTarget = eventTargetRefs.length > 0;
      const handlerCfg: EventHandlerConfig | undefined =
        matchedAct.eventItem?.eventHandlerConfig || act?.eventHandlerConfig;
      const hasHandlerGuards = hasEventHandlerDomGuards(handlerCfg);
      const rawCall = `handle${matchedAct.componentName}({ onTrigger, payload: ${payloadExpr}${hookArg} })`;
      if (timing) {
        const wrapped = timingEmitter.wrapCall(act?.id || handlerKey, act, rawCall);
        actionEntries.push(
          `      ${handlerKey}: (extraPayload?: Record<string, string | number | boolean | null | undefined>) => {\n        ${wrapped}\n      },`,
        );
      } else {
        actionEntries.push(
          `      ${handlerKey}: async (extraPayload?: Record<string, string | number | boolean | null | undefined>) => {\n        await ${rawCall};\n      },`,
        );
      }

      const eventHandlerKey = `${handlerKey}_event`;
      if ((hasEventTarget || hasHandlerGuards) && !emittedActionKeys.has(eventHandlerKey)) {
        emittedActionKeys.add(eventHandlerKey);
        needsSyntheticEventType = true;
        const guardLines: string[] = [];
        if (handlerCfg) {
          if (handlerCfg.onlySelf) guardLines.push("        if (e.target !== e.currentTarget) return;");
          if (handlerCfg.primaryButtonOnly) guardLines.push('        if ("button" in e && e.button !== 0) return;');
          if (handlerCfg.ignoreComposing) guardLines.push('        if ("nativeEvent" in e && (e.nativeEvent as { isComposing?: boolean })?.isComposing) return;');
          if (handlerCfg.keyFilter && handlerCfg.keyFilter.length > 0) {
            guardLines.push(`        if ("key" in e && !${JSON.stringify(handlerCfg.keyFilter)}.includes(String(e.key))) return;`);
          }
          if (handlerCfg.modifiers) {
            const m = handlerCfg.modifiers;
            const checks: string[] = [];
            if (m.ctrl) checks.push('!("ctrlKey" in e && e.ctrlKey)');
            else if (m.exact) checks.push('("ctrlKey" in e && e.ctrlKey)');
            if (m.meta) checks.push('!("metaKey" in e && e.metaKey)');
            else if (m.exact) checks.push('("metaKey" in e && e.metaKey)');
            if (m.shift) checks.push('!("shiftKey" in e && e.shiftKey)');
            else if (m.exact) checks.push('("shiftKey" in e && e.shiftKey)');
            if (m.alt) checks.push('!("altKey" in e && e.altKey)');
            else if (m.exact) checks.push('("altKey" in e && e.altKey)');
            if (checks.length > 0) guardLines.push(`        if (${checks.join(" || ")}) return;`);
          }
          if (handlerCfg.preventDefault && !handlerCfg.passive) guardLines.push("        e.preventDefault();");
          if (handlerCfg.stopPropagation) guardLines.push("        e.stopPropagation();");
          if (handlerCfg.stopImmediatePropagation) guardLines.push("        e.nativeEvent?.stopImmediatePropagation?.();");
        }
        const guardBlock = guardLines.length > 0 ? `${guardLines.join("\n")}\n` : "";
        const evTargetType = buildEventTargetType(eventTargetRefs, "        ");
        const snapshotCode = hasEventTarget
          ? buildEventTargetSnapshotCode(eventTargetRefs, "        ")
          : "";
        const eventRawCall = hasEventTarget
          ? `handle${matchedAct.componentName}({ onTrigger, eventTarget, payload: ${payloadExpr}${hookArg} })`
          : rawCall;
        if (timing) {
          const wrapped = timingEmitter.wrapCall(act?.id || eventHandlerKey, act, eventRawCall);
          actionEntries.push(
            `      ${eventHandlerKey}: (e: SyntheticEvent, extraPayload?: Record<string, string | number | boolean | null | undefined>) => {\n${guardBlock}${snapshotCode}        ${wrapped}\n      },`,
          );
        } else {
          actionEntries.push(
            `      ${eventHandlerKey}: async (e: SyntheticEvent, extraPayload?: Record<string, string | number | boolean | null | undefined>) => {\n${guardBlock}${snapshotCode}        await ${eventRawCall};\n      },`,
          );
        }
        void evTargetType;
      }
    } else {
      const rawCall = `onTrigger?.(${JSON.stringify(actName)}, ${JSON.stringify(actEvent)}, ${resolveActionTriggerUrl(actUrl, actName, eventComponents)}, ${JSON.stringify(actMethod)}, false, undefined, undefined, extraPayload)`;
      if (timing) {
        const wrapped = timingEmitter.wrapCall(act?.id || handlerKey, act, rawCall);
        actionEntries.push(
          `      ${handlerKey}: (extraPayload?: Record<string, string | number | boolean | null | undefined>) => {\n        ${wrapped}\n      },`,
        );
      } else {
        actionEntries.push(
          `      ${handlerKey}: async (extraPayload?: Record<string, string | number | boolean | null | undefined>) => {\n        await ${rawCall};\n      },`,
        );
      }
    }
  };

  const eventNodes: Array<StudioComponentNode | StudioFrameNode> = [...allComponents, ...frames];
  eventNodes.forEach((item) => {
    const safeKey = toSafeCssIdent(item.id);
    if (item.nodeType === "component" && (item.actionId || item.actionName)) {
      registerActionHandler(
        `on_${safeKey}`,
        item.actionId,
        item.actionName || item.name,
        item.triggerEvent || "click",
      );
    }
    if (item.eventBindings) {
      for (const [evName, ev] of Object.entries(item.eventBindings)) {
        const primaryAlias =
          evName === "click" || evName === "submit" || evName === "change";
        const eventKey = `on_${safeKey}_${toSafeCssIdent(evName)}`;

        if (ev.targetKind === "action" && (ev.actionId || ev.actionName)) {
          registerActionHandler(eventKey, ev.actionId, ev.actionName, evName);
          if (primaryAlias) {
            registerActionHandler(`on_${safeKey}`, ev.actionId, ev.actionName, evName);
          }
        } else if (ev.targetKind === "setter" && ev.setterStateName) {
          ensureBindingStateVar(ev.setterStateName, ev.setterStoreName);
          const setterFn = `set${toPascalCase(ev.setterStateName)}`;
          const varName = toCamelCase(ev.setterStateName);
          const isZustandStore = Boolean(ev.setterStoreName && !isHookBackedStore(ev.setterStoreName, ev.setterStateName));
          const makeSetterBody = (k: string) =>
            isZustandStore
              ? `      ${k}: (val?: unknown) => {\n        ${setterFn}((val !== undefined ? val : !${varName}) as never);\n      },`
              : `      ${k}: (val?: unknown) => {\n        ${setterFn}((prev) => (val !== undefined ? (val as never) : (typeof prev === "boolean" ? (!prev as never) : prev)));\n      },`;
          pushRawActionEntry(eventKey, makeSetterBody(eventKey));
          if (primaryAlias) {
            pushRawActionEntry(`on_${safeKey}`, makeSetterBody(`on_${safeKey}`));
          }
        } else if (ev.targetKind === "navigate" && ev.navigateTo) {
          needsActionRouter = true;
          const makeNavBody = (k: string) =>
            `      ${k}: () => {\n        router.push(${JSON.stringify(ev.navigateTo)});\n      },`;
          pushRawActionEntry(eventKey, makeNavBody(eventKey));
          if (primaryAlias) {
            pushRawActionEntry(`on_${safeKey}`, makeNavBody(`on_${safeKey}`));
          }
        } else if (ev.targetKind === "overlay" && ev.overlayNodeId) {
          const ovSafe = toSafeCssIdent(ev.overlayNodeId);
          const ovVar = `overlayOpen_${ovSafe}`;
          const ovSetter = `setOverlayOpen_${ovSafe}`;
          if (!declaredVars.has(ovVar)) {
            declaredVars.add(ovVar);
            declaredSetters.add(ovSetter);
            stateLines.push(`  const [${ovVar}, ${ovSetter}] = useState<boolean>(false);`);
          }
          const makeOvBody = (k: string) =>
            `      ${k}: () => {\n        ${ovSetter}(true);\n      },`;
          pushRawActionEntry(eventKey, makeOvBody(eventKey));
          if (primaryAlias) {
            pushRawActionEntry(`on_${safeKey}`, makeOvBody(`on_${safeKey}`));
          }
        }
      }
    }
  });

  const visibilityEntries: string[] = [];
  const collectVisibilityRecursive = (node: StudioNode) => {
    const expr = buildVisibilityExpr(node.visibilityRule);
    if (expr) {
      visibilityEntries.push(`      ${toSafeCssIdent(node.id)}: ${expr},`);
    }
    if (node.nodeType === "frame") {
      node.children.forEach(collectVisibilityRecursive);
    } else if (node.nodeType === "component" && node.slots) {
      Object.values(node.slots).forEach(collectVisibilityRecursive);
    }
  };
  collectVisibilityRecursive(rootFrame);

  const unmountHooks = sectionUnmountOptions?.unmountHooks || [];
  const unmountInline = sectionUnmountOptions?.unmountInlineStatements || [];
  const hookInjection = sectionUnmountOptions?.hookInjection;
  const injectedImports = Array.from(new Set((hookInjection?.importStatements || []).filter(Boolean)));
  const injectedHelperLines = hookInjection?.helperLines || [];
  const injectedDeclLines = hookInjection?.declarationLines || [];
  const needsUseEffect = unmountHooks.length > 0 || unmountInline.length > 0;
  const needsUseState = stateLines.some((l) => l.includes("useState<"));
  const needsController =
    !isLayout ||
    stateLines.length > 0 ||
    actionEntries.length > 0 ||
    visibilityEntries.length > 0 ||
    injectedDeclLines.length > 0 ||
    needsUseEffect;

  if (!needsController) {
    return { file: null, needsController: false, controllerHookName };
  }

  const needsTimingUseRef = timingEmitter.needsUseRef();
  const needsTimingCleanup = timingEmitter.needsUseEffect();
  const effectiveNeedsUseEffect = needsUseEffect || needsTimingCleanup;
  const controllerReactHooks = Array.from(
    new Set([
      ...(needsUseState ? ["useState"] : []),
      ...(needsTimingUseRef ? ["useRef"] : []),
      ...(effectiveNeedsUseEffect ? ["useEffect"] : []),
      ...(hookInjection?.reactImports || []),
    ]),
  );
  const controllerReactDomHooks = Array.from(new Set(hookInjection?.reactDomImports || []));
  const needsUnmountRouter = unmountHooks.some((h) => h.needsRouter) || needsActionRouter;
  const needsUnmountParams = unmountHooks.some((h) => h.needsParams);
  const needsUnmountSearchParams = unmountHooks.some((h) => h.needsSearchParams);
  const controllerNavImports: string[] = [];
  if (needsUnmountRouter) controllerNavImports.push("useRouter");
  if (needsUnmountParams) controllerNavImports.push("useParams");
  if (needsUnmountSearchParams) controllerNavImports.push("useSearchParams");

  const controllerStoreImports = Array.from(storeNames)
    .map((sName) => {
      const hookName = toStoreHookName(sName);
      return `import { ${hookName} } from "@/lib/stores";`;
    })
    .join("\n");

  const controllerActionImports = Array.from(usedActionHandlers)
    .map((cName) => `import { handle${cName} } from "./${cName}";`)
    .join("\n");

  const controllerUnmountImports = unmountHooks
    .map((h) => `import { ${h.handlerName} } from "${h.importPath}";`)
    .join("\n");

  const unmountBodyLines = [
    ...unmountInline.map((s) => `      ${s}`),
    ...unmountHooks.map((h) => {
      const ctxArgs: string[] = [];
      if (h.needsRouter) ctxArgs.push("router");
      if (h.needsParams) ctxArgs.push("routeParams");
      if (h.needsSearchParams) ctxArgs.push("routeSearchParams");
      if (h.hookCallbackKeys && h.hookCallbackKeys.length > 0) {
        ctxArgs.push(`hooks: { ${h.hookCallbackKeys.join(", ")} }`);
      }
      return `      void ${h.handlerName}(${ctxArgs.length > 0 ? `{ ${ctxArgs.join(", ")} }` : ""});`;
    }),
  ];

  const valuesEntries = Array.from(declaredVars).map((v) => `      ${v},`);
  const settersEntries = Array.from(declaredSetters).map((s) => `      ${s},`);

  const controllerHookImportsBlock = injectedImports.length > 0 ? `${injectedImports.join("\n")}\n` : "";
  const controllerHookHelpersBlock =
    injectedHelperLines.length > 0 ? `${injectedHelperLines.join("\n\n")}\n\n` : "";
  const controllerHookDeclBlock =
    injectedDeclLines.length > 0 ? `${injectedDeclLines.join("\n")}\n` : "";
  const controllerDomImportLine =
    controllerReactDomHooks.length > 0
      ? `import { ${controllerReactDomHooks.join(", ")} } from "react-dom";\n`
      : "";

  const controllerTimingRefLines = timingEmitter.getRefDeclarations("  ");
  const controllerTimingCleanupLines = timingEmitter.getCleanupLines("      ");
  const controllerCleanupBody = [
    ...(needsUseEffect ? unmountBodyLines : []),
    ...controllerTimingCleanupLines,
  ];
  const controllerCode = `"use client";

${controllerReactHooks.length > 0 ? `import { ${controllerReactHooks.join(", ")}${needsSyntheticEventType ? ", type SyntheticEvent" : ""} } from "react";\n` : needsSyntheticEventType ? `import type { SyntheticEvent } from "react";\n` : ""}${controllerDomImportLine}${controllerNavImports.length > 0 ? `import { ${controllerNavImports.join(", ")} } from "next/navigation";\n` : ""}${controllerStoreImports ? `${controllerStoreImports}\n` : ""}${controllerHookImportsBlock}${controllerActionImports ? `${controllerActionImports}\n` : ""}${controllerUnmountImports ? `${controllerUnmountImports}\n` : ""}
${controllerHookHelpersBlock}export interface ${compName}TriggerFn {
  (
    eventName: string,
    eventType: string,
    url: string,
    method: string,
    requireAuth?: boolean,
    customHeaders?: Record<string, string>,
    queryParams?: Record<string, string>,
    requestBody?: Record<string, string | number | boolean | null | undefined>,
  ): Promise<object | string | number | boolean | null | void> | void;
}

export function ${controllerHookName}({ onTrigger }: { onTrigger?: ${compName}TriggerFn } = {}) {
${controllerHookDeclBlock}${stateLines.join("\n")}${controllerTimingRefLines.length > 0 ? `\n${controllerTimingRefLines.join("\n")}` : ""}${needsUnmountRouter ? "\n  const router = useRouter();" : ""}${needsUnmountParams ? "\n  const routeParams = useParams();" : ""}${needsUnmountSearchParams ? "\n  const routeSearchParams = useSearchParams();" : ""}
${effectiveNeedsUseEffect ? `\n  useEffect(() => {\n    return () => {\n${controllerCleanupBody.join("\n")}\n    };\n  }, []);\n` : ""}
  return {
    values: {
${valuesEntries.join("\n")}
    },
    setters: {
${settersEntries.join("\n")}
    },
    visibility: {
${visibilityEntries.join("\n")}
    },
    actions: {
${actionEntries.join("\n")}
    },
  };
}
`;

  return {
    file: {
      filename: `${outputDir}/use${compName}Controller.ts`,
      language: "typescript",
      content: controllerCode,
    },
    needsController: true,
    controllerHookName,
  };
}
