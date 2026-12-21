import type {
  ComponentElementBinding,
  PageSection,
  SectionComponentBinding,
} from "../../types/simulation";
import type {
  StudioBindingSource,
  StudioChildrenSlotNode,
  StudioComponentNode,
  StudioEventBinding,
  StudioFrameDisplay,
  StudioFrameNode,
  StudioNode,
} from "../../types/studio";
import { getDefaultBoxForComponentType } from "./layout";
import {
  buildDefaultSidebarHeaderRow,
  createDefaultChatSlots,
  createDefaultModelSelectorSlots,
  createDefaultOverlayChildren,
  createDefaultReasoningSlots,
  createDefaultSidebarSlots,
  createDefaultTableSlots,
} from "./slots";
import { createStudioSlotFrame } from "./treeOps";

function buildInitialBindingsFromLegacy(
  b: Pick<
    SectionComponentBinding,
    | "label"
    | "valueStateName"
    | "valueSourceType"
    | "valueStoreName"
    | "disabledStateName"
    | "disabledStoreName"
    | "loadingStateName"
    | "loadingStoreName"
    | "propMappings"
  > & {
    componentType?: SectionComponentBinding["componentType"];
    elementType?: ComponentElementBinding["elementType"];
    placeholder?: string;
  },
): Record<string, StudioBindingSource> | undefined {
  const bindings: Record<string, StudioBindingSource> = {};
  const pm = b.propMappings || {};
  const resolvedType = b.componentType ?? b.elementType;

  if (pm.labelBinding) {
    if (pm.labelMode === "store_var") {
      bindings.label = {
        kind: "state",
        stateName: pm.labelBinding,
        ...(pm.labelStoreName ? { storeName: pm.labelStoreName } : {}),
        sourceType: pm.labelStoreName ? "store" : "local",
      };
    } else if (pm.labelMode === "expression") {
      bindings.label = { kind: "expression", expr: pm.labelBinding };
    } else {
      bindings.label = { kind: "static", value: pm.labelBinding };
    }
  } else if (b.label) {
    bindings.label = { kind: "static", value: b.label };
  }
  const placeholder = b.placeholder || pm.placeholder;
  if (placeholder) {
    bindings.placeholder = { kind: "static", value: placeholder };
  }

  const valState =
    b.valueStateName ||
    pm.valueBinding ||
    pm.checkedBinding ||
    pm.progressValueBinding ||
    pm.chatMessagesBinding;
  const valStore =
    b.valueStoreName ||
    pm.valueStoreName ||
    pm.checkedStoreName ||
    pm.progressValueStoreName ||
    pm.chatMessagesStoreName;
  if (valState) {
    const valKey =
      resolvedType === "switch" || resolvedType === "checkbox"
        ? "checked"
        : resolvedType === "table"
          ? "rows"
          : resolvedType === "chat"
            ? "messages"
            : "value";
    bindings[valKey] = {
      kind: "state",
      stateName: valState,
      ...(valStore ? { storeName: valStore } : {}),
      sourceType: valStore ? "store" : b.valueSourceType || "local",
    };
  }

  const disState = b.disabledStateName || pm.disabledBinding;
  if (disState) {
    bindings.disabled = {
      kind: "state",
      stateName: disState,
      ...(b.disabledStoreName || pm.disabledStoreName
        ? { storeName: b.disabledStoreName || pm.disabledStoreName }
        : {}),
      sourceType:
        b.disabledStoreName || pm.disabledStoreName ? "store" : "local",
    };
  } else if (pm.disabled !== undefined) {
    bindings.disabled = { kind: "static", value: pm.disabled };
  }

  if (b.loadingStateName) {
    bindings.loading = {
      kind: "state",
      stateName: b.loadingStateName,
      ...(b.loadingStoreName ? { storeName: b.loadingStoreName } : {}),
      sourceType: b.loadingStoreName ? "store" : "local",
    };
  }

  return Object.keys(bindings).length > 0 ? bindings : undefined;
}

