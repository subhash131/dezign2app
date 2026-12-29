import React, { createContext, useContext } from "react";
import { Settings, Trash } from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";
import { LocalInput } from "../../../../common";

export type StudioInspectorTab =
  | "inspector"
  | "inputs"
  | "state"
  | "memory"
  | "testing";

export type OpenStudioInspectorFn = (
  nodeId: string,
  tab?: StudioInspectorTab,
) => void;

export const StudioInspectorContext = createContext<OpenStudioInspectorFn>(
  () => {},
);

export function useStudioInspector(): OpenStudioInspectorFn {
  return useContext(StudioInspectorContext);
}

export type StudioNodeAccent =
  | "primary"
  | "sky"
  | "blue"
  | "emerald"
  | "purple"
  | "amber"
  | "indigo"
  | "cyan"
  | "destructive";

interface AccentTokens {
  cardDefault: string;
  cardSelected: string;
  header: string;
  iconBox: string;
  eyebrow: string;
}

const ACCENT_MAP: Record<StudioNodeAccent, AccentTokens> = {
  primary: {
    cardDefault: "border-border hover:border-primary/50 hover:shadow-lg",
    cardSelected: "border-primary ring-2 ring-primary/20 shadow-primary/10",
    header: "bg-primary/10 text-primary border-border/60",
    iconBox: "bg-primary/15 text-primary border-primary/25",
    eyebrow: "text-primary",
  },
  sky: {
    cardDefault: "border-border hover:border-sky-500/50 hover:shadow-lg",
    cardSelected: "border-sky-500 ring-2 ring-sky-500/20 shadow-sky-500/10",
    header: "bg-sky-500/10 text-sky-700 dark:text-sky-400 border-border/60",
    iconBox: "bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/25",
    eyebrow: "text-sky-600 dark:text-sky-400",
  },
  blue: {
    cardDefault: "border-border hover:border-blue-500/50 hover:shadow-lg",
    cardSelected: "border-blue-500 ring-2 ring-blue-500/20 shadow-blue-500/10",
    header: "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-border/60",
    iconBox: "bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/25",
    eyebrow: "text-blue-600 dark:text-blue-400",
  },
  emerald: {
    cardDefault: "border-border hover:border-emerald-500/50 hover:shadow-lg",
    cardSelected:
      "border-emerald-500 ring-2 ring-emerald-500/20 shadow-emerald-500/10",
    header:
      "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-border/60",
    iconBox:
      "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/25",
    eyebrow: "text-emerald-600 dark:text-emerald-400",
  },
  purple: {
    cardDefault: "border-border hover:border-purple-500/50 hover:shadow-lg",
    cardSelected:
      "border-purple-500 ring-2 ring-purple-500/20 shadow-purple-500/10",
    header:
      "bg-purple-500/10 text-purple-700 dark:text-purple-400 border-border/60",
    iconBox:
      "bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/25",
    eyebrow: "text-purple-600 dark:text-purple-400",
  },
  amber: {
    cardDefault: "border-border hover:border-amber-500/50 hover:shadow-lg",
    cardSelected:
      "border-amber-500 ring-2 ring-amber-500/20 shadow-amber-500/10",
    header:
      "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-border/60",
    iconBox:
      "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/25",
    eyebrow: "text-amber-600 dark:text-amber-400",
  },
  indigo: {
    cardDefault: "border-border hover:border-indigo-500/50 hover:shadow-lg",
    cardSelected:
      "border-indigo-500 ring-2 ring-indigo-500/20 shadow-indigo-500/10",
    header:
      "bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border-border/60",
    iconBox:
      "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/25",
    eyebrow: "text-indigo-600 dark:text-indigo-400",
  },
  cyan: {
    cardDefault: "border-border hover:border-cyan-500/50 hover:shadow-lg",
    cardSelected: "border-cyan-500 ring-2 ring-cyan-500/20 shadow-cyan-500/10",
    header: "bg-cyan-500/10 text-cyan-700 dark:text-cyan-400 border-border/60",
    iconBox: "bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-cyan-500/25",
    eyebrow: "text-cyan-600 dark:text-cyan-400",
  },
  destructive: {
    cardDefault:
      "border-destructive/80 ring-1 ring-destructive/30 shadow-destructive/5",
    cardSelected:
      "border-destructive ring-2 ring-destructive/40 shadow-destructive/15",
    header: "bg-destructive/10 text-destructive border-destructive/30",
    iconBox: "bg-destructive/15 text-destructive border-destructive/30",
    eyebrow: "text-destructive",
  },
};

export interface StudioNodeCardProps extends React.HTMLAttributes<HTMLDivElement> {
  accent?: StudioNodeAccent;
  selected?: boolean;
  hasError?: boolean;
  children: React.ReactNode;
}

