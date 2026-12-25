import type {
  GlobalStoreField,
  HookItem,
  HookScope,
  PageSection,
  Parameter,
  StudioComponentNode,
  StudioFrameNode,
  StudioNode,
  UIEventItem,
  WebAppZone,
} from "@workspace/canvas";
import type { BackendEdge, BackendNode } from "@/types/canvas";
import type { AppRouterTreeEntry } from "./studioLayoutUtils";

export interface StudioCatalogDataOption {
  id: string;
  stateName: string;
  label: string;
  group: "Subscribed State" | "Store Fields" | "App & Zone Hooks" | "Section Hooks";
  sourceType: "local" | "store";
  storeId?: string;
  storeName?: string;
  fieldId?: string;
  fieldType?: string;
  defaultValue?: unknown;
  hookNodeId?: string;
  hookId?: string;
  hookName?: string;
  hookScope?: "app" | "zone";
  hookType?: string;
  alreadySubscribed: boolean;
  targetSectionId?: string;
}

export interface StudioCatalogRouteParam {
  source: "param" | "query";
  key: string;
  label: string;
}

export interface StudioCatalogActionItem {
  id: string;
  name: string;
  event: string;
  sectionId: string;
  sectionName: string;
  stepCount: number;
}

export interface StudioCatalogSetterItem {
  id: string;
  stateName: string;
  storeName?: string;
  label: string;
}

export interface StudioCatalogOverlayItem {
  id: string;
  label: string;
  componentType: string;
}

export interface StudioDataAndFunctionCatalog {
  dataOptions: StudioCatalogDataOption[];
  routeParams: StudioCatalogRouteParam[];
  actions: StudioCatalogActionItem[];
  setters: StudioCatalogSetterItem[];
  overlays: StudioCatalogOverlayItem[];
  pages: AppRouterTreeEntry[];
}

function resolvePageZoneId(
  pageNode: BackendNode,
  webAppNode: BackendNode | null,
  allEdges: readonly BackendEdge[],
): string | null {
  if (typeof pageNode.data?.zoneId === "string" && pageNode.data.zoneId) {
    return pageNode.data.zoneId;
  }
  if (!webAppNode) return null;
  const edge = allEdges.find(
    (e) =>
      (e.source === webAppNode.id && e.target === pageNode.id) ||
      (e.target === webAppNode.id && e.source === pageNode.id),
  );
  if (!edge) return null;
  const handleId = edge.source === webAppNode.id ? edge.sourceHandle : edge.targetHandle;
  const zones: WebAppZone[] = Array.isArray(webAppNode.data?.zones)
    ? webAppNode.data.zones
    : [];
  const matched = zones.find((z) => z.handleId === handleId);
  if (matched) return matched.id;
  if (handleId === "public-in") return "zone-public";
  if (handleId === "private-in") return "zone-private";
  return null;
}

function collectOverlayNodes(root: StudioFrameNode | undefined): StudioCatalogOverlayItem[] {
  if (!root) return [];
  const overlays: StudioCatalogOverlayItem[] = [];
  const visit = (n: StudioNode) => {
    if (n.nodeType === "frame") {
      n.children.forEach(visit);
      return;
    }
    if (n.nodeType === "component") {
      if (n.interactionKind === "overlay") {
        overlays.push({
          id: n.id,
          label: n.label || n.name || n.componentType,
          componentType: n.componentType,
        });
      }
      if (n.slots) {
        Object.values(n.slots).forEach(visit);
      }
    }
  };
  visit(root);
  return overlays;
}

