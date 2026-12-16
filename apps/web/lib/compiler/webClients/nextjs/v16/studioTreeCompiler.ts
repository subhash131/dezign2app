import {
  CompiledFile,
  CustomStudioComponent,
  DesignStyleConfig,
  MotionPreset,
  PageSection,
  StudioBoxLayout,
  StudioComponentNode,
  StudioFrameLayout,
  StudioFrameNode,
  StudioNode,
  StudioNodeLayoutPatch,
  VisibilityRule,
  collectStudioComponentNodes,
  resolveStackTierZIndex,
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

const RADIUS_MAP: Record<string, string> = {
  none: "0px",
  sm: "0.25rem",
  md: "0.5rem",
  lg: "0.75rem",
  xl: "1rem",
  full: "9999px",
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
  if (style.borderRadius && RADIUS_MAP[style.borderRadius]) {
    rules.push(`  border-radius: ${RADIUS_MAP[style.borderRadius]};`);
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
  } else if (box.widthMode === "fixed" || box.widthMode === "relative") {
    decls.push(`  width: ${box.widthValue || "auto"};`);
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
  } else if (box.heightMode === "fixed" || box.heightMode === "relative") {
    decls.push(`  height: ${box.heightValue || "auto"};`);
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
    }
  };
  collectRepeatStates(rootFrame);

  const actionEntries: string[] = [];
  allComponents.forEach((item) => {
    if (!item.actionId && !item.actionName) return;
    const safeKey = toSafeCssIdent(item.id);
    const act = allSectionActions.find(
      (a) => a.id === item.actionId || a.name === item.actionName,
    );
    const actName = act?.name || item.actionName || "action";
    const actEvent = act?.event || item.triggerEvent || "click";
    const actUrl = act?.url || "";
    const actMethod = act?.method || "POST";
    const matchedAct = findMatchingEventComponent(item.actionId, item.actionName || item.name);

    const payloadExpr =
      declaredPrimitiveLocalVars.size > 0
        ? `{ ${Array.from(declaredPrimitiveLocalVars).join(", ")}, ...(extraPayload || {}) }`
        : `extraPayload`;

    if (matchedAct) {
      usedActionHandlers.add(matchedAct.componentName);
      actionEntries.push(
        `      on_${safeKey}: async (extraPayload?: Record<string, string | number | boolean | null | undefined>) => {\n        await handle${matchedAct.componentName}({ onTrigger, payload: ${payloadExpr} });\n      },`,
      );
    } else {
      actionEntries.push(
        `      on_${safeKey}: async (extraPayload?: Record<string, string | number | boolean | null | undefined>) => {\n        await onTrigger?.(${JSON.stringify(actName)}, ${JSON.stringify(actEvent)}, ${resolveActionTriggerUrl(actUrl, actName, eventComponents)}, ${JSON.stringify(actMethod)}, false, undefined, undefined, extraPayload);\n      },`,
      );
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
    const boxDecls = buildBoxCssDeclarations(node.layout, parentDisplay, stackZ);
    const frameDecls =
      node.nodeType === "frame" ? buildFrameCssDeclarations(node.frameLayout) : [];
    const styleDecls = buildStyleTokenCssDeclarations(node.style);

    cssBaseRules.push(
      `.${className} {`,
      ...(node.hidden ? [`  display: none;`] : []),
      ...boxDecls,
      ...frameDecls,
      ...styleDecls,
      `}`,
    );

    if (node.responsive?.tablet) {
      const tDecls = buildResponsivePatchDeclarations(
        node.responsive.tablet,
        parentDisplay,
      );
      if (tDecls.length > 0) {
        tabletMediaRules.push(`  .${className} {`, ...tDecls, `  }`);
      }
    }

    if (node.responsive?.mobile) {
      const mDecls = buildResponsivePatchDeclarations(
        node.responsive.mobile,
        parentDisplay,
      );
      if (mDecls.length > 0) {
        mobileMediaRules.push(`  .${className} {`, ...mDecls, `  }`);
      }
    }

    if (node.nodeType === "frame") {
      node.children.forEach((child) => emitCssRecursive(child, node.frameLayout.display));
    }
  };

  emitCssRecursive(rootFrame);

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
  const shadcnImports = new Set<string>();
  const nextImports = new Set<string>();
  const reactImports = new Set<string>();
  const customImports = new Set<string>();
  let needsFramerMotion = false;
  let needsAnimatePresence = false;

  const renderComponentInnerJsx = (item: StudioComponentNode): string => {
    const itemType = item.componentType;
    const safeId = toSafeCssIdent(item.id);
    const labelText = item.label || item.name || itemType;
    const rawVal =
      item.valueStateName ||
      item.propMappings?.chatMessagesBinding ||
      item.propMappings?.valueBinding;
    const valVar = rawVal ? `ctrl.values.${toCamelCase(rawVal)}` : "";
    const setterVar = item.valueStateName
      ? `ctrl.setters.set${toPascalCase(item.valueStateName)}`
      : "";
    const disabledAttr = item.disabledStateName
      ? ` disabled={Boolean(ctrl.values.${toCamelCase(item.disabledStateName)})}`
      : "";
    const hasAction = Boolean(item.actionId || item.actionName);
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
        return `<Link href={${JSON.stringify(item.href || "/")}} className="inline-flex items-center text-sm font-medium text-primary hover:underline">${labelText}</Link>`;
      }
      case "image": {
        return `<img src={${JSON.stringify(item.src || "/placeholder.svg")}} alt={${JSON.stringify(item.alt || labelText)}} className="w-full h-full object-cover rounded-md" />`;
      }
      case "button": {
        shadcnImports.add('import { Button } from "@workspace/ui/components/button";');
        return `<Button variant="${item.variant || "default"}" size="${item.propMappings?.buttonSize || "default"}"${disabledAttr}${clickAttr} className="cursor-pointer">${labelText}</Button>`;
      }
      case "input": {
        shadcnImports.add('import { Input } from "@workspace/ui/components/input";');
        const ph = item.propMappings?.placeholder || item.placeholder || labelText;
        const inType = item.propMappings?.inputType || "text";
        const valProps =
          valVar && setterVar
            ? ` value={String(${valVar} ?? "")} onChange={(e) => ${setterVar}(e.target.value)}`
            : valVar
              ? ` defaultValue={String(${valVar} ?? "")}`
              : "";
        return `<Input type="${inType}" placeholder="${ph}"${valProps}${disabledAttr} className="w-full" />`;
      }
      case "textarea": {
        shadcnImports.add('import { Textarea } from "@workspace/ui/components/textarea";');
        const ph = item.propMappings?.placeholder || item.placeholder || labelText;
        const valProps =
          valVar && setterVar
            ? ` value={String(${valVar} ?? "")} onChange={(e) => ${setterVar}(e.target.value)}`
            : "";
        return `<Textarea placeholder="${ph}"${valProps}${disabledAttr} className="w-full" />`;
      }
      case "select": {
        shadcnImports.add(
          'import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@workspace/ui/components/select";',
        );
        const valProps =
          valVar && setterVar
            ? ` value={String(${valVar} ?? "")} onValueChange={(v) => ${setterVar}(v)}`
            : "";
        return `<Select${valProps}><SelectTrigger className="w-full"><SelectValue placeholder="${labelText}" /></SelectTrigger><SelectContent><SelectItem value="option-1">Option 1</SelectItem><SelectItem value="option-2">Option 2</SelectItem></SelectContent></Select>`;
      }
      case "switch": {
        shadcnImports.add('import { Switch } from "@workspace/ui/components/switch";');
        const checkedProps =
          valVar && setterVar
            ? ` checked={Boolean(${valVar})} onCheckedChange={(c) => ${setterVar}(c)}`
            : valVar
              ? ` checked={Boolean(${valVar})}`
              : "";
        return `<label className="flex items-center gap-2 text-sm cursor-pointer"><Switch${checkedProps}${disabledAttr} /><span>${labelText}</span></label>`;
      }
      case "checkbox": {
        shadcnImports.add('import { Checkbox } from "@workspace/ui/components/checkbox";');
        const checkedProps =
          valVar && setterVar
            ? ` checked={Boolean(${valVar})} onCheckedChange={(c) => ${setterVar}(Boolean(c))}`
            : "";
        return `<label className="flex items-center gap-2 text-sm cursor-pointer"><Checkbox${checkedProps}${disabledAttr} /><span>${labelText}</span></label>`;
      }
      case "slider": {
        shadcnImports.add('import { Slider } from "@workspace/ui/components/slider";');
        return `<div className="flex flex-col gap-1.5 w-full"><span className="text-xs font-medium">${labelText}</span><Slider defaultValue={[50]} max={100} step={1} /></div>`;
      }
      case "badge": {
        shadcnImports.add('import { Badge } from "@workspace/ui/components/badge";');
        return `<Badge variant="${item.variant || "secondary"}"${clickAttr}>${valVar ? `{String(${valVar} ?? ${JSON.stringify(labelText)})}` : labelText}</Badge>`;
      }
      case "alert": {
        shadcnImports.add('import { Alert, AlertDescription, AlertTitle } from "@workspace/ui/components/alert";');
        return `<Alert variant="${item.variant === "destructive" ? "destructive" : "default"}"><AlertTitle>${labelText}</AlertTitle><AlertDescription>${item.description || (valVar ? `{String(${valVar})}` : "Alert message")}</AlertDescription></Alert>`;
      }
      case "avatar": {
        shadcnImports.add('import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar";');
        return `<Avatar><AvatarFallback>${labelText.slice(0, 2).toUpperCase()}</AvatarFallback></Avatar>`;
      }
      case "progress": {
        shadcnImports.add('import { Progress } from "@workspace/ui/components/progress";');
        const valExpr = valVar ? `Number(${valVar}) || 0` : "60";
        return `<div className="flex flex-col gap-1 w-full"><span className="text-xs font-medium">${labelText}</span><Progress value={${valExpr}} /></div>`;
      }
      case "skeleton": {
        shadcnImports.add('import { Skeleton } from "@workspace/ui/components/skeleton";');
        return `<Skeleton className="w-full h-6" />`;
      }
      case "separator": {
        shadcnImports.add('import { Separator } from "@workspace/ui/components/separator";');
        return `<Separator className="my-2" />`;
      }
      case "text": {
        const textBody = valVar ? `{String(${valVar} ?? ${JSON.stringify(labelText)})}` : labelText;
        const cls =
          item.variant === "heading"
            ? "text-xl font-bold tracking-tight"
            : item.variant === "muted"
              ? "text-sm text-muted-foreground"
              : "text-sm";
        return `<div className="${cls}">${textBody}</div>`;
      }
      case "table": {
        shadcnImports.add(
          'import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table";',
        );
        const rowsExpr = valVar ? `(Array.isArray(${valVar}) ? ${valVar} : [])` : "[]";
        return `<div className="rounded-md border overflow-auto w-full"><Table><TableHeader><TableRow><TableHead>${labelText}</TableHead><TableHead>Details</TableHead></TableRow></TableHeader><TableBody>{${rowsExpr}.length === 0 ? (<TableRow><TableCell colSpan={2} className="text-center text-xs text-muted-foreground py-6">No records</TableCell></TableRow>) : ${rowsExpr}.map((row: unknown, idx: number) => (<TableRow key={idx}><TableCell className="text-xs font-mono">{typeof row === "object" && row !== null ? JSON.stringify(row) : String(row)}</TableCell><TableCell className="text-xs text-muted-foreground">#{idx + 1}</TableCell></TableRow>))}</TableBody></Table></div>`;
      }
      case "chat": {
        shadcnImports.add('import { Chat } from "@workspace/ui/components/chat";');
        const messagesAttr = valVar ? ` messages={Array.isArray(${valVar}) ? (${valVar} as any) : undefined}` : "";
        const sendAttr =
          hasAction && needsController
            ? ` onSendMessage={async (text) => { await ctrl.actions.on_${safeId}({ message: text }); }}`
            : "";
        return `<Chat title="${item.propMappings?.chatTitle || labelText}" placeholder="${item.propMappings?.chatPlaceholder || "Type a message..."}"${messagesAttr}${sendAttr} />`;
      }
      case "topbar": {
        nextImports.add('import Link from "next/link";');
        shadcnImports.add('import { Button } from "@workspace/ui/components/button";');
        const pm = item.propMappings || {};
        const title = pm.topbarTitle || labelText;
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
        const title = pm.sidebarTitle || labelText;
        const groups =
          pm.sidebarGroups && pm.sidebarGroups.length > 0
            ? pm.sidebarGroups
            : [
                {
                  id: "grp-1",
                  label: "Navigation",
                  items: pm.sidebarStaticItems || [
                    { id: "s1", name: "Dashboard", link: "/dashboard" },
                    { id: "s2", name: "Settings", link: "/settings" },
                  ],
                },
              ];
        const groupsJsx = groups
          .map((g) => {
            const itemsJsx = (g.items || [])
              .map(
                (it) =>
                  `<Link key="${it.id}" href="${it.link || "#"}" className="block px-2.5 py-1.5 rounded-md text-xs text-muted-foreground hover:bg-accent hover:text-foreground">${it.name}</Link>`,
              )
              .join("\n            ");
            return `<div key="${g.id}" className="space-y-1">
            <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">${g.label || "Group"}</div>
            ${itemsJsx}
          </div>`;
          })
          .join("\n          ");
        return `<aside className="w-full h-full border-r border-border bg-sidebar/70 p-3 flex flex-col gap-4">
          <div className="font-semibold text-sm px-2">${title}</div>
          ${groupsJsx}
        </aside>`;
      }
      case "card":
      case "form": {
        shadcnImports.add(
          'import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@workspace/ui/components/card";',
        );
        const descLine = item.description ? `<CardDescription>${item.description}</CardDescription>` : "";
        return `<Card className="w-full"><CardHeader className="pb-2"><CardTitle className="text-base">${labelText}</CardTitle>${descLine}</CardHeader><CardContent>${valVar ? `<div className="text-lg font-semibold">{String(${valVar} ?? "")}</div>` : `<div className="text-xs text-muted-foreground">${labelText}</div>`}</CardContent></Card>`;
      }
      case "tabs": {
        shadcnImports.add('import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";');
        const tabItems = item.expandableConfig?.items || [
          { id: "tab-1", label: "Overview", content: "Overview content", elements: [] },
          { id: "tab-2", label: "Details", content: "Details content", elements: [] },
        ];
        const defaultTab = item.expandableConfig?.defaultActiveTabId || tabItems[0]?.id || "tab-1";
        const triggers = tabItems.map((t) => `<TabsTrigger key="${t.id}" value="${t.id}">${t.label}</TabsTrigger>`).join("");
        const contents = tabItems
          .map((t) => `<TabsContent key="${t.id}" value="${t.id}" className="p-3 border rounded-md mt-2">${t.content || t.label}</TabsContent>`)
          .join("");
        return `<Tabs defaultValue="${defaultTab}" className="w-full"><TabsList>${triggers}</TabsList>${contents}</Tabs>`;
      }
      case "accordion": {
        shadcnImports.add('import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@workspace/ui/components/accordion";');
        const accItems = item.expandableConfig?.items || [
          { id: "acc-1", label: "Section 1", content: "Expandable content 1", elements: [] },
        ];
        const itemsJsx = accItems
          .map((a) => `<AccordionItem key="${a.id}" value="${a.id}"><AccordionTrigger>${a.label}</AccordionTrigger><AccordionContent>${a.content || a.label}</AccordionContent></AccordionItem>`)
          .join("");
        return `<Accordion type="single" collapsible className="w-full">${itemsJsx}</Accordion>`;
      }
      case "dialog":
      case "sheet":
      case "popover":
      case "dropdown-menu": {
        shadcnImports.add('import { Button } from "@workspace/ui/components/button";');
        const triggerLabel = item.overlayConfig?.triggerLabel || labelText;
        return `<Button variant="${item.variant || "outline"}"${clickAttr}>${triggerLabel}</Button>`;
      }
      default:
        return `<div className="p-2 border rounded text-xs"${clickAttr}>${labelText}</div>`;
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
      const compBody = renderComponentInnerJsx(node);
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
    needsController || needsFramerMotion || allComponents.some((c) =>
      ["button", "input", "textarea", "select", "switch", "checkbox", "slider", "tabs", "accordion", "dialog", "sheet", "popover", "dropdown-menu", "chat"].includes(c.componentType),
    );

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

  const uiTsxCode = `${isClientComponent ? '"use client";\n\n' : ""}${reactImportLine}
import styles from "./${compName}.module.css";
${controllerImportLine}${Array.from(nextImports).join("\n")}${nextImports.size > 0 ? "\n" : ""}${Array.from(shadcnImports).join("\n")}${shadcnImports.size > 0 ? "\n" : ""}${Array.from(customImports).join("\n")}${customImports.size > 0 ? "\n" : ""}${framerImport}
${propsInterface}

export function ${compName}(${propsDestructure}) {
${needsController ? `  const ctrl = ${controllerHookName}({ onTrigger });\n\n` : ""}  return (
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
