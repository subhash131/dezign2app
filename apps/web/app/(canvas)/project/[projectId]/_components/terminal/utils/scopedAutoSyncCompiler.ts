import type {
  BackendCanvasView,
  BackendEdge,
  BackendNode,
  SimulationTestCase,
} from "@/types/canvas";
import type {
  AnyMessagingResource,
  CompiledFile,
  CompiledMonorepoResult,
  Endpoint,
} from "@workspace/canvas/types";
import { compileMonorepo } from "@/lib/compiler";
import { compileDatabaseNodes } from "@/lib/compiler/compileDatabaseNodes";
import { compileRedisNodes } from "@/lib/compiler/compileRedisNodes";
import {
  compileSingleLangGraphPackage,
  mapCompiledDatabaseFiles,
} from "@/lib/compiler/compileMonorepo/scopedPackageHelpers";
import type { PersonaSeed } from "@/lib/compiler/types/testPersona";

export type DiskAutoSyncScope =
  | { kind: "langgraph"; nodeId: string }
  | { kind: "schema" }
  | { kind: "architecture" };

const LANGGRAPH_ROUTE_REGEX = /\/langgraph\/([^/?#]+)/;

/**
 * Determines which slice of the monorepo passive auto-save owns for the
 * currently open page/view so unrelated generated code is never overwritten.
 */
export function resolveDiskAutoSyncScope(
  pathname: string | null | undefined,
  canvasView: BackendCanvasView | undefined,
): DiskAutoSyncScope {
  if (pathname) {
    const lgMatch = pathname.match(LANGGRAPH_ROUTE_REGEX);
    if (lgMatch && lgMatch[1]) {
      return { kind: "langgraph", nodeId: decodeURIComponent(lgMatch[1]) };
    }
  }
  if (canvasView === "schema") {
    return { kind: "schema" };
  }
  return { kind: "architecture" };
}

export interface ScopedAutoSyncCompileInput {
  scope: DiskAutoSyncScope;
  nodes: BackendNode[];
  edges: BackendEdge[];
  endpoints: Array<Endpoint & { nodeId: string }>;
  events: Array<
    AnyMessagingResource & {
      nodeId: string;
      variant: "publish" | "consume";
    }
  >;
  testCases: SimulationTestCase[];
  formattedProjectName: string;
  personas: PersonaSeed[];
}

export interface ScopedAutoSyncCompileOutput {
  monorepoResult: CompiledMonorepoResult;
  autoSyncFiles: CompiledFile[];
  compileError: string | null;
}

/**
 * Compiles files for the active route:
 * - `langgraph`: only `packages/langgraph/<folderName>/**` for that node
 * - `schema`: only `packages/db/**`
 * - `architecture`: full architecture compile excluding `packages/langgraph/**` and `packages/db/**`
 */
export function compileScopedFilesForAutoSync({
  scope,
  nodes,
  edges,
  endpoints,
  events,
  testCases,
  formattedProjectName,
  personas,
}: ScopedAutoSyncCompileInput): ScopedAutoSyncCompileOutput {
  const emptyResult: CompiledMonorepoResult = {
    projectName: formattedProjectName,
    files: [],
    services: [],
    webClients: [],
  };

  try {
    if (scope.kind === "langgraph") {
      const targetNode = nodes.find(
        (n) => n.id === scope.nodeId && n.type === "langgraph",
      );
      if (!targetNode) {
        return {
          monorepoResult: emptyResult,
          autoSyncFiles: [],
          compileError: null,
        };
      }

      // Guard against ArchitectureView slim-summary nodes before LangGraph Studio hydrates
      const isSlimSummaryOnly =
        targetNode.data?.studioNormalized === true &&
        !Array.isArray(targetNode.data?.graphEdges) &&
        !Array.isArray(targetNode.data?.nodes);
      if (isSlimSummaryOnly) {
        return {
          monorepoResult: emptyResult,
          autoSyncFiles: [],
          compileError: null,
        };
      }

      const compiledDb = compileDatabaseNodes(nodes, edges, personas);
      const compiledRedis = compileRedisNodes(nodes, edges);
      const pkgOut = compileSingleLangGraphPackage({
        lgNode: targetNode,
        allNodes: nodes,
        compiledDb,
        compiledRedis,
        testCases,
        seenFolders: new Set<string>(),
      });

      return {
        monorepoResult: {
          projectName: formattedProjectName,
          files: pkgOut.files,
          services: [],
          webClients: [],
        },
        autoSyncFiles: pkgOut.files,
        compileError: null,
      };
    }

    if (scope.kind === "schema") {
      const compiledDb = compileDatabaseNodes(nodes, edges, personas);
      const dbFiles = mapCompiledDatabaseFiles(compiledDb);
      return {
        monorepoResult: {
          projectName: formattedProjectName,
          files: dbFiles,
          services: [],
          webClients: [],
        },
        autoSyncFiles: dbFiles,
        compileError: null,
      };
    }

    const monorepoResult = compileMonorepo(
      nodes,
      endpoints,
      events,
      edges,
      testCases,
      formattedProjectName,
      personas,
    );

    const autoSyncFiles = monorepoResult.files.filter(
      (f) =>
        !f.filename.startsWith("packages/langgraph/") &&
        !f.filename.startsWith("packages/db/"),
    );

    return {
      monorepoResult,
      autoSyncFiles,
      compileError: null,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      monorepoResult: emptyResult,
      autoSyncFiles: [],
      compileError: message,
    };
  }
}
