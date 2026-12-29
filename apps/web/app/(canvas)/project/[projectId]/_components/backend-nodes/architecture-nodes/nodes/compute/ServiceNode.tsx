import React, { useState, useEffect } from "react";
import { NodeProps, Handle, Position } from "@xyflow/react";
import { Server, ChevronDown, Settings, AlertTriangle, AlertCircle, KeyRound, RefreshCw, Radio } from "lucide-react";
import { BackendNode } from "@/types/canvas";
import { cn } from "@workspace/ui/lib/utils";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_LEFT_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { Badge } from "@workspace/ui/components/badge";
import { Input } from "@workspace/ui/components/input";
import { Switch } from "@workspace/ui/components/switch";
import { Label } from "@workspace/ui/components/label";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { useNodePipelineError, getEndpointPipelineValidationIssues } from "@/lib/utils/pipelineValidation";
import {
  NodeHeader,
  EndpointList,
  MessagingResourceList,
  useSimulationNodeState,
  getSimulationNodeBorderClass,
  generateId,
} from "../../common";
import { Textarea } from "@workspace/ui/components/textarea";
import { toast } from "sonner";
import {
  INTER_SERVICE_PROTOCOL_OPTIONS,
  DEFAULT_INTER_SERVICE_PROTOCOL,
  INTER_SERVICE_PROTOCOL_GRPC,
  INTER_SERVICE_PROTOCOL_HTTP,
} from "@workspace/canvas";
import { NodeEnvVarsSection } from "../ai-security/ExternalEnvVarsDrawer";
import { serviceRequiresBetterAuthSecret } from "@/lib/compiler/generators/routeGenerator/handlers/authResolver";
import { useLocalEnvValue } from "../../../../hooks/useLocalEnvValue";
import { getBetterAuthSecretError } from "@/lib/utils/localEnvSync";
import { createDefaultHealthEndpoint } from "@/lib/utils/healthCheckEndpoint";
import { ServiceWebSocketList } from "./ServiceWebSocketList";
import { ServiceWebRtcList } from "./ServiceWebRtcList";



