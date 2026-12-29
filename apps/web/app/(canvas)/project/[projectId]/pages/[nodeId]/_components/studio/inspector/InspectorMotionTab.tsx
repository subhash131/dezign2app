"use client";

import React from "react";
import type { MotionPreset, StudioNode } from "@workspace/canvas";
import { LocalInput } from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/common/LocalInput";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import { InspectorSelect } from "./InspectorSelect";

interface InspectorMotionTabProps {
  selectedNode: StudioNode;
  onUpdateNode: (nodeId: string, patch: Partial<StudioNode>) => void;
}

export function InspectorMotionTab({
  selectedNode,
  onUpdateNode,
}: InspectorMotionTabProps) {
  const motion: MotionPreset = selectedNode.motionPreset || {
    preset: "none",
    durationMs: 250,
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label className="text-[11px]">Framer Motion Preset</Label>
        <InspectorSelect
          value={motion.preset}
          onValueChange={(val) =>
            onUpdateNode(selectedNode.id, {
              motionPreset: {
                ...motion,
                preset: val as MotionPreset["preset"],
              },
            })
          }
          options={[
            { value: "none", label: "None (Static)" },
            { value: "fade", label: "Fade In" },
            { value: "slide-up", label: "Slide Up" },
            { value: "slide-down", label: "Slide Down" },
            { value: "slide-left", label: "Slide Left" },
            { value: "slide-right", label: "Slide Right" },
            { value: "scale", label: "Scale Pop" },
            { value: "hover-lift", label: "Hover Lift" },
            { value: "spring", label: "Spring" },
          ]}
        />
      </div>

      {motion.preset !== "none" && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">Duration (ms)</Label>
              <LocalInput
                type="number"
                min={50}
                max={3000}
                step={50}
                value={motion.durationMs ?? 250}
                onChange={(e) =>
                  onUpdateNode(selectedNode.id, {
                    motionPreset: {
                      ...motion,
                      durationMs: Number(e.target.value) || 250,
                    },
                  })
                }
                className="h-7 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">Delay (ms)</Label>
              <LocalInput
                type="number"
                min={0}
                max={2000}
                step={50}
                value={motion.delayMs ?? 0}
                onChange={(e) =>
                  onUpdateNode(selectedNode.id, {
                    motionPreset: {
                      ...motion,
                      delayMs: Number(e.target.value) || 0,
                    },
                  })
                }
                className="h-7 text-xs font-mono"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <Label className="text-xs">AnimatePresence Exit</Label>
            <Switch
              checked={Boolean(motion.animatePresence)}
              onCheckedChange={(v) =>
                onUpdateNode(selectedNode.id, {
                  motionPreset: { ...motion, animatePresence: v },
                })
              }
            />
          </div>
        </>
      )}
    </div>
  );
}
