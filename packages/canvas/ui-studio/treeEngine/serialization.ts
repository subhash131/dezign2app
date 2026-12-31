import type {
  CustomStudioComponent,
  ThemeDesignTokens,
} from "../../types/web-app";
import type {
  StudioChildrenSlotNode,
  StudioChildrenSlotRecord,
  StudioComponentNode,
  StudioComponentRecord,
  StudioFrameNode,
  StudioFrameRecord,
  StudioNode,
  StudioNodeRecord,
  StudioNodeRecordBase,
} from "../../types/studio";

export interface StudioDocumentRecord {
  nodeId: string;
  docType?: "page" | "webapp";
  studioSchemaVersion: number;
  studioRoot?: StudioFrameNode;
  rootNodeId?: string;
  layoutScope?: "root" | "route-group" | "segment";
  customComponents?: CustomStudioComponent[];
  themeTokens?: ThemeDesignTokens;
  updatedAt?: number;
}

export interface StudioNodeRowLike extends StudioNodeRecordBase {
  nodeType: string;
  frameLayout?: StudioFrameRecord["frameLayout"];
  renderMode?: StudioFrameRecord["renderMode"];
  htmlTag?: StudioFrameRecord["htmlTag"];
  sectionId?: string;
  suspenseFallback?: string;
  animateRouteTransitions?: boolean;
  componentType?: string;
  variant?: string;
  placeholder?: string;
  description?: string;
  valueStateName?: string;
  valueStateId?: string;
  valueSourceType?: "store" | "local";
  valueStoreName?: string;
  disabledStateName?: string;
  disabledStoreName?: string;
  loadingStateName?: string;
  loadingStoreName?: string;
  triggerEvent?: string;
  actionId?: string;
  actionName?: string;
  propMappings?: StudioComponentRecord["propMappings"];
  bindings?: StudioComponentRecord["bindings"];
  collectionConfig?: StudioComponentRecord["collectionConfig"];
  eventBindings?: StudioComponentRecord["eventBindings"];
  interactionKind?: StudioComponentRecord["interactionKind"];
  overlayConfig?: StudioComponentRecord["overlayConfig"];
  expandableConfig?: StudioComponentRecord["expandableConfig"];
  customComponentId?: string;
  href?: string;
  src?: string;
  alt?: string;
}

/**
 * Hydrates raw `webpage_studio_documents` and `webpage_studio_nodes` rows
 * into a nodeId-indexed map of StudioDocumentRecord.
 */
export function buildStudioDocsMap(
  dbStudioDocs?: StudioDocumentRecord[] | null,
  dbStudioNodes?: StudioNodeRowLike[] | null,
): Record<string, StudioDocumentRecord> {
  const nodesByPage = new Map<string, StudioNodeRecord[]>();
  if (Array.isArray(dbStudioNodes)) {
    for (const row of dbStudioNodes) {
      let record: StudioNodeRecord | null = null;
      if (row.nodeType === "frame" && row.frameLayout) {
        record = {
          ...row,
          nodeType: "frame",
          frameLayout: row.frameLayout,
        };
      } else if (row.nodeType === "children-slot") {
        record = {
          ...row,
          nodeType: "children-slot",
        };
      } else if (row.nodeType === "component" && row.componentType) {
        record = {
          ...row,
          nodeType: "component",
          componentType: row.componentType as StudioComponentRecord["componentType"],
        };
      }
      if (!record) continue;
      const list = nodesByPage.get(row.pageNodeId) ?? [];
      list.push(record);
      nodesByPage.set(row.pageNodeId, list);
    }
  }

  const merged: Record<string, StudioDocumentRecord> = {};
  if (Array.isArray(dbStudioDocs)) {
    for (const doc of dbStudioDocs) {
      const pageRecords = nodesByPage.get(doc.nodeId) ?? [];
      const hydratedRoot =
        pageRecords.length > 0
          ? (hydrateStudioTreeFromRecords(pageRecords) ?? undefined)
          : undefined;
      merged[doc.nodeId] = {
        nodeId: doc.nodeId,
        docType: doc.docType,
        studioSchemaVersion: doc.studioSchemaVersion,
        studioRoot: hydratedRoot ?? doc.studioRoot,
        layoutScope: doc.layoutScope,
        customComponents: doc.customComponents,
        themeTokens: doc.themeTokens,
        updatedAt: doc.updatedAt,
      };
    }
  }

  for (const [pageId, pageRecords] of nodesByPage.entries()) {
    if (!merged[pageId] && pageRecords.length > 0) {
      const hydratedRoot = hydrateStudioTreeFromRecords(pageRecords);
      if (hydratedRoot) {
        merged[pageId] = {
          nodeId: pageId,
          docType: "page",
          studioSchemaVersion: 2,
          studioRoot: hydratedRoot,
          updatedAt: 0,
        };
      }
    }
  }

  return merged;
}

