export {
  DEFAULT_BOX_LAYOUT,
  DEFAULT_FRAME_LAYOUT,
  applyFrozenSidebarPosition,
  getDefaultBoxForComponentType,
  getDefaultUnitForSizingMode,
  isSidebarStudioNode,
  normalizeCssLength,
  resolveNodeEffectiveLayout,
  sanitizeSidebarStudioNode,
  stripSidebarFrozenPositionFromPatch,
  type EffectiveNodeLayout,
} from "./treeEngine/layout";

export {
  cloneStudioNodeWithFreshIds,
  collectStudioComponentNodes,
  containsSectionContainerFrame,
  countChildrenSlots,
  createStudioSlotFrame,
  deleteStudioNode,
  duplicateStudioNode,
  ensureLayoutHasChildrenSlot,
  findEnclosingSectionId,
  findParentFrame,
  findStudioNodeById,
  groupStudioNodesInFrame,
  insertStudioNode,
  isDescendantOf,
  isSectionContainerFrame,
  moveStudioNode,
  normalizeStudioSelectionIds,
  unwrapStudioFrame,
  updateStudioNodeById,
  wrapStudioNodeInFrame,
  type StudioGroupFailureReason,
  type StudioGroupResult,
} from "./treeEngine/treeOps";

export {
  createDefaultChatSlots,
  createDefaultModelSelectorSlots,
  createDefaultOverlayChildren,
  createDefaultReasoningSlots,
  createDefaultSidebarSlots,
  createDefaultTableSlots,
  ensureChatSlots,
  ensureModelSelectorSlots,
  ensureOverlaySlots,
  ensureReasoningSlots,
  ensureSidebarGroupSlots,
  ensureSidebarSlots,
  ensureTableSlots,
} from "./treeEngine/slots";

export {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
} from "./treeEngine/nodeBuilders";

export {
  convertElementBindingToStudioNode,
  convertSectionBindingToStudioNode,
  migrateSectionsGridToStudioTree,
} from "./treeEngine/migration";

export {
  areSectionsComponentBindingsEqual,
  evaluateVisibilityRule,
  formatVisibilityRuleBadge,
  projectStudioTreeToSectionBindings,
  reconcileSectionsWithStudioTree,
  type EvaluateVisibilityOptions,
  type ReconcileSectionsOptions,
} from "./treeEngine/syncMapping";

export {
  buildStudioDocsMap,
  flattenStudioTreeToRecords,
  hydrateStudioTreeFromRecords,
  type StudioDocumentRecord,
  type StudioNodeRowLike,
} from "./treeEngine/serialization";
