import { parseSectionComponentInHandle } from "../handles";

export interface OrphanHealSectionLike {
  id: string;
  stateObjects?: Array<{ id: string }>;
  actions?: Array<{ id: string }>;
  componentBindings?: Array<{
    id: string;
    elements?: Array<{ id: string }>;
  }>;
}

export interface OrphanHealNodeData {
  sections?: OrphanHealSectionLike[];
  events?: Array<{ id: string }>;
  realtimeConnections?: Array<{ id: string }>;
  websocketListeners?: Array<{ id: string }>;
  fields?: Array<{ id: string }>;
  actions?: Array<{ id: string; targetFieldId?: string }>;
  types?: Array<{ id: string; name?: string }>;
  reactHooks?: Array<{ id: string }>;
}

export interface OrphanHealNodeLike {
  id: string;
  type?: string;
  data?: OrphanHealNodeData;
}

export interface OrphanHealEdgeLike {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  type?: string;
}

export interface OrphanHealResult<
  N extends OrphanHealNodeLike = OrphanHealNodeLike,
  E extends OrphanHealEdgeLike = OrphanHealEdgeLike,
> {
  changed: boolean;
  nodes: N[];
  edges: E[];
  orphanedEdgeIds: string[];
}

/**
 * Pure detector & healer for orphaned edges connected to `webPage`, `state_store`,
 * or `types` nodes whose target/source row handles no longer exist in `node.data`.
 */
export function findAndRemoveOrphanedGraphEdges<
  N extends OrphanHealNodeLike = OrphanHealNodeLike,
  E extends OrphanHealEdgeLike = OrphanHealEdgeLike,
