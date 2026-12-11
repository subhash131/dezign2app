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
  children: React.ReactNode;
}

export const SocketIoCollapsibleGroup: React.FC<SocketIoCollapsibleGroupProps> = ({
  title,
  subtitle,
  icon,
  activeCount = 0,
  defaultOpen = false,
  children,
}) => {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="rounded-lg border border-border/50 bg-background/40 overflow-hidden nodrag">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="w-full flex items-center justify-between gap-2 px-2.5 py-2 text-left hover:bg-muted/40 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {open ? (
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
        {activeCount > 0 && (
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
      {open && (
        <div className="px-2.5 pb-2.5 pt-1.5 border-t border-border/40 flex flex-col gap-2.5">
          {children}
        </div>
      )}
    </div>
  );
};