export const ServiceNode = React.memo(({ id, data, selected }: NodeProps<BackendNode>) => {
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const addEndpoint = useBackendCanvasStore((s) => s.addEndpoint);
  const addEvent = useBackendCanvasStore((s) => s.addEvent);
  const updateEvent = useBackendCanvasStore((s) => s.updateEvent);
  const deleteEvent = useBackendCanvasStore((s) => s.deleteEvent);
  const syncServiceTypes = useBackendCanvasStore((s) => s.syncServiceTypes);
  const [isSyncingTypes, setIsSyncingTypes] = useState(false);

  const serviceTypesCount = useBackendCanvasStore((s) => {
    const companionTypesNode = s.nodes.find(
      (n) =>
        n.type === "types" &&
        (n.data?.sourceServiceId === id ||
          (n.data?.isServiceEndpointSchemas && n.data?.targetServiceId === id)),
    );
    return companionTypesNode?.data?.types?.length || 0;
  });

  const handleSyncTypes = (
    e: React.MouseEvent<HTMLButtonElement | HTMLDivElement>,
  ): void => {
    e.stopPropagation();
    setIsSyncingTypes(true);
    const result = syncServiceTypes(id);
    setTimeout(() => {
      setIsSyncingTypes(false);
    }, 600);

    if (result.success) {
      toast.success(
        `Synchronized ${result.typesCount} endpoint contract type${result.typesCount === 1 ? "" : "s"} for ${result.nodeLabel}`,
      );
    } else {
      toast.error("Unable to synchronize endpoint types for this service");
    }
  };

  const simulation = useSimulationNodeState(id);
  const borderClass = getSimulationNodeBorderClass(
    simulation,
    Boolean(selected),
  );

  const allEndpoints = useBackendCanvasStore((s) => s.endpoints);
  const endpointPubEventIds = React.useMemo(
    () => new Set(allEndpoints.flatMap((ep) => ep.publishedEvents?.map((pe) => pe.id) || [])),
    [allEndpoints],
  );

  const events = useBackendCanvasStore((s) => s.events);
  const consumedEvents = React.useMemo(
    () => events.filter((e) => e.nodeId === id && e.variant === "consume"),
    [events, id],
  );
  const publishedEvents = React.useMemo(
    () => events.filter((e) => e.nodeId === id && e.variant === "publish" && !endpointPubEventIds.has(e.id)),
    [events, id, endpointPubEventIds],
  );

  const hasInitializedEndpointsRef = React.useRef(false);

  useEffect(() => {
    if (hasInitializedEndpointsRef.current) return;
    hasInitializedEndpointsRef.current = true;
    // AI-created service nodes (`service-...`) provision /health server-side; skip client
    // mount auto-creation so Convex subscription lag cannot insert a duplicate GET /health.
    if (id.startsWith("service-")) return;
    const existing = useBackendCanvasStore
      .getState()
      .endpoints.filter((e) => e.nodeId === id);
    if (existing.length === 0) {
      const serviceName = data?.label || "service";
      const servicePort = String(data?.port || "8080");
      const healthEp = createDefaultHealthEndpoint(id, serviceName, servicePort, generateId());
      addEndpoint(id, healthEp);
    }
  }, [id, addEndpoint]);

  const hostedWsNode = useBackendCanvasStore((s) =>
    s.nodes.find(
      (n) =>
        n.type === "websocket" &&
        n.data?.attachMode !== "standalone" &&
        n.data?.hostServiceNodeId === id,
    ),
  );
  const isWsEnabled =
    data.enableWebSocket !== undefined
      ? Boolean(data.enableWebSocket)
      : Boolean(
          hostedWsNode ||
            (data.webSocketListeners && data.webSocketListeners.length > 0),
        );
  const wsEngine =
    hostedWsNode?.data?.engine === "socket.io" ? "socket.io" : "ws";
  const wsPath =
    hostedWsNode?.data?.serverConfig?.path ||
    (wsEngine === "socket.io" ? "/socket.io" : "/ws");

  const [configOpen, setConfigOpen] = useState(false);

  const currentPort = String(data.port ?? "").trim() || "8080";
  const portConflictName = useBackendCanvasStore((s) => {
    const conflict = s.nodes.find(
      (n) =>
        n?.id !== id &&
        n?.type === "service" &&
        (String(n.data?.port ?? "").trim() || "8080") === currentPort,
    );
    return conflict?.data?.label || null;
  });
  const isPortOccupied = Boolean(portConflictName);

  const currentGrpcPort = String(data.grpcPort ?? "").trim() || "50051";
  const grpcPortConflictName = useBackendCanvasStore((s) => {
    const conflict = s.nodes.find(
      (n) =>
        n?.id !== id &&
        n?.type === "service" &&
        (String(n.data?.grpcPort ?? "").trim() || "50051") === currentGrpcPort,
    );
    return conflict?.data?.label || null;
  });
  const isGrpcPortOccupied = Boolean(grpcPortConflictName);

  // When an error exists, ensure configOpen is set to true so panel doesn't close when typing
  useEffect(() => {
    if (isPortOccupied || isGrpcPortOccupied) {
      setConfigOpen(true);
    }
  }, [isPortOccupied, isGrpcPortOccupied]);

  const handlePortChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    const trimmedVal = val.trim();
    if (trimmedVal) {
      const occupiedByNode = useBackendCanvasStore.getState().nodes.find(
        (n) =>
          n?.id !== id &&
          n?.type === "service" &&
          (String(n.data?.port ?? "").trim() || "8080") === trimmedVal,
      );
      if (occupiedByNode) {
        toast.error(
          `Port ${trimmedVal} is already occupied by ${occupiedByNode.data?.label || "another service"}!`,
        );
      }
    }
    updateNode(id, { data: { ...data, port: val } });
  };

  const handleGrpcPortChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    const trimmedVal = val.trim();
    if (trimmedVal) {
      const occupiedByNode = useBackendCanvasStore.getState().nodes.find(
        (n) =>
          n?.id !== id &&
          n?.type === "service" &&
          (String(n.data?.grpcPort ?? "").trim() || "50051") === trimmedVal,
      );
      if (occupiedByNode) {
        toast.error(
          `gRPC Port ${trimmedVal} is already occupied by ${occupiedByNode.data?.label || "another service"}!`,
        );
      }
    }
    updateNode(id, { data: { ...data, grpcPort: val } });
  };

  const isConfigExpanded = configOpen || isPortOccupied || isGrpcPortOccupied;


  const hasPipelineError = useNodePipelineError(id);
  const allNodes = useBackendCanvasStore((s) => s.nodes);
  const allEdges = useBackendCanvasStore((s) => s.edges);
  const serviceEndpoints = React.useMemo(
    () => allEndpoints.filter((ep) => ep.nodeId === id),
    [allEndpoints, id],
  );
  const thisServiceNode: BackendNode = allNodes.find((n) => n.id === id) || {
    id,
    type: "service",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data,
  };
  const requiresBetterAuthSecret = serviceRequiresBetterAuthSecret(
    thisServiceNode,
    allNodes,
    allEdges,
    serviceEndpoints,
    consumedEvents,
  );
  const betterAuthSecretVal = useLocalEnvValue("BETTER_AUTH_SECRET");
  const missingSecretError = requiresBetterAuthSecret
    ? getBetterAuthSecretError(betterAuthSecretVal)
    : null;
  const pipelineIssues = React.useMemo(() => {
    if (!hasPipelineError) return [];
    const nodeEndpoints = allEndpoints.filter((ep) => ep.nodeId === id);
    const issues: string[] = [];
    for (const ep of nodeEndpoints) {
      const epIssues = getEndpointPipelineValidationIssues(ep, id, allNodes, allEdges);
      for (const issue of epIssues) {
        issues.push(`${ep.type || "GET"} ${ep.name || "/"}: ${issue}`);
      }
    }
    return issues;
  }, [hasPipelineError, allEndpoints, id, allNodes, allEdges]);

  return (
    <div
      className={cn(
        "shadow-md rounded-xl bg-card border-2 min-w-[300px] max-w-[400px] flex flex-col transition-all duration-300 relative group",
        hasPipelineError
          ? cn(
              "border-destructive/80 ring-1 ring-destructive/30 shadow-destructive/5",
              selected && "ring-2 ring-destructive/60 border-destructive",
            )
          : borderClass,
      )}
    >
      {/* Types Reference Target Handle (Left) */}
      <Handle
        type="target"
        position={Position.Left}
        id="types-in"
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_LEFT_OFFSET_CLASS,
          "!bg-indigo-400 rounded-full border-2 border-background opacity-0 group-hover:opacity-100 transition-all hover:scale-125",
        )}
        style={{ top: "24px" }}
        title="Package Types / Custom Types Reference"
      />
      <NodeHeader
        id={id}
        data={data}
        nodeType="service"
        icon={Server}
        title="Service / API"
        colorClass="bg-blue-500/10 text-blue-700 dark:text-blue-400"
        selected={selected}
        badges={
          <div className="flex items-center gap-1">
            {hasPipelineError && (
              <div
                className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-destructive/15 text-destructive border border-destructive/30 text-[9px] font-semibold shrink-0"
                title="Pipeline has unmapped required inputs! Check endpoints."
              >
                <AlertTriangle size={10} className="shrink-0" />
                <span>Pipeline Error</span>
              </div>
            )}
            {(data.envVars?.length || 0) > 0 && (
              <Badge
                variant="outline"
                className="text-[9px] px-1 py-0 h-4 font-mono font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 flex items-center gap-0.5"
                title={`${data.envVars?.length || 0} environment variable${(data.envVars?.length || 0) === 1 ? "" : "s"} configured`}
              >
                <KeyRound size={8} />
                {(data.envVars?.length || 0)} env
              </Badge>
            )}
            {serviceTypesCount > 0 && (
              <Badge
                variant="outline"
                className="text-[9px] px-1 py-0 h-4 font-mono font-medium bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/30 flex items-center gap-0.5 cursor-pointer hover:bg-sky-500/20 transition-colors"
                title={`${serviceTypesCount} endpoint contract type${serviceTypesCount === 1 ? "" : "s"} synchronized. Click to re-sync.`}
                onClick={handleSyncTypes}
              >
                <RefreshCw size={8} className={cn(isSyncingTypes && "animate-spin")} />
                {serviceTypesCount} types
              </Badge>
            )}
          </div>
        }
        rightElement={
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleSyncTypes}
              className={cn(
                "p-1 rounded hover:bg-sky-500/10 dark:hover:bg-sky-500/20 text-muted-foreground hover:text-sky-500 dark:hover:text-sky-400 transition-all cursor-pointer flex items-center justify-center text-[10px]",
                isSyncingTypes && "text-sky-500 dark:text-sky-400 bg-sky-500/10",
              )}
              title="Sync Endpoint Contract Types to Canvas"
            >
              <RefreshCw
                size={12}
                className={cn(isSyncingTypes && "animate-spin text-sky-500 dark:text-sky-400")}
              />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                useBackendCanvasStore.getState().setActiveConfigItem({
                  type: "service",
                  id,
                  nodeId: id,
                });
              }}
              className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 text-muted-foreground hover:text-foreground transition-all cursor-pointer flex items-center justify-center text-[10px]"
              title="Configure Service Settings & Packages"
            >
              <Settings size={13} />
            </button>
          </div>
        }
      />

      {/* Pipeline unmapped error banner */}
      {hasPipelineError && (
        <div
          className="px-3 py-1.5 bg-destructive/10 border-b border-destructive/25 flex items-center gap-1.5 text-[10px] text-destructive font-medium leading-tight nodrag"
          title={pipelineIssues.length > 0 ? pipelineIssues.join("\n") : "Required pipeline field(s) not mapped"}
        >
          <AlertCircle size={12} className="shrink-0 text-destructive animate-pulse" />
          <span className="truncate">
            {pipelineIssues.length > 0
              ? `Pipeline error (${pipelineIssues.length}): ${pipelineIssues[0]}`
              : "Required pipeline field(s) not mapped"}
          </span>
        </div>
      )}

      {/* Missing BETTER_AUTH_SECRET banner */}
      {missingSecretError && (
        <div
          role="alert"
          onClick={() =>
            useBackendCanvasStore.getState().setActiveConfigItem({
              type: "service",
              id,
              nodeId: id,
            })
          }
          className="px-3 py-1.5 bg-destructive/10 border-b border-destructive/25 flex items-center gap-1.5 text-[10px] text-destructive font-medium leading-tight nodrag cursor-pointer hover:bg-destructive/15 transition-colors"
          title="Click to configure BETTER_AUTH_SECRET in Environment Variables"
        >
          <AlertCircle size={12} className="shrink-0 text-destructive" />
          <span className="truncate">{missingSecretError}</span>
        </div>
      )}

      {/* Description */}
      <div className="px-3 py-2 bg-secondary/5 border-b nodrag">
        <Textarea
          className="min-h-[20px] text-xs bg-transparent border-none shadow-none p-1 resize-none focus-visible:ring-0 placeholder:text-muted-foreground/50"
          placeholder="description"
          value={data.description || ""}
          onChange={(e) =>
            updateNode(id, { data: { ...data, description: e.target.value } })
          }
        />
      </div>
      <EndpointList nodeId={id} title="Endpoints / Routes" />

      <MessagingResourceList
        nodeId={id}
        title="Consume Events (Listeners)"
        items={consumedEvents}
        variant="consume"
        resourceType="topics"
        onAdd={(item) => addEvent(id, "consume", item)}
        onUpdate={(eventId, name) => updateEvent(eventId, { name })}
        onDelete={(eventId) => deleteEvent(eventId)}
        onUpdateItem={(eventId, changes) => updateEvent(eventId, changes)}
      />

      <MessagingResourceList
        nodeId={id}
        title="Publish Events (Background)"
        items={publishedEvents}
        variant="publish"
        resourceType="topics"
        onAdd={(item) => addEvent(id, "publish", item)}
        onUpdate={(eventId, name) => updateEvent(eventId, { name })}
        onDelete={(eventId) => deleteEvent(eventId)}
        onUpdateItem={(eventId, changes) => updateEvent(eventId, changes)}
      />

      {/* WebSocket Toggle & Config Section */}
      <div className="border-t bg-secondary/10">
        <div className="px-3 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Radio
              size={12}
              className={cn(
                "shrink-0 transition-colors",
                isWsEnabled ? "text-cyan-500" : "text-muted-foreground",
              )}
            />
            <Label
              htmlFor={`ws-enable-${id}`}
              className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground cursor-pointer"
            >
              WebSocket
            </Label>
            {isWsEnabled && (
              <span className="text-[9px] bg-cyan-500/15 text-cyan-500 px-1.5 py-0.5 rounded font-mono truncate">
                {wsPath}
              </span>
            )}
          </div>
          <Switch
            id={`ws-enable-${id}`}
            className="nodrag"
            checked={isWsEnabled}
            onCheckedChange={(checked) =>
              updateNode(id, { data: { ...data, enableWebSocket: checked } })
            }
          />
        </div>

        {isWsEnabled && (
          <div className="px-3 pb-2 flex flex-col gap-1.5 border-t border-border/40 pt-2">
            <div className="flex items-center justify-between text-[10px] text-muted-foreground">
              <span>Endpoint</span>
              <span className="font-mono text-foreground truncate max-w-[175px]">
                ws://localhost:{currentPort}
                {wsPath}
              </span>
            </div>
            <div className="flex items-center justify-between text-[10px] text-muted-foreground">
              <span>Engine</span>
              <Badge variant="outline" className="text-[9px] h-4 px-1.5 font-mono">
                {wsEngine}
              </Badge>
            </div>
          </div>
        )}
      </div>

      {/* WebSocket Listeners Section (shown when WebSocket is enabled) */}
      {isWsEnabled && (
        <ServiceWebSocketList
          nodeId={id}
          listeners={data.webSocketListeners}
          data={data}
          updateNode={updateNode}
        />
      )}

      {/* WebRTC Listeners Section (shown when WebRTC listeners or attached WebRtcNodes exist) */}
      <ServiceWebRtcList
        nodeId={id}
        listeners={data.webRtcListeners}
        data={data}
        updateNode={updateNode}
      />

      {/* Environment Variables (.env) Section */}
      <NodeEnvVarsSection nodeId={id} />

      <div className="p-3 bg-secondary/10 flex flex-col gap-3 rounded-b-xl">
        <div
          className={cn(
            "flex items-center justify-between group",
            isPortOccupied ? "cursor-not-allowed" : "cursor-pointer",
          )}
          onClick={() => {
            if (isPortOccupied) {
              toast.error(
                "Cannot collapse Server Config while there is a port conflict!",
              );
              return;
            }
            setConfigOpen(!configOpen);
          }}
        >
          <div className="flex items-center gap-1.5">
            <span
              className={cn(
                "text-[10px] font-bold uppercase tracking-wider transition-colors",
                isPortOccupied
                  ? "text-destructive"
                  : "text-muted-foreground group-hover:text-foreground",
              )}
            >
              Server Config
            </span>
            {isPortOccupied && (
              <span className="text-[9px] bg-destructive/10 text-destructive font-semibold px-1.5 py-0.5 rounded">
                Error
              </span>
            )}
          </div>
          <div
            className={cn(
              "p-0.5 rounded transition-all",
              isPortOccupied
                ? "text-destructive"
                : "hover:bg-secondary text-muted-foreground group-hover:text-foreground",
            )}
          >
            <ChevronDown
              size={14}
              className={cn(
                "transition-transform duration-300 ease-in-out",
                isConfigExpanded && "rotate-180",
              )}
            />
          </div>
        </div>

        <div
          className={cn(
            "grid transition-[grid-template-rows,opacity] duration-300 ease-in-out",
            isConfigExpanded
              ? "grid-rows-[1fr] opacity-100"
              : "grid-rows-[0fr] opacity-0 pointer-events-none",
          )}
        >
          <div className="overflow-hidden">
            <div className="flex flex-col gap-2.5 pt-2 border-t border-border/50">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor={`cors-${id}`} className="text-xs">
                    Enable CORS
                  </Label>
                  <Switch
                    id={`cors-${id}`}
                    className="nodrag"
                    checked={data.cors || false}
                    onCheckedChange={(val) =>
                      updateNode(id, { data: { ...data, cors: val } })
                    }
                  />
                </div>
                {data.cors && (
                  <Input
                    className="h-6 text-xs bg-background"
                    placeholder="Allowed Origins (e.g. *, https://domain.com)"
                    value={data.corsOrigins || ""}
                    onChange={(e) =>
                      updateNode(id, {
                        data: { ...data, corsOrigins: e.target.value },
                      })
                    }
                  />
                )}
              </div>
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-xs shrink-0 text-muted-foreground">
                    HTTP Port
                  </Label>
                  <Input
                    className={cn(
                      "h-6 text-xs w-24 text-right bg-background nodrag",
                      isPortOccupied &&
                        "border-destructive text-destructive focus-visible:ring-destructive focus-visible:ring-1",
                    )}
                    placeholder="8080"
                    value={data.port || ""}
                    onChange={handlePortChange}
                  />
                </div>
                {isPortOccupied && (
                  <span className="text-[10px] text-destructive text-right font-medium">
                    HTTP Port {currentPort} is already in use by{" "}
                    {portConflictName || "another service"}
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs shrink-0 text-muted-foreground">
                  Rate Limit
                </Label>
                <Input
                  className="h-6 text-xs w-24 text-right bg-background"
                  placeholder="100/m"
                  value={data.rateLimit || ""}
                  onChange={(e) =>
                    updateNode(id, {
                      data: { ...data, rateLimit: e.target.value },
                    })
                  }
                />
              </div>

              <div className="flex flex-col gap-1.5 pt-2 border-t border-border/50">
                <div className="flex items-center justify-between">
                  <Label htmlFor={`grpc-${id}`} className="text-xs">
                    Enable gRPC Inter-Service
                  </Label>
                  <Switch
                    id={`grpc-${id}`}
                    className="nodrag"
                    checked={data.interServiceProtocol === INTER_SERVICE_PROTOCOL_GRPC}
                    onCheckedChange={(enabled) =>
                      updateNode(id, {
                        data: {
                          ...data,
                          interServiceProtocol: enabled
                            ? INTER_SERVICE_PROTOCOL_GRPC
                            : INTER_SERVICE_PROTOCOL_HTTP,
                        },
                      })
                    }
                  />
                </div>
                {data.interServiceProtocol === INTER_SERVICE_PROTOCOL_GRPC && (
                  <div className="flex flex-col gap-1 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <Label className="text-xs shrink-0 text-muted-foreground">
                        gRPC Port
                      </Label>
                      <Input
                        className={cn(
                          "h-6 text-xs w-24 text-right bg-background nodrag",
                          isGrpcPortOccupied &&
                            "border-destructive text-destructive focus-visible:ring-destructive focus-visible:ring-1",
                        )}
                        placeholder="50051"
                        value={data.grpcPort || ""}
                        onChange={handleGrpcPortChange}
                      />
                    </div>
                    {isGrpcPortOccupied && (
                      <span className="text-[10px] text-destructive text-right font-medium">
                        gRPC Port {currentGrpcPort} is already in use by{" "}
                        {grpcPortConflictName || "another service"}
                      </span>
                    )}
                  </div>
                )}
              </div>


            </div>
          </div>
        </div>
      </div>
    </div>

  );
});
