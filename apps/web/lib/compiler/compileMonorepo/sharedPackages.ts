// ═══════════════════════════════════════════════════════════════════════════
// MODULE:  sharedPackages
// LAYER:   compilers
// PURPOSE: Compiles all shared workspace packages (steps 1–4.11).
//          Each step pushes files into the `files[]` array under the correct
//          packages/<folder>/ path and collects ReusableFunction metadata.
//
// EMITS:
//   packages/              (root files, tsconfig-config, ui)
//   packages/db/**         (database packages)
//   packages/logger/**     (@workspace/logger)
//   packages/types/**      (@workspace/types)
//   packages/<kafka>/**    (kafka package)
//   packages/<redis>/**    (redis package(s))
//   packages/grpc/**       (gRPC packages)
//   packages/transformers/ (@workspace/transformers)
//   packages/external-apis/(@workspace/external-apis)
// ═══════════════════════════════════════════════════════════════════════════

import { BackendNode, BackendEdge } from "@/types/canvas";
import {
  Endpoint,
  AnyMessagingResource,
  CompiledFile,
  ReusableFunction,
} from "@workspace/canvas/types";
import { FolderEntry } from "./folderNameResolver";
import { compileDatabaseNodes } from "../compileDatabaseNodes";
import { PersonaSeed } from "../types/testPersona";
import { compileKafkaNodes } from "../compileKafkaNodes";
import { compileRedisNodes } from "../compileRedisNodes";
import { compileUiPackage } from "../compileUiPackage";
import { generateLoggerPackage } from "../generators/loggerGenerator";
import { generateTypesPackage } from "../generators/typesGenerator";
import {
  generateRootFiles,
  generateTypescriptConfigPackage,
} from "../generators/rootFilesGenerator";
import { compileGrpcPackages } from "../grpc";
import { compileTransformerHelpers } from "../compileTransformerHelpers";
import { compileStorageNodes } from "../compileStorageNodes";
import { compileLangGraphNode } from "../compileLangGraphNode";
import { toCamelCase } from "../langgraph/typescript/v1/utils";
import { SimulationTestCase } from "@/types/canvas";
import { compileFrontendNodes } from "../compileFrontendHelpers";
import { compileExternalNodes } from "../compileExternalNodes";
import {
  compileWebSocketNodes,
  WebSocketPackageMeta,
} from "../compileWebSocketNodes";

export interface LangGraphPackageMeta {
  nodeId: string;
  label: string;
  folderName: string;
  packageName: string;
  graphVarName: string;
}

/** Output produced by {@link compileSharedPackages}. */
export interface SharedPackagesResult {
  /** All generated package files, ready to be prefixed with `packages/` paths. */
  files: CompiledFile[];
  /** Reusable DB helper functions for route generators. */
  dbFunctions: ReusableFunction[];
  /** Reusable Kafka publisher functions for route generators. */
  kafkaFunctions: ReusableFunction[];
  /** Reusable Redis helper functions for route generators. */
  redisFunctions: ReusableFunction[];
  /** Reusable external-API calling functions for route generators. */
  externalFunctions: ReusableFunction[];
  /** Reusable storage functions for route generators. */
  storageFunctions: ReusableFunction[];
  /**
   * Compiled frontend hooks / components.
   * - `globalFiles`: shared across all web-app clients
   * - `appLocalFiles`: keyed by appSlug, injected per web-app
   */
  compiledFrontend: ReturnType<typeof compileFrontendNodes>;
  /** Precompiled shared infrastructure packages reused by service config generation. */
  compiledDb: ReturnType<typeof compileDatabaseNodes>;
  compiledKafka: ReturnType<typeof compileKafkaNodes>;
  compiledRedis: ReturnType<typeof compileRedisNodes>;
  compiledStorage: ReturnType<typeof compileStorageNodes>;
  /** gRPC package folder paths for tsconfig references, e.g. ["packages/grpc/my-service"]. */
  grpcPackageFolders: string[];
  /** Storage package folder paths for tsconfig references, e.g. ["packages/storage"]. */
  storagePackageFolders: string[];
  /** LangGraph package folder paths for tsconfig references, e.g. ["packages/langgraph/agent1"]. */
  langGraphPackageFolders: string[];
  /** Metadata for all compiled LangGraph packages for service route integration. */
  langGraphPackages: LangGraphPackageMeta[];
  /** Transformer package folder path if global helpers were compiled, e.g. "packages/transformers". */
  transformerPackageFolder?: string;
  /** Metadata for all compiled WebSocket server/client packages. */
  webSocketPackages: WebSocketPackageMeta[];
  /** WebSocket package folder paths for tsconfig references. */
  webSocketPackageFolders: string[];
}

