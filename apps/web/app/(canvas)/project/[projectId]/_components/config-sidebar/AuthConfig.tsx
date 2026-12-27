import React, { useEffect } from "react";
import {
  AUTH_FRAMEWORK_BETTER_AUTH,
  DEFAULT_AUTH_FRAMEWORK,
  EMAIL_PLUGIN_IN_HANDLE,
  EMAIL_PLUGIN_OUT_HANDLE,
  formatAuthEmailFeatureList,
  getDefaultNodeEnvVars,
  getEnabledAuthEmailFeatures,
  hasAuthEmailNodeConnection,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Accordion } from "@workspace/ui/components/accordion";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { AlertCircle, AlertTriangle, KeyRound, Mail } from "lucide-react";
import { NodeEnvVarsSection } from "./NodeEnvVarsSection";
import { useLocalEnvValue } from "../hooks/useLocalEnvValue";
import { getBetterAuthSecretError } from "@/lib/utils/localEnvSync";
import {
  AuthConfigHeader,
  AuthCoreEntitiesSection,
  AuthProvidersSection,
  AuthSecuritySection,
  AuthSessionSection,
  AuthOrgRbacSection,
  AuthHooksSection,
  AuthPluginsSection,
  AuthCodePreviewSection,
} from "./auth-config";

