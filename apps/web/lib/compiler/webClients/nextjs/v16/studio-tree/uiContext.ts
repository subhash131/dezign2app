import {
  CustomStudioComponent,
  StudioBindingSource,
  StudioComponentNode,
  StudioNode,
  resolveNodeBinding,
} from "@workspace/canvas";
import { toCamelCase, toPascalCase, toSafeCssIdent } from "./utils";

export type OverlayKind = "dialog" | "alert-dialog" | "sheet" | "drawer" | "popover";

export interface ResolvedBindingExpr {
  isStatic: boolean;
  staticValue?: string | number | boolean | string[];
  expr?: string;
  setter?: string;
}

export interface ComponentSharedAttrs {
  safeId: string;
  labelText: string;
  labelJsx: string;
  valExpr: string;
  setterVar: string;
  disabledAttr: string;
  readOnlyAttr: string;
  hasAction: boolean;
  clickAttr: string;
  extraAttrs: string;
}

export interface StudioJsxContext {
  needsController: boolean;
  customComponents: CustomStudioComponent[];
  shadcnImportMap: Map<string, Set<string>>;
  nextImports: Set<string>;
  nextNavImports: Set<string>;
  reactImports: Set<string>;
  customImports: Set<string>;
  lucideImports: Set<string>;
  needsFramerMotion: boolean;
  needsAnimatePresence: boolean;
  needsReadFieldHelper: boolean;
  needsRouteParams: boolean;
  needsSearchParams: boolean;
  activeOverlayKind: OverlayKind | null;
  controlledOverlayIds: Set<string>;
  renderNodeJsx: (node: StudioNode, depth: number) => string;
  addShadcnImport: (modulePath: string, symbols: string[]) => void;
  resolveBindingExpr: (item: StudioComponentNode, propKey: string) => ResolvedBindingExpr;
  renderTextSlotContent: (
    item: StudioComponentNode,
    propKey: string,
    fallback: string,
  ) => string;
  renderStringPropAttr: (
    item: StudioComponentNode,
    propKey: string,
    attrName: string,
    fallback: string,
  ) => string;
  resolveOptionalLucideIconSym: (
    item: StudioComponentNode,
    fallback?: string,
  ) => string | undefined;
  renderSlotChildrenJsx: (
    item: StudioComponentNode,
    slotKey: string,
    depth: number,
  ) => string;
  renderOverlaySlotWithKind: (
    item: StudioComponentNode,
    kind: OverlayKind,
    depth: number,
  ) => string;
}

export function createStudioJsxContext(
  needsController: boolean,
  customComponents: CustomStudioComponent[],
  renderNodeJsx: (node: StudioNode, depth: number) => string,
  controlledOverlayIds: Set<string> = new Set(),
): StudioJsxContext {
  const shadcnImportMap = new Map<string, Set<string>>();
  const nextImports = new Set<string>();
  const nextNavImports = new Set<string>();
  const reactImports = new Set<string>();
  const customImports = new Set<string>();
  const lucideImports = new Set<string>();

  const ctx: StudioJsxContext = {
    needsController,
    customComponents,
    shadcnImportMap,
    nextImports,
    nextNavImports,
    reactImports,
    customImports,
    lucideImports,
    needsFramerMotion: false,
    needsAnimatePresence: false,
    needsReadFieldHelper: false,
    needsRouteParams: false,
    needsSearchParams: false,
    activeOverlayKind: null,
    controlledOverlayIds,
    renderNodeJsx,
    addShadcnImport(modulePath, symbols) {
      const existing = shadcnImportMap.get(modulePath) || new Set<string>();
      symbols.forEach((s) => existing.add(s));
      shadcnImportMap.set(modulePath, existing);
    },
    resolveBindingExpr(item, propKey) {
      const b: StudioBindingSource | undefined = resolveNodeBinding(item, propKey);
      if (!b) return { isStatic: true, staticValue: undefined };
      if (b.kind === "static") {
        return { isStatic: true, staticValue: b.value };
      }
      if (b.kind === "state") {
        if (!b.stateName) return { isStatic: true, staticValue: undefined };
        const base = `ctrl.values.${toCamelCase(b.stateName)}`;
        const expr = b.fieldPath
          ? ((ctx.needsReadFieldHelper = true),
            `readStudioField(${base}, ${JSON.stringify(b.fieldPath)})`)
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
          ctx.needsReadFieldHelper = true;
          return {
            isStatic: false,
            expr: `readStudioField(${alias}, ${JSON.stringify(b.fieldPath)})`,
          };
        }
        return { isStatic: false, expr: alias };
      }
      if (b.kind === "route") {
        if (b.source === "query") {
          ctx.needsSearchParams = true;
          nextNavImports.add("useSearchParams");
          return {
            isStatic: false,
            expr: `routeSearchParams?.get(${JSON.stringify(b.key)})`,
          };
        }
        ctx.needsRouteParams = true;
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
    },
    renderTextSlotContent(item, propKey, fallback) {
      const resolved = ctx.resolveBindingExpr(item, propKey);
      if (resolved.isStatic) {
        return resolved.staticValue !== undefined
          ? String(resolved.staticValue)
          : fallback;
      }
      return `{String(${resolved.expr} ?? ${JSON.stringify(fallback)})}`;
    },
    renderStringPropAttr(item, propKey, attrName, fallback) {
      const resolved = ctx.resolveBindingExpr(item, propKey);
      if (resolved.isStatic) {
        const val =
          resolved.staticValue !== undefined ? String(resolved.staticValue) : fallback;
        return ` ${attrName}={${JSON.stringify(val)}}`;
      }
      return ` ${attrName}={String(${resolved.expr} ?? ${JSON.stringify(fallback)})}`;
    },
    resolveOptionalLucideIconSym(item, fallback) {
      const iconRes = ctx.resolveBindingExpr(item, "icon");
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
    },
    renderSlotChildrenJsx(item, slotKey, depth) {
      const slotFrame = item.slots?.[slotKey];
      if (!slotFrame) return "";
      return ctx.renderNodeJsx(slotFrame, depth);
    },
    renderOverlaySlotWithKind(item, kind, depth) {
      const prev = ctx.activeOverlayKind;
      ctx.activeOverlayKind = kind;
      try {
        return ctx.renderSlotChildrenJsx(item, "overlay", depth);
      } finally {
        ctx.activeOverlayKind = prev;
      }
    },
  };

  return ctx;
}

