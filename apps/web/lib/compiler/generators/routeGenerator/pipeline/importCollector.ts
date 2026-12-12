import { PipelineStep, BackendNode } from "@workspace/canvas/types";
import { toVarName } from "../../../utils";
import { getPaymentsActionDefinition, getWebSocketEmitterFunctionName } from "@workspace/canvas";
import { toCamelCase } from "../../../langgraph/typescript/v1/utils";

/**
 * Resolves the graph variable name, import path, and agent label for a LangGraph step.
 * Uses allNodes from the canvas to look up the actual target node by `langGraphTargetNodeId`.
 */
export function resolveLangGraphTarget(
  s: PipelineStep,
  allNodes?: BackendNode[],
): { graphName: string; importPath: string; rawLabel: string } {
  if (s.functionRef?.name && s.functionRef?.importPath && s.functionRef.importPath.startsWith("@")) {
    const rawLabel = (s.name || "agent").replace(/\s+history$/i, "").trim() || "agent";
    return {
      graphName: s.functionRef.name,
      importPath: s.functionRef.importPath,
      rawLabel,
    };
  }

  const targetNode =
    s.langGraphTargetNodeId && allNodes
      ? allNodes.find((n) => n.id === s.langGraphTargetNodeId)
      : undefined;

  const nodeLabel = targetNode?.data?.label || targetNode?.id;
  const isCleanTargetId =
    s.langGraphTargetNodeId &&
    !/^[0-9]/.test(s.langGraphTargetNodeId) &&
    !s.langGraphTargetNodeId.includes("-") &&
    s.langGraphTargetNodeId.length < 20;

  const rawLabel = (
    nodeLabel ||
    (isCleanTargetId ? s.langGraphTargetNodeId : s.name) ||
    "agent"
  ).replace(/\s+history$/i, "").trim() || "agent";

  const trimmed = rawLabel.trim();
  const base = trimmed.replace(/[/\\?%*:|"<>]/g, "-").replace(/\s+/g, "-") || "agent";
  const pkgSlug =
    base
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "-")
      .replace(/^-+|-+$/g, "") || "agent";

  const importPath =
    s.functionRef?.importPath && s.functionRef.importPath.startsWith("@")
      ? s.functionRef.importPath
      : `@workspace/langgraph-${pkgSlug.replace(/^langgraph-/, "")}`;

  const graphName =
    s.functionRef?.name || `${toCamelCase(rawLabel)}Graph`;

  return { graphName, importPath, rawLabel };
}

function buildCanvasTypeImportMap(allNodes?: BackendNode[]): Map<string, string> {
  const map = new Map<string, string>();
  if (!Array.isArray(allNodes) || allNodes.length === 0) {
    return map;
  }

  for (const n of allNodes) {
    if (n.type !== "types") continue;

    const isLangGraphDerivedNode = Boolean(
      n.data?.isLangGraphPackage ||
        n.data?.sourceLangGraphId ||
        n.id.startsWith("types-langgraph-") ||
        (n.data?.isPackageNode && n.data?.packageName?.startsWith("@workspace/")),
    );
    if (isLangGraphDerivedNode) continue;

    const isPackageNode = Boolean(
      n.data?.isPackageNode ||
        (n.data?.packageSources && n.data.packageSources.length > 0 && !n.data?.isExtended),
    );

    if (n.data?.definitionMode === "raw" && n.data?.rawTypeScript) {
      const matches = n.data.rawTypeScript.matchAll(
        /export\s+(?:type|interface|enum|const|function|class)\s+([A-Za-z0-9_]+)/g,
      );
      for (const m of matches) {
        const name = m[1]?.trim();
        if (name) {
          map.set(name, "@workspace/types");
        }
      }
    }

    const typesList = Array.isArray(n.data?.types) ? n.data.types : [];
    for (const item of typesList) {
      const name = item.name?.trim();
      if (!name) continue;
      const isPackageType =
        (isPackageNode || Boolean(item.packageSource) || Boolean(n.data?.packageName)) &&
        !item.extendedFrom;
      const importPath = isPackageType
        ? item.packageSource || n.data?.packageName || "@workspace/types"
        : "@workspace/types";
      if (!map.has(name) || !isPackageType) {
        map.set(name, importPath);
      }
    }
  }

  return map;
}

/**
 * Builds an import map from pipeline steps (including recursive nested branches).
 * Returns a map of { importPath -> Set<functionName> }.
 */
export function collectPipelineImports(
  steps: PipelineStep[],
  allNodes?: BackendNode[],
): Map<string, Set<string>> {
  const imports = new Map<string, Set<string>>();
  const canvasTypeImportMap = buildCanvasTypeImportMap(allNodes);

  function addImport(importPath: string, symbolName: string): void {
    if (!importPath || !symbolName) return;
    const existing = imports.get(importPath);
    if (existing) {
      existing.add(symbolName);
    } else {
      imports.set(importPath, new Set([symbolName]));
    }
  }

  function addStepImports(s: PipelineStep): void {
    if (
      s.type === "variable" &&
      s.enabled !== false &&
      s.variableOperation !== "assign" &&
      s.variableDataType &&
      canvasTypeImportMap.size > 0
    ) {
      const tokens = s.variableDataType.match(/\b[A-Za-z_$][A-Za-z0-9_$]*\b/g) || [];
      for (const token of tokens) {
        const typeImportPath = canvasTypeImportMap.get(token);
        if (typeImportPath) {
          addImport(typeImportPath, token);
        }
      }
    }
    if (s.functionRef && s.enabled !== false) {
      const name = toVarName(s.functionRef.name || "fn");
      let importPath = s.functionRef.importPath || "";

      if (s.type === "payments_operation") {
        const def = getPaymentsActionDefinition(s.paymentsAction || "create_checkout");
        const helperName = def?.helperName || name;
        addImport(
          importPath === "@/lib/creem" || !importPath ? "../lib/creem" : importPath,
          helperName,
        );
      } else {
        if (s.type === "email_send" && (importPath === "@/lib/resend" || !importPath)) {
          importPath = "../lib/resend";
        }

        if (s.type === "transform" || importPath.includes("transformers")) {
          if (s.functionRef.isGlobal || importPath.startsWith("@workspace/transformers")) {
            importPath = "@workspace/transformers";
          } else if (
            importPath.startsWith("@/services/") ||
            importPath.startsWith("@workspace/services/") ||
            importPath.startsWith("@/")
          ) {
            importPath = `../transformers/${name}`;
          }
        } else if (
          s.type === "storage_operation" ||
          importPath.endsWith("/operations") ||
          importPath.endsWith("/buckets") ||
          importPath.endsWith("/client")
        ) {
          if (importPath.startsWith("@workspace/") && !importPath.startsWith("@workspace/storage")) {
            const parts = importPath.split("/");
            const subPath = parts.slice(2).join("/");
            importPath = subPath ? `@workspace/storage/${subPath}` : "@workspace/storage";
          }
        }

        addImport(importPath, name);
      }
    } else if (s.type === "langgraph_invoke" && s.enabled !== false) {
      const { graphName, importPath } = resolveLangGraphTarget(s, allNodes);
      const existing = imports.get(importPath);
      if (existing) {
        existing.add(graphName);
      } else {
        imports.set(importPath, new Set([graphName]));
      }

      if (s.langGraphMessagesConfig) {
        const set = imports.get(importPath)!;
        if (s.langGraphMessagesConfig.mode === "bulk") {
          set.add("HumanMessage");
          set.add("SystemMessage");
          set.add("AIMessage");
        } else {
          set.add("HumanMessage");
          if (s.langGraphMessagesConfig.systemMessageSource?.trim()) {
            set.add("SystemMessage");
          }
          if (s.langGraphMessagesConfig.aiMessageSource?.trim()) {
            set.add("AIMessage");
          }
        }
      }

      if (s.langGraphStreamingEnabled) {
        const streamProtocol = s.langGraphStreamingProtocol || "sse";
        if (streamProtocol === "sse") {
          const ssePath = "../lib";
          const sseExisting = imports.get(ssePath);
          if (sseExisting) {
            sseExisting.add("sseBroadcast");
          } else {
            imports.set(ssePath, new Set(["sseBroadcast"]));
          }
        } else if (streamProtocol === "websocket") {
          const wsPath = "../lib";
          const wsExisting = imports.get(wsPath);
          if (wsExisting) {
            wsExisting.add("wsBroadcast");
          } else {
            imports.set(wsPath, new Set(["wsBroadcast"]));
          }
        } else if (streamProtocol === "kafka") {
          const kafkaPath = "@workspace/kafka";
          const kafkaExisting = imports.get(kafkaPath);
          if (kafkaExisting) {
            kafkaExisting.add("publishKafkaEvent");
          } else {
            imports.set(kafkaPath, new Set(["publishKafkaEvent"]));
          }
        } else if (streamProtocol === "redis_stream") {
          const redisPath = "@workspace/redis";
          const redisExisting = imports.get(redisPath);
          if (redisExisting) {
            redisExisting.add("getRedisClient");
          } else {
            imports.set(redisPath, new Set(["getRedisClient"]));
          }
        }
      }
    } else if (s.type === "websocket" && s.enabled !== false) {
      const sio = s.clientDeliverySocketIo;
      const isEmitWithAck =
        sio?.action === "emitWithAck" ||
        (sio?.ack?.enabled && sio?.ack?.mode === "emitWithAck");
      const fnName =
        sio?.action === "fetchSockets"
          ? "wsFetchSockets"
          : isEmitWithAck
            ? "wsEmitWithAck"
            : "wsBroadcast";
      addImport("../lib", fnName);
    } else if (s.type === "websocket_emit" && s.enabled !== false) {
      const fnName =
        s.functionRef?.name ||
        getWebSocketEmitterFunctionName(s.name || "message", "server");
      addImport("../lib", fnName);
    } else if (s.type === "push_to_client" && s.enabled !== false) {
      const protocol = s.clientDeliveryProtocol || "SSE";
      let fnName: string | null = null;
      if (protocol === "SSE") {
        fnName = "sseBroadcast";
      } else if (protocol === "WEBSOCKET") {
        fnName = "wsBroadcast";
      } else if (protocol === "WEBRTC") {
        fnName = "webrtcBroadcast";
      }
      if (fnName) {
        const importPath = "../lib";
        const existing = imports.get(importPath);
        if (existing) {
          existing.add(fnName);
        } else {
          imports.set(importPath, new Set([fnName]));
        }
      }
    } else if (s.type === "auth_verify" && s.enabled !== false) {
      // Shared verification helper generated per service in src/middleware/verifyToken.ts
      addImport("../middleware/verifyToken", "verifyAuthToken");
    } else if (s.type === "email_send" && s.enabled !== false) {
      const fnName =
        s.emailMode === "batch"
          ? "sendBatchEmails"
          : s.emailMode === "reply"
            ? "replyToEmail"
            : "sendEmail";
      addImport("../lib/resend", fnName);
    } else if (s.type === "payments_operation" && s.enabled !== false) {
      const def = getPaymentsActionDefinition(s.paymentsAction || "create_checkout");
      addImport("../lib/creem", def?.helperName || "createCheckout");
    }

    // Cache Miss imports for Redis operations
    if (
      s.type === "redis_operation" &&
      s.cacheMiss?.enabled &&
      s.enabled !== false
    ) {
      if (s.cacheMiss.action === "fallback_db" && s.cacheMiss.functionRef?.name) {
        const dbName = toVarName(s.cacheMiss.functionRef.name);
        const dbPath = s.cacheMiss.functionRef.importPath || "@workspace/db";
        const existing = imports.get(dbPath);
        if (existing) {
          existing.add(dbName);
        } else {
          imports.set(dbPath, new Set([dbName]));
        }
      }

      if (
        s.cacheMiss.writeBackToCache &&
        s.cacheMiss.writeBackFunctionRef?.name
      ) {
        const writeBackFn = toVarName(s.cacheMiss.writeBackFunctionRef.name);
        const redisPath =
          s.cacheMiss.writeBackFunctionRef.importPath ||
          s.functionRef?.importPath ||
          "@workspace/redis";
        const existing = imports.get(redisPath);
        if (existing) {
          existing.add(writeBackFn);
        } else {
          imports.set(redisPath, new Set([writeBackFn]));
        }
      }
    }
    if (s.thenSteps) s.thenSteps.forEach(addStepImports);
    if (s.elseSteps) s.elseSteps.forEach(addStepImports);
    if (s.trySteps) s.trySteps.forEach(addStepImports);
    if (s.catchSteps) s.catchSteps.forEach(addStepImports);
    if (s.cacheMissSteps) s.cacheMissSteps.forEach(addStepImports);
    if (s.switchCases) s.switchCases.forEach((c) => c.steps?.forEach(addStepImports));
    if (s.switchDefault) s.switchDefault.forEach(addStepImports);
    if (s.parallelBranches) s.parallelBranches.forEach((b) => b.steps?.forEach(addStepImports));
    if (s.loopBody) s.loopBody.forEach(addStepImports);
  }

  for (const step of steps) {
    addStepImports(step);
  }

  return imports;
}
