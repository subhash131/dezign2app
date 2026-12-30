"use client";

import { useMemo, useRef } from "react";
import { usePathname } from "next/navigation";
import {
  useBackendCanvasStore,
  getCombinedCanvasNodes,
} from "@/lib/stores/backendCanvasStore";
import { useSimulationStore } from "@/lib/stores/simulationStore";
import { useDiskSyncStore } from "@/lib/stores/diskSyncStore";
import { useTestUsersStore } from "../../test-users/useTestUsersStore";
import { useStudioMergedNodes } from "../../hooks/useStudioMergedNodes";
import { CompiledMonorepoResult } from "@/lib/compiler";
import { resolveWebAppPort } from "@/lib/compiler/generators/dockerGenerator";
import type { BackendNode, BackendEdge } from "@/types/canvas";
import { ServiceEndpoint } from "../types";
import {
  compileScopedFilesForAutoSync,
  resolveDiskAutoSyncScope,
} from "../utils/scopedAutoSyncCompiler";

function areCompilerNodesStructurallyEqual(a: BackendNode[], b: BackendNode[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const na = a[i]!;
    const nb = b[i]!;
    if (na === nb) continue;
    if (na.id !== nb.id || na.type !== nb.type || na.data !== nb.data || na.parentId !== nb.parentId) {
      return false;
    }
  }
  return true;
}

function areCompilerEdgesStructurallyEqual(a: BackendEdge[], b: BackendEdge[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ea = a[i]!;
    const eb = b[i]!;
    if (ea === eb) continue;
    if (
      ea.id !== eb.id ||
      ea.source !== eb.source ||
      ea.target !== eb.target ||
      ea.sourceHandle !== eb.sourceHandle ||
      ea.targetHandle !== eb.targetHandle ||
      ea.type !== eb.type ||
      ea.data !== eb.data
    ) {
      return false;
    }
  }
  return true;
}

