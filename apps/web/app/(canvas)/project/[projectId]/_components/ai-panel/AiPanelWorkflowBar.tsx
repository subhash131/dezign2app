"use client";

import React from "react";
import { Check, ClipboardList, Compass, Hammer } from "lucide-react";
import { Badge } from "@workspace/ui/components/badge";
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";
import {
  AiWorkflowTab,
  ProjectPlanData,
  ProjectRequirementsData,
} from "./types";

interface AiPanelWorkflowBarProps {
  activeTab: AiWorkflowTab;
  onSelectTab: (tab: AiWorkflowTab) => void;
  requirements: ProjectRequirementsData;
  plan: ProjectPlanData;
  nodeCount?: number;
}

function getBuildStageSummary(planStatus: ProjectPlanData["status"], nodeCount: number): string {
  switch (planStatus) {
    case "approved":
      return "Stage 1";
    case "schema_built":
      return "Schema";
    case "schema_approved":
      return "Stage 2";
    case "nodes_built":
      return "Nodes";
    case "nodes_approved":
      return "Stage 3";
    case "edges_built":
      return "Done";
    default:
      return nodeCount > 0 ? `${nodeCount}` : "Build";
  }
}

export function AiPanelWorkflowBar({
  activeTab,
  onSelectTab,
  requirements,
  plan,
  nodeCount = 0,
}: AiPanelWorkflowBarProps) {
  const reqCount =
    requirements.functional.length +
    requirements.nonFunctional.length;
  const isReqDone = requirements.status === "confirmed";

  const isDesignReady = plan.content.trim().length > 0;
  const isDesignApproved =
    plan.status === "approved" ||
    plan.status === "schema_built" ||
    plan.status === "schema_approved" ||
    plan.status === "nodes_built" ||
    plan.status === "nodes_approved" ||
    plan.status === "edges_built";

  const isBuildDone = plan.status === "edges_built";

  const steps: Array<{
    id: AiWorkflowTab;
    num: string;
    label: string;
    meta?: string;
    done: boolean;
    activeState: boolean;
    icon: React.ReactNode;
  }> = [
    {
      id: "requirements",
      num: "1",
      label: "Specs",
      meta: reqCount > 0 ? `${reqCount}` : undefined,
      done: isReqDone,
      activeState: reqCount > 0 && !isReqDone,
      icon: isReqDone ? (
        <Check className="w-3 h-3 text-emerald-500 shrink-0" />
      ) : (
        <ClipboardList className="w-3 h-3 shrink-0" />
      ),
    },
    {
      id: "design",
      num: "2",
      label: "Design",
      meta: plan.status === "proposed" ? "Review" : undefined,
      done: isDesignApproved,
      activeState: isDesignReady && !isDesignApproved,
      icon: isDesignApproved ? (
        <Check className="w-3 h-3 text-emerald-500 shrink-0" />
      ) : (
        <Compass className="w-3 h-3 shrink-0" />
      ),
    },
    {
      id: "implement",
      num: "3",
      label: "Build",
      meta: getBuildStageSummary(plan.status, nodeCount) !== "Build"
        ? getBuildStageSummary(plan.status, nodeCount)
        : undefined,
      done: isBuildDone,
      activeState: isDesignApproved && !isBuildDone,
      icon: isBuildDone ? (
        <Check className="w-3 h-3 text-emerald-500 shrink-0" />
      ) : (
        <Hammer className="w-3 h-3 shrink-0" />
      ),
    },
  ];

  return (
    <div className="px-3 py-2 border-b border-sidebar-border/80 bg-sidebar shrink-0 select-none">
      <Tabs
        value={activeTab}
        onValueChange={(value) => onSelectTab(value as AiWorkflowTab)}
      >
        <TabsList className="w-full h-8 grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-muted/60 dark:bg-sidebar-accent/45 border border-sidebar-border/70">
          {steps.map((step) => {
            const selected = activeTab === step.id;
            return (
              <TabsTrigger
                key={step.id}
                value={step.id}
                className="h-full min-w-0 px-2 rounded-md text-[11px] font-medium gap-1.5 text-muted-foreground hover:text-sidebar-foreground border border-transparent data-[state=active]:bg-sidebar data-[state=active]:text-sidebar-foreground data-[state=active]:border-sidebar-border/80 data-[state=active]:shadow-xs transition-all"
              >
                {step.icon}
                <span className="truncate">
                  {step.num}. {step.label}
                </span>
                {!selected && !step.done && step.activeState && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-amber-400/90 shrink-0"
                    title="Draft in progress"
                  />
                )}
                {step.meta && (
                  <Badge
                    variant="secondary"
                    className="h-4 px-1 py-0 text-[9px] font-medium rounded-sm bg-sidebar-accent/80 text-muted-foreground border border-sidebar-border/60 tabular-nums shrink-0"
                  >
                    {step.meta}
                  </Badge>
                )}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </Tabs>
    </div>
  );
}
