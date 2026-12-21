import React, { useState } from "react";
import { Handle, Position } from "@xyflow/react";
import {
  AlertCircle,
  Anchor,
  Database,
  Settings,
  Plus,
  Trash2,
  Check,
  X,
  Search,
  Zap,
} from "lucide-react";
import {
  BackendNode,
  PageStateObject,
  GlobalStoreField,
  PageSection,
  UIEventItem,
} from "@/types/canvas";
import type { HookItem, HookScope, WebAppZone } from "@workspace/canvas/types";
import { cn } from "@workspace/ui/lib/utils";
import {
  CANVAS_ROW_HANDLE_CLASS,
  CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
  CANVAS_HANDLE_CONNECTED_CLASS,
} from "@workspace/canvas/constants";
import {
  type SectionTypeMismatch,
  getHookCatalogEntry,
  getHookOutHandle,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@workspace/ui/components/dialog";
import { Input } from "@workspace/ui/components/input";
import { Button } from "@workspace/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { LocalInput } from "../../../common";

interface SectionStateObjectsListProps {
  nodeId: string;
  section: PageSection;
  sections: PageSection[];
  updateSections: (sections: PageSection[]) => void;
  typeMismatches?: SectionTypeMismatch[];
}

const FIELD_TYPES = ["string", "number", "boolean", "array", "object"];

const LOCAL_SECTION_HOOK_PREFIX = "local:section:";

type HookSourceScope = HookScope | "section";

interface HookSourceEntry {
  id: string;
  label: string;
  hookName: string;
  scope: HookSourceScope;
  scopeLabel: string;
  items: HookItem[];
  node?: BackendNode;
}

function isLocalSectionHookId(hookNodeId?: string): boolean {
  return Boolean(hookNodeId?.startsWith(LOCAL_SECTION_HOOK_PREFIX));
}

function getHookNodeScope(node: BackendNode): HookScope {
  if (node.data?.scope === "app") return "app";
  return "zone";
}

function getHookScopeBadgeClass(scope?: string): string {
  if (scope === "app") {
    return "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400";
  }
  if (scope === "section") {
    return "border-violet-500/40 bg-violet-500/10 text-violet-600 dark:text-violet-400";
  }
  return "border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-400";
}

function getHookScopeDotClass(scope?: string): string {
  if (scope === "app") return "bg-amber-500";
  if (scope === "section") return "bg-violet-500";
  return "bg-sky-500";
}

function getHookScopeLabel(node: BackendNode, allNodes: BackendNode[]): string {
  const scope = getHookNodeScope(node);
  if (scope === "app") return "APP";
  const webApp = allNodes.find((n) => n.id === node.data?.targetWebAppId && n.type === "webApp");
  const zones: WebAppZone[] = webApp?.data?.zones ?? [];
  const zone = zones.find((z) => z.id === node.data?.zoneId);
  return zone ? `ZONE: ${zone.name.toUpperCase()}` : "ZONE";
}

function isHookStateObject(st: PageStateObject): boolean {
  return st.sourceType === "hook" || Boolean(st.hookNodeId && st.hookId);
}

export const SectionStateObjectsList: React.FC<SectionStateObjectsListProps> = ({
  nodeId,
  section,
  sections,
  updateSections,
  typeMismatches = [],
}) => {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const edges = useBackendCanvasStore((s) => s.edges);
  const addEdge = useBackendCanvasStore((s) => s.addEdge);
  const deleteEdge = useBackendCanvasStore((s) => s.deleteEdge);
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);

  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [sourceTab, setSourceTab] = useState<"store" | "hook">("hook");
  const [selectedStoreId, setSelectedStoreId] = useState<string>("");
  const [selectedHookNodeId, setSelectedHookNodeId] = useState<string>("");
  const [hookScopeFilter, setHookScopeFilter] = useState<"all" | HookSourceScope>("all");
  const [fieldSearch, setFieldSearch] = useState<string>("");

  // Local state for picker dialog to guarantee 0ms instant UI checkbox toggle
  const [localPickerStates, setLocalPickerStates] = useState<PageStateObject[] | null>(null);
  const commitTimeoutRef = React.useRef<NodeJS.Timeout | null>(null);
  const latestLocalStatesRef = React.useRef<PageStateObject[] | null>(null);
  latestLocalStatesRef.current = localPickerStates;

  // Inline edit state
  const [editingStateId, setEditingStateId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editType, setEditType] = useState("string");
  const [editDefault, setEditDefault] = useState("");

  const configuredStates: PageStateObject[] = localPickerStates ?? (section.stateObjects || []);

  // Auto-sync edges for configured state objects (ensures edges are drawn between state store fields / hook nodes and rendered section state)
  const committedStatesRef = section.stateObjects;
  React.useEffect(() => {
    if (!committedStatesRef || committedStatesRef.length === 0) return;
    const { nodes: currentNodes, edges: currentEdges } = useBackendCanvasStore.getState();

    committedStatesRef.forEach((st) => {
      if (isHookStateObject(st)) {
        if (isLocalSectionHookId(st.hookNodeId)) return;
        const hookNode = currentNodes.find((n) => n.id === st.hookNodeId && n.type === "hook");
        if (!hookNode) return;
        const reactHooks: HookItem[] = Array.isArray(hookNode.data?.reactHooks)
          ? hookNode.data.reactHooks
          : [];
        const hookItem = reactHooks.find((h) => h.id === st.hookId || h.name === st.name);
        if (!hookItem) return;

        const expectedSourceHandle = getHookOutHandle(hookItem.id);
        const expectedTargetHandle = `section-state-in-${section.id}-${st.id}`;
        const edgeId = `edge-hook-state-${hookNode.id}-${hookItem.id}-${nodeId}-${section.id}-${st.id}`;

        const edgeExists = currentEdges.some(
          (e) =>
            e.id === edgeId ||
            (e.source === hookNode.id &&
              e.target === nodeId &&
              e.sourceHandle === expectedSourceHandle &&
              e.targetHandle === expectedTargetHandle),
        );

        if (!edgeExists) {
          addEdge({
            id: edgeId,
            source: hookNode.id,
            target: nodeId,
            sourceHandle: expectedSourceHandle,
            targetHandle: expectedTargetHandle,
            type: "connection",
            data: {
              isHookSubscription: true,
              hookScope: getHookNodeScope(hookNode),
              hookName: hookNode.data?.label || st.hookName || "Hooks",
              fieldName: st.name,
            },
          });
        }
        return;
      }

      let storeNode = currentNodes.find((n) => n.id === st.storeId && n.type === "state_store");
      if (!storeNode && st.storeName) {
        storeNode = currentNodes.find(
          (n) => n.type === "state_store" && (n.data?.label === st.storeName || n.data?.storeName === st.storeName),
        );
      }
      if (!storeNode) return;

      const fields: GlobalStoreField[] = storeNode.data?.fields || [];
      const field = fields.find((f) => f.id === st.fieldId || f.name === st.name);
      if (!field) return;

      const expectedSourceHandle = `store-field-out-${field.id}`;
      const expectedTargetHandle = `section-state-in-${section.id}-${st.id}`;
      const edgeId = `edge-state-${storeNode.id}-${field.id}-${nodeId}-${section.id}-${st.id}`;

      const edgeExists = currentEdges.some(
        (e) =>
          e.id === edgeId ||
          (e.source === storeNode!.id &&
            e.target === nodeId &&
            e.sourceHandle === expectedSourceHandle &&
            e.targetHandle === expectedTargetHandle),
      );

      if (!edgeExists) {
        addEdge({
          id: edgeId,
          source: storeNode.id,
          target: nodeId,
          sourceHandle: expectedSourceHandle,
          targetHandle: expectedTargetHandle,
          type: "connection",
          data: {
            isStateSubscription: true,
            storeName: storeNode.data?.label || storeNode.data?.storeName || st.storeName,
            fieldName: st.name,
          },
        });
      }
    });
  }, [committedStatesRef, section.id, nodeId, addEdge]);

  // Auto-sync type reference edges between TypesNode and section state objects
  React.useEffect(() => {
    if (!committedStatesRef || committedStatesRef.length === 0) return;
    const { nodes: currentNodes, edges: currentEdges } = useBackendCanvasStore.getState();

    committedStatesRef.forEach((st) => {
      if (!st.type) return;
      const baseTypeName = st.type.replace(/\[\]$/, "").trim();
      if (!baseTypeName || ["string", "number", "boolean", "array", "object", "any"].includes(baseTypeName.toLowerCase())) {
        return;
      }

      const typesNode = currentNodes.find(
        (n) => n.type === "types" && (n.data?.types || []).some((t: any) => t.name === baseTypeName),
      );
      if (!typesNode) return;

      const typeItem = (typesNode.data?.types || []).find((t: any) => t.name === baseTypeName);
      if (!typeItem) return;

      const expectedSourceHandle = `type-out-${typeItem.id}`;
      const expectedTargetHandle = `section-state-in-${section.id}-${st.id}`;
      const edgeId = `edge-type-${typesNode.id}-${typeItem.id}-${nodeId}-${section.id}-${st.id}`;

      const edgeExists = currentEdges.some(
        (e) =>
          e.id === edgeId ||
          (e.source === typesNode.id &&
            e.target === nodeId &&
            e.sourceHandle === expectedSourceHandle &&
            e.targetHandle === expectedTargetHandle),
      );

      if (!edgeExists) {
        addEdge({
          id: edgeId,
          source: typesNode.id,
          target: nodeId,
          sourceHandle: expectedSourceHandle,
          targetHandle: expectedTargetHandle,
          type: "type-reference",
          data: {
            isTypeReference: true,
            baseTypeName: typeItem.name,
          },
        });
      }
    });
  }, [committedStatesRef, section.id, nodeId, addEdge]);

  // 1. Discover all StateStore nodes for this WebPage
  const connectedStoreIds = new Set<string>();

  // Direct edges between this page and a state_store node
  edges.forEach((e) => {
    const isSource = e.source === nodeId;
    const isTarget = e.target === nodeId;
    if (!isSource && !isTarget) return;

    const otherId = isSource ? e.target : e.source;
    const otherNode = nodes.find((n) => n.id === otherId);
    if (otherNode?.type === "state_store") {
      connectedStoreIds.add(otherNode.id);
    }
  });

  // Stores with targetPageId pointing directly to this page
  nodes.forEach((n) => {
    if (n.type === "state_store" && n.data?.targetPageId === nodeId) {
      connectedStoreIds.add(n.id);
    }
  });

  // Action store bindings defined in page sections
  sections.forEach((s) => {
    (s.actions || []).forEach((a) => {
      if (a.storeActionBinding?.storeNodeId) {
        connectedStoreIds.add(a.storeActionBinding.storeNodeId);
      }
    });
  });

  const allStateStoreNodes = nodes.filter((n) => n.type === "state_store");

  const associatedStores = [...allStateStoreNodes].sort((a, b) => {
    const aCount = configuredStates.filter(
      (s) => s.storeId === a.id || s.storeName === (a.data?.label || a.data?.storeName),
    ).length;
    const bCount = configuredStates.filter(
      (s) => s.storeId === b.id || s.storeName === (b.data?.label || b.data?.storeName),
    ).length;
    if (aCount !== bCount) return bCount - aCount;
    const aConn = connectedStoreIds.has(a.id) ? 1 : 0;
    const bConn = connectedStoreIds.has(b.id) ? 1 : 0;
    if (aConn !== bConn) return bConn - aConn;
    const aName = a.data?.label || a.data?.storeName || "";
    const bName = b.data?.label || b.data?.storeName || "";
    return aName.localeCompare(bName);
  });

  const activeStoreId = selectedStoreId || associatedStores[0]?.id || "";
  const currentStore = associatedStores.find((s) => s.id === activeStoreId) || associatedStores[0];

  // 2. Discover all Hook nodes (app / zone / page scopes)
  const incomingWebAppEdge = edges.find((e) => {
    const isSource = e.source === nodeId;
    const isTarget = e.target === nodeId;
    if (!isSource && !isTarget) return false;
    const otherId = isSource ? e.target : e.source;
    const otherNode = nodes.find((n) => n.id === otherId);
    return otherNode?.type === "webApp";
  });
  const connectedWebAppId = incomingWebAppEdge
    ? incomingWebAppEdge.source === nodeId
      ? incomingWebAppEdge.target
      : incomingWebAppEdge.source
    : null;
  const connectedWebAppNode = connectedWebAppId
    ? nodes.find((n) => n.id === connectedWebAppId && n.type === "webApp")
    : null;
  const connectedZoneHandle =
    connectedWebAppNode && incomingWebAppEdge
      ? incomingWebAppEdge.source === connectedWebAppNode.id
        ? incomingWebAppEdge.sourceHandle
        : incomingWebAppEdge.targetHandle
      : null;
  const currentPageNode = nodes.find((n) => n.id === nodeId);
  const connectedZoneId =
    connectedWebAppNode?.data?.zones?.find((z: WebAppZone) => z.handleId === connectedZoneHandle)
      ?.id ??
    (connectedZoneHandle === "public-in"
      ? "zone-public"
      : connectedZoneHandle === "private-in"
        ? "zone-private"
        : currentPageNode?.data?.zoneId ?? null);

  // Enforce strict scope accessibility so a page can only consume:
  // - its own zone's hooks (matching webApp + zoneId)
  // - its own app's hooks (matching webApp)
  const isHookNodeAccessibleForPage = (n: BackendNode): boolean => {
    const scope = getHookNodeScope(n);
    const matchesWebApp =
      !n.data?.targetWebAppId ||
      !connectedWebAppId ||
      n.data.targetWebAppId === connectedWebAppId;
    if (scope === "app") {
      return matchesWebApp;
    }
    // zone scope
    if (!matchesWebApp) return false;
    if (!n.data?.zoneId) return false;
    return Boolean(connectedZoneId && n.data.zoneId === connectedZoneId);
  };

  const sectionLocalHooks: HookItem[] = Array.isArray(section.localHooks)
    ? section.localHooks
    : [];

  const allHookNodes = nodes.filter(
    (n) => n.type === "hook" && isHookNodeAccessibleForPage(n),
  );

  const allHookSources: HookSourceEntry[] = [];
  if (sectionLocalHooks.length > 0) {
    const secName = section.name || "Section";
    allHookSources.push({
      id: `${LOCAL_SECTION_HOOK_PREFIX}${section.id}`,
      label: `${secName} Hooks`,
      hookName: secName,
      scope: "section",
      scopeLabel: "SECTION",
      items: sectionLocalHooks,
    });
  }
  allHookNodes.forEach((hn) => {
    const scope = getHookNodeScope(hn);
    const label = hn.data?.label || (scope === "app" ? "App Hooks" : "Zone Hooks");
    allHookSources.push({
      id: hn.id,
      label,
      hookName: label,
      scope,
      scopeLabel: getHookScopeLabel(hn, nodes),
      items: Array.isArray(hn.data?.reactHooks) ? hn.data.reactHooks : [],
      node: hn,
    });
  });

  const sortedHookSources = [...allHookSources].sort((a, b) => {
    const aSel = configuredStates.filter((s) => s.hookNodeId === a.id).length;
    const bSel = configuredStates.filter((s) => s.hookNodeId === b.id).length;
    if (aSel !== bSel) return bSel - aSel;

    const getPriority = (src: HookSourceEntry) =>
      src.scope === "section" ? 3 : src.scope === "zone" ? 2 : 1;

    const aPri = getPriority(a);
    const bPri = getPriority(b);
    if (aPri !== bPri) return bPri - aPri;

    return a.label.localeCompare(b.label);
  });

  const effectiveHookScopeFilter: "all" | HookSourceScope =
    hookScopeFilter === "section" && sectionLocalHooks.length === 0
      ? "all"
      : hookScopeFilter;

  const scopeFilteredHookSources =
    effectiveHookScopeFilter === "all"
      ? sortedHookSources
      : sortedHookSources.filter((src) => src.scope === effectiveHookScopeFilter);

  const activeHookSourceId = scopeFilteredHookSources.some(
    (src) => src.id === selectedHookNodeId,
  )
    ? selectedHookNodeId
    : scopeFilteredHookSources[0]?.id || "";
  const currentHookSource =
    scopeFilteredHookSources.find((src) => src.id === activeHookSourceId) ||
    scopeFilteredHookSources[0];

  const commitStates = React.useCallback(
    (nextStates: PageStateObject[]) => {
      // 1. Synchronize edges for removed state objects
      const currentConfigured = section.stateObjects || [];
      const nextIds = new Set(nextStates.map((s) => s.id));
      const removedStates = currentConfigured.filter((s) => !nextIds.has(s.id));

      removedStates.forEach((st) => {
        const targetHandle = `section-state-in-${section.id}-${st.id}`;
        edges
          .filter((e) => e.target === nodeId && e.targetHandle === targetHandle)
          .forEach((e) => deleteEdge(e.id));
      });

      // 2. Add edges for newly added state objects
      const currentIds = new Set(currentConfigured.map((s) => s.id));
      const addedStates = nextStates.filter((s) => !currentIds.has(s.id));
      addedStates.forEach((newObj) => {
        if (
          isHookStateObject(newObj) &&
          newObj.hookNodeId &&
          newObj.hookId &&
          !isLocalSectionHookId(newObj.hookNodeId)
        ) {
          addEdge({
            id: `edge-hook-state-${newObj.hookNodeId}-${newObj.hookId}-${nodeId}-${section.id}-${newObj.id}`,
            source: newObj.hookNodeId,
            target: nodeId,
            sourceHandle: getHookOutHandle(newObj.hookId),
            targetHandle: `section-state-in-${section.id}-${newObj.id}`,
            type: "connection",
            data: {
              isHookSubscription: true,
              hookScope: newObj.hookScope === "app" ? "app" : "zone",
              hookName: newObj.hookName || "Hooks",
              fieldName: newObj.name,
            },
          });
        } else if (newObj.storeId && newObj.fieldId) {
          addEdge({
            id: `edge-state-${newObj.storeId}-${newObj.fieldId}-${nodeId}-${section.id}-${newObj.id}`,
            source: newObj.storeId,
            target: nodeId,
            sourceHandle: `store-field-out-${newObj.fieldId}`,
            targetHandle: `section-state-in-${section.id}-${newObj.id}`,
            type: "connection",
            data: {
              isStateSubscription: true,
              storeName: newObj.storeName || "Store",
              fieldName: newObj.name,
            },
          });
        }
      });

      // 3. Update section states in canvas
      const updated = sections.map((s) =>
        s.id === section.id ? { ...s, stateObjects: nextStates } : s,
      );
      updateSections(updated);
    },
    [section.id, section.stateObjects, sections, updateSections, edges, nodeId, deleteEdge, addEdge],
  );

  const scheduleCommit = (nextStates: PageStateObject[]) => {
    if (commitTimeoutRef.current) {
      clearTimeout(commitTimeoutRef.current);
    }
    commitTimeoutRef.current = setTimeout(() => {
      commitStates(nextStates);
      commitTimeoutRef.current = null;
    }, 250);
  };

  const flushCommit = React.useCallback(() => {
    if (commitTimeoutRef.current) {
      clearTimeout(commitTimeoutRef.current);
      commitTimeoutRef.current = null;
    }
    if (latestLocalStatesRef.current !== null) {
      commitStates(latestLocalStatesRef.current);
    }
  }, [commitStates]);

  React.useEffect(() => {
    return () => {
      if (commitTimeoutRef.current) {
        clearTimeout(commitTimeoutRef.current);
      }
    };
  }, []);

  const handleOpenPicker = () => {
    const initial = section.stateObjects || [];
    latestLocalStatesRef.current = initial;
    setLocalPickerStates(initial);
    setIsPickerOpen(true);
  };

  const handleDialogChange = (open: boolean) => {
    if (!open) {
      flushCommit();
      latestLocalStatesRef.current = null;
      setLocalPickerStates(null);
    } else {
      const initial = section.stateObjects || [];
      latestLocalStatesRef.current = initial;
      setLocalPickerStates(initial);
    }
    setIsPickerOpen(open);
  };

  const updateSectionStates = (nextStates: PageStateObject[]) => {
    const updated = sections.map((s) =>
      s.id === section.id ? { ...s, stateObjects: nextStates } : s,
    );
    updateSections(updated);
  };

  // Toggle a field from the selected store - instantaneous 0ms UI update
  const handleToggleStoreField = (store: BackendNode, field: GlobalStoreField) => {
    const storeName = store.data?.label || store.data?.storeName || "Store";
    const current = latestLocalStatesRef.current ?? (section.stateObjects || []);
    const isAlreadySelected = current.some(
      (s) =>
        !isHookStateObject(s) &&
        ((Boolean(field.id) && s.fieldId === field.id) ||
          (s.storeId === store.id && s.name === field.name)),
    );

    let nextStates: PageStateObject[];
    if (isAlreadySelected) {
      nextStates = current.filter(
        (s) =>
          isHookStateObject(s) ||
          !(
            (Boolean(field.id) && s.fieldId === field.id) ||
            (s.storeId === store.id && s.name === field.name)
          ),
      );
    } else {
      const comp = field.suggestedComponent || (field.type === "boolean" ? "switch" : (field.type === "string" || field.type === "number") ? "input" : "badge");
      const newObj: PageStateObject = {
        id: `state-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        name: field.name,
        type: field.type,
        defaultValue: field.defaultValue,
        sourceType: "store",
        storeId: store.id,
        storeName,
        fieldId: field.id,
        renderConfig: {
          enabled: true,
          component: comp,
          propMappings: comp === "input" ? {
            inputType: field.type === "number" ? "number" : "text",
            placeholder: `Enter ${field.name}...`,
            readOnly: false,
            onChangeMode: "two_way",
            debounceUpdate: true,
            debounceMs: 300,
            commitOnEnter: true,
            commitOnBlur: true,
          } : undefined,
        },
      };
      nextStates = [...current, newObj];
    }

    latestLocalStatesRef.current = nextStates;
    setLocalPickerStates(nextStates);
    scheduleCommit(nextStates);
  };

  // Select all visible fields of current store - instantaneous 0ms UI update
  const handleSelectAllVisible = (store: BackendNode, fields: GlobalStoreField[]) => {
    const storeName = store.data?.label || store.data?.storeName || "Store";
    const current = latestLocalStatesRef.current ?? (section.stateObjects || []);
    const existingFieldIds = new Set(
      current
        .filter((s) => !isHookStateObject(s) && Boolean(s.fieldId))
        .map((s) => s.fieldId as string),
    );
    const existingStoreNames = new Set(
      current
        .filter((s) => !isHookStateObject(s) && s.storeId === store.id)
        .map((s) => s.name),
    );

    const toAdd: PageStateObject[] = fields
      .filter((f) => !(f.id && existingFieldIds.has(f.id)) && !existingStoreNames.has(f.name))
      .map((f) => {
        const comp = f.suggestedComponent || (f.type === "boolean" ? "switch" : (f.type === "string" || f.type === "number") ? "input" : "badge");
        return {
          id: `state-${Date.now()}-${Math.random().toString(36).substr(2, 4)}-${f.id}`,
          name: f.name,
          type: f.type,
          defaultValue: f.defaultValue,
          sourceType: "store",
          storeId: store.id,
          storeName,
          fieldId: f.id,
          renderConfig: {
            enabled: true,
            component: comp,
            propMappings: comp === "input" ? {
              inputType: f.type === "number" ? "number" : "text",
              placeholder: `Enter ${f.name}...`,
              readOnly: false,
              onChangeMode: "two_way",
              debounceUpdate: true,
              debounceMs: 300,
              commitOnEnter: true,
              commitOnBlur: true,
            } : undefined,
          },
        };
      });

    if (toAdd.length === 0) return;
    const nextStates = [...current, ...toAdd];
    latestLocalStatesRef.current = nextStates;
    setLocalPickerStates(nextStates);
    scheduleCommit(nextStates);
  };

  // Deselect all fields of current store - instantaneous 0ms UI update
  const handleDeselectAllCurrentStore = (store: BackendNode) => {
    const current = latestLocalStatesRef.current ?? (section.stateObjects || []);
    const nextStates = current.filter((s) => isHookStateObject(s) || s.storeId !== store.id);
    latestLocalStatesRef.current = nextStates;
    setLocalPickerStates(nextStates);
    scheduleCommit(nextStates);
  };

  // Toggle a hook item from the selected hook source (section-local or shared HookNode) - instantaneous 0ms UI update
  const handleToggleHookItem = (hookSource: HookSourceEntry, hook: HookItem) => {
    const current = latestLocalStatesRef.current ?? (section.stateObjects || []);
    const isAlreadySelected = current.some(
      (s) => s.hookId === hook.id && s.hookNodeId === hookSource.id,
    );

    let nextStates: PageStateObject[];
    if (isAlreadySelected) {
      nextStates = current.filter(
        (s) => !(s.hookId === hook.id && s.hookNodeId === hookSource.id),
      );
    } else {
      const valType = hook.valueType || "string";
      const comp =
        valType === "boolean"
          ? "switch"
          : valType === "string" || valType === "number"
            ? "input"
            : "badge";
      const newObj: PageStateObject = {
        id: `state-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        name: hook.name,
        type: valType,
        defaultValue: hook.initialValue,
        sourceType: "hook",
        hookNodeId: hookSource.id,
        hookId: hook.id,
        hookName: hookSource.hookName,
        hookScope: hookSource.scope,
        hookType: hook.hookType,
        renderConfig: {
          enabled: true,
          component: comp,
        },
      };
      nextStates = [...current, newObj];
    }

    latestLocalStatesRef.current = nextStates;
    setLocalPickerStates(nextStates);
    scheduleCommit(nextStates);
  };

  const handleSelectAllVisibleHooks = (hookSource: HookSourceEntry, items: HookItem[]) => {
    const current = latestLocalStatesRef.current ?? (section.stateObjects || []);
    const existingKeys = new Set(
      current
        .filter((s) => s.hookNodeId === hookSource.id && s.hookId)
        .map((s) => s.hookId as string),
    );

    const toAdd: PageStateObject[] = items
      .filter((h) => !existingKeys.has(h.id))
      .map((hook) => {
        const valType = hook.valueType || "string";
        const comp =
          valType === "boolean"
            ? "switch"
            : valType === "string" || valType === "number"
              ? "input"
              : "badge";
        return {
          id: `state-${Date.now()}-${Math.random().toString(36).substr(2, 4)}-${hook.id}`,
          name: hook.name,
          type: valType,
          defaultValue: hook.initialValue,
          sourceType: "hook",
          hookNodeId: hookSource.id,
          hookId: hook.id,
          hookName: hookSource.hookName,
          hookScope: hookSource.scope,
          hookType: hook.hookType,
          renderConfig: {
            enabled: true,
            component: comp,
          },
        };
      });

    if (toAdd.length === 0) return;
    const nextStates = [...current, ...toAdd];
    latestLocalStatesRef.current = nextStates;
    setLocalPickerStates(nextStates);
    scheduleCommit(nextStates);
  };

  const handleDeselectAllCurrentHookSource = (hookSource: HookSourceEntry) => {
    const current = latestLocalStatesRef.current ?? (section.stateObjects || []);
    const nextStates = current.filter((s) => s.hookNodeId !== hookSource.id);
    latestLocalStatesRef.current = nextStates;
    setLocalPickerStates(nextStates);
    scheduleCommit(nextStates);
  };

  // Delete a state object
  const handleDeleteState = (stateId: string) => {
    const nextStates = configuredStates.filter((s) => s.id !== stateId);
    const nextActions = (section.actions || []).filter(
      (a) => !(a.scope === "item" && a.itemSourceStateId === stateId),
    );
    const updated = sections.map((s) =>
      s.id === section.id
        ? { ...s, stateObjects: nextStates, actions: nextActions }
        : s,
    );
    updateSections(updated);
    const targetHandle = `section-state-in-${section.id}-${stateId}`;
    edges
      .filter((e) => e.target === nodeId && e.targetHandle === targetHandle)
      .forEach((e) => deleteEdge(e.id));
  };

  // Handle adding an item-level event action for array states
  const handleAddItemEvent = (stateId: string, stateName: string) => {
    const newEventId = `item-evt-${Date.now()}`;
    const newEvent: UIEventItem = {
      id: newEventId,
      name: `${stateName}ItemClick`,
      event: "click",
      scope: "item",
      itemSourceStateId: stateId,
      itemContextFields: ["id"],
    };
    const updated = sections.map((s) =>
      s.id === section.id ? { ...s, actions: [...(s.actions || []), newEvent] } : s,
    );
    updateSections(updated);
    setActiveConfigItem({
      type: "pageEvent",
      id: newEventId,
      nodeId,
      sectionId: section.id,
    });
  };

  const handleDeleteItemEvent = (eventId: string) => {
    const updated = sections.map((s) =>
      s.id === section.id
        ? {
            ...s,
            actions: (s.actions || []).filter((a) => a.id !== eventId),
          }
        : s,
    );
    updateSections(updated);
    const targetHandle = `event-in-${eventId}`;
    const sourceHandle = `events-${eventId}`;
    edges
      .filter(
        (e) =>
          (e.target === nodeId && e.targetHandle === targetHandle) ||
          (e.source === nodeId && e.sourceHandle === sourceHandle),
      )
      .forEach((e) => deleteEdge(e.id));
  };

  // Start inline edit
  const handleStartEdit = (st: PageStateObject) => {
    setEditingStateId(st.id);
    setEditName(st.name);
    setEditType(st.type);
    setEditDefault(
      typeof st.defaultValue === "object"
        ? JSON.stringify(st.defaultValue)
        : String(st.defaultValue ?? ""),
    );
  };

  // Save inline edit
  const handleSaveEdit = (stateId: string) => {
    const trimmed = editName.trim().replace(/[^a-zA-Z0-9_$]/g, "");
    if (!trimmed) {
      setEditingStateId(null);
      return;
    }

    let defVal: any = editDefault;
    if (editType === "number") defVal = Number(editDefault) || 0;
    if (editType === "boolean") defVal = editDefault === "true";
    if (editType === "array") {
      try {
        defVal = editDefault ? JSON.parse(editDefault) : [];
      } catch {
        defVal = [];
      }
    }
    if (editType === "object") {
      try {
        defVal = editDefault ? JSON.parse(editDefault) : {};
      } catch {
        defVal = {};
      }
    }

    const nextStates = configuredStates.map((s) =>
      s.id === stateId
        ? {
            ...s,
            name: trimmed,
            type: editType,
            defaultValue: defVal,
          }
        : s,
    );

    updateSectionStates(nextStates);
    setEditingStateId(null);
  };

  const currentStoreFields: GlobalStoreField[] = currentStore?.data?.fields || [];
  const filteredFields = currentStoreFields.filter((f) =>
    f.name.toLowerCase().includes(fieldSearch.toLowerCase().trim()),
  );

  const currentHookItems: HookItem[] = currentHookSource?.items ?? [];
  const filteredHooks = currentHookItems.filter((h) => {
    const q = fieldSearch.toLowerCase().trim();
    if (!q) return true;
    return (
      h.name.toLowerCase().includes(q) ||
      (h.hookType || "").toLowerCase().includes(q) ||
      (h.valueType || "").toLowerCase().includes(q)
    );
  });

  const selectedStoreStateCount = configuredStates.filter((s) => !isHookStateObject(s)).length;
  const selectedHookStateCount = configuredStates.filter((s) => isHookStateObject(s)).length;

  const renderStateHandle = (st: PageStateObject, isConnected: boolean) => {
    const isHook = isHookStateObject(st);
    if (isHook && isLocalSectionHookId(st.hookNodeId)) {
      return null;
    }
    const title = isHook
      ? `Hook state: ${st.name} from ${st.hookScope ? `${st.hookScope.toUpperCase()} ` : ""}${st.hookName || "Hooks"}${isConnected ? " (connected)" : ""}`
      : `State subscription: ${st.name} from store ${st.storeName || ""}${isConnected ? " (connected)" : ""}`;
    return (
      <Handle
        type="target"
        position={Position.Left}
        id={`section-state-in-${section.id}-${st.id}`}
        className={cn(
          CANVAS_ROW_HANDLE_CLASS,
          CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
          "!border-2 !border-background transition-all",
          isHook
            ? st.hookScope === "app"
              ? "!bg-amber-500"
              : "!bg-sky-500"
            : "!bg-purple-500",
          isConnected && CANVAS_HANDLE_CONNECTED_CLASS,
        )}
        style={{ top: "50%" }}
        title={title}
      />
    );
  };

  return (
    <div className="flex flex-col border-b border-border/40 nodrag">
      {/* Subsection Header */}
      <div className="px-2.5 py-1 bg-cyan-500/[0.04] border-b border-border/30 flex items-center justify-between text-[9px] select-none">
        <div className="flex items-center gap-1.5 font-semibold text-foreground/80">
          <Database size={11} className="text-cyan-500 shrink-0" />
          <span className="uppercase tracking-wider text-[8px] font-bold">
            Render State
          </span>
          {Boolean(configuredStates.length) && (
            <span className="text-[8px] font-mono text-muted-foreground">
              ({configuredStates.length})
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={handleOpenPicker}
          className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-600 dark:text-cyan-400 border border-cyan-500/30 text-[8px] font-semibold transition-colors cursor-pointer"
          title="Select Zustand store fields or React Hook state to render in this section"
        >
          <Plus size={9} />
        </button>
      </div>

      {/* State Items List */}
      <div className="flex flex-col gap-1 py-1.5 bg-background/20">
        {configuredStates.length === 0 ? (
          <div className="mx-2.5 py-1.5 px-2 flex items-center justify-between rounded bg-muted/10 border border-dashed border-border/50 text-[9px] text-muted-foreground/70">
            <span>No state bound to this section.</span>
            <button
              type="button"
              onClick={handleOpenPicker}
              className="text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer font-medium"
            >
              + Add state
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {configuredStates.map((st) => {
              const isConnected = edges.some(
                (e) =>
                  e.target === nodeId &&
                  e.targetHandle === `section-state-in-${section.id}-${st.id}`,
              );
              const isEditing = editingStateId === st.id;

              if (isEditing) {
                return (
                  <div key={st.id} className="relative px-2.5">
                    {/* Left incoming handle preserved at node edge during editing */}
                    {renderStateHandle(st, isConnected)}
                    <div className="flex flex-col gap-1 p-1.5 rounded-md bg-background border border-cyan-500/50 shadow-sm">
                      <div className="flex items-center gap-1">
                        <Input
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          placeholder="Field name"
                          className="h-5 text-[9px] font-mono px-1 py-0 flex-1"
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleSaveEdit(st.id);
                            if (e.key === "Escape") setEditingStateId(null);
                          }}
                        />
                        <Select value={editType} onValueChange={setEditType}>
                          <SelectTrigger className="h-5 text-[9px] font-mono w-[65px] px-1 py-0">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {FIELD_TYPES.map((t) => (
                              <SelectItem key={t} value={t} className="text-xs">
                                {t}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="flex items-center gap-1">
                        <Input
                          value={editDefault}
                          onChange={(e) => setEditDefault(e.target.value)}
                          placeholder="Default value"
                          className="h-5 text-[9px] font-mono px-1 py-0 flex-1"
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleSaveEdit(st.id);
                            if (e.key === "Escape") setEditingStateId(null);
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(st.id)}
                          className="p-1 rounded bg-emerald-500/20 text-emerald-500 hover:bg-emerald-500/30 transition-colors"
                          title="Save"
                        >
                          <Check size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingStateId(null)}
                          className="p-1 rounded bg-muted hover:bg-muted/80 text-muted-foreground transition-colors"
                          title="Cancel"
                        >
                          <X size={11} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              }

              const isArrayState =
                st.type === "array" ||
                st.type?.endsWith("[]") ||
                st.type?.includes("[]");
              const itemActions = (section.actions || []).filter(
                (act) => act.scope === "item" && act.itemSourceStateId === st.id,
              );

              const rowErrors = typeMismatches.filter(
                (m) => m.itemId === st.id || (!m.itemId && m.itemName === st.name),
              );
              const hasRowError = rowErrors.length > 0;
              const rowErrorTooltip = rowErrors.map((m) => m.message).join("\n");

              return (
                <div key={st.id} className="flex flex-col gap-1">
                  <div className="relative px-2.5">
                    {/* Left incoming handle positioned on the outer node edge like action handles */}
                    {renderStateHandle(st, isConnected)}

                    <div
                      className={cn(
                        "group/row flex items-center justify-between px-2 py-1 rounded bg-background/60 border border-border/50 text-[9px] hover:bg-muted/30 transition-colors font-mono",
                        hasRowError && "bg-destructive/10 border-destructive/60 hover:bg-destructive/15",
                      )}
                      title={hasRowError ? rowErrorTooltip : undefined}
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-1 pl-1">
                      <span
                        className={cn(
                          "w-1.5 h-1.5 rounded-full shrink-0",
                          hasRowError
                            ? "bg-destructive animate-pulse"
                            : isHookStateObject(st)
                              ? getHookScopeDotClass(st.hookScope)
                              : "bg-cyan-500",
                        )}
                      />
                      <span
                        className={cn(
                          "font-medium truncate cursor-pointer transition-colors",
                          hasRowError ? "text-destructive font-semibold" : "text-foreground/90 hover:text-cyan-400",
                        )}
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveConfigItem({
                            type: "pageState",
                            id: st.id,
                            nodeId,
                            sectionId: section.id,
                          });
                        }}
                        title={hasRowError ? rowErrorTooltip : "Click to configure state variable"}
                      >
                        {st.name}
                      </span>
                      {hasRowError && (
                        <AlertCircle size={10} className="text-destructive shrink-0" />
                      )}
                      <span className="text-[7px] px-1 py-0.2 rounded bg-secondary text-muted-foreground/80 border border-border/40 shrink-0">
                        {st.type}
                      </span>
                      {st.renderConfig?.component && st.renderConfig.component !== "text" && (
                        <span className="text-[7px] px-1 py-0.2 rounded bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 shrink-0">
                          {st.renderConfig.component}
                        </span>
                      )}
                      {st.renderConfig?.enabled === false && (
                        <span className="text-[7px] px-1 py-0.2 rounded bg-muted/60 text-muted-foreground/60 border border-border/30 shrink-0" title="Hidden from UI">
                          hidden
                        </span>
                      )}
                      {isHookStateObject(st) ? (
                        <span
                          className={cn(
                            "text-[7px] px-1 py-0.2 rounded border shrink-0 uppercase font-semibold truncate max-w-[85px]",
                            getHookScopeBadgeClass(st.hookScope),
                          )}
                          title={`${(st.hookScope || "zone").toUpperCase()} hook: ${st.hookName || "Hooks"}`}
                        >
                          {st.hookScope || "hook"}: {st.hookName || "Hooks"}
                        </span>
                      ) : (
                        st.storeName && (
                          <span className="text-[7px] px-1 py-0.2 rounded bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20 shrink-0 truncate max-w-[65px]">
                            {st.storeName}
                          </span>
                        )
                      )}
                      {st.defaultValue !== undefined && st.defaultValue !== "" && (
                        <span
                          className="text-[7px] text-muted-foreground/60 truncate max-w-[50px]"
                          title={String(st.defaultValue)}
                        >
                          = {typeof st.defaultValue === "object" ? JSON.stringify(st.defaultValue) : String(st.defaultValue)}
                        </span>
                      )}
                    </div>

                    {/* Hover action buttons */}
                    <div className="flex items-center gap-1 opacity-0 group-hover/row:opacity-100 transition-opacity shrink-0 ml-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveConfigItem({
                            type: "pageState",
                            id: st.id,
                            nodeId,
                            sectionId: section.id,
                          });
                        }}
                        className="p-0.5 rounded hover:bg-secondary text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
                        title="Configure state variable rendering"
                      >
                        <Settings size={10} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteState(st.id)}
                        className="p-0.5 rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive cursor-pointer transition-colors"
                        title="Remove state object"
                      >
                        <Trash2 size={10} />
                      </button>
                    </div>
                  </div>
                  </div>

                  {/* Item-level Event Actions for Arrays */}
                  {isArrayState && (
                    <div className="px-2.5">
                      <div className="ml-3 pl-2 border-l-2 border-violet-500/30 flex flex-col gap-1 py-0.5">
                      <div className="flex items-center justify-between text-[8px]">
                        <div className="flex items-center gap-1 text-violet-400 font-medium">
                          <Zap size={9} className="text-violet-400" />
                          <span>Item Events ({itemActions.length})</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleAddItemEvent(st.id, st.name)}
                          className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-violet-500/15 hover:bg-violet-500/25 text-violet-600 dark:text-violet-400 border border-violet-500/30 text-[7.5px] font-semibold transition-colors cursor-pointer"
                          title={`Add item click action for each item in ${st.name}`}
                        >
                          <Plus size={8} />
                          <span>Add Item Event</span>
                        </button>
                      </div>

                      {itemActions.length > 0 && (
                        <div className="flex flex-col gap-0.5">
                          {itemActions.map((act) => (
                            <div
                              key={act.id}
                              className="flex items-center justify-between px-1.5 py-0.5 rounded bg-violet-500/5 border border-violet-500/20 text-[8px] hover:bg-violet-500/10 transition-colors"
                            >
                              <div
                                className="flex items-center gap-1 truncate cursor-pointer flex-1"
                                onClick={() =>
                                  setActiveConfigItem({
                                    type: "pageEvent",
                                    id: act.id,
                                    nodeId,
                                    sectionId: section.id,
                                  })
                                }
                              >
                                <span className="font-semibold text-foreground/90 truncate">
                                  {act.name || "Item Click"}
                                </span>
                                <span className="text-[7px] px-1 py-0 rounded bg-violet-500/20 text-violet-300 border border-violet-500/30 font-mono">
                                  {act.event || "click"}
                                </span>
                                {act.itemContextFields?.[0] && (
                                  <span className="text-[7px] text-muted-foreground/70 font-mono">
                                    [{act.itemContextFields[0]}]
                                  </span>
                                )}
                                {act.url && (
                                  <span className="text-[7px] text-emerald-500 truncate max-w-[80px]">
                                    → {act.url}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-0.5 shrink-0 ml-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActiveConfigItem({
                                      type: "pageEvent",
                                      id: act.id,
                                      nodeId,
                                      sectionId: section.id,
                                    })
                                  }
                                  className="p-0.5 rounded hover:bg-violet-500/20 text-muted-foreground hover:text-foreground cursor-pointer"
                                  title="Configure item action"
                                >
                                  <Settings size={9} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteItemEvent(act.id)}
                                  className="p-0.5 rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive cursor-pointer"
                                  title="Remove item action"
                                >
                                  <Trash2 size={9} />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Field Picker / Configuration Dialog */}
      <Dialog open={isPickerOpen} onOpenChange={handleDialogChange}>
        <DialogContent
          className="sm:max-w-[760px] w-[92vw] h-[540px] max-h-[82vh] p-0 gap-0 overflow-hidden flex flex-col font-sans bg-background border-border/70 pointer-events-auto"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Compact Header */}
          <DialogHeader className="px-5 py-3.5 pr-12 border-b border-border/60 space-y-0.5 shrink-0">
            <DialogTitle className="flex items-center gap-2 text-sm font-medium text-foreground">
              <span>Render State</span>
              <span className="text-xs font-normal text-muted-foreground">
                · {section.name || "Section"}
              </span>
            </DialogTitle>
            <DialogDescription className="text-[11px] text-muted-foreground">
              Choose Zustand store fields or React Hook state variables to render in this section.
            </DialogDescription>
          </DialogHeader>

          {/* Split Master-Detail Body */}
          <div className="flex flex-1 min-h-0 overflow-hidden">
            {/* Left Sidebar: Sources (Stores & Hooks) */}
            <aside className="w-[250px] shrink-0 border-r border-border/60 bg-muted/15 flex flex-col min-h-0">
              {/* Source Tabs */}
              <div className="grid grid-cols-2 gap-1 p-2 border-b border-border/50 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSourceTab("hook");
                    setFieldSearch("");
                  }}
                  className={cn(
                    "flex items-center justify-center gap-1.5 h-7 rounded-md text-[11px] font-medium transition-colors cursor-pointer",
                    sourceTab === "hook"
                      ? "bg-background text-foreground shadow-xs border border-border/70"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/40 border border-transparent",
                  )}
                >
                  <Anchor size={12} className={sourceTab === "hook" ? "text-sky-500" : "opacity-70"} />
                  <span>Hooks</span>
                  <span className="text-[10px] font-mono text-muted-foreground tabular-nums">
                    {sortedHookSources.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSourceTab("store");
                    setFieldSearch("");
                  }}
                  className={cn(
                    "flex items-center justify-center gap-1.5 h-7 rounded-md text-[11px] font-medium transition-colors cursor-pointer",
                    sourceTab === "store"
                      ? "bg-background text-foreground shadow-xs border border-border/70"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/40 border border-transparent",
                  )}
                >
                  <Database size={12} className={sourceTab === "store" ? "text-cyan-500" : "opacity-70"} />
                  <span>Stores</span>
                  <span className="text-[10px] font-mono text-muted-foreground tabular-nums">
                    {associatedStores.length}
                  </span>
                </button>
              </div>

              {/* Scope Filter (only in Hooks tab) */}
              {sourceTab === "hook" && sortedHookSources.length > 0 && (
                <div className="flex items-center gap-1 px-2 py-1.5 border-b border-border/40 shrink-0">
                  {(
                    (sectionLocalHooks.length > 0
                      ? (["all", "section", "app", "zone"] as const)
                      : (["all", "app", "zone"] as const))
                  ).map((sc) => {
                    const isActive = effectiveHookScopeFilter === sc;
                    const label =
                      sc === "all"
                        ? "All"
                        : sc === "section"
                          ? "Section"
                          : sc === "app"
                            ? "App"
                            : "Zone";
                    return (
                      <button
                        key={sc}
                        type="button"
                        onClick={() => {
                          setHookScopeFilter(sc);
                          setFieldSearch("");
                        }}
                        className={cn(
                          "flex-1 h-6 rounded text-[10px] font-medium transition-colors cursor-pointer",
                          isActive
                            ? "bg-foreground/10 text-foreground"
                            : "text-muted-foreground hover:text-foreground hover:bg-muted/40",
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Source List */}
              <div className="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-0.5">
                {sourceTab === "store" ? (
                  associatedStores.length === 0 ? (
                    <div className="px-3 py-6 text-center text-[11px] text-muted-foreground">
                      No State Store nodes yet.
                    </div>
                  ) : (
                    associatedStores.map((store) => {
                      const name = store.data?.label || store.data?.storeName || "Store";
                      const fCount = store.data?.fields?.length || 0;
                      const selCount = configuredStates.filter(
                        (s) => !isHookStateObject(s) && (s.storeId === store.id || s.storeName === name),
                      ).length;
                      const isCurrent = store.id === activeStoreId;

                      return (
                        <button
                          key={store.id}
                          type="button"
                          onClick={() => {
                            setSelectedStoreId(store.id);
                            setFieldSearch("");
                          }}
                          className={cn(
                            "w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-left transition-colors cursor-pointer",
                            isCurrent
                              ? "bg-accent text-accent-foreground"
                              : "text-muted-foreground hover:text-foreground hover:bg-muted/40",
                          )}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={cn(
                                "w-1.5 h-1.5 rounded-full shrink-0",
                                isCurrent ? "bg-cyan-500" : "bg-muted-foreground/40",
                              )}
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-medium truncate text-foreground">
                                {name}
                              </div>
                              <div className="text-[10px] text-muted-foreground font-mono">
                                {store.data?.scope || "global"} · {fCount}
                              </div>
                            </div>
                          </div>
                          {selCount > 0 && (
                            <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 font-mono font-medium leading-none tabular-nums shrink-0">
                              {selCount}
                            </span>
                          )}
                        </button>
                      );
                    })
                  )
                ) : scopeFilteredHookSources.length === 0 ? (
                  <div className="px-3 py-6 text-center text-[11px] text-muted-foreground">
                    No {effectiveHookScopeFilter === "all" ? "" : `${effectiveHookScopeFilter} `}hooks found.
                  </div>
                ) : (
                  scopeFilteredHookSources.map((src) => {
                    const selCount = configuredStates.filter(
                      (s) => s.hookNodeId === src.id,
                    ).length;
                    const isCurrent = src.id === activeHookSourceId;

                    return (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => {
                          setSelectedHookNodeId(src.id);
                          setFieldSearch("");
                        }}
                        className={cn(
                          "w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-left transition-colors cursor-pointer",
                          isCurrent
                            ? "bg-accent text-accent-foreground"
                            : "text-muted-foreground hover:text-foreground hover:bg-muted/40",
                        )}
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          <span
                            className={cn(
                              "w-1.5 h-1.5 rounded-full shrink-0 mt-1.5",
                              getHookScopeDotClass(src.scope),
                            )}
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-medium truncate text-foreground">
                              {src.label}
                            </div>
                            <div className="text-[10px] text-muted-foreground font-mono truncate">
                              {src.scopeLabel} · {src.items.length}
                            </div>
                          </div>
                        </div>
                        {selCount > 0 && (
                          <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-foreground/10 text-foreground font-mono font-medium leading-none tabular-nums shrink-0">
                            {selCount}
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </aside>

            {/* Right Detail Pane: Variable Checklist */}
            <div className="flex-1 min-w-0 flex flex-col min-h-0 bg-background">
              {sourceTab === "store" ? (
                currentStore ? (
                  <>
                    {/* Detail Top Bar */}
                    <div className="px-4 py-2.5 border-b border-border/50 flex items-center justify-between gap-2 shrink-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-medium text-foreground truncate">
                          {currentStore.data?.label || currentStore.data?.storeName || "Store"}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground uppercase shrink-0">
                          {currentStore.data?.scope || "global"}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 text-[11px]">
                        {currentStoreFields.length > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleSelectAllVisible(currentStore, filteredFields)}
                              className="text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                            >
                              Select all
                            </button>
                            <span className="text-border">·</span>
                            <button
                              type="button"
                              onClick={() => handleDeselectAllCurrentStore(currentStore)}
                              className="text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                            >
                              Clear
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            flushCommit();
                            setLocalPickerStates(null);
                            setIsPickerOpen(false);
                            setActiveConfigItem({
                              id: nodeId,
                              nodeId: nodeId,
                              type: "webPage",
                              initialTab: "state",
                              selectedStoreId: currentStore.id,
                            });
                          }}
                          className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors cursor-pointer"
                          title="Configure this store in WebPage State tab"
                        >
                          <Settings size={13} />
                        </button>
                      </div>
                    </div>

                    {/* Search */}
                    {currentStoreFields.length > 0 && (
                      <div className="px-4 py-2 border-b border-border/40 shrink-0">
                        <div className="relative">
                          <Search size={12} className="absolute left-2.5 top-2 text-muted-foreground" />
                          <LocalInput
                            value={fieldSearch}
                            onChange={(e) => setFieldSearch(e.target.value)}
                            placeholder="Filter fields..."
                            className="h-7 pl-7 text-xs font-mono bg-muted/20 border-border/50"
                          />
                        </div>
                      </div>
                    )}

                    {/* List */}
                    <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-border/40">
                      {currentStoreFields.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center p-6 text-center text-xs text-muted-foreground gap-1.5">
                          <span>No fields defined in this store yet.</span>
                          <button
                            type="button"
                            onClick={() => {
                              flushCommit();
                              setLocalPickerStates(null);
                              setIsPickerOpen(false);
                              setActiveConfigItem({
                                id: currentStore.id,
                                nodeId: currentStore.id,
                                type: "state_store",
                              });
                            }}
                            className="text-cyan-500 hover:underline font-medium cursor-pointer"
                          >
                            Add fields in store settings
                          </button>
                        </div>
                      ) : filteredFields.length === 0 ? (
                        <div className="p-6 text-center text-xs text-muted-foreground">
                          No fields match &ldquo;{fieldSearch}&rdquo;
                        </div>
                      ) : (
                        filteredFields.map((f) => {
                          const isSelected = configuredStates.some(
                            (s) =>
                              !isHookStateObject(s) &&
                              (s.fieldId === f.id ||
                                (s.storeId === currentStore.id && s.name === f.name)),
                          );

                          return (
                            <button
                              key={f.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleStoreField(currentStore, f);
                              }}
                              className={cn(
                                "w-full text-left flex items-center justify-between gap-3 px-4 py-2.5 cursor-pointer transition-colors select-none",
                                isSelected ? "bg-cyan-500/[0.08]" : "hover:bg-muted/30",
                              )}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div
                                  className={cn(
                                    "w-3.5 h-3.5 rounded-[4px] border flex items-center justify-center transition-colors shrink-0",
                                    isSelected
                                      ? "bg-cyan-500 border-cyan-500 text-white"
                                      : "border-muted-foreground/40 bg-transparent",
                                  )}
                                >
                                  {isSelected && <Check size={10} strokeWidth={3} />}
                                </div>
                                <span className="font-mono text-xs text-foreground truncate">
                                  {f.name}
                                </span>
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted/70 text-muted-foreground shrink-0 leading-none">
                                  {f.type}
                                </span>
                              </div>
                              {f.defaultValue !== undefined && f.defaultValue !== "" && (
                                <span className="text-[11px] font-mono text-muted-foreground/70 truncate max-w-[160px] shrink-0">
                                  = {typeof f.defaultValue === "object" ? JSON.stringify(f.defaultValue) : String(f.defaultValue)}
                                </span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </>
                ) : (
                  <div className="h-full flex items-center justify-center p-6 text-center text-xs text-muted-foreground">
                    Add a StateStoreNode from the palette to define Zustand state.
                  </div>
                )
              ) : currentHookSource ? (
                <>
                  {/* Detail Top Bar */}
                  <div className="px-4 py-2.5 border-b border-border/50 flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-medium text-foreground truncate">
                        {currentHookSource.label}
                      </span>
                      <span
                        className={cn(
                          "text-[9px] font-mono px-1.5 py-0.5 rounded border uppercase shrink-0 leading-none",
                          getHookScopeBadgeClass(currentHookSource.scope),
                        )}
                      >
                        {currentHookSource.scopeLabel}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 text-[11px]">
                      {currentHookItems.length > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              handleSelectAllVisibleHooks(currentHookSource, filteredHooks)
                            }
                            className="text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                          >
                            Select all
                          </button>
                          <span className="text-border">·</span>
                          <button
                            type="button"
                            onClick={() => handleDeselectAllCurrentHookSource(currentHookSource)}
                            className="text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                          >
                            Clear
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          flushCommit();
                          setLocalPickerStates(null);
                          setIsPickerOpen(false);
                          if (currentHookSource.node) {
                            setActiveConfigItem({
                              id: currentHookSource.node.id,
                              nodeId: currentHookSource.node.id,
                              type: "hook",
                            });
                          } else {
                            setActiveConfigItem({
                              id: section.id,
                              nodeId,
                              type: "pageSection",
                              initialTab: "hooks",
                            });
                          }
                        }}
                        className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors cursor-pointer"
                        title={
                          currentHookSource.node
                            ? "Configure this Hook node"
                            : "Configure section-local hooks"
                        }
                      >
                        <Settings size={13} />
                      </button>
                    </div>
                  </div>

                  {/* Search */}
                  {currentHookItems.length > 0 && (
                    <div className="px-4 py-2 border-b border-border/40 shrink-0">
                      <div className="relative">
                        <Search size={12} className="absolute left-2.5 top-2 text-muted-foreground" />
                        <LocalInput
                          value={fieldSearch}
                          onChange={(e) => setFieldSearch(e.target.value)}
                          placeholder="Filter hooks..."
                          className="h-7 pl-7 text-xs font-mono bg-muted/20 border-border/50"
                        />
                      </div>
                    </div>
                  )}

                  {/* List */}
                  <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-border/40">
                    {currentHookItems.length === 0 ? (
                      <div className="h-full flex flex-col items-center justify-center p-6 text-center text-xs text-muted-foreground gap-1.5">
                        <span>No hooks defined here yet.</span>
                        <button
                          type="button"
                          onClick={() => {
                            flushCommit();
                            setLocalPickerStates(null);
                            setIsPickerOpen(false);
                            if (currentHookSource.node) {
                              setActiveConfigItem({
                                id: currentHookSource.node.id,
                                nodeId: currentHookSource.node.id,
                                type: "hook",
                              });
                            } else {
                              setActiveConfigItem({
                                id: section.id,
                                nodeId,
                                type: "pageSection",
                                initialTab: "hooks",
                              });
                            }
                          }}
                          className="text-sky-500 hover:underline font-medium cursor-pointer"
                        >
                          {currentHookSource.node
                            ? "Add hooks in Hook node settings"
                            : "Add section-local hooks"}
                        </button>
                      </div>
                    ) : filteredHooks.length === 0 ? (
                      <div className="p-6 text-center text-xs text-muted-foreground">
                        No hooks match &ldquo;{fieldSearch}&rdquo;
                      </div>
                    ) : (
                      filteredHooks.map((hook) => {
                        const entry = getHookCatalogEntry(hook.hookType);
                        const isSelected = configuredStates.some(
                          (s) => s.hookNodeId === currentHookSource.id && s.hookId === hook.id,
                        );
                        const scope = currentHookSource.scope;

                        return (
                          <button
                            key={hook.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleHookItem(currentHookSource, hook);
                            }}
                            className={cn(
                              "w-full text-left flex items-center justify-between gap-3 px-4 py-2.5 cursor-pointer transition-colors select-none",
                              isSelected
                                ? scope === "app"
                                  ? "bg-amber-500/[0.08]"
                                  : scope === "section"
                                    ? "bg-violet-500/[0.08]"
                                    : "bg-sky-500/[0.08]"
                                : "hover:bg-muted/30",
                            )}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div
                                className={cn(
                                  "w-3.5 h-3.5 rounded-[4px] border flex items-center justify-center transition-colors shrink-0",
                                  isSelected
                                    ? scope === "app"
                                      ? "bg-amber-500 border-amber-500 text-white"
                                      : scope === "section"
                                        ? "bg-violet-500 border-violet-500 text-white"
                                        : "bg-sky-500 border-sky-500 text-white"
                                    : "border-muted-foreground/40 bg-transparent",
                                )}
                              >
                                {isSelected && <Check size={10} strokeWidth={3} />}
                              </div>
                              <span className="font-mono text-xs text-foreground truncate">
                                {hook.name}
                              </span>
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted/70 text-muted-foreground shrink-0 leading-none">
                                {entry.type === "custom" ? "custom" : entry.label}
                              </span>
                              {hook.valueType && (
                                <span className="text-[10px] font-mono text-muted-foreground/80 shrink-0">
                                  {hook.valueType}
                                </span>
                              )}
                            </div>

                            {hook.initialValue !== undefined && hook.initialValue !== "" && (
                              <span className="text-[11px] font-mono text-muted-foreground/70 truncate max-w-[160px] shrink-0">
                                = {String(hook.initialValue)}
                              </span>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </>
              ) : (
                <div className="h-full flex items-center justify-center p-6 text-center text-xs text-muted-foreground">
                  Add a HookNode (App or Zone scope) or section-local hooks to expose React hook state.
                </div>
              )}
            </div>
          </div>

          {/* Clean Footer */}
          <DialogFooter className="px-5 py-3 border-t border-border/60 bg-muted/10 flex flex-row items-center justify-between sm:justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <span className="text-xs text-muted-foreground font-mono tabular-nums shrink-0">
                {configuredStates.length} selected
              </span>
              {selectedStoreStateCount > 0 && (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20">
                  {selectedStoreStateCount} store
                </span>
              )}
              {selectedHookStateCount > 0 && (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20">
                  {selectedHookStateCount} hook
                </span>
              )}
            </div>
            <Button
              type="button"
              onClick={() => {
                flushCommit();
                setLocalPickerStates(null);
                setIsPickerOpen(false);
              }}
              className="h-8 text-xs px-4 shrink-0"
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
