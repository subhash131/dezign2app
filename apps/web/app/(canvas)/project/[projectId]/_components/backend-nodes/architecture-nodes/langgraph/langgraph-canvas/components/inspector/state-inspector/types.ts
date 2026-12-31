import type React from "react";
import type {
  LangGraphStateChannel,
  LangGraphCustomReducer,
  NodeDependencyItem,
} from "@workspace/canvas";

export interface StateTabContentProps {
  graphNodeId?: string;
  stateChannels: LangGraphStateChannel[];
  setStateChannels: React.Dispatch<
    React.SetStateAction<LangGraphStateChannel[]>
  >;
  customReducers?: LangGraphCustomReducer[];
  customDependencies?: NodeDependencyItem[];
  onUpdateCustomDependencies?: (deps: NodeDependencyItem[]) => void;
  onAddCustomReducer?: (reducer: LangGraphCustomReducer) => void;
  onUpdateCustomReducer?: (
    idOrName: string,
    changes: Partial<LangGraphCustomReducer>,
  ) => void;
  onDeleteCustomReducer?: (idOrName: string) => void;
  onClose?: () => void;
  defaultTab?: "channels" | "testing" | "packages";
  initialSelectedReducer?: string;
  selectedChannelIndex?: number | null;
  onSelectChannelIndex?: (index: number | null) => void;
  focusNonce?: number;
}
