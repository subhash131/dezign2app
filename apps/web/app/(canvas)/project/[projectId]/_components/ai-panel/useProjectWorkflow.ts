"use client";

import { useState, useCallback, useMemo } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import { toast } from "sonner";
import {
  AiWorkflowTab,
  PersistedPlanStatus,
  ProjectPlanData,
  ProjectRequirementsData,
  ProjectRequirementsStatus,
} from "./types";

interface UseProjectWorkflowOptions {
  projectId: string;
}

export function useProjectWorkflow({ projectId }: UseProjectWorkflowOptions) {
  const [activeTab, setActiveTab] = useState<AiWorkflowTab>("implement");
  const [isSavingSpecs, setIsSavingSpecs] = useState(false);

  const rawRequirements = useQuery(
    api.requirements.get,
    projectId ? { projectId } : "skip",
  );
  const rawPlan = useQuery(
    api.requirements.getPlan,
    projectId ? { projectId } : "skip",
  );

  const upsertRequirementsMutation = useMutation(api.requirements.upsert);
  const upsertPlanMutation = useMutation(api.requirements.upsertPlan);

  const requirements: ProjectRequirementsData = useMemo(
    () => ({
      functional: rawRequirements?.functional ?? [],
      nonFunctional: rawRequirements?.nonFunctional ?? [],
      assumptions: rawRequirements?.assumptions ?? [],
      status: rawRequirements?.status ?? "pending",
      updatedAt: rawRequirements?.updatedAt,
    }),
    [rawRequirements],
  );

  const plan: ProjectPlanData = useMemo(
    () => ({
      content: rawPlan?.content ?? "",
      status: rawPlan?.status ?? "none",
      updatedAt: rawPlan?.updatedAt,
    }),
    [rawPlan],
  );

  const isWorkflowLoaded = rawRequirements !== undefined && rawPlan !== undefined;

  const saveRequirements = useCallback(
    async (input: {
      functional: string[];
      nonFunctional: string[];
      assumptions: string[];
      status: ProjectRequirementsStatus;
    }): Promise<boolean> => {
      if (!projectId) return false;
      setIsSavingSpecs(true);
      try {
        await upsertRequirementsMutation({
          projectId,
          functional: input.functional.map((s) => s.trim()).filter(Boolean),
          nonFunctional: input.nonFunctional.map((s) => s.trim()).filter(Boolean),
          assumptions: input.assumptions.map((s) => s.trim()).filter(Boolean),
          status: input.status,
        });
        return true;
      } catch (err) {
        console.error("[useProjectWorkflow] Failed to save requirements:", err);
        toast.error("Failed to save requirements");
        return false;
      } finally {
        setIsSavingSpecs(false);
      }
    },
    [projectId, upsertRequirementsMutation],
  );

  const savePlan = useCallback(
    async (input: {
      content: string;
      status: PersistedPlanStatus;
      ensureRequirementsConfirmed?: boolean;
    }): Promise<boolean> => {
      if (!projectId) return false;
      setIsSavingSpecs(true);
      try {
        if (input.ensureRequirementsConfirmed && requirements.status !== "confirmed") {
          const fallbackFunctional =
            requirements.functional.length > 0
              ? requirements.functional
              : ["System architecture defined via approved design specification"];
          await upsertRequirementsMutation({
            projectId,
            functional: fallbackFunctional,
            nonFunctional: requirements.nonFunctional,
            assumptions: requirements.assumptions,
            status: "confirmed",
          });
        }
        await upsertPlanMutation({
          projectId,
          content: input.content,
          status: input.status,
        });
        return true;
      } catch (err) {
        console.error("[useProjectWorkflow] Failed to save design plan:", err);
        toast.error("Failed to update design plan");
        return false;
      } finally {
        setIsSavingSpecs(false);
      }
    },
    [projectId, requirements, upsertPlanMutation, upsertRequirementsMutation],
  );

  return {
    activeTab,
    setActiveTab,
    requirements,
    plan,
    isWorkflowLoaded,
    isSavingSpecs,
    saveRequirements,
    savePlan,
  };
}
