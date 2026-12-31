import {
  CompiledFile,
  CustomStudioComponent,
  StudioComponentNode,
  StudioFrameNode,
  StudioNode,
} from "@workspace/canvas";
import { createStudioJsxContext } from "./uiContext";
import { renderComponentInnerJsx } from "./renderComponentJsx";
import {
  buildDatasetAttrString,
  buildVisibilityExpr,
  collectStudioFrameNodes,
  resolveMotionPropsExpr,
  toCamelCase,
  toSafeCssIdent,
} from "./utils";

const INTERACTIVE_COMPONENT_TYPES = new Set([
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
  "sidebar",
]);

export interface GenerateStudioUiTsxParams {
  rootFrame: StudioFrameNode;
  allComponents: StudioComponentNode[];
  allFrames?: StudioFrameNode[];
  domEventKeys?: Set<string>;
  outputDir: string;
  compName: string;
  isLayout: boolean;
  needsController: boolean;
  controllerHookName: string;
  customComponents: CustomStudioComponent[];
}

function buildFrameEventAttrs(
  node: StudioFrameNode,
  safeId: string,
  needsController: boolean,
  domEventKeys: Set<string>,
): string {
  if (!needsController || !node.eventBindings) return "";
  const attrs: string[] = [];
  for (const evName of Object.keys(node.eventBindings)) {
    const evSafe = toSafeCssIdent(evName);
    const needsDom = domEventKeys.has(`${node.id}:${evName}`);
    const handlerCall = needsDom
      ? `ctrl.actions.on_${safeId}_${evSafe}_event(e)`
      : `ctrl.actions.on_${safeId}_${evSafe}()`;
    if (evName === "click") {
      attrs.push(needsDom ? `onClick={(e) => void ${handlerCall}}` : `onClick={() => void ${handlerCall}}`);
    } else if (evName === "submit") {
      attrs.push(`onSubmit={(e) => { e.preventDefault(); void ${handlerCall}; }}`);
    } else if (evName === "change") {
      attrs.push(needsDom ? `onChange={(e) => void ${handlerCall}}` : `onChange={() => void ${handlerCall}}`);
    }
  }
  return attrs.length > 0 ? ` ${attrs.join(" ")}` : "";
}

function buildNodeClassAttr(safeId: string, customClassName?: string): string {
  const trimmed = customClassName?.trim();
  if (!trimmed) {
    return `className={styles.node_${safeId}}`;
  }
  return `className={[styles.node_${safeId}, ${JSON.stringify(trimmed)}].join(" ")}`;
}

/**
 * Generates `<CompName>.tsx` containing the compiled React component tree,
 * imports, optional controller hook wiring, and route/search param hooks.
 */
