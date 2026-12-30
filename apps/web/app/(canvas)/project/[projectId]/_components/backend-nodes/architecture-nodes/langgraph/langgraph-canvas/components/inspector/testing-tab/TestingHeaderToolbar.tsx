import React from "react";
import {
  Play,
  Plus,
  Radio,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { Badge } from "@workspace/ui/components/badge";
import { Switch } from "@workspace/ui/components/switch";
import { cn } from "@workspace/ui/lib/utils";
import type { LangGraphMemoryConfig } from "@workspace/canvas";
import { LocalInput } from "../../../../../common";
import {
  LLMProvider,
} from "./types";

export interface TestingHeaderToolbarProps {
  memoryConfig?: LangGraphMemoryConfig;
  threadId: string;
  setThreadId: (tid: string) => void;
  knownThreads: string[];
  handleNewThread: () => void;
  provider?: LLMProvider;
  handleProviderChange?: (p: LLMProvider) => void;
  modelName?: string;
  setModelName?: (m: string) => void;
  apiKey?: string;
  handleSaveApiKey?: (k: string) => void;
  showKeyInput?: boolean;
  setShowKeyInput?: React.Dispatch<React.SetStateAction<boolean>>;
  streamEnabled?: boolean;
  setStreamEnabled?: (enabled: boolean) => void;
  isRunning?: boolean;
}

export function TestingHeaderToolbar({
  memoryConfig,
  threadId,
  setThreadId,
  knownThreads,
  handleNewThread,
  provider: _provider,
  handleProviderChange: _handleProviderChange,
  modelName: _modelName,
  setModelName: _setModelName,
  apiKey: _apiKey,
  handleSaveApiKey: _handleSaveApiKey,
  showKeyInput: _showKeyInput,
  setShowKeyInput: _setShowKeyInput,
  streamEnabled = true,
  setStreamEnabled,
  isRunning = false,
}: TestingHeaderToolbarProps) {
  return (
    <div className="p-3.5 border-b border-border/60 bg-background/50 flex flex-col gap-2.5 shrink-0">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg border bg-primary/10 text-primary border-primary/20">
            <Play className="w-3.5 h-3.5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h3 className="font-bold text-foreground text-xs">
                Generated LangGraph Code
              </h3>
              <Badge
                variant="outline"
                className="text-[8.5px] px-1 py-0 h-3.5 font-mono bg-primary/15 text-primary border-primary/30"
              >
                Node.js v1.4
              </Badge>
              {memoryConfig?.enabled !== false && memoryConfig?.checkpointer === "postgres" && (
                <Badge
                  variant="outline"
                  className="text-[8.5px] px-1 py-0 h-3.5 font-mono bg-sky-500/15 text-sky-400 border-sky-500/30"
                >
                  PostgresSaver
                </Badge>
              )}
              {memoryConfig?.enabled !== false && memoryConfig?.checkpointer === "redis" && (
                <Badge
                  variant="outline"
                  className="text-[8.5px] px-1 py-0 h-3.5 font-mono bg-red-500/15 text-red-400 border-red-500/30"
                >
                  RedisSaver
                </Badge>
              )}
            </div>
            <p className="text-[10px] text-muted-foreground">
              Running official @langchain/langgraph StateGraph
            </p>
          </div>
        </div>
        {setStreamEnabled && (
          <label
            className={cn(
              "flex items-center gap-1.5 px-2 py-1 rounded-md border text-[10px] font-mono select-none shrink-0 transition-colors",
              streamEnabled
                ? "bg-cyan-500/10 border-cyan-500/30 text-cyan-400"
                : "bg-muted/40 border-border/60 text-muted-foreground",
              isRunning ? "opacity-60 cursor-not-allowed" : "cursor-pointer",
            )}
            title="Toggle real-time SSE streaming response"
          >
            <Radio className={cn("w-3 h-3", streamEnabled && "animate-pulse")} />
            <span className="font-semibold">Stream</span>
            <Switch
              checked={streamEnabled}
              onCheckedChange={setStreamEnabled}
              disabled={isRunning}
              aria-label="Stream response"
              className="scale-75 origin-right"
            />
          </label>
        )}
      </div>

      {/* ── Thread & Memory Config ── */}
      <div className="flex flex-col gap-1 pt-1">
        <div className="flex items-center justify-between text-[10px] text-muted-foreground">
          <span className="font-mono uppercase font-semibold">Thread ID (thread_id)</span>
          <button
            type="button"
            onClick={handleNewThread}
            className="text-primary hover:underline flex items-center gap-0.5 text-[9px] cursor-pointer"
            title="Start new thread session"
          >
            <Plus className="w-2.5 h-2.5" /> New
          </button>
        </div>
        <div className="flex items-center gap-1.5">
          <LocalInput
            value={threadId}
            onChange={(e) => setThreadId(e.target.value)}
            placeholder="thread_id (e.g. session-1)"
            className="h-7 text-xs bg-background/80 font-mono flex-1"
          />
          {knownThreads.length > 0 && (
            <Select
              value={knownThreads.includes(threadId) ? threadId : ""}
              onValueChange={(val) => {
                if (val) setThreadId(val);
              }}
            >
              <SelectTrigger
                className="h-7 w-28 text-[11px] bg-background/80 font-mono px-2 shrink-0"
                title="Select known thread"
              >
                <SelectValue placeholder="Known" />
              </SelectTrigger>
              <SelectContent>
                {knownThreads.map((t) => (
                  <SelectItem key={t} value={t} className="font-mono text-xs">
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>
    </div>
  );
}
