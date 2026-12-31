import React from "react";
import type {
  LangGraphStateChannel,
  LangGraphCustomReducer,
  NodeDependencyItem,
} from "@workspace/canvas";
import { StateChannelsEmpty } from "./StateChannelsEmpty";
import { ChatHistoryCallout } from "./ChatHistoryCallout";
import { StateChannelItem } from "./StateChannelItem";

interface StateChannelsSectionProps {
  graphNodeId?: string;
  stateChannels: LangGraphStateChannel[];
  selectedChannelIndex?: number | null;
  focusNonce?: number;
  customReducers: LangGraphCustomReducer[];
  customDependencies?: NodeDependencyItem[];
  hasMessagesChannel: boolean;
  onAddDefaultMessagesChannel: () => void;
  onAddField: () => void;
  onUpdateField: (
    index: number,
    changes: Partial<LangGraphStateChannel>,
  ) => void;
  onDeleteField: (index: number) => void;
  onTestChannel?: (channelKey: string, reducerName: string) => void;
  onOpenPackagesTab?: () => void;
  onAddCustomReducer?: (reducer: LangGraphCustomReducer) => void;
  onUpdateCustomReducer?: (
    idOrName: string,
    changes: Partial<LangGraphCustomReducer>,
  ) => void;
  onDeleteCustomReducer?: (idOrName: string) => void;
}

export function StateChannelsSection({
  graphNodeId,
  stateChannels,
  selectedChannelIndex,
  focusNonce,
  customReducers,
  customDependencies,
  hasMessagesChannel,
  onAddDefaultMessagesChannel,
  onAddField,
  onUpdateField,
  onDeleteField,
  onTestChannel,
  onOpenPackagesTab,
  onAddCustomReducer,
  onUpdateCustomReducer,
  onDeleteCustomReducer,
}: StateChannelsSectionProps) {
  const focusedChannel =
    selectedChannelIndex !== null && selectedChannelIndex !== undefined
      ? stateChannels[selectedChannelIndex]
      : undefined;

  if (focusedChannel && selectedChannelIndex !== null && selectedChannelIndex !== undefined) {
    return (
      <div className="flex flex-col gap-2.5">
        <StateChannelItem
          key={selectedChannelIndex}
          graphNodeId={graphNodeId}
          channel={focusedChannel}
          index={selectedChannelIndex}
          focusNonce={focusNonce}
          customReducers={customReducers}
          customDependencies={customDependencies}
          onUpdateField={onUpdateField}
          onDeleteField={onDeleteField}
          onTestChannel={onTestChannel}
          onOpenPackagesTab={onOpenPackagesTab}
          onAddCustomReducer={onAddCustomReducer}
          onUpdateCustomReducer={onUpdateCustomReducer}
          onDeleteCustomReducer={onDeleteCustomReducer}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5">
      <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
        State Channels ({stateChannels.length})
      </span>

      {stateChannels.length === 0 ? (
        <StateChannelsEmpty
          onAddDefaultMessagesChannel={onAddDefaultMessagesChannel}
          onAddField={onAddField}
        />
      ) : (
        <>
          {!hasMessagesChannel && (
            <ChatHistoryCallout
              onAddDefaultMessagesChannel={onAddDefaultMessagesChannel}
            />
          )}
          {stateChannels.map((ch, idx) => (
            <StateChannelItem
              key={idx}
              graphNodeId={graphNodeId}
              channel={ch}
              index={idx}
              customReducers={customReducers}
              customDependencies={customDependencies}
              onUpdateField={onUpdateField}
              onDeleteField={onDeleteField}
              onTestChannel={onTestChannel}
              onOpenPackagesTab={onOpenPackagesTab}
              onAddCustomReducer={onAddCustomReducer}
              onUpdateCustomReducer={onUpdateCustomReducer}
              onDeleteCustomReducer={onDeleteCustomReducer}
            />
          ))}
        </>
      )}
    </div>
  );
}
