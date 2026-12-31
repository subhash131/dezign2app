"use client";

import React, { useState, useEffect, useRef } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import { Id } from "@workspace/backend/_generated/dataModel";
import { useQueryState, parseAsStringEnum } from "nuqs";
import {
  BackendCanvasView,
  BackendNode,
  BackendEdge,
} from "@/types/canvas";
import {
  EndpointWithNode,
  EventWithNode,
  IdentityProviderWithNode,
  useBackendCanvasStore,
} from "@/lib/stores/backendCanvasStore";
import dynamic from "next/dynamic";
import { CanvasToolbar } from "./_components/CanvasToolbar";
const BackendCanvas = dynamic(
  () => import("./_components/BackendCanvas").then((m) => m.BackendCanvas),
  { ssr: false },
);
import { CreateCommitDialog } from "./_components/history/CreateCommitDialog";
import { VersionHistoryDrawer } from "./_components/history/VersionHistoryDrawer";
import { VersionPreviewBanner } from "./_components/history/VersionPreviewBanner";
import { PublishProjectDialog } from "@/components/project/PublishProjectDialog";
import { useCanvasKeyboardShortcuts } from "./_components/hooks/useCanvasKeyboardShortcuts";
import { CanvasWorkspaceSkeleton } from "@/components/loading-skeletons";
import { ArrowLeft, Globe, Copy } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@workspace/ui/components/button";
import { toast } from "sonner";
import { z } from "zod";
import {
  endpointSchema,
  publishedEventSchema,
  consumedEventSchema,
  identityProviderSchema,
} from "@workspace/canvas/schemas";
import { healEndpointPipelineStepImportPaths } from "@workspace/canvas";
import type { LangGraphSlimSummary } from "@workspace/canvas";
import { mergeLangGraphSummariesIntoNodes } from "@/lib/compiler/mergeLangGraphIntoNodes";
import { convexNodeToBackendNode } from "@/lib/stores/backendCanvas/utils";



