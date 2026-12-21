"use client";

import React from "react";
import type { PageSection } from "@/types/canvas";
import { SectionLocalHooksSection } from "./SectionLocalHooksSection";

export interface SectionHooksTabProps {
  nodeId?: string;
  section?: PageSection;
  onUpdateSection?: (changes: Partial<PageSection>) => void;
}

export const SectionHooksTab: React.FC<SectionHooksTabProps> = ({
  nodeId,
  section,
  onUpdateSection,
}) => {
  if (!nodeId || !section || !onUpdateSection) return null;

  return (
    <div className="flex flex-col gap-4 p-4 overflow-y-auto max-h-[calc(100vh-200px)]">
      <SectionLocalHooksSection
        nodeId={nodeId}
        section={section}
        onUpdateSection={onUpdateSection}
      />
    </div>
  );
};
