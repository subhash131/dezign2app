import React from "react";
import { CheckCircle2, CircleDashed, Wrench, AlertCircle } from "lucide-react";
import { Badge } from "@workspace/ui/components/badge";
import type { ConnectedTool, ExecutedToolCall } from "../types";

export interface ToolUsageViewProps {
  usedTools: Array<ConnectedTool & { callCount: number }>;
  unusedTools: ConnectedTool[];
  toolCalls: ExecutedToolCall[];
}

export function ToolUsageView({
  usedTools,
  unusedTools,
  toolCalls,
}: ToolUsageViewProps) {
  return (
    <div className="flex flex-col gap-2.5 p-2.5 rounded-md bg-muted/20 border border-border/50 max-h-[380px] overflow-y-auto hide-scrollbar text-[10px] font-mono">
      {/* Used Tools Section */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[9.5px] font-semibold uppercase tracking-wider text-emerald-500 flex items-center gap-1.5">
            <CheckCircle2 className="w-3 h-3" />
            Used Tools ({usedTools.length})
          </span>
          {toolCalls.length > 0 && (
            <span className="text-[8.5px] text-muted-foreground">
              {toolCalls.length} {toolCalls.length === 1 ? "invocation" : "invocations"}
            </span>
          )}
        </div>

        {usedTools.length === 0 && toolCalls.length === 0 ? (
          <div className="p-2 rounded bg-background/60 border border-dashed border-border/60 text-muted-foreground italic text-[9.5px]">
            No tools were invoked during this step.
          </div>
        ) : toolCalls.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            {toolCalls.map((tc, idx) => {
              const isErr = tc.status === "error" || Boolean(tc.error);
              return (
                <div
                  key={tc.id || `tc_${idx}`}
                  className={`p-2 rounded border flex flex-col gap-1 bg-background/80 ${
                    isErr ? "border-destructive/40" : "border-emerald-500/30"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {isErr ? (
                        <AlertCircle className="w-3 h-3 text-destructive shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                      )}
                      <span className="font-bold text-foreground">{tc.name}</span>
                      <Badge
                        variant="outline"
                        className={`text-[8px] px-1 py-0 h-3.5 ${
                          isErr
                            ? "border-destructive/40 text-destructive bg-destructive/10"
                            : "border-emerald-500/40 text-emerald-400 bg-emerald-500/10"
                        }`}
                      >
                        {isErr ? "error" : "used"}
                      </Badge>
                    </div>
                    {typeof tc.durationMs === "number" && (
                      <span className="text-[8.5px] text-muted-foreground">
                        {tc.durationMs}ms
                      </span>
                    )}
                  </div>

                  {tc.args && Object.keys(tc.args).length > 0 && (
                    <div className="text-[9px] text-muted-foreground bg-muted/40 px-1.5 py-1 rounded border border-border/30 overflow-x-auto">
                      <span className="text-foreground/70 font-semibold">args: </span>
                      {JSON.stringify(tc.args)}
                    </div>
                  )}

                  {isErr ? (
                    <div className="text-[9px] text-destructive bg-destructive/10 px-1.5 py-1 rounded border border-destructive/20">
                      {tc.error}
                    </div>
                  ) : tc.result !== undefined ? (
                    <div className="text-[9px] text-emerald-400 bg-emerald-500/5 px-1.5 py-1 rounded border border-emerald-500/20 overflow-x-auto">
                      <span className="text-emerald-500/80 font-semibold">result: </span>
                      {typeof tc.result === "string"
                        ? tc.result
                        : JSON.stringify(tc.result)}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {usedTools.map((tool) => (
              <span
                key={tool.id}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-400"
              >
                <CheckCircle2 className="w-2.5 h-2.5" />
                <span className="font-semibold">{tool.name}</span>
                {tool.callCount > 1 && (
                  <span className="text-[8px] opacity-80">×{tool.callCount}</span>
                )}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Unused Tools Section */}
      <div className="flex flex-col gap-1.5 pt-1 border-t border-border/40">
        <div className="flex items-center justify-between">
          <span className="text-[9.5px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <CircleDashed className="w-3 h-3" />
            Unused Tools ({unusedTools.length})
          </span>
          {unusedTools.length > 0 && (
            <span className="text-[8.5px] text-muted-foreground/70">
              Connected but not invoked
            </span>
          )}
        </div>

        {unusedTools.length === 0 ? (
          <div className="p-2 rounded bg-emerald-500/5 border border-emerald-500/20 text-emerald-400 text-[9.5px]">
            All connected tools were used in this step.
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {unusedTools.map((tool) => (
              <span
                key={tool.id}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-dashed border-border/70 bg-background/50 text-muted-foreground"
                title={`Unused tool: ${tool.name}${tool.source ? ` (${tool.source})` : ""}`}
              >
                <Wrench className="w-2.5 h-2.5 opacity-50" />
                <span>{tool.name}</span>
                <span className="text-[8px] opacity-60">(unused)</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