function buildInitialEventBindingsFromLegacy(
  triggerEvent?: string,
  actionId?: string,
  actionName?: string,
): Record<string, StudioEventBinding> | undefined {
  if (!actionId && !actionName) return undefined;
  const ev = triggerEvent || "click";
  return {
    [ev]: {
      event: ev,
      targetKind: "action",
      ...(actionId ? { actionId } : {}),
      ...(actionName ? { actionName } : {}),
    },
  };
}

export function convertElementBindingToStudioNode(
  el: ComponentElementBinding,
): StudioComponentNode {
  const bindings = buildInitialBindingsFromLegacy(el);
  const eventBindings = buildInitialEventBindingsFromLegacy(
    el.triggerEvent,
    el.actionId,
    el.actionName,
  );
  return {
    id: el.id,
    nodeType: "component",
    name: el.name,
    label: el.label || el.name,
    componentType: el.elementType,
    variant: el.variant,
    placeholder: el.placeholder,
    valueStateName: el.valueStateName,
    valueStateId: el.valueStateId,
    valueSourceType: el.valueSourceType,
    valueStoreName: el.valueStoreName,
    disabledStateName: el.disabledStateName,
    disabledStoreName: el.disabledStoreName,
    loadingStateName: el.loadingStateName,
    loadingStoreName: el.loadingStoreName,
    triggerEvent: el.triggerEvent,
    actionId: el.actionId,
    actionName: el.actionName,
    propMappings: el.propMappings,
    ...(bindings ? { bindings } : {}),
    ...(eventBindings ? { eventBindings } : {}),
    interactionKind: el.interactionKind,
    visibilityRule: el.visibilityRule,
    motionPreset: el.motionPreset,
    style: el.style,
    locked: el.locked,
    hidden: el.visibilityRule?.studioHidden,
    stackTier: el.stackTier,
    zOrder: el.zOrder,
    customComponentId: el.customComponentId,
    layout: getDefaultBoxForComponentType(el.elementType),
  };
}

