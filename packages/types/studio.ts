export type BindingMode =
  | "static"
  | "state"
  | "loopItem"
  | "route"
  | "expression";

export type StaticPropNormalizer = (raw: unknown) => unknown;

export interface StudioBindingModeOption {
  id: BindingMode;
  label: string;
}

export type StudioEventTargetKind =
  | "action"
  | "setter"
  | "navigate"
  | "overlay";

export interface StudioEventTargetOption {
  id: StudioEventTargetKind;
  label: string;
}

export type StudioTableCellKind = "text" | "badge" | "avatar" | "link";

export interface StudioTableCellKindOption {
  value: StudioTableCellKind;
  label: string;
}

export interface StudioStateOptionItem<TCatalogOption = unknown> {
  id?: string;
  name: string;
  label: string;
  group?: string;
  storeName?: string;
  sourceType: "local" | "store";
  alreadySubscribed?: boolean;
  catalogOption?: TCatalogOption;
}

export interface StudioBindingInspectorBaseProps<
  TComponentNode = unknown,
  TFrameNode = unknown,
  TSection = unknown,
  TRouterEntry = unknown,
  TCatalog = unknown,
  TRealtimeConnection = unknown,
  TTypeMismatch = unknown,
  TCatalogOption = unknown,
  TNode = unknown,
> {
  selectedNode: TComponentNode;
  studioRoot?: TFrameNode;
  sections: TSection[];
  appRouterEntries: TRouterEntry[];
  catalog?: TCatalog;
  realtimeConnections?: TRealtimeConnection[];
  typeMismatches?: TTypeMismatch[];
  onEnsureStateSubscribed?: (opt: TCatalogOption) => void;
  onUpdateNode: (nodeId: string, patch: Partial<TNode>) => void;
  onSelectNode?: (nodeId: string) => void;
}

export interface StudioBindingFieldBaseProps<
  TDescriptor = unknown,
  TBindingSource = unknown,
  TCatalog = unknown,
  TRepeatConfig = unknown,
  TRouterEntry = unknown,
  TCatalogOption = unknown,
> {
  descriptor: TDescriptor;
  value: TBindingSource | undefined;
  stateOptions: StudioStateOptionItem<TCatalogOption>[];
  catalog?: TCatalog;
  enclosingRepeats: TRepeatConfig[];
  appRouterEntries: TRouterEntry[];
  nodeId: string;
  onEnsureStateSubscribed?: (opt: TCatalogOption) => void;
  onChange: (next: TBindingSource | undefined) => void;
}

export interface CollectionAndSlotsSectionBaseProps<
  TComponentNode = unknown,
  TSchema = unknown,
  TCatalog = unknown,
  TRepeatConfig = unknown,
  TRouterEntry = unknown,
  TCatalogOption = unknown,
  TNode = unknown,
> {
  selectedNode: TComponentNode;
  schema: TSchema;
  stateOptions: StudioStateOptionItem<TCatalogOption>[];
  catalog?: TCatalog;
  enclosingRepeats: TRepeatConfig[];
  appRouterEntries: TRouterEntry[];
  onEnsureStateSubscribed?: (opt: TCatalogOption) => void;
  onUpdateNode: (nodeId: string, patch: Partial<TNode>) => void;
  onSelectNode?: (nodeId: string) => void;
}

export interface EventsAndFunctionsSectionBaseProps<
  TComponentNode = unknown,
  TSchema = unknown,
  TAction = unknown,
  TRealtimeConnection = unknown,
  TRouterEntry = unknown,
  TCatalog = unknown,
  TCatalogOption = unknown,
  TNode = unknown,
> {
  selectedNode: TComponentNode;
  schema: TSchema;
  allActions: TAction[];
  realtimeConnections: TRealtimeConnection[];
  appRouterEntries: TRouterEntry[];
  catalog?: TCatalog;
  onEnsureStateSubscribed?: (opt: TCatalogOption) => void;
  onUpdateNode: (nodeId: string, patch: Partial<TNode>) => void;
}
