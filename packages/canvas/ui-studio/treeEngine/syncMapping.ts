import type {
  ComponentElementBinding,
  PageSection,
  SectionComponentBinding,
  VisibilityRule,
} from "../../types/simulation";
import type {
  StudioBindingSource,
  StudioComponentNode,
  StudioEventBinding,
  StudioFrameNode,
  StudioNode,
} from "../../types/studio";
import { convertSectionBindingToStudioNode } from "./migration";
import {
  deleteStudioNode,
  findStudioNodeById,
  insertStudioNode,
  updateStudioNodeById,
} from "./treeOps";

export interface EvaluateVisibilityOptions {
  /**
   * When true (default for Studio canvas editing), if `previewValues` has no entry
   * for the referenced variable, the element stays visible so designers can still
   * see and select conditionally-rendered nodes on the artboard.
   */
  defaultWhenUnset?: boolean;
}

/**
 * Evaluates a `VisibilityRule` against a preview/mock state dictionary.
 * Used both by Studio preview mode and unit tests.
 */
export function evaluateVisibilityRule(
  rule: VisibilityRule | undefined,
  previewValues?: Record<string, unknown>,
  options?: EvaluateVisibilityOptions,
): boolean {
  if (!rule || rule.mode === "always") return true;
  const defaultWhenUnset = options?.defaultWhenUnset ?? true;

  if (rule.mode === "expression") {
    const expr = (rule.expression || "").trim();
    if (!expr) return true;
    if (!previewValues) return defaultWhenUnset;

    // Safe evaluation of simple identifiers, negations, and equality comparisons
    const negMatch = expr.match(/^!\s*([A-Za-z_$][A-Za-z0-9_$]*)$/);
    if (negMatch?.[1]) {
      const key = negMatch[1];
      if (!(key in previewValues)) return defaultWhenUnset;
      return !Boolean(previewValues[key]);
    }
    const eqMatch = expr.match(
      /^([A-Za-z_$][A-Za-z0-9_$]*)\s*(===?|!==?)\s*(?:"([^"]*)"|'([^']*)'|(\d+(?:\.\d+)?|true|false|null))$/,
    );
    if (eqMatch?.[1] && eqMatch[2]) {
      const key = eqMatch[1];
      if (!(key in previewValues)) return defaultWhenUnset;
      const op = eqMatch[2];
      const rhs = eqMatch[3] ?? eqMatch[4] ?? eqMatch[5] ?? "";
      const lhsStr = String(previewValues[key] ?? "");
      return op.startsWith("!") ? lhsStr !== rhs : lhsStr === rhs;
    }
    if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(expr)) {
      if (!(expr in previewValues)) return defaultWhenUnset;
      return Boolean(previewValues[expr]);
    }
    return defaultWhenUnset;
  }

  const stateKey = (rule.stateName || "").trim();
  if (!stateKey) return true;
  if (!previewValues || !(stateKey in previewValues)) {
    return defaultWhenUnset;
  }

  const val = previewValues[stateKey];
  switch (rule.mode) {
    case "state_truthy":
      return Boolean(val);
    case "state_falsy":
      return !Boolean(val);
    case "equals":
      return String(val ?? "") === String(rule.compareValue ?? "");
    case "not_equals":
      return String(val ?? "") !== String(rule.compareValue ?? "");
    default:
      return true;
  }
}

/**
 * Formats a compact human-readable badge string for a `VisibilityRule`
 * (e.g. `if: isAdmin` or `if: role == "admin"`).
 */
export function formatVisibilityRuleBadge(rule?: VisibilityRule): string | null {
  if (!rule || rule.mode === "always") return null;
  switch (rule.mode) {
    case "state_truthy":
      return rule.stateName ? `if: ${rule.stateName}` : null;
    case "state_falsy":
      return rule.stateName ? `if: !${rule.stateName}` : null;
    case "equals":
      return rule.stateName ? `if: ${rule.stateName} == ${rule.compareValue ?? ""}` : null;
    case "not_equals":
      return rule.stateName ? `if: ${rule.stateName} != ${rule.compareValue ?? ""}` : null;
    case "expression":
      return rule.expression?.trim() ? `if: ${rule.expression.trim()}` : null;
    default:
      return null;
  }
}

