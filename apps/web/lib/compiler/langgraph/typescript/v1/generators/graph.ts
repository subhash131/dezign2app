import {
  HANDLE_LLM_IN,
  HANDLE_TOOL_IN,
  HANDLE_MIDDLEWARE_IN,
  HANDLE_MEMORY_IN,
  NODE_ID_END,
} from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/langgraph/langgraph-canvas/constants";
import type { CompileContext, NodeMeta } from "../types";
import {
  toPascalCase,
  toCamelCase,
  toIdentifier,
  resolveNodeName,
  getNodeLabel,
} from "../utils";
import { ctxMemoryNeedsStore } from "../context";

export function buildGraphFile(
  ctx: CompileContext,
  nodeMetaMap: Map<string, NodeMeta>,
): string {
  const schemaName = `${toPascalCase(ctx.graphId)}State`;
  const graphVarName = `${toCamelCase(ctx.graphId)}Graph`;
  const builderVarName = `${toCamelCase(ctx.graphId)}Builder`;

  const nodeExports: string[] = [];
  for (const agentNode of ctx.agentNodes) {
    const meta = nodeMetaMap.get(agentNode.id);
    if (meta) nodeExports.push(meta.exportName);
  }
  for (const stepNode of ctx.stepNodes) {
    const meta = nodeMetaMap.get(stepNode.id);
    if (meta) nodeExports.push(meta.exportName);
  }

  const isEnabled = ctx.input.memoryConfig?.enabled !== false;
  const isPostgres = isEnabled && ctx.input.memoryConfig?.checkpointer === "postgres";
  const isRedis = isEnabled && ctx.input.memoryConfig?.checkpointer === "redis";
  const usesMemorySaver = isEnabled && ctx.hasMemory && !isPostgres && !isRedis;

  const isDbSqlite = ctx.input.dbEngine === "sqlite";
  const hasDbPkg =
    isPostgres &&
    !isDbSqlite &&
    Boolean(ctx.input.dbPackageName) &&
    ctx.input.outputMode === "package";
  const hasRedisPkg = isRedis && Boolean(ctx.input.redisPackageName) && ctx.input.outputMode === "package";

  const imports = [
    `import { StateGraph, START, END${usesMemorySaver ? ", MemorySaver" + (ctxMemoryNeedsStore(ctx) ? ", MemoryStore" : "") : ""} } from "@langchain/langgraph";`,
    isPostgres ? `import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";` : "",
    isRedis ? `import { RedisSaver } from "@langchain/langgraph-checkpoint-redis";` : "",
    hasDbPkg ? `import { pool } from "${ctx.input.dbPackageName}";` : "",
    hasRedisPkg ? `import { REDIS_CONFIG } from "${ctx.input.redisPackageName}";` : "",
    `import { ${schemaName} } from "./state";`,
    nodeExports.length > 0
      ? `import { ${nodeExports.join(", ")} } from "./nodes";`
      : "",
  ].filter(Boolean);

  const lines: string[] = [
    imports.join("\n"),
    "",
    `const ${builderVarName} = new StateGraph(${schemaName})`,
  ];

  for (const agentNode of ctx.agentNodes) {
    const meta = nodeMetaMap.get(agentNode.id);
    const fnName = meta
      ? meta.exportName
      : toIdentifier(
          agentNode.data.name || agentNode.data.label || `node_${agentNode.id}`,
        );
    lines.push(`  .addNode("${fnName}", ${fnName})`);
  }

  for (const stepNode of ctx.stepNodes) {
    if (stepNode.data.stepType === "router") continue;
    const meta = nodeMetaMap.get(stepNode.id);
    const fnName = meta
      ? meta.exportName
      : toIdentifier(stepNode.data.label || `step_${stepNode.id}`);
    lines.push(`  .addNode("${fnName}", ${fnName})`);
  }

  const flowEdges = buildFlowEdges(ctx, nodeMetaMap);
  lines.push(...flowEdges);

  const lastLine = lines[lines.length - 1];
  lines[lines.length - 1] = lastLine + ";";

  if (isPostgres) {
    lines.push(``);
    if (hasDbPkg) {
      lines.push(`const checkpointer = new PostgresSaver(pool);`);
    } else {
      const envVar =
        ctx.input.memoryConfig?.checkpointerEnvVar || "POSTGRES_CHECKPOINTER_CONN_STRING";
      lines.push(`const checkpointer = PostgresSaver.fromConnString(`);
      lines.push(`  process.env.${envVar} || process.env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/postgres"`);
      lines.push(`);`);
    }
    lines.push(`// Ensure checkpointer tables exist in PostgreSQL`);
    lines.push(`void checkpointer.setup().catch((err: unknown) => {`);
    lines.push(`  const details =`);
    lines.push(`    err instanceof AggregateError`);
    lines.push(`      ? err.errors.map((e) => (e instanceof Error ? e.message : String(e))).join("; ")`);
    lines.push(`      : err instanceof Error`);
    lines.push(`        ? err.message`);
    lines.push(`        : String(err);`);
    lines.push(`  console.error("[LangGraph] PostgresSaver.setup() failed — verify PostgreSQL is running and DATABASE_URL is reachable:", details || err);`);
    lines.push(`});`);
    lines.push(``);
    lines.push(`export const ${graphVarName} = ${builderVarName}.compile({ checkpointer });`);
  } else if (isRedis) {
    if (hasRedisPkg) {
      lines.push(``);
      lines.push(`const redisUrl =`);
      lines.push(`  process.env[REDIS_CONFIG.connectionEnv] ||`);
      lines.push(`  process.env.REDIS_URL ||`);
      lines.push(`  \`redis://\${REDIS_CONFIG.defaultHost}:\${REDIS_CONFIG.defaultPort}\`;`);
      lines.push(`const checkpointer = await RedisSaver.fromUrl(redisUrl);`);
      lines.push(``);
      lines.push(`export const ${graphVarName} = ${builderVarName}.compile({ checkpointer });`);
    } else {
      const envVar =
        ctx.input.memoryConfig?.checkpointerEnvVar || "REDIS_CHECKPOINTER_URL";
      lines.push(``);
      lines.push(`const checkpointer = await RedisSaver.fromUrl(`);
      lines.push(`  process.env.${envVar} || process.env.REDIS_URL || "redis://localhost:6379"`);
      lines.push(`);`);
      lines.push(``);
      lines.push(`export const ${graphVarName} = ${builderVarName}.compile({ checkpointer });`);
    }
  } else if (ctx.hasMemory) {
    lines.push(``);
    lines.push(`const checkpointer = new MemorySaver();`);
    if (ctxMemoryNeedsStore(ctx)) {
      lines.push(`const store = new MemoryStore();`);
      lines.push(
        `export const ${graphVarName} = ${builderVarName}.compile({ checkpointer, store });`,
      );
    } else {
      lines.push(
        `export const ${graphVarName} = ${builderVarName}.compile({ checkpointer });`,
      );
    }
  } else {
    lines.push(`export const ${graphVarName} = ${builderVarName}.compile();`);
  }

  return lines.join("\n");
}