export const AuthConfig = ({
  id,
  nodeId,
}: {
  id: string;
  nodeId: string;
}) => {
  const node = useBackendCanvasStore((s) =>
    s.nodes.find((n) => n.id === nodeId),
  );
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const edges = useBackendCanvasStore((s) => s.edges);
  const allNodes = useBackendCanvasStore((s) => s.nodes);

  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );
  const onConnect = useBackendCanvasStore((s) => s.onConnect);
  const deleteEdge = useBackendCanvasStore((s) => s.deleteEdge);
  const betterAuthSecretVal = useLocalEnvValue("BETTER_AUTH_SECRET", id);

  useEffect(() => {
    if (!node) return;
    const isBetterAuthNode =
      (node.data?.framework || DEFAULT_AUTH_FRAMEWORK) === AUTH_FRAMEWORK_BETTER_AUTH;
    if (node.data.envVars === undefined) {
      const defaults = getDefaultNodeEnvVars("auth", node.data);
      if (defaults.length > 0) {
        updateNode(nodeId, { data: { ...node.data, envVars: defaults } });
      }
    } else if (
      isBetterAuthNode &&
      !node.data.envVars.some((v) => v.name === "BETTER_AUTH_SECRET")
    ) {
      updateNode(nodeId, {
        data: {
          ...node.data,
          envVars: [
            ...node.data.envVars,
            {
              id: "auth-secret",
              name: "BETTER_AUTH_SECRET",
              description: "Better Auth secret key for session signing",
            },
          ],
        },
      });
    }
  }, [node, nodeId, updateNode]);

  if (!node) return null;

  const data = node.data;
  // Gate Better Auth–specific configuration sections so switching to another IdP
  // cleanly hides Better Auth table mappings, plugins, and lifecycle hooks.
  const isBetterAuth = (data.framework || DEFAULT_AUTH_FRAMEWORK) === AUTH_FRAMEWORK_BETTER_AUTH;
  const missingSecretError = isBetterAuth
    ? getBetterAuthSecretError(betterAuthSecretVal)
    : null;

  const updateData = (changes: Partial<typeof data>) => {
    updateNode(nodeId, { data: { ...data, ...changes } });
  };

  const webAppNodes = allNodes.filter((n) => n.type === "webApp");
  const connectedWebApps = webAppNodes.filter((app) => {
    if (app.data?.authNodeId === nodeId) return true;
    return edges.some(
      (e) =>
        (e.target === app.id && e.source === nodeId) ||
        (e.source === app.id && e.target === nodeId),
    );
  });

  const emailNodes = allNodes.filter((n) => n.type === "email");
  const connectedEmailEdges = edges.filter(
    (e) =>
      (e.target === nodeId && e.targetHandle === EMAIL_PLUGIN_IN_HANDLE) ||
      (e.source === nodeId && e.sourceHandle === EMAIL_PLUGIN_IN_HANDLE) ||
      (e.target === nodeId &&
        emailNodes.some((em) => em.id === e.source)) ||
      (e.source === nodeId &&
        emailNodes.some((em) => em.id === e.target)),
  );
  const connectedEmailEdge = connectedEmailEdges[0];
  const connectedEmailNode = connectedEmailEdge
    ? emailNodes.find(
        (em) =>
          em.id ===
          (connectedEmailEdge.source === nodeId
            ? connectedEmailEdge.target
            : connectedEmailEdge.source),
      )
    : undefined;
  const isEmailConnected = hasAuthEmailNodeConnection(nodeId, allNodes, edges);
  const missingEmailFeatures = isBetterAuth
    ? getEnabledAuthEmailFeatures(data)
    : [];
  const showMissingEmailAlert =
    isBetterAuth && missingEmailFeatures.length > 0 && !isEmailConnected;

  const handleSelectEmailNode = (selectedId: string) => {
    for (const edge of connectedEmailEdges) {
      deleteEdge(edge.id);
    }
    if (selectedId === "none") {
      if (data.emailPlugin) {
        updateData({ emailPlugin: undefined });
      }
      return;
    }
    onConnect({
      source: selectedId,
      sourceHandle: EMAIL_PLUGIN_OUT_HANDLE,
      target: nodeId,
      targetHandle: EMAIL_PLUGIN_IN_HANDLE,
    });
  };

  return (
    <div className="flex flex-col gap-6 mt-6 pb-12 text-foreground">
      {/* Header */}
      <AuthConfigHeader label={data.label} />

      {/* Connected Web Applications Summary */}
      <div className="p-4 rounded-xl bg-card border border-border/60 shadow-sm flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>Connected Web Applications ({connectedWebApps.length})</span>
          </div>
        </div>

        {connectedWebApps.length > 0 ? (
          <div className="flex flex-col gap-2">
            {connectedWebApps.map((app) => (
              <div
                key={app.id}
                className="flex items-center justify-between p-2.5 rounded-lg bg-indigo-500/10 border border-indigo-500/25 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-medium text-foreground truncate">
                    {app.data?.label || "Web App"}
                  </span>
                  <span className="text-[10px] font-mono text-muted-foreground">
                    apps/{app.data?.appSlug || "web-app"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setActiveConfigItem({
                      type: "webApp",
                      id: app.id,
                      nodeId: app.id,
                    })
                  }
                  className="text-[11px] text-indigo-400 hover:text-indigo-300 hover:underline cursor-pointer font-medium shrink-0 ml-2"
                >
                  Configure WebApp &rarr;
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-3 rounded-lg bg-muted/40 border border-border/50 text-xs text-muted-foreground flex flex-col gap-1">
            <span className="font-medium text-foreground">⚠️ No Web Apps connected</span>
            <span>
              Connect this Auth Server to a Web App on the canvas to generate Better Auth routes and client SDKs.
            </span>
          </div>
        )}
      </div>

      {/* Connected Email Provider (Resend) Selector */}
      {isBetterAuth && (
        <div className="p-4 rounded-xl bg-card border border-border/60 shadow-sm flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
              <Mail className="w-3.5 h-3.5 text-sky-500 shrink-0" />
              <span>Email Provider (Resend)</span>
            </div>
            {showMissingEmailAlert ? (
              <span
                role="alert"
                className="text-[10px] font-semibold px-2 py-0.5 rounded bg-destructive/15 text-destructive border border-destructive/30"
              >
                Required
              </span>
            ) : connectedEmailNode ? (
              <button
                type="button"
                onClick={() =>
                  setActiveConfigItem({
                    type: "email",
                    id: connectedEmailNode.id,
                    nodeId: connectedEmailNode.id,
                  })
                }
                className="text-[11px] text-sky-500 hover:text-sky-400 hover:underline cursor-pointer font-medium shrink-0"
              >
                Configure Email &rarr;
              </button>
            ) : null}
          </div>

          <Select
            value={connectedEmailNode?.id || "none"}
            onValueChange={handleSelectEmailNode}
          >
            <SelectTrigger
              aria-label="Email Provider Node"
              className="h-8 text-xs bg-background/80 border border-border"
            >
              <SelectValue placeholder="Select Email (Resend) node..." />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none" className="text-xs text-muted-foreground">
                None (Disconnected)
              </SelectItem>
              {emailNodes.map((em) => (
                <SelectItem key={em.id} value={em.id} className="text-xs">
                  {em.data?.label || "Email"} (Resend)
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {showMissingEmailAlert && (
            <div
              role="alert"
              className="flex items-start gap-2 p-2.5 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-xs"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                {formatAuthEmailFeatureList(
                  missingEmailFeatures.map((f) => f.label),
                )}{" "}
                {missingEmailFeatures.length === 1 ? "requires" : "require"} an Email (Resend) node connected to this Auth node.
              </span>
            </div>
          )}

          {emailNodes.length === 0 && (
            <p className="text-[11px] text-muted-foreground">
              No Email (Resend) nodes found on the canvas. Add one from the palette to connect it here.
            </p>
          )}
        </div>
      )}

      {/* Top to Bottom Collapsible Sections matching EndpointConfig card theme */}
      <Accordion
        type="multiple"
        defaultValue={[
          "core-entities",
          "providers",
          "security-redirects",
          "session",
          "org",
          "hooks",
          "plugins",
          "preview",
        ]}
        className="w-full flex flex-col gap-4 border-none"
      >
        {isBetterAuth && (
          <AuthCoreEntitiesSection
            data={data}
            updateData={updateData}
            allNodes={allNodes}
            edges={edges}
            nodeId={nodeId}
          />
        )}
        <AuthProvidersSection
          data={data}
          updateData={updateData}
          allNodes={allNodes}
          edges={edges}
          nodeId={nodeId}
        />
        <AuthSecuritySection
          data={data}
          updateData={updateData}
          allNodes={allNodes}
          edges={edges}
          nodeId={nodeId}
        />
        <AuthSessionSection
          data={data}
          updateData={updateData}
          allNodes={allNodes}
          edges={edges}
          nodeId={nodeId}
        />
        <AuthOrgRbacSection
          data={data}
          updateData={updateData}
          allNodes={allNodes}
          edges={edges}
          nodeId={nodeId}
        />
        {isBetterAuth && (
          <AuthHooksSection
            data={data}
            updateData={updateData}
            allNodes={allNodes}
            edges={edges}
            nodeId={nodeId}
          />
        )}
        {isBetterAuth && (
          <AuthPluginsSection
            data={data}
            updateData={updateData}
            allNodes={allNodes}
            edges={edges}
            nodeId={nodeId}
          />
        )}
        <AuthCodePreviewSection
          data={data}
          updateData={updateData}
          allNodes={allNodes}
          edges={edges}
          nodeId={nodeId}
        />
      </Accordion>

      {isBetterAuth && (
        <div className="p-4 rounded-xl bg-card border border-border/60 shadow-sm flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
              <KeyRound className="w-3.5 h-3.5 text-amber-500" />
              <span>Environment Variables (.env)</span>
            </div>
            {missingSecretError && (
              <span
                role="alert"
                className="text-[10px] font-semibold px-2 py-0.5 rounded bg-destructive/15 text-destructive border border-destructive/30"
              >
                Secret empty
              </span>
            )}
          </div>
          {missingSecretError && (
            <div
              role="alert"
              className="flex items-start gap-2 p-2.5 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-xs"
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{missingSecretError}</span>
            </div>
          )}
          <NodeEnvVarsSection
            mode="package"
            nodeKindLabel="auth"
            nodeId={nodeId}
            projectId={id}
            envVars={data.envVars ?? []}
            defaultEnvVars={getDefaultNodeEnvVars("auth", data)}
            onLoadDefaults={() =>
              updateData({ envVars: getDefaultNodeEnvVars("auth", data) })
            }
            onChange={(updated) => updateData({ envVars: updated })}
          />
        </div>
      )}
    </div>
  );
};
