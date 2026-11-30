"use client";

import React from "react";
import { Check, ClipboardList, Compass, Hammer } from "lucide-react";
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
    <div className="px-2.5 py-1.5 border-b border-sidebar-border bg-sidebar shrink-0 grid grid-cols-3 gap-1 select-none">
      {steps.map((step) => {
        const selected = activeTab === step.id;
        return (
          <button
            key={step.id}
            type="button"
            onClick={() => onSelectTab(step.id)}
            className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center justify-center gap-1 transition-colors border ${
              selected
                ? "bg-sidebar-accent text-sidebar-foreground border-sidebar-border shadow-xs"
                : "bg-transparent text-muted-foreground border-transparent hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
            }`}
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
              <span className="text-[9px] px-1 py-0 rounded bg-sidebar border border-sidebar-border/80 text-muted-foreground tabular-nums shrink-0">
                {step.meta}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
