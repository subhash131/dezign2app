"use client";

import React from "react";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { BackendNode, Parameter } from "@/types/canvas";
import { syncRouteWithUpdatedPathParams } from "@workspace/canvas";
import { NodeDeletionDialog } from "@/app/(canvas)/project/[projectId]/_components/NodeDeletionDialog";
import {
  WebPageHeaderSection,
  useWebPageConnectedContext,
  useWebPageApiParameters,
  useWebPageRename,
} from "./web-page-config";
import { WebPageLocalHooksSection } from "./web-page-config/WebPageLocalHooksSection";

const WebPageConfigContent = ({
  id,
  nodeId,
  node,
}: {
  id: string;
  nodeId: string;
  node: NonNullable<ReturnType<typeof useBackendCanvasStore.getState>["nodes"][0]>;
}) => {
  const allNodes = useBackendCanvasStore((s) => s.nodes);
  const allEdges = useBackendCanvasStore((s) => s.edges);
  const allEndpoints = useBackendCanvasStore((s) => s.endpoints);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);

  const resolvedProjectId: string =
    id ||
    (typeof window !== "undefined"
      ? window.location.pathname.split("/project/")[1]?.split("/")[0] ?? ""
      : "");

  const data = node.data;

  const updateData = (changes: Partial<BackendNode["data"]>) => {
    updateNode(nodeId, { data: { ...data, ...changes } });
  };

  const isLayout = Boolean(data.isLayout || data.label?.trim().toLowerCase() === "layout");

  // 1. Resolve connected WebApp, isProtected & connected service endpoint
  const { connectedWebApp, isProtected, connectedEndpoint } =
    useWebPageConnectedContext({
      nodeId,
      data,
      allNodes,
      allEdges,
      allEndpoints,
    });

  // 2. Resolve path/query params
  const {
    effectivePathParams,
    effectiveQueryParams,
  } = useWebPageApiParameters({
    data,
    connectedEndpoint,
    isProtected,
  });

  // Auto-persist dynamic path params (e.g. [id]) and query params into node data
  React.useEffect(() => {
    let changed = false;
    const updates: Partial<BackendNode["data"]> = {};

    if (effectivePathParams.length > (data.pathParams || []).length) {
      updates.pathParams = effectivePathParams;
      changed = true;
    }
    if (effectiveQueryParams.length > (data.queryParams || []).length) {
      updates.queryParams = effectiveQueryParams;
      changed = true;
    }

    if (changed) {
      updateData(updates);
    }
  }, [effectivePathParams, effectiveQueryParams, data.pathParams, data.queryParams]);

  // Auto-synchronize route label with effectivePathParams (e.g. route "c" + param "id" -> "/c/[id]")
  React.useEffect(() => {
    if (isLayout || !data.label) return;
    const syncedRoute = syncRouteWithUpdatedPathParams({
      currentRoute: data.label,
      oldPathParams: data.pathParams || [],
      newPathParams: effectivePathParams,
      isLayout,
    });

    if (syncedRoute !== data.label) {
      updateData({ label: syncedRoute });
    }
  }, [data.label, effectivePathParams, isLayout, data.pathParams]);

  // Auto-clean any default or stale auth headers stored on page data
  React.useEffect(() => {
    if (data.headers && data.headers.length > 0) {
      const hasAuth = data.headers.some(
        (h: Parameter) =>
          h.name?.toLowerCase() === "authorization" ||
          h.id === "auth-bearer-header" ||
          h.id?.startsWith("auth-"),
      );
      if (hasAuth) {
        const cleaned = data.headers.filter(
          (h: Parameter) =>
            h.name?.toLowerCase() !== "authorization" &&
            h.id !== "auth-bearer-header" &&
            !h.id?.startsWith("auth-"),
        );
        updateData({ headers: cleaned });
      }
    }
  }, [data.headers]);

  // 3. Page Rename Validation & Dialog
  const {
    renameDialogOpen,
    setRenameDialogOpen,
    pendingRename,
    setPendingRename,
    handleRequestRename,
    handleConfirmRename,
  } = useWebPageRename({
    nodeId,
    data,
    updateData,
    connectedWebApp,
    allNodes,
    allEdges,
  });

  const handleUpdatePathParams = (newPathParams: Parameter[]) => {
    const currentRoute = data.label || "/";
    const nextRoute = syncRouteWithUpdatedPathParams({
      currentRoute,
      oldPathParams: effectivePathParams,
      newPathParams,
      isLayout,
    });

    const updates: Partial<BackendNode["data"]> = {
      pathParams: newPathParams,
    };

    if (nextRoute !== currentRoute) {
      updates.label = nextRoute;
    }

    updateData(updates);
  };

  return (
    <div className="flex flex-col font-sans text-foreground">
      {/* Route Config Only */}
      <WebPageHeaderSection
        label={data.label}
        onRequestRename={handleRequestRename}
        isLayout={isLayout}
        effectivePathParams={effectivePathParams}
        effectiveQueryParams={effectiveQueryParams}
        onUpdatePathParams={handleUpdatePathParams}
        onUpdateQueryParams={(queryParams) => updateData({ queryParams })}
        connectedEndpoint={connectedEndpoint}
        connectedWebApp={connectedWebApp}
      />

      {/* Page-scoped React Hooks */}
      <div className="p-4 pt-2">
        <WebPageLocalHooksSection pageNode={node} />
      </div>

      {/* Page Rename Confirmation Dialog */}
      {pendingRename && (
        <NodeDeletionDialog
          open={renameDialogOpen}
          onOpenChange={(open) => {
            setRenameDialogOpen(open);
            if (!open) setPendingRename(null);
          }}
          projectId={resolvedProjectId}
          deletionTarget={{
            type: "pageRename",
            nodeId,
            oldLabel: pendingRename.oldLabel,
            newLabel: pendingRename.newLabel,
            onConfirm: handleConfirmRename,
          }}
        />
      )}
    </div>
  );
};

export const WebPageConfig = (props: { id: string; nodeId: string }) => {
  const node = useBackendCanvasStore((s) =>
    s.nodes.find((n) => n.id === props.nodeId),
  );

  if (!node) return null;

  return <WebPageConfigContent {...props} node={node} />;
};
