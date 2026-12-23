import {
  ComponentBindingType,
  StudioFrameNode,
  findParentFrame,
  findStudioNodeById,
} from "@workspace/canvas";

export interface PaletteInsertTarget {
  targetFrameId: string;
  targetIndex?: number;
}

const GENERIC_CONTAINER_COMPONENT_TYPES = new Set<ComponentBindingType>([
  "sidebar",
  "sidebar-group",
  "card",
  "scroll-area",
  "tabs-list",
  "accordion-content",
  "collapsible-content",
  "select-trigger",
  "select-content",
  "select-group",
  "radio-group",
  "combobox-content",
  "combobox-list",
  "combobox-group",
  "input-group",
  "input-group-addon",
  "input-otp",
  "input-otp-group",
  "item-group",
  "item",
  "item-media",
  "item-content",
  "item-actions",
  "item-header",
  "item-footer",
  "alert",
  "alert-action",
  "attachment-group",
  "attachment",
  "attachment-media",
  "attachment-content",
  "attachment-actions",
]);

/**
 * Resolves the target frame and optional insertion index when inserting a
 * component from the Studio palette or quick-insert toolbar.
 */
export function resolvePaletteInsertTarget({
  studioRoot,
  componentType,
  selectedNodeId,
  activeOverlayNodeId,
}: {
  studioRoot: StudioFrameNode;
  componentType: ComponentBindingType;
  selectedNodeId: string | null;
  activeOverlayNodeId: string | null;
}): PaletteInsertTarget {
  let targetFrameId = studioRoot.id;
  let targetIndex: number | undefined;

  const activeOverlayNode = activeOverlayNodeId
    ? findStudioNodeById(studioRoot, activeOverlayNodeId)
    : undefined;
  const activeOverlaySlot =
    activeOverlayNode?.nodeType === "component"
      ? activeOverlayNode.slots?.overlay
      : undefined;

  if (selectedNodeId) {
    const selected = findStudioNodeById(studioRoot, selectedNodeId);
    if (selected?.nodeType === "frame") {
      targetFrameId = selected.id;
    } else if (
      selected?.nodeType === "component" &&
      selected.componentType === "tabs" &&
      selected.slots &&
      (componentType === "tabs-trigger" ||
        componentType === "tabs-list" ||
        componentType === "tabs-content")
    ) {
      if (componentType === "tabs-trigger") {
        const listNode = selected.slots.list?.children.find(
          (c) => c.nodeType === "component" && c.componentType === "tabs-list",
        );
        const triggerTarget =
          listNode && listNode.nodeType === "component"
            ? listNode.slots?.content
            : selected.slots.list;
        if (triggerTarget) {
          targetFrameId = triggerTarget.id;
        }
      } else if (componentType === "tabs-list" && selected.slots.list) {
        targetFrameId = selected.slots.list.id;
      } else if (componentType === "tabs-content" && selected.slots.content) {
        targetFrameId = selected.slots.content.id;
      }
    } else if (
      selected?.nodeType === "component" &&
      selected.componentType === "accordion" &&
      selected.slots?.content &&
      componentType === "accordion-item"
    ) {
      targetFrameId = selected.slots.content.id;
    } else if (
      selected?.nodeType === "component" &&
      selected.componentType === "accordion-item" &&
      selected.slots?.content &&
      (componentType === "accordion-trigger" || componentType === "accordion-content")
    ) {
      targetFrameId = selected.slots.content.id;
    } else if (
      selected?.nodeType === "component" &&
      selected.componentType === "collapsible" &&
      selected.slots?.content &&
      (componentType === "collapsible-trigger" || componentType === "collapsible-content")
    ) {
      targetFrameId = selected.slots.content.id;
    } else if (
      selected?.nodeType === "component" &&
      selected.componentType === "collapsible" &&
      selected.slots?.content &&
      componentType !== "sidebar" &&
      componentType !== "topbar"
    ) {
      const contentChild = selected.slots.content.children.find(
        (c) => c.nodeType === "component" && c.componentType === "collapsible-content",
      );
      targetFrameId =
        contentChild && contentChild.nodeType === "component" && contentChild.slots?.content
          ? contentChild.slots.content.id
          : selected.slots.content.id;
    } else if (
      selected?.nodeType === "component" &&
      selected.componentType === "select" &&
      selected.slots
    ) {
      if (componentType === "select-trigger" && selected.slots.trigger) {
        targetFrameId = selected.slots.trigger.id;
      } else if (componentType === "select-content" && selected.slots.content) {
        targetFrameId = selected.slots.content.id;
      } else if (
        componentType === "select-group" ||
        componentType === "select-label" ||
        componentType === "select-item" ||
        componentType === "select-separator"
      ) {
        const contentNode = selected.slots.content?.children.find(
          (c) => c.nodeType === "component" && c.componentType === "select-content",
        );
        const contentTarget =
          contentNode && contentNode.nodeType === "component"
            ? contentNode.slots?.content
            : selected.slots.content;
        if (contentTarget) {
          targetFrameId = contentTarget.id;
        }
      }
    } else if (
      selected?.nodeType === "component" &&
      selected.componentType === "radio-group" &&
      selected.slots?.content &&
      componentType === "radio-group-item"
    ) {
      targetFrameId = selected.slots.content.id;
    } else if (
      selected?.nodeType === "component" &&
      selected.componentType === "combobox" &&
      selected.slots
    ) {
      if (componentType === "combobox-input" && selected.slots.input) {
        targetFrameId = selected.slots.input.id;
      } else if (componentType === "combobox-content" && selected.slots.content) {
        targetFrameId = selected.slots.content.id;
      } else if (componentType === "combobox-empty") {
        const contentNode = selected.slots.content?.children.find(
          (c) => c.nodeType === "component" && c.componentType === "combobox-content",
        );
        const contentTarget =
          contentNode && contentNode.nodeType === "component"
            ? contentNode.slots?.content
            : selected.slots.content;
        if (contentTarget) targetFrameId = contentTarget.id;
      } else if (
        componentType === "combobox-list" ||
        componentType === "combobox-group" ||
        componentType === "combobox-label" ||
        componentType === "combobox-item" ||
        componentType === "combobox-separator"
      ) {
        const contentNode = selected.slots.content?.children.find(
          (c) => c.nodeType === "component" && c.componentType === "combobox-content",
        );
        const listNode =
          contentNode && contentNode.nodeType === "component"
            ? contentNode.slots?.content?.children.find(
                (c) => c.nodeType === "component" && c.componentType === "combobox-list",
              )
            : undefined;
        const listTarget =
          componentType === "combobox-list"
            ? contentNode && contentNode.nodeType === "component"
              ? contentNode.slots?.content
              : selected.slots.content
            : listNode && listNode.nodeType === "component"
              ? listNode.slots?.content
              : contentNode && contentNode.nodeType === "component"
                ? contentNode.slots?.content
                : selected.slots.content;
        if (listTarget) targetFrameId = listTarget.id;
      }
    } else if (
      selected?.nodeType === "component" &&
      selected.componentType === "input-group" &&
      selected.slots?.content
    ) {
      if (
        componentType === "input-group-input" ||
        componentType === "input-group-textarea" ||
        componentType === "input-group-addon"
      ) {
        targetFrameId = selected.slots.content.id;
      } else if (
        componentType === "input-group-button" ||
        componentType === "input-group-text"
      ) {
        const addonNode = selected.slots.content.children.find(
          (c) => c.nodeType === "component" && c.componentType === "input-group-addon",
        );
        const addonTarget =
          addonNode && addonNode.nodeType === "component"
            ? addonNode.slots?.content
            : selected.slots.content;
        if (addonTarget) targetFrameId = addonTarget.id;
      }
    } else if (
      selected?.nodeType === "component" &&
      selected.componentType === "input-otp" &&
      selected.slots?.content
    ) {
      if (
        componentType === "input-otp-group" ||
        componentType === "input-otp-separator"
      ) {
        targetFrameId = selected.slots.content.id;
      } else if (componentType === "input-otp-slot") {
        const grpNode = selected.slots.content.children.find(
          (c) => c.nodeType === "component" && c.componentType === "input-otp-group",
        );
        const grpTarget =
          grpNode && grpNode.nodeType === "component"
            ? grpNode.slots?.content
            : selected.slots.content;
        if (grpTarget) targetFrameId = grpTarget.id;
      }
    } else if (
      selected?.nodeType === "component" &&
      selected.componentType === "item-group" &&
      selected.slots?.content &&
      (componentType === "item" || componentType === "item-separator")
    ) {
      targetFrameId = selected.slots.content.id;
    } else if (
      selected?.nodeType === "component" &&
      selected.componentType === "item" &&
      selected.slots?.content &&
      (componentType === "item-media" ||
        componentType === "item-content" ||
        componentType === "item-actions" ||
        componentType === "item-header" ||
        componentType === "item-footer")
    ) {
      targetFrameId = selected.slots.content.id;
    } else if (
      selected?.nodeType === "component" &&
      selected.componentType === "item-content" &&
      selected.slots?.content &&
      (componentType === "item-title" || componentType === "item-description")
    ) {
      targetFrameId = selected.slots.content.id;
    } else if (
      selected?.nodeType === "component" &&
      selected.componentType === "alert" &&
      selected.slots?.content &&
      (componentType === "alert-title" ||
        componentType === "alert-description" ||
        componentType === "alert-action")
    ) {
      targetFrameId = selected.slots.content.id;
    } else if (
      selected?.nodeType === "component" &&
      selected.componentType === "attachment-group" &&
      selected.slots?.content &&
      componentType === "attachment"
    ) {
      targetFrameId = selected.slots.content.id;
    } else if (
      selected?.nodeType === "component" &&
      selected.componentType === "attachment" &&
      selected.slots?.content &&
      (componentType === "attachment-media" ||
        componentType === "attachment-content" ||
        componentType === "attachment-actions" ||
        componentType === "attachment-trigger")
    ) {
      targetFrameId = selected.slots.content.id;
    } else if (
      selected?.nodeType === "component" &&
      selected.componentType === "attachment-content" &&
      selected.slots?.content &&
      (componentType === "attachment-title" || componentType === "attachment-description")
    ) {
      targetFrameId = selected.slots.content.id;
    } else if (
      selected?.nodeType === "component" &&
      selected.componentType === "attachment-actions" &&
      selected.slots?.content &&
      componentType === "attachment-action"
    ) {
      targetFrameId = selected.slots.content.id;
    } else if (
      selected?.nodeType === "component" &&
      selected.slots &&
      (selected.interactionKind === "overlay" ||
        GENERIC_CONTAINER_COMPONENT_TYPES.has(selected.componentType)) &&
      componentType !== "sidebar" &&
      componentType !== "topbar"
    ) {
      const preferredSlot =
        selected.slots.overlay ||
        selected.slots.content ||
        selected.slots.header ||
        selected.slots.footer ||
        Object.values(selected.slots)[0];
      if (preferredSlot) {
        targetFrameId = preferredSlot.id;
      }
    } else if (selected) {
      const parentInfo = findParentFrame(studioRoot, selected.id);
      if (parentInfo) {
        targetFrameId = parentInfo.parent.id;
        targetIndex = parentInfo.index + 1;
      }
    }
  } else if (activeOverlaySlot) {
    targetFrameId = activeOverlaySlot.id;
  }

  return { targetFrameId, targetIndex };
}