function resolvePrimaryValueBinding(
  node: StudioComponentNode,
): { stateName?: string; stateId?: string; sourceType?: "store" | "local"; storeName?: string } {
  const b = node.bindings;
  const candidate: StudioBindingSource | undefined =
    b?.value ?? b?.checked ?? b?.rows ?? b?.messages ?? b?.pressed ?? b?.open;

  if (candidate?.kind === "state" && candidate.stateName) {
    return {
      stateName: candidate.stateName,
      stateId: node.valueStateId,
      sourceType: candidate.storeName ? "store" : candidate.sourceType || node.valueSourceType || "local",
      storeName: candidate.storeName,
    };
  }
  if (candidate && candidate.kind !== "state") {
    return {};
  }
  if (node.valueStateName) {
    return {
      stateName: node.valueStateName,
      stateId: node.valueStateId,
      sourceType: node.valueStoreName ? "store" : node.valueSourceType || "local",
      storeName: node.valueStoreName,
    };
  }
  return {};
}

function resolveGuardStateBinding(
  node: StudioComponentNode,
  key: "disabled" | "loading",
): { stateName?: string; storeName?: string } {
  const b = node.bindings?.[key];
  if (b?.kind === "state" && b.stateName) {
    return { stateName: b.stateName, storeName: b.storeName };
  }
  if (b && b.kind !== "state") return {};
  if (key === "disabled" && node.disabledStateName) {
    return { stateName: node.disabledStateName, storeName: node.disabledStoreName };
  }
  if (key === "loading" && node.loadingStateName) {
    return { stateName: node.loadingStateName, storeName: node.loadingStoreName };
  }
  return {};
}

function resolvePrimaryEventBinding(
  node: StudioComponentNode,
): { triggerEvent?: string; actionId?: string; actionName?: string } {
  const evMap = node.eventBindings;
  if (evMap) {
    const preferred =
      evMap.click ||
      evMap.submit ||
      evMap.change ||
      evMap.select ||
      Object.values(evMap).find((e) => e.targetKind === "action");
    if (preferred?.targetKind === "action" && (preferred.actionId || preferred.actionName)) {
      return {
        triggerEvent: preferred.event,
        actionId: preferred.actionId,
        actionName: preferred.actionName,
      };
    }
    if (preferred && preferred.targetKind !== "action") {
      return {
        triggerEvent: preferred.event,
        actionId: undefined,
        actionName: undefined,
      };
    }
  }
  if (node.actionId || node.actionName) {
    return {
      triggerEvent: node.triggerEvent || "click",
      actionId: node.actionId,
      actionName: node.actionName,
    };
  }
  return {};
}

