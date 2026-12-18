import {
  CompiledFile,
  ComponentElementBinding,
  CustomStudioComponent,
  DesignStyleConfig,
  MotionPreset,
  PageSection,
  SectionComponentBinding,
  VisibilityRule,
  resolveBorderRadiusCss,
  resolveSectionGridConfig,
  resolveStackTierZIndex,
  sortBindingsForMobileReadingOrder,
} from "@workspace/canvas";
import { toEnvVarName, toServiceBaseUrlEnvName } from "@/lib/compiler/utils";
import { EventComponentMeta } from "./eventGenerators";
import { SectionUnmountOptions } from "./sectionGenerators";
import { compileStudioTreeToFiles } from "./studioTreeCompiler";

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
      // fallback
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
    const px = /^\d+$/.test(style.padding.trim()) ? `${Number(style.padding) * 4}px` : style.padding;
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

function buildContainerCssDeclarations(style?: DesignStyleConfig): string[] {
  const layout = style?.containerLayout;
  if (!layout) {
    return [
      "  display: flex;",
      "  flex-direction: column;",
      "  gap: 8px;",
      "  height: 100%;",
    ];
  }
  const gapPx = `${layout.gap ?? 8}px`;
  if (layout.mode === "grid") {
    return [
      "  display: grid;",
      `  grid-template-columns: repeat(${layout.columns ?? 2}, minmax(0, 1fr));`,
      `  gap: ${gapPx};`,
      "  height: 100%;",
    ];
  }
  return [
    "  display: flex;",
    `  flex-direction: ${layout.mode === "row" ? "row" : "column"};`,
    `  gap: ${gapPx};`,
    ...(layout.align ? [`  align-items: ${layout.align};`] : []),
    ...(layout.justify
      ? [`  justify-content: ${layout.justify === "between" ? "space-between" : layout.justify};`]
      : []),
    "  height: 100%;",
  ];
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

export function shouldUseSeparatedStudioCompiler(section: PageSection, pageStudioEnabled?: boolean): boolean {
  return Boolean(
    pageStudioEnabled ||
      section.studioSchemaVersion === 2 ||
      section.rootFrame ||
      section.separateUiAndCode ||
      section.gridConfig ||
      (section.componentBindings || []).some((cb) => Boolean(cb.grid || cb.style || cb.motionPreset || cb.visibilityRule || cb.overlayConfig || cb.expandableConfig)),
  );
}

/**
 * Emits separated Controller (.ts), UI Presentation (.tsx), CSS Module (.module.css),
 * and any Overlay Sub-Artboard files for a Studio-enabled section.
 */
export function compileStudioFilesForSection(params: {
  section: PageSection;
  sectionDir: string;
  secCompName: string;
  eventComponents: EventComponentMeta[];
  sectionUnmountOptions?: SectionUnmountOptions;
  customComponents?: CustomStudioComponent[];
}): CompiledFile[] {
  const {
    section,
    sectionDir,
    secCompName,
    eventComponents,
    sectionUnmountOptions,
    customComponents = [],
  } = params;

  if (section.studioSchemaVersion === 2 && section.rootFrame) {
    return compileStudioTreeToFiles({
      rootFrame: section.rootFrame,
      outputDir: sectionDir,
      compName: secCompName,
      isLayout: false,
      sections: [section],
      eventComponents,
      sectionUnmountOptions,
      customComponents,
    });
  }

  const files: CompiledFile[] = [];
  const gridCfg = resolveSectionGridConfig(section.gridConfig);
  const bindings = sortBindingsForMobileReadingOrder(section.componentBindings || []);
  const controllerHookName = `use${secCompName}Controller`;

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
  // 1. CONTROLLER CODE FILE (use<SectionName>Controller.ts)
  // =========================================================================
  const declaredVars = new Set<string>();
  const declaredSetters = new Set<string>();
  const declaredLocalVars = new Set<string>();
  const declaredPrimitiveLocalVars = new Set<string>();
  const storeNames = new Set<string>();
  const stateLines: string[] = [];
  const usedActionHandlers = new Set<string>();

  const findStoreNameForState = (stateName?: string, stateId?: string): string | undefined => {
    if (!stateName && !stateId) return undefined;
    const found = (section.stateObjects || []).find(
      (s) => (stateId && s.id === stateId) || (stateName && s.name === stateName),
    );
    return found?.storeName;
  };

  // Local section.states
  (section.states || []).forEach((st) => {
    const varName = toCamelCase(st.name || "state");
    const setterName = `set${toPascalCase(st.name || "state")}`;
    if (!declaredVars.has(varName)) {
      declaredVars.add(varName);
      declaredSetters.add(setterName);
      declaredLocalVars.add(varName);
      const tsType = mapStateTypeToTs(st.type || "string");
      const defVal = formatStateDefaultValue(st.type || "string", st.defaultValue);
      if (tsType === "string" || tsType === "number" || tsType === "boolean") {
        declaredPrimitiveLocalVars.add(varName);
      }
      stateLines.push(`  const [${varName}, ${setterName}] = useState<${tsType}>(${defVal});`);
    }
  });

  // section.stateObjects (Store or Local)
  (section.stateObjects || []).forEach((st) => {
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
      declaredLocalVars.add(varName);
      const tsType = mapStateTypeToTs(st.type || "string");
      const defVal = formatStateDefaultValue(st.type || "string", st.defaultValue);
      if (tsType === "string" || tsType === "number" || tsType === "boolean") {
        declaredPrimitiveLocalVars.add(varName);
      }
      stateLines.push(`  const [${varName}, ${setterName}] = useState<${tsType}>(${defVal});`);
    }
  });

  // Component bindings state & store requirements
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
      declaredLocalVars.add(varName);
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

  const visitAllBindings = (fn: (b: SectionComponentBinding | ComponentElementBinding) => void) => {
    bindings.forEach((b) => {
      fn(b);
      (b.elements || []).forEach((el) => fn(el));
      b.expandableConfig?.items?.forEach((item) => {
        (item.elements || []).forEach((el) => fn(el));
      });
    });
  };

  visitAllBindings((item) => {
    const valState = item.valueStateName || item.propMappings?.chatMessagesBinding || item.propMappings?.valueBinding;
    const valStore = item.valueStoreName || item.propMappings?.chatMessagesStoreName;
    const itemType = "componentType" in item ? item.componentType : item.elementType;
    ensureBindingStateVar(valState, valStore, item.valueStateId, itemType);
    ensureBindingStateVar(item.disabledStateName, item.disabledStoreName, undefined, "switch");
    ensureBindingStateVar(item.loadingStateName, item.loadingStoreName, undefined, "switch");
    if (item.visibilityRule?.stateName) {
      ensureBindingStateVar(item.visibilityRule.stateName, item.visibilityRule.storeName, undefined, "switch");
    }
  });

  // Action handlers exposed on controller.actions
  const actionEntries: string[] = [];
  visitAllBindings((item) => {
    if (!item.actionId && !item.actionName) return;
    const safeKey = toSafeCssIdent(item.id);
    const act = (section.actions || []).find(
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

  // Visibility flags exposed on controller.visibility
  const visibilityEntries: string[] = [];
  visitAllBindings((item) => {
    const safeKey = toSafeCssIdent(item.id);
    const expr = buildVisibilityExpr(item.visibilityRule);
    if (expr) {
      visibilityEntries.push(`      ${safeKey}: ${expr},`);
    }
  });

  // Unmount cleanup
  const unmountHooks = sectionUnmountOptions?.unmountHooks || [];
  const unmountInline = sectionUnmountOptions?.unmountInlineStatements || [];
  const needsUseEffect = unmountHooks.length > 0 || unmountInline.length > 0;
  const needsUseState = stateLines.some((l) => l.includes("useState<"));
  const needsUnmountRouter = unmountHooks.some((h) => h.needsRouter);
  const needsUnmountParams = unmountHooks.some((h) => h.needsParams);
  const needsUnmountSearchParams = unmountHooks.some((h) => h.needsSearchParams);

  const controllerReactHooks = [
    ...(needsUseState ? ["useState"] : []),
    ...(needsUseEffect ? ["useEffect"] : []),
  ];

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
export interface ${secCompName}TriggerFn {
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

export function ${controllerHookName}({ onTrigger }: { onTrigger?: ${secCompName}TriggerFn }) {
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
    filename: `${sectionDir}/use${secCompName}Controller.ts`,
    language: "typescript",
    content: controllerCode,
  });

  // =========================================================================
  // 2. UI CSS MODULE FILE (<SectionName>.module.css)
  // =========================================================================
  const maxWidthMap: Record<string, string> = {
    full: "100%",
    "7xl": "80rem",
    "5xl": "64rem",
    "3xl": "48rem",
    md: "28rem",
  };

  const cssRules: string[] = [
    `.board {`,
    `  display: grid;`,
    `  grid-template-columns: repeat(${gridCfg.columns}, minmax(0, 1fr));`,
    `  grid-auto-rows: minmax(${gridCfg.rowUnitPx}px, auto);`,
    `  gap: ${gridCfg.gapPx}px;`,
    `  padding: ${gridCfg.paddingY}px ${gridCfg.paddingX}px;`,
    `  width: 100%;`,
    `  max-width: ${maxWidthMap[gridCfg.maxWidth] || "100%"};`,
    `  margin-inline: auto;`,
    ...(gridCfg.background ? [`  background-color: ${gridCfg.background};`] : []),
    `}`,
  ];

  const mobileCustomRules: string[] = [];
  const mobileAutoStackRules: string[] = [];

  bindings.forEach((b) => {
    const safeId = toSafeCssIdent(b.id);
    const g = b.grid || { colStart: 1, colSpan: gridCfg.columns, rowStart: 1, rowSpan: 1 };
    const zIdx = resolveStackTierZIndex(b.stackTier, b.zOrder);
    const styleDecls = buildStyleTokenCssDeclarations(b.style);

    cssRules.push(
      `\n.brick_${safeId} {`,
      `  grid-column: ${g.colStart} / span ${g.colSpan};`,
      `  grid-row: ${g.rowStart} / span ${g.rowSpan};`,
      ...(zIdx > 0 ? [`  position: relative;`, `  z-index: ${zIdx};`] : []),
      ...(g.alignSelf ? [`  align-self: ${g.alignSelf};`] : []),
      ...(g.justifySelf ? [`  justify-self: ${g.justifySelf};`] : []),
      ...styleDecls,
      `}`,
    );

    if (b.elements && b.elements.length > 0) {
      cssRules.push(
        `\n.container_${safeId} {`,
        ...buildContainerCssDeclarations(b.style),
        `}`,
      );
    }

    if (g.mobile?.mode === "custom") {
      mobileCustomRules.push(
        `  .brick_${safeId} {`,
        `    grid-column: ${g.mobile.colStart ?? 1} / span ${g.mobile.colSpan ?? 1};`,
        `    grid-row: ${g.mobile.rowStart ?? "auto"} / span ${g.mobile.rowSpan ?? 1};`,
        `  }`,
      );
    } else {
      mobileAutoStackRules.push(
        `  .brick_${safeId} {`,
        `    grid-column: 1 / -1;`,
        `    grid-row: auto;`,
        `  }`,
      );
    }
  });

  cssRules.push(
    `\n@media (max-width: 767px) {`,
    `  .board {`,
    `    grid-template-columns: repeat(1, minmax(0, 1fr));`,
    `    grid-auto-rows: auto;`,
    `  }`,
    ...mobileCustomRules,
    ...mobileAutoStackRules,
    `}`,
  );

  files.push({
    filename: `${sectionDir}/${secCompName}.module.css`,
    language: "css",
    content: `${cssRules.join("\n")}\n`,
  });

  // =========================================================================
  // 3. UI TSX FILE (<SectionName>.tsx) + OVERLAY SUB-ARTBOARD FILES
  // =========================================================================
  const shadcnImports = new Set<string>();
  const overlayImports = new Set<string>();
  const customImports = new Set<string>();
  let needsFramerMotion = false;
  let needsAnimatePresence = false;

  const renderElementJsx = (
    item: SectionComponentBinding | ComponentElementBinding,
    isInsideContainer: boolean,
  ): string => {
    const itemType = "componentType" in item ? item.componentType : item.elementType;
    const safeId = toSafeCssIdent(item.id);
    const labelText = item.label || item.name || itemType;
    const rawVal = item.valueStateName || item.propMappings?.chatMessagesBinding || item.propMappings?.valueBinding;
    const valVar = rawVal ? `ctrl.values.${toCamelCase(rawVal)}` : "";
    const setterVar = item.valueStateName ? `ctrl.setters.set${toPascalCase(item.valueStateName)}` : "";
    const disabledAttr = item.disabledStateName
      ? ` disabled={Boolean(ctrl.values.${toCamelCase(item.disabledStateName)})}`
      : "";
    const hasAction = Boolean(item.actionId || item.actionName);
    const clickAttr = hasAction ? ` onClick={() => void ctrl.actions.on_${safeId}()}` : "";

    // Custom component brick
    if ((itemType === "custom" || item.customComponentId) && customComponents.length > 0) {
      const customComp = customComponents.find((c) => c.id === item.customComponentId || c.name === item.name);
      if (customComp) {
        const compSymbol = toPascalCase(customComp.name || "CustomBrick");
        customImports.add(`import { ${compSymbol} } from "@/components/custom/${compSymbol}";`);
        return `<${compSymbol}${hasAction ? ` onAction={() => void ctrl.actions.on_${safeId}()}` : ""} />`;
      }
    }

    // Overlays: Dialog, Sheet, Popover, DropdownMenu -> separated overlay file
    if (
      !isInsideContainer &&
      (itemType === "dialog" || itemType === "sheet" || itemType === "popover" || itemType === "dropdown-menu")
    ) {
      const overlayCompName = `${toPascalCase(item.name || itemType)}Overlay`;
      overlayImports.add(`import { ${overlayCompName} } from "./overlays/${overlayCompName}";`);

      const overlayFiles = compileOverlaySubArtboardFiles({
        binding: item as SectionComponentBinding,
        overlayCompName,
        sectionDir,
        shadcnImportsForParent: shadcnImports,
      });
      files.push(...overlayFiles);

      return `<${overlayCompName} ctrl={ctrl} />`;
    }

    switch (itemType) {
      case "button": {
        shadcnImports.add('import { Button } from "@workspace/ui/components/button";');
        return `<Button variant="${item.variant || "default"}" size="${item.propMappings?.buttonSize || "default"}"${disabledAttr}${clickAttr} className="w-full h-full cursor-pointer">${labelText}</Button>`;
      }
      case "input": {
        shadcnImports.add('import { Input } from "@workspace/ui/components/input";');
        const ph = item.propMappings?.placeholder || ("placeholder" in item ? item.placeholder : undefined) || labelText;
        const inType = item.propMappings?.inputType || "text";
        const valProps = valVar && setterVar
          ? ` value={String(${valVar} ?? "")} onChange={(e) => ${setterVar}(e.target.value)}`
          : valVar
            ? ` defaultValue={String(${valVar} ?? "")}`
            : "";
        return `<Input type="${inType}" placeholder="${ph}"${valProps}${disabledAttr} className="w-full" />`;
      }
      case "textarea": {
        shadcnImports.add('import { Textarea } from "@workspace/ui/components/textarea";');
        const ph = item.propMappings?.placeholder || ("placeholder" in item ? item.placeholder : undefined) || labelText;
        const valProps = valVar && setterVar
          ? ` value={String(${valVar} ?? "")} onChange={(e) => ${setterVar}(e.target.value)}`
          : "";
        return `<Textarea placeholder="${ph}"${valProps}${disabledAttr} className="w-full h-full" />`;
      }
      case "select": {
        shadcnImports.add('import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@workspace/ui/components/select";');
        const valProps = valVar && setterVar
          ? ` value={String(${valVar} ?? "")} onValueChange={(v) => ${setterVar}(v)}`
          : "";
        return `<Select${valProps}><SelectTrigger className="w-full"><SelectValue placeholder="${labelText}" /></SelectTrigger><SelectContent><SelectItem value="option-1">Option 1</SelectItem><SelectItem value="option-2">Option 2</SelectItem></SelectContent></Select>`;
      }
      case "switch": {
        shadcnImports.add('import { Switch } from "@workspace/ui/components/switch";');
        const checkedProps = valVar && setterVar
          ? ` checked={Boolean(${valVar})} onCheckedChange={(c) => ${setterVar}(c)}`
          : valVar
            ? ` checked={Boolean(${valVar})}`
            : "";
        return `<label className="flex items-center gap-2 text-sm cursor-pointer"><Switch${checkedProps}${disabledAttr} /><span>${labelText}</span></label>`;
      }
      case "checkbox": {
        shadcnImports.add('import { Checkbox } from "@workspace/ui/components/checkbox";');
        const checkedProps = valVar && setterVar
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
        return `<Skeleton className="w-full h-full min-h-[24px]" />`;
      }
      case "separator": {
        shadcnImports.add('import { Separator } from "@workspace/ui/components/separator";');
        const isVertical = item.propMappings?.orientation === "vertical";
        const orientAttr = isVertical ? ` orientation="vertical"` : "";
        const decAttr = item.propMappings?.decorative === false ? ` decorative={false}` : "";
        return `<Separator${orientAttr}${decAttr} className="${isVertical ? "mx-2" : "my-2"}" />`;
      }
      case "text": {
        const textBody = valVar ? `{String(${valVar} ?? ${JSON.stringify(labelText)})}` : labelText;
        return `<div className="w-full">${textBody}</div>`;
      }
      case "table": {
        shadcnImports.add('import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table";');
        const rowsExpr = valVar ? `(Array.isArray(${valVar}) ? ${valVar} : [])` : "[]";
        return `<div className="rounded-md border overflow-auto w-full h-full"><Table><TableHeader><TableRow><TableHead>${labelText}</TableHead><TableHead>Details</TableHead></TableRow></TableHeader><TableBody>{${rowsExpr}.length === 0 ? (<TableRow><TableCell colSpan={2} className="text-center text-xs text-muted-foreground py-6">No records</TableCell></TableRow>) : ${rowsExpr}.map((row: unknown, idx: number) => (<TableRow key={idx}><TableCell className="text-xs font-mono">{typeof row === "object" && row !== null ? JSON.stringify(row) : String(row)}</TableCell><TableCell className="text-xs text-muted-foreground">#{idx + 1}</TableCell></TableRow>))}</TableBody></Table></div>`;
      }
      case "chat": {
        shadcnImports.add('import { Chat } from "@workspace/ui/components/chat";');
        const messagesAttr = valVar ? ` messages={Array.isArray(${valVar}) ? (${valVar} as any) : undefined}` : "";
        const sendAttr = hasAction ? ` onSendMessage={async (text) => { await ctrl.actions.on_${safeId}({ message: text }); }}` : "";
        return `<Chat title="${item.propMappings?.chatTitle || labelText}" placeholder="${item.propMappings?.chatPlaceholder || "Type a message..."}"${messagesAttr}${sendAttr} />`;
      }
      case "tabs": {
        shadcnImports.add('import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";');
        const tabItems = (item as SectionComponentBinding).expandableConfig?.items || [
          { id: "tab-1", label: "Overview", content: "Overview content", elements: [] },
          { id: "tab-2", label: "Details", content: "Details content", elements: [] },
        ];
        const defaultTab = (item as SectionComponentBinding).expandableConfig?.defaultActiveTabId || tabItems[0]?.id || "tab-1";
        const triggers = tabItems.map((t) => `<TabsTrigger key="${t.id}" value="${t.id}">${t.label}</TabsTrigger>`).join("");
        const contents = tabItems
          .map((t) => {
            const inner = t.elements && t.elements.length > 0
              ? t.elements.map((el) => renderElementJsx(el, true)).join("\n              ")
              : t.content || t.label;
            return `<TabsContent key="${t.id}" value="${t.id}" className="p-3 border rounded-md mt-2">${inner}</TabsContent>`;
          })
          .join("\n            ");
        return `<Tabs defaultValue="${defaultTab}" className="w-full h-full">\n            <TabsList>${triggers}</TabsList>\n            ${contents}\n          </Tabs>`;
      }
      case "accordion": {
        shadcnImports.add('import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@workspace/ui/components/accordion";');
        const accItems = (item as SectionComponentBinding).expandableConfig?.items || [
          { id: "acc-1", label: "Section 1", content: "Expandable content 1", elements: [] },
        ];
        const itemsJsx = accItems
          .map((a) => {
            const inner = a.elements && a.elements.length > 0
              ? a.elements.map((el) => renderElementJsx(el, true)).join("\n                ")
              : a.content || a.label;
            return `<AccordionItem key="${a.id}" value="${a.id}"><AccordionTrigger>${a.label}</AccordionTrigger><AccordionContent>${inner}</AccordionContent></AccordionItem>`;
          })
          .join("\n            ");
        return `<Accordion type="single" collapsible className="w-full">\n            ${itemsJsx}\n          </Accordion>`;
      }
      case "card":
      case "form":
      case "container": {
        const children = ("elements" in item && item.elements ? item.elements : []).map((el) =>
          renderElementJsx(el, true),
        );
        if (itemType === "container") {
          return `<div className={styles.container_${safeId}}>\n            ${children.join("\n            ")}\n          </div>`;
        }
        shadcnImports.add('import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@workspace/ui/components/card";');
        const descLine = item.description
          ? `\n              <CardDescription>${item.description}</CardDescription>`
          : "";
        const bodyContent =
          children.length > 0
            ? children.join("\n              ")
            : valVar
              ? `<div className="text-lg font-semibold">{String(${valVar} ?? "")}</div>`
              : `<div className="text-xs text-muted-foreground">${labelText}</div>`;
        return `<Card className="w-full h-full">\n            <CardHeader className="pb-2">\n              <CardTitle className="text-base">${labelText}</CardTitle>${descLine}\n            </CardHeader>\n            <CardContent className={styles.container_${safeId}}>\n              ${bodyContent}\n            </CardContent>\n          </Card>`;
      }
      default: {
        return `<div className="p-2 border rounded text-xs"${clickAttr}>${labelText}</div>`;
      }
    }
  };

  const renderedBricksJsx = bindings
    .map((b) => {
      const safeId = toSafeCssIdent(b.id);
      const innerJsx = renderElementJsx(b, false);
      const motionExpr = resolveMotionPropsExpr(b.motionPreset);
      const visExpr = buildVisibilityExpr(b.visibilityRule);

      if (motionExpr) needsFramerMotion = true;
      if (b.motionPreset?.animatePresence && visExpr) needsAnimatePresence = true;

      const wrapperTag = motionExpr ? "motion.div" : "div";
      const motionAttr = motionExpr ? ` ${motionExpr}` : "";
      const brickNode = `        <${wrapperTag} key="${b.id}" className={styles.brick_${safeId}}${motionAttr}>\n          ${innerJsx}\n        </${wrapperTag}>`;

      if (visExpr) {
        if (b.motionPreset?.animatePresence) {
          return `        <AnimatePresence>\n          {ctrl.visibility.${safeId} && (\n    ${brickNode}\n          )}\n        </AnimatePresence>`;
        }
        return `        {ctrl.visibility.${safeId} && (\n${brickNode}\n        )}`;
      }
      return brickNode;
    })
    .join("\n");

  const framerImport = needsFramerMotion
    ? `import { ${needsAnimatePresence ? "motion, AnimatePresence" : "motion"} } from "framer-motion";\n`
    : "";

  const uiTsxCode = `"use client";

import React from "react";
import styles from "./${secCompName}.module.css";
import { ${controllerHookName}, type ${secCompName}TriggerFn } from "./use${secCompName}Controller";
${Array.from(shadcnImports).join("\n")}${shadcnImports.size > 0 ? "\n" : ""}${Array.from(overlayImports).join("\n")}${overlayImports.size > 0 ? "\n" : ""}${Array.from(customImports).join("\n")}${customImports.size > 0 ? "\n" : ""}${framerImport}
export interface ${secCompName}Props {
  onTrigger?: ${secCompName}TriggerFn;
}

export function ${secCompName}({ onTrigger }: ${secCompName}Props) {
  const ctrl = ${controllerHookName}({ onTrigger });

  return (
    <div className={styles.board}>
${renderedBricksJsx}
    </div>
  );
}

export default ${secCompName};
`;

  files.push({
    filename: `${sectionDir}/${secCompName}.tsx`,
    language: "typescript",
    content: uiTsxCode,
  });

  return files;
}

function compileOverlaySubArtboardFiles(params: {
  binding: SectionComponentBinding;
  overlayCompName: string;
  sectionDir: string;
  shadcnImportsForParent: Set<string>;
}): CompiledFile[] {
  const { binding, overlayCompName, sectionDir } = params;
  const compType = binding.componentType;
  const triggerLabel = binding.overlayConfig?.triggerLabel || binding.label || binding.name || "Open";
  const title = binding.overlayConfig?.title || binding.label || binding.name || "Dialog";
  const description = binding.overlayConfig?.description || binding.description || "";
  const side = binding.overlayConfig?.side || "right";

  const overlayCss = `.overlayGrid {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  grid-auto-rows: minmax(40px, auto);
  gap: 10px;
  padding-top: 8px;
}
${(binding.elements || [])
  .map((el) => {
    const safeId = toSafeCssIdent(el.id);
    const g = el.grid || { colStart: 1, colSpan: 12, rowStart: 1, rowSpan: 1 };
    return `.overlay_el_${safeId} {\n  grid-column: ${g.colStart} / span ${g.colSpan};\n  grid-row: ${g.rowStart} / span ${g.rowSpan};\n}`;
  })
  .join("\n")}
`;

  const neededImports = new Set<string>([
    'import { Button } from "@workspace/ui/components/button";',
  ]);
  if (compType === "sheet") {
    neededImports.add(
      'import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@workspace/ui/components/sheet";',
    );
  } else if (compType === "popover") {
    neededImports.add(
      'import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@workspace/ui/components/popover";',
    );
  } else if (compType === "dropdown-menu") {
    neededImports.add(
      'import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@workspace/ui/components/dropdown-menu";',
    );
  } else {
    neededImports.add(
      'import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@workspace/ui/components/dialog";',
    );
  }

  const innerElementsJsx = (binding.elements || [])
    .map((el) => {
      const safeId = toSafeCssIdent(el.id);
      const label = el.label || el.name || el.elementType;
      if (el.elementType === "input") {
        neededImports.add('import { Input } from "@workspace/ui/components/input";');
        return `          <div key="${el.id}" className={styles.overlay_el_${safeId}}><Input placeholder="${el.placeholder || label}" /></div>`;
      }
      if (el.elementType === "button") {
        return `          <div key="${el.id}" className={styles.overlay_el_${safeId}}><Button variant="${el.variant || "default"}" className="w-full">${label}</Button></div>`;
      }
      return `          <div key="${el.id}" className={styles.overlay_el_${safeId}}>${label}</div>`;
    })
    .join("\n");

  const bodyBlock = `<div className={styles.overlayGrid}>
${innerElementsJsx || `          <div className="col-span-12 text-xs text-muted-foreground">${description || "Overlay content"}</div>`}
        </div>`;

  let jsxShell = "";
  if (compType === "sheet") {
    jsxShell = `  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="${binding.variant || "outline"}" className="w-full h-full">${triggerLabel}</Button>
      </SheetTrigger>
      <SheetContent side="${side}">
        <SheetHeader>
          <SheetTitle>${title}</SheetTitle>${description ? `\n          <SheetDescription>${description}</SheetDescription>` : ""}
        </SheetHeader>
        ${bodyBlock}
      </SheetContent>
    </Sheet>
  );`;
  } else if (compType === "popover") {
    jsxShell = `  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="${binding.variant || "outline"}" className="w-full h-full">${triggerLabel}</Button>
      </PopoverTrigger>
      <PopoverContent className="w-80">
        <PopoverHeader>
          <PopoverTitle>${title}</PopoverTitle>${description ? `\n          <PopoverDescription>${description}</PopoverDescription>` : ""}
        </PopoverHeader>
        ${bodyBlock}
      </PopoverContent>
    </Popover>
  );`;
  } else if (compType === "dropdown-menu") {
    jsxShell = `  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="${binding.variant || "outline"}" className="w-full h-full">${triggerLabel}</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        ${(binding.elements || []).length > 0
          ? (binding.elements || []).map((el) => `<DropdownMenuItem key="${el.id}">${el.label || el.name}</DropdownMenuItem>`).join("\n        ")
          : `<DropdownMenuItem>${title}</DropdownMenuItem>`}
      </DropdownMenuContent>
    </DropdownMenu>
  );`;
  } else {
    jsxShell = `  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="${binding.variant || "default"}" className="w-full h-full">${triggerLabel}</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>${title}</DialogTitle>${description ? `\n          <DialogDescription>${description}</DialogDescription>` : ""}
        </DialogHeader>
        ${bodyBlock}
      </DialogContent>
    </Dialog>
  );`;
  }

  const overlayTsx = `"use client";

import React from "react";
import styles from "./${overlayCompName}.module.css";
${Array.from(neededImports).join("\n")}

export function ${overlayCompName}({ ctrl }: { ctrl: Record<string, unknown> }) {
  void ctrl;
${jsxShell}
}
`;

  return [
    {
      filename: `${sectionDir}/overlays/${overlayCompName}.module.css`,
      language: "css",
      content: overlayCss,
    },
    {
      filename: `${sectionDir}/overlays/${overlayCompName}.tsx`,
      language: "typescript",
      content: overlayTsx,
    },
  ];
}

/**
 * Generates separated TSX + CSS Module files for project-level Custom Components.
 */
export function generateCustomStudioComponentFiles(
  customComponents: CustomStudioComponent[] = [],
): CompiledFile[] {
  const files: CompiledFile[] = [];
  for (const comp of customComponents) {
    const compName = toPascalCase(comp.name || "CustomBrick");
    const dir = `components/custom/${compName}`;

    if (comp.mode === "code" && comp.tsxCode?.trim()) {
      files.push({
        filename: `${dir}/${compName}.tsx`,
        language: "typescript",
        content: comp.tsxCode,
      });
      if (comp.cssCode?.trim()) {
        files.push({
          filename: `${dir}/${compName}.module.css`,
          language: "css",
          content: comp.cssCode,
        });
      }
      files.push({
        filename: `${dir}/index.ts`,
        language: "typescript",
        content: `export * from "./${compName}";\n`,
      });
      continue;
    }

    // Visual prefab custom component
    const styleDecls = buildStyleTokenCssDeclarations(comp.style);
    const containerDecls = buildContainerCssDeclarations(comp.style);
    const cssContent = `.root {\n${styleDecls.join("\n")}\n${containerDecls.join("\n")}\n}\n`;
    const childrenJsx = (comp.elements || [])
      .map((el) => `<div key="${el.id}" className="text-xs">${el.label || el.name || el.elementType}</div>`)
      .join("\n      ");

    const tsxContent = `"use client";

import React from "react";
import styles from "./${compName}.module.css";

export interface ${compName}Props {
  onAction?: () => void;
}

export function ${compName}({ onAction }: ${compName}Props) {
  return (
    <div className={styles.root} onClick={onAction}>
      ${childrenJsx || `<span>${compName}</span>`}
    </div>
  );
}
`;

    files.push(
      {
        filename: `${dir}/${compName}.module.css`,
        language: "css",
        content: cssContent,
      },
      {
        filename: `${dir}/${compName}.tsx`,
        language: "typescript",
        content: tsxContent,
      },
      {
        filename: `${dir}/index.ts`,
        language: "typescript",
        content: `export * from "./${compName}";\n`,
      },
    );
  }
  return files;
}
