"use client";

import React from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { CanvasWorkspaceSkeleton } from "@/components/loading-skeletons";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { Button } from "@workspace/ui/components/button";
import { useLangGraphStudioSync } from "./_hooks/useLangGraphStudioSync";

const ReactFlowProvider = dynamic(
  () => import("@xyflow/react").then((m) => m.ReactFlowProvider),
  { ssr: false },
);
const LangGraphStudioView = dynamic(
  () =>
    import("../../_components/backend-nodes/architecture-nodes/langgraph/LangGraphStudioView").then(
      (m) => m.LangGraphStudioView,
    ),
  { ssr: false },
);

export default function LangGraphStudioPage({
  params,
}: {
  params: Promise<{ projectId: string; nodeId: string }>;
}) {
  const { projectId, nodeId } = React.use(params);
  const router = useRouter();

  // Hydrate scoped LangGraph Studio state & resource catalog from Convex
  const { node, isLoading } = useLangGraphStudioSync(projectId, nodeId);

  const handleClose = () => {
    router.push(`/project/${projectId}`);
  };

  if (isLoading) {
    return <CanvasWorkspaceSkeleton statusLabel="Loading LangGraph Studio..." />;
  }

  if (!node) {
    return (
      <div className="w-screen h-screen flex flex-col items-center justify-center bg-background text-foreground gap-4">
        <h2 className="text-lg font-bold">LangGraph Agent Node Not Found</h2>
        <p className="text-sm text-muted-foreground">
          The node "{nodeId}" could not be found in this project.
        </p>
        <div className="flex items-center gap-3">
          <Button onClick={handleClose} variant="outline" className="gap-2">
            <ArrowLeft className="w-4 h-4" /> Return to Architecture Canvas
          </Button>
          <Button asChild variant="outline" className="gap-2">
            <Link href="/projects">
              Back to Projects
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <ReactFlowProvider>
      <LangGraphStudioView
        key={node.id}
        node={node}
        onClose={handleClose}
        projectId={projectId}
      />
    </ReactFlowProvider>
  );
}
