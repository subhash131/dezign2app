import type {
  StudioBoxLayout,
  StudioBreakpoint,
  StudioFrameLayout,
  StudioFrameNode,
  StudioNode,
  StudioNodeLayoutPatch,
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
    if (selectedNode.nodeType === "frame" && Object.keys(framePatch).length > 0) {
      (nextNodePatch as Partial<StudioFrameNode>).frameLayout = {
        ...selectedNode.frameLayout,
        ...framePatch,
      };
    }
    if (patch.hidden !== undefined) {
      nextNodePatch.hidden = patch.hidden;
    }
    onUpdateNode(selectedNode.id, nextNodePatch);
    return;
  }

  onUpdateNode(selectedNode.id, {
    responsive: {
      ...selectedNode.responsive,
      [viewport]: {
        ...(selectedNode.responsive?.[viewport] || {}),
        ...patch,
      },
    },
  });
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
