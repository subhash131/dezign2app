import {
  CompiledFile,
  CustomStudioComponent,
  DesignStyleConfig,
  MotionPreset,
  PageSection,
  StudioBindingSource,
  StudioBoxLayout,
  StudioComponentNode,
  StudioFrameLayout,
  StudioFrameNode,
  StudioNode,
  StudioNodeLayoutPatch,
  VisibilityRule,
  applyFrozenSidebarPosition,
  collectStudioComponentNodes,
  isSidebarStudioNode,
  resolveBorderRadiusCss,
  resolveNodeBinding,
  resolveStackTierZIndex,
  stripSidebarFrozenPositionFromPatch,
} from "@workspace/canvas";
import { toEnvVarName, toServiceBaseUrlEnvName } from "@/lib/compiler/utils";
import { EventComponentMeta } from "./eventGenerators";
import { SectionUnmountOptions } from "./sectionGenerators";

function toCamelCase(str: string): string {
  const clean = str.trim();
  if (!clean) return "state";
  if (/[\s\-_]/.test(clean)) {
    const words = clean.split(/[\s\-_]+/).filter(Boolean);
    if (words.length === 0) return "state";
    return (
      words[0]!.toLowerCase() +
      words
        .slice(1)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join("")
    );
  }
  return clean.charAt(0).toLowerCase() + clean.slice(1);
}

function toPascalCase(str: string): string {
  const camel = toCamelCase(str);
  return camel.charAt(0).toUpperCase() + camel.slice(1);
}

function toSafeCssIdent(id: string): string {
  return id.replace(/[^a-zA-Z0-9_]/g, "_");
}

function mapStateTypeToTs(type: string): string {
  switch (type) {
    case "string":
      return "string";
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    case "array":
      return "unknown[]";
    case "object":
      return "Record<string, unknown>";
    default:
      return "unknown";
  }
}

function formatStateDefaultValue(type: string, defVal: unknown): string {
  if (defVal !== undefined && defVal !== null) {
    if (typeof defVal === "string") return JSON.stringify(defVal);
    if (typeof defVal === "number" || typeof defVal === "boolean") return String(defVal);
    try {
      return JSON.stringify(defVal);
    } catch {
      // ignore
    }
  }
  switch (type) {
    case "string":
      return '""';
    case "number":
      return "0";
    case "boolean":
      return "false";
    case "array":
      return "[]";
    case "object":
      return "{}";
    default:
      return "null";
  }
}

function resolveActionTriggerUrl(
  actUrl: string,
  actName?: string,
  actions: EventComponentMeta[] = [],
): string {
  if (!actUrl || !actUrl.includes("://")) {
    return JSON.stringify(actUrl || "");
  }
  const meta = actions.find(
    (a) => a.eventName === actName || a.componentName === actName,
  );
  const serviceName = meta?.serviceName?.trim() || "SERVICE";
  const { envVarName, publicEnvVarName } = toServiceBaseUrlEnvName(serviceName);
  const rawPrefix = toEnvVarName(serviceName);
  const legacyPublicName = `NEXT_PUBLIC_${rawPrefix}_BASE_URL`;
  const match = actUrl.match(/^([a-zA-Z]+:\/\/[^/]+)(.*)$/);
  if (!match) return JSON.stringify(actUrl);
  const origin = match[1] || "";
  const rest = match[2] || "";
  return `\`\${(process.env.${publicEnvVarName} || process.env.${legacyPublicName} || process.env.${envVarName} || ${JSON.stringify(origin)}).replace(/\\/$/, "")}${rest}\``;
}

const FONT_SIZE_MAP: Record<string, string> = {
  xs: "0.75rem",
  sm: "0.875rem",
  base: "1rem",
  lg: "1.125rem",
  xl: "1.25rem",
  "2xl": "1.5rem",
  "3xl": "1.875rem",
};

const FONT_WEIGHT_MAP: Record<string, string> = {
  normal: "400",
  medium: "500",
  semibold: "600",
  bold: "700",
};

const SHADOW_MAP: Record<string, string> = {
  none: "none",
  sm: "0 1px 2px 0 rgb(0 0 0 / 0.05)",
  md: "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
  lg: "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)",
};

function buildStyleTokenCssDeclarations(style?: DesignStyleConfig): string[] {
  if (!style) return [];
  const rules: string[] = [];
  if (style.background) rules.push(`  background-color: ${style.background};`);
  if (style.textColor) rules.push(`  color: ${style.textColor};`);
  if (style.borderColor || style.borderWidth) {
    const bw = style.borderWidth ? `${style.borderWidth}px` : "1px";
    const bc = style.borderColor || "var(--border)";
    rules.push(`  border: ${bw} solid ${bc};`);
  }
  const resolvedRadius = resolveBorderRadiusCss(style.borderRadius);
  if (resolvedRadius) {
    rules.push(`  border-radius: ${resolvedRadius};`);
  }
  if (style.shadow && SHADOW_MAP[style.shadow]) {
    rules.push(`  box-shadow: ${SHADOW_MAP[style.shadow]};`);
  }
  if (style.padding) {
    const px = /^\d+$/.test(style.padding.trim())
      ? `${Number(style.padding) * 4}px`
      : style.padding;
    rules.push(`  padding: ${px};`);
  }
  if (style.fontSize && FONT_SIZE_MAP[style.fontSize]) {
    rules.push(`  font-size: ${FONT_SIZE_MAP[style.fontSize]};`);
  }
  if (style.fontWeight && FONT_WEIGHT_MAP[style.fontWeight]) {
    rules.push(`  font-weight: ${FONT_WEIGHT_MAP[style.fontWeight]};`);
  }
  if (style.fontStyle) {
    rules.push(`  font-style: ${style.fontStyle};`);
  }
  if (style.textDecoration) {
    rules.push(`  text-decoration: ${style.textDecoration};`);
  }
  if (style.textAlign) {
    rules.push(`  text-align: ${style.textAlign};`);
  }
  if (style.opacity !== undefined && style.opacity >= 0 && style.opacity <= 1) {
    rules.push(`  opacity: ${style.opacity};`);
  }
  return rules;
}

function mapJustify(j?: string): string {
  switch (j) {
    case "center":
      return "center";
    case "end":
      return "flex-end";
    case "between":
      return "space-between";
    case "around":
      return "space-around";
    case "start":
    default:
      return "flex-start";
  }
}

function mapAlign(a?: string): string {
  switch (a) {
    case "center":
      return "center";
    case "end":
      return "flex-end";
    case "start":
      return "flex-start";
    case "stretch":
    default:
      return "stretch";
  }
}

function buildBoxCssDeclarations(
  box: Partial<StudioBoxLayout>,
  parentDisplay?: StudioFrameLayout["display"],
  stackTierZ?: number,
): string[] {
  const decls: string[] = [];
  if (box.position) {
    decls.push(`  position: ${box.position};`);
  }
  if (box.pins && (box.position === "absolute" || box.position === "sticky" || box.position === "fixed")) {
    if (box.pins.top !== undefined) decls.push(`  top: ${box.pins.top};`);
    if (box.pins.right !== undefined) decls.push(`  right: ${box.pins.right};`);
    if (box.pins.bottom !== undefined) decls.push(`  bottom: ${box.pins.bottom};`);
    if (box.pins.left !== undefined) decls.push(`  left: ${box.pins.left};`);
  }

  if (box.widthMode === "fill") {
    if (parentDisplay === "stack-h") {
      decls.push(`  flex: 1 1 0%;`, `  min-width: 0;`);
    } else {
      decls.push(`  width: 100%;`, `  min-width: 0;`);
    }
  } else if (box.widthMode === "hug") {
    decls.push(`  width: fit-content;`);
    if (parentDisplay === "stack-h") decls.push(`  flex-shrink: 0;`);
  } else if (
    box.widthMode === "fixed" ||
    box.widthMode === "relative" ||
    box.widthMode === "viewport"
  ) {
    const fallbackWidth = box.widthMode === "viewport" ? "100vw" : "auto";
    decls.push(`  width: ${box.widthValue || fallbackWidth};`);
    if (parentDisplay === "stack-h") decls.push(`  flex-shrink: 0;`);
  }

  if (box.heightMode === "fill") {
    if (parentDisplay === "stack-v") {
      decls.push(`  flex: 1 1 0%;`, `  min-height: 0;`);
    } else {
      decls.push(`  height: 100%;`);
    }
  } else if (box.heightMode === "hug") {
    decls.push(`  height: auto;`);
  } else if (
    box.heightMode === "fixed" ||
    box.heightMode === "relative" ||
    box.heightMode === "viewport"
  ) {
    const fallbackHeight = box.heightMode === "viewport" ? "100vh" : "auto";
    decls.push(`  height: ${box.heightValue || fallbackHeight};`);
    if (parentDisplay === "stack-v") decls.push(`  flex-shrink: 0;`);
  }

  if (box.minWidth) decls.push(`  min-width: ${box.minWidth};`);
  if (box.maxWidth) decls.push(`  max-width: ${box.maxWidth};`, `  margin-inline: auto;`);
  if (box.minHeight) decls.push(`  min-height: ${box.minHeight};`);
  if (box.maxHeight) decls.push(`  max-height: ${box.maxHeight};`);
  if (box.aspectRatio) decls.push(`  aspect-ratio: ${box.aspectRatio};`);
  if (box.overflow) decls.push(`  overflow: ${box.overflow};`);

  const effectiveZ = box.zIndex ?? stackTierZ ?? 0;
  if (effectiveZ > 0) {
    decls.push(`  z-index: ${effectiveZ};`);
  }

  return decls;
}

function buildFrameCssDeclarations(fl: Partial<StudioFrameLayout>): string[] {
  const decls: string[] = [];
  if (fl.display === "grid") {
    decls.push(
      `  display: grid;`,
      `  grid-template-columns: repeat(${fl.gridColumns ?? 2}, minmax(0, 1fr));`,
    );
  } else if (fl.display === "free") {
    decls.push(`  position: relative;`);
  } else if (fl.display === "stack-h" || fl.display === "stack-v") {
    decls.push(
      `  display: flex;`,
      `  flex-direction: ${fl.display === "stack-h" ? "row" : "column"};`,
      ...(fl.wrap ? [`  flex-wrap: wrap;`] : [`  flex-wrap: nowrap;`]),
    );
  }
  if (fl.gap !== undefined && fl.display !== "free") {
    decls.push(`  gap: ${fl.gap}px;`);
  }
  if (fl.alignItems && fl.display !== "free") {
    decls.push(`  align-items: ${mapAlign(fl.alignItems)};`);
  }
  if (fl.justifyContent && fl.display !== "free") {
    decls.push(`  justify-content: ${mapJustify(fl.justifyContent)};`);
  }
  if (fl.padding) {
    decls.push(
      `  padding: ${fl.padding.top}px ${fl.padding.right}px ${fl.padding.bottom}px ${fl.padding.left}px;`,
    );
  }
  return decls;
}

function buildResponsivePatchDeclarations(
  patch: StudioNodeLayoutPatch,
  parentDisplay?: StudioFrameLayout["display"],
): string[] {
  const decls: string[] = [];
  if (patch.hidden === true) {
    decls.push(`    display: none !important;`);
    return decls;
  }
  const boxDecls = buildBoxCssDeclarations(patch, parentDisplay).map((l) => `  ${l}`);
  const frameDecls = buildFrameCssDeclarations(patch).map((l) => `  ${l}`);
  decls.push(...boxDecls, ...frameDecls);
  if (patch.fontSize && FONT_SIZE_MAP[patch.fontSize]) {
    decls.push(`    font-size: ${FONT_SIZE_MAP[patch.fontSize]};`);
  }
  if (patch.textAlign) {
    decls.push(`    text-align: ${patch.textAlign};`);
  }
  return decls;
}

function resolveMotionPropsExpr(motion?: MotionPreset): string | null {
  if (!motion || motion.preset === "none") return null;
  const duration = ((motion.durationMs ?? 250) / 1000).toFixed(2);
  const delay = ((motion.delayMs ?? 0) / 1000).toFixed(2);
  const transition = `{ duration: ${duration}, delay: ${delay} }`;
  const hoverAttr = motion.hoverScale ? ` whileHover={{ scale: ${motion.hoverScale} }}` : "";
  const tapAttr = motion.tapScale ? ` whileTap={{ scale: ${motion.tapScale} }}` : "";

  switch (motion.preset) {
    case "fade":
      return `initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={${transition}}${hoverAttr}${tapAttr}`;
    case "slide-up":
      return `initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }} transition={${transition}}${hoverAttr}${tapAttr}`;
    case "slide-down":
      return `initial={{ opacity: 0, y: -16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }} transition={${transition}}${hoverAttr}${tapAttr}`;
    case "slide-left":
      return `initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} transition={${transition}}${hoverAttr}${tapAttr}`;
    case "slide-right":
      return `initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={${transition}}${hoverAttr}${tapAttr}`;
    case "scale":
      return `initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.94 }} transition={${transition}}${hoverAttr}${tapAttr}`;
    case "hover-lift":
      return `whileHover={{ y: -4, scale: ${motion.hoverScale ?? 1.02} }} transition={${transition}}${tapAttr}`;
    case "spring":
      return `initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 260, damping: 20, delay: ${delay} }}${hoverAttr}${tapAttr}`;
    default:
      return null;
  }
}

