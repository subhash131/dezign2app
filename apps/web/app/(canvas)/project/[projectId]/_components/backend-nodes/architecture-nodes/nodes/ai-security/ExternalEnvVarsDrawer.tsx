"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Plus, Trash2, Eye, EyeOff, Check, Settings, ChevronDown, AlertCircle } from "lucide-react";
import { Input } from "@workspace/ui/components/input";
import { Button } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";
import { useUpdateNodeInternals } from "@xyflow/react";
import {
  cleanEnvVarName,
  saveLocalEnvVariable,
  getLocalEnvVariable,
  fetchLocalEnvVariable,
  deleteLocalEnvVariable,
  getBetterAuthSecretError,
  LOCAL_ENV_CHANGED_EVENT,
} from "@/lib/utils/localEnvSync";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import type { BackendNode, FrontendActionStepDraft } from "@/types/canvas";
import type { EnvVarTemplate } from "@workspace/canvas";
import { generateId } from "../../common";
import { toast } from "sonner";
import {
  buildEmailEnvVarEntries,
  buildLangGraphEnvVarEntries,
  buildPaymentsEnvVarEntries,
  findEmailNodesForService,
  findEmailNodesForWebApp,
  findLangGraphNodesForService,
  findPaymentsNodesForService,
  findPaymentsNodesForWebApp,
  getDefaultNodeEnvVars,
  resolveLangGraphEnvVarEntries,
  resolveLangGraphEnvVarValue,
} from "@workspace/canvas";
import { syncLangGraphNodeEnvValuesToLocalEnv } from "@/lib/utils/langGraphEnvSync";
import { toEnvVarName, toServiceBaseUrlEnvName } from "@/lib/compiler/utils";
import {
  authNodeRequiresBetterAuthSecret,
  serviceRequiresBetterAuthSecret,
  webAppRequiresBetterAuthSecret,
} from "@/lib/compiler/generators/routeGenerator/handlers/authResolver";
import { useLocalEnvValue } from "../../../../hooks/useLocalEnvValue";

export interface ExternalEnvVarsDrawerProps {
  nodeId: string;
  projectId?: string;
  defaultOpen?: boolean;
  className?: string;
}

export function getFallbackEnvVarValue(node: BackendNode | null | undefined, varName: string): string {
  if (!node || !node.data || !varName) return "";
  const name = cleanEnvVarName(varName);

  if (node.type === "database") {
    const directKey = cleanEnvVarName(node.data.connectionStringEnv || "DATABASE_URL");
    const pooledKey = cleanEnvVarName(node.data.connectionStringPooledEnv || "DATABASE_URL_POOLED");
    const fileKey = cleanEnvVarName(node.data.dbFilePathEnv || "DB_FILE_PATH");

    if (name === directKey || name === "DATABASE_URL") {
      return node.data.connectionString || "";
    }
    if (name === pooledKey || name === "DATABASE_URL_POOLED") {
      return node.data.connectionStringPooled || "";
    }
    if (name === fileKey || name === "DB_FILE_PATH") {
      return node.data.dbFilePath || "";
    }
  }

  if (node.type === "storage") {
    const accessKeyEnv = cleanEnvVarName(node.data.accessKeyIdEnv || "AWS_ACCESS_KEY_ID");
    const secretKeyEnv = cleanEnvVarName(node.data.secretAccessKeyEnv || "AWS_SECRET_ACCESS_KEY");
    if (name === accessKeyEnv) return node.data.accessKeyId || "";
    if (name === secretKeyEnv) return node.data.secretAccessKey || "";
    if (name === "AWS_REGION") return node.data.defaultRegion || "";
    if (name === "S3_ENDPOINT_URL") return node.data.endpointUrl || "";
  }

  if (node.type === "external") {
    const apiKeyEnv = cleanEnvVarName(node.data.apiKeyEnv || "API_KEY");
    if (name === apiKeyEnv || name === "API_KEY") return node.data.apiKey || "";
  }

  if (node.type === "payments") {
    const testModeKey = cleanEnvVarName(node.data.testModeEnv || "CREEM_TEST_MODE");
    if (name === testModeKey) return "true";
  }

  if (node.type === "email") {
    const fromKey = cleanEnvVarName(node.data.fromEmailEnv || "EMAIL_FROM");
    const domainKey = cleanEnvVarName(
      node.data.mailboxConfig?.receivingDomainEnv || "RESEND_RECEIVING_DOMAIN",
    );
    if (name === fromKey) return node.data.defaultFromEmail || "";
    if (name === domainKey) return node.data.mailboxConfig?.receivingDomain || "";
  }

  if (node.type === "langgraph") {
    return resolveLangGraphEnvVarValue(node.data, name);
  }

  if (node.type === "service" || node.type === "serverless" || node.type === "worker") {
    try {
      const store = useBackendCanvasStore.getState();
      const lgNodes = findLangGraphNodesForService(
        node,
        store.nodes || [],
        store.edges || [],
        store.endpoints || [],
      );
      for (const lg of lgNodes) {
        const lgVal = resolveLangGraphEnvVarValue(lg.data, name);
        if (lgVal) return lgVal;
      }
    } catch {}
  }

  if (node.type === "service" || node.type === "webApp") {
    try {
      const store = useBackendCanvasStore.getState();
      const emailNodes =
        node.type === "service"
          ? findEmailNodesForService(node, store.nodes, store.edges, store.endpoints)
          : findEmailNodesForWebApp(node, store.nodes, store.edges);
      for (const em of emailNodes) {
        const fromKey = cleanEnvVarName(em.data?.fromEmailEnv || "EMAIL_FROM");
        const domainKey = cleanEnvVarName(
          em.data?.mailboxConfig?.receivingDomainEnv || "RESEND_RECEIVING_DOMAIN",
        );
        if (name === fromKey && em.data?.defaultFromEmail) {
          return em.data.defaultFromEmail;
        }
        if (name === domainKey && em.data?.mailboxConfig?.receivingDomain) {
          return em.data.mailboxConfig.receivingDomain;
        }
      }
    } catch {}
  }

  if (node.type === "webApp") {
    if (name === "PORT") return String(node.data.port || "3000");
    if (name === "NEXT_PUBLIC_APP_URL") return `http://localhost:${node.data.port || 3000}`;
    if (name === "CREEM_TEST_MODE") return "true";
    if (name.startsWith("NEXT_PUBLIC_") && name.endsWith("_URL")) {
      try {
        const allNodes = useBackendCanvasStore.getState().nodes;
        const matchedWs = allNodes.find((n) => {
          if (n.type !== "websocket") return false;
          const wsLabel = (n.data?.label || n.id || "WS_SERVER").trim();
          const wsPrefix =
            wsLabel
              .replace(/[^a-zA-Z0-9]+/g, "_")
              .replace(/^_+|_+$/g, "")
              .toUpperCase() || "WS_SERVER";
          return `NEXT_PUBLIC_${wsPrefix}_URL` === name;
        });
        if (matchedWs) {
          const isStandalone = matchedWs.data?.attachMode === "standalone";
          const hostSvc =
            !isStandalone && matchedWs.data?.hostServiceNodeId
              ? allNodes.find(
                  (n) => n.id === matchedWs.data?.hostServiceNodeId && n.type === "service",
                )
              : !isStandalone
                ? allNodes.filter((n) => n.type === "service").length === 1
                  ? allNodes.find((n) => n.type === "service")
                  : undefined
                : undefined;
          const wsPort = isStandalone
            ? String(matchedWs.data?.port ?? "").trim() || "3001"
            : String(
                hostSvc?.data?.port ??
                  hostSvc?.data?.server?.port ??
                  hostSvc?.data?.serverConfig?.port ??
                  "",
              ).trim() || "8080";
          const wsEngine = matchedWs.data?.engine === "socket.io" ? "socket.io" : "ws";
          const wsPath =
            matchedWs.data?.serverConfig?.path ||
            (wsEngine === "socket.io" ? "/socket.io" : "/ws");
          return wsEngine === "socket.io"
            ? `http://localhost:${wsPort}`
            : `ws://localhost:${wsPort}${wsPath}`;
        }
      } catch {}
    }
    if (name.endsWith("_BASE_URL")) {
      const cleanPrefix = name
        .replace(/^NEXT_PUBLIC_/, "")
        .replace(/_BASE_URL$/, "")
        .replace(/_SERVICE$/, "");
      try {
        const allNodes = useBackendCanvasStore.getState().nodes;
        const matchedService = allNodes.find((n) => {
          if (n.type !== "service" && n.type !== "serverless" && n.type !== "langgraph") return false;
          const sLabel = (n.data?.label || n.id || "").trim();
          const p = toEnvVarName(sLabel).replace(/_SERVICE$/, "");
          return p === cleanPrefix;
        });
        if (matchedService) {
          const sPort =
            matchedService.data?.port ||
            matchedService.data?.server?.port ||
            matchedService.data?.serverConfig?.port ||
            8080;
          return `http://localhost:${sPort}`;
        }
      } catch {}
    }
  }

  return "";
}

