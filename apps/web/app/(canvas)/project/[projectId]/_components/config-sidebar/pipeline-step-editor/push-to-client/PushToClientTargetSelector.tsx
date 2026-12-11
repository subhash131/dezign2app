"use client";

import React, { useMemo, useState, useCallback } from "react";
import { Compass, Plus, SlidersHorizontal, Trash2, Globe, LayoutTemplate } from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";
import {
  BackendNode,
  BackendEdge,
  AnyMessagingResource,
  Endpoint,
  StepBinding,
} from "@workspace/canvas/types";
import { parseRouteWithQueryParams } from "@workspace/canvas";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { Button } from "@workspace/ui/components/button";
import { Label } from "@workspace/ui/components/label";
import { PipelineStepDraft, AvailableSource } from "../types";
import { ensurePageRefConnection } from "../utils";
import { BindingSourceEditor } from "../BindingSourceEditor";
import {
  stepSourceToAccessor,
  accessorToStepSource,
  getArgBinding,
} from "../langgraph-invoke/utils";
import { LocalInput } from "../../../backend-nodes/graph-nodes/common/LocalInput";
import {
  resolvePageRefTargets,
  ensureLayoutNodeForTarget,
  isLayoutNode,
} from "../reference-connections/pageRefLayoutUtils";

export interface PushToClientTargetSelectorProps {
  step: PipelineStepDraft;
  nodes: BackendNode[];
  edges: BackendEdge[];
  serviceNodeId?: string;
  endpoint?: Endpoint;
  consumedEvent?: AnyMessagingResource;
  availableSources: AvailableSource[];
  onUpdate: (patch: Partial<PipelineStepDraft>) => void;
}

/**
 * Target WebApp, Page/Layout, PageRef connection, and dynamic route/query parameter mapping.
 */