function collectSlotElements(node: StudioComponentNode): ComponentElementBinding[] | undefined {
  if (!node.slots) return undefined;
  const collected: ComponentElementBinding[] = [];

  const visitSlotNode = (n: StudioNode) => {
    if (n.nodeType === "frame") {
      n.children.forEach(visitSlotNode);
      return;
    }
    if (n.nodeType !== "component") return;
    const val = resolvePrimaryValueBinding(n);
    const dis = resolveGuardStateBinding(n, "disabled");
    const load = resolveGuardStateBinding(n, "loading");
    const ev = resolvePrimaryEventBinding(n);
    const staticLabel =
      n.bindings?.label?.kind === "static"
        ? String(n.bindings.label.value ?? "")
        : n.label;
    const staticPlaceholder =
      n.bindings?.placeholder?.kind === "static"
        ? String(n.bindings.placeholder.value ?? "")
        : n.placeholder ?? n.propMappings?.placeholder;

    const labelBindingPatch = (() => {
      const lb = n.bindings?.label;
      if (!lb) return undefined;
      if (lb.kind === "state") {
        return {
          labelBinding: lb.stateName,
          labelMode: "store_var" as const,
          ...(lb.storeName ? { labelStoreName: lb.storeName } : {}),
        };
      }
      if (lb.kind === "expression") {
        return {
          labelBinding: lb.expr,
          labelMode: "expression" as const,
        };
      }
      if (lb.kind === "static" && (n.propMappings?.labelBinding !== undefined || String(lb.value ?? "") !== n.name)) {
        return {
          labelBinding: String(lb.value ?? ""),
          labelMode: "inline" as const,
        };
      }
      return undefined;
    })();
    const elPropMappings =
      labelBindingPatch || n.propMappings
        ? { ...(n.propMappings || {}), ...(labelBindingPatch || {}) }
        : undefined;

    collected.push({
      id: n.id,
      name: n.name,
      elementType: n.componentType,
      ...(staticLabel ? { label: staticLabel } : {}),
      ...(staticPlaceholder ? { placeholder: staticPlaceholder } : {}),
      ...(n.variant ? { variant: n.variant } : {}),
      ...(val.stateName ? { valueStateName: val.stateName } : {}),
      ...(val.stateId ? { valueStateId: val.stateId } : {}),
      ...(val.sourceType ? { valueSourceType: val.sourceType } : {}),
      ...(val.storeName ? { valueStoreName: val.storeName } : {}),
      ...(dis.stateName ? { disabledStateName: dis.stateName } : {}),
      ...(dis.storeName ? { disabledStoreName: dis.storeName } : {}),
      ...(load.stateName ? { loadingStateName: load.stateName } : {}),
      ...(load.storeName ? { loadingStoreName: load.storeName } : {}),
      ...(ev.triggerEvent ? { triggerEvent: ev.triggerEvent } : {}),
      ...(ev.actionId ? { actionId: ev.actionId } : {}),
      ...(ev.actionName ? { actionName: ev.actionName } : {}),
      ...(elPropMappings ? { propMappings: elPropMappings } : {}),
      ...(n.visibilityRule ? { visibilityRule: n.visibilityRule } : {}),
      ...(n.motionPreset ? { motionPreset: n.motionPreset } : {}),
      ...(n.locked !== undefined ? { locked: n.locked } : {}),
      ...(n.stackTier ? { stackTier: n.stackTier } : {}),
      ...(n.zOrder !== undefined ? { zOrder: n.zOrder } : {}),
      ...(n.customComponentId ? { customComponentId: n.customComponentId } : {}),
    });
    if (n.slots) {
      Object.values(n.slots).forEach(visitSlotNode);
    }
  };

  Object.values(node.slots).forEach(visitSlotNode);
  return collected.length > 0 ? collected : undefined;
}