export function useMonorepoEndpoints(
  projectName: string = "Dezign2App",
  projectId?: string,
) {
  // Structural selectors: ignore transient UI fields (position, dragging, selected, measured, zIndex)
  // so 1px node drags and selection changes never trigger full monorepo recompilation.
  const pathname = usePathname();
  const canvasView = useBackendCanvasStore((s) => s.canvasView);
  const storeProjectId = useBackendCanvasStore((s) => s.projectId);
  const rawNodes = useBackendCanvasStore(getCombinedCanvasNodes);
  const rawEdges = useBackendCanvasStore((s) => s.edges);
  const endpoints = useBackendCanvasStore((s) => s.endpoints);
  const events = useBackendCanvasStore((s) => s.events);
  const testCases = useSimulationStore((s) => s.testCases);
  const personas = useTestUsersStore((s) => s.personas);
  const hydratedScope = useDiskSyncStore((s) => s.hydratedScope);
  const isProjectMismatch = Boolean(projectId && storeProjectId !== projectId);

  const syncScope = useMemo(
    () => resolveDiskAutoSyncScope(pathname, canvasView),
    [pathname, canvasView],
  );

  const isScopeHydrated = useMemo(() => {
    if (!projectId || isProjectMismatch || !hydratedScope) return false;
    if (syncScope.kind === "langgraph") {
      return hydratedScope === `${projectId}:langgraph:${syncScope.nodeId}`;
    }
    if (syncScope.kind === "schema") {
      return hydratedScope === `${projectId}:schema` || hydratedScope === `${projectId}:all`;
    }
    if (pathname?.includes("/compiler")) {
      return hydratedScope === `${projectId}:all` || hydratedScope === `${projectId}:architecture`;
    }
    return (
      hydratedScope === `${projectId}:architecture` ||
      hydratedScope === `${projectId}:sequence` ||
      hydratedScope === `${projectId}:all`
    );
  }, [projectId, isProjectMismatch, hydratedScope, syncScope, pathname]);

  const stableNodesRef = useRef<BackendNode[]>(rawNodes);
  const baseNodes = useMemo(() => {
    if (areCompilerNodesStructurallyEqual(stableNodesRef.current, rawNodes)) {
      return stableNodesRef.current;
    }
    stableNodesRef.current = rawNodes;
    return rawNodes;
  }, [rawNodes]);

  const studioProjectId =
    !isProjectMismatch && syncScope.kind === "architecture" ? projectId : undefined;
  const nodes = useStudioMergedNodes(studioProjectId, baseNodes);

  const stableEdgesRef = useRef<BackendEdge[]>(rawEdges);
  const edges = useMemo(() => {
    if (areCompilerEdgesStructurallyEqual(stableEdgesRef.current, rawEdges)) {
      return stableEdgesRef.current;
    }
    stableEdgesRef.current = rawEdges;
    return rawEdges;
  }, [rawEdges]);

  // Formatted project name
  const formattedProjectName = useMemo(() => {
    const raw = projectName.trim();
    return raw.toLowerCase().endsWith("monorepo") ? raw : `${raw} Monorepo`;
  }, [projectName]);

  // Scoped compilation for live auto-save:
  // - LangGraph page: only packages/langgraph/<folder>/**
  // - Schema page: only packages/db/**
  // - Architecture/other: everything except packages/langgraph/** and packages/db/**
  const { monorepoResult, autoSyncFiles, compileError } = useMemo(() => {
    const emptyResult: CompiledMonorepoResult = {
      projectName: formattedProjectName,
      files: [],
      services: [],
      webClients: [],
    };
    if (isProjectMismatch || !isScopeHydrated) {
      return { monorepoResult: emptyResult, autoSyncFiles: [], compileError: null };
    }
    const result = compileScopedFilesForAutoSync({
      scope: syncScope,
      nodes,
      edges,
      endpoints,
      events,
      testCases,
      formattedProjectName,
      personas,
    });
    if (result.compileError) {
      console.warn(
        "[useMonorepoEndpoints] Background compilation failed:",
        result.compileError,
      );
    }
    return result;
  }, [
    isProjectMismatch,
    isScopeHydrated,
    syncScope,
    nodes,
    edges,
    endpoints,
    events,
    testCases,
    formattedProjectName,
    personas,
  ]);

  const files = monorepoResult.files;

  // Extract active service endpoint URLs for direct browser navigation
  const serviceEndpoints: ServiceEndpoint[] = useMemo(() => {
    const list: ServiceEndpoint[] = [];
    const webClients = monorepoResult.webClients || [];
    const services = monorepoResult.services || [];

    const fileByName = new Map(files.map((f) => [f.filename, f]));

    // Web Clients
    webClients.forEach((w, idx) => {
      const port = resolveWebAppPort(w, idx, nodes);
      list.push({
        name: w.name || "Web Application",
        port,
        url: `http://localhost:${port}`,
        type: "web",
      });
    });

    // Backend Microservices
    services.forEach((s) => {
      const srvEnvFile =
        fileByName.get(`apps/${s.folderName}/.env.example`) ||
        fileByName.get(`apps/${s.folderName}/.env`);
      let port = "8080";
      if (srvEnvFile) {
        const match = srvEnvFile.content.match(/^PORT=(\d+)/m);
        if (match && match[1]) port = match[1];
      }
      list.push({
        name: s.name,
        port,
        url: `http://localhost:${port}`,
        healthUrl: `http://localhost:${port}/health`,
        docsUrl: `http://localhost:${port}/docs`,
        type: "service",
      });
    });

    // Infrastructure: DB / Redis / Kafka (only if actually configured in docker-compose)
    const composeFile =
      fileByName.get("docker-compose.yml") || fileByName.get("docker-compose.infra.yml");
    const composeContent = composeFile?.content || "";

    if (
      composeContent.includes("image: postgres") ||
      composeContent.includes("container_name: postgres") ||
      nodes.some((n) => {
        if (n.type !== "database") return false;
        const engine = (n.data?.dbEngine || n.data?.provider || n.data?.dbType || "").toLowerCase();
        return engine.includes("postgres") || engine.includes("pg");
      })
    ) {
      list.push({
        name: "PostgreSQL",
        port: "5432",
        url: "postgresql://localhost:5432",
        type: "db",
      });
    }

    if (
      composeContent.includes("image: redis") ||
      composeContent.includes("container_name: redis") ||
      nodes.some((n) => (n.data?.label || "").toLowerCase().includes("redis"))
    ) {
      list.push({
        name: "Redis",
        port: "6379",
        url: "redis://localhost:6379",
        type: "redis",
      });
    }

    if (
      composeContent.includes("kafka") ||
      nodes.some((n) => (n.data?.label || "").toLowerCase().includes("kafka"))
    ) {
      list.push({
        name: "Kafka",
        port: "9092",
        url: "localhost:9092",
        type: "kafka",
      });
    }

    return list;
  }, [monorepoResult, files, nodes]);

  return {
    formattedProjectName,
    monorepoResult,
    files,
    autoSyncFiles,
    autoSyncReady: isScopeHydrated && compileError === null,
    syncScope,
    serviceEndpoints,
    compileError,
  };
}