export function buildComponentSharedAttrs(
  item: StudioComponentNode,
  ctx: StudioJsxContext,
): ComponentSharedAttrs {
  const safeId = toSafeCssIdent(item.id);
  const labelText = item.label || item.name || item.componentType;
  const labelJsx = ctx.renderTextSlotContent(item, "label", labelText);

  const valResolved = ctx.resolveBindingExpr(item, "value");
  const valExpr = valResolved.expr || "";
  const setterVar = valResolved.setter || "";

  const disabledResolved = ctx.resolveBindingExpr(item, "disabled");
  const disabledAttr =
    !disabledResolved.isStatic && disabledResolved.expr
      ? ` disabled={Boolean(${disabledResolved.expr})}`
      : disabledResolved.staticValue === true
        ? " disabled"
        : "";

  const readOnlyResolved = ctx.resolveBindingExpr(item, "readOnly");
  const readOnlyAttr =
    !readOnlyResolved.isStatic && readOnlyResolved.expr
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
    hasAction && ctx.needsController
      ? ` onClick={() => void ctrl.actions.on_${safeId}()}`
      : "";

  const extraProps = item.propMappings?.extraProps || {};
  const studioHandledKeys = new Set(["label", "variant", "size", "buttonSize", "disabled", "loading", "icon", "iconPosition", "className"]);
  const extraAttrParts: string[] = [];
  for (const [key, ep] of Object.entries(extraProps)) {
    if (studioHandledKeys.has(key)) continue;
    if (!/^[A-Za-z_:$][A-Za-z0-9_.:-]*$/.test(key)) continue;
    if (ep.mode === "store_var" && ep.value) {
      const base = `ctrl.values.${toCamelCase(ep.value.replace(/^!/, ""))}`;
      const isInv = Boolean(ep.inverted || ep.value.trim().startsWith("!"));
      const expr =
        ep.valueType === "boolean"
          ? (isInv ? `!${base}` : `Boolean(${base})`)
          : base;
      extraAttrParts.push(` ${key}={${expr}}`);
    } else if (ep.mode === "expression" && ep.value.trim()) {
      extraAttrParts.push(` ${key}={${ep.value.trim()}}`);
    } else if (ep.mode === "inline") {
      if (ep.value.includes("${")) {
        const tpl = ep.value.replace(
          /\$\{([^}]+)\}/g,
          (_m, v) => "${ctrl.values." + toCamelCase(String(v).trim()) + "}",
        );
        extraAttrParts.push(` ${key}={\`${tpl}\`}`);
      } else if (ep.valueType === "boolean") {
        extraAttrParts.push(ep.value === "false" ? ` ${key}={false}` : ` ${key}`);
      } else if (ep.valueType === "number" && ep.value.trim() !== "" && Number.isFinite(Number(ep.value))) {
        extraAttrParts.push(` ${key}={${Number(ep.value)}}`);
      } else if (ep.valueType === "json") {
        extraAttrParts.push(` ${key}={${ep.value.trim() || "{}"}}`);
      } else {
        extraAttrParts.push(` ${key}=${JSON.stringify(ep.value ?? "")}`);
      }
    }
  }
  const extraAttrs = extraAttrParts.join("");

  return {
    safeId,
    labelText,
    labelJsx,
    valExpr,
    setterVar,
    disabledAttr,
    readOnlyAttr,
    hasAction,
    clickAttr,
    extraAttrs,
  };
}
