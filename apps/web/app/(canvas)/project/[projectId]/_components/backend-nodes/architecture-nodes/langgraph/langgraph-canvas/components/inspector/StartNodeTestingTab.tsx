"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  Activity,
  AlertCircle,
  Sparkles,
  Check,
  Copy,
  Terminal,
  Radio,
} from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { Badge } from "@workspace/ui/components/badge";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs";
import { toast } from "sonner";
import { useSimulationStore } from "@/lib/stores/simulationStore";
import {
  useBackendCanvasStore,
  selectSchemaNodes,
} from "@/lib/stores/backendCanvasStore";
import type { BrowserExecutionResult } from "@/lib/simulation/browserLangGraphRunner";
import type { ServerExecutionStreamEvent } from "@/lib/simulation/server-runner/types";
import { mergeGlobalTransformerNodes } from "@/lib/simulation/transformerRuntime";
import {
  getBrowserCheckpoints,
  clearBrowserThread,
  listAllBrowserThreads,
  BrowserCheckpoint,
} from "@/lib/simulation/indexedDBCheckpointer";
import { getSimulationTable } from "@/lib/simulation/database";
import type {
  SimulationStepLogEntry,
  SimulationStepLogLevel,
  SimulationTraceEntry,
} from "@/lib/simulation/types";

import {
  StartNodeTestingTabProps,
  LLMProvider,
  ActiveSubTab,
  TraceViewMode,
  BatchFormatMode,
  PROVIDER_MODELS,
  TestingHeaderToolbar,
  TestingInputsSection,
  TestingTraceTab,
  TestingLogsTab,
  TestingStateTab,
  TestingCheckpointsTab,
  TestingDbTab,
} from "./testing-tab";

