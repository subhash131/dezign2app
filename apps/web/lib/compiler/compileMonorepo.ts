// ═══════════════════════════════════════════════════════════════════════════
// MODULE:  compileMonorepo  (thin orchestrator)
// LAYER:   entry point
// PURPOSE: Coordinates the full monorepo compilation pipeline.
//          All heavy logic lives in the compileMonorepo/ sub-modules below.
//
// PIPELINE OVERVIEW:
//   step 0   — classifyNodes        → typed node subsets
//   step 1-4.11 — sharedPackages   → packages/**
//   step 5   — service apps         → apps/<service>/**
//   step 5.5 — langgraph graphs     → apps/<service>/src/graphs/<name>/**
//   step 6   — web-app clients      → apps/<webapp>/**
//   step 7   — root tsconfig.json
//   step 8   — README.md
//   step 9   — Docker manifests
//   final    — deduplication
// ═══════════════════════════════════════════════════════════════════════════

import { BackendNode, BackendEdge, SimulationTestCase } from "@/types/canvas";
import { Endpoint, AnyMessagingResource, CompiledFile, CompiledMonorepoResult } from "@workspace/canvas/types";

// ── Sub-module imports ────────────────────────────────────────────────────
import { classifyNodes } from "./compileMonorepo/classifyNodes";
import { createFolderNameResolvers } from "./compileMonorepo/folderNameResolver";
import { compileSharedPackages } from "./compileMonorepo/sharedPackages";
import { buildWebAppMap } from "./compileMonorepo/webAppMapper";
import { compileAllApps } from "./compileMonorepo/appCompilers";
import { assembleRoot } from "./compileMonorepo/rootAssembly";
import { PersonaSeed } from "./types/testPersona";

/**
 * Compiles the entire system architecture canvas into a production-ready
 * Turborepo + pnpm monorepo matching standard monorepo structure.
 *
 * Public API is unchanged — all internal logic is delegated to sub-modules
 * in the `compileMonorepo/` directory for easier debugging and testing.
 */
