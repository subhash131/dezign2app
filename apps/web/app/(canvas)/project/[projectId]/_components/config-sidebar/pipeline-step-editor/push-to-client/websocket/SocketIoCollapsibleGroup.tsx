"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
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