function projectComponentNodeToBinding(
  node: StudioComponentNode,
  prevBinding?: SectionComponentBinding,
): SectionComponentBinding {
  const val = resolvePrimaryValueBinding(node);
  const dis = resolveGuardStateBinding(node, "disabled");
  const load = resolveGuardStateBinding(node, "loading");
  const ev = resolvePrimaryEventBinding(node);

  const staticLabel =
    node.bindings?.label?.kind === "static"
      ? String(node.bindings.label.value ?? "")
      : node.label || node.name;
  const staticPlaceholder =
    node.bindings?.placeholder?.kind === "static"
      ? String(node.bindings.placeholder.value ?? "")
      : node.placeholder ?? node.propMappings?.placeholder;

  const labelBindingPatch = (() => {
    const lb = node.bindings?.label;
    if (!lb) return undefined;
    if (lb.kind === "state") {
      return {
        labelBinding: lb.stateName,
        labelMode: "store_var" as const,
        ...(lb.storeName ? { labelStoreName: lb.storeName } : {}),
      };
    }
    if (lb.kind === "expression") {
      return {
        labelBinding: lb.expr,
        labelMode: "expression" as const,
      };
    }
    if (
      lb.kind === "static" &&
      (prevBinding?.propMappings?.labelBinding !== undefined ||
        node.propMappings?.labelBinding !== undefined)
    ) {
      return {
        labelBinding: String(lb.value ?? ""),
        labelMode: "inline" as const,
      };
    }
    return undefined;
  })();

  const nextPropMappings =
    staticPlaceholder !== undefined || labelBindingPatch !== undefined || node.propMappings
      ? {
          ...(node.propMappings || {}),
          ...(staticPlaceholder !== undefined ? { placeholder: staticPlaceholder } : {}),
          ...(labelBindingPatch || {}),
        }
      : undefined;

  const slotElements = collectSlotElements(node);

  return {
    id: node.id,
    name: node.name || staticLabel || node.componentType,
    componentType: node.componentType,
    ...(staticLabel ? { label: staticLabel } : {}),
    ...(node.variant ? { variant: node.variant } : {}),
    ...(slotElements ? { elements: slotElements } : {}),
    ...(val.stateName ? { valueStateName: val.stateName } : {}),
    ...(val.stateId ? { valueStateId: val.stateId } : {}),
    ...(val.sourceType ? { valueSourceType: val.sourceType } : {}),
    ...(val.storeName ? { valueStoreName: val.storeName } : {}),
    ...(dis.stateName ? { disabledStateName: dis.stateName } : {}),
    ...(dis.storeName ? { disabledStoreName: dis.storeName } : {}),
    ...(load.stateName ? { loadingStateName: load.stateName } : {}),
    ...(load.storeName ? { loadingStoreName: load.storeName } : {}),
    ...(ev.triggerEvent ? { triggerEvent: ev.triggerEvent } : {}),
    ...(ev.actionId ? { actionId: ev.actionId } : {}),
    ...(ev.actionName ? { actionName: ev.actionName } : {}),
    ...(node.description ? { description: node.description } : {}),
    ...(nextPropMappings ? { propMappings: nextPropMappings } : {}),
    ...(prevBinding?.grid ? { grid: prevBinding.grid } : {}),
    ...(node.style ? { style: node.style } : {}),
    ...(node.stackTier ? { stackTier: node.stackTier } : {}),
    ...(node.zOrder !== undefined ? { zOrder: node.zOrder } : {}),
    ...(node.interactionKind ? { interactionKind: node.interactionKind } : {}),
    ...(node.visibilityRule ? { visibilityRule: node.visibilityRule } : {}),
    ...(node.motionPreset ? { motionPreset: node.motionPreset } : {}),
    ...(node.overlayConfig ? { overlayConfig: node.overlayConfig } : {}),
    ...(node.expandableConfig ? { expandableConfig: node.expandableConfig } : {}),
    ...(node.locked !== undefined ? { locked: node.locked } : {}),
    ...(node.customComponentId ? { customComponentId: node.customComponentId } : {}),
  };
}

/**
 * Projects a Studio tree (`studioRoot`) back onto `PageSection.componentBindings[]`
 * so `WebPageNode` on the canvas acts as a live, simplified summary of Studio.
 * Preserves all section state, hooks, actions, and config metadata.
 */