export function compileMonorepo(
  nodes: BackendNode[],
  endpoints: (Endpoint & { nodeId: string })[] = [],
  events: (AnyMessagingResource & {
    nodeId: string;
    variant: "publish" | "consume";
  })[] = [],
  edges: BackendEdge[] = [],
  testCases: SimulationTestCase[] = [],
  projectName: string = "Dezign2App Monorepo",
  personas: PersonaSeed[] = [],
): CompiledMonorepoResult {
  // ── step 0 | classify nodes ───────────────────────────────────────────────
  const {
    entityNodes,
    webPageNodes,
    webAppNodes,
    standaloneServiceNodes,
  } = classifyNodes(nodes, edges);

  // ── folder-name resolvers (deduplication state) ───────────────────────────
  const {
    getUniqueServiceFolder,
    getUniqueWebAppFolder,
    getUniqueLangGraphFolder,
    servicesInfo,
    webClientsInfo,
  } = createFolderNameResolvers();

  // Pre-populate servicesInfo so shared packages (types, grpc, docker) get
  // consistent folder names before any individual service is compiled.
  // NOTE: LangGraph nodes are compiled as reusable workspace packages under
  //       packages/langgraph/<label>/ (step 4.13 in compileSharedPackages).
  standaloneServiceNodes.forEach((srvNode) => {
    const rawName = srvNode.data?.label || srvNode.id || "Service";
    const folderName = getUniqueServiceFolder(rawName, "service");
    servicesInfo.push({ id: srvNode.id, name: rawName, folderName });
  });

  // ── steps 1–4.13 | shared packages ───────────────────────────────────────
  const sharedResult = compileSharedPackages(
    nodes,
    edges,
    endpoints,
    events,
    servicesInfo,
    projectName,
    testCases,
    getUniqueLangGraphFolder,
    personas,
  );

  // ── step 6 | build webApp → page-nodes mapping ───────────────────────────
  const webAppMap = (webAppNodes.length > 0 || webPageNodes.length > 0)
    ? buildWebAppMap(webAppNodes, webPageNodes, edges)
    : new Map();

  // ── steps 5, 6 | compile all apps ────────────────────────────────────────
  const appsResult = compileAllApps({
    standaloneServiceNodes,
    webAppMap,
    servicesInfo,
    webClientsInfo,
    nodes,
    edges,
    endpoints,
    events,
    testCases,
    dbFunctions: sharedResult.dbFunctions,
    kafkaFunctions: sharedResult.kafkaFunctions,
    redisFunctions: sharedResult.redisFunctions,
    externalFunctions: sharedResult.externalFunctions,
    storageFunctions: sharedResult.storageFunctions,
    compiledDb: sharedResult.compiledDb,
    compiledRedis: sharedResult.compiledRedis,
    compiledStorage: sharedResult.compiledStorage,
    compiledFrontend: sharedResult.compiledFrontend,
    webSocketPackages: sharedResult.webSocketPackages,
    projectName,
    getUniqueWebAppFolder,
  });

  // ── Gather all files so far for tsconfig reference filtering ─────────────
  const allFilesBeforeRoot: CompiledFile[] = [
    ...sharedResult.files,
    ...appsResult.files,
  ];

  // ── Ensure @workspace/transformers exists whenever any package.json depends on it ──
  const hasTransformersPkg = allFilesBeforeRoot.some(
    (f) => f.filename === "packages/transformers/package.json",
  );
  const workspaceNeedsTransformers =
    !hasTransformersPkg &&
    allFilesBeforeRoot.some((f) => {
      if (!f.filename.endsWith("package.json")) return false;
      try {
        const pkg = JSON.parse(f.content);
        return Boolean(
          pkg.dependencies?.["@workspace/transformers"] ||
            pkg.devDependencies?.["@workspace/transformers"],
        );
      } catch {
        return false;
      }
    });

  let effectiveTransformerFolder = sharedResult.transformerPackageFolder;
  if (workspaceNeedsTransformers) {
    allFilesBeforeRoot.push(
      {
        filename: "packages/transformers/package.json",
        language: "json",
        content: JSON.stringify(
          {
            name: "@workspace/transformers",
            version: "0.0.0",
            private: true,
            description: "Shared pure data-transformation functions",
            main: "src/index.ts",
            types: "src/index.ts",
            exports: {
              ".": "./src/index.ts",
              "./*": "./src/*.ts",
            },
            scripts: { build: "tsc", "check-types": "tsc --noEmit" },
            devDependencies: {
              "@workspace/typescript-config": "workspace:*",
              typescript: "^5.3.3",
            },
          },
          null,
          2,
        ),
      },
      {
        filename: "packages/transformers/tsconfig.json",
        language: "json",
        content: JSON.stringify(
          {
            extends: "@workspace/typescript-config/base.json",
            compilerOptions: { outDir: "./dist", rootDir: "./src" },
            include: ["src/**/*"],
          },
          null,
          2,
        ),
      },
      {
        filename: "packages/transformers/src/index.ts",
        language: "typescript",
        content:
          "/**\n * Global Data Transformation Functions\n * Auto-generated — edit transformer definitions to regenerate.\n */\nexport {};\n",
      },
    );
    effectiveTransformerFolder = "packages/transformers";
  }

  // ── Build the raw path list for root tsconfig references ─────────────────
  const { compiledKafka, compiledDb, compiledRedis } = sharedResult;

  const dbPackagePaths =
    compiledDb.packages && compiledDb.packages.length > 0
      ? Array.from(
          new Set(
            compiledDb.packages.map((p) =>
              p.packageFolder ? `packages/db/${p.packageFolder}` : "packages/db",
            ),
          ),
        )
      : compiledDb.files.length > 0
        ? ["packages/db"]
        : [];

  const redisPackagePaths =
    compiledRedis.packages && compiledRedis.packages.length > 0
      ? compiledRedis.packages.map((p) => `packages/${p.packageFolder}`)
      : compiledRedis.files.length > 0
        ? [`packages/${compiledRedis.packageFolder || "redis"}`]
        : [];

  const rawRootPaths = [
    "packages/ui",
    ...dbPackagePaths,
    "packages/logger",
    "packages/types",
    ...(compiledKafka.files.length > 0 ? [`packages/${compiledKafka.packageFolder}`] : []),
    ...redisPackagePaths,
    ...sharedResult.grpcPackageFolders,
    ...sharedResult.storagePackageFolders,
    ...sharedResult.langGraphPackageFolders,
    ...sharedResult.webSocketPackageFolders,
    ...(effectiveTransformerFolder ? [effectiveTransformerFolder] : []),
    ...servicesInfo.map((s) => `apps/${s.folderName}`),
    ...webClientsInfo.map((w) => `apps/${w.folderName}`),
  ];

  // ── steps 7–9 | root tsconfig, README, Docker ────────────────────────────
  const rootFiles = assembleRoot({
    nodes,
    edges,
    files: allFilesBeforeRoot,
    servicesInfo,
    webClientsInfo,
    entityNodeCount: entityNodes.length,
    webPageNodeCount: webPageNodes.length,
    rawRootPaths,
    projectName,
    hasKafka: compiledKafka.files.length > 0,
    hasRedis: compiledRedis.files.length > 0,
    hasDb: compiledDb.files.length > 0,
    redisFolder: compiledRedis.packageFolder || "redis",
    redisPackageFolder:
      compiledRedis.packageFolder && compiledRedis.packageFolder !== "redis"
        ? compiledRedis.packageFolder
        : undefined,
    hasStorage: sharedResult.storagePackageFolders.length > 0,
  });

  // ── final | deduplicate (last write wins for any duplicated file path) ────
  const uniqueFilesMap = new Map<string, CompiledFile>();
  [...allFilesBeforeRoot, ...rootFiles].forEach((file) => {
    uniqueFilesMap.set(file.filename, file);
  });

  return {
    projectName,
    files: Array.from(uniqueFilesMap.values()),
    services: servicesInfo,
    webClients: webClientsInfo,
  };
}

