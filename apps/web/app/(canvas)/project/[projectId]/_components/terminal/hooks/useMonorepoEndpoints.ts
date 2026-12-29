"use client";

import { useMemo, useRef } from "react";
import {
  useBackendCanvasStore,
  getCombinedCanvasNodes,
} from "@/lib/stores/backendCanvasStore";
import { useSimulationStore } from "@/lib/stores/simulationStore";
import { useTestUsersStore } from "../../test-users/useTestUsersStore";
import { useStudioMergedNodes } from "../../hooks/useStudioMergedNodes";
import { compileMonorepo, CompiledMonorepoResult } from "@/lib/compiler";
import { resolveWebAppPort } from "@/lib/compiler/generators/dockerGenerator";
import type { BackendNode, BackendEdge } from "@/types/canvas";
import { ServiceEndpoint } from "../types";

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
  const storeProjectId = useBackendCanvasStore((s) => s.projectId);
  const rawNodes = useBackendCanvasStore(getCombinedCanvasNodes);
  const rawEdges = useBackendCanvasStore((s) => s.edges);
  const endpoints = useBackendCanvasStore((s) => s.endpoints);
  const events = useBackendCanvasStore((s) => s.events);
  const testCases = useSimulationStore((s) => s.testCases);
  const personas = useTestUsersStore((s) => s.personas);
  const isProjectMismatch = Boolean(projectId && storeProjectId !== projectId);

  const stableNodesRef = useRef<BackendNode[]>(rawNodes);
  const baseNodes = useMemo(() => {
    if (areCompilerNodesStructurallyEqual(stableNodesRef.current, rawNodes)) {
      return stableNodesRef.current;
    }
    stableNodesRef.current = rawNodes;
    return rawNodes;
  }, [rawNodes]);

  const nodes = useStudioMergedNodes(isProjectMismatch ? undefined : projectId, baseNodes);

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

  // Compile Monorepo result on demand — never crash the canvas UI on stale/invalid nodes
  const { monorepoResult, compileError } = useMemo((): {
    monorepoResult: CompiledMonorepoResult;
    compileError: string | null;
  } => {
    const emptyResult: CompiledMonorepoResult = {
      projectName: formattedProjectName,
      files: [],
      services: [],
      webClients: [],
    };
    if (isProjectMismatch) {
      return { monorepoResult: emptyResult, compileError: null };
    }
    try {
      return {
        monorepoResult: compileMonorepo(
          nodes,
          endpoints,
          events,
          edges,
          testCases,
          formattedProjectName,
          personas,
        ),
        compileError: null,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn("[useMonorepoEndpoints] Background compilation failed:", message);
      return { monorepoResult: emptyResult, compileError: message };
    }
  }, [isProjectMismatch, nodes, endpoints, events, edges, testCases, formattedProjectName, personas]);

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
    serviceEndpoints,
    compileError,
  };
}