export function convertSectionBindingToStudioNode(
  b: SectionComponentBinding,
): StudioNode {
  // Container bindings with nested elements become real Framer Stack Frames
  if (
    (b.componentType === "container" ||
      b.componentType === "div" ||
      b.componentType === "frame" ||
      b.componentType === "stack-v" ||
      b.componentType === "stack-h") &&
    (!b.customComponentId)
  ) {
    const cl = b.style?.containerLayout;
    const display: StudioFrameDisplay =
      b.componentType === "stack-h" || cl?.mode === "row"
        ? "stack-h"
        : cl?.mode === "grid"
          ? "grid"
          : "stack-v";
    return {
      id: b.id,
      nodeType: "frame",
      name: b.name,
      label: b.label || b.name,
      locked: b.locked,
      hidden: b.visibilityRule?.studioHidden,
      style: b.style,
      motionPreset: b.motionPreset,
      visibilityRule: b.visibilityRule,
      stackTier: b.stackTier,
      zOrder: b.zOrder,
      layout: {
        position: "relative",
        widthMode: b.grid && b.grid.colSpan < 12 ? "relative" : "fill",
        widthValue:
          b.grid && b.grid.colSpan < 12
            ? `${Math.round((b.grid.colSpan / 12) * 100)}%`
            : undefined,
        heightMode: "hug",
        overflow: "visible",
      },
      frameLayout: {
        display,
        gap: cl?.gap ?? 12,
        wrap: display === "stack-h",
        padding: { top: 12, right: 12, bottom: 12, left: 12 },
        alignItems: cl?.align ?? "stretch",
        justifyContent: cl?.justify ?? "start",
        gridColumns: cl?.columns,
      },
      children: (b.elements || []).map(convertElementBindingToStudioNode),
    };
  }

  const baseBox = getDefaultBoxForComponentType(b.componentType);
  const widthRatio =
    b.grid && b.grid.colSpan > 0 && b.grid.colSpan < 12 && baseBox.widthMode === "fill"
      ? `${Math.round((b.grid.colSpan / 12) * 100)}%`
      : undefined;

  const isSidebar = b.componentType === "sidebar";
  const resolvedVariant = isSidebar
    ? b.propMappings?.sidebarVariant ||
    (b.variant === "floating" || b.variant === "inset" ? b.variant : "sidebar")
    : b.variant;

  const initialBindings = buildInitialBindingsFromLegacy(b);
  const initialEventBindings = buildInitialEventBindingsFromLegacy(
    b.triggerEvent,
    b.actionId,
    b.actionName,
  );

  return {
    id: b.id,
    nodeType: "component",
    name: b.name,
    label: b.label || b.name,
    componentType: b.componentType,
    variant: resolvedVariant,
    description: b.description,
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
    propMappings: isSidebar
      ? {
        ...(b.propMappings || {}),
        sidebarShowBrandHeader: false,
      }
      : b.propMappings,
    ...(initialBindings ? { bindings: initialBindings } : {}),
    ...(initialEventBindings ? { eventBindings: initialEventBindings } : {}),
    interactionKind: b.interactionKind,
    overlayConfig: b.overlayConfig,
    expandableConfig: b.expandableConfig,
    visibilityRule: b.visibilityRule,
    motionPreset: b.motionPreset,
    style: b.style,
    locked: b.locked,
    hidden: b.visibilityRule?.studioHidden,
    stackTier: b.stackTier,
    zOrder: b.zOrder,
    customComponentId: b.customComponentId,
    ...(isSidebar
      ? {
        slots: createDefaultSidebarSlots(b.id, {
          header: createStudioSlotFrame(`${b.id}-slot-header`, "Sidebar Header", {
            gap: 6,
            children: [
              buildDefaultSidebarHeaderRow(
                b.id,
                b.propMappings?.sidebarTitle || b.label || b.name || "Workspace",
                b.propMappings?.sidebarSubtitle || "App Router",
              ),
            ],
          }),
        }),
      }
      : b.interactionKind === "overlay"
        ? {
          slots: {
            overlay: createStudioSlotFrame(
              `${b.id}-slot-overlay`,
              `${b.name || b.componentType} Overlay Body`,
              {
                gap: b.componentType === "popover" ? 8 : 10,
                padding:
                  b.componentType === "popover"
                    ? undefined
                    : { top: 4, right: 4, bottom: 4, left: 4 },
                children: createDefaultOverlayChildren(
                  b.id,
                  b.componentType,
                  b.overlayConfig?.title || (b.componentType === "popover" ? "Title" : b.name),
                  b.overlayConfig?.description,
                ),
              },
            ),
          },
        }
        : b.componentType === "chat"
          ? {
            slots: createDefaultChatSlots(b.id, {
              chatTitle: b.propMappings?.chatTitle || b.label || b.name || "Chat",
              placeholder: b.propMappings?.placeholder || "Ask anything...",
              chatShowAvatars: b.propMappings?.chatShowAvatars ?? true,
              chatAutoScroll: b.propMappings?.chatAutoScroll ?? true,
            }),
          }
          : b.componentType === "model-selector"
            ? {
              slots: createDefaultModelSelectorSlots(b.id, {
                placeholder: b.propMappings?.placeholder,
                selectedModel: b.propMappings?.selectedModel,
                reasoningEffort: b.propMappings?.reasoningEffort,
              }),
            }
            : b.componentType === "table"
              ? {
                slots: createDefaultTableSlots(b.id, {
                  tableCaption: b.propMappings?.tableCaption,
                  tableFooterLabel: b.propMappings?.tableFooterLabel,
                  tableFooterValue: b.propMappings?.tableFooterValue,
                }),
              }
              : b.componentType === "reasoning"
                ? {
                  slots: createDefaultReasoningSlots(b.id, {
                    streaming: b.propMappings?.reasoningStreaming,
                    duration: b.propMappings?.reasoningDuration,
                    defaultOpen: b.propMappings?.reasoningDefaultOpen,
                  }),
                }
                : {}),
    layout: {
      ...baseBox,
      ...(widthRatio ? { widthMode: "relative", widthValue: widthRatio } : {}),
    },
    ...(isSidebar || b.grid?.mobile?.mode === "custom"
      ? {}
      : {
        responsive: {
          mobile: {
            widthMode: "fill",
          },
        },
      }),
  };
}

