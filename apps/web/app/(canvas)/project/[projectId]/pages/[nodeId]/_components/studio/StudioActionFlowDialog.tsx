"use client";

import React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog";
import { Zap } from "lucide-react";
import type { UIEventItem } from "@workspace/canvas";
import { WebPageEventConfig } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/WebPageEventConfig";

export interface StudioActionFlowDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nodeId: string;
  action: UIEventItem | null;
}

export function StudioActionFlowDialog({
  open,
  onOpenChange,
  nodeId,
  action,
}: StudioActionFlowDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[760px] max-h-[88vh] flex flex-col p-0 gap-0 overflow-hidden font-sans border-border/80 shadow-2xl">
        <DialogHeader className="px-5 py-3.5 border-b border-border/60 bg-sidebar/70 shrink-0">
          <DialogTitle className="text-sm font-semibold flex items-center gap-2">
            <span className="p-1.5 rounded-md bg-amber-500/15 text-amber-500 border border-amber-500/30">
              <Zap className="w-3.5 h-3.5" />
            </span>
            <span>Action Flow &amp; Data Mapping</span>
            {action && (
              <span className="text-xs font-mono text-muted-foreground font-normal">
                ({action.name || action.event || action.id})
              </span>
            )}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Wire API calls, Zustand store mutations, transforms, navigation, and test simulations directly from Studio.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-6">
          {action ? (
            <WebPageEventConfig id={action.id} nodeId={nodeId} />
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