export function projectStudioTreeToSectionBindings(
  studioRoot: StudioFrameNode,
  existingSections: readonly PageSection[],
  options?: { isLayout?: boolean },
): PageSection[] {
  const isLayout = Boolean(options?.isLayout);
  const existingBindingsById = new Map<string, SectionComponentBinding>();
  for (const sec of existingSections) {
    for (const cb of sec.componentBindings || []) {
      existingBindingsById.set(cb.id, cb);
    }
  }

  const defaultSectionId = isLayout
    ? (
        existingSections.find((s) => !s.name?.toLowerCase().includes("children")) ||
        existingSections[0]
      )?.id
    : existingSections[0]?.id;

  const grouped = new Map<string, SectionComponentBinding[]>();
  const ensureBucket = (secId: string) => {
    let list = grouped.get(secId);
    if (!list) {
      list = [];
      grouped.set(secId, list);
    }
    return list;
  };

  for (const sec of existingSections) {
    ensureBucket(sec.id);
  }

  const unassignedBucket: SectionComponentBinding[] = [];

  const visitFrame = (frame: StudioFrameNode, currentSectionId?: string) => {
    const activeSectionId = frame.sectionId || currentSectionId;
    for (const child of frame.children) {
      if (child.nodeType === "children-slot") continue;
      if (child.nodeType === "frame") {
        visitFrame(child, activeSectionId);
        continue;
      }
      const projected = projectComponentNodeToBinding(
        child,
        existingBindingsById.get(child.id),
      );
      if (activeSectionId && grouped.has(activeSectionId)) {
        grouped.get(activeSectionId)!.push(projected);
      } else if (defaultSectionId && grouped.has(defaultSectionId)) {
        grouped.get(defaultSectionId)!.push(projected);
      } else {
        unassignedBucket.push(projected);
      }
    }
  };

  visitFrame(studioRoot, studioRoot.sectionId);

  if (existingSections.length === 0) {
    if (unassignedBucket.length === 0) return [];
    return [
      {
        id: "sec-main",
        name: "Main",
        renderMode: studioRoot.renderMode || "client",
        loadStrategy: "eager",
        actions: [],
        componentBindings: unassignedBucket,
      },
    ];
  }

  return existingSections.map((sec, idx) => {
    const baseList = grouped.get(sec.id) || [];
    const merged = idx === 0 && unassignedBucket.length > 0
      ? [...baseList, ...unassignedBucket]
      : baseList;
    return {
      ...sec,
      componentBindings: merged,
    };
  });
}

export interface ReconcileSectionsOptions {
  isLayout?: boolean;
  deletedBindingIds?: ReadonlySet<string>;
  /**
   * When true, any component present in `studioRoot` that is NOT in `sections`
   * will be removed (used when `sections` is explicitly authoritative after a graph delete).
   */
  pruneRemovedBindings?: boolean;
}

function findSectionFrameId(root: StudioFrameNode, sectionId: string): string | null {
  if (root.sectionId === sectionId) return root.id;
  for (const child of root.children) {
    if (child.nodeType === "frame") {
      const found = findSectionFrameId(child, sectionId);
      if (found) return found;
    }
  }
  return null;
}

function collectValidRefsFromSections(sections: readonly PageSection[]) {
  const validActionIds = new Set<string>();
  const validStateNames = new Set<string>();

  for (const sec of sections) {
    for (const act of sec.actions || []) {
      if (act.id) validActionIds.add(act.id);
    }
    for (const st of sec.states || []) {
      if (st.name) validStateNames.add(st.name);
    }
    for (const st of sec.stateObjects || []) {
      if (st.name) validStateNames.add(st.name);
    }
    for (const lh of sec.localHooks || []) {
      if (lh.name) validStateNames.add(lh.name);
    }
    for (const hr of sec.hookRefs || []) {
      if (hr.hookName) validStateNames.add(hr.hookName);
    }
  }

  return { validActionIds, validStateNames };
}

