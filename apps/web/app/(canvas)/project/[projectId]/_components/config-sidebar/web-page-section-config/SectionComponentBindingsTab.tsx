"use client";

import React, { useState, useMemo } from "react";
import {
  Plus,
  Sparkles,
} from "lucide-react";
import {
  PageSection,
  SectionComponentBinding,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import { Card } from "@workspace/ui/components/card";
import { GenerateFormFromEndpointDialog } from "../web-page-component-config";
import { WebPageComponentConfig } from "../WebPageComponentConfig";

export interface SectionComponentBindingsTabProps {
  nodeId?: string;
  section?: PageSection;
  onUpdateSection?: (changes: Partial<PageSection>) => void;
}

export const SectionComponentBindingsTab: React.FC<SectionComponentBindingsTabProps> = ({
  nodeId,
  section,
  onUpdateSection,
}) => {
  const [generateDialogOpen, setGenerateDialogOpen] = useState(false);

  const componentBindings = useMemo(
    () => section?.componentBindings || [],
    [section?.componentBindings],
  );

  const handleAddComponent = () => {
    if (!section || !onUpdateSection) return;
    const newId = `comp-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;

    const realActions = (section.actions || []).filter(
      (a) => a.name !== "pageLoad" && a.name !== "init",
    );
    const chosenAction = realActions[0];
    const nextIndex = componentBindings.length + 1;
    const defaultName = `Button${nextIndex > 1 ? nextIndex : ""}`;

    const newBinding: SectionComponentBinding = {
      id: newId,
      name: defaultName,
      componentType: "button",
      label: defaultName,
      variant: "default",
      actionId: chosenAction?.id,
      actionName: chosenAction?.name,
      triggerEvent: "click",
    };

    onUpdateSection({
      componentBindings: [...componentBindings, newBinding],
    });
  };

  return (
    <div className="flex-1 flex flex-col p-4 gap-4 overflow-y-auto font-sans text-xs">
      {/* Full Section UI Preview, Elements Tree & Prop Mapping */}
      {componentBindings.length === 0 ? (
        <Card className="border-dashed border-border/60 p-8 text-center flex flex-col items-center justify-center gap-3">
          <div className="w-10 h-10 rounded-full bg-purple-500/10 text-purple-500 flex items-center justify-center">
            <Sparkles size={18} />
          </div>
          <div className="space-y-1">
            <div className="text-xs font-semibold text-foreground">No UI Components Configured</div>
            <p className="text-[11px] text-muted-foreground max-w-xs">
              Add a button, input, or card to link user interactions with section actions and Zustand store data.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              onClick={() => setGenerateDialogOpen(true)}
              className="h-8 gap-1.5 bg-purple-600 hover:bg-purple-700 text-white cursor-pointer font-medium"
            >
              <Sparkles size={12} />
              <span>Auto-Generate from Endpoint</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={handleAddComponent}
              className="h-8 gap-1.5 border-purple-500/30 text-purple-600 dark:text-purple-400 hover:bg-purple-500/10 cursor-pointer"
            >
              <Plus size={12} />
              <span>Create Empty Component</span>
            </Button>
          </div>
        </Card>
      ) : nodeId && section ? (
        <WebPageComponentConfig
          key={section.id}
          id={section.id}
          nodeId={nodeId}
          sectionId={section.id}
          sectionMode
          embedded
        />
      ) : null}

      {nodeId && section && generateDialogOpen && (
        <GenerateFormFromEndpointDialog
          open={generateDialogOpen}
          onOpenChange={setGenerateDialogOpen}
          nodeId={nodeId}
          sectionId={section.id}
          onSuccess={() => {
            setGenerateDialogOpen(false);
          }}
        />
      )}
    </div>
  );
};

export default SectionComponentBindingsTab;
