import { BackendNode, SimulationTestCase } from "@/types/canvas";
import { CompiledFile } from "@workspace/canvas/types";
import { compileDatabaseNodes } from "../compileDatabaseNodes";
import { compileRedisNodes } from "../compileRedisNodes";
import { compileLangGraphNode } from "../compileLangGraphNode";
import { toCamelCase } from "../langgraph/typescript/v1/utils";

/**
 * Maps `compileDatabaseNodes` output files into canonical `packages/db/**` monorepo paths.
 */
export function mapCompiledDatabaseFiles(
  compiledDb: ReturnType<typeof compileDatabaseNodes>,
): CompiledFile[] {
  const files: CompiledFile[] = [];

  if (compiledDb.packages && compiledDb.packages.length > 0) {
    compiledDb.packages.forEach((pkg) => {
      pkg.files.forEach((f) => {
        const targetPath = !pkg.packageFolder
          ? `packages/db/${f.filename}`
          : `packages/db/${pkg.packageFolder}/${f.filename}`;
        files.push({
          filename: targetPath,
          language: f.language,
          content: f.content,
        });
      });
    });
  } else if (compiledDb.files.length > 0) {
    compiledDb.files.forEach((f) => {
      const targetPath = f.filename.startsWith("packages/")
        ? f.filename
        : `packages/db/${f.filename}`;
      files.push({
        filename: targetPath,
        language: f.language,
        content: f.content,
      });
    });
  }

  return files;
}

/**
 * Resolves a unique folder slug under `packages/langgraph/<folderName>`.
 */
export function resolveLangGraphFolderName(
  rawLabel: string,
  seenFolders: Set<string>,
  getUniqueLangGraphFolder?: (label: string, defaultName: string) => string,
): string {
  if (getUniqueLangGraphFolder) {
    return getUniqueLangGraphFolder(rawLabel, "agent");
  }

  const trimmed = rawLabel.trim();
  const base =
    trimmed.replace(/[/\\?%*:|"<>]/g, "-").replace(/\s+/g, "-") || "agent";
  let folderName = base;
  let counter = 1;
  while (seenFolders.has(folderName.toLowerCase())) {
    counter++;
    folderName = `${base}-${counter}`;
  }
  seenFolders.add(folderName.toLowerCase());
  return folderName;
}

export interface CompiledLangGraphPackageOutput {
  nodeId: string;
  label: string;
  folderName: string;
  folderPath: string;
  packageName: string;
  graphVarName: string;
  files: CompiledFile[];
}

/**
 * Compiles a single LangGraph node into `packages/langgraph/<folderName>/**`
 * with DB/Redis checkpointer package resolution matching `compileMonorepo`.
 */
export function compileSingleLangGraphPackage({
  lgNode,
  allNodes,
  compiledDb,
  compiledRedis,
  testCases,
  seenFolders,
  getUniqueLangGraphFolder,
}: {
  lgNode: BackendNode;
  allNodes: BackendNode[];
  compiledDb: ReturnType<typeof compileDatabaseNodes>;
  compiledRedis: ReturnType<typeof compileRedisNodes>;
  testCases?: SimulationTestCase[];
  seenFolders: Set<string>;
  getUniqueLangGraphFolder?: (label: string, defaultName: string) => string;
}): CompiledLangGraphPackageOutput {
  const rawLabel = lgNode.data?.label || lgNode.id || "agent";
  const folderName = resolveLangGraphFolderName(
    rawLabel,
    seenFolders,
    getUniqueLangGraphFolder,
  );
  const pkgSlug =
    folderName
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "-")
      .replace(/^-+|-+$/g, "") || "agent";
  const packageName = `@workspace/langgraph-${pkgSlug.replace(/^langgraph-/, "")}`;
  const folderPath = `packages/langgraph/${folderName}`;

  let dbPackageName: string | undefined;
  let dbEngine: string | undefined;

  const linkedDbNodeId = lgNode.data?.memoryConfig?.checkpointerNodeId;
  const targetDb =
    (linkedDbNodeId
      ? allNodes.find((n) => n.id === linkedDbNodeId)
      : undefined) || allNodes.find((n) => n.type === "database");

  if (targetDb) {
    dbEngine =
      targetDb.data?.dbEngine ||
      targetDb.data?.provider ||
      targetDb.data?.dbType;
  }

  if (lgNode.data?.memoryConfig?.checkpointer === "postgres") {
    if (dbEngine !== "sqlite") {
      const matchPkg = compiledDb.packages?.find(
        (p) => p.dbEngine === "postgres",
      );
      if (matchPkg) {
        dbPackageName = matchPkg.packageName;
      }
    }
  }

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

  const files: CompiledFile[] = lgResult.files.map((f) => ({
    filename: `${folderPath}/${f.filename}`,
    language: f.language,
    content: f.content,
  }));

  return {
    nodeId: lgNode.id,
    label: rawLabel,
    folderName,
    folderPath,
    packageName,
    graphVarName: `${toCamelCase(rawLabel)}Graph`,
    files,
  };
}
