"use client";

import React, { useMemo, useState, useCallback } from "react";
import { Compass, Plus, SlidersHorizontal, Trash2, Globe, LayoutTemplate, Server } from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";
import {
  BackendNode,
  BackendEdge,
  AnyMessagingResource,
  Endpoint,
  StepBinding,
} from "@workspace/canvas/types";
import {
  parseRouteWithQueryParams,
  resolveServerTargets,
  resolveServerProtocolUrl,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import { Label } from "@workspace/ui/components/label";
import { PipelineStepDraft, AvailableSource } from "../types";
import { ensurePageRefConnection } from "../utils";
import { BindingSourceEditor } from "../BindingSourceEditor";
import { StepCombobox, StepComboboxOption } from "../StepCombobox";
import { buildTargetClientComboboxOptions } from "./targetComboboxOptions";
import {
  stepSourceToAccessor,
  accessorToStepSource,
  getArgBinding,
} from "../langgraph-invoke/utils";
import { LocalInput } from "../../../backend-nodes/architecture-nodes/common/LocalInput";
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
  const serverTargets = useMemo(
    () => resolveServerTargets(nodes, serviceNodeId),
    [nodes, serviceNodeId],
  );

  const selectedWebAppId = step.clientDeliveryTargetWebAppId || "";
  const targetPageId = step.clientDeliveryTargetPageId || "";
  const selectedServerId = step.clientDeliveryTargetServerId || "";
  const selectedServerEndpointId = step.clientDeliveryTargetEndpointId || "";

  const matchedWebApp = useMemo(() => {
    if (!selectedWebAppId || selectedWebAppId === "__all__") return undefined;
    return webAppNodes.find(
      (w) => w.id === selectedWebAppId || (w.data?.appSlug && w.data.appSlug === selectedWebAppId),
    );
  }, [webAppNodes, selectedWebAppId]);

  const selectedServer = useMemo(
    () => (selectedServerId ? serverTargets.find((s) => s.id === selectedServerId) : undefined),
    [serverTargets, selectedServerId],
  );
  const selectedServerNode = useMemo(
    () => (selectedServerId ? nodes.find((n) => n.id === selectedServerId) : undefined),
    [nodes, selectedServerId],
  );
  const selectedServerEndpoint = useMemo(
    () =>
      selectedServer && selectedServerEndpointId
        ? selectedServer.endpoints.find((ep) => ep.id === selectedServerEndpointId)
        : undefined,
    [selectedServer, selectedServerEndpointId],
  );

  const filteredWebPageNodes = useMemo(() => {
    if (!matchedWebApp) {
      return allWebPageNodes;
    }
    return allWebPageNodes.filter((page) => {
      const isConnected = edges.some(
        (e) =>
          (e.source === matchedWebApp.id && e.target === page.id) ||
          (e.target === matchedWebApp.id && e.source === page.id),
      );
      if (isConnected) return true;
      if (matchedWebApp.data?.appSlug && page.data?.appSlug === matchedWebApp.data.appSlug) return true;
      if (matchedWebApp.data?.label && page.data?.appName === matchedWebApp.data.label) return true;
      return false;
    });
  }, [allWebPageNodes, matchedWebApp, edges]);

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

  const visibleTargetPages = useMemo(() => {
    if (!matchedWebApp) return targetPages;
    const allowedIds = new Set(filteredWebPageNodes.map((p) => p.id));
    return targetPages.filter((p) => allowedIds.has(p.nodeId));
  }, [targetPages, matchedWebApp, filteredWebPageNodes]);

  const visibleTargetLayouts = useMemo(() => {
    if (!matchedWebApp) return targetLayouts;
    return targetLayouts.filter((l) => !l.webAppId || l.webAppId === matchedWebApp.id);
  }, [targetLayouts, matchedWebApp]);

  const visibleServers = useMemo(
    () => (matchedWebApp ? [] : serverTargets),
    [matchedWebApp, serverTargets],
  );

  const isTargetLayout = useMemo(() => isLayoutNode(selectedTargetPage), [selectedTargetPage]);

  const targetRouteInfo = useMemo(() => {
    if (!selectedTargetPage && !selectedServerEndpoint) return null;

    const rawRoute = selectedServerEndpoint
      ? selectedServerEndpoint.path || selectedServerEndpoint.label || "/"
      : selectedTargetPage?.data?.label || selectedTargetPage?.data?.path || "/";
    const parsed = parseRouteWithQueryParams(rawRoute);
    const seenPath = new Set<string>();
    const pathParams: Array<{ name: string; type?: string }> = [];

    const sourcePathParams = selectedServerEndpoint
      ? selectedServerEndpoint.pathParams
      : selectedTargetPage?.data?.pathParams;
    if (Array.isArray(sourcePathParams)) {
      sourcePathParams.forEach((p: { name?: string; type?: string }) => {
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

    const sourceQueryParams = selectedServerEndpoint
      ? selectedServerEndpoint.queryParams
      : selectedTargetPage?.data?.queryParams;
    if (Array.isArray(sourceQueryParams)) {
      sourceQueryParams.forEach((q: { name?: string; type?: string; defaultValue?: string }) => {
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
  }, [selectedTargetPage, selectedServerEndpoint, step.clientDeliveryQueryParamBindings]);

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

  const primaryTargetSelectorValue = selectedServer
    ? `server:${selectedServer.id}`
    : matchedWebApp
      ? `webapp:${matchedWebApp.id}`
      : "__all__";

  const effectiveProtocol =
    step.type === "websocket_emit"
      ? "WEBSOCKET"
      : step.type === "webrtc_emit"
        ? "WEBRTC"
        : step.type === "webhook_push"
          ? "API_PUSH"
          : step.type === "sse"
            ? "SSE"
            : step.clientDeliveryProtocol || "SSE";

  const resolvedServerUrlPreview = useMemo(
    () =>
      selectedServerNode
        ? resolveServerProtocolUrl(
            selectedServerNode,
            effectiveProtocol,
            {
              endpointId: selectedServerEndpointId || undefined,
              namespace: step.clientDeliverySocketIo?.namespace,
            },
          )
        : undefined,
    [
      selectedServerNode,
      effectiveProtocol,
      selectedServerEndpointId,
      step.clientDeliverySocketIo?.namespace,
    ],
  );

  const primaryTargetOptions = useMemo<StepComboboxOption[]>(() => {
    const opts: StepComboboxOption[] = [
      {
        value: "__all__",
        label: `All Clients (${allWebPageNodes.length} pages, ${serverTargets.length} servers)`,
        keywords: "all clients web apps servers reset clear",
      },
    ];
    webAppNodes
      .filter((w) => Boolean(w && w.id && w.id.trim()))
      .forEach((w) => {
        const label = w.data?.label || w.data?.appSlug || "WebApp";
        opts.push({
          value: `webapp:${w.id}`,
          label,
          group: "Web Applications",
          icon: <Globe size={11} className="text-indigo-400" />,
          description: w.data?.appSlug && w.data.appSlug !== label ? w.data.appSlug : undefined,
          keywords: `webapp web application ${w.data?.appSlug || ""}`,
        });
      });
    serverTargets.forEach((s) => {
      opts.push({
        value: `server:${s.id}`,
        label: s.label,
        group: "Servers",
        icon: <Server size={11} className="text-emerald-400" />,
        badge: (
          <span className="text-[9px] px-1 py-0.2 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-mono shrink-0">
            {s.typeLabel}
          </span>
        ),
        keywords: `server ${s.typeLabel} ${s.nodeType} ${s.baseUrl || ""} ${s.port || ""}`,
      });
    });
    return opts;
  }, [allWebPageNodes.length, serverTargets, webAppNodes]);

  const secondaryTargetOptions = useMemo<StepComboboxOption[]>(
    () =>
      buildTargetClientComboboxOptions({
        pages: visibleTargetPages,
        layouts: visibleTargetLayouts,
        servers: visibleServers,
      }),
    [visibleTargetPages, visibleTargetLayouts, visibleServers],
  );

  return (
    <>
      {/* Target Application or Server Selector */}
      {(webAppNodes.length > 0 || serverTargets.length > 0) && (
        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
            Target Application / Server
          </span>
          <StepCombobox
            value={primaryTargetSelectorValue}
            options={primaryTargetOptions}
            placeholder="Search Web Apps or Servers…"
            emptyText="No matching web applications or servers"
            className="font-sans bg-background"
            onValueChange={(val) => {
              if (val === "__all__") {
                onUpdate({
                  clientDeliveryTargetType: undefined,
                  clientDeliveryTargetWebAppId: undefined,
                  clientDeliveryTargetServerId: undefined,
                  clientDeliveryTargetEndpointId: undefined,
                });
                return;
              }
              if (val.startsWith("server:")) {
                const serverId = val.slice("server:".length);
                onUpdate({
                  clientDeliveryTargetType: "server",
                  clientDeliveryTargetServerId: serverId,
                  clientDeliveryTargetEndpointId: undefined,
                  clientDeliveryTargetWebAppId: undefined,
                  clientDeliveryTargetPageId: undefined,
                  clientDeliveryPageRefNodeId: undefined,
                });
                return;
              }
              const newWebAppId = val.startsWith("webapp:") ? val.slice("webapp:".length) : val;
              const nextWebApp = webAppNodes.find((w) => w.id === newWebAppId);
              const pageStillBelongs =
                targetPageId &&
                allWebPageNodes.some((page) => {
                  if (page.id !== targetPageId) return false;
                  const isConnected = edges.some(
                    (e) =>
                      (e.source === newWebAppId && e.target === page.id) ||
                      (e.target === newWebAppId && e.source === page.id),
                  );
                  if (isConnected) return true;
                  if (nextWebApp?.data?.appSlug && page.data?.appSlug === nextWebApp.data.appSlug) return true;
                  if (nextWebApp?.data?.label && page.data?.appName === nextWebApp.data.label) return true;
                  return false;
                });
              onUpdate({
                clientDeliveryTargetType: "web_app",
                clientDeliveryTargetWebAppId: newWebAppId,
                clientDeliveryTargetServerId: undefined,
                clientDeliveryTargetEndpointId: undefined,
                ...(targetPageId && !pageStillBelongs
                  ? { clientDeliveryTargetPageId: undefined, clientDeliveryPageRefNodeId: undefined }
                  : {}),
              });
            }}
          />
        </div>
      )}

      {/* Target Server Endpoint / Page / Layout */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
            {selectedServer ? (
              <Server size={11} className="text-emerald-400" />
            ) : isTargetLayout ? (
              <LayoutTemplate size={11} className="text-purple-400" />
            ) : (
              <Globe size={11} />
            )}
            Target{" "}
            {selectedServer
              ? "Server Client"
              : isTargetLayout
                ? "Layout"
                : visibleServers.length > 0
                  ? "Page, Layout, or Server"
                  : "Web Page"}
          </span>
          {selectedServer ? (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-mono border bg-emerald-500/15 border-emerald-500/30 text-emerald-600 dark:text-emerald-400">
              <Server size={10} />
              {selectedServer.typeLabel}
            </span>
          ) : connectedPageRefNode ? (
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

        {selectedServer ? (
          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-md border border-emerald-500/25 bg-emerald-500/5 text-xs">
            <div className="flex items-center gap-1.5 min-w-0">
              <Server size={12} className="text-emerald-400 shrink-0" />
              <span className="font-medium truncate">{selectedServer.label}</span>
            </div>
            {resolvedServerUrlPreview && (
              <span className="text-[10px] font-mono text-muted-foreground truncate ml-2">
                {resolvedServerUrlPreview}
              </span>
            )}
          </div>
        ) : (
          <StepCombobox
            value={targetPageId || ""}
            options={secondaryTargetOptions}
            placeholder="Search target page, layout, or server…"
            emptyText="No pages, layouts, or servers on canvas"
            className="font-sans bg-background"
            onValueChange={(val) => {
              if (!val || val === "__none__") return;
              if (val.startsWith("server:")) {
                const serverId = val.slice("server:".length);
                onUpdate({
                  clientDeliveryTargetType: "server",
                  clientDeliveryTargetServerId: serverId,
                  clientDeliveryTargetEndpointId: undefined,
                  clientDeliveryTargetWebAppId: undefined,
                  clientDeliveryTargetPageId: undefined,
                  clientDeliveryPageRefNodeId: undefined,
                });
                return;
              }
              const resolvedId = ensureLayoutNodeForTarget(val, nodes, edges);
              onUpdate({
                clientDeliveryTargetType: "web_app",
                clientDeliveryTargetPageId: resolvedId,
                clientDeliveryTargetServerId: undefined,
                clientDeliveryTargetEndpointId: undefined,
              });
            }}
          />
        )}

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