function patchStudioNodeFromBinding(
  existing: StudioComponentNode,
  b: SectionComponentBinding,
): StudioComponentNode {
  const nextBindings = { ...(existing.bindings || {}) };
  const pm = b.propMappings;
  if (pm?.labelBinding) {
    if (pm.labelMode === "store_var") {
      nextBindings.label = {
        kind: "state",
        stateName: pm.labelBinding,
        ...(pm.labelStoreName ? { storeName: pm.labelStoreName } : {}),
        sourceType: pm.labelStoreName ? "store" : "local",
      };
    } else if (pm.labelMode === "expression") {
      nextBindings.label = { kind: "expression", expr: pm.labelBinding };
    } else {
      nextBindings.label = { kind: "static", value: pm.labelBinding };
    }
  } else if (b.label) {
    nextBindings.label = { kind: "static", value: b.label };
  }
  if (b.valueStateName) {
    const valKey =
      b.componentType === "switch" || b.componentType === "checkbox"
        ? "checked"
        : b.componentType === "table"
          ? "rows"
          : b.componentType === "chat"
            ? "messages"
            : "value";
    nextBindings[valKey] = {
      kind: "state",
      stateName: b.valueStateName,
      ...(b.valueStoreName ? { storeName: b.valueStoreName } : {}),
      sourceType: b.valueStoreName ? "store" : b.valueSourceType || "local",
    };
  }
  if (b.disabledStateName) {
    nextBindings.disabled = {
      kind: "state",
      stateName: b.disabledStateName,
      ...(b.disabledStoreName ? { storeName: b.disabledStoreName } : {}),
      sourceType: b.disabledStoreName ? "store" : "local",
    };
  } else if (pm?.extraProps?.disabled) {
    const epDis = pm.extraProps.disabled;
    if (epDis.mode === "expression" && epDis.value) {
      nextBindings.disabled = { kind: "expression", expr: epDis.value };
    } else if (epDis.mode === "inline") {
      nextBindings.disabled = { kind: "static", value: epDis.value !== "false" };
    }
  } else if (pm?.disabled !== undefined) {
    nextBindings.disabled = { kind: "static", value: pm.disabled };
  } else {
    delete nextBindings.disabled;
  }

  if (b.loadingStateName) {
    nextBindings.loading = {
      kind: "state",
      stateName: b.loadingStateName,
      ...(b.loadingStoreName ? { storeName: b.loadingStoreName } : {}),
      sourceType: b.loadingStoreName ? "store" : "local",
    };
  } else if (pm?.extraProps?.loading) {
    const epLoad = pm.extraProps.loading;
    if (epLoad.mode === "expression" && epLoad.value) {
      nextBindings.loading = { kind: "expression", expr: epLoad.value };
    } else if (epLoad.mode === "inline") {
      nextBindings.loading = { kind: "static", value: epLoad.value !== "false" };
    }
  } else {
    delete nextBindings.loading;
  }

  const nextEventBindings: Record<string, StudioEventBinding> = {
    ...(existing.eventBindings || {}),
  };
  if (b.actionId || b.actionName) {
    const ev = b.triggerEvent || existing.triggerEvent || "click";
    nextEventBindings[ev] = {
      event: ev,
      targetKind: "action",
      ...(b.actionId ? { actionId: b.actionId } : {}),
      ...(b.actionName ? { actionName: b.actionName } : {}),
    };
  }

  return {
    ...existing,
    name: b.name || existing.name,
    label: b.label || b.name || existing.label,
    variant: b.variant ?? existing.variant,
    description: b.description ?? existing.description,
    valueStateName: b.valueStateName,
    valueStateId: b.valueStateId,
    valueSourceType: b.valueSourceType,
    valueStoreName: b.valueStoreName,
    disabledStateName: b.disabledStateName,
    disabledStoreName: b.disabledStoreName,
    loadingStateName: b.loadingStateName,
    loadingStoreName: b.loadingStoreName,
    triggerEvent: b.triggerEvent,
    actionId: b.actionId,
    actionName: b.actionName,
    ...(b.propMappings ? { propMappings: { ...(existing.propMappings || {}), ...b.propMappings } } : {}),
    ...(Object.keys(nextBindings).length > 0 ? { bindings: nextBindings } : {}),
    ...(Object.keys(nextEventBindings).length > 0 ? { eventBindings: nextEventBindings } : {}),
    ...(b.visibilityRule !== undefined ? { visibilityRule: b.visibilityRule } : {}),
  };
}

/**
 * Reconciles changes made on `WebPageNode` (sections added/renamed/deleted,
 * component bindings added/updated/deleted, actions removed) into an existing
 * `StudioFrameNode` tree without wiping Studio-only layout, style, or slot edits.
 */