export function buildFlowEdges(
  ctx: CompileContext,
  nodeMetaMap: Map<string, NodeMeta>,
): string[] {
  const { edges } = ctx.input;
  const lines: string[] = [];

  // Filter to only flow edges (exclude wiring edges like LLM/tool/memory connections)
  const flowEdges = edges.filter((e) => {
    return (
      e.type !== "langgraph-reference" &&
      e.targetHandle !== HANDLE_LLM_IN &&
      e.targetHandle !== HANDLE_TOOL_IN &&
      e.targetHandle !== HANDLE_MIDDLEWARE_IN &&
      e.targetHandle !== HANDLE_MEMORY_IN &&
      e.source !== NODE_ID_END &&
      !e.source.startsWith("llm_") &&
      !e.source.startsWith("tool_") &&
      !e.source.startsWith("mw_") &&
      !e.source.startsWith("mem_") &&
      !e.source.startsWith("db_")
    );
  });

  // Collect edges that ENTER a router node.
  // Each such edge means: from upstream node → router → downstream targets
  // This becomes: .addConditionalEdges(upstreamNode, routerFn, [targets])
  const processedSources = new Set<string>();

  for (const edge of flowEdges) {
    // If this edge points INTO a router node
    if (ctx.routerStepIds.has(edge.target)) {
      const routerId = edge.target;
      if (processedSources.has(edge.source + "->" + routerId)) continue;
      processedSources.add(edge.source + "->" + routerId);

      const sourceName = resolveNodeName(edge.source, ctx, nodeMetaMap);
      if (!sourceName) continue;

      // Get the router function name
      const routerMeta = nodeMetaMap.get(routerId);
      const routerFnName = routerMeta
        ? routerMeta.exportName
        : `${toIdentifier(getNodeLabel(routerId, ctx) || routerId)}Router`;

      // Collect all downstream targets that the router can route to
      const routerOutEdges = flowEdges.filter((e2) => e2.source === routerId);
      const targetList: string[] = routerOutEdges
        .map((e2) => resolveNodeName(e2.target, ctx, nodeMetaMap))
        .filter((x): x is string => Boolean(x));

      // Also collect targets configured on the router branches directly
      const routerStep = ctx.stepNodes.find((s) => s.id === routerId);
      if (routerStep?.data?.routerConfig?.branches) {
        for (const branch of routerStep.data.routerConfig.branches) {
          if (branch.targetId) {
            const resolved = resolveNodeName(branch.targetId, ctx, nodeMetaMap);
            if (resolved) targetList.push(resolved);
          }
          if (
            branch.label?.toLowerCase() === "end" ||
            branch.label === "__end__" ||
            branch.label === "END"
          ) {
            targetList.push("END");
          }
        }
      }

      // Every router function emits a default fallback return to END, so END must always be permitted
      if (!targetList.includes("END")) {
        targetList.push("END");
      }

      const uniqueTargets = [...new Set(targetList)];

      const targetsStr = uniqueTargets
        .map((t) => (t === "END" ? "END" : `"${t}"`))
        .join(", ");

      if (sourceName === "START") {
        lines.push(
          `  .addConditionalEdges(START, ${routerFnName}, [${targetsStr}])`,
        );
      } else {
        lines.push(
          `  .addConditionalEdges("${sourceName}", ${routerFnName}, [${targetsStr}])`,
        );
      }
      continue;
    }

    // Skip edges that originate FROM a router node — those are covered above
    if (ctx.routerStepIds.has(edge.source)) continue;

    const pairKey = `${edge.source}->${edge.target}`;
    if (processedSources.has(pairKey)) continue;
    processedSources.add(pairKey);

    const sourceName = resolveNodeName(edge.source, ctx, nodeMetaMap);
    const targetName = resolveNodeName(edge.target, ctx, nodeMetaMap);

    if (!sourceName || !targetName) continue;

    if (sourceName === "START") {
      lines.push(`  .addEdge(START, "${targetName}")`);
    } else if (targetName === "END") {
      lines.push(`  .addEdge("${sourceName}", END)`);
    } else {
      lines.push(`  .addEdge("${sourceName}", "${targetName}")`);
    }
  }

  return lines;
}
