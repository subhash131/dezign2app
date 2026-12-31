export {
  DEFAULT_BOX_LAYOUT,
  DEFAULT_CONTAINER_FRAME_LAYOUT,
  DEFAULT_FRAME_LAYOUT,
  applyFrozenSidebarPosition,
  getDefaultBoxForComponentType,
  getDefaultUnitForSizingMode,
  getSingleContentSlotFrame,
  hasExplicitFrameLayoutForBreakpoint,
  isSidebarStudioNode,
  normalizeCssLength,
  resolveBaseFrameLayout,
  resolveNodeEffectiveLayout,
  sanitizeSidebarStudioNode,
  stripSidebarFrozenPositionFromPatch,
  supportsFrameLayout,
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
  convertStudioNodeComponentType,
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