/**
 * Compiles all shared workspace packages (steps 1 through 4.13) and returns
 * the combined file list plus reusable-function metadata for service compilers.
 *
 * @param nodes        - All canvas nodes.
 * @param edges        - All canvas edges.
 * @param endpoints    - All endpoint definitions.
 * @param events       - All messaging event definitions.
 * @param servicesInfo - Pre-populated service folder registry (read-only here).
 * @param projectName  - Human-readable project name for root files.
 * @param testCases    - Optional simulation test cases for LangGraph nodes.
 * @param getUniqueLangGraphFolder - Optional folder resolver closure.
 * @returns            - {@link SharedPackagesResult}
 *
 * @debugTag shared-packages-step-1-to-4.13
 */
export function compileSharedPackages(
  nodes: BackendNode[],
  edges: BackendEdge[],
  endpoints: (Endpoint & { nodeId: string })[],
  events: (AnyMessagingResource & {
    nodeId: string;
    variant: "publish" | "consume";
  })[],
  servicesInfo: FolderEntry[],
  projectName: string,
  testCases?: SimulationTestCase[],
  getUniqueLangGraphFolder?: (label: string, defaultName: string) => string,
  personas: PersonaSeed[] = [],
): SharedPackagesResult {
  const files: CompiledFile[] = [];

  // ── step 1 | root manifest files ─────────────────────────────────────────
  // ✦ emits: package.json, pnpm-workspace.yaml, turbo.json, .gitignore
  files.push(...generateRootFiles(projectName));

  // ── step 2 | @workspace/typescript-config ────────────────────────────────
  // ✦ emits: packages/typescript-config/**
  files.push(...generateTypescriptConfigPackage());

  // ── step 3 | @workspace/ui (Shadcn UI) ───────────────────────────────────
  // ✦ emits: packages/ui/**
  const primaryWebAppThemeTokens = nodes.find(
    (n) => n.type === "webApp" && n.data?.themeTokens,
  )?.data?.themeTokens;
  const compiledUi = compileUiPackage(primaryWebAppThemeTokens);
  compiledUi.files.forEach((f) => {
    files.push({
      filename: `packages/ui/${f.filename}`,
      language: f.language,
      content: f.content,
    });
  });

  // ── step 3.1 | frontend hooks & components ───────────────────────────────
  // ✦ emits: packages/hooks/**, packages/components/** (global)
  //          and app-local files collected into compiledFrontend.appLocalFiles
  const compiledFrontend = compileFrontendNodes(nodes, edges, endpoints);
  compiledFrontend.globalFiles.forEach((f) => {
    files.push(f);
  });

  // ── step 4 | @workspace/db (database packages) ───────────────────────────
  // ✦ emits: packages/db/** or packages/db/<packageFolder>/**
  const compiledDb = compileDatabaseNodes(nodes, edges, personas);
  if (compiledDb.packages && compiledDb.packages.length > 0) {
    compiledDb.packages.forEach((pkg) => {
      pkg.files.forEach((f) => {
        const targetPath = !pkg.packageFolder
          ? `packages/db/${f.filename}`
          : `packages/db/${pkg.packageFolder}/${f.filename}`;
        // ✦ step-4 | db-package → packages/db/<path>
        files.push({ filename: targetPath, language: f.language, content: f.content });
      });
    });
  } else if (compiledDb.files.length > 0) {
    compiledDb.files.forEach((f) => {
      const targetPath = f.filename.startsWith("packages/")
        ? f.filename
        : `packages/db/${f.filename}`;
      // ✦ step-4 | db-single → packages/db/<path>
      files.push({ filename: targetPath, language: f.language, content: f.content });
    });
  }

  // ── step 4.5 | @workspace/logger ─────────────────────────────────────────
  // ✦ emits: packages/logger/**
  const compiledLogger = generateLoggerPackage();
  compiledLogger.forEach((f) => {
    files.push({
      filename: `packages/logger/${f.filename}`,
      language: f.language,
      content: f.content,
    });
  });

  // ── step 4.6 | @workspace/types ──────────────────────────────────────────
  // ✦ emits: packages/types/**
  const compiledTypes = generateTypesPackage(nodes, endpoints, events, servicesInfo, edges);
  compiledTypes.forEach((f) => {
    files.push({
      filename: `packages/types/${f.filename}`,
      language: f.language,
      content: f.content,
    });
  });

  // ── step 4.7 | @workspace/<kafkaFolder> ──────────────────────────────────
  // ✦ emits: packages/<kafkaNodeLabel>/**
  const compiledKafka = compileKafkaNodes(nodes, edges);
  compiledKafka.files.forEach((f) => {
    // ✦ step-4.7 | kafka → packages/<kafkaFolder>/<filename>
    files.push({
      filename: `packages/${compiledKafka.packageFolder}/${f.filename}`,
      language: f.language,
      content: f.content,
    });
  });

  // ── step 4.8 | @workspace/<redisFolder> ──────────────────────────────────
  // ✦ emits: packages/<redisFolder>/** (one or more Redis packages)
  const compiledRedis = compileRedisNodes(nodes, edges);
  if (compiledRedis.packages && compiledRedis.packages.length > 0) {
    compiledRedis.packages.forEach((pkg) => {
      pkg.files.forEach((f) => {
        // ✦ step-4.8 | redis-multi → packages/<pkgFolder>/<filename>
        files.push({
          filename: `packages/${pkg.packageFolder}/${f.filename}`,
          language: f.language,
          content: f.content,
        });
      });
    });
  } else if (compiledRedis.files.length > 0) {
    const redisFolder = compiledRedis.packageFolder || "redis";
    compiledRedis.files.forEach((f) => {
      // ✦ step-4.8 | redis-single → packages/<redisFolder>/<filename>
      files.push({
        filename: `packages/${redisFolder}/${f.filename}`,
        language: f.language,
        content: f.content,
      });
    });
  }

  // ── step 4.9 | gRPC packages ──────────────────────────────────────────────
  // ✦ emits: packages/grpc/<service-name>/**
  const compiledGrpc = compileGrpcPackages(nodes, edges, endpoints);
  const grpcPackageFolders: string[] = [];
  compiledGrpc.packagesByServiceId.forEach(({ packageFolder, files: grpcFiles }) => {
    grpcFiles.forEach((f) => {
      // ✦ step-4.9 | grpc → packages/<path>
      files.push({ filename: `packages/${f.filename}`, language: f.language, content: f.content });
    });
    grpcPackageFolders.push(`packages/${packageFolder}`);
  });

  // ── step 4.10 | @workspace/transformers ──────────────────────────────────
  // ✦ emits: packages/transformers/** (global helpers)
  //          apps/<service>/src/transformers/** (local helpers via appCompilers step)
  const compiledTransformers = compileTransformerHelpers(nodes, edges);
  compiledTransformers.files.forEach((f) => {
    files.push(f);
  });

  // ── step 4.11 | @workspace/external-apis ─────────────────────────────────
  // ✦ emits: packages/external-apis/**
  const compiledExternal = compileExternalNodes(nodes, edges);
  compiledExternal.files.forEach((f) => {
    files.push(f);
  });

  // ── step 4.12 | @workspace/storage ──────────────────────────────────────
  // ✦ emits: packages/storage/** or packages/storage/<folder>/**
  const compiledStorage = compileStorageNodes(nodes, edges, endpoints, events);
  const storagePackageFolders: string[] = [];
  if (compiledStorage.packages && compiledStorage.packages.length > 0) {
    compiledStorage.packages.forEach((pkg) => {
      const folderPath = `packages/${pkg.packageFolder}`;
      storagePackageFolders.push(folderPath);
      pkg.files.forEach((f) => {
        files.push({
          filename: `${folderPath}/${f.filename}`,
          language: f.language,
          content: f.content,
        });
      });
    });
  } else if (compiledStorage.files.length > 0) {
    const defaultFolder = compiledStorage.packageFolder || "storage";
    const folderPath = `packages/${defaultFolder}`;
    storagePackageFolders.push(folderPath);
    compiledStorage.files.forEach((f) => {
      const targetPath = f.filename.startsWith("packages/")
        ? f.filename
        : f.filename.startsWith("storage/")
          ? `packages/${f.filename}`
          : `${folderPath}/${f.filename}`;
      files.push({
        filename: targetPath,
        language: f.language,
        content: f.content,
      });
    });
  }

  // ── step 4.13 | LangGraph AI agent packages ──────────────────────────────
  // ✦ emits: packages/langgraph/<label>/**
  const langGraphPackageFolders: string[] = [];
  const langGraphPackages: LangGraphPackageMeta[] = [];

  const langGraphNodes = nodes.filter((n) => n.type === "langgraph");
  const seenLgFolders = new Set<string>();

  langGraphNodes.forEach((lgNode) => {
    const rawLabel = lgNode.data?.label || lgNode.id || "agent";
    let folderName: string;
    if (getUniqueLangGraphFolder) {
      folderName = getUniqueLangGraphFolder(rawLabel, "agent");
    } else {
      const trimmed = rawLabel.trim();
      const base = trimmed.replace(/[/\\?%*:|"<>]/g, "-").replace(/\s+/g, "-") || "agent";
      folderName = base;
      let counter = 1;
      while (seenLgFolders.has(folderName.toLowerCase())) {
        counter++;
        folderName = `${base}-${counter}`;
      }
      seenLgFolders.add(folderName.toLowerCase());
    }

    const pkgSlug = folderName.toLowerCase().replace(/[^a-z0-9_-]/g, "-").replace(/^-+|-+$/g, "") || "agent";
    const packageName = `@workspace/langgraph-${pkgSlug.replace(/^langgraph-/, "")}`;
    const folderPath = `packages/langgraph/${folderName}`;
    langGraphPackageFolders.push(folderPath);

    // Resolve DB package name and engine if memoryConfig uses postgres
    let dbPackageName: string | undefined;
    let dbEngine: string | undefined;

    const linkedDbNodeId = lgNode.data?.memoryConfig?.checkpointerNodeId;
    const targetDb =
      (linkedDbNodeId ? nodes.find((n) => n.id === linkedDbNodeId) : undefined) ||
      nodes.find((n) => n.type === "database");

    if (targetDb) {
      dbEngine = targetDb.data?.dbEngine || targetDb.data?.provider || targetDb.data?.dbType;
    }

    if (lgNode.data?.memoryConfig?.checkpointer === "postgres") {
      // During SQLite, the DB package uses better-sqlite3 and has no connection pool.
      // Only link dbPackageName when the database engine is PostgreSQL and a package exists.
      if (dbEngine !== "sqlite") {
        const matchPkg = compiledDb.packages?.find((p) => p.dbEngine === "postgres");
        if (matchPkg) {
          dbPackageName = matchPkg.packageName;
        }
      }
    }

    // Resolve Redis package name if memoryConfig uses redis
    let redisPackageName: string | undefined;
    if (lgNode.data?.memoryConfig?.checkpointer === "redis") {
      const matchRedis = compiledRedis.packages?.[0];
      redisPackageName = matchRedis?.packageName || "@workspace/redis";
    }

    const lgResult = compileLangGraphNode(lgNode, {
      testCases,
      outputMode: "package",
      packageName,
      dbPackageName,
      dbEngine,
      redisPackageName,
    });

    lgResult.files.forEach((f) => {
      files.push({
        filename: `${folderPath}/${f.filename}`,
        language: f.language,
        content: f.content,
      });
    });

    langGraphPackages.push({
      nodeId: lgNode.id,
      label: rawLabel,
      folderName,
      packageName,
      graphVarName: `${toCamelCase(rawLabel)}Graph`,
    });
  });

  // ── Collect reusable function metadata for service route generators ───────
  const dbFunctions: ReusableFunction[] = compiledDb.reusableFunctions ?? [];
  const kafkaFunctions: ReusableFunction[] = compiledKafka.reusableFunctions ?? [];
  const redisFunctions: ReusableFunction[] = compiledRedis.reusableFunctions ?? [];
  const externalFunctions: ReusableFunction[] = compiledExternal.reusableFunctions ?? [];
  const storageFunctions: ReusableFunction[] = compiledStorage.reusableFunctions ?? [];

  // Determine if any global transformer helpers were compiled
  const transformerPackageFolder: string | undefined =
    compiledTransformers.globalPackageName ? "packages/transformers" : undefined;

  // ── step 4.14 | websocket server & client packages ───────────────────────
  const compiledWebSockets = compileWebSocketNodes(nodes);
  files.push(...compiledWebSockets.files);

  return {
    files,
    dbFunctions,
    kafkaFunctions,
    redisFunctions,
    externalFunctions,
    storageFunctions,
    compiledFrontend,
    compiledDb,
    compiledKafka,
    compiledRedis,
    compiledStorage,
    grpcPackageFolders,
    storagePackageFolders,
    langGraphPackageFolders,
    langGraphPackages,
    transformerPackageFolder,
    webSocketPackages: compiledWebSockets.packages,
    webSocketPackageFolders: compiledWebSockets.packageFolders,
  };
}
