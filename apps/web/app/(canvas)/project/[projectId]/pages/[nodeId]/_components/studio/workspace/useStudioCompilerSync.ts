"use client";

import { useCallback, useState } from "react";
import { StudioFrameNode, ThemeDesignTokens } from "@workspace/canvas";
import { BackendEdge, BackendNode } from "@/types/canvas";
import { compileWebPageNode, compileWebPageNodes } from "@/lib/compiler/compileWebPageNode";
import { compileUiPackage } from "@/lib/compiler/compileUiPackage";
import { isElectron, getElectronAPI } from "@/lib/electron";
import { toast } from "sonner";
import type {
  EndpointWithNode,
  EventWithNode,
} from "@/lib/stores/backendCanvasStore";
import type { AppRouterTreeEntry } from "../studioLayoutUtils";
import { STUDIO_GENERATED_DIR } from "./constants";

interface UseStudioCompilerSyncParams {
  activeTargetNode: BackendNode;
  studioRoot: StudioFrameNode;
  effectiveWebAppNode: BackendNode | null;
  effectiveAllNodes: BackendNode[];
  appRouterEntries: AppRouterTreeEntry[];
  endpoints: EndpointWithNode[];
  events: EventWithNode[];
  allEdges: BackendEdge[];
  projectName: string;
  themeTokens: ThemeDesignTokens;
  outputDir: string;
  onFilesSynced?: () => void;
}

export function useStudioCompilerSync({
  activeTargetNode,
  studioRoot,
  effectiveWebAppNode,
  effectiveAllNodes,
  appRouterEntries,
  endpoints,
  events,
  allEdges,
  projectName,
  themeTokens,
  outputDir,
  onFilesSynced,
}: UseStudioCompilerSyncParams) {
  const [isSyncing, setIsSyncing] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);

  // Compile Next.js App Router layouts + page into apps/<appSlug>/ and packages/ui/
  const handleCompileAndSyncToDisk = useCallback(async () => {
    setIsSyncing(true);
    try {
      const updatedActiveNode: BackendNode = {
        ...activeTargetNode,
        data: {
          ...activeTargetNode.data,
          studioEnabled: true,
          studioSchemaVersion: 2,
          separateUiAndCode: true,
          studioRoot,
        },
      };

      const appSlug =
        effectiveWebAppNode?.data?.appSlug ||
        (effectiveWebAppNode?.data?.label
          ? effectiveWebAppNode.data.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")
          : "web-app");

      const updatedAllNodes = effectiveAllNodes.map((n) =>
        n.id === activeTargetNode.id ? updatedActiveNode : n,
      );
      const routerWebPages = appRouterEntries.map((e) =>
        e.node.id === activeTargetNode.id ? updatedActiveNode : e.node,
      );

      const compiled =
        routerWebPages.length > 0
          ? compileWebPageNodes(
              routerWebPages,
              endpoints,
              events,
              updatedAllNodes,
              allEdges,
              projectName,
              [],
              appSlug,
              effectiveWebAppNode ?? undefined,
            )
          : compileWebPageNode(
              updatedActiveNode,
              endpoints,
              events,
              updatedAllNodes,
              allEdges,
              projectName,
              [],
              appSlug,
              effectiveWebAppNode ?? undefined,
            );

      const uiPkg = compileUiPackage(themeTokens);
      const normalizeRelPath = (relPath: string) =>
        relPath.replace(/\\/g, "/").replace(/^\/+/, "");
      const filesToWrite = [
        ...compiled.files.map((f) => ({
          filename: `apps/${appSlug}/${normalizeRelPath(f.filename)}`,
          content: f.content,
        })),
        ...uiPkg.files.map((f) => ({
          filename: `packages/ui/${normalizeRelPath(f.filename)}`,
          content: f.content,
        })),
      ];

      if (isElectron() && outputDir) {
        const electronApi = getElectronAPI();
        if (electronApi?.fs?.writeProject) {
          await electronApi.fs.writeProject(outputDir, filesToWrite, { cleanStale: false });
          onFilesSynced?.();
          toast.success(
            `Generated ${filesToWrite.length} Next.js App Router & UI files into apps/${appSlug}/`,
          );
          return;
        }
      }

      toast.success(
        `Compiled ${filesToWrite.length} files (target: apps/${appSlug}/)`,
      );
    } catch (err) {
      console.error("[WebpageStudio] Compile sync failed:", err);
      toast.error("Failed to compile Studio design");
    } finally {
      setIsSyncing(false);
    }
  }, [
    activeTargetNode,
    studioRoot,
    effectiveWebAppNode,
    effectiveAllNodes,
    endpoints,
    events,
    allEdges,
    appRouterEntries,
    projectName,
    themeTokens,
    outputDir,
    onFilesSynced,
  ]);

  const handleRemoveGeneratedFiles = useCallback(async () => {
    setIsRemoving(true);
    try {
      if (isElectron() && outputDir) {
        const electronApi = getElectronAPI();
        if (electronApi?.fs?.deleteFiles) {
          const result = await electronApi.fs.deleteFiles(outputDir, [
            STUDIO_GENERATED_DIR,
          ]);
          if (!result.success) {
            toast.error(
              result.errors?.[0] || "Failed to remove generated Studio files",
            );
            return;
          }
          onFilesSynced?.();
          if (result.deletedCount > 0) {
            toast.success(
              `Removed generated Studio files from ${STUDIO_GENERATED_DIR}/`,
            );
          } else {
            toast.info(
              `No generated Studio files found in ${STUDIO_GENERATED_DIR}/`,
            );
          }
          return;
        }
        toast.error("File deletion is unavailable in this desktop build.");
        return;
      }

      toast.info(
        `Generated files are written to ${STUDIO_GENERATED_DIR}/ when synced to a local workspace.`,
      );
    } catch (err) {
      console.error("[WebpageStudio] Remove generated files failed:", err);
      toast.error("Failed to remove generated Studio files");
    } finally {
      setIsRemoving(false);
    }
  }, [outputDir, onFilesSynced]);

  return {
    isSyncing,
    isRemoving,
    handleCompileAndSyncToDisk,
    handleRemoveGeneratedFiles,
  };
}
