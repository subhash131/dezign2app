"use client";

import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@workspace/ui/lib/utils";
import { Button } from "@workspace/ui/components/button";

export type AttachmentState = "idle" | "uploading" | "processing" | "error" | "done";
export type AttachmentSize = "default" | "sm" | "xs";
export type AttachmentOrientation = "horizontal" | "vertical";

const AttachmentContext = React.createContext<{
  state: AttachmentState;
  size: AttachmentSize;
  orientation: AttachmentOrientation;
}>({
  state: "done",
  size: "default",
  orientation: "horizontal",
});

const attachmentVariants = cva(
  "group/attachment relative flex rounded-lg border bg-card text-card-foreground transition-colors",
  {
    variants: {
      size: {
        default: "gap-2.5 p-2.5 text-xs",
        sm: "gap-2 p-2 text-xs",
        xs: "gap-1.5 px-2 py-1 text-[11px]",
      },
      orientation: {
        horizontal: "flex-row items-center",
        vertical: "flex-col items-start",
      },
      state: {
        idle: "border-border",
        uploading: "border-border",
        processing: "border-border",
        error: "border-destructive/50 bg-destructive/5 text-destructive",
        done: "border-border",
      },
    },
    defaultVariants: {
      size: "default",
      orientation: "horizontal",
      state: "done",
    },
  },
);

function Attachment({
  className,
  state = "done",
  size = "default",
  orientation = "horizontal",
  ...props
}: React.ComponentProps<"div"> & {
  state?: AttachmentState;
  size?: AttachmentSize;
  orientation?: AttachmentOrientation;
}) {
  return (
    <AttachmentContext.Provider value={{ state, size, orientation }}>
      <div
        data-slot="attachment"
        data-state={state}
        data-size={size}
        data-orientation={orientation}
        className={cn(attachmentVariants({ size, orientation, state }), className)}
        {...props}
      />
    </AttachmentContext.Provider>
  );
}

const attachmentMediaVariants = cva(
  "relative flex shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        icon: "size-8",
        image: "size-10 [&_img]:size-full [&_img]:object-cover",
      },
    },
    defaultVariants: {
      variant: "icon",
    },
  },
);

function AttachmentMedia({
  className,
  variant = "icon",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof attachmentMediaVariants>) {
  return (
    <div
      data-slot="attachment-media"
      data-variant={variant}
      className={cn(attachmentMediaVariants({ variant }), className)}
      {...props}
    />
  );
}

function AttachmentContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="attachment-content"
      className={cn("flex min-w-0 flex-1 flex-col gap-0.5", className)}
      {...props}
    />
  );
}

function AttachmentTitle({ className, ...props }: React.ComponentProps<"div">) {
  const { state } = React.useContext(AttachmentContext);
  const isInProgress = state === "uploading" || state === "processing";
  return (
    <div
      data-slot="attachment-title"
      className={cn(
        "truncate font-medium leading-tight",
        isInProgress && "animate-pulse",
        className,
      )}
      {...props}
    />
  );
}

function AttachmentDescription({ className, ...props }: React.ComponentProps<"div">) {
  const { state } = React.useContext(AttachmentContext);
  return (
    <div
      data-slot="attachment-description"
      className={cn(
        "truncate text-[11px] leading-tight",
        state === "error" ? "text-destructive/90" : "text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

function AttachmentActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="attachment-actions"
      className={cn("relative z-10 flex shrink-0 items-center gap-1", className)}
      {...props}
    />
  );
}

function AttachmentAction({
  className,
  size = "icon-xs",
  variant = "ghost",
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      data-slot="attachment-action"
      size={size}
      variant={variant}
      className={cn("relative z-10", className)}
      {...props}
    />
  );
}

function AttachmentTrigger({
  className,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> & {
  asChild?: boolean;
}) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      data-slot="attachment-trigger"
      type={asChild ? undefined : "button"}
      className={cn(
        "absolute inset-0 z-0 rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
      {...props}
    />
  );
}

function AttachmentGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="attachment-group"
      className={cn(
        "flex w-full snap-x snap-mandatory items-center gap-2 overflow-x-auto pb-1",
        className,
      )}
      {...props}
    />
  );
}

export {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
};
