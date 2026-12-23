import React from "react";
import { HardDrive, ShieldCheck } from "lucide-react";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import type { BrowserStorageStepProps } from "./types";
import type { FrontendFieldSource, BrowserStorageKey } from "@workspace/canvas";
import { FrontendFieldSourceInput } from "./FrontendFieldSourceInput";
import { extractPageMappingContext } from "./fieldSourceUtils";

export const BrowserStorageStep: React.FC<BrowserStorageStepProps> = ({
  draft,
  allSteps,
  stepIndex,
  allNodes = [],
  endpoints = [],
  webPageNodeId,
  actionId,
  incomingPaths,
  isItemScoped,
  itemKeyField,
  itemSourceStateName,
  itemPropSuggestions,
  onChange,
}) => {
  const browserStorageNodes = allNodes.filter((n) => n.type === "browser_storage");

  // Selected browser storage node
  const selectedNode = browserStorageNodes.find(
    (n) => n.id === draft.browserStorageNodeId,
  ) || (browserStorageNodes.length === 1 ? browserStorageNodes[0] : undefined);

  const availableKeys: BrowserStorageKey[] = selectedNode?.data?.keys || [];
  const engine = draft.storageEngine || selectedNode?.data?.storageEngine || "localStorage";
  const operation = draft.storageOperation || "set";
  const currentKey = draft.storageKey || (availableKeys[0]?.name || "auth_token");
  const valueSource: FrontendFieldSource = draft.storageValueSource || {
    kind: "literal",
    value: "",
  };

  const mappingCtx = React.useMemo(
    () => extractPageMappingContext(allNodes, webPageNodeId, [], { actionId }),
    [allNodes, webPageNodeId, actionId],
  );

  return (
    <div className="space-y-3 font-sans">
      {/* Top Banner / Target Storage Node Selector */}
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-[10px] text-muted-foreground flex items-center gap-1">
            <HardDrive size={10} className="text-emerald-500" />
            <span>Target Storage Node</span>
          </Label>
          {browserStorageNodes.length > 0 ? (
            <Select
              value={selectedNode?.id || "standalone"}
              onValueChange={(val) => {
                if (val === "standalone") {
                  onChange({
                    ...draft,
                    browserStorageNodeId: undefined,
                  });
                } else {
                  const matched = browserStorageNodes.find((n) => n.id === val);
                  onChange({
                    ...draft,
                    browserStorageNodeId: val,
                    storageEngine: matched?.data?.storageEngine || draft.storageEngine || "localStorage",
                    storageKey: matched?.data?.keys?.[0]?.name || draft.storageKey || "auth_token",
                  });
                }
              }}
            >
              <SelectTrigger className="h-7 text-xs bg-background">
                <SelectValue placeholder="Select storage node..." />
              </SelectTrigger>
              <SelectContent>
                {browserStorageNodes.map((sn) => (
                  <SelectItem key={sn.id} value={sn.id}>
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold">{sn.data?.label || sn.data?.storageName || "BrowserStorage"}</span>
                      <span className="text-[9px] text-muted-foreground font-mono">
                        ({sn.data?.storageEngine || "localStorage"})
                      </span>
                    </div>
                  </SelectItem>
                ))}
                <SelectItem value="standalone">Direct Browser Storage (Custom)</SelectItem>
              </SelectContent>
            </Select>
          ) : (
            <div className="h-7 px-2 flex items-center rounded border border-border/50 bg-muted/20 text-[11px] text-muted-foreground font-mono">
              Direct window.localStorage
            </div>
          )}
        </div>

        {/* Engine Selector */}
        <div className="space-y-1">
          <Label className="text-[10px] text-muted-foreground flex items-center gap-1">
            <ShieldCheck size={10} className="text-emerald-500" />
            <span>Storage Engine</span>
          </Label>
          <Select
            value={engine}
            onValueChange={(val: "localStorage" | "sessionStorage") =>
              onChange({ ...draft, storageEngine: val })
            }
          >
            <SelectTrigger className="h-7 text-xs bg-background">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="localStorage">localStorage (Persistent)</SelectItem>
              <SelectItem value="sessionStorage">sessionStorage (Tab Life)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Operation & Key */}
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-[10px] text-muted-foreground">Operation</Label>
          <Select
            value={operation}
            onValueChange={(val: "set" | "remove" | "clear" | "toggle" | "append") =>
              onChange({ ...draft, storageOperation: val })
            }
          >
            <SelectTrigger className="h-7 text-xs bg-background">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="set">Set Item (Write)</SelectItem>
              <SelectItem value="remove">Remove Item (Delete)</SelectItem>
              <SelectItem value="clear">Clear All (Wipe)</SelectItem>
              <SelectItem value="toggle">Toggle Boolean</SelectItem>
              <SelectItem value="append">Append to Array</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {operation !== "clear" && (
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground flex items-center justify-between">
              <span>Storage Key</span>
              {availableKeys.length > 0 && (
                <span className="text-[9px] text-emerald-500 font-mono">from node</span>
              )}
            </Label>
            {availableKeys.length > 0 ? (
              <Select
                value={currentKey}
                onValueChange={(val) => onChange({ ...draft, storageKey: val })}
              >
                <SelectTrigger className="h-7 text-xs bg-background font-mono">
                  <SelectValue placeholder="Choose key..." />
                </SelectTrigger>
                <SelectContent>
                  {availableKeys.map((k) => (
                    <SelectItem key={k.id} value={k.name}>
                      <div className="flex items-center justify-between gap-2 w-full">
                        <span className="font-mono font-semibold">{k.name}</span>
                        <span className="text-[9px] text-muted-foreground uppercase">({k.type})</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                value={draft.storageKey || ""}
                onChange={(e) => onChange({ ...draft, storageKey: e.target.value })}
                placeholder="e.g. auth_token, theme, user_id"
                className="h-7 text-xs font-mono"
              />
            )}
          </div>
        )}
      </div>

      {/* Value Source (Only needed for set and append) */}
      {(operation === "set" || operation === "append") && (
        <div className="space-y-1.5 p-2.5 rounded-lg border border-border/50 bg-muted/20">
          <Label className="text-[10px] text-muted-foreground">Value Source</Label>
          <FrontendFieldSourceInput
            source={valueSource}
            onChange={(nextSource) =>
              onChange({ ...draft, storageValueSource: nextSource })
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
            defaultFieldName={currentKey}
            literalPlaceholder="Value to write..."
            userInputPlaceholder="e.g. email, token, rememberMe"
            mappingContext={mappingCtx}
          />
        </div>
      )}
    </div>
  );
};

export default BrowserStorageStep;