>({
  nodes,
  edges,
}: {
  nodes: readonly N[];
  edges: readonly E[];
}): OrphanHealResult<N, E> {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const orphanedEdgeIds: string[] = [];
  const orphanedSet = new Set<string>();

  for (const edge of edges) {
    if (!edge) continue;

    const sourceNode = nodeMap.get(edge.source);
    const targetNode = nodeMap.get(edge.target);
    if (!sourceNode || !targetNode) {
      orphanedSet.add(edge.id);
      orphanedEdgeIds.push(edge.id);
      continue;
    }

    // 1. Target handle section-state-in-* (WebPage)
    if (edge.targetHandle?.startsWith("section-state-in-")) {
      if (targetNode.type !== "webPage") {
        orphanedSet.add(edge.id);
        orphanedEdgeIds.push(edge.id);
        continue;
      }
      const sections = targetNode.data?.sections || [];
      const handleExists = sections.some((sec) =>
        (sec.stateObjects || []).some(
          (st) => edge.targetHandle === `section-state-in-${sec.id}-${st.id}`,
        ),
      );
      if (!handleExists) {
        orphanedSet.add(edge.id);
        orphanedEdgeIds.push(edge.id);
        continue;
      }
    }

    // 1B. Target handle component-in:* (WebPage UI component value binding)
    const parsedCompHandle = parseSectionComponentInHandle(edge.targetHandle);
    if (parsedCompHandle) {
      if (targetNode.type !== "webPage") {
        orphanedSet.add(edge.id);
        orphanedEdgeIds.push(edge.id);
        continue;
      }
      const sections = targetNode.data?.sections || [];
      const matchedSec = sections.find((sec) => sec.id === parsedCompHandle.sectionId);
      const matchedComp = matchedSec?.componentBindings?.find(
        (comp) => comp.id === parsedCompHandle.componentId,
      );
      const handleExists = Boolean(
        matchedComp &&
          (!parsedCompHandle.elementId ||
            (matchedComp.elements || []).some(
              (el) => el.id === parsedCompHandle.elementId,
            )),
      );
      if (!handleExists) {
        orphanedSet.add(edge.id);
        orphanedEdgeIds.push(edge.id);
        continue;
      }
    }

    // 2. Target handle store-field-in-* (StateStore)
    if (edge.targetHandle?.startsWith("store-field-in-")) {
      if (targetNode.type !== "state_store") {
        orphanedSet.add(edge.id);
        orphanedEdgeIds.push(edge.id);
        continue;
      }
      const fieldId = edge.targetHandle.replace("store-field-in-", "");
      const fields = targetNode.data?.fields || [];
      if (!fields.some((f) => f.id === fieldId)) {
        orphanedSet.add(edge.id);
        orphanedEdgeIds.push(edge.id);
        continue;
      }
    }

    // 3. Source handle store-field-out-* (StateStore)
    if (edge.sourceHandle?.startsWith("store-field-out-")) {
      if (sourceNode.type !== "state_store") {
        orphanedSet.add(edge.id);
        orphanedEdgeIds.push(edge.id);
        continue;
      }
      const fieldId = edge.sourceHandle.replace("store-field-out-", "");
      const fields = sourceNode.data?.fields || [];
      if (!fields.some((f) => f.id === fieldId)) {
        orphanedSet.add(edge.id);
        orphanedEdgeIds.push(edge.id);
        continue;
      }
    }

    // 4. Specific manipulator handles on StateStore
    if (
      edge.targetHandle &&
      (edge.targetHandle.startsWith("setter-in-") ||
        edge.targetHandle.startsWith("append-in-") ||
        edge.targetHandle.startsWith("pop-in-") ||
        edge.targetHandle.startsWith("mutate-in-") ||
        edge.targetHandle.startsWith("store-action-in-"))
    ) {
      if (targetNode.type === "state_store") {
        const fieldOrActId = edge.targetHandle.replace(
          /^(?:setter-in-left-|setter-in-|append-in-left-|append-in-|pop-in-left-|pop-in-|mutate-in-left-|mutate-in-|store-action-in-left-|store-action-in-)/,
          "",
        );
        const fields = targetNode.data?.fields || [];
        const actions = targetNode.data?.actions || [];
        const exists =
          fields.some((f) => f.id === fieldOrActId) ||
          actions.some((a) => a.id === fieldOrActId || a.targetFieldId === fieldOrActId);
        if (!exists) {
          orphanedSet.add(edge.id);
          orphanedEdgeIds.push(edge.id);
          continue;
        }
      }
    }

    // 5. Source handle type-out-* (TypesNode)
    if (edge.sourceHandle?.startsWith("type-out-") && sourceNode.type === "types") {
      const typeId = edge.sourceHandle.replace("type-out-", "");
      const typesList = sourceNode.data?.types || [];
      if (!typesList.some((t) => t.id === typeId || t.name === typeId)) {
        orphanedSet.add(edge.id);
        orphanedEdgeIds.push(edge.id);
        continue;
      }
    }

    // 6. Per-row hook-out-* / hook-in-* (HooksNode)
    if (edge.sourceHandle?.startsWith("hook-out-")) {
      const hookId = edge.sourceHandle.slice("hook-out-".length);
      if (sourceNode.type !== "hook" || !(sourceNode.data?.reactHooks || []).some((h) => h.id === hookId)) {
        orphanedSet.add(edge.id);
        orphanedEdgeIds.push(edge.id);
        continue;
      }
    }
    if (edge.targetHandle?.startsWith("hook-in-")) {
      const hookId = edge.targetHandle.slice("hook-in-".length);
      if (targetNode.type !== "hook" || !(targetNode.data?.reactHooks || []).some((h) => h.id === hookId)) {
        orphanedSet.add(edge.id);
        orphanedEdgeIds.push(edge.id);
        continue;
      }
    }

    // 6. Inbound action & WebSocket listener handles on WebPage
    if (
      edge.targetHandle &&
      /^(?:event-in-|action-in-|pageload-in-|mount-in-|onmount-in-|unmount-in-|interval-in-|effect-in-|sse-in-|websocket-in-|ws-in-|ws-client-listen-in-|webrtc-in-)/.test(
        edge.targetHandle,
      )
    ) {
      if (targetNode.type === "webPage") {
        const actionId = edge.targetHandle.replace(
          /^(?:event-in-|action-in-|pageload-in-|mount-in-|onmount-in-|unmount-in-|interval-in-|effect-in-|sse-in-|websocket-in-|ws-in-|ws-client-listen-in-|webrtc-in-)/,
          "",
        );
        const sections = targetNode.data?.sections || [];
        const legacyEvents = targetNode.data?.events || [];
        const websocketListeners = targetNode.data?.websocketListeners || [];
        const actionExists =
          sections.some((sec) => (sec.actions || []).some((act) => act.id === actionId)) ||
          legacyEvents.some((act) => act.id === actionId) ||
          websocketListeners.some((wl) => wl.id === actionId);
        if (!actionExists) {
          orphanedSet.add(edge.id);
          orphanedEdgeIds.push(edge.id);
          continue;
        }
      }
    }

    // 7. Outgoing action handles on WebPage (events-*)
    if (edge.sourceHandle?.startsWith("events-") && sourceNode.type === "webPage") {
      const actionId = edge.sourceHandle.replace(/^events-/, "");
      const sections = sourceNode.data?.sections || [];
      const legacyEvents = sourceNode.data?.events || [];
      const actionExists =
        sections.some((sec) => (sec.actions || []).some((act) => act.id === actionId)) ||
        legacyEvents.some((act) => act.id === actionId);
      if (!actionExists) {
        orphanedSet.add(edge.id);
        orphanedEdgeIds.push(edge.id);
        continue;
      }
    }

    // 8. Inbound realtime handle on WebPage (rtc-in-* / rtc-right-in-*)
    if (
      edge.targetHandle &&
      (edge.targetHandle.startsWith("rtc-in-") || edge.targetHandle.startsWith("rtc-right-in-"))
    ) {
      if (edge.type === "page-reference") {
        continue;
      }
      if (targetNode.type === "webPage") {
        const rtcId = edge.targetHandle.replace(/^(?:rtc-in-|rtc-right-in-)/, "");
        const rtcs = targetNode.data?.realtimeConnections || [];
        if (!rtcs.some((c) => c.id === rtcId)) {
          orphanedSet.add(edge.id);
          orphanedEdgeIds.push(edge.id);
          continue;
        }
      }
    }

    // 9. Outgoing realtime handle on WebPage (rtc-out-*) — strictly for realtimeConnections
    if (edge.sourceHandle?.startsWith("rtc-out-") && sourceNode.type === "webPage") {
      const rtcId = edge.sourceHandle.replace(/^rtc-out-/, "");
      const rtcs = sourceNode.data?.realtimeConnections || [];
      if (!rtcs.some((c) => c.id === rtcId)) {
        orphanedSet.add(edge.id);
        orphanedEdgeIds.push(edge.id);
        continue;
      }
    }

    // 10. Outgoing WebSocket listener handle on WebPage (ws-client-listen-out-*)
    if (
      edge.sourceHandle?.startsWith("ws-client-listen-out-") &&
      sourceNode.type === "webPage"
    ) {
      const wlId = edge.sourceHandle.replace(/^ws-client-listen-out-/, "");
      const wls = sourceNode.data?.websocketListeners || [];
      if (!wls.some((wl) => wl.id === wlId)) {
        orphanedSet.add(edge.id);
        orphanedEdgeIds.push(edge.id);
        continue;
      }
    }
  }

  return {
    changed: orphanedEdgeIds.length > 0,
    nodes: [...nodes],
    edges: edges.filter((e) => !orphanedSet.has(e.id)),
    orphanedEdgeIds,
  };
}
