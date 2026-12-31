import type {
  PageSection,
  PrimitiveBindingSchema,
  PrimitivePropDescriptor,
  RealtimeConnection,
  SectionTypeMismatch,
  StudioBindingSource,
  StudioComponentNode,
  StudioFrameNode,
  StudioNode,
  StudioRepeatConfig,
  UIEventItem,
} from "@workspace/canvas";
import type {
  BindingMode,
  CollectionAndSlotsSectionBaseProps,
  EventsAndFunctionsSectionBaseProps,
  StudioBindingFieldBaseProps,
  StudioBindingInspectorBaseProps,
  StudioStateOptionItem,
} from "@workspace/types";
import type { AppRouterTreeEntry } from "../studioLayoutUtils";
import type {
  StudioCatalogDataOption,
  StudioDataAndFunctionCatalog,
} from "../studioCatalog";

export type { BindingMode };

export type StateOptionItem = StudioStateOptionItem<StudioCatalogDataOption>;

export type StudioBindingInspectorProps = StudioBindingInspectorBaseProps<
  StudioComponentNode,
  StudioFrameNode,
  PageSection,
  AppRouterTreeEntry,
  StudioDataAndFunctionCatalog,
  RealtimeConnection,
  SectionTypeMismatch,
  StudioCatalogDataOption,
  StudioNode
>;

export type StudioBindingFieldProps = StudioBindingFieldBaseProps<
  PrimitivePropDescriptor,
  StudioBindingSource,
  StudioDataAndFunctionCatalog,
  StudioRepeatConfig,
  AppRouterTreeEntry,
  StudioCatalogDataOption
>;

export type CollectionAndSlotsSectionProps = CollectionAndSlotsSectionBaseProps<
  StudioComponentNode,
  PrimitiveBindingSchema,
  StudioDataAndFunctionCatalog,
  StudioRepeatConfig,
  AppRouterTreeEntry,
  StudioCatalogDataOption,
  StudioNode
>;

export type EventsAndFunctionsSectionProps = EventsAndFunctionsSectionBaseProps<
  StudioComponentNode | StudioFrameNode,
  PrimitiveBindingSchema,
  UIEventItem,
  RealtimeConnection,
  AppRouterTreeEntry,
  StudioDataAndFunctionCatalog,
  StudioCatalogDataOption,
  StudioNode
>;