/**
 * Flattens a hierarchical StudioFrameNode tree into individual typed node records
 * for normalized database storage. Grouped/container nodes carry `childrenIds`,
 * while leaf nodes with no children omit `childrenIds`.
 */
export function flattenStudioTreeToRecords(
  pageNodeId: string,
  root: StudioFrameNode,
): StudioNodeRecord[] {
  const records: StudioNodeRecord[] = [];

  const visit = (
    node: StudioNode,
    parentId: string | undefined,
    slotKey: string | undefined,
    order: number,
  ) => {
    const baseFields = {
      pageNodeId,
      nodeId: node.id,
      ...(parentId !== undefined ? { parentId } : {}),
      ...(slotKey !== undefined ? { slotKey } : {}),
      order,
      name: node.name,
      ...(node.label !== undefined ? { label: node.label } : {}),
      ...(node.locked !== undefined ? { locked: node.locked } : {}),
      ...(node.hidden !== undefined ? { hidden: node.hidden } : {}),
      ...(node.linkTo !== undefined ? { linkTo: node.linkTo } : {}),
      ...(node.repeat !== undefined ? { repeat: node.repeat } : {}),
      layout: node.layout,
      ...(node.responsive !== undefined ? { responsive: node.responsive } : {}),
      ...(node.style !== undefined ? { style: node.style } : {}),
      ...(node.motionPreset !== undefined ? { motionPreset: node.motionPreset } : {}),
      ...(node.visibilityRule !== undefined ? { visibilityRule: node.visibilityRule } : {}),
      ...(node.stackTier !== undefined ? { stackTier: node.stackTier } : {}),
      ...(node.zOrder !== undefined ? { zOrder: node.zOrder } : {}),
      ...(node.dataset !== undefined ? { dataset: node.dataset } : {}),
    };

    if (node.nodeType === "frame") {
      const childrenIds = node.children.map((c) => c.id);
      const record: StudioFrameRecord = {
        ...baseFields,
        nodeType: "frame",
        frameLayout: node.frameLayout,
        ...(childrenIds.length > 0 ? { childrenIds } : {}),
        ...(node.renderMode !== undefined ? { renderMode: node.renderMode } : {}),
        ...(node.htmlTag !== undefined ? { htmlTag: node.htmlTag } : {}),
        ...(node.sectionId !== undefined ? { sectionId: node.sectionId } : {}),
        ...(node.eventBindings !== undefined ? { eventBindings: node.eventBindings } : {}),
      };
      records.push(record);
      node.children.forEach((child, idx) => visit(child, node.id, undefined, idx));
      return;
    }

    if (node.nodeType === "children-slot") {
      const record: StudioChildrenSlotRecord = {
        ...baseFields,
        nodeType: "children-slot",
        ...(node.suspenseFallback !== undefined ? { suspenseFallback: node.suspenseFallback } : {}),
        ...(node.animateRouteTransitions !== undefined
          ? { animateRouteTransitions: node.animateRouteTransitions }
          : {}),
        ...(node.frameLayout !== undefined ? { frameLayout: node.frameLayout } : {}),
        ...(node.renderMode !== undefined ? { renderMode: node.renderMode } : {}),
        ...(node.htmlTag !== undefined ? { htmlTag: node.htmlTag } : {}),
      };
      records.push(record);
      return;
    }

    const slotEntries = node.slots ? Object.entries(node.slots) : [];
    const slotChildrenIds = slotEntries.map(([, slotFrame]) => slotFrame.id);
    const compRecord: StudioComponentRecord = {
      ...baseFields,
      nodeType: "component",
      componentType: node.componentType,
      ...(slotChildrenIds.length > 0 ? { childrenIds: slotChildrenIds } : {}),
      ...(node.frameLayout !== undefined ? { frameLayout: node.frameLayout } : {}),
      ...(node.renderMode !== undefined ? { renderMode: node.renderMode } : {}),
      ...(node.htmlTag !== undefined ? { htmlTag: node.htmlTag } : {}),
      ...(node.variant !== undefined ? { variant: node.variant } : {}),
      ...(node.placeholder !== undefined ? { placeholder: node.placeholder } : {}),
      ...(node.description !== undefined ? { description: node.description } : {}),
      ...(node.valueStateName !== undefined ? { valueStateName: node.valueStateName } : {}),
      ...(node.valueStateId !== undefined ? { valueStateId: node.valueStateId } : {}),
      ...(node.valueSourceType !== undefined ? { valueSourceType: node.valueSourceType } : {}),
      ...(node.valueStoreName !== undefined ? { valueStoreName: node.valueStoreName } : {}),
      ...(node.disabledStateName !== undefined ? { disabledStateName: node.disabledStateName } : {}),
      ...(node.disabledStoreName !== undefined ? { disabledStoreName: node.disabledStoreName } : {}),
      ...(node.loadingStateName !== undefined ? { loadingStateName: node.loadingStateName } : {}),
      ...(node.loadingStoreName !== undefined ? { loadingStoreName: node.loadingStoreName } : {}),
      ...(node.triggerEvent !== undefined ? { triggerEvent: node.triggerEvent } : {}),
      ...(node.actionId !== undefined ? { actionId: node.actionId } : {}),
      ...(node.actionName !== undefined ? { actionName: node.actionName } : {}),
      ...(node.propMappings !== undefined ? { propMappings: node.propMappings } : {}),
      ...(node.bindings !== undefined ? { bindings: node.bindings } : {}),
      ...(node.collectionConfig !== undefined ? { collectionConfig: node.collectionConfig } : {}),
      ...(node.eventBindings !== undefined ? { eventBindings: node.eventBindings } : {}),
      ...(node.interactionKind !== undefined ? { interactionKind: node.interactionKind } : {}),
      ...(node.overlayConfig !== undefined ? { overlayConfig: node.overlayConfig } : {}),
      ...(node.expandableConfig !== undefined ? { expandableConfig: node.expandableConfig } : {}),
      ...(node.customComponentId !== undefined ? { customComponentId: node.customComponentId } : {}),
      ...(node.href !== undefined ? { href: node.href } : {}),
      ...(node.src !== undefined ? { src: node.src } : {}),
      ...(node.alt !== undefined ? { alt: node.alt } : {}),
    };
    records.push(compRecord);

    slotEntries.forEach(([key, slotFrame], idx) => {
      visit(slotFrame, node.id, key, idx);
    });
  };

  visit(root, undefined, undefined, 0);
  return records;
}