function buildVisibilityExpr(rule?: VisibilityRule): string | null {
  if (!rule || rule.mode === "always") return null;
  if (rule.mode === "expression" && rule.expression?.trim()) {
    return `Boolean(${rule.expression.trim()})`;
  }
  if (!rule.stateName?.trim()) return null;
  const stateVar = toCamelCase(rule.stateName);
  switch (rule.mode) {
    case "state_truthy":
      return `Boolean(${stateVar})`;
    case "state_falsy":
      return `!Boolean(${stateVar})`;
    case "equals":
      return `String(${stateVar} ?? "") === ${JSON.stringify(rule.compareValue ?? "")}`;
    case "not_equals":
      return `String(${stateVar} ?? "") !== ${JSON.stringify(rule.compareValue ?? "")}`;
    default:
      return null;
  }
}

export interface CompileStudioTreeParams {
  rootFrame: StudioFrameNode;
  outputDir: string;
  compName: string;
  isLayout?: boolean;
  sections?: PageSection[];
  eventComponents?: EventComponentMeta[];
  sectionUnmountOptions?: SectionUnmountOptions;
  customComponents?: CustomStudioComponent[];
}

/**
 * Compiles a recursive Framer-style StudioFrameNode tree (for either a Next.js Layout
 * with `{children}` or a Page/Section) into separated Controller (.ts), UI (.tsx),
 * and Flexbox/CSS Module (.module.css) files.
 */
