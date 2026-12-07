import React, { useState } from "react";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  AUTH_FRAMEWORK_BETTER_AUTH,
  BackendNode,
  ConditionNode,
  ConditionPrimitive,
  DEFAULT_AUTH_FRAMEWORK,
  ProtectionRule,
  WebAppZone,
  SessionClaimConfig,
  ServerGuardConfig,
  DEFAULT_ZONES,
  PRESET_TRIGGER_OPTIONS,
  normalizePageRoute,
} from "@workspace/canvas";

import {
  PublicZoneView,
  ProtectedZoneHeader,
  AccessConditionsSection,
  RedirectMapSection,
  CustomLogicSection,
  MiddlewareCodePreviewSection,
  ZoneLayoutSection,
  ServerGuardSection,
  ServerGuardCodePreview,
} from "./zone-config";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs";
import { Shield, LayoutTemplate } from "lucide-react";


export const ZoneConfig = ({
  id,
  nodeId,
}: {
  id: string; // zoneId
  nodeId: string; // webApp nodeId
}) => {
  const node = useBackendCanvasStore((s) =>
    s.nodes.find((n) => n.id === nodeId),
  );
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const edges = useBackendCanvasStore((s) => s.edges);
  const addNode = useBackendCanvasStore((s) => s.addNode);
  const addEdge = useBackendCanvasStore((s) => s.addEdge);
  const deleteEdge = useBackendCanvasStore((s) => s.deleteEdge);
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );

  const [activeTab, setActiveTab] = useState<string>("security");

  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    layout: true,
    conditions: true,
    redirects: true,
    custom: true,
    preview: true,
    serverGuard: true,
    serverGuardPreview: true,
  });


  const toggleSection = (section: string) => {
    setOpenSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  if (!node) return null;

  const data = node.data;
  const zones: WebAppZone[] = Array.isArray(data.zones) ? data.zones : DEFAULT_ZONES;
  const currentZone =
    zones.find((z) => z.id === id) ||
    (id === "zone-public" ? DEFAULT_ZONES[0]! : DEFAULT_ZONES[1]!);

  const handleDeleteZone = (zoneId: string) => {
    const updatedZones = zones.filter((z) => z.id !== zoneId);
    updateNode(nodeId, { data: { ...data, zones: updatedZones } });

    const targetZone = zones.find((z) => z.id === zoneId);
    if (targetZone) {
      const handleId = targetZone.handleId;
      const connectedEdges = edges.filter(
        (e) =>
          (e.target === nodeId && e.targetHandle === handleId) ||
          (e.source === nodeId && e.sourceHandle === handleId),
      );
      connectedEdges.forEach((e) => deleteEdge(e.id));
    }

    setActiveConfigItem(null);
  };

  // Find connected Auth Node
  const connectedAuthNode =
    (currentZone.rule?.conditions && node?.data?.authNodeId
      ? nodes.find((n) => n.id === node.data.authNodeId && n.type === "auth")
      : null) ||
    (() => {
      const edge = edges.find((e) => {
        if (e.target === nodeId) {
          const srcNode = nodes.find((n) => n.id === e.source);
          return (
            srcNode?.type === "auth" ||
            e.targetHandle === "auth-in" ||
            e.sourceHandle === "auth-out"
          );
        }
        if (e.source === nodeId) {
          const tgtNode = nodes.find((n) => n.id === e.target);
          return (
            tgtNode?.type === "auth" ||
            e.sourceHandle === "auth-in" ||
            e.targetHandle === "auth-out"
          );
        }
        return false;
      });
      if (!edge) return null;
      const authId = edge.source === nodeId ? edge.target : edge.source;
      return nodes.find((n) => n.id === authId && n.type === "auth") || null;
    })() ||
    nodes.find((n) => n.type === "auth");

  const isAuthConnected = Boolean(connectedAuthNode);
  const authNodeLabel = connectedAuthNode?.data?.label || "Auth Server";
  const isBetterAuth =
    (connectedAuthNode?.data?.framework || DEFAULT_AUTH_FRAMEWORK) ===
    AUTH_FRAMEWORK_BETTER_AUTH;
  const authPlugins = connectedAuthNode?.data?.plugins || [
    "bearer",
    "admin",
    "organization",
    "jwt",
  ];
  const hasOrgPlugin =
    isBetterAuth &&
    connectedAuthNode?.data?.organization?.enabled !== false &&
    (authPlugins.includes("organization") ||
      Boolean(connectedAuthNode?.data?.organization?.enabled));

  const defaultOrgClaim: SessionClaimConfig = {
    key: "orgRole",
    source: "orgRole",
    deliveryMode: "jwt",
    destination: "jwt",
  };

  const authClaims: SessionClaimConfig[] = connectedAuthNode?.data?.session?.claims || [
    ...(hasOrgPlugin ? [defaultOrgClaim] : []),
    { key: "subscriptionStatus", source: "entityColumn", targetValue: "status", deliveryMode: "session", destination: "session" },
    { key: "planId", source: "entityColumn", targetValue: "plan_id", deliveryMode: "jwt", destination: "jwt" },
  ];

  const DEFAULT_CONDITIONS: ConditionNode = {
    kind: "group",
    op: "AND",
    children: [{ kind: "leaf", condition: { type: "auth", op: "signedIn" } }],
  };

  const rule: ProtectionRule = {
    id: `rule-${currentZone.id}`,
    scope: "zone",
    ...currentZone.rule,
    conditions: currentZone.rule?.conditions || DEFAULT_CONDITIONS,
    redirects: currentZone.rule?.redirects || { "no-auth": "/login", default: "/login" },
  };

  const updateZoneRule = (updatedRule: ProtectionRule) => {
    const updatedZone: WebAppZone = { ...currentZone, rule: updatedRule };
    const updatedZones = zones.some((z) => z.id === currentZone.id)
      ? zones.map((z) => (z.id === currentZone.id ? updatedZone : z))
      : [...zones, updatedZone];
    updateNode(nodeId, { data: { ...data, zones: updatedZones } });
  };

  const updateZoneName = (name: string) => {
    const updatedZone: WebAppZone = { ...currentZone, name };
    const updatedZones = zones.map((z) =>
      z.id === currentZone.id ? updatedZone : z,
    );
    updateNode(nodeId, { data: { ...data, zones: updatedZones } });
  };

  const updateZoneParent = (parentId?: string) => {
    const updatedZone: WebAppZone = {
      ...currentZone,
      parentId: parentId || undefined,
    };
    const updatedZones = zones.map((z) =>
      z.id === currentZone.id ? updatedZone : z,
    );
    updateNode(nodeId, { data: { ...data, zones: updatedZones } });
  };

  const ancestorZones: WebAppZone[] = [];
  if (currentZone.parentId) {
    let currParentId: string | undefined = currentZone.parentId;
    const seen = new Set<string>([currentZone.id]);
    while (currParentId && !seen.has(currParentId)) {
      seen.add(currParentId);
      const foundParent = zones.find((z) => z.id === currParentId);
      if (!foundParent) break;
      ancestorZones.unshift(foundParent);
      currParentId = foundParent.parentId;
    }
  }
  const parentZone =
    ancestorZones.length > 0 ? ancestorZones[ancestorZones.length - 1] : undefined;

  const isPublicZone =
    currentZone.accessType === "public" || currentZone.id === "zone-public";
  const allWebPageNodes = nodes.filter((n) => n.type === "webPage");

  // Find connected WebPage pages
  const connectedEdges = edges.filter(
    (e) =>
      (e.target === nodeId && e.targetHandle === currentZone.handleId) ||
      (e.source === nodeId && e.sourceHandle === currentZone.handleId),
  );
  const connectedPages = connectedEdges
    .map((e) =>
      nodes.find((n) => n.id === (e.source === nodeId ? e.target : e.source)),
    )
    .filter((n): n is (typeof nodes)[0] => Boolean(n));

  const handleCreateNewPage = () => {
    const totalWebPages = allWebPageNodes.length;
    const newPageId = `webPage-${Date.now()}`;

    const baseX = node?.position?.x ?? 100;
    const baseY = node?.position?.y ?? 100;

    const pageSuggestions = [
      "Landing Page",
      "Pricing Page",
      "About Page",
      "Docs Page",
      "Contact Page",
    ];

    const allConnectedEdges = edges.filter(
      (e) => e.source === nodeId || e.target === nodeId,
    );
    const existingRoutes = new Set(
      allConnectedEdges
        .map((e) => nodes.find((n) => n.id === (e.source === nodeId ? e.target : e.source)))
        .filter((n): n is BackendNode => Boolean(n && n.type === "webPage"))
        .map((n) => normalizePageRoute(n.data?.label || n.data?.path || "")),
    );

    let suggestedLabel = pageSuggestions.find(
      (sug) => !existingRoutes.has(normalizePageRoute(sug)),
    );
    if (!suggestedLabel) {
      let counter = 1;
      while (existingRoutes.has(normalizePageRoute(isPublicZone ? `Public Page ${counter}` : `Page ${counter}`))) {
        counter++;
      }
      suggestedLabel = isPublicZone ? `Public Page ${counter}` : `Page ${counter}`;
    }

    const newPageNode: BackendNode = {
      id: newPageId,
      type: "webPage",
      fractionalIndex: "a0",
      position: {
        x: baseX + 340,
        y: baseY + connectedPages.length * 150,
      },
      data: {
        label: suggestedLabel,
        description: "Unprotected public page (e.g. landing, pricing, about)",
        sections: [
          {
            id: `sec-${Date.now()}`,
            name: "Main Section",
            renderMode: "server",
            loadStrategy: "eager",
            actions: [
              {
                id: `evt-${Date.now()}`,
                name: "pageLoad",
                event: "pageLoad",
              },
            ],
          },
        ],
        useZoneDefault: true,
      },
    };

    addNode(newPageNode);

    const newEdgeId = `edge-${nodeId}-${currentZone.handleId}-${newPageId}-page-in`;
    addEdge({
      id: newEdgeId,
      source: nodeId,
      sourceHandle: currentZone.handleId,
      target: newPageId,
      targetHandle: "page-in",
      type: "connection",
    });
  };

  const handleTogglePageConnection = (
    pageNodeId: string,
    isConnected: boolean,
  ) => {
    if (isConnected) {
      // Disconnect
      const edgeToRemove = edges.find(
        (e) =>
          (e.source === nodeId &&
            e.sourceHandle === currentZone.handleId &&
            e.target === pageNodeId) ||
          (e.target === nodeId &&
            e.targetHandle === currentZone.handleId &&
            e.source === pageNodeId),
      );
      if (edgeToRemove) {
        deleteEdge(edgeToRemove.id);
      }
    } else {
      // Connect
      const newEdgeId = `edge-${nodeId}-${currentZone.handleId}-${pageNodeId}-page-in`;
      addEdge({
        id: newEdgeId,
        source: nodeId,
        sourceHandle: currentZone.handleId,
        target: pageNodeId,
        targetHandle: "page-in",
        type: "connection",
      });
    }
  };

  const handleUpdateZone = (updatedZone: WebAppZone) => {
    const updatedZones = zones.some((z) => z.id === currentZone.id)
      ? zones.map((z) => (z.id === currentZone.id ? updatedZone : z))
      : [...zones, updatedZone];
    updateNode(nodeId, { data: { ...data, zones: updatedZones } });
  };

  const protectionMode = currentZone.protectionMode ?? "middleware";

  const handleSetProtectionMode = (mode: "middleware" | "server-guard") => {
    handleUpdateZone({ ...currentZone, protectionMode: mode });
  };

  const handleUpdateServerGuard = (guard: ServerGuardConfig) => {
    handleUpdateZone({ ...currentZone, serverGuard: guard });
  };


  // Render Public Section View
  if (isPublicZone) {
    return (
      <PublicZoneView
        currentZone={currentZone}
        webAppNodeId={nodeId}
        connectedPages={connectedPages}
        allWebPageNodes={allWebPageNodes}
        onCreateNewPage={handleCreateNewPage}
        onTogglePageConnection={handleTogglePageConnection}
        onUpdateZone={handleUpdateZone}
      />
    );
  }

  // Flatten leaf conditions for simple editing
  const getLeafConditions = (
    condNode: ConditionNode | undefined,
  ): ConditionPrimitive[] => {
    if (!condNode) return [];
    if (condNode.kind === "leaf") {
      return condNode.condition ? [condNode.condition] : [];
    }
    if (!Array.isArray(condNode.children)) return [];
    return condNode.children.flatMap(getLeafConditions);
  };

  const leaves = getLeafConditions(rule.conditions);

  const getRuleConditionChildren = (): ConditionNode[] => {
    if (!rule.conditions) return [];
    if (rule.conditions.kind === "group") {
      return Array.isArray(rule.conditions.children) ? rule.conditions.children : [];
    }
    return rule.conditions.condition
      ? [{ kind: "leaf", condition: rule.conditions.condition }]
      : [];
  };

  const handleAddCondition = (
    primitiveType: ConditionPrimitive["type"],
    customKey?: string,
  ) => {
    let newPrim: ConditionPrimitive;
    if (primitiveType === "auth") newPrim = { type: "auth", op: "signedIn" };
    else if (primitiveType === "org") newPrim = { type: "org", op: "required" };
    else if (primitiveType === "orgRole")
      newPrim = { type: "orgRole", op: "in", values: ["owner", "admin"] };
    else if (primitiveType === "access")
      newPrim = { type: "access", op: "granted" };
    else if (primitiveType === "subscriptionStatus")
      newPrim = {
        type: "subscriptionStatus",
        op: "statusIn",
        values: ["active", "trialing"],
      };
    else if (primitiveType === "plan")
      newPrim = { type: "plan", op: "in", values: ["pro", "enterprise"] };
    else if (primitiveType === "customClaim" && customKey === "role")
      newPrim = { type: "customClaim", key: "role", op: "in", values: ["admin"] };
    else newPrim = { type: "customClaim", key: customKey || "isVip", op: "truthy" };

    const initialChildren = getRuleConditionChildren();

    const updatedChildren: ConditionNode[] = [
      ...initialChildren,
      { kind: "leaf", condition: newPrim },
    ];

    updateZoneRule({
      ...rule,
      conditions: { kind: "group", op: "AND", children: updatedChildren },
    });
  };

  const handleRemoveCondition = (index: number) => {
    if (rule.conditions?.kind !== "group") return;
    const updatedChildren = (rule.conditions.children || []).filter(
      (_, idx) => idx !== index,
    );
    updateZoneRule({
      ...rule,
      conditions: {
        kind: "group",
        op: "AND",
        children:
          updatedChildren.length > 0
            ? updatedChildren
            : [{ kind: "leaf", condition: { type: "auth", op: "signedIn" } }],
      },
    });
  };

  const handleUpdateCondition = (index: number, updatedCondition: ConditionPrimitive) => {
    const initialChildren = getRuleConditionChildren();

    const updatedChildren: ConditionNode[] = initialChildren.map((child, idx): ConditionNode => {
      if (idx === index) {
        return { kind: "leaf", condition: updatedCondition };
      }
      return child;
    });

    updateZoneRule({
      ...rule,
      conditions: { kind: "group", op: "AND", children: updatedChildren },
    });
  };

  // Redirect Map CRUD handlers
  const DEFAULT_REDIRECT_MAP: Record<string, string> = {
    "no-auth": "/login",
    "no-org": "/select-org",
    "wrong-role": "/unauthorized",
    "no-access": "/pricing",
    "wrong-plan": "/pricing",
    default: "/login",
  };

  const redirectsMap: Record<string, string> = {
    ...DEFAULT_REDIRECT_MAP,
    ...(rule.redirects || {}),
  };

  const redirectEntries = Object.entries(redirectsMap);

  const handleSelectPresetOrCustomRedirect = (selectedVal: string) => {
    let keyToAdd = selectedVal;
    let defaultPath = "/login";

    if (selectedVal === "custom_key") {
      keyToAdd = `custom_trigger_${Date.now().toString().slice(-4)}`;
      defaultPath = "/login";
    } else {
      const presetOpt = PRESET_TRIGGER_OPTIONS.find(
        (p) => p.value === selectedVal,
      );
      if (presetOpt) defaultPath = presetOpt.defaultRoute;
    }

    const updatedRedirects = {
      default: redirectsMap.default || "/login",
      ...redirectsMap,
      [keyToAdd]: defaultPath,
    };
    updateZoneRule({ ...rule, redirects: updatedRedirects });
  };

  const handleDeleteRedirect = (keyToDelete: string) => {
    const { [keyToDelete]: _removed, ...remaining } = redirectsMap;
    const updatedRedirects = {
      default: remaining.default || "/login",
      ...remaining,
    };
    updateZoneRule({ ...rule, redirects: updatedRedirects });
  };

  const handleUpdateRedirectKey = (oldKey: string, newKey: string) => {
    const cleanNewKey = newKey.trim();
    if (!cleanNewKey || oldKey === cleanNewKey) return;

    const updatedEntries = Object.entries(redirectsMap).map(([k, v]) => [
      k === oldKey ? cleanNewKey : k,
      v,
    ]);

    const updatedRedirects = {
      default: redirectsMap.default || "/login",
      ...Object.fromEntries(updatedEntries),
    };
    updateZoneRule({ ...rule, redirects: updatedRedirects });
  };

  const handleUpdateRedirectRoute = (key: string, route: string) => {
    const updatedRedirects = {
      default: redirectsMap.default || "/login",
      ...redirectsMap,
      [key]: route,
    };
    updateZoneRule({ ...rule, redirects: updatedRedirects });
  };

  return (
    <div className="flex flex-col gap-6 mt-6 pb-12">
      <ProtectedZoneHeader
        currentZone={currentZone}
        allZones={zones}
        onUpdateZoneName={updateZoneName}
        onUpdateZoneParent={updateZoneParent}
        onDeleteZone={() => handleDeleteZone(currentZone.id)}
      />

      {/* Tabs: Security & Rules vs UX */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="w-full grid grid-cols-2 p-1 bg-muted/50 rounded-lg">
          <TabsTrigger
            value="security"
            className="text-xs flex items-center justify-center gap-1.5 data-[state=active]:bg-background cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5 text-indigo-400" />
            <span>Security & Rules</span>
          </TabsTrigger>
          <TabsTrigger
            value="ux"
            className="text-xs flex items-center justify-center gap-1.5 data-[state=active]:bg-background cursor-pointer"
          >
            <LayoutTemplate className="w-3.5 h-3.5 text-indigo-400" />
            <span>UX</span>
            {currentZone.hasLayout && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 ml-0.5" />
            )}
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Security & Rules */}
        <TabsContent value="security" className="flex flex-col gap-6 mt-4 outline-none">
          {/* Protection Mode Toggle */}
          <div className="flex items-center gap-2 p-3 rounded-xl border border-border/50 bg-card/40">
            <span className="text-xs font-medium text-muted-foreground shrink-0">Protection mode:</span>
            <div className="flex gap-1.5 flex-1">
              <button
                type="button"
                onClick={() => handleSetProtectionMode("middleware")}
                className={`flex-1 text-[11px] font-medium py-1.5 px-2 rounded-md border transition-all cursor-pointer ${
                  protectionMode === "middleware"
                    ? "bg-indigo-500/15 border-indigo-500/40 text-indigo-400"
                    : "bg-muted/30 border-border/40 text-muted-foreground hover:border-border"
                }`}
              >
                ⚡ Middleware (JWT)
              </button>
              <button
                type="button"
                onClick={() => handleSetProtectionMode("server-guard")}
                className={`flex-1 text-[11px] font-medium py-1.5 px-2 rounded-md border transition-all cursor-pointer ${
                  protectionMode === "server-guard"
                    ? "bg-amber-500/15 border-amber-500/40 text-amber-400"
                    : "bg-muted/30 border-border/40 text-muted-foreground hover:border-border"
                }`}
              >
                🛡 Server Guard (DB)
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-6">
            {protectionMode === "middleware" && (
              <>
                <AccessConditionsSection
                  isOpen={openSections.conditions ?? true}
                  onToggle={() => toggleSection("conditions")}
                  leaves={leaves}
                  connectedPages={connectedPages}
                  parentZone={parentZone}
                  authClaims={authClaims}
                  authNodeLabel={authNodeLabel}
                  authNode={connectedAuthNode}
                  isAuthConnected={isAuthConnected}
                  allNodes={nodes}
                  onAddCondition={handleAddCondition}
                  onRemoveCondition={handleRemoveCondition}
                  onUpdateCondition={handleUpdateCondition}
                />

                <RedirectMapSection
                  isOpen={openSections.redirects ?? true}
                  onToggle={() => toggleSection("redirects")}
                  redirectEntries={redirectEntries}
                  onSelectPresetOrCustomRedirect={handleSelectPresetOrCustomRedirect}
                  onDeleteRedirect={handleDeleteRedirect}
                  onUpdateRedirectKey={handleUpdateRedirectKey}
                  onUpdateRedirectRoute={handleUpdateRedirectRoute}
                />

                <CustomLogicSection
                  isOpen={openSections.custom ?? true}
                  onToggle={() => toggleSection("custom")}
                  rule={rule}
                  onUpdateCustomPrompt={(prompt) =>
                    updateZoneRule({
                      ...rule,
                      customLogic: { mode: "naturalLanguage", prompt },
                    })
                  }
                />

                <MiddlewareCodePreviewSection
                  isOpen={openSections.preview ?? true}
                  onToggle={() => toggleSection("preview")}
                  currentZone={currentZone}
                  rule={rule}
                  leaves={leaves}
                  inheritedRules={ancestorZones.map((anc) => ({
                    zoneName: anc.name,
                    leaves: getLeafConditions(anc.rule?.conditions),
                    redirects: anc.rule?.redirects,
                  }))}
                />
              </>
            )}

            {protectionMode === "server-guard" && (
              <>
                <ServerGuardSection
                  isOpen={openSections.serverGuard ?? true}
                  onToggle={() => toggleSection("serverGuard")}
                  guard={currentZone.serverGuard}
                  allNodes={nodes}
                  onUpdateGuard={handleUpdateServerGuard}
                />

                <ServerGuardCodePreview
                  isOpen={openSections.serverGuardPreview ?? true}
                  onToggle={() => toggleSection("serverGuardPreview")}
                  guard={currentZone.serverGuard}
                  zoneName={currentZone.name}
                  appSlug={node?.data?.appSlug}
                />
              </>
            )}
          </div>
        </TabsContent>

        {/* Tab 2: UX */}
        <TabsContent value="ux" className="flex flex-col gap-6 mt-4 outline-none">
          <ZoneLayoutSection
            isOpen={openSections.layout ?? true}
            onToggle={() => toggleSection("layout")}
            currentZone={currentZone}
            webAppNodeId={nodeId}
            onUpdateZone={handleUpdateZone}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
};