/**
 * Reconstructs a StudioFrameNode tree from flat StudioNodeRecord rows.
 */
export function hydrateStudioTreeFromRecords(
  records: ReadonlyArray<StudioNodeRecord>,
): StudioFrameNode | null {
  if (records.length === 0) return null;

  const byId = new Map<string, StudioNodeRecord>();
  const childrenByParent = new Map<string, StudioNodeRecord[]>();
  let rootRecord: StudioFrameRecord | null = null;

  for (const rec of records) {
    byId.set(rec.nodeId, rec);
    if (!rec.parentId && rec.nodeType === "frame" && !rootRecord) {
      rootRecord = rec;
    }
    if (rec.parentId) {
      const bucket = childrenByParent.get(rec.parentId) ?? [];
      bucket.push(rec);
      childrenByParent.set(rec.parentId, bucket);
    }
  }

  if (!rootRecord) return null;

  const buildOrderedChildren = (parentRecord: StudioNodeRecord): StudioNodeRecord[] => {
    const bucket = childrenByParent.get(parentRecord.nodeId) ?? [];
    if (parentRecord.childrenIds && parentRecord.childrenIds.length > 0) {
      const orderIndex = new Map<string, number>();
      parentRecord.childrenIds.forEach((id, idx) => orderIndex.set(id, idx));
      return [...bucket].sort((a, b) => {
        const ai = orderIndex.get(a.nodeId);
        const bi = orderIndex.get(b.nodeId);
        if (ai !== undefined && bi !== undefined) return ai - bi;
        if (ai !== undefined) return -1;
        if (bi !== undefined) return 1;
        return a.order - b.order;
      });
    }
    return [...bucket].sort((a, b) => a.order - b.order);
  };

  const toBase = (rec: StudioNodeRecord) => ({
    id: rec.nodeId,
    name: rec.name,
    ...(rec.label !== undefined ? { label: rec.label } : {}),
    ...(rec.locked !== undefined ? { locked: rec.locked } : {}),
    ...(rec.hidden !== undefined ? { hidden: rec.hidden } : {}),
    ...(rec.linkTo !== undefined ? { linkTo: rec.linkTo } : {}),
    ...(rec.repeat !== undefined ? { repeat: rec.repeat } : {}),
    layout: rec.layout,
    ...(rec.responsive !== undefined ? { responsive: rec.responsive } : {}),
    ...(rec.style !== undefined ? { style: rec.style } : {}),
    ...(rec.motionPreset !== undefined ? { motionPreset: rec.motionPreset } : {}),
    ...(rec.visibilityRule !== undefined ? { visibilityRule: rec.visibilityRule } : {}),
    ...(rec.stackTier !== undefined ? { stackTier: rec.stackTier } : {}),
    ...(rec.zOrder !== undefined ? { zOrder: rec.zOrder } : {}),
    ...(rec.dataset !== undefined ? { dataset: rec.dataset } : {}),
  });

  const hydrateFrame = (rec: StudioFrameRecord): StudioFrameNode => {
    const childRecs = buildOrderedChildren(rec);
    const children: StudioNode[] = childRecs.map((c) => hydrateNode(c));
    return {
      ...toBase(rec),
      nodeType: "frame",
      frameLayout: rec.frameLayout,
      children,
      ...(rec.renderMode !== undefined ? { renderMode: rec.renderMode } : {}),
      ...(rec.htmlTag !== undefined ? { htmlTag: rec.htmlTag } : {}),
      ...(rec.sectionId !== undefined ? { sectionId: rec.sectionId } : {}),
      // Preserve slotKey across DB hydration so slot containers stay protected from deletion.
      ...(rec.slotKey !== undefined ? { slotKey: rec.slotKey } : {}),
      ...(rec.eventBindings !== undefined ? { eventBindings: rec.eventBindings } : {}),
    };
  };

  const hydrateNode = (rec: StudioNodeRecord): StudioNode => {
    if (rec.nodeType === "frame") {
      return hydrateFrame(rec);
    }
    if (rec.nodeType === "children-slot") {
      const slotNode: StudioChildrenSlotNode = {
        ...toBase(rec),
        nodeType: "children-slot",
        ...(rec.suspenseFallback !== undefined ? { suspenseFallback: rec.suspenseFallback } : {}),
        ...(rec.animateRouteTransitions !== undefined
          ? { animateRouteTransitions: rec.animateRouteTransitions }
          : {}),
        ...(rec.frameLayout !== undefined ? { frameLayout: rec.frameLayout } : {}),
        ...(rec.renderMode !== undefined ? { renderMode: rec.renderMode } : {}),
        ...(rec.htmlTag !== undefined ? { htmlTag: rec.htmlTag } : {}),
      };
      return slotNode;
    }

    const slotRecs = buildOrderedChildren(rec);
    const slots: Record<string, StudioFrameNode> = {};
    for (const slotRec of slotRecs) {
      if (slotRec.nodeType === "frame" && slotRec.slotKey) {
        slots[slotRec.slotKey] = hydrateFrame(slotRec);
      }
    }

    const compNode: StudioComponentNode = {
      ...toBase(rec),
      nodeType: "component",
      componentType: rec.componentType,
      ...(Object.keys(slots).length > 0 ? { slots } : {}),
      ...(rec.frameLayout !== undefined ? { frameLayout: rec.frameLayout } : {}),
      ...(rec.renderMode !== undefined ? { renderMode: rec.renderMode } : {}),
      ...(rec.htmlTag !== undefined ? { htmlTag: rec.htmlTag } : {}),
      ...(rec.variant !== undefined ? { variant: rec.variant } : {}),
      ...(rec.placeholder !== undefined ? { placeholder: rec.placeholder } : {}),
      ...(rec.description !== undefined ? { description: rec.description } : {}),
      ...(rec.valueStateName !== undefined ? { valueStateName: rec.valueStateName } : {}),
      ...(rec.valueStateId !== undefined ? { valueStateId: rec.valueStateId } : {}),
      ...(rec.valueSourceType !== undefined ? { valueSourceType: rec.valueSourceType } : {}),
      ...(rec.valueStoreName !== undefined ? { valueStoreName: rec.valueStoreName } : {}),
      ...(rec.disabledStateName !== undefined ? { disabledStateName: rec.disabledStateName } : {}),
      ...(rec.disabledStoreName !== undefined ? { disabledStoreName: rec.disabledStoreName } : {}),
      ...(rec.loadingStateName !== undefined ? { loadingStateName: rec.loadingStateName } : {}),
      ...(rec.loadingStoreName !== undefined ? { loadingStoreName: rec.loadingStoreName } : {}),
      ...(rec.triggerEvent !== undefined ? { triggerEvent: rec.triggerEvent } : {}),
      ...(rec.actionId !== undefined ? { actionId: rec.actionId } : {}),
      ...(rec.actionName !== undefined ? { actionName: rec.actionName } : {}),
      ...(rec.propMappings !== undefined ? { propMappings: rec.propMappings } : {}),
      ...(rec.bindings !== undefined ? { bindings: rec.bindings } : {}),
      ...(rec.collectionConfig !== undefined ? { collectionConfig: rec.collectionConfig } : {}),
      ...(rec.eventBindings !== undefined ? { eventBindings: rec.eventBindings } : {}),
      ...(rec.interactionKind !== undefined ? { interactionKind: rec.interactionKind } : {}),
      ...(rec.overlayConfig !== undefined ? { overlayConfig: rec.overlayConfig } : {}),
      ...(rec.expandableConfig !== undefined ? { expandableConfig: rec.expandableConfig } : {}),
      ...(rec.customComponentId !== undefined ? { customComponentId: rec.customComponentId } : {}),
      ...(rec.href !== undefined ? { href: rec.href } : {}),
      ...(rec.src !== undefined ? { src: rec.src } : {}),
      ...(rec.alt !== undefined ? { alt: rec.alt } : {}),
    };
    return compNode;
  };

  return hydrateFrame(rootRecord);
}