export function generateStudioUiTsx(params: GenerateStudioUiTsxParams): CompiledFile {
  const {
    rootFrame,
    allComponents,
    allFrames,
    domEventKeys = new Set<string>(),
    outputDir,
    compName,
    isLayout,
    needsController,
    controllerHookName,
    customComponents,
  } = params;
  const frames = allFrames ?? collectStudioFrameNodes(rootFrame);

  const controlledOverlayIds = new Set<string>();
  for (const comp of [...allComponents, ...frames]) {
    if (!comp.eventBindings) continue;
    for (const ev of Object.values(comp.eventBindings)) {
      if (ev.targetKind === "overlay" && ev.overlayNodeId) {
        controlledOverlayIds.add(ev.overlayNodeId);
      }
    }
  }

  const ctx = createStudioJsxContext(
    needsController,
    customComponents,
    (node, depth) => renderNodeJsx(node, depth),
    controlledOverlayIds,
    domEventKeys,
  );

  function renderNodeJsx(node: StudioNode, depth: number): string {
    const pad = "  ".repeat(depth);
    const safeId = toSafeCssIdent(node.id);
    const motionExpr = resolveMotionPropsExpr(node.motionPreset);
    const visExpr = buildVisibilityExpr(node.visibilityRule);
    if (motionExpr) ctx.needsFramerMotion = true;
    if (node.motionPreset?.animatePresence && visExpr) ctx.needsAnimatePresence = true;

    const classAttr = buildNodeClassAttr(safeId, node.style?.customClassName);
    let innerJsx: string;
    if (node.nodeType === "children-slot") {
      const tag = motionExpr ? "motion.div" : node.htmlTag || "div";
      const motionAttr = motionExpr ? ` ${motionExpr}` : "";
      if (node.suspenseFallback?.trim()) {
        ctx.reactImports.add("Suspense");
        innerJsx = `<${tag} ${classAttr}${motionAttr}>\n${pad}  <Suspense fallback={<div>${node.suspenseFallback}</div>}>\n${pad}    {children}\n${pad}  </Suspense>\n${pad}</${tag}>`;
      } else {
        innerJsx = `<${tag} ${classAttr}${motionAttr}>{children}</${tag}>`;
      }
    } else if (node.nodeType === "frame") {
      const tag = motionExpr ? "motion.div" : node.htmlTag || "div";
      const motionAttr = motionExpr ? ` ${motionExpr}` : "";
      const datasetAttr = buildDatasetAttrString(node.dataset);
      const frameEventAttr = buildFrameEventAttrs(node, safeId, needsController, domEventKeys);
      const childrenJsx = node.children
        .map((c) => renderNodeJsx(c, depth + 1))
        .join("\n");
      innerJsx = childrenJsx
        ? `<${tag} ${classAttr}${datasetAttr}${motionAttr}${frameEventAttr}>\n${childrenJsx}\n${pad}</${tag}>`
        : `<${tag} ${classAttr}${datasetAttr}${motionAttr}${frameEventAttr} />`;
    } else {
      const tag = motionExpr ? "motion.div" : node.htmlTag || "div";
      const motionAttr = motionExpr ? ` ${motionExpr}` : "";
      const datasetAttr =
        node.componentType !== "button" ? buildDatasetAttrString(node.dataset) : "";
      const compBody = renderComponentInnerJsx(node, depth, ctx);
      innerJsx = `<${tag} ${classAttr}${datasetAttr}${motionAttr}>\n${pad}  ${compBody}\n${pad}</${tag}>`;
    }

    if (node.linkTo && node.linkTo.trim()) {
      ctx.nextImports.add('import Link from "next/link";');
      innerJsx = `<Link href={${JSON.stringify(node.linkTo.trim())}} className="contents">\n${pad}  ${innerJsx}\n${pad}</Link>`;
    }

    if (node.repeat?.enabled && node.repeat.arrayStateName?.trim() && needsController) {
      const arrVar = `ctrl.values.${toCamelCase(node.repeat.arrayStateName)}`;
      const alias = toCamelCase(node.repeat.itemAlias || "item");
      const rawKey = (node.repeat.keyField || "").trim();
      let keyExpr = `${alias}Idx`;
      if (rawKey && rawKey !== "$index" && rawKey !== `${alias}Idx`) {
        if (rawKey === "$item" || rawKey === alias) {
          keyExpr = `String(${alias} ?? ${alias}Idx)`;
        } else {
          const normalizedField = rawKey.startsWith(`${alias}.`)
            ? rawKey.slice(alias.length + 1)
            : rawKey;
          if (normalizedField) {
            ctx.needsReadFieldHelper = true;
            keyExpr = `String(readStudioField(${alias}, ${JSON.stringify(normalizedField)}) ?? ${alias}Idx)`;
          }
        }
      }
      innerJsx = `{(Array.isArray(${arrVar}) ? ${arrVar} : []).map((${alias}: unknown, ${alias}Idx: number) => (\n${pad}  <React.Fragment key={${keyExpr}}>\n${pad}    ${innerJsx}\n${pad}  </React.Fragment>\n${pad}))}`;
    }

    if (visExpr && needsController) {
      if (node.motionPreset?.animatePresence) {
        return `${pad}<AnimatePresence>\n${pad}  {ctrl.visibility.${safeId} && (\n${pad}    ${innerJsx}\n${pad}  )}\n${pad}</AnimatePresence>`;
      }
      return `${pad}{ctrl.visibility.${safeId} && (\n${pad}  ${innerJsx}\n${pad})}`;
    }
    return `${pad}${innerJsx}`;
  }

  const treeJsx = renderNodeJsx(rootFrame, 2);
  const framerImport = ctx.needsFramerMotion
    ? `import { ${ctx.needsAnimatePresence ? "motion, AnimatePresence" : "motion"} } from "framer-motion";\n`
    : "";

  const isClientComponent =
    needsController ||
    ctx.needsFramerMotion ||
    ctx.needsRouteParams ||
    ctx.needsSearchParams ||
    frames.some((f) => Boolean(f.eventBindings && Object.keys(f.eventBindings).length > 0)) ||
    allComponents.some((c) => INTERACTIVE_COMPONENT_TYPES.has(c.componentType));

  const shadcnImportLines = Array.from(ctx.shadcnImportMap.entries()).map(
    ([mod, syms]) => `import { ${Array.from(syms).sort().join(", ")} } from "${mod}";`,
  );
  const lucideImportLine =
    ctx.lucideImports.size > 0
      ? `import { ${Array.from(ctx.lucideImports).sort().join(", ")} } from "lucide-react";\n`
      : "";

  const nextNavImportLine =
    ctx.nextNavImports.size > 0
      ? `import { ${Array.from(ctx.nextNavImports).join(", ")} } from "next/navigation";\n`
      : "";

  const readFieldHelperCode = ctx.needsReadFieldHelper
    ? `\nfunction readStudioField(obj: unknown, path: string): unknown {\n  if (!path) return obj;\n  return path.replace(/\\[(\\d+)\\]/g, ".$1").split(".").filter(Boolean).reduce<unknown>((acc, key) => {\n    if (Array.isArray(acc)) {\n      const idx = Number(key);\n      return Number.isInteger(idx) ? acc[idx] : undefined;\n    }\n    if (acc && typeof acc === "object" && key in (acc as Record<string, unknown>)) {\n      return (acc as Record<string, unknown>)[key];\n    }\n    return undefined;\n  }, obj);\n}\n`
    : "";

  const reactImportLine =
    ctx.reactImports.size > 0
      ? `import React, { ${Array.from(ctx.reactImports).join(", ")} } from "react";`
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
    ctx.needsRouteParams ? "  const routeParams = useParams();" : "",
    ctx.needsSearchParams ? "  const routeSearchParams = useSearchParams();" : "",
  ]
    .filter(Boolean)
    .join("\n");

  const uiTsxCode = `${isClientComponent ? '"use client";\n\n' : ""}${reactImportLine}
import styles from "./${compName}.module.css";
${controllerImportLine}${nextNavImportLine}${Array.from(ctx.nextImports).join("\n")}${ctx.nextImports.size > 0 ? "\n" : ""}${shadcnImportLines.join("\n")}${shadcnImportLines.length > 0 ? "\n" : ""}${lucideImportLine}${Array.from(ctx.customImports).join("\n")}${ctx.customImports.size > 0 ? "\n" : ""}${framerImport}${readFieldHelperCode}
${propsInterface}

export function ${compName}(${propsDestructure}) {
${needsController ? `  const ctrl = ${controllerHookName}({ onTrigger });\n` : ""}${routeHooksBlock ? `${routeHooksBlock}\n` : ""}
  return (
${treeJsx}
  );
}

export default ${compName};
`;

  return {
    filename: `${outputDir}/${compName}.tsx`,
    language: "typescript",
    content: uiTsxCode,
  };
}
