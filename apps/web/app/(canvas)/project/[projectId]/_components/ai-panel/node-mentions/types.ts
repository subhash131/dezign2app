export interface MentionPartItem {
  id: string;
  slug: string;
  label: string;
  kind: string;
  detail?: string;
  meta?: Record<string, string>;
  children?: MentionPartItem[];
}

export interface MentionNodeItem {
  nodeId: string;
  nodeType: string;
  typeLabel: string;
  slug: string;
  label: string;
  detail?: string;
  zoneName?: string;
  children: MentionPartItem[];
}

export interface ActiveMentionQuery {
  startIndex: number;
  endIndex: number;
  rawToken: string;
  segments: string[];
}

export interface MentionBreadcrumb {
  label: string;
  slug: string;
}

export type ResolvedMentionMenuState =
  | {
      level: "node";
      filterQuery: string;
      items: MentionNodeItem[];
      breadcrumbs: [];
      currentPath: "@";
    }
  | {
      level: "part";
      node: MentionNodeItem;
      filterQuery: string;
      items: MentionPartItem[];
      breadcrumbs: MentionBreadcrumb[];
      currentPath: string;
    }
  | {
      level: "unresolved";
      filterQuery: string;
      items: [];
      breadcrumbs: [];
      currentPath: string;
    };

export interface MatchedTextMention {
  raw: string;
  start: number;
  end: number;
  node: MentionNodeItem;
  resolvedParts: MentionPartItem[];
}
