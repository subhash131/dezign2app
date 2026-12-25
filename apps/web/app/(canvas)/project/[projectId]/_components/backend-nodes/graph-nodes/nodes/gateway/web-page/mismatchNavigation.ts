import type { SectionTypeMismatch } from "@workspace/canvas";
import type { ActiveConfigItem } from "@workspace/canvas/types";

/**
 * Maps a WebPageNode validation mismatch to the config sidebar item
 * (page settings, section tab, action, state, or component) that fixes it.
 */
export function resolveTypeMismatchConfigItem(
  nodeId: string,
  mismatch: SectionTypeMismatch,
): ActiveConfigItem {
  if (!mismatch.sectionId) {
    return {
      type: "webPage",
      id: nodeId,
      nodeId,
      ...(mismatch.itemId ? { selectedHookId: mismatch.itemId } : {}),
    };
  }

  switch (mismatch.kind) {
    case "hook":
      return {
        type: "pageSection",
        id: mismatch.sectionId,
        nodeId,
        initialTab: "hooks",
        ...(mismatch.itemId ? { selectedHookId: mismatch.itemId } : {}),
      };
    case "action":
      return mismatch.itemId
        ? {
            type: "pageEvent",
            id: mismatch.itemId,
            nodeId,
            sectionId: mismatch.sectionId,
          }
        : {
            type: "pageSection",
            id: mismatch.sectionId,
            nodeId,
            initialTab: "actions",
          };
    case "state":
      return mismatch.itemId
        ? {
            type: "pageState",
            id: mismatch.itemId,
            nodeId,
            sectionId: mismatch.sectionId,
          }
        : {
            type: "pageSection",
            id: mismatch.sectionId,
            nodeId,
            initialTab: "state",
          };
    case "component":
      return mismatch.itemId
        ? {
            type: "sectionComponent",
            id: mismatch.itemId,
            nodeId,
            sectionId: mismatch.sectionId,
          }
        : {
            type: "pageSection",
            id: mismatch.sectionId,
            nodeId,
            initialTab: "components",
          };
  }
}
