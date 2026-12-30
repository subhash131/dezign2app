import React from "react";
import { AlertTriangle, Bot, Settings, Sparkles, Trash } from "lucide-react";
import { LocalInput } from "../../../../common";

interface NodeHeaderProps {
  isEditingName: boolean;
  setIsEditingName: (editing: boolean) => void;
  nameValue: string;
  setNameValue: (val: string) => void;
  handleNameSave: () => void;
  dataName?: string;
  isExpanded?: boolean;
  toggleExpand?: () => void;
  onConfigure?: () => void;
  handleDelete: () => void;
  hasError?: boolean;
  errorBadgeLabel?: string;
  errorTitle?: string;
}

export const NodeHeader: React.FC<NodeHeaderProps> = ({
  isEditingName,
  setIsEditingName,
  nameValue,
  setNameValue,
  handleNameSave,
  dataName,
  onConfigure,
  handleDelete,
  hasError = false,
  errorBadgeLabel,
  errorTitle,
}) => {
  return (
    <div
      className={`flex items-center justify-between gap-2 px-3 py-2 border-b rounded-t-[10px] transition-colors duration-200 ${
        hasError
          ? "border-destructive/30 bg-destructive/10 text-destructive"
          : "border-border/60 bg-sky-500/10 text-sky-700 dark:text-sky-400"
      }`}
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <div
          className={`p-1 rounded-md border shrink-0 ${
            hasError
              ? "border-destructive/30 bg-destructive/15 text-destructive"
              : "border-sky-500/25 bg-sky-500/15 text-sky-600 dark:text-sky-400"
          }`}
        >
          <Bot className="w-3.5 h-3.5" />
        </div>
        <div className="flex flex-col min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className={`text-[9px] uppercase font-bold tracking-wider flex items-center gap-1 ${
                hasError ? "text-destructive" : "text-sky-600 dark:text-sky-400"
              }`}
            >
              <Sparkles className="w-2.5 h-2.5" />
              LangGraph Node
            </span>
            {hasError && errorBadgeLabel && (
              <span
                className="text-[8px] font-mono px-1.5 py-0.2 rounded font-semibold bg-destructive/20 text-destructive border border-destructive/30 flex items-center gap-0.5 shrink-0"
                title={errorTitle}
              >
                <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                {errorBadgeLabel}
              </span>
            )}
          </div>
          {isEditingName ? (
            <div
              className="nodrag nokey nowheel nopan mt-0.5"
              onClick={(e: React.MouseEvent) => e.stopPropagation()}
              onDoubleClick={(e: React.MouseEvent) => e.stopPropagation()}
              onPointerDown={(e: React.PointerEvent) => e.stopPropagation()}
              onMouseDown={(e: React.MouseEvent) => e.stopPropagation()}
            >
              <LocalInput
                autoFocus
                className="h-5 text-xs bg-background/80 px-1.5 py-0 font-semibold font-mono text-foreground flex-1 nodrag nokey nowheel nopan"
                value={nameValue}
                debounceMs={0}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setNameValue(e.target.value)
                }
                onBlur={handleNameSave}
                onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                  if (e.key === "Backspace" || e.key === "Delete") {
                    e.stopPropagation();
                    e.nativeEvent?.stopImmediatePropagation?.();
                  }
                  if (e.key === "Enter") handleNameSave();
                  if (e.key === "Escape") {
                    setNameValue(dataName || "Node");
                    setIsEditingName(false);
                  }
                }}
              />
            </div>
          ) : (
            <span
              className="font-semibold text-xs text-foreground truncate max-w-[200px] font-mono cursor-pointer hover:text-sky-600 dark:hover:text-sky-400 transition-colors nodrag flex items-center gap-1 group/title"
              onClick={(e: React.MouseEvent) => {
                e.stopPropagation();
                setIsEditingName(true);
              }}
              title="Click to edit Node name"
            >
              {dataName || "Node"}
            </span>
          )}
        </div>
      </div>

      <div
        className="flex items-center gap-1 shrink-0 nodrag"
        onPointerDown={(e: React.PointerEvent) => e.stopPropagation()}
        onMouseDown={(e: React.MouseEvent) => e.stopPropagation()}
      >
        {onConfigure && (
          <button
            type="button"
            className="p-1 rounded-md hover:bg-black/10 dark:hover:bg-white/10 text-muted-foreground/70 hover:text-foreground transition-all shrink-0 nodrag cursor-pointer"
            onClick={(e: React.MouseEvent) => {
              e.stopPropagation();
              onConfigure();
            }}
            title="Configure Agent Node"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          className="p-1 rounded-md hover:bg-destructive/10 text-muted-foreground/70 hover:text-destructive opacity-0 group-hover:opacity-100 transition-all shrink-0 nodrag cursor-pointer"
          onClick={(e: React.MouseEvent) => {
            e.stopPropagation();
            handleDelete();
          }}
          title="Delete Node"
        >
          <Trash className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
