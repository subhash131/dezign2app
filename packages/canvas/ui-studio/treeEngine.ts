export {
  DEFAULT_BOX_LAYOUT,
  DEFAULT_FRAME_LAYOUT,
  applyFrozenSidebarPosition,
  getDefaultBoxForComponentType,
  isSidebarStudioNode,
  resolveNodeEffectiveLayout,
  sanitizeSidebarStudioNode,
  stripSidebarFrozenPositionFromPatch,
  type EffectiveNodeLayout,
} from "./treeEngine/layout";

export {
  cloneStudioNodeWithFreshIds,
  collectStudioComponentNodes,
  countChildrenSlots,
  createStudioSlotFrame,
  deleteStudioNode,
  duplicateStudioNode,
  ensureLayoutHasChildrenSlot,
  findParentFrame,
  findStudioNodeById,
  insertStudioNode,
  isDescendantOf,
  moveStudioNode,
  unwrapStudioFrame,
  updateStudioNodeById,
  wrapStudioNodeInFrame,
} from "./treeEngine/treeOps";

export {
  createDefaultOverlayChildren,
  createDefaultSidebarSlots,
  ensureOverlaySlots,
  ensureSidebarSlots,
} from "./treeEngine/slots";

export {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
} from "./treeEngine/nodeBuilders";

export { migrateSectionsGridToStudioTree } from "./treeEngine/migration";

export {
  flattenStudioTreeToRecords,
  hydrateStudioTreeFromRecords,
} from "./treeEngine/serialization";
