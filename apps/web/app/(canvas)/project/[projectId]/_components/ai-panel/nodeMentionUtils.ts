export type {
  ActiveMentionQuery,
  MatchedTextMention,
  MentionBreadcrumb,
  MentionNodeItem,
  MentionPartItem,
  ResolvedMentionMenuState,
} from "./node-mentions/types";

export {
  formatMentionSegment,
  getNodeTypeDisplayLabel,
} from "./node-mentions/helpers";

export { buildMentionNodeTree } from "./node-mentions/treeBuilder";

export {
  applyMentionSelection,
  finalizeMentionAtCurrentPath,
  findMentionsInText,
  formatMentionContextForAI,
  matchedMentionsToContextReferences,
  parseActiveMentionQuery,
  resolveMentionMenuState,
} from "./node-mentions/queryResolver";
