"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronRight, Info } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover";
import { cn } from "@workspace/ui/lib/utils";

export interface SocketIoCollapsibleGroupProps {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  activeCount?: number;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  infoTitle?: string;
  infoContent?: React.ReactNode;
  titleAccessory?: React.ReactNode;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
}

export const SocketIoCollapsibleGroup: React.FC<SocketIoCollapsibleGroupProps> = ({
  title,
  subtitle,
  icon,
  activeCount = 0,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  disabled = false,
  infoTitle,
  infoContent,
  titleAccessory,
  headerRight,
  children,
}) => {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isOpen = !disabled && (controlledOpen ?? uncontrolledOpen);

  const toggleOpen = () => {
    if (disabled) return;
    const next = !(controlledOpen ?? uncontrolledOpen);
    if (controlledOpen === undefined) {
      setUncontrolledOpen(next);
    }
    onOpenChange?.(next);
  };

  return (
    <div className="rounded-lg border border-border/50 bg-background/40 overflow-hidden nodrag">
      <div className="w-full flex items-center justify-between gap-1.5 px-2.5 py-2 hover:bg-muted/40 transition-colors">
        <button
          type="button"
          disabled={disabled}
          onClick={toggleOpen}
          className={cn(
            "flex-1 flex items-center justify-between gap-2 min-w-0 text-left",
            disabled ? "cursor-default opacity-60" : "cursor-pointer",
          )}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {isOpen ? (
              <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            )}
            {icon && <span className="shrink-0">{icon}</span>}
            <div className="flex flex-col min-w-0">
              <span className="text-[10.5px] font-semibold text-foreground truncate">
                {title}
              </span>
              {subtitle && (
                <span className="text-[9px] text-muted-foreground truncate">
                  {subtitle}
                </span>
              )}
            </div>
          </div>
          {!disabled && activeCount > 0 && (
            <span
              className={cn(
                "text-[9px] font-mono px-1.5 py-0.5 rounded-full border shrink-0",
                "bg-primary/10 text-primary border-primary/20",
              )}
            >
              {activeCount} active
            </span>
          )}
        </button>
        {infoContent && (
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={`Explain ${title}`}
                title={infoTitle || `When to use ${title}`}
                className="inline-flex items-center justify-center rounded-full text-muted-foreground/70 hover:text-foreground transition-colors cursor-pointer nodrag shrink-0"
              >
                <Info className="w-3 h-3" />
              </button>
            </PopoverTrigger>
            <PopoverContent side="right" align="start" className="w-72 p-3 gap-2 text-xs">
              {infoTitle && (
                <div className="font-semibold text-foreground text-[11px]">{infoTitle}</div>
              )}
              {infoContent}
            </PopoverContent>
          </Popover>
        )}
        {titleAccessory && <span className="shrink-0 flex items-center">{titleAccessory}</span>}
        {headerRight && <div className="flex items-center gap-1.5 shrink-0">{headerRight}</div>}
      </div>
      {isOpen && (
        <div className="px-2.5 pb-2.5 pt-1.5 border-t border-border/40 flex flex-col gap-2.5">
          {children}
        </div>
      )}
    </div>
  );
};