export function reconcileSectionsWithStudioTree(
  studioRoot: StudioFrameNode,
  sections: readonly PageSection[],
  options?: ReconcileSectionsOptions,
): StudioFrameNode {
  const isLayout = Boolean(options?.isLayout);
  let nextRoot = studioRoot;

  // 1. Delete explicitly removed binding IDs
  if (options?.deletedBindingIds && options.deletedBindingIds.size > 0) {
    for (const delId of options.deletedBindingIds) {
      nextRoot = deleteStudioNode(nextRoot, delId, { protectChildrenSlot: isLayout });
    }
  }

  // 2. For regular pages, reconcile section frames (`sectionId`)
  if (!isLayout) {
    const activeSectionIds = new Set(sections.map((s) => s.id));
    const existingSectionFrames: StudioFrameNode[] = [];
    const collectSectionFrames = (f: StudioFrameNode) => {
      if (f.sectionId) existingSectionFrames.push(f);
      for (const c of f.children) {
        if (c.nodeType === "frame") collectSectionFrames(c);
      }
    };
    collectSectionFrames(nextRoot);

    // Update renamed/re-rendered section frames & handle deleted sections safely
    for (const secFrame of existingSectionFrames) {
      const matchedSec = sections.find((s) => s.id === secFrame.sectionId);
      if (matchedSec) {
        if (
          (matchedSec.name && secFrame.name !== matchedSec.name) ||
          (matchedSec.renderMode && secFrame.renderMode !== matchedSec.renderMode)
        ) {
          nextRoot = updateStudioNodeById(nextRoot, secFrame.id, (n) =>
            n.nodeType === "frame"
              ? {
                  ...n,
                  name: matchedSec.name || n.name,
                  label: matchedSec.name || n.label,
                  renderMode: matchedSec.renderMode || n.renderMode,
                }
              : n,
          );
        }
      } else if (!activeSectionIds.has(secFrame.sectionId!)) {
        // Section was deleted on WebPageNode: rescue any children into root before removing frame
        const rescuedChildren = secFrame.children;
        nextRoot = deleteStudioNode(nextRoot, secFrame.id, {
          allowDeleteSectionFrame: true,
        });
        for (const rescued of rescuedChildren) {
          nextRoot = insertStudioNode(nextRoot, nextRoot.id, rescued);
        }
      }
    }

    // Create frames for any newly added sections
    for (const sec of sections) {
      const existingFrameId = findSectionFrameId(nextRoot, sec.id);
      if (!existingFrameId) {
        const newFrame: StudioFrameNode = {
          id: `sec-frame-${sec.id}`,
          nodeType: "frame",
          name: sec.name || "Section",
          label: sec.name || "Section",
          sectionId: sec.id,
          renderMode: sec.renderMode || "client",
          htmlTag: "section",
          layout: {
            position: "relative",
            widthMode: "fill",
            heightMode: "hug",
          },
          frameLayout: {
            display: "stack-v",
            gap: sec.gridConfig?.gapPx ?? 16,
            wrap: false,
            padding: {
              top: sec.gridConfig?.paddingY ?? 20,
              right: sec.gridConfig?.paddingX ?? 20,
              bottom: sec.gridConfig?.paddingY ?? 20,
              left: sec.gridConfig?.paddingX ?? 20,
            },
            alignItems: "stretch",
            justifyContent: "start",
          },
          children: [],
        };
        nextRoot = insertStudioNode(nextRoot, nextRoot.id, newFrame);
      }
    }
  }

  // 3. Optionally prune bindings removed from WebPageNode
  if (options?.pruneRemovedBindings) {
    const allowedBindingIds = new Set<string>();
    for (const sec of sections) {
      for (const cb of sec.componentBindings || []) {
        allowedBindingIds.add(cb.id);
      }
    }
    const toRemove: string[] = [];
    const scanRemovable = (n: StudioNode) => {
      if (n.nodeType === "frame") {
        n.children.forEach(scanRemovable);
      } else if (n.nodeType === "component" && !allowedBindingIds.has(n.id)) {
        toRemove.push(n.id);
      }
    };
    scanRemovable(nextRoot);
    for (const id of toRemove) {
      nextRoot = deleteStudioNode(nextRoot, id, { protectChildrenSlot: isLayout });
    }
  }

  // 4. Upsert component bindings from WebPageNode sections into Studio tree
  const defaultLayoutTargetId =
    findStudioNodeById(nextRoot, "layout-main-content")?.id || nextRoot.id;

  for (const sec of sections) {
    const targetFrameId = isLayout
      ? defaultLayoutTargetId
      : findSectionFrameId(nextRoot, sec.id) || nextRoot.id;

    for (const binding of sec.componentBindings || []) {
      const existingNode = findStudioNodeById(nextRoot, binding.id);
      if (!existingNode) {
        const converted = convertSectionBindingToStudioNode(binding);
        nextRoot = insertStudioNode(nextRoot, targetFrameId, converted);
      } else if (existingNode.nodeType === "component") {
        nextRoot = updateStudioNodeById(nextRoot, binding.id, (cur) =>
          cur.nodeType === "component" ? patchStudioNodeFromBinding(cur, binding) : cur,
        );
      }
    }
  }

  // 5. Prune dangling action references if an action was deleted on WebPageNode
  const { validActionIds } = collectValidRefsFromSections(sections);
  const cleanDanglingActions = (node: StudioNode): StudioNode => {
    if (node.nodeType === "frame") {
      let changed = false;
      const nextChildren = node.children.map((c) => {
        const nextC = cleanDanglingActions(c);
        if (nextC !== c) changed = true;
        return nextC;
      });
      return changed ? { ...node, children: nextChildren } : node;
    }
    if (node.nodeType === "component") {
      let changed = false;
      let nextActionId = node.actionId;
      let nextActionName = node.actionName;
      if (nextActionId && !validActionIds.has(nextActionId)) {
        nextActionId = undefined;
        nextActionName = undefined;
        changed = true;
      }

      let nextEventBindings = node.eventBindings;
      if (node.eventBindings) {
        const filteredEvents: Record<string, StudioEventBinding> = {};
        let evChanged = false;
        for (const [k, ev] of Object.entries(node.eventBindings)) {
          if (ev.targetKind === "action" && ev.actionId && !validActionIds.has(ev.actionId)) {
            evChanged = true;
            continue;
          }
          filteredEvents[k] = ev;
        }
        if (evChanged) {
          changed = true;
          nextEventBindings = Object.keys(filteredEvents).length > 0 ? filteredEvents : undefined;
        }
      }

      let nextSlots = node.slots;
      if (node.slots) {
        let slotChanged = false;
        const mappedSlots: Record<string, StudioFrameNode> = {};
        for (const [k, sf] of Object.entries(node.slots)) {
          const nextSf = cleanDanglingActions(sf) as StudioFrameNode;
          if (nextSf !== sf) slotChanged = true;
          mappedSlots[k] = nextSf;
        }
        if (slotChanged) {
          changed = true;
          nextSlots = mappedSlots;
        }
      }

      if (!changed) return node;
      return {
        ...node,
        actionId: nextActionId,
        actionName: nextActionName,
        eventBindings: nextEventBindings,
        slots: nextSlots,
      };
    }
    return node;
  };

  const cleaned = cleanDanglingActions(nextRoot);
  return cleaned.nodeType === "frame" ? cleaned : nextRoot;
}

/**
 * Deterministic comparison of `componentBindings` across two `PageSection[]` arrays
 * to avoid redundant node updates or sync feedback loops.
 */
export function areSectionsComponentBindingsEqual(
  a: readonly PageSection[],
  b: readonly PageSection[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const sa = a[i]!;
    const sb = b[i]!;
    if (sa.id !== sb.id) return false;
    if (
      JSON.stringify(sa.componentBindings || []) !==
      JSON.stringify(sb.componentBindings || [])
    ) {
      return false;
    }
  }
  return true;
}