/**
 * Converts legacy Lego Grid sections into a clean recursive Framer-style StudioFrameNode tree.
 */
export function migrateSectionsGridToStudioTree(
  sections: PageSection[],
  options?: { isLayout?: boolean; pageName?: string; rootId?: string },
): StudioFrameNode {
  const isLayout = Boolean(options?.isLayout);
  const pageName = options?.pageName || (isLayout ? "Layout" : "Page");

  if (isLayout) {
    const nonChildrenSections = sections.filter(
      (s) => !s.name?.toLowerCase().includes("children"),
    );
    const allBindings = nonChildrenSections.flatMap((s) => s.componentBindings || []);
    const topbar = allBindings.find(
      (cb) =>
        cb.componentType === "topbar" ||
        cb.name?.toLowerCase().includes("topbar") ||
        cb.label?.toLowerCase().includes("topbar"),
    );
    const sidebar = allBindings.find(
      (cb) =>
        cb.componentType === "sidebar" ||
        cb.name?.toLowerCase().includes("sidebar") ||
        cb.label?.toLowerCase().includes("sidebar"),
    );
    const remainingBindings = allBindings.filter(
      (cb) => cb.id !== topbar?.id && cb.id !== sidebar?.id,
    );

    const childrenSlot: StudioChildrenSlotNode = {
      id: "layout-children-slot",
      nodeType: "children-slot",
      name: "{children}",
      label: "Page Content ({children})",
      layout: {
        position: "relative",
        widthMode: "fill",
        heightMode: "fill",
        minHeight: "360px",
      },
    };

    const contentAreaChildren: StudioNode[] = [
      ...remainingBindings.map(convertSectionBindingToStudioNode),
      childrenSlot,
    ];

    const mainContentFrame: StudioFrameNode = {
      id: "layout-main-content",
      nodeType: "frame",
      name: "Main Area",
      label: "Main Area",
      htmlTag: "main",
      layout: {
        position: "relative",
        widthMode: "fill",
        heightMode: "fill",
      },
      frameLayout: {
        display: "stack-v",
        gap: 16,
        wrap: false,
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
        alignItems: "stretch",
        justifyContent: "start",
      },
      children: contentAreaChildren,
    };

    const rootChildren: StudioNode[] = [];
    if (topbar) {
      rootChildren.push(convertSectionBindingToStudioNode(topbar));
    }

    if (sidebar) {
      const sidebarNode = convertSectionBindingToStudioNode(sidebar);
      const sidebarOnRight = sidebar.propMappings?.sidebarSide === "right";
      const shellRow: StudioFrameNode = {
        id: "layout-body-row",
        nodeType: "frame",
        name: "Body Row",
        label: "Body Row",
        layout: {
          position: "relative",
          widthMode: "fill",
          heightMode: "fill",
        },
        frameLayout: {
          display: "stack-h",
          gap: 0,
          wrap: false,
          padding: { top: 0, right: 0, bottom: 0, left: 0 },
          alignItems: "stretch",
          justifyContent: "start",
        },
        responsive: {
          mobile: { display: "stack-v" },
        },
        children: sidebarOnRight
          ? [mainContentFrame, sidebarNode]
          : [sidebarNode, mainContentFrame],
      };
      rootChildren.push(shellRow);
    } else {
      rootChildren.push(...contentAreaChildren);
    }

    return {
      id: options?.rootId || "studio-layout-root",
      nodeType: "frame",
      name: `${pageName} Layout`,
      label: `${pageName} Layout`,
      renderMode: "server",
      layout: {
        position: "relative",
        widthMode: "fill",
        heightMode: "fill",
      },
      frameLayout: {
        display: "stack-v",
        gap: 0,
        wrap: false,
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
        alignItems: "stretch",
        justifyContent: "start",
      },
      children: rootChildren,
    };
  }

  // Regular Page migration: each section becomes a Stack frame
  const sectionFrames: StudioFrameNode[] = sections.map((sec) => {
    if (sec.rootFrame && sec.studioSchemaVersion === 2) {
      return sec.rootFrame;
    }
    const bindings = [...(sec.componentBindings || [])].sort((a, b) => {
      const aRow = a.grid?.rowStart ?? 1;
      const bRow = b.grid?.rowStart ?? 1;
      if (aRow !== bRow) return aRow - bRow;
      return (a.grid?.colStart ?? 1) - (b.grid?.colStart ?? 1);
    });

    // Group bindings that share the same rowStart into a horizontal stack row
    const rowGroups = new Map<number, SectionComponentBinding[]>();
    for (const b of bindings) {
      const r = b.grid?.rowStart ?? 1;
      const list = rowGroups.get(r) || [];
      list.push(b);
      rowGroups.set(r, list);
    }

    const secChildren: StudioNode[] = [];
    for (const [, rowItems] of Array.from(rowGroups.entries()).sort((a, b) => a[0] - b[0])) {
      if (rowItems.length === 1) {
        secChildren.push(convertSectionBindingToStudioNode(rowItems[0]!));
      } else {
        const rowId = `row-${sec.id}-${rowItems[0]!.id}`;
        secChildren.push({
          id: rowId,
          nodeType: "frame",
          name: "Row",
          label: "Row",
          layout: {
            position: "relative",
            widthMode: "fill",
            heightMode: "hug",
          },
          frameLayout: {
            display: "stack-h",
            gap: sec.gridConfig?.gapPx ?? 12,
            wrap: true,
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
            alignItems: "stretch",
            justifyContent: "start",
          },
          responsive: {
            mobile: { display: "stack-v" },
          },
          children: rowItems.map(convertSectionBindingToStudioNode),
        });
      }
    }

    const maxWidthPx =
      sec.gridConfig?.maxWidth === "7xl"
        ? "1280px"
        : sec.gridConfig?.maxWidth === "5xl"
          ? "1024px"
          : sec.gridConfig?.maxWidth === "3xl"
            ? "768px"
            : sec.gridConfig?.maxWidth === "md"
              ? "448px"
              : undefined;

    return {
      id: `sec-frame-${sec.id}`,
      nodeType: "frame",
      name: sec.name || "Section",
      label: sec.name || "Section",
      sectionId: sec.id,
      renderMode: sec.renderMode || "client",
      htmlTag: "section",
      style: sec.gridConfig?.background
        ? { background: sec.gridConfig.background }
        : undefined,
      layout: {
        position: "relative",
        widthMode: "fill",
        heightMode: "hug",
        maxWidth: maxWidthPx,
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
      children: secChildren,
    };
  });

  // If there's only 1 section, we can still keep a single Page Root wrapping sections cleanly
  return {
    id: options?.rootId || `studio-page-root`,
    nodeType: "frame",
    name: pageName,
    label: pageName,
    htmlTag: "main",
    renderMode: "client",
    layout: {
      position: "relative",
      widthMode: "fill",
      heightMode: "fill",
    },
    frameLayout: {
      display: "stack-v",
      gap: 16,
      wrap: false,
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
      alignItems: "stretch",
      justifyContent: "start",
    },
    children: sectionFrames,
  };
}
