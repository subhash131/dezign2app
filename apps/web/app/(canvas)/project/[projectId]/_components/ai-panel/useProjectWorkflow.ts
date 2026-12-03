"use client";

import { useState, useCallback, useMemo, useEffect } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import { toast } from "sonner";
import {
  AiWorkflowTab,
  PersistedPlanStatus,
  ProjectPhaseSummary,
  ProjectPlanData,
  ProjectRequirementsData,
  ProjectRequirementsStatus,
} from "./types";

interface UseProjectWorkflowOptions {
  projectId: string;
}

function getPhaseStorageKey(projectId: string): string {
  return `dezign2app:activePhase:${projectId}`;
}

export function useProjectWorkflow({ projectId }: UseProjectWorkflowOptions) {
  const [activeTab, setActiveTab] = useState<AiWorkflowTab>("implement");
  const [activePhase, setActivePhaseState] = useState<number>(() => {
    if (typeof window === "undefined" || !projectId) return 1;
    const saved = window.localStorage.getItem(getPhaseStorageKey(projectId));
    const parsed = saved ? Number(saved) : 1;
    return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1;
  });
  const [isSavingSpecs, setIsSavingSpecs] = useState(false);
  const [isCreatingPhase, setIsCreatingPhase] = useState(false);

  const rawPhases = useQuery(
    api.requirements.listPhases,
    projectId ? { projectId } : "skip",
  );

  const upsertRequirementsMutation = useMutation(api.requirements.upsert);
  const upsertPlanMutation = useMutation(api.requirements.upsertPlan);
  const clearPlanMutation = useMutation(api.requirements.clearPlan);
  const createPhaseMutation = useMutation(api.requirements.createPhase);
  const renamePhaseMutation = useMutation(api.requirements.renamePhase);

  const phases: ProjectPhaseSummary[] = useMemo(() => {
    if (!rawPhases || rawPhases.length === 0) {
      return [
        {
          phase: 1,
          reqStatus: "pending",
          functional: [],
          nonFunctional: [],
          assumptions: [],
          planStatus: "none",
          planContent: "",
        },
      ];
    }
    return rawPhases;
  }, [rawPhases]);

  const setActivePhase = useCallback(
    (phase: number) => {
      const normalized = Number.isFinite(phase) && phase >= 1 ? Math.floor(phase) : 1;
      setActivePhaseState(normalized);
      if (typeof window !== "undefined" && projectId) {
        window.localStorage.setItem(getPhaseStorageKey(projectId), String(normalized));
      }
    },
    [projectId],
  );

  useEffect(() => {
    if (!rawPhases || rawPhases.length === 0) return;
    if (!rawPhases.some((p) => p.phase === activePhase)) {
      setActivePhase(rawPhases[rawPhases.length - 1]?.phase ?? 1);
    }
  }, [rawPhases, activePhase, setActivePhase]);

  const currentPhaseSummary = useMemo(
    () => phases.find((p) => p.phase === activePhase) ?? phases[0]!,
    [phases, activePhase],
  );

  const priorPhases: ProjectPhaseSummary[] = useMemo(
    () =>
      phases.filter(
        (p) =>
          p.phase < activePhase &&
          (p.functional.length > 0 ||
            p.nonFunctional.length > 0 ||
            p.planContent.trim().length > 0),
      ),
    [phases, activePhase],
  );

  const requirements: ProjectRequirementsData = useMemo(
    () => ({
      phase: currentPhaseSummary.phase,
      phaseLabel: currentPhaseSummary.phaseLabel,
      functional: currentPhaseSummary.functional,
      nonFunctional: currentPhaseSummary.nonFunctional,
      assumptions: currentPhaseSummary.assumptions,
      status: currentPhaseSummary.reqStatus,
      updatedAt: currentPhaseSummary.updatedAt,
    }),
    [currentPhaseSummary],
  );

  const plan: ProjectPlanData = useMemo(
    () => ({
      phase: currentPhaseSummary.phase,
      content: currentPhaseSummary.planContent,
      status: currentPhaseSummary.planStatus,
      updatedAt: currentPhaseSummary.updatedAt,
    }),
    [currentPhaseSummary],
  );

  const isWorkflowLoaded = rawPhases !== undefined;

  const createNewPhase = useCallback(
    async (phaseLabel?: string): Promise<number | null> => {
      if (!projectId) return null;
      const trimmedLabel = phaseLabel?.trim() || undefined;
      setIsCreatingPhase(true);
      try {
        const nextPhase = await createPhaseMutation({
          projectId,
          phaseLabel: trimmedLabel,
        });
        setActivePhase(nextPhase);
        setActiveTab("requirements");
        toast.success(
          trimmedLabel
            ? `Started Phase ${nextPhase} · ${trimmedLabel}`
            : `Started Phase ${nextPhase}`,
        );
        return nextPhase;
      } catch (err) {
        console.error("[useProjectWorkflow] Failed to create phase:", err);
        toast.error("Failed to create new phase");
        return null;
      } finally {
        setIsCreatingPhase(false);
      }
    },
    [projectId, createPhaseMutation, setActivePhase],
  );

  const renamePhase = useCallback(
    async (phase: number, phaseLabel: string): Promise<boolean> => {
      if (!projectId) return false;
      try {
        await renamePhaseMutation({
          projectId,
          phase,
          phaseLabel,
        });
        return true;
      } catch (err) {
        console.error("[useProjectWorkflow] Failed to rename phase:", err);
        toast.error("Failed to rename phase");
        return false;
      }
    },
    [projectId, renamePhaseMutation],
  );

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
          phase: activePhase,
          phaseLabel: requirements.phaseLabel,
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
    [projectId, activePhase, requirements.phaseLabel, upsertRequirementsMutation],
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
              : [`Phase ${activePhase} architecture defined via approved design specification`];
          await upsertRequirementsMutation({
            projectId,
            phase: activePhase,
            phaseLabel: requirements.phaseLabel,
            functional: fallbackFunctional,
            nonFunctional: requirements.nonFunctional,
            assumptions: requirements.assumptions,
            status: "confirmed",
          });
        }
        await upsertPlanMutation({
          projectId,
          phase: activePhase,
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
    [
      projectId,
      activePhase,
      requirements,
      upsertPlanMutation,
      upsertRequirementsMutation,
    ],
  );

  const clearPlan = useCallback(async (): Promise<boolean> => {
    if (!projectId) return false;
    setIsSavingSpecs(true);
    try {
      await clearPlanMutation({
        projectId,
        phase: activePhase,
      });
      toast.success(`Cleared Phase ${activePhase} architecture design`);
      return true;
    } catch (err) {
      console.error("[useProjectWorkflow] Failed to clear design plan:", err);
      toast.error("Failed to delete design plan");
      return false;
    } finally {
      setIsSavingSpecs(false);
    }
  }, [projectId, activePhase, clearPlanMutation]);

  return {
    activeTab,
    setActiveTab,
    activePhase,
    setActivePhase,
    phases,
    priorPhases,
    createNewPhase,
    renamePhase,
    isCreatingPhase,
    requirements,
    plan,
    isWorkflowLoaded,
    isSavingSpecs,
    saveRequirements,
    savePlan,
    clearPlan,
  };
}