export function compileStudioTreeToFiles(
  params: CompileStudioTreeParams,
): CompiledFile[] {
  const {
    rootFrame,
    outputDir,
    compName,
    isLayout = false,
    sections = [],
    eventComponents = [],
    sectionUnmountOptions,
    customComponents = [],
  } = params;

  const files: CompiledFile[] = [];
  const allComponents = collectStudioComponentNodes(rootFrame);
  const controllerHookName = `use${compName}Controller`;

  const allSectionStates = sections.flatMap((s) => s.states || []);
  const allSectionStateObjects = sections.flatMap((s) => s.stateObjects || []);
  const allSectionActions = sections.flatMap((s) => s.actions || []);

  const findMatchingEventComponent = (
    actionId?: string,
    actionName?: string,
  ): EventComponentMeta | undefined => {
    if (!actionId && !actionName) return undefined;
    const cleanName = actionName?.trim().toLowerCase();
    return eventComponents.find((c) => {
      if (actionId && (c.eventItem?.id === actionId || c.componentName === actionId)) return true;
      if (cleanName) {
        if (c.eventName.trim().toLowerCase() === cleanName) return true;
        if (c.componentName.toLowerCase() === cleanName) return true;
        if (c.componentName.replace(/Action$/i, "").toLowerCase() === cleanName) return true;
      }
      return false;
    });
  };

  // =========================================================================
  // 1. CONTROLLER FILE (for pages/sections or interactive layouts)
  // =========================================================================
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

  allSectionStateObjects.forEach((st) => {
    const varName = toCamelCase(st.name || "state");
    const setterName = `set${toPascalCase(st.name || "state")}`;
    if (st.storeName) {
      storeNames.add(st.storeName);
      const cleanStore = st.storeName.replace(/Store$/i, "");
      const hookName = `use${cleanStore.charAt(0).toUpperCase() + cleanStore.slice(1)}Store`;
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
    const resolvedStore = storeName || findStoreNameForState(stateName, stateId);
    if (resolvedStore) {
      storeNames.add(resolvedStore);
      const cleanStore = resolvedStore.replace(/Store$/i, "");
      const hookName = `use${cleanStore.charAt(0).toUpperCase() + cleanStore.slice(1)}Store`;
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
      const isArr = typeHint === "table" || typeHint === "chat";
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
      item.propMappings?.chatMessagesBinding ||
      item.propMappings?.valueBinding;
    const valStore = item.valueStoreName || item.propMappings?.chatMessagesStoreName;
    ensureBindingStateVar(valState, valStore, item.valueStateId, item.componentType);
    ensureBindingStateVar(item.disabledStateName, item.disabledStoreName, undefined, "switch");
    ensureBindingStateVar(item.loadingStateName, item.loadingStoreName, undefined, "switch");
    if (item.visibilityRule?.stateName) {
      ensureBindingStateVar(
        item.visibilityRule.stateName,
        item.visibilityRule.storeName,
        undefined,
        "switch",
      );
    }

    // Scan unified StudioBindingSource map
    if (item.bindings) {
      for (const [propKey, src] of Object.entries(item.bindings)) {
        if (src.kind === "state" && src.stateName) {
          const hint =
            propKey === "checked" || propKey === "pressed" || propKey === "open" || propKey === "disabled" || propKey === "readOnly" || propKey === "loading"
              ? "switch"
              : propKey === "rows" || propKey === "messages"
                ? "table"
                : item.componentType;
          ensureBindingStateVar(src.stateName, src.storeName, undefined, hint);
        }
      }
    }
    if (item.collectionConfig?.itemsBinding?.kind === "state" && item.collectionConfig.itemsBinding.stateName) {
      ensureBindingStateVar(
        item.collectionConfig.itemsBinding.stateName,
        item.collectionConfig.itemsBinding.storeName,
        undefined,
        "table",
      );
    }
  });

  const collectRepeatStates = (node: StudioNode) => {
    if (node.repeat?.enabled && node.repeat.arrayStateName) {
      ensureBindingStateVar(
        node.repeat.arrayStateName,
        node.repeat.storeName,
        undefined,
        "table",
      );
    }
    if (node.nodeType === "frame") {
      node.children.forEach(collectRepeatStates);
    } else if (node.nodeType === "component" && node.slots) {
      Object.values(node.slots).forEach(collectRepeatStates);
    }
  };
  collectRepeatStates(rootFrame);

  const actionEntries: string[] = [];
  const emittedActionKeys = new Set<string>();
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
    const matchedAct = findMatchingEventComponent(actionId, actionName);

    const payloadExpr =
      declaredPrimitiveLocalVars.size > 0
        ? `{ ${Array.from(declaredPrimitiveLocalVars).join(", ")}, ...(extraPayload || {}) }`
        : `extraPayload`;

    if (matchedAct) {
      usedActionHandlers.add(matchedAct.componentName);
      actionEntries.push(
        `      ${handlerKey}: async (extraPayload?: Record<string, string | number | boolean | null | undefined>) => {\n        await handle${matchedAct.componentName}({ onTrigger, payload: ${payloadExpr} });\n      },`,
      );
    } else {
      actionEntries.push(
        `      ${handlerKey}: async (extraPayload?: Record<string, string | number | boolean | null | undefined>) => {\n        await onTrigger?.(${JSON.stringify(actName)}, ${JSON.stringify(actEvent)}, ${resolveActionTriggerUrl(actUrl, actName, eventComponents)}, ${JSON.stringify(actMethod)}, false, undefined, undefined, extraPayload);\n      },`,
      );
    }
  };

  allComponents.forEach((item) => {
    const safeKey = toSafeCssIdent(item.id);
    if (item.actionId || item.actionName) {
      registerActionHandler(
        `on_${safeKey}`,
        item.actionId,
        item.actionName || item.name,
        item.triggerEvent || "click",
      );
    }
    if (item.eventBindings) {
      for (const [evName, ev] of Object.entries(item.eventBindings)) {
        if (ev.targetKind === "action" && (ev.actionId || ev.actionName)) {
          registerActionHandler(
            `on_${safeKey}_${toSafeCssIdent(evName)}`,
            ev.actionId,
            ev.actionName,
            evName,
          );
          if (evName === "click" || evName === "submit" || evName === "change") {
            registerActionHandler(
              `on_${safeKey}`,
              ev.actionId,
              ev.actionName,
              evName,
            );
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
  const needsUseEffect = unmountHooks.length > 0 || unmountInline.length > 0;
  const needsUseState = stateLines.some((l) => l.includes("useState<"));
  const needsController =
    !isLayout ||
    stateLines.length > 0 ||
    actionEntries.length > 0 ||
    visibilityEntries.length > 0 ||
    needsUseEffect;

  if (needsController) {
    const controllerReactHooks = [
      ...(needsUseState ? ["useState"] : []),
      ...(needsUseEffect ? ["useEffect"] : []),
    ];
    const needsUnmountRouter = unmountHooks.some((h) => h.needsRouter);
    const needsUnmountParams = unmountHooks.some((h) => h.needsParams);
    const needsUnmountSearchParams = unmountHooks.some((h) => h.needsSearchParams);
    const controllerNavImports: string[] = [];
    if (needsUnmountRouter) controllerNavImports.push("useRouter");
    if (needsUnmountParams) controllerNavImports.push("useParams");
    if (needsUnmountSearchParams) controllerNavImports.push("useSearchParams");

    const controllerStoreImports = Array.from(storeNames)
      .map((sName) => {
        const clean = sName.replace(/Store$/i, "");
        const hookName = `use${clean.charAt(0).toUpperCase() + clean.slice(1)}Store`;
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
        return `      void ${h.handlerName}(${ctxArgs.length > 0 ? `{ ${ctxArgs.join(", ")} }` : ""});`;
      }),
    ];

    const valuesEntries = Array.from(declaredVars).map((v) => `      ${v},`);
    const settersEntries = Array.from(declaredSetters).map((s) => `      ${s},`);

    const controllerCode = `"use client";

${controllerReactHooks.length > 0 ? `import { ${controllerReactHooks.join(", ")} } from "react";\n` : ""}${controllerNavImports.length > 0 ? `import { ${controllerNavImports.join(", ")} } from "next/navigation";\n` : ""}${controllerStoreImports ? `${controllerStoreImports}\n` : ""}${controllerActionImports ? `${controllerActionImports}\n` : ""}${controllerUnmountImports ? `${controllerUnmountImports}\n` : ""}
export interface ${compName}TriggerFn {
  (
    eventName: string,
    eventType: string,
    url: string,
    method: string,
    requireAuth?: boolean,
    customHeaders?: Record<string, string>,
    queryParams?: Record<string, string>,
    requestBody?: Record<string, string | number | boolean | null | undefined>,
  ): Promise<unknown> | void;
}

export function ${controllerHookName}({ onTrigger }: { onTrigger?: ${compName}TriggerFn }) {
${stateLines.join("\n")}${needsUnmountRouter ? "\n  const router = useRouter();" : ""}${needsUnmountParams ? "\n  const routeParams = useParams();" : ""}${needsUnmountSearchParams ? "\n  const routeSearchParams = useSearchParams();" : ""}
${needsUseEffect ? `\n  useEffect(() => {\n    return () => {\n${unmountBodyLines.join("\n")}\n    };\n  }, []);\n` : ""}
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

    files.push({
      filename: `${outputDir}/use${compName}Controller.ts`,
      language: "typescript",
      content: controllerCode,
    });
  }

  // =========================================================================
  // 2. CSS MODULE FILE (<CompName>.module.css)
  // =========================================================================
  const cssBaseRules: string[] = [];
  const tabletMediaRules: string[] = [];
  const mobileMediaRules: string[] = [];

  const emitCssRecursive = (
    node: StudioNode,
    parentDisplay?: StudioFrameLayout["display"],
  ) => {
    const safeId = toSafeCssIdent(node.id);
    const className = `node_${safeId}`;
    const stackZ = resolveStackTierZIndex(node.stackTier, node.zOrder);
    const isSidebar = isSidebarStudioNode(node);
    const resolvedBoxLayout = isSidebar
      ? applyFrozenSidebarPosition(node.layout)
      : node.layout;
    const boxDecls = buildBoxCssDeclarations(resolvedBoxLayout, parentDisplay, stackZ);
    if (
      isSidebar &&
      resolvedBoxLayout.widthMode !== "fill"
    ) {
      const sideBinding = resolveNodeBinding(node, "sidebarSide");
      const rawSide =
        sideBinding?.kind === "static"
          ? String(sideBinding.value ?? "")
          : node.propMappings?.sidebarSide || "left";
      if (rawSide === "right") {
        if (
          resolvedBoxLayout.position === "absolute" ||
          resolvedBoxLayout.position === "fixed"
        ) {
          if (
            resolvedBoxLayout.pins?.left === undefined &&
            resolvedBoxLayout.pins?.right === undefined
          ) {
            boxDecls.push(`  right: 0px;`);
          }
        } else {
          boxDecls.push(`  margin-left: auto;`);
          if (resolvedBoxLayout.maxWidth) {
            boxDecls.push(`  margin-right: 0;`);
          }
          if (parentDisplay === "stack-v" || !parentDisplay) {
            boxDecls.push(`  align-self: flex-end;`);
          } else if (parentDisplay === "grid") {
            boxDecls.push(`  justify-self: end;`);
          }
        }
      }
    }
    const frameDecls =
      node.nodeType === "frame"
        ? buildFrameCssDeclarations(node.frameLayout)
        : node.nodeType === "children-slot"
          ? [`  display: flex;`, `  flex-direction: column;`, `  min-height: 0;`]
          : [];
    const styleDecls = buildStyleTokenCssDeclarations(node.style);

    cssBaseRules.push(
      `.${className} {`,
      ...(node.hidden ? [`  display: none;`] : []),
      ...boxDecls,
      ...frameDecls,
      ...styleDecls,
      `}`,
    );

    const tabletPatch = isSidebar
      ? stripSidebarFrozenPositionFromPatch(node.responsive?.tablet)
      : node.responsive?.tablet;
    if (tabletPatch) {
      const tDecls = buildResponsivePatchDeclarations(
        tabletPatch,
        parentDisplay,
      );
      if (tDecls.length > 0) {
        tabletMediaRules.push(`  .${className} {`, ...tDecls, `  }`);
      }
    }

    const mobilePatch = isSidebar
      ? stripSidebarFrozenPositionFromPatch(node.responsive?.mobile)
      : node.responsive?.mobile;
    if (mobilePatch) {
      const mDecls = buildResponsivePatchDeclarations(
        mobilePatch,
        parentDisplay,
      );
      if (mDecls.length > 0) {
        mobileMediaRules.push(`  .${className} {`, ...mDecls, `  }`);
      }
    }

    if (node.nodeType === "frame") {
      node.children.forEach((child) => emitCssRecursive(child, node.frameLayout.display));
    } else if (node.nodeType === "component" && node.slots) {
      Object.values(node.slots).forEach((slotFrame) =>
        emitCssRecursive(slotFrame, slotFrame.frameLayout.display),
      );
    }
  };

  emitCssRecursive(rootFrame, "stack-v");

  const cssBlocks = [
    cssBaseRules.join("\n\n"),
    tabletMediaRules.length > 0
      ? `@media (max-width: 1023px) {\n${tabletMediaRules.join("\n")}\n}`
      : "",
    mobileMediaRules.length > 0
      ? `@media (max-width: 767px) {\n${mobileMediaRules.join("\n")}\n}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  files.push({
    filename: `${outputDir}/${compName}.module.css`,
    language: "css",
    content: `${cssBlocks}\n`,
  });

  // =========================================================================
  // 3. UI TSX FILE (<CompName>.tsx)
  // =========================================================================
  const shadcnImportMap = new Map<string, Set<string>>();
  const addShadcnImport = (modulePath: string, symbols: string[]) => {
    const existing = shadcnImportMap.get(modulePath) || new Set<string>();
    symbols.forEach((s) => existing.add(s));
    shadcnImportMap.set(modulePath, existing);
  };
  const nextImports = new Set<string>();
  const nextNavImports = new Set<string>();
  const reactImports = new Set<string>();
  const customImports = new Set<string>();
  const lucideImports = new Set<string>();
  const resolveOptionalLucideIconSym = (
    item: StudioComponentNode,
    fallback?: string,
  ): string | undefined => {
    const iconRes = resolveBindingExpr(item, "icon");
    const raw =
      iconRes.isStatic && iconRes.staticValue !== undefined
        ? String(iconRes.staticValue).trim()
        : item.propMappings?.icon?.trim() || "";
    const candidate = raw || fallback || "";
    if (!candidate) return undefined;
    const pascal = candidate
      .split(/[-_\s]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join("");
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(pascal)) {
      if (fallback) lucideImports.add(fallback);
      return fallback;
    }
    lucideImports.add(pascal);
    return pascal;
  };
  let needsFramerMotion = false;
  let needsAnimatePresence = false;
  let needsReadFieldHelper = false;
  let needsRouteParams = false;
  let needsSearchParams = false;

  const resolveBindingExpr = (
    item: StudioComponentNode,
    propKey: string,
  ): {
    isStatic: boolean;
    staticValue?: string | number | boolean | string[];
    expr?: string;
    setter?: string;
  } => {
    const b: StudioBindingSource | undefined = resolveNodeBinding(item, propKey);
    if (!b) return { isStatic: true, staticValue: undefined };
    if (b.kind === "static") {
      return { isStatic: true, staticValue: b.value };
    }
    if (b.kind === "state") {
      if (!b.stateName) return { isStatic: true, staticValue: undefined };
      const base = `ctrl.values.${toCamelCase(b.stateName)}`;
      const expr = b.fieldPath
        ? (needsReadFieldHelper = true, `readStudioField(${base}, ${JSON.stringify(b.fieldPath)})`)
        : base;
      const setter = !b.fieldPath
        ? `ctrl.setters.set${toPascalCase(b.stateName)}`
        : undefined;
      return { isStatic: false, expr, setter };
    }
    if (b.kind === "loopItem") {
      const alias = toCamelCase(b.itemAlias || "item");
      if (b.useIndex) {
        return { isStatic: false, expr: `${alias}Idx` };
      }
      if (b.fieldPath) {
        needsReadFieldHelper = true;
        return {
          isStatic: false,
          expr: `readStudioField(${alias}, ${JSON.stringify(b.fieldPath)})`,
        };
      }
      return { isStatic: false, expr: alias };
    }
    if (b.kind === "route") {
      if (b.source === "query") {
        needsSearchParams = true;
        nextNavImports.add("useSearchParams");
        return {
          isStatic: false,
          expr: `routeSearchParams?.get(${JSON.stringify(b.key)})`,
        };
      }
      needsRouteParams = true;
      nextNavImports.add("useParams");
      return {
        isStatic: false,
        expr: `routeParams?.[${JSON.stringify(b.key)}]`,
      };
    }
    if (b.kind === "expression") {
      return { isStatic: false, expr: `(${b.expr || "undefined"})` };
    }
    return { isStatic: true, staticValue: undefined };
  };

  const renderTextSlotContent = (
    item: StudioComponentNode,
    propKey: string,
    fallback: string,
  ): string => {
    const resolved = resolveBindingExpr(item, propKey);
    if (resolved.isStatic) {
      return resolved.staticValue !== undefined
        ? String(resolved.staticValue)
        : fallback;
    }
    return `{String(${resolved.expr} ?? ${JSON.stringify(fallback)})}`;
  };

  const renderStringPropAttr = (
    item: StudioComponentNode,
    propKey: string,
    attrName: string,
    fallback: string,
  ): string => {
    const resolved = resolveBindingExpr(item, propKey);
    if (resolved.isStatic) {
      const val =
        resolved.staticValue !== undefined ? String(resolved.staticValue) : fallback;
      return ` ${attrName}={${JSON.stringify(val)}}`;
    }
    return ` ${attrName}={String(${resolved.expr} ?? ${JSON.stringify(fallback)})}`;
  };

  let activeOverlayKind: "dialog" | "alert-dialog" | "sheet" | "drawer" | "popover" | null = null;

  const renderSlotChildrenJsx = (
    item: StudioComponentNode,
    slotKey: string,
    depth: number,
  ): string => {
    const slotFrame = item.slots?.[slotKey];
    if (!slotFrame) return "";
    return renderNodeJsx(slotFrame, depth);
  };

  const renderOverlaySlotWithKind = (
    item: StudioComponentNode,
    kind: "dialog" | "alert-dialog" | "sheet" | "drawer" | "popover",
    depth: number,
  ): string => {
    const prev = activeOverlayKind;
    activeOverlayKind = kind;
    try {
      return renderSlotChildrenJsx(item, "overlay", depth);
    } finally {
      activeOverlayKind = prev;
    }
  };

  const renderComponentInnerJsx = (item: StudioComponentNode, depth: number): string => {
    const itemType = item.componentType;
    const safeId = toSafeCssIdent(item.id);
    const labelText = item.label || item.name || itemType;
    const labelJsx = renderTextSlotContent(item, "label", labelText);

    const valResolved = resolveBindingExpr(item, "value");
    const valExpr = valResolved.expr || "";
    const setterVar = valResolved.setter || "";

    const disabledResolved = resolveBindingExpr(item, "disabled");
    const disabledAttr = !disabledResolved.isStatic && disabledResolved.expr
      ? ` disabled={Boolean(${disabledResolved.expr})}`
      : disabledResolved.staticValue === true
        ? " disabled"
        : "";

    const readOnlyResolved = resolveBindingExpr(item, "readOnly");
    const readOnlyAttr = !readOnlyResolved.isStatic && readOnlyResolved.expr
      ? ` readOnly={Boolean(${readOnlyResolved.expr})}`
      : readOnlyResolved.staticValue === true
        ? " readOnly"
        : "";

    const hasAction = Boolean(
      item.actionId ||
        item.actionName ||
        item.eventBindings?.click ||
        item.eventBindings?.submit,
    );
    const clickAttr =
      hasAction && needsController ? ` onClick={() => void ctrl.actions.on_${safeId}()}` : "";

    if ((itemType === "custom" || item.customComponentId) && customComponents.length > 0) {
      const customComp = customComponents.find(
        (c) => c.id === item.customComponentId || c.name === item.name,
      );
      if (customComp) {
        const compSymbol = toPascalCase(customComp.name || "CustomBrick");
        customImports.add(`import { ${compSymbol} } from "@/components/custom/${compSymbol}";`);
        return `<${compSymbol}${hasAction && needsController ? ` onAction={() => void ctrl.actions.on_${safeId}()}` : ""} />`;
      }
    }

    switch (itemType) {
      case "link": {
        nextImports.add('import Link from "next/link";');
        const hrefResolved = resolveBindingExpr(item, "href");
        const hrefAttr = hrefResolved.isStatic
          ? JSON.stringify(String(hrefResolved.staticValue || item.href || "/"))
          : `String(${hrefResolved.expr} ?? "/")`;
        return `<Link href={${hrefAttr}} className="inline-flex items-center text-sm font-medium text-primary hover:underline">${labelJsx}</Link>`;
      }
      case "image": {
        const srcAttr = renderStringPropAttr(item, "src", "src", item.src || "/placeholder.svg");
        const altAttr = renderStringPropAttr(item, "alt", "alt", item.alt || labelText);
        return `<img${srcAttr}${altAttr} className="w-full h-full object-cover rounded-md" />`;
      }
      case "button": {
        addShadcnImport("@workspace/ui/components/button", ["Button"]);
        const sizeResolved = resolveBindingExpr(item, "buttonSize");
        const btnSize = sizeResolved.isStatic && sizeResolved.staticValue
          ? String(sizeResolved.staticValue)
          : item.propMappings?.buttonSize || "default";
        const loadingResolved = resolveBindingExpr(item, "loading");
        const spinnerJsx = !loadingResolved.isStatic && loadingResolved.expr
          ? `{Boolean(${loadingResolved.expr}) && <Spinner className="size-3 mr-1" />}`
          : "";
        if (spinnerJsx) {
          addShadcnImport("@workspace/ui/components/spinner", ["Spinner"]);
        }
        const iconSym = resolveOptionalLucideIconSym(item);
        const posRes = resolveBindingExpr(item, "iconPosition");
        const iconPos =
          posRes.isStatic && posRes.staticValue
            ? String(posRes.staticValue)
            : item.propMappings?.iconPosition || "left";
        const iconJsx = iconSym ? `<${iconSym} className="size-4 shrink-0" />` : "";
        const isIconOnly = btnSize === "icon" && Boolean(iconSym);
        const innerJsx = isIconOnly
          ? `${spinnerJsx}${iconJsx}`
          : iconPos === "right"
            ? `${spinnerJsx}${labelJsx}${iconJsx}`
            : `${spinnerJsx}${iconJsx}${labelJsx}`;
        return `<Button variant="${item.variant || "default"}" size="${btnSize}"${disabledAttr}${clickAttr} className="cursor-pointer gap-1.5">${innerJsx}</Button>`;
      }
      case "button-group": {
        addShadcnImport("@workspace/ui/components/button-group", ["ButtonGroup"]);
        addShadcnImport("@workspace/ui/components/button", ["Button"]);
        const opts = item.collectionConfig?.options || [
          { id: "opt-1", label: "Left", value: "left" },
          { id: "opt-2", label: "Right", value: "right" },
        ];
        const orientResolved = resolveBindingExpr(item, "orientation");
        const orient = orientResolved.isStatic && orientResolved.staticValue ? String(orientResolved.staticValue) : "horizontal";
        const btnsJsx = opts
          .map((o) => `<Button key=${JSON.stringify(o.id)} variant="${item.variant || "outline"}" size="sm">${o.label}</Button>`)
          .join("");
        return `<ButtonGroup orientation="${orient}">${btnsJsx}</ButtonGroup>`;
      }
      case "input": {
        addShadcnImport("@workspace/ui/components/input", ["Input"]);
        const phAttr = renderStringPropAttr(item, "placeholder", "placeholder", item.propMappings?.placeholder || item.placeholder || labelText);
        const typeResolved = resolveBindingExpr(item, "inputType");
        const inType = typeResolved.isStatic && typeResolved.staticValue ? String(typeResolved.staticValue) : item.propMappings?.inputType || "text";
        const valProps =
          valExpr && setterVar
            ? ` value={String(${valExpr} ?? "")} onChange={(e) => ${setterVar}(e.target.value)}`
            : valExpr
              ? ` defaultValue={String(${valExpr} ?? "")}`
              : "";
        return `<Input type="${inType}"${phAttr}${valProps}${disabledAttr}${readOnlyAttr} className="w-full" />`;
      }
      case "input-group": {
        addShadcnImport("@workspace/ui/components/input-group", [
          "InputGroup",
          "InputGroupAddon",
          "InputGroupInput",
          "InputGroupText",
        ]);
        const prefixText = renderTextSlotContent(item, "prefixText", "");
        const suffixText = renderTextSlotContent(item, "suffixText", "");
        const iconSym = resolveOptionalLucideIconSym(item);
        const startAddon = iconSym || prefixText
          ? `<InputGroupAddon align="inline-start"><InputGroupText className="gap-1">${iconSym ? `<${iconSym} className="size-3.5 shrink-0" />` : ""}${prefixText}</InputGroupText></InputGroupAddon>`
          : "";
        const phAttr = renderStringPropAttr(item, "placeholder", "placeholder", "Enter value...");
        const valProps =
          valExpr && setterVar
            ? ` value={String(${valExpr} ?? "")} onChange={(e) => ${setterVar}(e.target.value)}`
            : valExpr
              ? ` defaultValue={String(${valExpr} ?? "")}`
              : "";
        return `<InputGroup>${startAddon}<InputGroupInput${phAttr}${valProps}${disabledAttr}${readOnlyAttr} />${suffixText ? `<InputGroupAddon align="inline-end"><InputGroupText>${suffixText}</InputGroupText></InputGroupAddon>` : ""}</InputGroup>`;
      }
      case "input-otp": {
        addShadcnImport("@workspace/ui/components/input-otp", ["InputOTP"]);
        const maxLenResolved = resolveBindingExpr(item, "maxLength");
        const maxLen = maxLenResolved.isStatic && maxLenResolved.staticValue ? Number(maxLenResolved.staticValue) || 6 : 6;
        const valProps =
          valExpr && setterVar
            ? ` value={String(${valExpr} ?? "")} onChange={(v) => ${setterVar}(v)}`
            : "";
        return `<InputOTP maxLength={${maxLen}}${valProps}${disabledAttr} />`;
      }
      case "textarea": {
        addShadcnImport("@workspace/ui/components/textarea", ["Textarea"]);
        const phAttr = renderStringPropAttr(item, "placeholder", "placeholder", item.propMappings?.placeholder || item.placeholder || labelText);
        const valProps =
          valExpr && setterVar
            ? ` value={String(${valExpr} ?? "")} onChange={(e) => ${setterVar}(e.target.value)}`
            : valExpr
              ? ` defaultValue={String(${valExpr} ?? "")}`
              : "";
        return `<Textarea${phAttr}${valProps}${disabledAttr}${readOnlyAttr} className="w-full" />`;
      }
      case "select": {
        addShadcnImport("@workspace/ui/components/select", [
          "Select",
          "SelectContent",
          "SelectItem",
          "SelectTrigger",
          "SelectValue",
        ]);
        const phAttr = renderStringPropAttr(item, "placeholder", "placeholder", labelText);
        const valProps =
          valExpr && setterVar
            ? ` value={String(${valExpr} ?? "")} onValueChange={(v) => ${setterVar}(v)}`
            : "";
        const cc = item.collectionConfig;
        let itemsJsx = `<SelectItem value="option-1">Option 1</SelectItem><SelectItem value="option-2">Option 2</SelectItem>`;
        if (cc?.optionsMode === "dynamic" && cc.itemsBinding?.kind === "state" && cc.itemsBinding.stateName) {
          needsReadFieldHelper = true;
          const arrExpr = `ctrl.values.${toCamelCase(cc.itemsBinding.stateName)}`;
          const lf = JSON.stringify(cc.labelField || "label");
          const vf = JSON.stringify(cc.valueField || "value");
          itemsJsx = `{(Array.isArray(${arrExpr}) ? ${arrExpr} : []).map((opt: unknown, idx: number) => { const v = String(readStudioField(opt, ${vf}) ?? idx); const l = String(readStudioField(opt, ${lf}) ?? v); return <SelectItem key={v} value={v}>{l}</SelectItem>; })}`;
        } else if (cc?.options && cc.options.length > 0) {
          itemsJsx = cc.options
            .map((o) => `<SelectItem key=${JSON.stringify(o.id)} value=${JSON.stringify(o.value)}>${o.label}</SelectItem>`)
            .join("");
        }
        return `<Select${valProps}${disabledAttr}><SelectTrigger className="w-full"><SelectValue${phAttr} /></SelectTrigger><SelectContent>${itemsJsx}</SelectContent></Select>`;
      }
      case "combobox": {
        addShadcnImport("@workspace/ui/components/select", [
          "Select",
          "SelectContent",
          "SelectItem",
          "SelectTrigger",
          "SelectValue",
        ]);
        const phAttr = renderStringPropAttr(item, "placeholder", "placeholder", "Search...");
        const valProps =
          valExpr && setterVar
            ? ` value={String(${valExpr} ?? "")} onValueChange={(v) => ${setterVar}(v)}`
            : "";
        const opts = item.collectionConfig?.options || [
          { id: "opt-1", label: "Option 1", value: "option-1" },
          { id: "opt-2", label: "Option 2", value: "option-2" },
        ];
        const itemsJsx = opts
          .map((o) => `<SelectItem key=${JSON.stringify(o.id)} value=${JSON.stringify(o.value)}>${o.label}</SelectItem>`)
          .join("");
        return `<Select${valProps}${disabledAttr}><SelectTrigger className="w-full"><SelectValue${phAttr} /></SelectTrigger><SelectContent>${itemsJsx}</SelectContent></Select>`;
      }
      case "radio-group": {
        addShadcnImport("@workspace/ui/components/radio-group", ["RadioGroup", "RadioGroupItem"]);
        addShadcnImport("@workspace/ui/components/label", ["Label"]);
        const valProps =
          valExpr && setterVar
            ? ` value={String(${valExpr} ?? "")} onValueChange={(v) => ${setterVar}(v)}`
            : "";
        const opts = item.collectionConfig?.options || [
          { id: "opt-1", label: "Option 1", value: "option-1" },
          { id: "opt-2", label: "Option 2", value: "option-2" },
        ];
        const itemsJsx = opts
          .map(
            (o) =>
              `<div key=${JSON.stringify(o.id)} className="flex items-center gap-2"><RadioGroupItem value=${JSON.stringify(o.value)} id=${JSON.stringify(`${safeId}_${o.id}`)} /><Label htmlFor=${JSON.stringify(`${safeId}_${o.id}`)}>${o.label}</Label></div>`,
          )
          .join("");
        return `<RadioGroup${valProps}${disabledAttr}>${itemsJsx}</RadioGroup>`;
      }
      case "switch": {
        addShadcnImport("@workspace/ui/components/switch", ["Switch"]);
        const chk = resolveBindingExpr(item, "checked");
        const chkExpr = chk.expr || valExpr;
        const chkSetter = chk.setter || setterVar;
        const checkedProps =
          chkExpr && chkSetter
            ? ` checked={Boolean(${chkExpr})} onCheckedChange={(c) => ${chkSetter}(c)}`
            : chkExpr
              ? ` checked={Boolean(${chkExpr})}`
              : "";
        return `<label className="flex items-center gap-2 text-sm cursor-pointer"><Switch${checkedProps}${disabledAttr} /><span>${labelJsx}</span></label>`;
      }
      case "checkbox": {
        addShadcnImport("@workspace/ui/components/checkbox", ["Checkbox"]);
        const chk = resolveBindingExpr(item, "checked");
        const chkExpr = chk.expr || valExpr;
        const chkSetter = chk.setter || setterVar;
        const checkedProps =
          chkExpr && chkSetter
            ? ` checked={Boolean(${chkExpr})} onCheckedChange={(c) => ${chkSetter}(Boolean(c))}`
            : chkExpr
              ? ` checked={Boolean(${chkExpr})}`
              : "";
        return `<label className="flex items-center gap-2 text-sm cursor-pointer"><Checkbox${checkedProps}${disabledAttr} /><span>${labelJsx}</span></label>`;
      }
      case "slider": {
        addShadcnImport("@workspace/ui/components/slider", ["Slider"]);
        const minRes = resolveBindingExpr(item, "min");
        const maxRes = resolveBindingExpr(item, "max");
        const stepRes = resolveBindingExpr(item, "step");
        const minVal = minRes.isStatic && minRes.staticValue !== undefined ? Number(minRes.staticValue) : 0;
        const maxVal = maxRes.isStatic && maxRes.staticValue !== undefined ? Number(maxRes.staticValue) : 100;
        const stepVal = stepRes.isStatic && stepRes.staticValue !== undefined ? Number(stepRes.staticValue) : 1;
        const valProps =
          valExpr && setterVar
            ? ` value={[Number(${valExpr}) || 0]} onValueChange={(vals) => ${setterVar}(vals[0] ?? 0)}`
            : valExpr
              ? ` value={[Number(${valExpr}) || 0]}`
              : ` defaultValue={[50]}`;
        return `<div className="flex flex-col gap-1.5 w-full"><span className="text-xs font-medium">${labelJsx}</span><Slider${valProps} min={${minVal}} max={${maxVal}} step={${stepVal}}${disabledAttr} /></div>`;
      }
      case "toggle": {
        addShadcnImport("@workspace/ui/components/toggle", ["Toggle"]);
        const prs = resolveBindingExpr(item, "pressed");
        const pressedProps =
          prs.expr && prs.setter
            ? ` pressed={Boolean(${prs.expr})} onPressedChange={(p) => ${prs.setter}(p)}`
            : "";
        return `<Toggle variant="${item.variant || "outline"}"${pressedProps}${disabledAttr}>${labelJsx}</Toggle>`;
      }
      case "toggle-group": {
        addShadcnImport("@workspace/ui/components/toggle-group", ["ToggleGroup", "ToggleGroupItem"]);
        const opts = item.collectionConfig?.options || [
          { id: "opt-1", label: "A", value: "a" },
          { id: "opt-2", label: "B", value: "b" },
        ];
        const valProps =
          valExpr && setterVar
            ? ` value={String(${valExpr} ?? "")} onValueChange={(v) => v && ${setterVar}(v)}`
            : "";
        const itemsJsx = opts
          .map((o) => `<ToggleGroupItem key=${JSON.stringify(o.id)} value=${JSON.stringify(o.value)}>${o.label}</ToggleGroupItem>`)
          .join("");
        return `<ToggleGroup type="single" variant="${item.variant || "outline"}"${valProps}${disabledAttr}>${itemsJsx}</ToggleGroup>`;
      }
      case "calendar": {
        addShadcnImport("@workspace/ui/components/calendar", ["Calendar"]);
        const valProps =
          valExpr && setterVar
            ? ` selected={${valExpr} ? new Date(String(${valExpr})) : undefined} onSelect={(d) => ${setterVar}(d ? d.toISOString() : "")}`
            : "";
        return `<Calendar mode="single"${valProps} />`;
      }
      case "field": {
        addShadcnImport("@workspace/ui/components/field", [
          "Field",
          "FieldDescription",
          "FieldError",
          "FieldLabel",
        ]);
        const descText = renderTextSlotContent(item, "description", "");
        const errRes = resolveBindingExpr(item, "error");
        const controlJsx = renderSlotChildrenJsx(item, "control", depth + 1);
        const errJsx = !errRes.isStatic && errRes.expr
          ? `{${errRes.expr} && <FieldError>{String(${errRes.expr})}</FieldError>}`
          : errRes.staticValue
            ? `<FieldError>${String(errRes.staticValue)}</FieldError>`
            : "";
        return `<Field><FieldLabel>${labelJsx}</FieldLabel>${controlJsx}${descText ? `<FieldDescription>${descText}</FieldDescription>` : ""}${errJsx}</Field>`;
      }
      case "badge": {
        addShadcnImport("@workspace/ui/components/badge", ["Badge"]);
        const badgeBody = renderTextSlotContent(item, "label", labelText);
        const iconSym = resolveOptionalLucideIconSym(item);
        const posRes = resolveBindingExpr(item, "iconPosition");
        const iconPos =
          posRes.isStatic && posRes.staticValue
            ? String(posRes.staticValue)
            : item.propMappings?.iconPosition || "left";
        const iconJsx = iconSym ? `<${iconSym} className="size-3 shrink-0" />` : "";
        const innerJsx = iconPos === "right" ? `${badgeBody}${iconJsx}` : `${iconJsx}${badgeBody}`;
        return `<Badge variant="${item.variant || "secondary"}"${clickAttr} className="gap-1">${innerJsx}</Badge>`;
      }
      case "icon": {
        const iconSym = resolveOptionalLucideIconSym(item, "Sparkles")!;
        const sizeRes = resolveBindingExpr(item, "iconSize");
        const iconSize =
          sizeRes.isStatic && sizeRes.staticValue !== undefined
            ? Number(sizeRes.staticValue) || 20
            : item.propMappings?.iconSize ?? 20;
        const swRes = resolveBindingExpr(item, "iconStrokeWidth");
        const strokeWidth =
          swRes.isStatic && swRes.staticValue !== undefined
            ? Number(swRes.staticValue) || 2
            : item.propMappings?.iconStrokeWidth ?? 2;
        return `<${iconSym} size={${iconSize}} strokeWidth={${strokeWidth}} className="shrink-0"${clickAttr} />`;
      }
      case "alert": {
        addShadcnImport("@workspace/ui/components/alert", ["Alert", "AlertDescription", "AlertTitle"]);
        const titleBody = renderTextSlotContent(item, "title", labelText);
        const descBody = renderTextSlotContent(item, "description", item.description || "Alert message");
        const iconSym = resolveOptionalLucideIconSym(item);
        const iconJsx = iconSym ? `<${iconSym} className="size-4" />` : "";
        return `<Alert variant="${item.variant === "destructive" ? "destructive" : "default"}">${iconJsx}<AlertTitle>${titleBody}</AlertTitle><AlertDescription>${descBody}</AlertDescription></Alert>`;
      }
      case "avatar": {
        addShadcnImport("@workspace/ui/components/avatar", ["Avatar", "AvatarFallback", "AvatarImage"]);
        const srcRes = resolveBindingExpr(item, "src");
        const fallbackBody = renderTextSlotContent(item, "fallback", labelText.slice(0, 2).toUpperCase());
        const imgJsx = srcRes.isStatic && srcRes.staticValue
          ? `<AvatarImage src={${JSON.stringify(String(srcRes.staticValue))}} alt={${JSON.stringify(labelText)}} />`
          : !srcRes.isStatic && srcRes.expr
            ? `{${srcRes.expr} && <AvatarImage src={String(${srcRes.expr})} alt={${JSON.stringify(labelText)}} />}`
            : "";
        return `<Avatar>${imgJsx}<AvatarFallback>${fallbackBody}</AvatarFallback></Avatar>`;
      }
      case "progress": {
        addShadcnImport("@workspace/ui/components/progress", ["Progress"]);
        const valExprStr = valExpr ? `Number(${valExpr}) || 0` : "60";
        return `<div className="flex flex-col gap-1 w-full"><span className="text-xs font-medium">${labelJsx}</span><Progress value={${valExprStr}} /></div>`;
      }
      case "skeleton": {
        addShadcnImport("@workspace/ui/components/skeleton", ["Skeleton"]);
        return `<Skeleton className="w-full h-6" />`;
      }
      case "spinner": {
        addShadcnImport("@workspace/ui/components/spinner", ["Spinner"]);
        return `<div className="inline-flex items-center gap-2 text-xs"><Spinner /><span>${labelJsx}</span></div>`;
      }
      case "kbd": {
        addShadcnImport("@workspace/ui/components/kbd", ["Kbd"]);
        return `<Kbd>${labelJsx}</Kbd>`;
      }
      case "empty": {
        addShadcnImport("@workspace/ui/components/empty", [
          "Empty",
          "EmptyContent",
          "EmptyDescription",
          "EmptyHeader",
          "EmptyTitle",
        ]);
        const titleBody = renderTextSlotContent(item, "title", "No items yet");
        const descBody = renderTextSlotContent(item, "description", "Create your first record to get started.");
        const iconSym = resolveOptionalLucideIconSym(item);
        const iconJsx = iconSym
          ? `<div className="mb-1 flex size-9 items-center justify-center rounded-lg bg-muted text-muted-foreground"><${iconSym} className="size-4" /></div>`
          : "";
        const actionsJsx = renderSlotChildrenJsx(item, "actions", depth + 1);
        return `<Empty><EmptyHeader>${iconJsx}<EmptyTitle>${titleBody}</EmptyTitle><EmptyDescription>${descBody}</EmptyDescription></EmptyHeader>${actionsJsx ? `<EmptyContent>${actionsJsx}</EmptyContent>` : ""}</Empty>`;
      }
      case "separator": {
        addShadcnImport("@workspace/ui/components/separator", ["Separator"]);
        return `<Separator className="my-2" />`;
      }
      case "aspect-ratio": {
        addShadcnImport("@workspace/ui/components/aspect-ratio", ["AspectRatio"]);
        const ratioRes = resolveBindingExpr(item, "ratio");
        const ratioStr = ratioRes.isStatic && ratioRes.staticValue ? String(ratioRes.staticValue) : "16/9";
        const [w, h] = ratioStr.split("/").map(Number);
        const ratioNum = w && h ? (w / h).toFixed(4) : "1.7778";
        const slotJsx = renderSlotChildrenJsx(item, "content", depth + 1);
        return `<AspectRatio ratio={${ratioNum}}>${slotJsx || `<div className="w-full h-full bg-muted rounded-md" />`}</AspectRatio>`;
      }
      case "text": {
        const textBody = renderTextSlotContent(item, "text", labelText);
        const cls =
          item.variant === "heading"
            ? "text-xl font-bold tracking-tight"
            : item.variant === "muted"
              ? "text-sm text-muted-foreground"
              : "text-sm";
        return `<div className="${cls}">${textBody}</div>`;
      }
      case "table": {
        addShadcnImport("@workspace/ui/components/table", [
          "Table",
          "TableBody",
          "TableCell",
          "TableHead",
          "TableHeader",
          "TableRow",
        ]);
        const rowsRes = resolveBindingExpr(item, "rows");
        const rowsTarget = rowsRes.expr || valExpr;
        const rowsExpr = rowsTarget ? `(Array.isArray(${rowsTarget}) ? ${rowsTarget} : [])` : "[]";
        const cols = item.collectionConfig?.columns && item.collectionConfig.columns.length > 0
          ? item.collectionConfig.columns
          : [{ id: "col-1", header: labelText, accessorPath: "name", cellKind: "text" as const }];
        const emptyText = renderTextSlotContent(item, "emptyText", item.collectionConfig?.emptyText || "No records");
        needsReadFieldHelper = true;
        const headCells = cols.map((c) => `<TableHead key=${JSON.stringify(c.id)}>${c.header}</TableHead>`).join("");
        const bodyCells = cols
          .map((c) => {
            const valRead = `readStudioField(row, ${JSON.stringify(c.accessorPath)})`;
            if (c.cellKind === "badge") {
              addShadcnImport("@workspace/ui/components/badge", ["Badge"]);
              return `<TableCell key=${JSON.stringify(c.id)}><Badge variant="secondary">{String(${valRead} ?? "")}</Badge></TableCell>`;
            }
            return `<TableCell key=${JSON.stringify(c.id)} className="text-xs">{String(${valRead} ?? "")}</TableCell>`;
          })
          .join("");
        return `<div className="rounded-md border overflow-auto w-full"><Table><TableHeader><TableRow>${headCells}</TableRow></TableHeader><TableBody>{${rowsExpr}.length === 0 ? (<TableRow><TableCell colSpan={${cols.length}} className="text-center text-xs text-muted-foreground py-6">${emptyText}</TableCell></TableRow>) : ${rowsExpr}.map((row: unknown, idx: number) => (<TableRow key={idx}>${bodyCells}</TableRow>))}</TableBody></Table></div>`;
      }
      case "chat": {
        addShadcnImport("@workspace/ui/components/chat", ["Chat"]);
        const msgRes = resolveBindingExpr(item, "messages");
        const msgTarget = msgRes.expr || valExpr;
        const messagesAttr = msgTarget ? ` messages={Array.isArray(${msgTarget}) ? (${msgTarget} as any) : undefined}` : "";
        const sendAttr =
          hasAction && needsController
            ? ` onSendMessage={async (text) => { await ctrl.actions.on_${safeId}({ message: text }); }}`
            : "";
        return `<Chat title="${item.propMappings?.chatTitle || labelText}" placeholder="${item.propMappings?.chatPlaceholder || "Type a message..."}"${messagesAttr}${sendAttr} />`;
      }
      case "topbar": {
        nextImports.add('import Link from "next/link";');
        addShadcnImport("@workspace/ui/components/button", ["Button"]);
        const pm = item.propMappings || {};
        const title = renderTextSlotContent(item, "topbarTitle", pm.topbarTitle || labelText);
        const navItems =
          pm.topbarStaticItems && pm.topbarStaticItems.length > 0
            ? pm.topbarStaticItems
            : [
                { id: "nav-1", name: "Home", link: "/" },
                { id: "nav-2", name: "Features", link: "/features" },
              ];
        const linksJsx = navItems
          .map(
            (n) =>
              `<Link key="${n.id}" href="${n.link || "/"}" className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors">${n.name}</Link>`,
          )
          .join("\n            ");
        const authBtns =
          pm.showAuthButtons ?? true
            ? `<div className="flex items-center gap-2"><Button variant="ghost" size="sm" asChild><Link href="${pm.signInLink || "/login"}">${pm.signInText || "Sign In"}</Link></Button><Button size="sm" asChild><Link href="${pm.registerLink || "/register"}">${pm.registerText || "Register"}</Link></Button></div>`
            : "";
        return `<header className="w-full border-b border-border bg-background/80 backdrop-blur px-6 py-3 flex items-center justify-between gap-4">
          <Link href="/" className="font-bold text-sm tracking-tight">${title}</Link>
          <nav className="flex items-center gap-5">
            ${linksJsx}
          </nav>
          ${authBtns}
        </header>`;
      }
      case "sidebar": {
        nextImports.add('import Link from "next/link";');
        const pm = item.propMappings || {};
        const title = renderTextSlotContent(item, "sidebarTitle", pm.sidebarTitle || labelText);
        const subtitle = renderTextSlotContent(item, "sidebarSubtitle", pm.sidebarSubtitle || "");
        const side = pm.sidebarSide === "right" ? "right" : "left";
        const variant =
          pm.sidebarVariant === "floating" || pm.sidebarVariant === "inset"
            ? pm.sidebarVariant
            : item.variant === "floating" || item.variant === "inset"
              ? item.variant
              : "sidebar";
        const collapsible =
          pm.sidebarCollapsible === "offcanvas" || pm.sidebarCollapsible === "none"
            ? pm.sidebarCollapsible
            : "icon";
        const showSearch = Boolean(pm.sidebarShowSearch);
        const showTrigger = pm.sidebarShowTrigger ?? true;
        const showRail = pm.sidebarShowRail ?? true;

        const sidebarSymbols = [
          "SidebarProvider",
          "Sidebar",
          "SidebarHeader",
          "SidebarContent",
          "SidebarGroup",
          "SidebarGroupLabel",
          "SidebarGroupContent",
          "SidebarMenu",
          "SidebarMenuItem",
          "SidebarMenuButton",
          "SidebarSeparator",
        ];
        if (showSearch) sidebarSymbols.push("SidebarInput");
        if (showTrigger && collapsible !== "none") sidebarSymbols.push("SidebarTrigger");
        if (showRail && collapsible !== "none") sidebarSymbols.push("SidebarRail");

        lucideImports.add("PanelLeft");

        const hasSlotGroups = Boolean(
          item.slots?.content?.children.some(
            (c) => c.nodeType === "component" && c.componentType === "sidebar-group",
          ),
        );
        const groups =
          pm.sidebarGroups && pm.sidebarGroups.length > 0
            ? pm.sidebarGroups
            : hasSlotGroups || (Array.isArray(pm.sidebarGroups) && pm.sidebarGroups.length === 0)
              ? []
              : [
                  {
                    id: "grp-1",
                    label: "Navigation",
                    items: pm.sidebarStaticItems || [
                      { id: "s1", name: "Dashboard", link: "/dashboard", icon: "LayoutDashboard" },
                      { id: "s2", name: "Settings", link: "/settings", icon: "Settings" },
                    ],
                  },
                ];

        const headerSlotJsx =
          item.slots?.header && item.slots.header.children.length > 0
            ? renderSlotChildrenJsx(item, "header", depth + 3)
            : "";
        const contentSlotJsx =
          item.slots?.content && item.slots.content.children.length > 0
            ? renderSlotChildrenJsx(item, "content", depth + 3)
            : "";
        const footerSlotJsx =
          item.slots?.footer && item.slots.footer.children.length > 0
            ? renderSlotChildrenJsx(item, "footer", depth + 3)
            : "";

        if (footerSlotJsx) {
          sidebarSymbols.push("SidebarFooter");
        }

        const groupsJsx = groups
          .map((g) => {
            const itemsJsx = (g.items || [])
              .map((it) => {
                const iconSym = it.icon && /^[A-Za-z][A-Za-z0-9]*$/.test(it.icon) ? it.icon : "Folder";
                lucideImports.add(iconSym);
                if (it.badge) sidebarSymbols.push("SidebarMenuBadge");
                const badgeJsx = it.badge
                  ? `<SidebarMenuBadge>${it.badge}</SidebarMenuBadge>`
                  : "";
                let subJsx = "";
                if (Array.isArray(it.subItems) && it.subItems.length > 0) {
                  sidebarSymbols.push("SidebarMenuSub", "SidebarMenuSubItem", "SidebarMenuSubButton");
                  const subItemsStr = it.subItems
                    .map(
                      (sub) =>
                        `<SidebarMenuSubItem key=${JSON.stringify(sub.id)}><SidebarMenuSubButton asChild><Link href=${JSON.stringify(sub.link || "#")}><span>${sub.name}</span></Link></SidebarMenuSubButton></SidebarMenuSubItem>`,
                    )
                    .join("");
                  subJsx = `<SidebarMenuSub>${subItemsStr}</SidebarMenuSub>`;
                }
                const activeAttr = it.isActive ? " isActive" : "";
                return `<SidebarMenuItem key=${JSON.stringify(it.id)}><SidebarMenuButton asChild${activeAttr} tooltip=${JSON.stringify(it.name)}><Link href=${JSON.stringify(it.link || "#")}><${iconSym} /><span>${it.name}</span></Link></SidebarMenuButton>${badgeJsx}${subJsx}</SidebarMenuItem>`;
              })
              .join("\n                ");
            return `<SidebarGroup key=${JSON.stringify(g.id)}>
              <SidebarGroupLabel>${g.label || "Navigation"}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  ${itemsJsx}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>`;
          })
          .join("\n            ");

        addShadcnImport("@workspace/ui/components/sidebar", sidebarSymbols);

        const customWidthVal =
          (item.layout.widthMode === "fixed" ||
            item.layout.widthMode === "viewport" ||
            item.layout.widthMode === "relative") &&
          item.layout.widthValue
            ? item.layout.widthValue
            : item.layout.widthMode === "fill"
              ? "100%"
              : null;
        const providerWidthClass = customWidthVal ? "w-full" : "w-auto";
        const providerStyleAttr = customWidthVal
          ? ` style={{ "--sidebar-width": ${JSON.stringify(customWidthVal)} } as React.CSSProperties}`
          : "";

        const showBrandHeader =
          pm.sidebarShowBrandHeader ?? !(item.slots?.header && item.slots.header.children.length > 0);
        const brandHeaderJsx = showBrandHeader
          ? `<div className="flex items-center justify-between gap-2 px-2 py-1">
                <div className="flex items-center gap-2 min-w-0">
                  <PanelLeft className="size-4 shrink-0" />
                  <div className="grid text-left text-xs leading-tight min-w-0 group-data-[collapsible=icon]:hidden">
                    <span className="truncate font-semibold">${title}</span>
                    ${subtitle ? `<span className="truncate text-[10px] text-muted-foreground">${subtitle}</span>` : ""}
                  </div>
                </div>
                ${showTrigger && collapsible !== "none" ? `<SidebarTrigger />` : ""}
              </div>`
          : "";

        return `<SidebarProvider className="min-h-0 h-full ${providerWidthClass}"${providerStyleAttr}>
          <Sidebar side="${side}" variant="${variant}" collapsible="${collapsible}">
            <SidebarHeader>
              ${brandHeaderJsx}
              ${showSearch ? `<SidebarInput placeholder="Search..." />` : ""}
              ${headerSlotJsx}
            </SidebarHeader>
            <SidebarSeparator />
            <SidebarContent>
              ${groupsJsx}
              ${contentSlotJsx ? `<SidebarGroup><SidebarGroupContent>${contentSlotJsx}</SidebarGroupContent></SidebarGroup>` : ""}
            </SidebarContent>
            ${footerSlotJsx ? `<SidebarFooter>\n              ${footerSlotJsx}\n            </SidebarFooter>` : ""}
            ${showRail && collapsible !== "none" ? `<SidebarRail />` : ""}
          </Sidebar>
        </SidebarProvider>`;
      }
      case "sidebar-group": {
        const pm = item.propMappings || {};
        let headerJsx = "";
        if (item.slots?.header) {
          const hdrChildren = item.slots.header.children;
          if (hdrChildren.length === 1 && hdrChildren[0]?.nodeType === "component" && hdrChildren[0].componentType === "text") {
            const hdrText = hdrChildren[0];
            const hdrContent = renderTextSlotContent(
              hdrText,
              "text",
              hdrText.label || hdrText.name || "Group",
            );
            headerJsx = hdrContent ? `<SidebarGroupLabel>${hdrContent}</SidebarGroupLabel>` : "";
          } else if (hdrChildren.length > 0) {
            headerJsx = `<SidebarGroupLabel>${renderSlotChildrenJsx(item, "header", depth + 2)}</SidebarGroupLabel>`;
          }
        } else {
          const groupLabel = renderTextSlotContent(
            item,
            "sidebarGroupLabel",
            pm.sidebarGroupLabel || labelText || "Group",
          );
          headerJsx = groupLabel ? `<SidebarGroupLabel>${groupLabel}</SidebarGroupLabel>` : "";
        }
        const contentSlotJsx =
          item.slots?.content && item.slots.content.children.length > 0
            ? renderSlotChildrenJsx(item, "content", depth + 2)
            : "";
        const symbols = ["SidebarGroup", "SidebarGroupContent"];
        if (headerJsx) symbols.push("SidebarGroupLabel");
        addShadcnImport("@workspace/ui/components/sidebar", symbols);
        return `<SidebarGroup>
          ${headerJsx}
          <SidebarGroupContent>
            ${contentSlotJsx}
          </SidebarGroupContent>
        </SidebarGroup>`;
      }
      case "sidebar-item": {
        const pm = item.propMappings || {};
        const itemLabel = renderTextSlotContent(item, "label", labelText || "Menu Item");
        const itemLink = pm.sidebarItemLink || item.href || "#";
        const iconSym =
          pm.sidebarItemIcon && /^[A-Za-z][A-Za-z0-9]*$/.test(pm.sidebarItemIcon)
            ? pm.sidebarItemIcon
            : "FileText";
        lucideImports.add(iconSym);
        const itemBadge = pm.sidebarItemBadge || "";
        const isActive = Boolean(pm.sidebarItemActive);
        const symbols = ["SidebarMenu", "SidebarMenuItem", "SidebarMenuButton"];
        if (itemBadge) symbols.push("SidebarMenuBadge");
        addShadcnImport("@workspace/ui/components/sidebar", symbols);
        const hasHref = Boolean(itemLink && itemLink !== "#");
        if (hasHref) nextImports.add('import Link from "next/link";');
        const activeAttr = isActive ? " isActive" : "";
        const badgeJsx = itemBadge ? `<SidebarMenuBadge>${itemBadge}</SidebarMenuBadge>` : "";
        const buttonInner = hasHref
          ? `<SidebarMenuButton asChild${activeAttr} tooltip=${JSON.stringify(labelText)}><Link href=${JSON.stringify(itemLink)}><${iconSym} /><span>${itemLabel}</span></Link></SidebarMenuButton>`
          : `<SidebarMenuButton${activeAttr} tooltip=${JSON.stringify(labelText)}><${iconSym} /><span>${itemLabel}</span></SidebarMenuButton>`;
        return `<SidebarMenu><SidebarMenuItem>${buttonInner}${badgeJsx}</SidebarMenuItem></SidebarMenu>`;
      }
      case "sidebar-trigger": {
        addShadcnImport("@workspace/ui/components/sidebar", ["SidebarTrigger"]);
        return `<SidebarTrigger />`;
      }
      case "breadcrumb": {
        addShadcnImport("@workspace/ui/components/breadcrumb", [
          "Breadcrumb",
          "BreadcrumbItem",
          "BreadcrumbLink",
          "BreadcrumbList",
          "BreadcrumbPage",
          "BreadcrumbSeparator",
        ]);
        const opts = item.collectionConfig?.options || [
          { id: "bc-1", label: "Home", value: "/", href: "/" },
          { id: "bc-2", label: "Current", value: "current" },
        ];
        const itemsJsx = opts
          .map((o, idx) => {
            const isLast = idx === opts.length - 1;
            const inner = isLast
              ? `<BreadcrumbPage>${o.label}</BreadcrumbPage>`
              : `<BreadcrumbLink href=${JSON.stringify(o.href || o.value || "/")}>${o.label}</BreadcrumbLink>`;
            return `<BreadcrumbItem key=${JSON.stringify(o.id)}>${inner}</BreadcrumbItem>${!isLast ? "<BreadcrumbSeparator />" : ""}`;
          })
          .join("");
        return `<Breadcrumb><BreadcrumbList>${itemsJsx}</BreadcrumbList></Breadcrumb>`;
      }
      case "pagination": {
        addShadcnImport("@workspace/ui/components/pagination", [
          "Pagination",
          "PaginationContent",
          "PaginationItem",
          "PaginationLink",
          "PaginationNext",
          "PaginationPrevious",
        ]);
        const pageRes = resolveBindingExpr(item, "page");
        const pageExpr = pageRes.expr || valExpr || "1";
        const pageSetter = pageRes.setter || setterVar;
        const onPrev = pageSetter ? ` onClick={() => ${pageSetter}(Math.max(1, Number(${pageExpr}) - 1))}` : "";
        const onNext = pageSetter ? ` onClick={() => ${pageSetter}(Number(${pageExpr}) + 1)}` : "";
        return `<Pagination><PaginationContent><PaginationItem><PaginationPrevious${onPrev} /></PaginationItem><PaginationItem><PaginationLink isActive>{String(${pageExpr} ?? 1)}</PaginationLink></PaginationItem><PaginationItem><PaginationNext${onNext} /></PaginationItem></PaginationContent></Pagination>`;
      }
      case "card":
      case "form": {
        const hasFooter = Boolean(item.slots?.footer && item.slots.footer.children.length > 0);
        const headerSlotJsx = item.slots?.header?.children.length
          ? renderSlotChildrenJsx(item, "header", depth + 1)
          : "";
        const cardSizeProp =
          itemType === "card" && item.propMappings?.cardSize === "sm" ? ' size="sm"' : "";
        addShadcnImport("@workspace/ui/components/card", [
          "Card",
          "CardContent",
          "CardHeader",
          ...(headerSlotJsx ? [] : ["CardTitle", "CardDescription"]),
          ...(hasFooter ? ["CardFooter"] : []),
        ]);
        const titleBody = renderTextSlotContent(item, "title", labelText);
        const descBody = renderTextSlotContent(item, "description", item.description || "");
        const descLine = descBody ? `<CardDescription>${descBody}</CardDescription>` : "";
        const headerInner = headerSlotJsx || `<CardTitle>${titleBody}</CardTitle>${descLine}`;
        const contentSlot = renderSlotChildrenJsx(item, "content", depth + 1);
        const footerSlot = hasFooter ? renderSlotChildrenJsx(item, "footer", depth + 1) : "";
        const bodyContent = contentSlot
          ? contentSlot
          : valExpr
            ? `<div className="text-lg font-semibold">{String(${valExpr} ?? "")}</div>`
            : `<div className="text-xs text-muted-foreground">${labelText}</div>`;
        const footerBlock = footerSlot ? `<CardFooter>${footerSlot}</CardFooter>` : "";
        const cardInner = `<Card${cardSizeProp} className="w-full"><CardHeader>${headerInner}</CardHeader><CardContent>${bodyContent}</CardContent>${footerBlock}</Card>`;
        if (itemType === "form" && hasAction && needsController) {
          return `<form onSubmit={(e) => { e.preventDefault(); void ctrl.actions.on_${safeId}(); }} className="w-full">${cardInner}</form>`;
        }
        return cardInner;
      }
      case "card-header": {
        const contentSlot = renderSlotChildrenJsx(item, "content", depth + 1);
        if (contentSlot) {
          addShadcnImport("@workspace/ui/components/card", ["CardHeader"]);
          return `<CardHeader>${contentSlot}</CardHeader>`;
        }
        const titleBody = renderTextSlotContent(item, "title", labelText || "Card Title");
        const descBody = renderTextSlotContent(item, "description", "");
        addShadcnImport("@workspace/ui/components/card", [
          "CardHeader",
          "CardTitle",
          ...(descBody ? ["CardDescription"] : []),
        ]);
        return `<CardHeader><CardTitle>${titleBody}</CardTitle>${descBody ? `<CardDescription>${descBody}</CardDescription>` : ""}</CardHeader>`;
      }
      case "card-title": {
        addShadcnImport("@workspace/ui/components/card", ["CardTitle"]);
        const titleBody = renderTextSlotContent(item, "text", labelText || "Card Title");
        return `<CardTitle>${titleBody}</CardTitle>`;
      }
      case "card-description": {
        addShadcnImport("@workspace/ui/components/card", ["CardDescription"]);
        const descBody = renderTextSlotContent(item, "text", labelText || "Card Description");
        return `<CardDescription>${descBody}</CardDescription>`;
      }
      case "card-action": {
        addShadcnImport("@workspace/ui/components/card", ["CardAction"]);
        const contentSlot = renderSlotChildrenJsx(item, "content", depth + 1);
        return contentSlot ? `<CardAction>${contentSlot}</CardAction>` : "<CardAction />";
      }
      case "card-content": {
        addShadcnImport("@workspace/ui/components/card", ["CardContent"]);
        const contentSlot = renderSlotChildrenJsx(item, "content", depth + 1);
        if (contentSlot) {
          return `<CardContent>${contentSlot}</CardContent>`;
        }
        const contentBody = renderTextSlotContent(item, "text", labelText || "Card Content");
        return `<CardContent><p>${contentBody}</p></CardContent>`;
      }
      case "card-footer": {
        addShadcnImport("@workspace/ui/components/card", ["CardFooter"]);
        const contentSlot = renderSlotChildrenJsx(item, "content", depth + 1);
        if (contentSlot) {
          return `<CardFooter>${contentSlot}</CardFooter>`;
        }
        const footerBody = renderTextSlotContent(item, "text", labelText || "Card Footer");
        return `<CardFooter><p>${footerBody}</p></CardFooter>`;
      }
      case "tabs": {
        addShadcnImport("@workspace/ui/components/tabs", [
          "Tabs",
          "TabsContent",
          "TabsList",
          "TabsTrigger",
        ]);
        const tabItems = item.expandableConfig?.items || [
          { id: "tab-1", label: "Overview", content: "Overview content", elements: [] },
          { id: "tab-2", label: "Details", content: "Details content", elements: [] },
        ];
        const defaultTab = item.expandableConfig?.defaultActiveTabId || tabItems[0]?.id || "tab-1";
        const valProps =
          valExpr && setterVar
            ? ` value={String(${valExpr} || ${JSON.stringify(defaultTab)})} onValueChange={(v) => ${setterVar}(v)}`
            : ` defaultValue=${JSON.stringify(defaultTab)}`;
        const triggers = tabItems.map((t) => `<TabsTrigger key=${JSON.stringify(t.id)} value=${JSON.stringify(t.id)}>${t.label}</TabsTrigger>`).join("");
        const contents = tabItems
          .map((t) => {
            const slotJsx = renderSlotChildrenJsx(item, t.id, depth + 1);
            return `<TabsContent key=${JSON.stringify(t.id)} value=${JSON.stringify(t.id)} className="p-3 border rounded-md mt-2">${slotJsx || t.content || t.label}</TabsContent>`;
          })
          .join("");
        return `<Tabs${valProps} className="w-full"><TabsList>${triggers}</TabsList>${contents}</Tabs>`;
      }
      case "accordion": {
        addShadcnImport("@workspace/ui/components/accordion", [
          "Accordion",
          "AccordionContent",
          "AccordionItem",
          "AccordionTrigger",
        ]);
        const accItems = item.expandableConfig?.items || [
          { id: "acc-1", label: "Section 1", content: "Expandable content 1", elements: [] },
        ];
        const itemsJsx = accItems
          .map((a) => {
            const slotJsx = renderSlotChildrenJsx(item, a.id, depth + 1);
            return `<AccordionItem key=${JSON.stringify(a.id)} value=${JSON.stringify(a.id)}><AccordionTrigger>${a.label}</AccordionTrigger><AccordionContent>${slotJsx || a.content || a.label}</AccordionContent></AccordionItem>`;
          })
          .join("");
        return `<Accordion type="single" collapsible className="w-full">${itemsJsx}</Accordion>`;
      }
      case "collapsible": {
        addShadcnImport("@workspace/ui/components/collapsible", [
          "Collapsible",
          "CollapsibleContent",
          "CollapsibleTrigger",
        ]);
        addShadcnImport("@workspace/ui/components/button", ["Button"]);
        const slotJsx = renderSlotChildrenJsx(item, "content", depth + 1);
        return `<Collapsible className="w-full"><CollapsibleTrigger asChild><Button variant="outline" size="sm">${labelJsx}</Button></CollapsibleTrigger><CollapsibleContent className="pt-2">${slotJsx}</CollapsibleContent></Collapsible>`;
      }
      case "scroll-area": {
        addShadcnImport("@workspace/ui/components/scroll-area", ["ScrollArea"]);
        const slotJsx = renderSlotChildrenJsx(item, "content", depth + 1);
        return `<ScrollArea className="w-full h-full">${slotJsx}</ScrollArea>`;
      }
      case "tooltip": {
        addShadcnImport("@workspace/ui/components/tooltip", [
          "Tooltip",
          "TooltipContent",
          "TooltipTrigger",
        ]);
        addShadcnImport("@workspace/ui/components/button", ["Button"]);
        const trigBody = renderTextSlotContent(item, "triggerLabel", labelText);
        const tipBody = renderTextSlotContent(item, "description", "Tooltip");
        return `<Tooltip><TooltipTrigger asChild><Button variant="${item.variant || "outline"}" size="sm">${trigBody}</Button></TooltipTrigger><TooltipContent>${tipBody}</TooltipContent></Tooltip>`;
      }
      case "dialog": {
        addShadcnImport("@workspace/ui/components/button", ["Button"]);
        const trigBody = renderTextSlotContent(item, "triggerLabel", item.overlayConfig?.triggerLabel || labelText);
        const titleBody = renderTextSlotContent(item, "title", item.overlayConfig?.title || labelText);
        const descBody = renderTextSlotContent(item, "description", item.overlayConfig?.description || "");
        const overlaySlot = renderOverlaySlotWithKind(item, "dialog", depth + 1);
        if (overlaySlot) {
          const hasHeaderOrTitle = (item.slots?.overlay?.children || []).some(
            (c) =>
              c.nodeType === "component" &&
              (c.componentType === "overlay-header" || c.componentType === "overlay-title"),
          );
          addShadcnImport(
            "@workspace/ui/components/dialog",
            hasHeaderOrTitle
              ? ["Dialog", "DialogContent", "DialogTrigger"]
              : ["Dialog", "DialogContent", "DialogTitle", "DialogTrigger"],
          );
          const srTitle = hasHeaderOrTitle ? "" : `<DialogTitle className="sr-only">${titleBody}</DialogTitle>`;
          return `<Dialog><DialogTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></DialogTrigger><DialogContent>${srTitle}${overlaySlot}</DialogContent></Dialog>`;
        }
        addShadcnImport("@workspace/ui/components/dialog", [
          "Dialog",
          "DialogContent",
          "DialogDescription",
          "DialogHeader",
          "DialogTitle",
          "DialogTrigger",
        ]);
        return `<Dialog><DialogTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>${titleBody}</DialogTitle>${descBody ? `<DialogDescription>${descBody}</DialogDescription>` : ""}</DialogHeader></DialogContent></Dialog>`;
      }
      case "alert-dialog": {
        addShadcnImport("@workspace/ui/components/button", ["Button"]);
        const trigBody = renderTextSlotContent(item, "triggerLabel", item.overlayConfig?.triggerLabel || labelText);
        const titleBody = renderTextSlotContent(item, "title", item.overlayConfig?.title || "Are you sure?");
        const descBody = renderTextSlotContent(item, "description", item.overlayConfig?.description || "This action cannot be undone.");
        const overlaySlot = renderOverlaySlotWithKind(item, "alert-dialog", depth + 1);
        if (overlaySlot) {
          const hasHeaderOrTitle = (item.slots?.overlay?.children || []).some(
            (c) =>
              c.nodeType === "component" &&
              (c.componentType === "overlay-header" || c.componentType === "overlay-title"),
          );
          addShadcnImport(
            "@workspace/ui/components/alert-dialog",
            hasHeaderOrTitle
              ? ["AlertDialog", "AlertDialogContent", "AlertDialogTrigger"]
              : ["AlertDialog", "AlertDialogContent", "AlertDialogTitle", "AlertDialogTrigger"],
          );
          const srTitle = hasHeaderOrTitle ? "" : `<AlertDialogTitle className="sr-only">${titleBody}</AlertDialogTitle>`;
          return `<AlertDialog><AlertDialogTrigger asChild><Button variant="${item.variant || "destructive"}">${trigBody}</Button></AlertDialogTrigger><AlertDialogContent>${srTitle}${overlaySlot}</AlertDialogContent></AlertDialog>`;
        }
        addShadcnImport("@workspace/ui/components/alert-dialog", [
          "AlertDialog",
          "AlertDialogAction",
          "AlertDialogCancel",
          "AlertDialogContent",
          "AlertDialogDescription",
          "AlertDialogFooter",
          "AlertDialogHeader",
          "AlertDialogTitle",
          "AlertDialogTrigger",
        ]);
        return `<AlertDialog><AlertDialogTrigger asChild><Button variant="${item.variant || "destructive"}">${trigBody}</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>${titleBody}</AlertDialogTitle><AlertDialogDescription>${descBody}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction${clickAttr}>Continue</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>`;
      }
      case "sheet": {
        addShadcnImport("@workspace/ui/components/button", ["Button"]);
        const trigBody = renderTextSlotContent(item, "triggerLabel", item.overlayConfig?.triggerLabel || labelText);
        const titleBody = renderTextSlotContent(item, "title", item.overlayConfig?.title || labelText);
        const descBody = renderTextSlotContent(item, "description", item.overlayConfig?.description || "");
        const side = item.overlayConfig?.side || "right";
        const overlaySlot = renderOverlaySlotWithKind(item, "sheet", depth + 1);
        if (overlaySlot) {
          const hasHeaderOrTitle = (item.slots?.overlay?.children || []).some(
            (c) =>
              c.nodeType === "component" &&
              (c.componentType === "overlay-header" || c.componentType === "overlay-title"),
          );
          addShadcnImport(
            "@workspace/ui/components/sheet",
            hasHeaderOrTitle
              ? ["Sheet", "SheetContent", "SheetTrigger"]
              : ["Sheet", "SheetContent", "SheetTitle", "SheetTrigger"],
          );
          const srTitle = hasHeaderOrTitle ? "" : `<SheetTitle className="sr-only">${titleBody}</SheetTitle>`;
          return `<Sheet><SheetTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></SheetTrigger><SheetContent side="${side}">${srTitle}<div className="p-4">${overlaySlot}</div></SheetContent></Sheet>`;
        }
        addShadcnImport("@workspace/ui/components/sheet", [
          "Sheet",
          "SheetContent",
          "SheetDescription",
          "SheetHeader",
          "SheetTitle",
          "SheetTrigger",
        ]);
        return `<Sheet><SheetTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></SheetTrigger><SheetContent side="${side}"><SheetHeader><SheetTitle>${titleBody}</SheetTitle>${descBody ? `<SheetDescription>${descBody}</SheetDescription>` : ""}</SheetHeader></SheetContent></Sheet>`;
      }
      case "drawer": {
        addShadcnImport("@workspace/ui/components/button", ["Button"]);
        const trigBody = renderTextSlotContent(item, "triggerLabel", item.overlayConfig?.triggerLabel || labelText);
        const titleBody = renderTextSlotContent(item, "title", item.overlayConfig?.title || labelText);
        const descBody = renderTextSlotContent(item, "description", item.overlayConfig?.description || "");
        const overlaySlot = renderOverlaySlotWithKind(item, "drawer", depth + 1);
        if (overlaySlot) {
          const hasHeaderOrTitle = (item.slots?.overlay?.children || []).some(
            (c) =>
              c.nodeType === "component" &&
              (c.componentType === "overlay-header" || c.componentType === "overlay-title"),
          );
          addShadcnImport(
            "@workspace/ui/components/drawer",
            hasHeaderOrTitle
              ? ["Drawer", "DrawerContent", "DrawerTrigger"]
              : ["Drawer", "DrawerContent", "DrawerTitle", "DrawerTrigger"],
          );
          const srTitle = hasHeaderOrTitle ? "" : `<DrawerTitle className="sr-only">${titleBody}</DrawerTitle>`;
          return `<Drawer><DrawerTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></DrawerTrigger><DrawerContent>${srTitle}<div className="p-4">${overlaySlot}</div></DrawerContent></Drawer>`;
        }
        addShadcnImport("@workspace/ui/components/drawer", [
          "Drawer",
          "DrawerContent",
          "DrawerDescription",
          "DrawerHeader",
          "DrawerTitle",
          "DrawerTrigger",
        ]);
        return `<Drawer><DrawerTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></DrawerTrigger><DrawerContent><DrawerHeader><DrawerTitle>${titleBody}</DrawerTitle>${descBody ? `<DrawerDescription>${descBody}</DrawerDescription>` : ""}</DrawerHeader></DrawerContent></Drawer>`;
      }
      case "popover": {
        addShadcnImport("@workspace/ui/components/button", ["Button"]);
        const trigBody = renderTextSlotContent(item, "triggerLabel", item.overlayConfig?.triggerLabel || labelText);
        const titleBody = renderTextSlotContent(item, "title", item.overlayConfig?.title || "");
        const descBody = renderTextSlotContent(item, "description", item.overlayConfig?.description || "");
        const overlayChildren = item.slots?.overlay?.children || [];
        const hasCustomPopoverContent = overlayChildren.some(
          (c) => c.nodeType === "component" && c.componentType === "popover-content",
        );
        const hasCustomPopoverHeader = overlayChildren.some(
          (c) =>
            c.nodeType === "component" &&
            (c.componentType === "popover-header" ||
              c.componentType === "popover-title" ||
              c.componentType === "popover-description"),
        );
        const overlaySlot = renderSlotChildrenJsx(item, "overlay", depth + 1);
        if (hasCustomPopoverContent) {
          addShadcnImport("@workspace/ui/components/popover", [
            "Popover",
            "PopoverTrigger",
          ]);
          return `<Popover><PopoverTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></PopoverTrigger>${overlaySlot}</Popover>`;
        }
        const popoverImports = ["Popover", "PopoverContent", "PopoverTrigger"];
        let headerJsx = "";
        if (!hasCustomPopoverHeader && (titleBody || descBody)) {
          popoverImports.push("PopoverHeader");
          if (titleBody) popoverImports.push("PopoverTitle");
          if (descBody) popoverImports.push("PopoverDescription");
          headerJsx = `<PopoverHeader>${titleBody ? `<PopoverTitle>${titleBody}</PopoverTitle>` : ""}${descBody ? `<PopoverDescription>${descBody}</PopoverDescription>` : ""}</PopoverHeader>`;
        }
        addShadcnImport("@workspace/ui/components/popover", popoverImports);
        const bodyJsx = `${headerJsx}${overlaySlot}`;
        return `<Popover><PopoverTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></PopoverTrigger><PopoverContent>${bodyJsx || labelText}</PopoverContent></Popover>`;
      }
      case "popover-trigger": {
        addShadcnImport("@workspace/ui/components/popover", ["PopoverTrigger"]);
        addShadcnImport("@workspace/ui/components/button", ["Button"]);
        return `<PopoverTrigger asChild><Button variant="${item.variant || "outline"}">${labelJsx}</Button></PopoverTrigger>`;
      }
      case "popover-content": {
        addShadcnImport("@workspace/ui/components/popover", ["PopoverContent"]);
        const contentSlot = renderSlotChildrenJsx(item, "content", depth + 1);
        return `<PopoverContent>${contentSlot}</PopoverContent>`;
      }
      case "popover-header": {
        const contentSlot = renderSlotChildrenJsx(item, "content", depth + 1);
        if (contentSlot) {
          addShadcnImport("@workspace/ui/components/popover", ["PopoverHeader"]);
          return `<PopoverHeader>${contentSlot}</PopoverHeader>`;
        }
        const titleBody = renderTextSlotContent(item, "title", labelText);
        const descBody = renderTextSlotContent(item, "description", "");
        const syms = ["PopoverHeader", "PopoverTitle"];
        if (descBody) syms.push("PopoverDescription");
        addShadcnImport("@workspace/ui/components/popover", syms);
        return `<PopoverHeader><PopoverTitle>${titleBody}</PopoverTitle>${descBody ? `<PopoverDescription>${descBody}</PopoverDescription>` : ""}</PopoverHeader>`;
      }
      case "popover-title": {
        addShadcnImport("@workspace/ui/components/popover", ["PopoverTitle"]);
        const titleBody = renderTextSlotContent(item, "text", labelText);
        return `<PopoverTitle>${titleBody}</PopoverTitle>`;
      }
      case "popover-description": {
        addShadcnImport("@workspace/ui/components/popover", ["PopoverDescription"]);
        const descBody = renderTextSlotContent(item, "text", labelText);
        return `<PopoverDescription>${descBody}</PopoverDescription>`;
      }
      case "overlay-header": {
        const contentSlot = renderSlotChildrenJsx(item, "content", depth + 1);
        const pkg = activeOverlayKind || "dialog";
        const prefix =
          pkg === "alert-dialog"
            ? "AlertDialog"
            : pkg === "sheet"
              ? "Sheet"
              : pkg === "drawer"
                ? "Drawer"
                : pkg === "popover"
                  ? "Popover"
                  : "Dialog";
        if (contentSlot) {
          addShadcnImport(`@workspace/ui/components/${pkg}`, [`${prefix}Header`]);
          return `<${prefix}Header>${contentSlot}</${prefix}Header>`;
        }
        const titleBody = renderTextSlotContent(item, "title", labelText);
        const descBody = renderTextSlotContent(item, "description", "");
        const syms = [`${prefix}Header`, `${prefix}Title`];
        if (descBody) syms.push(`${prefix}Description`);
        addShadcnImport(`@workspace/ui/components/${pkg}`, syms);
        return `<${prefix}Header><${prefix}Title>${titleBody}</${prefix}Title>${descBody ? `<${prefix}Description>${descBody}</${prefix}Description>` : ""}</${prefix}Header>`;
      }
      case "overlay-title": {
        const pkg = activeOverlayKind || "dialog";
        const prefix =
          pkg === "alert-dialog"
            ? "AlertDialog"
            : pkg === "sheet"
              ? "Sheet"
              : pkg === "drawer"
                ? "Drawer"
                : pkg === "popover"
                  ? "Popover"
                  : "Dialog";
        addShadcnImport(`@workspace/ui/components/${pkg}`, [`${prefix}Title`]);
        const titleBody = renderTextSlotContent(item, "text", labelText);
        return `<${prefix}Title>${titleBody}</${prefix}Title>`;
      }
      case "overlay-description": {
        const pkg = activeOverlayKind || "dialog";
        const prefix =
          pkg === "alert-dialog"
            ? "AlertDialog"
            : pkg === "sheet"
              ? "Sheet"
              : pkg === "drawer"
                ? "Drawer"
                : pkg === "popover"
                  ? "Popover"
                  : "Dialog";
        addShadcnImport(`@workspace/ui/components/${pkg}`, [`${prefix}Description`]);
        const descBody = renderTextSlotContent(item, "text", labelText);
        return `<${prefix}Description>${descBody}</${prefix}Description>`;
      }
      case "hover-card": {
        addShadcnImport("@workspace/ui/components/hover-card", [
          "HoverCard",
          "HoverCardContent",
          "HoverCardTrigger",
        ]);
        addShadcnImport("@workspace/ui/components/button", ["Button"]);
        const trigBody = renderTextSlotContent(item, "triggerLabel", item.overlayConfig?.triggerLabel || labelText);
        const descBody = renderTextSlotContent(item, "description", item.overlayConfig?.description || "");
        const overlaySlot = renderSlotChildrenJsx(item, "overlay", depth + 1);
        return `<HoverCard><HoverCardTrigger asChild><Button variant="${item.variant || "link"}">${trigBody}</Button></HoverCardTrigger><HoverCardContent>${overlaySlot || descBody || labelText}</HoverCardContent></HoverCard>`;
      }
      case "dropdown-menu": {
        addShadcnImport("@workspace/ui/components/button", ["Button"]);
        const trigBody = renderTextSlotContent(item, "triggerLabel", item.overlayConfig?.triggerLabel || labelText);
        const overlaySlot = renderSlotChildrenJsx(item, "overlay", depth + 1);
        if (overlaySlot) {
          addShadcnImport("@workspace/ui/components/dropdown-menu", [
            "DropdownMenu",
            "DropdownMenuContent",
            "DropdownMenuTrigger",
          ]);
          return `<DropdownMenu><DropdownMenuTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></DropdownMenuTrigger><DropdownMenuContent className="p-1">${overlaySlot}</DropdownMenuContent></DropdownMenu>`;
        }
        addShadcnImport("@workspace/ui/components/dropdown-menu", [
          "DropdownMenu",
          "DropdownMenuContent",
          "DropdownMenuItem",
          "DropdownMenuTrigger",
        ]);
        const opts = item.collectionConfig?.options || [
          { id: "m1", label: "Edit", value: "edit" },
          { id: "m2", label: "Delete", value: "delete" },
        ];
        const itemsJsx = opts
          .map((o) => `<DropdownMenuItem key=${JSON.stringify(o.id)}>${o.label}</DropdownMenuItem>`)
          .join("");
        return `<DropdownMenu><DropdownMenuTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></DropdownMenuTrigger><DropdownMenuContent>${itemsJsx}</DropdownMenuContent></DropdownMenu>`;
      }
      case "div": {
        const slotJsx = renderSlotChildrenJsx(item, "content", depth + 1);
        return `<div className="w-full h-full"${clickAttr}>${slotJsx}</div>`;
      }
      default:
        return `<div className="p-2 border rounded text-xs"${clickAttr}>${labelJsx}</div>`;
    }
  };

  const renderNodeJsx = (node: StudioNode, depth: number): string => {
    const pad = "  ".repeat(depth);
    const safeId = toSafeCssIdent(node.id);
    const motionExpr = resolveMotionPropsExpr(node.motionPreset);
    const visExpr = buildVisibilityExpr(node.visibilityRule);
    if (motionExpr) needsFramerMotion = true;
    if (node.motionPreset?.animatePresence && visExpr) needsAnimatePresence = true;

    let innerJsx: string;
    if (node.nodeType === "children-slot") {
      if (node.suspenseFallback?.trim()) {
        reactImports.add("Suspense");
        innerJsx = `<div className={styles.node_${safeId}}>\n${pad}  <Suspense fallback={<div>${node.suspenseFallback}</div>}>\n${pad}    {children}\n${pad}  </Suspense>\n${pad}</div>`;
      } else {
        innerJsx = `<div className={styles.node_${safeId}}>{children}</div>`;
      }
    } else if (node.nodeType === "frame") {
      const tag = motionExpr ? "motion.div" : node.htmlTag || "div";
      const motionAttr = motionExpr ? ` ${motionExpr}` : "";
      const childrenJsx = node.children
        .map((c) => renderNodeJsx(c, depth + 1))
        .join("\n");
      innerJsx = childrenJsx
        ? `<${tag} className={styles.node_${safeId}}${motionAttr}>\n${childrenJsx}\n${pad}</${tag}>`
        : `<${tag} className={styles.node_${safeId}}${motionAttr} />`;
    } else {
      const tag = motionExpr ? "motion.div" : "div";
      const motionAttr = motionExpr ? ` ${motionExpr}` : "";
      const compBody = renderComponentInnerJsx(node, depth);
      innerJsx = `<${tag} className={styles.node_${safeId}}${motionAttr}>\n${pad}  ${compBody}\n${pad}</${tag}>`;
    }

    if (node.linkTo && node.linkTo.trim()) {
      nextImports.add('import Link from "next/link";');
      innerJsx = `<Link href={${JSON.stringify(node.linkTo.trim())}} className="contents">\n${pad}  ${innerJsx}\n${pad}</Link>`;
    }

    if (node.repeat?.enabled && node.repeat.arrayStateName?.trim() && needsController) {
      const arrVar = `ctrl.values.${toCamelCase(node.repeat.arrayStateName)}`;
      const alias = toCamelCase(node.repeat.itemAlias || "item");
      innerJsx = `{(Array.isArray(${arrVar}) ? ${arrVar} : []).map((${alias}: unknown, ${alias}Idx: number) => (\n${pad}  <React.Fragment key={${alias}Idx}>\n${pad}    ${innerJsx}\n${pad}  </React.Fragment>\n${pad}))}`;
    }

    if (visExpr && needsController) {
      if (node.motionPreset?.animatePresence) {
        return `${pad}<AnimatePresence>\n${pad}  {ctrl.visibility.${safeId} && (\n${pad}    ${innerJsx}\n${pad}  )}\n${pad}</AnimatePresence>`;
      }
      return `${pad}{ctrl.visibility.${safeId} && (\n${pad}  ${innerJsx}\n${pad})}`;
    }
    return `${pad}${innerJsx}`;
  };

  const treeJsx = renderNodeJsx(rootFrame, 2);
  const framerImport = needsFramerMotion
    ? `import { ${needsAnimatePresence ? "motion, AnimatePresence" : "motion"} } from "framer-motion";\n`
    : "";

  const isClientComponent =
    needsController ||
    needsFramerMotion ||
    needsRouteParams ||
    needsSearchParams ||
    allComponents.some((c) =>
      [
        "button",
        "button-group",
        "input",
        "input-group",
        "input-otp",
        "textarea",
        "select",
        "combobox",
        "radio-group",
        "switch",
        "checkbox",
        "slider",
        "toggle",
        "toggle-group",
        "calendar",
        "tabs",
        "accordion",
        "collapsible",
        "dialog",
        "alert-dialog",
        "sheet",
        "drawer",
        "popover",
        "popover-trigger",
        "hover-card",
        "tooltip",
        "dropdown-menu",
        "pagination",
        "chat",
        "sidebar",
      ].includes(c.componentType),
    );

  const shadcnImportLines = Array.from(shadcnImportMap.entries()).map(
    ([mod, syms]) => `import { ${Array.from(syms).sort().join(", ")} } from "${mod}";`,
  );
  const lucideImportLine =
    lucideImports.size > 0
      ? `import { ${Array.from(lucideImports).sort().join(", ")} } from "lucide-react";\n`
      : "";

  const nextNavImportLine =
    nextNavImports.size > 0
      ? `import { ${Array.from(nextNavImports).join(", ")} } from "next/navigation";\n`
      : "";

  const readFieldHelperCode = needsReadFieldHelper
    ? `\nfunction readStudioField(obj: unknown, path: string): unknown {\n  if (!path) return obj;\n  return path.split(".").reduce<unknown>((acc, key) => {\n    if (acc && typeof acc === "object" && key in (acc as Record<string, unknown>)) {\n      return (acc as Record<string, unknown>)[key];\n    }\n    return undefined;\n  }, obj);\n}\n`
    : "";

  const reactImportLine =
    reactImports.size > 0
      ? `import React, { ${Array.from(reactImports).join(", ")} } from "react";`
      : `import React from "react";`;

  const controllerImportLine = needsController
    ? `import { ${controllerHookName}, type ${compName}TriggerFn } from "./use${compName}Controller";\n`
    : "";

  const propsInterface = isLayout
    ? `export interface ${compName}Props {\n  children: React.ReactNode;\n${needsController ? `  onTrigger?: ${compName}TriggerFn;\n` : ""}}`
    : `export interface ${compName}Props {\n${needsController ? `  onTrigger?: ${compName}TriggerFn;\n` : ""}}`;

  const propsDestructure = isLayout
    ? needsController
      ? `{ children, onTrigger }: ${compName}Props`
      : `{ children }: ${compName}Props`
    : needsController
      ? `{ onTrigger }: ${compName}Props`
      : `_: ${compName}Props`;

  const routeHooksBlock = [
    needsRouteParams ? "  const routeParams = useParams();" : "",
    needsSearchParams ? "  const routeSearchParams = useSearchParams();" : "",
  ]
    .filter(Boolean)
    .join("\n");

  const uiTsxCode = `${isClientComponent ? '"use client";\n\n' : ""}${reactImportLine}
import styles from "./${compName}.module.css";
${controllerImportLine}${nextNavImportLine}${Array.from(nextImports).join("\n")}${nextImports.size > 0 ? "\n" : ""}${shadcnImportLines.join("\n")}${shadcnImportLines.length > 0 ? "\n" : ""}${lucideImportLine}${Array.from(customImports).join("\n")}${customImports.size > 0 ? "\n" : ""}${framerImport}${readFieldHelperCode}
${propsInterface}

export function ${compName}(${propsDestructure}) {
${needsController ? `  const ctrl = ${controllerHookName}({ onTrigger });\n` : ""}${routeHooksBlock ? `${routeHooksBlock}\n` : ""}
  return (
${treeJsx}
  );
}

export default ${compName};
`;

  files.push({
    filename: `${outputDir}/${compName}.tsx`,
    language: "typescript",
    content: uiTsxCode,
  });

  return files;
}