/** Shared ArchitectureView-aligned node card container for LangGraph Studio nodes. */
export function StudioNodeCard({
  accent = "primary",
  selected = false,
  hasError = false,
  className,
  children,
  ...props
}: StudioNodeCardProps) {
  const effectiveAccent = hasError ? "destructive" : accent;
  const tokens = ACCENT_MAP[effectiveAccent];

  return (
    <div
      className={cn(
        "rounded-xl bg-card border-2 flex flex-col transition-all duration-200 shadow-md relative group",
        selected ? tokens.cardSelected : tokens.cardDefault,
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export interface StudioNodeHeaderProps {
  accent?: StudioNodeAccent;
  hasError?: boolean;
  icon: React.ElementType;
  eyebrow: string;
  label: string;
  subtitle?: React.ReactNode;
  badges?: React.ReactNode;
  rightElement?: React.ReactNode;
  monoLabel?: boolean;
  isEditing?: boolean;
  editValue?: string;
  onEditValueChange?: (val: string) => void;
  onStartEdit?: () => void;
  onSaveEdit?: () => void;
  onCancelEdit?: () => void;
  onConfigure?: () => void;
  configureTitle?: string;
  onDelete?: () => void;
  deleteTitle?: string;
  alwaysShowDelete?: boolean;
  editTitle?: string;
  onHeaderClick?: () => void;
  headerClassName?: string;
}

/** Shared ArchitectureView-aligned flush node header for LangGraph Studio nodes. */
export function StudioNodeHeader({
  accent = "primary",
  hasError = false,
  icon: Icon,
  eyebrow,
  label,
  subtitle,
  badges,
  rightElement,
  monoLabel = false,
  isEditing = false,
  editValue = "",
  onEditValueChange,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
  onConfigure,
  configureTitle = "Configure Node",
  onDelete,
  deleteTitle = "Delete Node",
  alwaysShowDelete = false,
  editTitle = "Click to rename",
  onHeaderClick,
  headerClassName,
}: StudioNodeHeaderProps) {
  const tokens = ACCENT_MAP[hasError ? "destructive" : accent];
  const canEdit = Boolean(onStartEdit && onSaveEdit && onEditValueChange);
  const skipBlurSaveRef = React.useRef(false);

  return (
    <div
      className={cn(
        "px-3 py-2 border-b flex items-center justify-between gap-2 rounded-t-[10px] transition-colors duration-200",
        tokens.header,
        headerClassName,
      )}
      onClick={onHeaderClick}
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <div
          className={cn(
            "p-1 rounded-md border shrink-0 flex items-center justify-center",
            tokens.iconBox,
          )}
        >
          <Icon className="w-3.5 h-3.5" />
        </div>

        <div className="flex flex-col min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className={cn(
                "text-[9px] uppercase font-bold tracking-wider truncate",
                tokens.eyebrow,
              )}
            >
              {eyebrow}
            </span>
            {badges}
          </div>

          {isEditing && canEdit ? (
            <div
              className="nodrag nokey nowheel nopan mt-0.5"
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <LocalInput
                autoFocus
                className={cn(
                  "h-5 text-xs bg-background/80 px-1.5 py-0 font-semibold text-foreground flex-1 nodrag nokey nowheel nopan",
                  monoLabel && "font-mono",
                )}
                value={editValue}
                debounceMs={0}
                onChange={(e) => onEditValueChange?.(e.target.value)}
                onBlur={() => {
                  if (skipBlurSaveRef.current) {
                    skipBlurSaveRef.current = false;
                    return;
                  }
                  onSaveEdit?.();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Backspace" || e.key === "Delete") {
                    e.stopPropagation();
                    e.nativeEvent?.stopImmediatePropagation?.();
                  }
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.stopPropagation();
                    skipBlurSaveRef.current = true;
                    onSaveEdit?.();
                  }
                  if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    skipBlurSaveRef.current = true;
                    onCancelEdit?.();
                  }
                }}
              />
            </div>
          ) : (
            <span
              className={cn(
                "font-semibold text-xs text-foreground truncate leading-snug",
                monoLabel && "font-mono",
                canEdit &&
                  "cursor-pointer hover:opacity-80 transition-opacity nodrag",
              )}
              onClick={
                canEdit
                  ? (e) => {
                      e.stopPropagation();
                      onStartEdit?.();
                    }
                  : undefined
              }
              onDoubleClick={
                canEdit
                  ? (e) => {
                      e.stopPropagation();
                      onStartEdit?.();
                    }
                  : undefined
              }
              title={canEdit ? editTitle : label}
            >
              {label}
            </span>
          )}

          {subtitle && (
            <span className="text-[9px] font-mono text-muted-foreground truncate leading-tight mt-0.5">
              {subtitle}
            </span>
          )}
        </div>
      </div>

      {(rightElement || onConfigure || onDelete) && (
        <div
          className="flex items-center gap-1 shrink-0 nodrag"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {rightElement}
          {onConfigure && (
            <button
              type="button"
              className="p-1 rounded-md text-muted-foreground/70 hover:text-foreground hover:bg-black/10 dark:hover:bg-white/10 transition-all cursor-pointer shrink-0 nodrag"
              onClick={(e) => {
                e.stopPropagation();
                onConfigure();
              }}
              title={configureTitle}
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              className={cn(
                "p-1 rounded-md text-muted-foreground/70 hover:text-destructive hover:bg-destructive/10 transition-all cursor-pointer shrink-0 nodrag",
                !alwaysShowDelete && "opacity-0 group-hover:opacity-100",
              )}
              onClick={(e) => {
                e.stopPropagation();
                onDelete();
              }}
              title={deleteTitle}
            >
              <Trash className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
