import {
  CustomStudioComponent,
  STUDIO_DOM_EVENT_TO_REACT_PROP,
  StudioBindingSource,
  StudioComponentNode,
  StudioFrameNode,
  StudioNode,
  resolveNodeBinding,
} from "@workspace/canvas";
import { buildDatasetAttrString, toCamelCase, toPascalCase, toSafeCssIdent } from "./utils";
import { buildExtraPropsAttrString } from "../extraPropsHelper";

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
  submitNeedsDomEvent: boolean;
  datasetAttr: string;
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
  domEventKeys: Set<string>;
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
  domEventKeys: Set<string> = new Set(),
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
    domEventKeys,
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
  const clickNeedsDomEvent = ctx.domEventKeys.has(`${item.id}:click`);
  const submitNeedsDomEvent = ctx.domEventKeys.has(`${item.id}:submit`);
  const clickAttr =
    hasAction && ctx.needsController
      ? clickNeedsDomEvent
        ? ` onClick={(e) => void ctrl.actions.on_${safeId}_event(e)}`
        : ` onClick={() => void ctrl.actions.on_${safeId}()}`
      : "";
  const datasetAttr = buildDatasetAttrString(item.dataset);

  const extraProps = item.propMappings?.extraProps || {};
  const studioHandledKeys = new Set(["label", "variant", "size", "buttonSize", "disabled", "loading", "icon", "iconPosition", "className"]);
  const extraAttrs = buildExtraPropsAttrString(extraProps, studioHandledKeys, "ctrl.values.");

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
    submitNeedsDomEvent,
    datasetAttr,
    extraAttrs,
  };
}

const ENTER_SUBMIT_COMPONENT_TYPES = new Set([
  "input",
  "input-group-input",
  "textarea",
  "input-group-textarea",
]);

export function buildStudioDomEventAttrEntries(
  node: StudioComponentNode | StudioFrameNode,
  safeId: string,
  needsController: boolean,
  domEventKeys: Set<string>,
  skipEvents: Set<string> = new Set(),
): Array<{ propName: string; attrText: string }> {
  if (!needsController) return [];
  const entries: Array<{ propName: string; attrText: string }> = [];
  const seenProps = new Set<string>();
  const isEnterInput =
    node.nodeType === "component" && ENTER_SUBMIT_COMPONENT_TYPES.has(node.componentType);

  const pushEvent = (evName: string, usePrimaryAlias: boolean) => {
    if (skipEvents.has(evName)) return;
    const evSafe = toSafeCssIdent(evName);
    const needsDom = domEventKeys.has(`${node.id}:${evName}`);
    const actionKey = usePrimaryAlias ? `on_${safeId}` : `on_${safeId}_${evSafe}`;
    const handlerCall = needsDom
      ? `ctrl.actions.${actionKey}_event(e)`
      : `ctrl.actions.${actionKey}()`;

    if (evName === "submit" && isEnterInput && !node.eventBindings?.keydown) {
      if (seenProps.has("onKeyDown")) return;
      seenProps.add("onKeyDown");
      entries.push({
        propName: "onKeyDown",
        attrText: `onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent?.isComposing) { e.preventDefault(); void ${handlerCall}; } }}`,
      });
      return;
    }

    const reactProp = STUDIO_DOM_EVENT_TO_REACT_PROP[evName];
    if (!reactProp || seenProps.has(reactProp)) return;
    seenProps.add(reactProp);

    if (evName === "submit") {
      entries.push({
        propName: reactProp,
        attrText: `${reactProp}={(e) => { e.preventDefault(); void ${handlerCall}; }}`,
      });
    } else {
      entries.push({
        propName: reactProp,
        attrText: needsDom
          ? `${reactProp}={(e) => void ${handlerCall}}`
          : `${reactProp}={() => void ${handlerCall}}`,
      });
    }
  };

  if (node.eventBindings) {
    for (const evName of Object.keys(node.eventBindings)) {
      pushEvent(evName, false);
    }
  }
  if (
    node.nodeType === "component" &&
    (node.actionId || node.actionName) &&
    node.triggerEvent &&
    !node.eventBindings?.[node.triggerEvent]
  ) {
    pushEvent(node.triggerEvent, true);
  }
  return entries;
}
