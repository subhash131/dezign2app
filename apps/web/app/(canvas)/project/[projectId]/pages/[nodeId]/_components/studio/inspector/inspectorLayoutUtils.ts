import {
  DEFAULT_CONTAINER_FRAME_LAYOUT,
  getSingleContentSlotFrame,
  resolveBaseFrameLayout,
  supportsFrameLayout,
  type StudioBoxLayout,
  type StudioBreakpoint,
  type StudioChildrenSlotNode,
  type StudioComponentNode,
  type StudioFrameLayout,
  type StudioFrameNode,
  type StudioNode,
  type StudioNodeLayoutPatch,
} from "@workspace/canvas";

const BOX_LAYOUT_KEYS: Array<keyof StudioBoxLayout> = [
  "position",
  "pins",
  "widthMode",
  "widthValue",
  "heightMode",
  "heightValue",
  "minWidth",
  "maxWidth",
  "minHeight",
  "maxHeight",
  "aspectRatio",
  "zIndex",
  "overflow",
];

const FRAME_LAYOUT_KEYS: Array<keyof StudioFrameLayout> = [
  "display",
  "gap",
  "wrap",
  "padding",
  "alignItems",
  "justifyContent",
  "gridColumns",
];

const SLOT_SYNC_FRAME_KEYS: Array<keyof StudioFrameLayout> = [
  "display",
  "gap",
  "wrap",
  "alignItems",
  "justifyContent",
  "gridColumns",
];

export type UpdateStudioNodeFn = (nodeId: string, patch: Partial<StudioNode>) => void;

/** Applies a layout patch to the node's base layout (desktop) or responsive breakpoint override. */
export function patchLayoutForViewport(
  selectedNode: StudioNode,
  viewport: StudioBreakpoint,
  patch: StudioNodeLayoutPatch,
  onUpdateNode: UpdateStudioNodeFn,
): void {
  if (viewport === "desktop") {
    const boxPatch: Partial<StudioBoxLayout> = {};
    for (const k of BOX_LAYOUT_KEYS) {
      if (k in patch) {
        (boxPatch as Record<string, unknown>)[k] = (patch as Record<string, unknown>)[k];
      }
    }

    const framePatch: Partial<StudioFrameLayout> = {};
    for (const k of FRAME_LAYOUT_KEYS) {
      if (k in patch) {
        (framePatch as Record<string, unknown>)[k] = (patch as Record<string, unknown>)[k];
      }
    }

    const nextNodePatch: Partial<StudioNode> = {};
    if (Object.keys(boxPatch).length > 0) {
      nextNodePatch.layout = { ...selectedNode.layout, ...boxPatch };
    }
    if (Object.keys(framePatch).length > 0 && supportsFrameLayout(selectedNode)) {
      if (selectedNode.nodeType === "frame") {
        (nextNodePatch as Partial<StudioFrameNode>).frameLayout = {
          ...selectedNode.frameLayout,
          ...framePatch,
        };
      } else {
        const baseFrame =
          resolveBaseFrameLayout(selectedNode) ?? DEFAULT_CONTAINER_FRAME_LAYOUT;
        (nextNodePatch as Partial<StudioComponentNode | StudioChildrenSlotNode>).frameLayout = {
          ...baseFrame,
          ...framePatch,
        };
        if ("padding" in framePatch && selectedNode.style?.padding !== undefined) {
          nextNodePatch.style = {
            ...selectedNode.style,
            padding: undefined,
          };
        }
        if (selectedNode.nodeType === "component") {
          const singleSlot = getSingleContentSlotFrame(selectedNode);
          if (singleSlot) {
            const slotFramePatch: Partial<StudioFrameLayout> = {};
            for (const k of SLOT_SYNC_FRAME_KEYS) {
              if (k in framePatch) {
                (slotFramePatch as Record<string, unknown>)[k] = (
                  framePatch as Record<string, unknown>
                )[k];
              }
            }
            if (Object.keys(slotFramePatch).length > 0) {
              (nextNodePatch as Partial<StudioComponentNode>).slots = {
                ...selectedNode.slots,
                content: {
                  ...singleSlot,
                  frameLayout: {
                    ...singleSlot.frameLayout,
                    ...slotFramePatch,
                  },
                },
              };
            }
          }
        }
      }
    }
    if (patch.hidden !== undefined) {
      nextNodePatch.hidden = patch.hidden;
    }
    onUpdateNode(selectedNode.id, nextNodePatch);
    return;
  }

  const nextResponsivePatch: StudioNodeLayoutPatch = {
    ...(selectedNode.responsive?.[viewport] || {}),
    ...patch,
  };
  const nextNodePatch: Partial<StudioNode> = {
    responsive: {
      ...selectedNode.responsive,
      [viewport]: nextResponsivePatch,
    },
  };

  if (selectedNode.nodeType === "component") {
    const singleSlot = getSingleContentSlotFrame(selectedNode);
    if (singleSlot) {
      const slotResponsivePatch: StudioNodeLayoutPatch = {};
      for (const k of SLOT_SYNC_FRAME_KEYS) {
        if (k in patch) {
          (slotResponsivePatch as Record<string, unknown>)[k] = (
            patch as Record<string, unknown>
          )[k];
        }
      }
      if (Object.keys(slotResponsivePatch).length > 0) {
        (nextNodePatch as Partial<StudioComponentNode>).slots = {
          ...selectedNode.slots,
          content: {
            ...singleSlot,
            responsive: {
              ...singleSlot.responsive,
              [viewport]: {
                ...(singleSlot.responsive?.[viewport] || {}),
                ...slotResponsivePatch,
              },
            },
          },
        };
      }
    }
  }

  onUpdateNode(selectedNode.id, nextNodePatch);
}

/** Clears responsive layout overrides for a non-desktop breakpoint. */
export function resetViewportOverrides(
  selectedNode: StudioNode,
  viewport: StudioBreakpoint,
  onUpdateNode: UpdateStudioNodeFn,
): void {
  if (viewport === "desktop") return;
  onUpdateNode(selectedNode.id, {
    responsive: {
      ...selectedNode.responsive,
      [viewport]: undefined,
    },
  });
}
