"use client";

import React from "react";
import { LogOut } from "lucide-react";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import type { BackendNode, Endpoint, UIEventItem } from "@workspace/canvas";
import type { AvailablePath, FrontendActionStepDraft } from "./types";
import type { ComboboxOption } from "./ActionFlowCombobox";
import { FrontendFieldSourceInput } from "./FrontendFieldSourceInput";

export interface EarlyReturnStepProps {
  draft: FrontendActionStepDraft;
  allSteps?: FrontendActionStepDraft[];
  stepIndex?: number;
  allNodes?: BackendNode[];
  endpoints?: (Endpoint & { nodeId: string })[];
  webPageNodeId?: string;
  actionId?: string;
  actionItem?: UIEventItem;
  incomingPaths?: AvailablePath[];
  isItemScoped?: boolean;
  itemKeyField?: string;
  itemSourceStateName?: string;
  itemPropSuggestions?: ComboboxOption[];
  onChange: (updated: FrontendActionStepDraft) => void;
}

export const EarlyReturnStep: React.FC<EarlyReturnStepProps> = ({
  draft,
  allSteps = [],
  stepIndex = 0,
  allNodes = [],
  endpoints = [],
  webPageNodeId,
  actionId,
  incomingPaths = [],
  isItemScoped = false,
  itemKeyField,
  itemSourceStateName,
  itemPropSuggestions = [],
  onChange,
}) => {
  const hasReturnValue = Boolean(draft.returnValueSource);

  return (
    <div className="space-y-2.5 pt-1 text-xs">
      <div className="flex items-center justify-between p-2 rounded-lg bg-orange-500/10 border border-orange-500/20">
        <div className="flex flex-col">
          <span className="text-[10px] font-bold uppercase tracking-wider text-orange-500 dark:text-orange-400 flex items-center gap-1">
            <LogOut size={11} />
            Early Return
          </span>
          <span className="text-[10px] text-muted-foreground">
            Immediately exits this event handler without running later steps
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <Label className="text-[10px] text-muted-foreground">
          Return a value (optional)
        </Label>
        <Switch
          checked={hasReturnValue}
          onCheckedChange={(checked) =>
            onChange({
              ...draft,
              returnValueSource: checked
                ? { kind: "literal", value: "false" }
                : undefined,
            })
          }
        />
      </div>

      {hasReturnValue && draft.returnValueSource && (
        <FrontendFieldSourceInput
          source={draft.returnValueSource}
          onChange={(returnValueSource) =>
            onChange({ ...draft, returnValueSource })
          }
          allNodes={allNodes}
          allSteps={allSteps}
          stepIndex={stepIndex}
          endpoints={endpoints}
          webPageNodeId={webPageNodeId}
          actionId={actionId}
          incomingPaths={incomingPaths}
          isItemScoped={isItemScoped}
          itemKeyField={itemKeyField}
          itemSourceStateName={itemSourceStateName}
          itemPropSuggestions={itemPropSuggestions}
        />
      )}
    </div>
  );
};