export default function ProjectCanvasPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}): React.JSX.Element {
  const { projectId } = React.use(params);
  const router = useRouter();

  const [view, setView] = useQueryState<BackendCanvasView>(
    "view",
    parseAsStringEnum<BackendCanvasView>([
      "architecture",
      "sequence",
      "schema",
    ]).withDefault("architecture"),
  );

  const [commitDialogOpen, setCommitDialogOpen] = useState(false);
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const [previewVersionId, setPreviewVersionId] = useState<Id<"project_versions"> | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [isCloning, setIsCloning] = useState(false);

  // Synchronize store canvasView with query state
  const setStoreView = useBackendCanvasStore((s) => s.setView);
  React.useEffect(() => {
    setStoreView(view);
  }, [view, setStoreView]);

  React.useEffect(() => {
    const onAiSetView = (event: Event) => {
      if (!(event instanceof CustomEvent) || typeof event.detail !== "object" || !event.detail) {
        return;
      }
      const nextView = event.detail.view;
      if (
        (nextView === "architecture" || nextView === "schema" || nextView === "sequence") &&
        nextView !== view
      ) {
        setView(nextView);
      }
    };
    window.addEventListener("canvas:ai-set-view", onAiSetView);
    return () => window.removeEventListener("canvas:ai-set-view", onAiSetView);
  }, [view, setView]);

  // Enable global keyboard shortcuts (Ctrl+Z / Ctrl+Y) with input isolation
  useCanvasKeyboardShortcuts(true, view);

  // Fetch project basic info to show in toolbar
  const project = useQuery(api.projects.getProjectById, {
    projectId: projectId as Id<"projects">,
  });

  // If a non-owner accesses a published project via the editor route, redirect to the dedicated /preview route
  useEffect(() => {
    if (project && project.isReadOnly && project.isPublished) {
      router.replace(`/preview/${projectId}`);
    }
  }, [project, projectId, router]);

  const cloneProjectMutation = useMutation(api.projects.cloneProject);

  const handleCloneProject = async () => {
    try {
      setIsCloning(true);
      const newProjectId = await cloneProjectMutation({
        projectId: projectId as Id<"projects">,
      });
      toast.success("Project cloned successfully! Redirecting...");
      router.push(`/project/${newProjectId}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to clone project";
      toast.error(msg);
    } finally {
      setIsCloning(false);
    }
  };

  // Fetch preview version details if user clicked Preview in History Drawer
  const previewVersion = useQuery(
    api.canvas.getVersionById,
    previewVersionId ? { versionId: previewVersionId } : "skip",
  );

  const restoreVersion = useMutation(api.canvas.restoreProjectVersion);

  // Load preview snapshot into local canvas store in read-only mode
  useEffect(() => {
    if (previewVersion && previewVersion.snapshot) {
      const { snapshot } = previewVersion;
      const rawPreviewNodes: BackendNode[] = (snapshot.nodes || []).map(
        convexNodeToBackendNode,
      );

      const summaryMap: Record<string, LangGraphSlimSummary> = {};
      for (const g of snapshot.langgraphGraphs ?? []) {
        summaryMap[g.nodeId] = {
          nodeId: g.nodeId,
          inputChannels: g.inputChannels,
          stateChannels: g.stateChannels,
          outputChannels: g.outputChannels,
          memoryConfig: g.memoryConfig,
          summarySteps: [],
          summaryAgents: [],
        };
      }
      for (const s of snapshot.langgraphSteps ?? []) {
        const entry = summaryMap[s.nodeId] ?? {
          nodeId: s.nodeId,
          summarySteps: [],
          summaryAgents: [],
        };
        entry.summarySteps.push({
          id: s.stepId,
          name: s.name,
          type: s.type,
          hasUpdates: Boolean(s.stateUpdates && s.stateUpdates.length > 0),
        });
        summaryMap[s.nodeId] = entry;
      }
      for (const a of snapshot.langgraphAgents ?? []) {
        const entry = summaryMap[a.nodeId] ?? {
          nodeId: a.nodeId,
          summarySteps: [],
          summaryAgents: [],
        };
        entry.summaryAgents.push({
          id: a.agentId,
          name: a.name,
          hasUpdates: Boolean(a.stateUpdates && a.stateUpdates.length > 0),
          ...(a.responseFormat ? { responseFormat: a.responseFormat } : {}),
        });
        summaryMap[a.nodeId] = entry;
      }

      const previewNodes =
        Object.keys(summaryMap).length > 0
          ? mergeLangGraphSummariesIntoNodes(rawPreviewNodes, summaryMap)
          : rawPreviewNodes;

      const previewEdges: BackendEdge[] = (snapshot.edges || []).map((e) => ({
          id: e.edgeId,
          source: e.source,
          target: e.target,
          type: e.type as BackendEdge["type"],
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
          data: e.data,
          fractionalIndex: e.fractionalIndex,
          rulesVersion: e.rulesVersion,
        }));

      const fullEndpointSchema = endpointSchema.extend({ nodeId: z.string() });
      const fullEventSchema = z.union([
        publishedEventSchema.extend({
          nodeId: z.string(),
          variant: z.literal("publish"),
        }),
        consumedEventSchema.extend({
          nodeId: z.string(),
          variant: z.literal("consume"),
        }),
      ]);
      const fullIdentityProviderSchema = identityProviderSchema.extend({
        nodeId: z.string(),
      });

      const rawEndpoints = healEndpointPipelineStepImportPaths(
        (snapshot.endpoints || []).map((ep) => ({
          ...ep.data,
          nodeId: ep.nodeId,
          id: ep.endpointId,
        })),
        previewNodes,
      );
      const previewEndpoints: EndpointWithNode[] = z
        .array(fullEndpointSchema)
        .parse(rawEndpoints);

      const rawEvents = (snapshot.events || []).map((ev) => ({
          ...ev.data,
          nodeId: ev.nodeId,
          variant: ev.variant,
          id: ev.eventId,
        }));
      const previewEvents: EventWithNode[] = z
        .array(fullEventSchema)
        .parse(rawEvents);

      const rawProviders = (snapshot.identityProviders || []).map((p) => ({
          ...p.data,
          nodeId: p.nodeId,
          id: p.providerId,
        }));
      const previewProviders: IdentityProviderWithNode[] = z
        .array(fullIdentityProviderSchema)
        .parse(rawProviders);

      const store = useBackendCanvasStore.getState();
      store.setPreviewMode(true);
      store.setNodesAndEdges(
        previewNodes,
        previewEdges,
        previewEndpoints,
        previewEvents,
        previewProviders,
        projectId,
      );
    }
  }, [previewVersion, projectId]);

  // When exiting preview mode, reset store to trigger live Convex re-hydration
  const prevPreviewIdRef = useRef<Id<"project_versions"> | null>(null);
  useEffect(() => {
    if (prevPreviewIdRef.current && !previewVersionId) {
      useBackendCanvasStore.getState().reset(projectId);
    }
    prevPreviewIdRef.current = previewVersionId;
  }, [previewVersionId, projectId]);

  const handleRestoreFromPreview = async (): Promise<void> => {
    if (!previewVersionId || !previewVersion) return;

    try {
      setIsRestoring(true);
      const result = await restoreVersion({
        projectId: projectId as Id<"projects">,
        versionId: previewVersionId,
      });

      if (result) {
        toast.success(`Restored project to version v${result.restoredVersionNumber}`);
        setPreviewVersionId(null);
      }
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Failed to restore version";
      toast.error(errorMessage);
    } finally {
      setIsRestoring(false);
    }
  };

  if (project === undefined) {
    return <CanvasWorkspaceSkeleton />;
  }

  if (project === null) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-background text-foreground">
        <p className="text-muted-foreground text-sm">Project not found.</p>
        <Button asChild variant="outline" size="sm">
          <Link href="/projects" className="flex items-center gap-2">
            <ArrowLeft className="h-4 w-4" />
            Back to Projects
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full flex-1 min-h-0 overflow-hidden bg-background text-foreground select-none">
      {/* ========================================================================= */}
      {/* LAYER 1: CANVAS (BACKWARD) - 100% Fullscreen, Unaffected by UI changes    */}
      {/* ========================================================================= */}
      <div className="absolute inset-0 w-full h-full z-0 overflow-hidden">
        <BackendCanvas projectId={projectId} projectName={project.name} view={view} />
      </div>

      {/* ========================================================================= */}
      {/* LAYER 2: TOOLBAR OVERLAY (above shared sidebars, below dialogs/drawers)   */}
      {/* ========================================================================= */}
      <div className="absolute inset-0 w-full h-full z-30 pointer-events-none flex flex-col overflow-hidden">
        {/* Top Toolbar & Banners */}
        <div className="pointer-events-auto shrink-0">
          <CanvasToolbar
            projectName={project.name}
            projectId={projectId}
            view={view}
            setView={setView}
            onOpenCommit={() => setCommitDialogOpen(true)}
            onOpenHistory={() => setHistoryDrawerOpen(true)}
            isPublished={project.isPublished}
            onOpenPublish={() => setPublishDialogOpen(true)}
          />

          {previewVersion && (
            <VersionPreviewBanner
              versionNumber={previewVersion.versionNumber}
              title={previewVersion.title}
              onExitPreview={() => setPreviewVersionId(null)}
              onRestore={() => void handleRestoreFromPreview()}
              isRestoring={isRestoring}
            />
          )}
        </div>
      </div>

      {/* Modals & Overlays */}
      <PublishProjectDialog
        projectId={projectId as Id<"projects">}
        projectName={project.name}
        isOpen={publishDialogOpen}
        onClose={() => setPublishDialogOpen(false)}
        initialData={{
          description: project.description,
          category: project.category,
          tags: project.tags,
          isPublished: project.isPublished,
        }}
      />
      <CreateCommitDialog
        projectId={projectId}
        isOpen={commitDialogOpen}
        onClose={() => setCommitDialogOpen(false)}
      />
      <VersionHistoryDrawer
        projectId={projectId}
        isOpen={historyDrawerOpen}
        onClose={() => setHistoryDrawerOpen(false)}
        onPreviewVersion={(verId) => setPreviewVersionId(verId)}
      />
    </div>
  );
}
