import React from "react";
import { Info } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover";
import { cn } from "@workspace/ui/lib/utils";

interface ToolInfoButtonProps {
  title: string;
  ariaLabel: string;
  children: React.ReactNode;
  iconClassName?: string;
  buttonClassName?: string;
}

/**
 * Clickable info ("i") popover button for explaining LangGraph Tool settings.
 */
export function ToolInfoButton({
  title,
  ariaLabel,
  children,
  iconClassName = "w-3.5 h-3.5",
  buttonClassName,
}: ToolInfoButtonProps) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={ariaLabel}
          title={title}
          className={cn(
            "inline-flex items-center justify-center rounded-full p-0.5 text-muted-foreground/70 hover:text-foreground hover:bg-muted/40 transition-colors cursor-pointer nodrag shrink-0",
            buttonClassName,
          )}
        >
          <Info className={iconClassName} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="start"
        className="w-80 p-3 gap-2 text-xs z-[110]"
      >
        <div className="font-semibold text-foreground text-[11px]">{title}</div>
        <div className="flex flex-col gap-1.5 text-[11px] text-muted-foreground leading-relaxed">
          {children}
        </div>
      </PopoverContent>
    </Popover>
  );
}
