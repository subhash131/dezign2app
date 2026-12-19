"use client";

import * as React from "react";
import { Collapsible as CollapsiblePrimitive } from "radix-ui";
import { ChevronRight } from "lucide-react";

import { cn } from "@workspace/ui/lib/utils";

function Trace({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="trace"
      className={cn("flex w-full flex-col gap-1 text-sm", className)}
      {...props}
    />
  );
}

function TraceCollapsible({
  className,
  ...props
}: React.ComponentProps<typeof CollapsiblePrimitive.Root>) {
  return (
    <CollapsiblePrimitive.Root
      data-slot="trace-collapsible"
      className={cn("group/trace-collapsible flex flex-col gap-1", className)}
      {...props}
    />
  );
}

function TraceCollapsibleTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof CollapsiblePrimitive.CollapsibleTrigger>) {
  return (
    <CollapsiblePrimitive.CollapsibleTrigger
      data-slot="trace-collapsible-trigger"
      className={cn(
        "flex w-full items-center gap-1.5 rounded-md text-left outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
        className,
      )}
      {...props}
    >
      <div className="min-w-0 flex-1">{children}</div>
      <ChevronRight className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]/trace-collapsible:rotate-90" />
    </CollapsiblePrimitive.CollapsibleTrigger>
  );
}

function TraceCollapsibleContent({
  className,
  ...props
}: React.ComponentProps<typeof CollapsiblePrimitive.CollapsibleContent>) {
  return (
    <CollapsiblePrimitive.CollapsibleContent
      data-slot="trace-collapsible-content"
      className={cn(
        "border-l border-border/70 ml-2 pl-4 py-1 text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap overflow-hidden",
        className,
      )}
      {...props}
    />
  );
}

function TraceLine({
  className,
  status,
  ...props
}: React.ComponentProps<"div"> & {
  status?: "running" | "done" | "error";
}) {
  return (
    <div
      data-slot="trace-line"
      data-status={status}
      className={cn(
        "flex min-w-0 items-center gap-2 py-0.5 text-sm text-muted-foreground",
        status === "running" && "text-foreground",
        status === "error" && "text-destructive",
        className,
      )}
      {...props}
    />
  );
}

function TraceIcon({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="trace-icon"
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-3.5",
        className,
      )}
      {...props}
    />
  );
}

function TraceTitle({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="trace-title"
      className={cn("font-medium leading-none truncate", className)}
      {...props}
    />
  );
}

function TraceDescription({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="trace-description"
      className={cn("text-xs text-muted-foreground/80 tabular-nums shrink-0", className)}
      {...props}
    />
  );
}

export {
  Trace,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
  TraceLine,
  TraceIcon,
  TraceTitle,
  TraceDescription,
};