export const PushToClientTargetSelector: React.FC<PushToClientTargetSelectorProps> = ({
  step,
  nodes,
  edges,
  serviceNodeId,
  endpoint,
  consumedEvent,
  availableSources,
  onUpdate,
}) => {
  const [newQueryKey, setNewQueryKey] = useState("");

  const webAppNodes = useMemo(() => nodes.filter((n) => n.type === "webApp"), [nodes]);
  const allWebPageNodes = useMemo(() => nodes.filter((n) => n.type === "webPage"), [nodes]);

  const selectedWebAppId = step.clientDeliveryTargetWebAppId || "";
  const targetPageId = step.clientDeliveryTargetPageId || "";

  const filteredWebPageNodes = useMemo(() => {
    if (!selectedWebAppId || selectedWebAppId === "__all__") {
      return allWebPageNodes;
    }
    const webApp = webAppNodes.find((w) => w.id === selectedWebAppId);
    return allWebPageNodes.filter((page) => {
      const isConnected = edges.some(
        (e) =>
          (e.source === selectedWebAppId && e.target === page.id) ||
          (e.target === selectedWebAppId && e.source === page.id),
      );
      if (isConnected) return true;
      if (webApp?.data?.appSlug && page.data?.appSlug === webApp.data.appSlug) return true;
      if (webApp?.data?.label && page.data?.appName === webApp.data.label) return true;
      return false;
    });
  }, [allWebPageNodes, selectedWebAppId, webAppNodes, edges]);

  const sourceHandle = endpoint?.id
    ? `endpoint-out-${endpoint.id}`
    : consumedEvent?.id
    ? `consumedEvents-out-${consumedEvent.id}`
    : serviceNodeId
    ? `endpoint-out-${serviceNodeId}`
    : undefined;

  const connectedPageRefNode =
    (step.clientDeliveryPageRefNodeId
      ? nodes.find((n) => n.id === step.clientDeliveryPageRefNodeId && n.type === "page_ref")
      : null) ||
    (() => {
      const edge = edges.find(
        (e) =>
          e.source === serviceNodeId &&
          (sourceHandle ? e.sourceHandle === sourceHandle || !e.sourceHandle : true) &&
          nodes.some(
            (n) =>
              n.id === e.target &&
              n.type === "page_ref" &&
              (!targetPageId || n.data?.targetPageId === targetPageId || n.data?.pageRefId === targetPageId),
          ),
      );
      return edge ? nodes.find((n) => n.id === edge.target && n.type === "page_ref") : null;
    })();

  const handleSpawnPageRefNode = () => {
    if (!serviceNodeId) return;
    const conn = ensurePageRefConnection({
      targetPageId: targetPageId || undefined,
      pageRefNodeId: step.clientDeliveryPageRefNodeId,
      serviceNodeId,
      endpointId: endpoint?.id,
      consumedEventId: consumedEvent?.id,
      stepId: step.id,
    });
    if (conn?.pageRefNodeId) {
      onUpdate({
        clientDeliveryPageRefNodeId: conn.pageRefNodeId,
        ...(conn.targetPageId && !targetPageId ? { clientDeliveryTargetPageId: conn.targetPageId } : {}),
      });
    }
  };

  const selectedTargetPage = useMemo(
    () => allWebPageNodes.find((p) => p.id === targetPageId),
    [allWebPageNodes, targetPageId],
  );

  const { pages: targetPages, layouts: targetLayouts } = useMemo(
    () => resolvePageRefTargets(nodes, edges),
    [nodes, edges],
  );

  const isTargetLayout = useMemo(() => isLayoutNode(selectedTargetPage), [selectedTargetPage]);

  const targetRouteInfo = useMemo(() => {
    if (!selectedTargetPage) return null;

    const rawRoute = selectedTargetPage.data?.label || selectedTargetPage.data?.path || "/";
    const parsed = parseRouteWithQueryParams(rawRoute);
    const seenPath = new Set<string>();
    const pathParams: Array<{ name: string; type?: string }> = [];

    if (Array.isArray(selectedTargetPage.data?.pathParams)) {
      selectedTargetPage.data.pathParams.forEach((p: { name?: string; type?: string }) => {
        if (p.name && !seenPath.has(p.name)) {
          seenPath.add(p.name);
          pathParams.push({ name: p.name, type: p.type || "string" });
        }
      });
    }

    parsed.extractedPathParams.forEach((ep) => {
      if (ep.name && !seenPath.has(ep.name)) {
        seenPath.add(ep.name);
        pathParams.push({ name: ep.name, type: ep.type || "string" });
      }
    });

    const seenQuery = new Set<string>();
    const queryParams: Array<{ name: string; type?: string; defaultValue?: string }> = [];

    if (Array.isArray(selectedTargetPage.data?.queryParams)) {
      selectedTargetPage.data.queryParams.forEach((q: { name?: string; type?: string; defaultValue?: string }) => {
        if (q.name && !seenQuery.has(q.name)) {
          seenQuery.add(q.name);
          queryParams.push({ name: q.name, type: q.type || "string", defaultValue: q.defaultValue });
        }
      });
    }

    parsed.extractedQueryParams.forEach((eq) => {
      if (eq.name && !seenQuery.has(eq.name)) {
        seenQuery.add(eq.name);
        queryParams.push({ name: eq.name, type: eq.type || "string", defaultValue: eq.defaultValue });
      }
    });

    if (step.clientDeliveryQueryParamBindings) {
      Object.keys(step.clientDeliveryQueryParamBindings).forEach((k) => {
        if (!seenQuery.has(k)) {
          seenQuery.add(k);
          queryParams.push({ name: k, type: "string" });
        }
      });
    }

    return {
      isDynamic: pathParams.length > 0,
      pathParams,
      queryParams,
      displayRoute: parsed.route || rawRoute,
    };
  }, [selectedTargetPage, step.clientDeliveryQueryParamBindings]);

  const getFallbackPathParamAccessor = useCallback(
    (paramName: string): string => {
      const epPathParams = endpoint?.pathParams || [];
      const match = epPathParams.find((p) => p.name?.toLowerCase() === paramName.toLowerCase());
      if (match) return `params.${match.name}`;

      const paramsSrc = availableSources.find((s) => s.kind === "req_params");
      if (paramsSrc) {
        const matchingPath = paramsSrc.paths.find((p) => p.path?.toLowerCase() === paramName.toLowerCase());
        if (matchingPath) return `params.${matchingPath.path}`;
        if (paramsSrc.paths.length > 0 && paramsSrc.paths[0]?.path) return `params.${paramsSrc.paths[0].path}`;
      }

      return `params.${paramName}`;
    },
    [endpoint?.pathParams, availableSources],
  );

  const getFallbackQueryParamAccessor = useCallback(
    (key: string, defaultValue?: string): string => {
      const epQueryParams = endpoint?.queryParams || [];
      const match = epQueryParams.find((q) => q.name?.toLowerCase() === key.toLowerCase());
      if (match) return `query.${match.name}`;

      const querySrc = availableSources.find((s) => s.kind === "req_query");
      if (querySrc) {
        const matchingPath = querySrc.paths.find((p) => p.path?.toLowerCase() === key.toLowerCase());
        if (matchingPath) return `query.${matchingPath.path}`;
      }

      if (defaultValue !== undefined && defaultValue !== "") {
        return defaultValue;
      }

      return `query.${key}`;
    },
    [endpoint?.queryParams, availableSources],
  );

  const updateRouteParamBinding = useCallback(
    (kind: "path" | "query", key: string, updated: StepBinding) => {
      const prefix = kind === "path" ? "pathParam" : "queryParam";
      const mapField =
        kind === "path" ? "clientDeliveryPathParamBindings" : "clientDeliveryQueryParamBindings";
      const currentBindings = step.inputBindings || [];
      const argKey = `${prefix}:${key}`;
      const otherBindings = currentBindings.filter((b) => b.argName !== argKey && b.argName !== key);
      const nextBindings: StepBinding[] = [...otherBindings, { argName: argKey, source: updated.source }];
      const accessor = stepSourceToAccessor(updated.source, availableSources);
      const nextMap = { ...(step[mapField] || {}), [key]: accessor };
      onUpdate({
        inputBindings: nextBindings,
        [mapField]: nextMap,
      });
    },
    [step, availableSources, onUpdate],
  );

  const resetRouteParamBinding = useCallback(
    (kind: "path" | "query", key: string) => {
      const prefix = kind === "path" ? "pathParam" : "queryParam";
      const mapField =
        kind === "path" ? "clientDeliveryPathParamBindings" : "clientDeliveryQueryParamBindings";
      const currentBindings = step.inputBindings || [];
      const argKey = `${prefix}:${key}`;
      const nextBindings = currentBindings.filter((b) => b.argName !== argKey && b.argName !== key);
      const nextMap = { ...(step[mapField] || {}) };
      delete nextMap[key];
      onUpdate({
        inputBindings: nextBindings,
        [mapField]: Object.keys(nextMap).length > 0 ? nextMap : undefined,
      });
    },
    [step, onUpdate],
  );

  const handleAddCustomQueryParam = useCallback(
    (key: string) => {
      const trimmed = key.trim();
      if (!trimmed) return;
      const currentBindings = step.inputBindings || [];
      const argKey = `queryParam:${trimmed}`;
      const defaultAccessor = getFallbackQueryParamAccessor(trimmed);
      const stepSrc = accessorToStepSource(defaultAccessor, availableSources);
      const nextBindings: StepBinding[] = [
        ...currentBindings.filter((b) => b.argName !== argKey && b.argName !== trimmed),
        { argName: argKey, source: stepSrc },
      ];
      const nextMap = { ...(step.clientDeliveryQueryParamBindings || {}), [trimmed]: defaultAccessor };
      onUpdate({
        inputBindings: nextBindings,
        clientDeliveryQueryParamBindings: nextMap,
      });
    },
    [step, availableSources, getFallbackQueryParamAccessor, onUpdate],
  );

  return (
    <>
      {/* Target WebApp Selector (Optional filter) */}
      {webAppNodes.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
            Target Web Application
          </span>
          <Select
            value={selectedWebAppId || "__all__"}
            onValueChange={(val) => {
              const newWebAppId = val === "__all__" ? undefined : val;
              onUpdate({
                clientDeliveryTargetWebAppId: newWebAppId,
                ...(newWebAppId &&
                targetPageId &&
                !filteredWebPageNodes.some((p) => p.id === targetPageId)
                  ? { clientDeliveryTargetPageId: undefined }
                  : {}),
              });
            }}
          >
            <SelectTrigger className="h-7 text-xs bg-background nodrag">
              <SelectValue placeholder="All Web Applications" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__" className="text-xs">
                All Web Applications ({allWebPageNodes.length} pages)
              </SelectItem>
              {webAppNodes
                .filter((w) => Boolean(w && w.id && w.id.trim()))
                .map((w) => (
                  <SelectItem key={w.id} value={w.id} className="text-xs">
                    {w.data?.label || w.data?.appSlug || "WebApp"}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Target Page or Layout */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
            {isTargetLayout ? (
              <LayoutTemplate size={11} className="text-purple-400" />
            ) : (
              <Globe size={11} />
            )}
            Target {isTargetLayout ? "Layout" : "Web Page"}
          </span>
          {connectedPageRefNode ? (
            <span
              className={cn(
                "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-mono border",
                isTargetLayout
                  ? "bg-purple-500/15 border-purple-500/30 text-purple-300"
                  : "bg-indigo-500/15 border-indigo-500/30 text-indigo-600 dark:text-indigo-400",
              )}
            >
              {isTargetLayout ? <LayoutTemplate size={10} /> : <Compass size={10} />}
              {isTargetLayout ? "Connected Layout Node" : "Connected PageRef Node"}
            </span>
          ) : (
            <button
              type="button"
              className="inline-flex items-center gap-1 text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline font-medium cursor-pointer"
              onClick={handleSpawnPageRefNode}
              title="Spawn & Connect PageRef node on canvas"
            >
              <Plus size={10} /> Connect PageRef
            </button>
          )}
        </div>
        <Select
          value={targetPageId || "__none__"}
          onValueChange={(val) => {
            if (val === "__none__") return;
            const resolvedId = ensureLayoutNodeForTarget(val, nodes, edges);
            onUpdate({ clientDeliveryTargetPageId: resolvedId });
          }}
        >
          <SelectTrigger className="h-7 text-xs bg-background nodrag">
            <SelectValue placeholder="Select target web page or layout…" />
          </SelectTrigger>
          <SelectContent>
            {targetPages.length === 0 && targetLayouts.length === 0 ? (
              <SelectItem value="__none__" disabled className="text-xs">
                No pages or layouts on canvas
              </SelectItem>
            ) : (
              <>
                {targetPages.length > 0 && (
                  <SelectGroup>
                    <SelectLabel className="text-[9px] uppercase tracking-wider font-bold text-muted-foreground flex items-center gap-1 px-2 py-1">
                      <Globe size={10} className="text-indigo-400" />
                      <span>Pages</span>
                    </SelectLabel>
                    {targetPages.map((p) => (
                      <SelectItem key={p.id} value={p.id} className="text-xs">
                        <div className="flex items-center justify-between w-full gap-2">
                          <span className="font-medium truncate">{p.label}</span>
                          {p.isRoot && (
                            <span className="text-[9px] px-1 py-0.2 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 font-mono">
                              / (Root)
                            </span>
                          )}
                        </div>
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}

                {targetLayouts.length > 0 && (
                  <>
                    {targetPages.length > 0 && <SelectSeparator className="my-1" />}
                    <SelectGroup>
                      <SelectLabel className="text-[9px] uppercase tracking-wider font-bold text-purple-400 flex items-center gap-1 px-2 py-1">
                        <LayoutTemplate size={10} />
                        <span>Layouts (Persistent Stream)</span>
                      </SelectLabel>
                      {targetLayouts.map((l) => (
                        <SelectItem key={l.id} value={l.id} className="text-xs">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <LayoutTemplate size={11} className="text-purple-400 shrink-0" />
                            <span className="font-medium truncate">{l.label}</span>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </>
                )}
              </>
            )}
          </SelectContent>
        </Select>

        {/* Dynamic Route & Query Parameter Mapping */}
        {Boolean(
          targetRouteInfo &&
            (targetRouteInfo.isDynamic ||
              (targetRouteInfo.queryParams && targetRouteInfo.queryParams.length > 0)),
        ) && (
          <div className="flex flex-col gap-2 p-2.5 rounded-lg bg-background/50 border border-border/40 mt-1">
            <div className="flex items-center justify-between">
              <Label className="text-[10px] font-semibold text-muted-foreground flex items-center gap-1.5">
                <SlidersHorizontal className="w-3 h-3 text-indigo-400" />
                <span>Target Route &amp; Query Parameters</span>
              </Label>
              <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                {targetRouteInfo!.displayRoute}
              </span>
            </div>

            <p className="text-[9.5px] text-muted-foreground leading-tight">
              Map dynamic route segments ({targetRouteInfo!.pathParams.map((p) => `:${p.name}`).join(", ") || "parameters"}) and query parameters for this client target from the endpoint request context.
            </p>

            <div className="grid grid-cols-[140px_auto_1fr_auto] gap-2 text-[9px] font-bold text-muted-foreground uppercase tracking-wider px-1">
              <span>Target Key</span>
              <span></span>
              <span>Source &amp; Field</span>
              <span className="w-6 text-right"></span>
            </div>

            {/* Path Parameters */}
            {targetRouteInfo!.pathParams.map((p) => {
              const explicitAccessor = step.clientDeliveryPathParamBindings?.[p.name];
              const fallback = getFallbackPathParamAccessor(p.name);
              const binding = getArgBinding(
                step,
                availableSources,
                `pathParam:${p.name}`,
                explicitAccessor,
                fallback,
              );
              const hasCustom = Boolean(
                explicitAccessor ||
                  (step.inputBindings || []).some(
                    (b) => b.argName === `pathParam:${p.name}` || b.argName === p.name,
                  ),
              );
              return (
                <div
                  key={`path-param-${p.name}`}
                  className="grid grid-cols-[140px_auto_1fr_auto] gap-2 items-center text-xs bg-background/60 p-1.5 rounded-lg border border-indigo-500/20"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono font-bold text-indigo-400 text-[11px] truncate bg-indigo-500/10 px-1.5 py-0.5 rounded border border-indigo-500/20">
                      :{p.name}
                    </span>
                    <span className="text-[8.5px] text-purple-400 font-mono shrink-0">path</span>
                  </div>
                  <span className="text-[10px] text-muted-foreground/50 px-0.5 select-none">←</span>
                  <div className="min-w-0">
                    <BindingSourceEditor
                      binding={binding}
                      availableSources={availableSources}
                      serviceNodeId={serviceNodeId}
                      onChange={(updated) => updateRouteParamBinding("path", p.name, updated)}
                    />
                  </div>
                  <div className="flex justify-end">
                    {hasCustom ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => resetRouteParamBinding("path", p.name)}
                        className="h-6 w-6 text-muted-foreground hover:text-destructive"
                        title={`Reset :${p.name} to default`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    ) : (
                      <div className="w-6" />
                    )}
                  </div>
                </div>
              );
            })}

            {/* Query Parameters */}
            {targetRouteInfo!.queryParams.map((q) => {
              const explicitAccessor = step.clientDeliveryQueryParamBindings?.[q.name];
              const fallback = getFallbackQueryParamAccessor(q.name, q.defaultValue);
              const binding = getArgBinding(
                step,
                availableSources,
                `queryParam:${q.name}`,
                explicitAccessor,
                fallback,
              );
              return (
                <div
                  key={`query-param-${q.name}`}
                  className="grid grid-cols-[140px_auto_1fr_auto] gap-2 items-center text-xs bg-background/60 p-1.5 rounded-lg border border-sky-500/20"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono font-bold text-sky-400 text-[11px] truncate bg-sky-500/10 px-1.5 py-0.5 rounded border border-sky-500/20">
                      ?{q.name}
                    </span>
                    <span className="text-[8.5px] text-sky-400 font-mono shrink-0">query</span>
                  </div>
                  <span className="text-[10px] text-muted-foreground/50 px-0.5 select-none">←</span>
                  <div className="min-w-0">
                    <BindingSourceEditor
                      binding={binding}
                      availableSources={availableSources}
                      serviceNodeId={serviceNodeId}
                      onChange={(updated) => updateRouteParamBinding("query", q.name, updated)}
                    />
                  </div>
                  <div className="flex justify-end">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => resetRouteParamBinding("query", q.name)}
                      className="h-6 w-6 text-muted-foreground hover:text-destructive"
                      title={`Reset ?${q.name} binding`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              );
            })}

            {/* Add Custom Query Param */}
            <div className="flex items-center gap-1.5 pt-1">
              <LocalInput
                value={newQueryKey}
                onChange={(e) => setNewQueryKey(e.target.value)}
                placeholder="Add query param (e.g. filter, tab)..."
                className="h-6 text-[10px] bg-background/60 border-border/50"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && newQueryKey.trim()) {
                    handleAddCustomQueryParam(newQueryKey);
                    setNewQueryKey("");
                  }
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!newQueryKey.trim()}
                onClick={() => {
                  if (newQueryKey.trim()) {
                    handleAddCustomQueryParam(newQueryKey);
                    setNewQueryKey("");
                  }
                }}
                className="h-6 text-[10px] px-2 gap-1 text-muted-foreground hover:text-foreground shrink-0"
              >
                <Plus className="w-3 h-3" />
                Add Param
              </Button>
            </div>
          </div>
        )}
      </div>
    </>
  );
};