interface EnvVarRowProps {
  id: string;
  name: string;
  fallbackValue?: string;
  isRequiredSecret?: boolean;
  onSaveSecretValue?: (val: string) => void;
  projectId?: string;
  isEditing: boolean;
  onStartEdit: () => void;
  onSaveName: (newName: string) => void;
  onCancelEdit: () => void;
  onDelete: () => void;
}

const EnvVarRow: React.FC<EnvVarRowProps> = ({
  id,
  name,
  fallbackValue,
  isRequiredSecret = false,
  onSaveSecretValue,
  projectId,
  isEditing,
  onStartEdit,
  onSaveName,
  onCancelEdit,
  onDelete,
}) => {
  const [tempName, setTempName] = useState(name);
  const prevFallbackRef = React.useRef(fallbackValue);
  const isStalePlaceholder = useCallback(
    (val: string) =>
      val === "http://localhost:8080" &&
      Boolean(fallbackValue) &&
      fallbackValue !== "http://localhost:8080",
    [fallbackValue],
  );
  const [secretVal, setSecretVal] = useState<string>(() => {
    if (name === "PORT" && fallbackValue) return fallbackValue;
    const cached = getLocalEnvVariable(name);
    if (cached && !isStalePlaceholder(cached)) return cached;
    return fallbackValue || cached || "";
  });
  const [showSecret, setShowSecret] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [isConfigOpen, setIsConfigOpen] = useState(false);

  const isRowEditing = isEditing || isConfigOpen;

  useEffect(() => {
    setTempName(name);
    const cached = getLocalEnvVariable(name);
    const fallbackChanged =
      prevFallbackRef.current !== fallbackValue && Boolean(fallbackValue);
    prevFallbackRef.current = fallbackValue;
    const preferFallback =
      (name === "PORT" && Boolean(fallbackValue)) ||
      fallbackChanged ||
      isStalePlaceholder(cached);
    const resolved = preferFallback ? fallbackValue! : cached || fallbackValue || "";
    setSecretVal(resolved);

    // If fallback exists (e.g. from node.data.connectionString or LangGraph LLM config)
    // and wasn't cached yet (or updated from node config), persist it to local .env and localStorage
    if (fallbackValue && (!cached || preferFallback) && name) {
      saveLocalEnvVariable(name, fallbackValue, projectId).catch(() => {});
    }

    if (name && !preferFallback) {
      fetchLocalEnvVariable(name, projectId).then((val) => {
        if (val && !isStalePlaceholder(val)) {
          setSecretVal(val);
        } else if (fallbackValue) {
          setSecretVal(fallbackValue);
          saveLocalEnvVariable(name, fallbackValue, projectId).catch(() => {});
        }
      });
    }
  }, [name, projectId, fallbackValue, isStalePlaceholder]);

  useEffect(() => {
    if (!name || isRowEditing) return;
    const clean = cleanEnvVarName(name);
    const onEnvChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ key?: string; value?: string }>).detail;
      if (detail?.key === clean) {
        setSecretVal(detail.value ?? "");
      }
    };
    window.addEventListener(LOCAL_ENV_CHANGED_EVENT, onEnvChanged);
    return () => window.removeEventListener(LOCAL_ENV_CHANGED_EVENT, onEnvChanged);
  }, [name, isRowEditing]);

  const handleSaveSecret = useCallback(
    async (val: string, varName: string = name) => {
      const targetName = varName || name;
      if (!targetName) return;
      try {
        await saveLocalEnvVariable(targetName, val, projectId);
        setIsSaved(true);
        setTimeout(() => setIsSaved(false), 2000);
        if (onSaveSecretValue) {
          onSaveSecretValue(val);
        }
      } catch {
        toast.error("Failed to save to local .env");
      }
    },
    [name, projectId, onSaveSecretValue],
  );

  const handleFinishEdit = useCallback(async () => {
    const clean = cleanEnvVarName(tempName);
    if (!clean) {
      // If name is blank, remove variable and delete from local .env
      if (name) {
        await deleteLocalEnvVariable(name, projectId);
      }
      onDelete();
    } else {
      // If renamed, clean up old variable from local .env
      if (name && name !== clean) {
        await deleteLocalEnvVariable(name, projectId);
      }
      onSaveName(clean);
      if (secretVal !== getLocalEnvVariable(clean)) {
        await handleSaveSecret(secretVal, clean);
        if (secretVal) {
          toast.success(`Saved ${clean} to local .env`);
        }
      }
    }
    setIsConfigOpen(false);
  }, [tempName, name, onSaveName, secretVal, handleSaveSecret, onDelete, projectId]);

  const handleCancel = useCallback(() => {
    if (!name.trim()) {
      onDelete();
    }
    setIsConfigOpen(false);
    onCancelEdit();
  }, [name, onDelete, onCancelEdit]);

  const secretError =
    isRequiredSecret && cleanEnvVarName(name) === "BETTER_AUTH_SECRET"
      ? getBetterAuthSecretError(secretVal)
      : null;

  return (
    <div
      className={cn(
        "flex flex-col border-b last:border-b-0 text-xs relative group/row hover:bg-secondary/15 transition-colors px-3 py-1.5 gap-1.5 nodrag",
        isRowEditing && "bg-secondary/10",
        secretError && "bg-destructive/5",
      )}
      onBlur={(e) => {
        const related = e.relatedTarget as HTMLElement | null;
        if (related?.closest('[role="combobox"]')) return;
        if (related?.closest('[role="listbox"]')) return;
        if (related?.closest("[data-radix-popper-content-wrapper]")) return;

        if (!e.currentTarget.contains(related)) {
          if (isRowEditing) {
            handleFinishEdit();
          }
        }
      }}
    >
      <div className="flex items-center justify-between w-full">
        <div className="flex items-center gap-2 overflow-hidden flex-1 mr-2">
          <span className="px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 bg-secondary text-foreground border border-border font-mono">
            ENV
          </span>

          {isRowEditing ? (
            <Input
              value={tempName}
              onChange={(e) => setTempName(cleanEnvVarName(e.target.value))}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleFinishEdit();
                if (e.key === "Escape") handleCancel();
              }}
              className="h-6 text-xs font-mono bg-background flex-1"
              placeholder="e.g. STRIPE_SECRET_KEY"
              autoFocus
            />
          ) : (
            <span
              className={cn(
                "font-mono font-medium truncate cursor-pointer hover:underline",
                secretError ? "text-destructive" : "text-foreground",
              )}
              onClick={() => {
                onStartEdit();
                setIsConfigOpen(true);
              }}
              title={
                secretError
                  ? "BETTER_AUTH_SECRET is empty — click to configure secret key"
                  : "Click to edit variable & secret"
              }
            >
              {name}
            </span>
          )}
          {secretError && !isRowEditing && (
            <span
              role="alert"
              onClick={() => {
                onStartEdit();
                setIsConfigOpen(true);
              }}
              className="px-1.5 py-0.2 rounded text-[9px] font-semibold bg-destructive/15 text-destructive border border-destructive/30 shrink-0 cursor-pointer"
              title={secretError}
            >
              Empty — set key
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5 opacity-0 group-hover/row:opacity-100 transition-all shrink-0">
          <div
            className={cn(
              "p-1 rounded hover:bg-secondary text-muted-foreground hover:text-foreground cursor-pointer transition-colors",
              isRowEditing && "bg-secondary text-foreground opacity-100",
            )}
            onClick={(e) => {
              e.stopPropagation();
              if (isRowEditing) {
                handleFinishEdit();
              } else {
                onStartEdit();
                setIsConfigOpen(true);
              }
            }}
            title={isRowEditing ? "Done editing" : "Configure secret value (.env)"}
          >
            {isRowEditing ? (
              <Check size={13} className="text-primary" />
            ) : (
              <Settings size={13} />
            )}
          </div>
          <div
            className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            title="Delete Variable"
          >
            <Trash2 size={13} />
          </div>
        </div>
      </div>

      {/* Secret value input: shown ONLY when the env is being edited; hidden when edit is over */}
      {isRowEditing && (
        <div className="flex flex-col gap-1 pl-7 pt-0.5 animate-in fade-in slide-in-from-top-1 duration-150">
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Input
                type={showSecret ? "text" : "password"}
                className={cn(
                  "h-6 text-[11px] bg-background/80 font-mono pr-6",
                  secretError && "border-destructive focus-visible:ring-destructive",
                )}
                placeholder="Secret value (.env)"
                value={secretVal}
                onChange={(e) => setSecretVal(e.target.value)}
                onBlur={() => {
                  if (secretVal !== getLocalEnvVariable(name)) {
                    handleSaveSecret(secretVal, name);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleFinishEdit();
                  if (e.key === "Escape") {
                    setIsConfigOpen(false);
                    onCancelEdit();
                  }
                }}
              />
              <button
                type="button"
                onClick={() => setShowSecret(!showSecret)}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                title={showSecret ? "Hide secret" : "Show secret"}
              >
                {showSecret ? <EyeOff size={11} /> : <Eye size={11} />}
              </button>
            </div>
            {isSaved && (
              <span className="text-[10px] text-primary font-medium px-1.5 py-0.5 rounded bg-primary/10 shrink-0 flex items-center gap-0.5">
                <Check size={10} /> Saved
              </span>
            )}
          </div>
          {secretError && (
            <span role="alert" className="text-[10px] text-destructive font-medium flex items-center gap-1">
              <AlertCircle size={10} className="shrink-0" />
              <span>{secretError}</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export const ExternalEnvVarsDrawer: React.FC<ExternalEnvVarsDrawerProps> = ({
  nodeId,
  projectId,
  defaultOpen = false,
  className,
}) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const updateNodeInternals = useUpdateNodeInternals();
  const node = useBackendCanvasStore((s) => s.nodes.find((n) => n.id === nodeId));
  const allNodes = useBackendCanvasStore((s) => s.nodes);
  const allEdges = useBackendCanvasStore((s) => s.edges);
  const allEndpoints = useBackendCanvasStore((s) => s.endpoints);
  const allEvents = useBackendCanvasStore((s) => s.events);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const envVars = node?.data?.envVars || [];
  const dismissedAutoVarsRef = React.useRef<Set<string>>(new Set());
  const prevRequiresAuthSecretRef = React.useRef<boolean>(false);
  const prevLgEnvValuesRef = React.useRef<Map<string, string>>(new Map());
  const betterAuthSecretVal = useLocalEnvValue("BETTER_AUTH_SECRET", projectId);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");

  const nodeLabel =
    node?.data?.label ||
    (node?.type === "webApp"
      ? "Web App"
      : node?.type === "service"
        ? "Service"
        : node?.type === "auth"
          ? "BetterAuth"
          : "External API");

  const requiresBetterAuthSecret = React.useMemo(() => {
    if (!node) return false;
    if (node.type === "service") {
      const serviceEndpoints = allEndpoints.filter((ep) => ep.nodeId === nodeId);
      const serviceEvents = allEvents.filter(
        (ev) => ev.nodeId === nodeId && ev.variant === "consume",
      );
      return serviceRequiresBetterAuthSecret(
        node,
        allNodes,
        allEdges,
        serviceEndpoints,
        serviceEvents,
      );
    }
    if (node.type === "webApp") {
      return webAppRequiresBetterAuthSecret(node, allNodes, allEdges);
    }
    if (node.type === "auth") {
      return authNodeRequiresBetterAuthSecret(node);
    }
    return false;
  }, [node, nodeId, allNodes, allEdges, allEndpoints, allEvents]);

  const missingBetterAuthSecretError =
    requiresBetterAuthSecret ? getBetterAuthSecretError(betterAuthSecretVal) : null;

  useEffect(() => {
    if (typeof updateNodeInternals === "function") {
      updateNodeInternals(nodeId);
    }
  }, [isOpen, nodeId, updateNodeInternals, envVars.length]);

  // Auto-seed default env vars if this node has never had envVars defined,
  // or merge missing default / auth env vars for service, webApp, and auth nodes
  useEffect(() => {
    if (node?.data) {
      const defaults = getDefaultNodeEnvVars(node.type, {
        ...node.data,
        requiresBetterAuthSecret,
      });

      const syncBetterAuthSecret = (
        vars: EnvVarTemplate[],
        autoId: string,
        description: string,
      ): { vars: EnvVarTemplate[]; changed: boolean } => {
        if (requiresBetterAuthSecret && !prevRequiresAuthSecretRef.current) {
          dismissedAutoVarsRef.current.delete("BETTER_AUTH_SECRET");
        }
        prevRequiresAuthSecretRef.current = requiresBetterAuthSecret;

        const hasAuthSecret = vars.some((v) => v.name === "BETTER_AUTH_SECRET");
        if (
          requiresBetterAuthSecret &&
          !hasAuthSecret &&
          !dismissedAutoVarsRef.current.has("BETTER_AUTH_SECRET")
        ) {
          return {
            vars: [...vars, { id: autoId, name: "BETTER_AUTH_SECRET", description }],
            changed: true,
          };
        }
        if (!requiresBetterAuthSecret && hasAuthSecret) {
          const filtered = vars.filter(
            (v) =>
              !(
                v.name === "BETTER_AUTH_SECRET" &&
                (v.id === autoId ||
                  v.description === "Better Auth secret key for session signing" ||
                  v.description === "Better Auth secret key for HS256 JWT verification")
              ),
          );
          if (filtered.length !== vars.length) {
            dismissedAutoVarsRef.current.delete("BETTER_AUTH_SECRET");
            return { vars: filtered, changed: true };
          }
        }
        return { vars, changed: false };
      };

      if (node.data.envVars === undefined) {
        if (defaults.length > 0) {
          updateNode(nodeId, {
            data: {
              ...node.data,
              envVars: defaults,
            },
          });
        }
        if (node.type === "langgraph") {
          syncLangGraphNodeEnvValuesToLocalEnv(node.data, projectId, {
            previousValues: prevLgEnvValuesRef.current,
          });
          const nextMap = new Map<string, string>();
          for (const entry of resolveLangGraphEnvVarEntries(node.data)) {
            if (entry.value) nextMap.set(entry.name, entry.value);
          }
          prevLgEnvValuesRef.current = nextMap;
        }
      } else if (node.type === "langgraph") {
        let nextVars = node.data.envVars;
        let changed = false;
        const existingNames = new Set(
          nextVars.map((v: { name?: string }) => v.name || ""),
        );
        for (const def of defaults) {
          if (!existingNames.has(def.name) && !dismissedAutoVarsRef.current.has(def.name)) {
            nextVars = [
              ...nextVars,
              {
                id: `${def.id}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                name: def.name,
                description: def.description,
              },
            ];
            existingNames.add(def.name);
            changed = true;
          }
        }
        if (changed) {
          updateNode(nodeId, {
            data: {
              ...node.data,
              envVars: nextVars,
            },
          });
        }
        syncLangGraphNodeEnvValuesToLocalEnv(node.data, projectId, {
          previousValues: prevLgEnvValuesRef.current,
        });
        const nextMap = new Map<string, string>();
        for (const entry of resolveLangGraphEnvVarEntries(node.data)) {
          if (entry.value) nextMap.set(entry.name, entry.value);
        }
        prevLgEnvValuesRef.current = nextMap;
      } else if (node.type === "auth") {
        const synced = syncBetterAuthSecret(
          node.data.envVars,
          "auth-secret",
          "Better Auth secret key for session signing",
        );
        if (synced.changed) {
          updateNode(nodeId, {
            data: {
              ...node.data,
              envVars: synced.vars,
            },
          });
        }
      } else if (node.type === "service") {
        const syncedAuth = syncBetterAuthSecret(
          node.data.envVars,
          "srv-better-auth-secret",
          "Better Auth secret key for HS256 JWT verification",
        );
        let nextVars = syncedAuth.vars;
        let changed = syncedAuth.changed;

        const connectedEmailNodes = findEmailNodesForService(
          node,
          allNodes,
          allEdges,
          allEndpoints,
        );
        if (connectedEmailNodes.length > 0) {
          const existingNames = new Set(
            nextVars.map((v: { name?: string }) => v.name || ""),
          );
          for (const emNode of connectedEmailNodes) {
            const emailVars = buildEmailEnvVarEntries({
              apiKeyEnv: emNode.data?.apiKeyEnv,
              fromEmailEnv: emNode.data?.fromEmailEnv,
              webhookSecretEnv: emNode.data?.webhookSecretEnv,
              receivingDomainEnv: emNode.data?.mailboxConfig?.receivingDomainEnv,
            });
            for (const ev of emailVars) {
              if (!existingNames.has(ev.name) && !dismissedAutoVarsRef.current.has(ev.name)) {
                nextVars = [
                  ...nextVars,
                  {
                    id: `${ev.id}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                    name: ev.name,
                    description: ev.description,
                  },
                ];
                existingNames.add(ev.name);
                changed = true;
              }
            }
          }
        }

        const connectedPaymentsNodes = findPaymentsNodesForService(
          node,
          allNodes,
          allEdges,
          allEndpoints,
        );
        if (connectedPaymentsNodes.length > 0) {
          const existingNames = new Set(
            nextVars.map((v: { name?: string }) => v.name || ""),
          );
          for (const payNode of connectedPaymentsNodes) {
            const payVars = buildPaymentsEnvVarEntries({
              apiKeyEnv: payNode.data?.apiKeyEnv,
              webhookSecretEnv: payNode.data?.webhookSecretEnv,
              testModeEnv: payNode.data?.testModeEnv,
            });
            for (const pv of payVars) {
              if (!existingNames.has(pv.name) && !dismissedAutoVarsRef.current.has(pv.name)) {
                nextVars = [
                  ...nextVars,
                  {
                    id: `${pv.id}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                    name: pv.name,
                    description: pv.description,
                  },
                ];
                existingNames.add(pv.name);
                changed = true;
              }
            }
          }
        }

        const connectedLangGraphNodes = findLangGraphNodesForService(
          node,
          allNodes,
          allEdges,
          allEndpoints,
        );
        if (connectedLangGraphNodes.length > 0) {
          const existingNames = new Set(
            nextVars.map((v: { name?: string }) => v.name || ""),
          );
          const nextLgMap = new Map<string, string>();
          for (const lgNode of connectedLangGraphNodes) {
            const lgVars = buildLangGraphEnvVarEntries(lgNode.data);
            for (const lv of lgVars) {
              if (!existingNames.has(lv.name) && !dismissedAutoVarsRef.current.has(lv.name)) {
                nextVars = [
                  ...nextVars,
                  {
                    id: `${lv.id}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                    name: lv.name,
                    description: lv.description,
                  },
                ];
                existingNames.add(lv.name);
                changed = true;
              }
            }
            syncLangGraphNodeEnvValuesToLocalEnv(lgNode.data, projectId, {
              previousValues: prevLgEnvValuesRef.current,
            });
            for (const entry of resolveLangGraphEnvVarEntries(lgNode.data)) {
              if (entry.value) nextLgMap.set(entry.name, entry.value);
            }
          }
          prevLgEnvValuesRef.current = nextLgMap;
        }

        if (changed) {
          updateNode(nodeId, {
            data: {
              ...node.data,
              envVars: nextVars,
            },
          });
        }
      } else if (node.type === "webApp") {
        const allCanvasNodes = useBackendCanvasStore.getState().nodes;
        const allCanvasEdges = useBackendCanvasStore.getState().edges;
        const connectedServiceNodes: BackendNode[] = [];
        const seenSrvIds = new Set<string>();

        allCanvasEdges.forEach((e) => {
          if (e.source === nodeId || e.target === nodeId) {
            const otherId = e.source === nodeId ? e.target : e.source;
            const other = allCanvasNodes.find((n) => n.id === otherId);
            if (other && (other.type === "service" || other.type === "serverless" || other.type === "langgraph") && !seenSrvIds.has(other.id)) {
              seenSrvIds.add(other.id);
              connectedServiceNodes.push(other);
            }
          }
        });

        const isSingleWebApp = allCanvasNodes.filter((x) => x.type === "webApp").length === 1;
        const pageIds = new Set<string>();
        allCanvasEdges.forEach((e) => {
          if (e.source === nodeId || e.target === nodeId) {
            const otherId = e.source === nodeId ? e.target : e.source;
            const other = allCanvasNodes.find((n) => n.id === otherId);
            if (other && other.type === "webPage") {
              pageIds.add(other.id);
            }
          }
        });

        allCanvasNodes.forEach((n) => {
          if (n.type === "webPage" && (pageIds.has(n.id) || (pageIds.size === 0 && isSingleWebApp))) {
            const allSteps: FrontendActionStepDraft[] = [
              ...(n.data?.sections || []).flatMap((s) => (s.actions || []).flatMap((a) => a.actionSteps || [])),
              ...(n.data?.events || []).flatMap((e) => e.actionSteps || []),
              ...(n.data?.realtimeConnections || []).flatMap((c) => c.actionSteps || []),
            ];
            allSteps.forEach((st) => {
              if (st?.type === "api_call" && st?.serviceNodeId && !seenSrvIds.has(st.serviceNodeId)) {
                const sNode = allCanvasNodes.find((x) => x.id === st.serviceNodeId);
                if (sNode) {
                  seenSrvIds.add(sNode.id);
                  connectedServiceNodes.push(sNode);
                }
              }
            });

            allCanvasEdges.forEach((e) => {
              if (e.source === n.id || e.target === n.id) {
                const oId = e.source === n.id ? e.target : e.source;
                const oNode = allCanvasNodes.find((x) => x.id === oId);
                if (oNode && (oNode.type === "service" || oNode.type === "serverless" || oNode.type === "langgraph") && !seenSrvIds.has(oNode.id)) {
                  seenSrvIds.add(oNode.id);
                  connectedServiceNodes.push(oNode);
                }
              }
            });
          }
        });

        // Clean up redundant non-public base URLs and legacy base URLs (e.g. without _SERVICE)
        const redundantBaseNames = new Set(
          connectedServiceNodes.flatMap((s) => {
            const lbl = (s.data?.label || s.id || "service").trim();
            const { envVarName, publicEnvVarName } = toServiceBaseUrlEnvName(lbl);
            const rawPfx = toEnvVarName(lbl);
            const legacyPub = `NEXT_PUBLIC_${rawPfx}_BASE_URL`;
            const legacyNonPub = `${rawPfx}_BASE_URL`;
            const toRemove = [envVarName, legacyNonPub];
            if (legacyPub !== publicEnvVarName) {
              toRemove.push(legacyPub);
            }
            return toRemove;
          }),
        );

        const rawVars = node.data.envVars !== undefined ? node.data.envVars : defaults;
        const currentVars = rawVars.filter((v: { name?: string }) => !redundantBaseNames.has(v.name || ""));
        const hadRedundant = rawVars.length !== currentVars.length;
        const existingNames = new Set(currentVars.map((v: { name?: string }) => v.name || ""));
        const missingDefaults = defaults.filter((d) => !existingNames.has(d.name));

        const serviceVarsToAdd: { id: string; name: string; description?: string }[] = [];
        connectedServiceNodes.forEach((srv) => {
          const sLabel = (srv.data?.label || srv.id || "service").trim();
          const { publicEnvVarName: pubName } = toServiceBaseUrlEnvName(sLabel);

          if (!existingNames.has(pubName) && !dismissedAutoVarsRef.current.has(pubName)) {
            serviceVarsToAdd.push({
              id: `env-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: pubName,
              description: `Public base URL for ${sLabel}`,
            });
            existingNames.add(pubName);
          }
        });

        const connectedPaymentsNodes = findPaymentsNodesForWebApp(
          node,
          allCanvasNodes,
          allCanvasEdges,
        );
        connectedPaymentsNodes.forEach((payNode) => {
          const payVars = buildPaymentsEnvVarEntries(payNode.data);
          payVars.forEach((pv) => {
            if (!existingNames.has(pv.name) && !dismissedAutoVarsRef.current.has(pv.name)) {
              serviceVarsToAdd.push({
                id: `${pv.id}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                name: pv.name,
                description: pv.description,
              });
              existingNames.add(pv.name);
            }
          });
        });

        const connectedEmailNodes = findEmailNodesForWebApp(
          node,
          allCanvasNodes,
          allCanvasEdges,
        );
        connectedEmailNodes.forEach((emNode) => {
          const emailVars = buildEmailEnvVarEntries({
            apiKeyEnv: emNode.data?.apiKeyEnv,
            fromEmailEnv: emNode.data?.fromEmailEnv,
            webhookSecretEnv: emNode.data?.webhookSecretEnv,
            receivingDomainEnv: emNode.data?.mailboxConfig?.receivingDomainEnv,
          });
          emailVars.forEach((ev) => {
            if (!existingNames.has(ev.name) && !dismissedAutoVarsRef.current.has(ev.name)) {
              serviceVarsToAdd.push({
                id: `${ev.id}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                name: ev.name,
                description: ev.description,
              });
              existingNames.add(ev.name);
            }
          });
        });

        // Connected WebSocketNodes -> NEXT_PUBLIC_<WS>_URL
        const wsNodes = allCanvasNodes.filter((n) => n.type === "websocket");
        if (wsNodes.length > 0) {
          const appAndPageIds = new Set<string>([nodeId, ...pageIds]);
          if (pageIds.size === 0 && isSingleWebApp) {
            allCanvasNodes.forEach((n) => {
              if (n.type === "webPage") appAndPageIds.add(n.id);
            });
          }
          const isWsConnected = (wsNode: BackendNode): boolean => {
            if (
              allCanvasEdges.some(
                (e) =>
                  (e.source === wsNode.id && appAndPageIds.has(e.target)) ||
                  (e.target === wsNode.id && appAndPageIds.has(e.source)),
              )
            ) {
              return true;
            }
            if (wsNode.data?.hostServiceNodeId && seenSrvIds.has(wsNode.data.hostServiceNodeId)) {
              return true;
            }
            for (const pId of appAndPageIds) {
              const pNode = allCanvasNodes.find((n) => n.id === pId && n.type === "webPage");
              const conns = pNode?.data?.realtimeConnections || [];
              if (conns.some((c) => c.websocketNodeId === wsNode.id)) return true;
            }
            return wsNodes.length === 1;
          };

          wsNodes.forEach((wsNode) => {
            if (!isWsConnected(wsNode)) return;
            const wsLabel = (wsNode.data?.label || wsNode.id || "WS_SERVER").trim();
            const wsPrefix =
              wsLabel
                .replace(/[^a-zA-Z0-9]+/g, "_")
                .replace(/^_+|_+$/g, "")
                .toUpperCase() || "WS_SERVER";
            const pubWsName = `NEXT_PUBLIC_${wsPrefix}_URL`;
            if (!existingNames.has(pubWsName) && !dismissedAutoVarsRef.current.has(pubWsName)) {
              serviceVarsToAdd.push({
                id: `env-ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                name: pubWsName,
                description: `Public WebSocket server URL for ${wsLabel}`,
              });
              existingNames.add(pubWsName);
            }
          });
        }

        const combinedToAdd = [...missingDefaults, ...serviceVarsToAdd];
        const syncedAuth = syncBetterAuthSecret(
          [...currentVars, ...combinedToAdd],
          "app-better-auth-secret",
          "Better Auth secret key for session signing",
        );
        if (combinedToAdd.length > 0 || hadRedundant || syncedAuth.changed) {
          updateNode(nodeId, {
            data: {
              ...node.data,
              envVars: syncedAuth.vars,
            },
          });
        }
      }
    }
  }, [nodeId, node, requiresBetterAuthSecret, allNodes, allEdges, allEndpoints, allEvents, updateNode]);

  const handleAddVariable = useCallback(() => {
    setIsOpen(true);
    const newId = generateId();
    const updated = [...envVars, { id: newId, name: "" }];
    updateNode(nodeId, {
      data: {
        ...node?.data,
        label: nodeLabel,
        envVars: updated,
      },
    });
    setEditingId(newId);
    setEditingName("");
  }, [node, nodeId, envVars, updateNode, nodeLabel]);

  const handleLoadDefaults = useCallback(() => {
    setIsOpen(true);
    const defaults = getDefaultNodeEnvVars(node?.type, {
      ...node?.data,
      requiresBetterAuthSecret,
    });
    if (defaults.length > 0) {
      updateNode(nodeId, {
        data: {
          ...node?.data,
          label: nodeLabel,
          envVars: defaults,
        },
      });
    } else {
      handleAddVariable();
    }
  }, [node, nodeId, nodeLabel, updateNode, handleAddVariable]);

  const handleDeleteVariable = useCallback(
    async (varId: string) => {
      const toDelete = envVars.find((v) => v.id === varId);
      if (toDelete?.name) {
        dismissedAutoVarsRef.current.add(toDelete.name);
        await deleteLocalEnvVariable(toDelete.name, projectId);
      }
      const updated = envVars.filter((v) => v.id !== varId);
      updateNode(nodeId, {
        data: {
          ...node?.data,
          label: nodeLabel,
          envVars: updated,
        },
      });
      if (editingId === varId) setEditingId(null);
    },
    [node, nodeId, envVars, updateNode, editingId, nodeLabel, projectId],
  );

  const handleUpdateName = useCallback(
    (varId: string, rawName: string) => {
      const clean = cleanEnvVarName(rawName) || "API_KEY";
      const updated = envVars.map((v) =>
        v.id === varId ? { ...v, name: clean } : v,
      );
      updateNode(nodeId, {
        data: {
          ...node?.data,
          label: nodeLabel,
          envVars: updated,
        },
      });
      setEditingId(null);
    },
    [node, nodeId, envVars, updateNode, nodeLabel],
  );

  return (
    <div
      id={`external-node-env-section-${nodeId}`}
      className={cn("flex flex-col", !isOpen && "rounded-b-[10px]", className)}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {/* Section Header: Collapsible */}
      <div
        className={cn(
          "px-3 py-1 bg-secondary/40 hover:bg-secondary/60 border-t text-[10px] font-bold text-muted-foreground hover:text-foreground uppercase tracking-wider flex justify-between items-center cursor-pointer select-none transition-colors group nodrag",
          isOpen ? "border-b" : "rounded-b-[10px]",
        )}
        onClick={() => setIsOpen((prev) => !prev)}
        title={isOpen ? "Collapse Environment Variables" : "Expand Environment Variables"}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          <ChevronDown
            size={12}
            className={cn(
              "text-muted-foreground group-hover:text-foreground transition-transform duration-200 shrink-0",
              !isOpen && "-rotate-90",
            )}
          />
          <span className="truncate">Environment Variables (.env)</span>
          {envVars.length > 0 && (
            <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-secondary text-foreground font-semibold shrink-0">
              {envVars.length}
            </span>
          )}
          {missingBetterAuthSecretError && (
            <span
              role="alert"
              className="text-[9px] font-semibold px-1.5 py-0.2 rounded bg-destructive/15 text-destructive border border-destructive/30 shrink-0 normal-case tracking-normal"
              title={missingBetterAuthSecretError}
            >
              Missing secret
            </span>
          )}
        </span>
        <div
          className="opacity-0 group-hover:opacity-100 cursor-pointer text-muted-foreground hover:text-foreground transition-all p-0.5 rounded hover:bg-secondary shrink-0"
          onClick={(e) => {
            e.stopPropagation();
            handleAddVariable();
          }}
          title="Add Environment Variable"
        >
          <Plus size={12} />
        </div>
      </div>

      {/* List of variables */}
      {isOpen && (
        <div className="flex flex-col rounded-b-[10px] overflow-hidden">
          {envVars.length === 0 ? (
            <div className="flex items-center justify-between px-3 py-2 text-[10px] text-muted-foreground/75 bg-muted/10 border-b border-dashed border-border/60">
              <span>No env vars configured</span>
              <button
                type="button"
                onClick={handleLoadDefaults}
                className="text-[10px] text-primary hover:underline font-medium cursor-pointer"
              >
                + Load defaults
              </button>
            </div>
          ) : (
            envVars.map((v) => {
              const fallbackVal = getFallbackEnvVarValue(node, v.name);
              return (
                <EnvVarRow
                  key={v.id}
                  id={v.id}
                  name={v.name}
                  fallbackValue={fallbackVal}
                  isRequiredSecret={requiresBetterAuthSecret && v.name === "BETTER_AUTH_SECRET"}
                  onSaveSecretValue={(val) => {
                    if (node && node.data) {
                      const clean = cleanEnvVarName(v.name);
                      if (clean === "GROQ_API_KEY") {
                        try {
                          localStorage.setItem("dezign2app_lg_key_groq", val);
                        } catch {}
                      } else if (clean === "OPENAI_API_KEY") {
                        try {
                          localStorage.setItem("dezign2app_lg_key_openai", val);
                        } catch {}
                      } else if (clean === "ANTHROPIC_API_KEY") {
                        try {
                          localStorage.setItem("dezign2app_lg_key_anthropic", val);
                        } catch {}
                      } else if (clean === "GEMINI_API_KEY") {
                        try {
                          localStorage.setItem("dezign2app_lg_key_google", val);
                        } catch {}
                      } else if (clean === "CUSTOM_LLM_API_KEY" || clean === "CUSTOM_API_KEY") {
                        try {
                          localStorage.setItem("dezign2app_lg_key_custom", val);
                        } catch {}
                      }

                      // Propagate to connected service or langgraph nodes
                      const allCanvasNodes = useBackendCanvasStore.getState().nodes;
                      const allEdges = useBackendCanvasStore.getState().edges;
                      const isLg = node.type === "langgraph";
                      const isSrv = node.type === "service";
                      if (isLg || isSrv) {
                        const targetType = isLg ? "service" : "langgraph";
                        const connectedEdges = allEdges.filter(
                          (e) =>
                            (e.source === nodeId && allCanvasNodes.find((n) => n.id === e.target)?.type === targetType) ||
                            (e.target === nodeId && allCanvasNodes.find((n) => n.id === e.source)?.type === targetType),
                        );
                        for (const edge of connectedEdges) {
                          const partnerId = edge.source === nodeId ? edge.target : edge.source;
                          const partnerNode = allCanvasNodes.find((n) => n.id === partnerId);
                          if (partnerNode) {
                            const partnerVars = partnerNode.data?.envVars || [];
                            if (!partnerVars.some((pv: { name?: string }) => pv.name === clean)) {
                              updateNode(partnerNode.id, {
                                data: {
                                  ...partnerNode.data,
                                  envVars: [
                                    ...partnerVars,
                                    { id: `env-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name: clean },
                                  ],
                                },
                              });
                            }
                          }
                        }
                      }

                      if (node.type === "database") {
                        const directKey = cleanEnvVarName(node.data.connectionStringEnv || "DATABASE_URL");
                        const pooledKey = cleanEnvVarName(node.data.connectionStringPooledEnv || "DATABASE_URL_POOLED");
                        const fileKey = cleanEnvVarName(node.data.dbFilePathEnv || "DB_FILE_PATH");

                        if (clean === directKey || clean === "DATABASE_URL") {
                          updateNode(nodeId, { data: { ...node.data, connectionString: val } });
                        } else if (clean === pooledKey || clean === "DATABASE_URL_POOLED") {
                          updateNode(nodeId, { data: { ...node.data, connectionStringPooled: val } });
                        } else if (clean === fileKey || clean === "DB_FILE_PATH") {
                          updateNode(nodeId, { data: { ...node.data, dbFilePath: val } });
                        }
                      }

                      if (node.type === "webApp" && clean === "PORT") {
                        updateNode(nodeId, {
                          data: { ...node.data, port: val.trim() || "3000" },
                        });
                      }
                    }
                  }}
                  projectId={projectId}
                  isEditing={editingId === v.id}
                  onStartEdit={() => {
                    setEditingId(v.id);
                    setEditingName(v.name);
                  }}
                  onSaveName={(name) => handleUpdateName(v.id, name)}
                  onCancelEdit={() => setEditingId(null)}
                  onDelete={() => handleDeleteVariable(v.id)}
                />
              );
            })
          )}
        </div>
      )}
    </div>
  );
};

export const NodeEnvVarsSection = ExternalEnvVarsDrawer;
export type NodeEnvVarsSectionProps = ExternalEnvVarsDrawerProps;