export function StartNodeTestingTab({
  nodes,
  edges,
  stateChannels,
  inputChannels,
  memoryConfig,
}: StartNodeTestingTabProps) {
  // Execution state
  const [isRunning, setIsRunning] = useState(false);
  const [streamEnabled, setStreamEnabled] = useState<boolean>(true);
  const [streamingResponse, setStreamingResponse] = useState<string>("");
  const [streamingNodeLabel, setStreamingNodeLabel] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const [threadId, setThreadId] = useState("session-1");
  const [knownThreads, setKnownThreads] = useState<string[]>(["session-1"]);
  const [activeSubTab, setActiveSubTab] = useState<ActiveSubTab>("trace");

  // LLM Config (default runtime fallback)
  const [provider, setProvider] = useState<LLMProvider>("groq");
  const [modelName, setModelName] = useState<string>("openai/gpt-oss-120b");
  const [apiKey, setApiKey] = useState("");

  // Inputs state
  const [inputValues, setInputValues] = useState<Record<string, unknown>>({});
  const [chatMessage, setChatMessage] = useState("");

  // Outputs & Trace state
  const [executionResult, setExecutionResult] = useState<BrowserExecutionResult | null>(null);
  const [currentStepNode, setCurrentStepNode] = useState<string | null>(null);
  const [checkpoints, setCheckpoints] = useState<BrowserCheckpoint[]>([]);
  const [dbTables, setDbTables] = useState<Array<{ name: string; rows: unknown[] }>>([]);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedResponse, setCopiedResponse] = useState(false);
  const [isTraceExpanded, setIsTraceExpanded] = useState(false);
  const [isInputCollapsed, setIsInputCollapsed] = useState(false);
  const [expandedTraceNodes, setExpandedTraceNodes] = useState<Record<number, boolean>>({});
  const [traceNodeViews, setTraceNodeViews] = useState<Record<number, TraceViewMode>>({});
  const [batchFormatViews, setBatchFormatViews] = useState<Record<number, BatchFormatMode>>({});
  const [expandedBatchRaw, setExpandedBatchRaw] = useState<Record<string, boolean>>({});

  // Logs viewer state
  const [logSearchQuery, setLogSearchQuery] = useState("");
  const [logLevelFilter, setLogLevelFilter] = useState<string>("all");
  const [logNodeFilter, setLogNodeFilter] = useState<string>("all");
  const [expandedLogDetails, setExpandedLogDetails] = useState<Record<string, boolean>>({});
  const [copiedAllLogs, setCopiedAllLogs] = useState(false);

  // Load API keys and saved threads on mount
  useEffect(() => {
    if (typeof window !== "undefined") {
      const savedProvider = (localStorage.getItem("dezign2app_lg_provider") as typeof provider) || "groq";
      setProvider(savedProvider);
      const defaultMod = PROVIDER_MODELS[savedProvider]?.[0]?.id || "openai/gpt-oss-120b";
      setModelName(defaultMod);

      let savedKey = localStorage.getItem(`dezign2app_lg_key_${savedProvider}`) || "";
      if (!savedKey && savedProvider === "groq" && process.env.NEXT_PUBLIC_GROQ_API_KEY) {
        savedKey = process.env.NEXT_PUBLIC_GROQ_API_KEY;
      }
      if (savedKey) setApiKey(savedKey);

      const savedStream = localStorage.getItem("dezign2app_lg_testing_stream");
      if (savedStream === "false") {
        setStreamEnabled(false);
      } else if (savedStream === "true") {
        setStreamEnabled(true);
      }
    }
    loadThreads();
    loadCheckpoints(threadId);
    loadDbTables();

    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleStreamEnabledChange = (enabled: boolean) => {
    setStreamEnabled(enabled);
    if (typeof window !== "undefined") {
      localStorage.setItem("dezign2app_lg_testing_stream", String(enabled));
    }
  };

  const handleStop = () => {
    abortControllerRef.current?.abort();
  };

  // Update checkpointer when thread changes
  useEffect(() => {
    loadCheckpoints(threadId);
  }, [threadId]);

  const loadThreads = async () => {
    try {
      const threads = await listAllBrowserThreads();
      if (threads.length > 0) {
        setKnownThreads(Array.from(new Set(["session-1", ...threads])));
      }
    } catch {
      // fallback
    }
  };

  const loadCheckpoints = async (tid: string) => {
    try {
      const cps = await getBrowserCheckpoints(tid);
      setCheckpoints(cps);
    } catch {
      setCheckpoints([]);
    }
  };

  const loadDbTables = async () => {
    try {
      const rows = await getSimulationTable("records");
      setDbTables([{ name: "records", rows }]);
    } catch {
      setDbTables([]);
    }
  };


  const handleThreadIdChange = (tid: string) => {
    setThreadId(tid);
    setInputValues((prev) => ({ ...prev, thread_id: tid }));
  };

  const handleNewThread = () => {
    const newTid = `session-${Math.floor(Math.random() * 900 + 100)}`;
    setThreadId(newTid);
    setInputValues((prev) => ({ ...prev, thread_id: newTid }));
    setKnownThreads((prev) => Array.from(new Set([...prev, newTid])));
    setExecutionResult(null);
    toast.success(`Started new memory thread: ${newTid}`);
  };

  const resolveCheckpointerConnection = () => {
    if (!memoryConfig || memoryConfig.enabled === false) return undefined;
    const engine = memoryConfig.checkpointer || "memory";
    if (engine !== "postgres" && engine !== "redis") return undefined;

    const allNodes = selectSchemaNodes(useBackendCanvasStore.getState());
    const targetId = memoryConfig.checkpointerNodeId;
    const targetNode = targetId
      ? allNodes.find((n) => n.id === targetId)
      : allNodes.find((n) =>
          engine === "postgres"
            ? n?.type === "database" && n.data?.dbEngine === "postgres"
            : n?.type === "redis_instance" || (n?.type === "database" && n.data?.dbEngine === "redis")
        );

    if (!targetNode?.data) {
      return {
        host: "localhost",
        port: engine === "postgres" ? 5432 : 6379,
        database: engine === "postgres" ? "postgres" : undefined,
        user: engine === "postgres" ? "postgres" : undefined,
        password: engine === "postgres" ? "postgres" : undefined,
        connectionStringEnv: memoryConfig.checkpointerEnvVar,
      };
    }

    const d = targetNode.data;
    return {
      host: d.host || "localhost",
      port: Number(d.port) || (engine === "postgres" ? 5432 : 6379),
      database: d.database || (engine === "postgres" ? "postgres" : undefined),
      user: d.user || d.username || (engine === "postgres" ? "postgres" : undefined),
      password: d.password,
      connectionString: d.connectionString,
      connectionStringEnv: d.connectionStringEnv || memoryConfig.checkpointerEnvVar,
    };
  };

  const handleClearThread = async () => {
    try {
      const checkpointerConnection = resolveCheckpointerConnection();
      await fetch("/api/langgraph/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "clear",
          threadId,
          memoryConfig,
          checkpointerConnection,
        }),
      });
    } catch {}
    await clearBrowserThread(threadId);
    setCheckpoints([]);
    setExecutionResult(null);
    useSimulationStore.setState({ currentNodeId: undefined, activeNodeIds: [] });
    toast.success(`Cleared checkpoints for ${threadId}`);
  };

  const handleExecute = async (overrideMsg?: string | React.SyntheticEvent) => {
    if (isRunning) return;
    setIsRunning(true);
    setCurrentStepNode(null);
    setStreamingResponse("");
    setStreamingNodeLabel(null);

    const explicitMsg =
      typeof overrideMsg === "string" ? overrideMsg : undefined;

    const rawThreadId = inputValues.thread_id;
    const threadIdFromInputs = typeof rawThreadId === "string" ? rawThreadId : "";
    const effectiveThreadId = (threadId || threadIdFromInputs || "session-1").trim();

    if (effectiveThreadId && !knownThreads.includes(effectiveThreadId)) {
      setKnownThreads((prev) => Array.from(new Set([...prev, effectiveThreadId])));
    }

    // Merge chatMessage and thread_id into inputValues
    const finalInputs = { ...inputValues };
    finalInputs.thread_id = effectiveThreadId;
    const msgChannel = inputChannels.find(
      (c) => c.key === "message" || c.key === "messages" || c.key === "prompt"
    );
    const effectiveMsg =
      (explicitMsg !== undefined ? explicitMsg : chatMessage).trim() ||
      (msgChannel ? String(inputValues[msgChannel.key] ?? "").trim() : "");
    if (effectiveMsg) {
      finalInputs["messages"] = effectiveMsg;
      if (msgChannel) {
        finalInputs[msgChannel.key] = effectiveMsg;
      }
    }

    // Reset store highlights
    useSimulationStore.setState({
      status: "running",
      currentNodeId: "START",
      activeNodeIds: ["START"],
      activeEdgeIds: [],
    });

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const checkpointerConnection = resolveCheckpointerConnection();
      const executionNodes = mergeGlobalTransformerNodes(
        nodes,
        useBackendCanvasStore.getState().nodes,
      );
      // Execute real Node.js StateGraph via Next.js backend API
      const res = await fetch("/api/langgraph/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          nodes: executionNodes,
          edges,
          stateChannels,
          inputChannels,
          memoryConfig,
          checkpointerConnection,
          inputValues: finalInputs,
          threadId: effectiveThreadId,
          provider,
          apiKey: apiKey.trim() || undefined,
          modelName,
          stream: streamEnabled,
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Server returned HTTP ${res.status}: ${errText}`);
      }

      const contentType = res.headers.get("content-type") || "";
      let result: (BrowserExecutionResult & { checkpoints?: BrowserCheckpoint[] }) | null = null;

      if (streamEnabled && contentType.includes("text/event-stream") && res.body) {
        setExecutionResult({
          finalState: {},
          trace: [],
          logs: [],
          totalDurationMs: 0,
          visitedNodes: ["START"],
        });

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let sseBuffer = "";

        const applyStreamEvent = (event: ServerExecutionStreamEvent) => {
          switch (event.type) {
            case "node_start": {
              setCurrentStepNode(event.nodeId);
              const startedNode = nodes.find((n) => n.id === event.nodeId);
              const startedStepType =
                startedNode?.data && "stepType" in startedNode.data
                  ? startedNode.data.stepType
                  : undefined;
              const isLlmNode =
                startedNode?.type === "langgraph_agent" ||
                startedNode?.type === "langgraph_node" ||
                (startedNode?.type === "step" &&
                  (startedStepType === "llm_call" ||
                    startedStepType === "summarizer" ||
                    startedStepType === "evaluator"));
              if (isLlmNode) {
                setStreamingNodeLabel(event.nodeLabel);
              }
              useSimulationStore.setState((prev) => ({
                currentNodeId: event.nodeId,
                activeNodeIds: Array.from(new Set([...prev.activeNodeIds, event.nodeId])),
              }));
              break;
            }
            case "llm_delta": {
              setStreamingResponse(event.content);
              setStreamingNodeLabel(event.nodeLabel);
              setExecutionResult((prev) => {
                const base = prev || {
                  finalState: {},
                  trace: [],
                  logs: [],
                  totalDurationMs: 0,
                  visitedNodes: ["START"],
                };
                const liveId = `live_${event.nodeId}`;
                const existingIdx = base.trace.findIndex((t) => t.id === liveId);
                const prevBatches =
                  existingIdx >= 0 &&
                  base.trace[existingIdx]?.output &&
                  typeof base.trace[existingIdx].output === "object" &&
                  Array.isArray((base.trace[existingIdx].output as { streamBatches?: unknown[] }).streamBatches)
                    ? ((base.trace[existingIdx].output as { streamBatches: unknown[] }).streamBatches)
                    : [];
                const liveEntry: SimulationTraceEntry = {
                  id: liveId,
                  kind: "step",
                  label: event.nodeLabel,
                  status: "completed",
                  nodeId: event.nodeId,
                  output: {
                    response: event.content,
                    streamBatches: [...prevBatches, event.batch],
                    streamBatchCount: prevBatches.length + 1,
                  },
                };
                const nextTrace =
                  existingIdx >= 0
                    ? base.trace.map((item, i) => (i === existingIdx ? liveEntry : item))
                    : [...base.trace, liveEntry];
                return {
                  ...base,
                  latestAssistantResponse: event.content,
                  trace: nextTrace,
                };
              });
              break;
            }
            case "log": {
              setExecutionResult((prev) => {
                const base = prev || {
                  finalState: {},
                  trace: [],
                  logs: [],
                  totalDurationMs: 0,
                  visitedNodes: ["START"],
                };
                return {
                  ...base,
                  logs: [...(base.logs || []), event.entry],
                };
              });
              break;
            }
            case "node_complete": {
              setExecutionResult((prev) => {
                const base = prev || {
                  finalState: {},
                  trace: [],
                  logs: [],
                  totalDurationMs: 0,
                  visitedNodes: ["START"],
                };
                const liveId = `live_${event.traceEntry.nodeId}`;
                const filtered = base.trace.filter((t) => t.id !== liveId);
                return {
                  ...base,
                  trace: [...filtered, event.traceEntry],
                  visitedNodes: event.visitedNodes,
                };
              });
              break;
            }
            case "result": {
              result = event.result as BrowserExecutionResult & { checkpoints?: BrowserCheckpoint[] };
              setExecutionResult(result);
              break;
            }
            case "error": {
              result = (event.result as BrowserExecutionResult & { checkpoints?: BrowserCheckpoint[] }) || {
                finalState: {},
                trace: [],
                totalDurationMs: 0,
                visitedNodes: [],
                error: event.error,
              };
              setExecutionResult(result);
              break;
            }
          }
        };

        const processBlock = (block: string) => {
          const lines = block.split("\n");
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith("data:")) continue;
            const jsonText = line.slice(5).trim();
            if (!jsonText) continue;
            try {
              const parsed = JSON.parse(jsonText) as ServerExecutionStreamEvent;
              applyStreamEvent(parsed);
            } catch {
              // ignore malformed SSE JSON line
            }
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
          const blocks = sseBuffer.split("\n\n");
          sseBuffer = blocks.pop() || "";
          for (const block of blocks) {
            if (block.trim()) processBlock(block);
          }
        }
        if (sseBuffer.trim()) {
          processBlock(sseBuffer);
        }
      } else {
        result = (await res.json()) as BrowserExecutionResult & {
          checkpoints?: BrowserCheckpoint[];
        };

        // Animate executed steps smoothly on the canvas
        if (Array.isArray(result.trace)) {
          for (const step of result.trace) {
            const stepNodeId = step.nodeId;
            if (stepNodeId) {
              setCurrentStepNode(stepNodeId);
              useSimulationStore.setState((prev) => ({
                currentNodeId: stepNodeId,
                activeNodeIds: Array.from(new Set([...prev.activeNodeIds, stepNodeId])),
              }));
              await new Promise((r) => setTimeout(r, 100));
            }
          }
        }
        setExecutionResult(result);
      }

      if (!result) {
        return;
      }

      if (Array.isArray(result.checkpoints) && result.checkpoints.length > 0) {
        setCheckpoints(result.checkpoints);
      }

      useSimulationStore.setState({
        status: result.error ? "failed" : "completed",
        currentNodeId: undefined,
        trace: result.trace,
      });

      await loadDbTables();

      if (result.error) {
        toast.error(`Execution error: ${result.error}`);
      } else {
        toast.success(
          `Graph completed in ${result.totalDurationMs}ms (Node.js @langchain/langgraph)`,
        );
      }
      setChatMessage("");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        toast.info("Streaming execution stopped");
        useSimulationStore.setState({ status: "completed", currentNodeId: undefined });
      } else {
        console.error(err);
        const errMsg = err instanceof Error ? err.message : String(err);
        toast.error(`Execution failed: ${errMsg}`);
        useSimulationStore.setState({ status: "failed", currentNodeId: undefined });
        setExecutionResult({
          finalState: {},
          trace: [],
          totalDurationMs: 0,
          visitedNodes: [],
          error: errMsg,
        });
      }
    } finally {
      abortControllerRef.current = null;
      setIsRunning(false);
      setCurrentStepNode(null);
      setStreamingNodeLabel(null);
    }
  };

  const copyStateJson = () => {
    if (!executionResult?.finalState) return;
    navigator.clipboard.writeText(JSON.stringify(executionResult.finalState, null, 2));
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
    toast.success("State copied to clipboard");
  };

  const displayedResponse =
    isRunning && streamEnabled
      ? streamingResponse
      : executionResult?.latestAssistantResponse || streamingResponse;

  const copyResponseText = () => {
    if (!displayedResponse) return;
    navigator.clipboard.writeText(displayedResponse);
    setCopiedResponse(true);
    setTimeout(() => setCopiedResponse(false), 2000);
    toast.success("Response copied to clipboard");
  };

  // Consolidated execution logs across all steps configured in LangGraph
  const allLogs = useMemo<SimulationStepLogEntry[]>(() => {
    if (!executionResult) return [];
    if (executionResult.logs && executionResult.logs.length > 0) {
      return executionResult.logs;
    }
    const fromTrace = executionResult.trace.flatMap((t) => t.logs || []);
    if (fromTrace.length > 0) return fromTrace;
    return executionResult.trace.map((t) => ({
      timestamp: Date.now(),
      level: (t.status === "failed" ? "error" : "step") as SimulationStepLogLevel,
      message: `Step "${t.label}" (${t.nodeId}) executed with status: ${t.status}`,
      nodeId: t.nodeId,
      nodeLabel: t.label,
      details: t.output,
    }));
  }, [executionResult]);

  const allLogNodes = useMemo(() => {
    const map = new Map<string, string>();
    for (const log of allLogs) {
      if (log.nodeId) {
        map.set(log.nodeId, log.nodeLabel || log.nodeId);
      }
    }
    for (const n of nodes) {
      map.set(n.id, (n.data as { label?: string })?.label || n.id);
    }
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [allLogs, nodes]);

  const filteredLogs = useMemo(() => {
    return allLogs.filter((log) => {
      if (logLevelFilter !== "all" && log.level !== logLevelFilter) return false;
      if (logNodeFilter !== "all" && log.nodeId !== logNodeFilter) return false;
      if (logSearchQuery.trim()) {
        const q = logSearchQuery.toLowerCase();
        const matchMsg = log.message.toLowerCase().includes(q);
        const matchLabel = log.nodeLabel?.toLowerCase().includes(q);
        const matchNode = log.nodeId?.toLowerCase().includes(q);
        const matchDetails = log.details ? JSON.stringify(log.details).toLowerCase().includes(q) : false;
        if (!matchMsg && !matchLabel && !matchNode && !matchDetails) return false;
      }
      return true;
    });
  }, [allLogs, logLevelFilter, logNodeFilter, logSearchQuery]);

  const logStats = useMemo(() => {
    const errorCount = allLogs.filter((l) => l.level === "error").length;
    const warnCount = allLogs.filter((l) => l.level === "warn").length;
    const llmCount = allLogs.filter((l) => l.level === "llm").length;
    const toolCount = allLogs.filter((l) => l.level === "tool").length;
    const stepCount = allLogs.filter((l) => l.level === "step").length;
    const configCount = allLogs.filter((l) => l.level === "config").length;
    const stateCount = allLogs.filter((l) => l.level === "state").length;
    return { errorCount, warnCount, llmCount, toolCount, stepCount, configCount, stateCount };
  }, [allLogs]);

  const handleCopyAllLogs = () => {
    if (allLogs.length === 0) return;
    const formatted = allLogs
      .map((l) => {
        const time = new Date(l.timestamp).toISOString();
        const node = l.nodeLabel ? `[${l.nodeLabel}]` : l.nodeId ? `[${l.nodeId}]` : "";
        const lvl = l.level.toUpperCase().padEnd(10);
        const details = l.details ? `\nDetails: ${JSON.stringify(l.details, null, 2)}` : "";
        return `${time} | ${lvl} | ${node} ${l.message}${details}`;
      })
      .join("\n\n");
    navigator.clipboard.writeText(formatted);
    setCopiedAllLogs(true);
    toast.success(`Copied ${allLogs.length} logs to clipboard`);
    setTimeout(() => setCopiedAllLogs(false), 2000);
  };

  return (
    <div className="flex flex-col h-full overflow-hidden text-xs bg-card/40">
      {/* ── Top Header Toolbar ── */}
      <TestingHeaderToolbar
        memoryConfig={memoryConfig}
        threadId={threadId}
        setThreadId={handleThreadIdChange}
        knownThreads={knownThreads}
        handleNewThread={handleNewThread}
        streamEnabled={streamEnabled}
        setStreamEnabled={handleStreamEnabledChange}
        isRunning={isRunning}
      />

      {/* ── Scrollable Body ── */}
      <div className="flex-1 overflow-y-auto hide-scrollbar p-3.5 flex flex-col gap-3.5">
        {/* Active Node Highlight Indicator */}
        {isRunning && currentStepNode && (
          <div className="flex items-center gap-2 p-2.5 rounded-lg bg-sky-500/10 border border-sky-500/30 text-sky-400 animate-pulse">
            <Activity className="w-3.5 h-3.5 animate-spin" />
            <span className="font-semibold text-xs">
              Executing node: <code className="font-mono bg-sky-500/20 px-1 rounded">{currentStepNode}</code>
            </span>
          </div>
        )}

        {/* ── Actual Error Display ── */}
        {executionResult?.error && (
          <div className="p-3.5 rounded-xl border border-destructive/40 bg-destructive/10 text-destructive flex flex-col gap-2 shadow-sm animate-in fade-in">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-bold text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 text-destructive" />
                <span>Actual Execution Error</span>
              </div>
              <Button
                size="sm"
                variant="ghost"
                className="h-5 text-[10px] px-1.5 gap-1 text-destructive hover:bg-destructive/20"
                onClick={() => {
                  navigator.clipboard.writeText(executionResult.error || "");
                  toast.success("Error message copied");
                }}
              >
                <Copy className="w-2.5 h-2.5" /> Copy Error
              </Button>
            </div>
            <p className="text-[11px] font-mono leading-relaxed bg-background/90 text-destructive p-2.5 rounded-lg border border-destructive/20 whitespace-pre-wrap select-text max-h-[180px] overflow-y-auto hide-scrollbar">
              {executionResult.error}
            </p>
          </div>
        )}

        {/* ── Actual Response Display ── */}
        {(Boolean(displayedResponse) || (isRunning && streamEnabled && Boolean(streamingNodeLabel))) && (
          <div
            className={`p-3.5 rounded-xl border flex flex-col gap-2 shadow-sm animate-in fade-in ${
              isRunning && streamEnabled
                ? "border-cyan-500/40 bg-cyan-500/5"
                : "border-emerald-500/30 bg-emerald-500/5"
            }`}
          >
            <div className="flex items-center justify-between">
              <div
                className={`flex items-center gap-1.5 font-bold text-xs ${
                  isRunning && streamEnabled ? "text-cyan-400" : "text-emerald-400"
                }`}
              >
                {isRunning && streamEnabled ? (
                  <Radio className="w-3.5 h-3.5 text-cyan-400 animate-pulse" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                )}
                <span>
                  {isRunning && streamEnabled
                    ? `Streaming Response${streamingNodeLabel ? ` (${streamingNodeLabel})` : ""}`
                    : "Actual Output Response"}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {isRunning && streamEnabled ? (
                  <Badge
                    variant="outline"
                    className="text-[9px] bg-cyan-500/10 text-cyan-400 border-cyan-500/30 px-1.5 py-0 h-4 animate-pulse"
                  >
                    Live SSE
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="text-[9px] bg-emerald-500/10 text-emerald-400 border-emerald-500/20 px-1.5 py-0 h-4"
                  >
                    200 OK · {executionResult?.totalDurationMs ?? 0}ms
                  </Badge>
                )}
                {displayedResponse && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-5 text-[10px] px-1.5 gap-1 text-muted-foreground hover:text-foreground"
                    onClick={copyResponseText}
                  >
                    {copiedResponse ? <Check className="w-2.5 h-2.5 text-emerald-400" /> : <Copy className="w-2.5 h-2.5" />}
                    Copy
                  </Button>
                )}
              </div>
            </div>
            <div className="text-xs leading-relaxed text-foreground bg-background/90 p-3 rounded-lg border border-border/60 select-text whitespace-pre-wrap font-sans max-h-[220px] overflow-y-auto hide-scrollbar">
              {displayedResponse || (
                <span className="text-muted-foreground italic">Waiting for first token...</span>
              )}
              {isRunning && streamEnabled && displayedResponse && (
                <span className="inline-block w-1.5 h-3.5 ml-0.5 align-middle bg-cyan-400 animate-pulse" />
              )}
            </div>
          </div>
        )}

        {/* ── Inputs Section ── */}
        <TestingInputsSection
          inputChannels={inputChannels}
          inputValues={inputValues}
          setInputValues={setInputValues}
          chatMessage={chatMessage}
          setChatMessage={setChatMessage}
          handleExecute={handleExecute}
          handleStop={handleStop}
          isRunning={isRunning}
          handleClearThread={handleClearThread}
          isInputCollapsed={isInputCollapsed}
          setIsInputCollapsed={setIsInputCollapsed}
          threadId={threadId}
          setThreadId={handleThreadIdChange}
          knownThreads={knownThreads}
          handleNewThread={handleNewThread}
        />

        {/* ── Results Tabs ── */}
        <div className="flex flex-col gap-2">
          <Tabs
            value={activeSubTab}
            onValueChange={(val) => setActiveSubTab(val as typeof activeSubTab)}
            className="w-full"
          >
            <TabsList className="w-full grid grid-cols-5 h-7 p-0.5 bg-muted/60">
              <TabsTrigger value="trace" className="text-[10px] py-1">
                Trace ({executionResult?.visitedNodes.length || 0})
              </TabsTrigger>
              <TabsTrigger value="logs" className="text-[10px] py-1 flex items-center justify-center gap-1">
                <Terminal className="w-2.5 h-2.5 text-blue-400" />
                <span>Logs</span>
                {allLogs.length > 0 && (
                  <span className="text-[8.5px] px-1 py-0 rounded bg-blue-500/20 text-blue-300 font-mono font-semibold">
                    {allLogs.length}
                  </span>
                )}
              </TabsTrigger>
              <TabsTrigger value="state" className="text-[10px] py-1">
                State
              </TabsTrigger>
              <TabsTrigger value="checkpoints" className="text-[10px] py-1">
                Memory ({checkpoints.length})
              </TabsTrigger>
              <TabsTrigger value="db" className="text-[10px] py-1">
                DB ({dbTables.reduce((a, t) => a + t.rows.length, 0)})
              </TabsTrigger>
            </TabsList>

            {/* 1. Trace Tab */}
            <TabsContent value="trace" className="flex flex-col gap-2 pt-2 m-0">
              <TestingTraceTab
                executionResult={executionResult}
                nodes={nodes}
                edges={edges}
                expandedTraceNodes={expandedTraceNodes}
                setExpandedTraceNodes={setExpandedTraceNodes}
                traceNodeViews={traceNodeViews}
                setTraceNodeViews={setTraceNodeViews}
                batchFormatViews={batchFormatViews}
                setBatchFormatViews={setBatchFormatViews}
                expandedBatchRaw={expandedBatchRaw}
                expandedLogDetails={expandedLogDetails}
                setExpandedLogDetails={setExpandedLogDetails}
                provider={provider}
                modelName={modelName}
              />
            </TabsContent>

            {/* 2. Logs Tab (All Steps Configured in LangGraph Node) */}
            <TabsContent value="logs" className="flex flex-col gap-2 pt-2 m-0">
              <TestingLogsTab
                allLogs={allLogs}
                filteredLogs={filteredLogs}
                allLogNodes={allLogNodes}
                logStats={logStats}
                logSearchQuery={logSearchQuery}
                setLogSearchQuery={setLogSearchQuery}
                logNodeFilter={logNodeFilter}
                setLogNodeFilter={setLogNodeFilter}
                logLevelFilter={logLevelFilter}
                setLogLevelFilter={setLogLevelFilter}
                copiedAllLogs={copiedAllLogs}
                handleCopyAllLogs={handleCopyAllLogs}
                expandedLogDetails={expandedLogDetails}
                setExpandedLogDetails={setExpandedLogDetails}
                isTraceExpanded={isTraceExpanded}
              />
            </TabsContent>

            {/* 3. Final State Tab */}
            <TabsContent value="state" className="flex flex-col gap-2 pt-2 m-0">
              <TestingStateTab
                finalState={executionResult?.finalState}
                isTraceExpanded={isTraceExpanded}
                copiedKey={copiedKey}
                copyStateJson={copyStateJson}
              />
            </TabsContent>

            {/* 4. Checkpoints Tab */}
            <TabsContent value="checkpoints" className="flex flex-col gap-2 pt-2 m-0">
              <TestingCheckpointsTab
                checkpoints={checkpoints}
                threadId={threadId}
                isTraceExpanded={isTraceExpanded}
              />
            </TabsContent>

            {/* 5. DB Tables Tab */}
            <TabsContent value="db" className="flex flex-col gap-2 pt-2 m-0">
              <TestingDbTab
                dbTables={dbTables}
                isTraceExpanded={isTraceExpanded}
              />
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