export function resolveStudioDataAndFunctionCatalog(params: {
  pageNode: BackendNode;
  webAppNode: BackendNode | null;
  allNodes: readonly BackendNode[];
  allEdges: readonly BackendEdge[];
  sections: readonly PageSection[];
  studioRoot?: StudioFrameNode;
  appRouterEntries: AppRouterTreeEntry[];
  /** Enclosing section ID of the currently selected Studio node (null = outside any section). */
  targetSectionId?: string | null;
}): StudioDataAndFunctionCatalog {
  const {
    pageNode,
    webAppNode,
    allNodes,
    allEdges,
    sections,
    studioRoot,
    appRouterEntries,
    targetSectionId,
  } = params;

  const scopedSections =
    targetSectionId === undefined
      ? sections
      : targetSectionId
        ? sections.filter((s) => s.id === targetSectionId)
        : [];

  const dataOptions: StudioCatalogDataOption[] = [];
  const seenDataIds = new Set<string>();
  const subscribedStateNames = new Set<string>();
  const subscribedStoreFieldKeys = new Set<string>();
  const subscribedHookKeys = new Set<string>();

  const pushDataOption = (opt: StudioCatalogDataOption) => {
    if (!opt.stateName.trim() || seenDataIds.has(opt.id)) return;
    seenDataIds.add(opt.id);
    dataOptions.push(opt);
  };

  // 1. Section-scoped local states, section hooks, hookRefs, and subscribed stateObjects
  for (const sec of scopedSections) {
    const secName = sec.name || "Section";
    for (const st of sec.states || []) {
      if (!st.name?.trim()) continue;
      subscribedStateNames.add(st.name.trim());
      pushDataOption({
        id: `local:${st.name}`,
        stateName: st.name,
        label: `${st.name} (local · ${secName})`,
        group: "Subscribed State",
        sourceType: "local",
        fieldType: st.type,
        defaultValue: st.defaultValue,
        alreadySubscribed: true,
      });
    }

    for (const lh of sec.localHooks || []) {
      if (!lh.name?.trim()) continue;
      subscribedStateNames.add(lh.name.trim());
      pushDataOption({
        id: `secHook:${sec.id}:${lh.id}`,
        stateName: lh.name,
        label: `${lh.name}${lh.valueType ? ` : ${lh.valueType}` : ""} (section hook · ${secName})`,
        group: "Section Hooks",
        sourceType: "local",
        hookId: lh.id,
        hookName: secName,
        hookType: lh.hookType,
        fieldType: lh.valueType,
        alreadySubscribed: true,
      });
    }

    for (const hr of sec.hookRefs || []) {
      if (!hr.hookName?.trim()) continue;
      subscribedStateNames.add(hr.hookName.trim());
      subscribedHookKeys.add(`${hr.hookNodeId}:${hr.hookId}`);
      pushDataOption({
        id: `hookRef:${hr.hookNodeId}:${hr.hookId}`,
        stateName: hr.hookName.trim(),
        label: `${hr.hookName.trim()} (${hr.hookScope || "zone"} hook)`,
        group: "App & Zone Hooks",
        sourceType: "local",
        hookNodeId: hr.hookNodeId,
        hookId: hr.hookId,
        hookName: hr.hookName,
        hookScope: hr.hookScope,
        hookType: hr.hookType,
        alreadySubscribed: true,
      });
    }

    for (const obj of sec.stateObjects || []) {
      if (!obj.name?.trim()) continue;
      subscribedStateNames.add(obj.name.trim());
      const isHook = obj.sourceType === "hook" || Boolean(obj.hookId);
      if (isHook) {
        if (obj.hookNodeId && obj.hookId) {
          subscribedHookKeys.add(`${obj.hookNodeId}:${obj.hookId}`);
        }
        pushDataOption({
          id: `subHook:${obj.id}`,
          stateName: obj.name,
          label: `${obj.name}${obj.type ? ` : ${obj.type}` : ""} (${obj.hookScope || "hook"}${obj.hookName ? ` · ${obj.hookName}` : ""})`,
          group: "App & Zone Hooks",
          sourceType: "local",
          hookNodeId: obj.hookNodeId,
          hookId: obj.hookId,
          hookName: obj.hookName,
          hookScope: obj.hookScope === "app" ? "app" : obj.hookScope === "zone" ? "zone" : undefined,
          hookType: obj.hookType,
          fieldType: obj.type,
          alreadySubscribed: true,
        });
      } else {
        const storeId = obj.storeId || obj.storeNodeId;
        const fieldId = obj.fieldId || obj.storeFieldId;
        if (storeId && obj.name) {
          subscribedStoreFieldKeys.add(`${storeId}:${obj.name}`);
        }
        if (fieldId) {
          subscribedStoreFieldKeys.add(`field:${fieldId}`);
        }
        pushDataOption({
          id: `subStore:${obj.storeName || storeId || "store"}:${obj.name}`,
          stateName: obj.name,
          label: `${obj.name}${obj.type ? ` : ${obj.type}` : ""} (${obj.storeName || "Store"})`,
          group: "Subscribed State",
          sourceType: obj.storeName ? "store" : "local",
          storeId,
          storeName: obj.storeName,
          fieldId,
          fieldType: obj.type,
          defaultValue: obj.defaultValue,
          alreadySubscribed: true,
        });
      }
    }
  }

  // 2. All StateStore nodes across the project (allows selecting unsubscribed fields from anywhere)
  const storeNodes = allNodes.filter((n) => n.type === "state_store");
  const connectedStoreIds = new Set<string>();
  for (const e of allEdges) {
    if (e.source === pageNode.id) connectedStoreIds.add(e.target);
    if (e.target === pageNode.id) connectedStoreIds.add(e.source);
  }
  const sortedStores = [...storeNodes].sort((a, b) => {
    const aConn = connectedStoreIds.has(a.id) || a.data?.targetPageId === pageNode.id ? 1 : 0;
    const bConn = connectedStoreIds.has(b.id) || b.data?.targetPageId === pageNode.id ? 1 : 0;
    if (aConn !== bConn) return bConn - aConn;
    const aName = String(a.data?.storeName || a.data?.label || "");
    const bName = String(b.data?.storeName || b.data?.label || "");
    return aName.localeCompare(bName);
  });

  for (const store of sortedStores) {
    const storeName = String(store.data?.storeName || store.data?.label || "Store");
    const fields: GlobalStoreField[] = Array.isArray(store.data?.fields)
      ? (store.data.fields as GlobalStoreField[])
      : [];
    for (const f of fields) {
      if (!f.name?.trim()) continue;
      const isSub =
        subscribedStoreFieldKeys.has(`${store.id}:${f.name}`) ||
        subscribedStoreFieldKeys.has(`field:${f.id}`);
      if (isSub) continue;
      pushDataOption({
        id: `store:${store.id}:${f.id || f.name}`,
        stateName: f.name,
        label: `${storeName}.${f.name}${f.type ? ` : ${f.type}` : ""}`,
        group: "Store Fields",
        sourceType: "store",
        storeId: store.id,
        storeName,
        fieldId: f.id,
        fieldType: f.type,
        defaultValue: f.defaultValue,
        alreadySubscribed: false,
      });
    }
  }

  // 3. Accessible HookNodes (App scope or matching Zone scope)
  const pageZoneId = resolvePageZoneId(pageNode, webAppNode, allEdges);
  const hookNodes = allNodes.filter((n) => {
    if (n.type !== "hook") return false;
    const matchesWebApp =
      !n.data?.targetWebAppId || !webAppNode || n.data.targetWebAppId === webAppNode.id;
    if (!matchesWebApp) return false;
    const scope: HookScope = n.data?.scope === "app" ? "app" : "zone";
    if (scope === "app") return true;
    return Boolean(pageZoneId && n.data?.zoneId === pageZoneId);
  });

  for (const hn of hookNodes) {
    const scope: "app" | "zone" = hn.data?.scope === "app" ? "app" : "zone";
    const hookLabel = String(hn.data?.label || (scope === "app" ? "App Hooks" : "Zone Hooks"));
    const items: HookItem[] = Array.isArray(hn.data?.reactHooks)
      ? (hn.data.reactHooks as HookItem[])
      : [];
    for (const item of items) {
      if (!item.name?.trim()) continue;
      if (subscribedHookKeys.has(`${hn.id}:${item.id}`)) continue;
      pushDataOption({
        id: `hook:${hn.id}:${item.id}`,
        stateName: item.name,
        label: `${item.name}${item.valueType ? ` : ${item.valueType}` : ""} (${scope} hook · ${hookLabel})`,
        group: "App & Zone Hooks",
        sourceType: "local",
        hookNodeId: hn.id,
        hookId: item.id,
        hookName: hookLabel,
        hookScope: scope,
        hookType: item.hookType,
        fieldType: item.valueType,
        defaultValue: item.initialValue,
        alreadySubscribed: false,
      });
    }
  }

  // 4. Route pathParams & queryParams from WebPageNode
  const routeParams: StudioCatalogRouteParam[] = [];
  const pathParams: Parameter[] = Array.isArray(pageNode.data?.pathParams)
    ? (pageNode.data.pathParams as Parameter[])
    : [];
  const queryParams: Parameter[] = Array.isArray(pageNode.data?.queryParams)
    ? (pageNode.data.queryParams as Parameter[])
    : [];
  for (const p of pathParams) {
    if (p.name?.trim()) {
      routeParams.push({
        source: "param",
        key: p.name.trim(),
        label: `params.${p.name.trim()}`,
      });
    }
  }
  for (const q of queryParams) {
    if (q.name?.trim()) {
      routeParams.push({
        source: "query",
        key: q.name.trim(),
        label: `query.${q.name.trim()}`,
      });
    }
  }

  // 5. Callable Actions scoped strictly to the enclosing section
  const actions: StudioCatalogActionItem[] = [];
  for (const sec of scopedSections) {
    const secName = sec.name || "Section";
    for (const act of sec.actions || []) {
      if (!act.id?.trim()) continue;
      actions.push({
        id: act.id,
        name: act.name || act.event || act.id,
        event: act.event || "click",
        sectionId: sec.id,
        sectionName: secName,
        stepCount: act.actionSteps?.length || 0,
      });
    }
  }

  // 6. Setters from subscribed states + store fields
  const setters: StudioCatalogSetterItem[] = [];
  const seenSetters = new Set<string>();
  for (const opt of dataOptions) {
    const setterKey = `${opt.storeName || "local"}:${opt.stateName}`;
    if (seenSetters.has(setterKey)) continue;
    seenSetters.add(setterKey);
    setters.push({
      id: setterKey,
      stateName: opt.stateName,
      storeName: opt.storeName,
      label: opt.storeName
        ? `${opt.storeName}.set${opt.stateName.charAt(0).toUpperCase() + opt.stateName.slice(1)}`
        : `set${opt.stateName.charAt(0).toUpperCase() + opt.stateName.slice(1)}`,
    });
  }

  return {
    dataOptions,
    routeParams,
    actions,
    setters,
    overlays: collectOverlayNodes(studioRoot),
    pages: appRouterEntries.filter((e) => e.kind === "page"),
  };
}
