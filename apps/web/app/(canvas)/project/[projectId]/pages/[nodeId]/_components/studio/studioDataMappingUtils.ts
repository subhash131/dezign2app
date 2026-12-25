import {
  getPrimitiveBindingSchema,
  type PageSection,
  type StudioComponentNode,
  type StudioFrameNode,
  type StudioNode,
  type UIEventItem,
} from "@workspace/canvas";

export interface StudioElementOption {
  node: StudioNode;
  id: string;
  label: string;
  tag: string;
  sectionId: string | null;
  sectionName: string | null;
  depth: number;
  isInteractive: boolean;
}

export interface MappingPropOption {
  key: string;
  label: string;
}

export interface ExistingElementMapping {
  node: StudioNode;
  elementLabel: string;
  elementTag: string;
  propKey: string;
  propLabel: string;
  fieldPath?: string;
}

export interface ExistingLoopItemMapping {
  node: StudioComponentNode;
  elementLabel: string;
  elementTag: string;
  propKey: string;
  propLabel: string;
  itemAlias: string;
  fieldPath?: string;
  useIndex?: boolean;
}

export interface LoopItemBindableElement {
  node: StudioComponentNode;
  id: string;
  label: string;
  tag: string;
  props: MappingPropOption[];
}

export interface NodeHeaderMappingChip {
  key: string;
  propName: string;
  targetName: string;
}

/**
 * Summarizes all state, prop, visibility, repeat, and event mappings configured
 * on a StudioNode for compact display inside the canvas hover/selection header pill.
 */
export function getNodeMappingChips(node: StudioNode): NodeHeaderMappingChip[] {
  const chips: NodeHeaderMappingChip[] = [];
  const seen = new Set<string>();
  const pushChip = (key: string, propName: string, targetName: string) => {
    if (!propName || !targetName || seen.has(key)) return;
    seen.add(key);
    chips.push({ key, propName, targetName });
  };

  if (node.nodeType === "component") {
    if (node.bindings) {
      for (const [propKey, src] of Object.entries(node.bindings)) {
        if (!src || src.kind === "static") continue;
        const baseStateTarget =
          src.kind === "state"
            ? src.storeName
              ? `${src.storeName}.${src.stateName}`
              : src.stateName
            : undefined;
        const target =
          src.kind === "state"
            ? src.fieldPath
              ? /^\d+/.test(src.fieldPath)
                ? `${baseStateTarget}[${src.fieldPath.replace(/^(\d+)/, "$1]")}`
                : `${baseStateTarget}.${src.fieldPath}`
              : baseStateTarget
            : src.kind === "loopItem"
              ? src.fieldPath
                ? `${src.itemAlias}.${src.fieldPath}`
                : src.itemAlias
              : src.kind === "route"
                ? `${src.source}.${src.key}`
                : src.expr;
        if (target) pushChip(`prop:${propKey}`, propKey, target);
      }
    }

    if (node.valueStateName && !seen.has("prop:value")) {
      const target = node.valueStoreName
        ? `${node.valueStoreName}.${node.valueStateName}`
        : node.valueStateName;
      pushChip("prop:value", "value", target);
    }
    if (node.disabledStateName && !seen.has("prop:disabled")) {
      pushChip("prop:disabled", "disabled", node.disabledStateName);
    }
    if (node.loadingStateName && !seen.has("prop:loading")) {
      pushChip("prop:loading", "loading", node.loadingStateName);
    }
    if (
      node.propMappings?.labelMode === "store_var" &&
      node.propMappings.labelBinding &&
      !seen.has("prop:label")
    ) {
      pushChip("prop:label", "label", node.propMappings.labelBinding);
    }

    if (node.propMappings?.extraProps) {
      for (const [extraKey, ep] of Object.entries(node.propMappings.extraProps)) {
        if ((ep.mode === "store_var" || ep.mode === "expression") && ep.value) {
          pushChip(`extra:${extraKey}`, extraKey, ep.value);
        }
      }
    }

    if (node.eventBindings) {
      for (const [evName, eb] of Object.entries(node.eventBindings)) {
        const target =
          eb.targetKind === "action"
            ? eb.actionName || eb.actionId
            : eb.targetKind === "setter"
              ? eb.setterStateName
              : eb.targetKind === "navigate"
                ? eb.navigateTo
                : eb.overlayNodeId;
        if (target) pushChip(`event:${evName}`, `on:${evName}`, target);
      }
    } else if (node.actionId || node.actionName) {
      const ev = node.triggerEvent || "click";
      pushChip(`event:${ev}`, `on:${ev}`, node.actionName || node.actionId || "action");
    }

    if (node.componentType === "chat") {
      if (node.propMappings?.chatOnFetchActionName) {
        pushChip("chat:fetch", "onFetch", node.propMappings.chatOnFetchActionName);
      }
      if (node.propMappings?.chatOnSendActionName) {
        pushChip("chat:send", "onSend", node.propMappings.chatOnSendActionName);
      }
    }
  }

  if (node.visibilityRule && node.visibilityRule.mode !== "always") {
    const target = node.visibilityRule.stateName || node.visibilityRule.expression;
    if (target) pushChip("special:if", "if", target);
  }
  if (node.repeat?.enabled && node.repeat.arrayStateName) {
    pushChip("special:map", ".map", node.repeat.arrayStateName);
  }

  return chips;
}

function getNodeDisplayLabel(node: StudioNode): string {
  return (
    node.label ||
    node.name ||
    (node.nodeType === "component" ? node.componentType : "Frame")
  );
}

function getNodeTagLabel(node: StudioNode): string {
  if (node.nodeType === "component") {
    return node.componentType;
  }
  if (node.nodeType === "frame") {
    if (node.sectionId) return "section";
    return node.frameLayout?.display || "frame";
  }
  return node.nodeType;
}

function isNodeInteractive(node: StudioNode): boolean {
  if (node.nodeType !== "component") return false;
  if (node.componentType === "chat") return true;
  const schema = getPrimitiveBindingSchema(node.componentType);
  return schema.events.length > 0;
}

/**
 * Walks the studio tree and returns all bindable elements (frames & components,
 * including slot children) in visual order, annotated with their enclosing section.
 */
export function collectStudioElementOptions(
  studioRoot: StudioFrameNode,
  sections: PageSection[],
): StudioElementOption[] {
  const sectionNameById = new Map<string, string>();
  for (const sec of sections) {
    sectionNameById.set(sec.id, sec.name || "Section");
  }

  const results: StudioElementOption[] = [];

  const visit = (
    node: StudioNode,
    currentSectionId: string | null,
    depth: number,
  ) => {
    if (node.nodeType === "children-slot") return;

    const nextSectionId =
      node.nodeType === "frame" && node.sectionId
        ? node.sectionId
        : currentSectionId;

    if (node.id !== studioRoot.id) {
      results.push({
        node,
        id: node.id,
        label: getNodeDisplayLabel(node),
        tag: getNodeTagLabel(node),
        sectionId: nextSectionId,
        sectionName: nextSectionId ? sectionNameById.get(nextSectionId) ?? null : null,
        depth,
        isInteractive: isNodeInteractive(node),
      });
    }

    const childDepth = node.id === studioRoot.id ? depth : depth + 1;
    if (node.nodeType === "frame") {
      for (const child of node.children) {
        visit(child, nextSectionId, childDepth);
      }
    } else if (node.nodeType === "component" && node.slots) {
      for (const slotFrame of Object.values(node.slots)) {
        for (const child of slotFrame.children) {
          visit(child, nextSectionId, childDepth);
        }
      }
    }
  };

  visit(studioRoot, null, 0);
  return results;
}

export function getBindablePropOptionsForElement(
  node: StudioNode,
  options?: { isArray?: boolean },
): MappingPropOption[] {
  if (node.nodeType === "children-slot") return [];
  const opts: MappingPropOption[] = [];
  if (options?.isArray) {
    opts.push({ key: "special:repeat", label: "Repeat Loop (.map) · iterate items" });
  }
  if (node.nodeType === "component") {
    const schema = getPrimitiveBindingSchema(node.componentType);
    for (const prop of schema.props) {
      if (prop.kind === "enum") continue;
      opts.push({
        key: `prop:${prop.key}`,
        label: `${prop.label} (${prop.key})`,
      });
    }
    opts.push({ key: "extra:className", label: "CSS Class (className)" });
  }
  opts.push({ key: "special:visibility", label: "Conditional Visibility (if)" });
  if (!options?.isArray) {
    opts.push({ key: "special:repeat", label: "Repeat Loop (.map)" });
  }
  return opts;
}

export function collectLoopItemBindableElements(
  repeatNode: StudioNode,
): LoopItemBindableElement[] {
  const results: LoopItemBindableElement[] = [];

  const visit = (n: StudioNode) => {
    if (n.nodeType === "component") {
      const schema = getPrimitiveBindingSchema(n.componentType);
      const props: MappingPropOption[] = schema.props
        .filter((p) => p.kind !== "enum")
        .map((p) => ({
          key: p.key,
          label: `${p.label} (${p.key})`,
        }));
      if (props.length > 0) {
        results.push({
          node: n,
          id: n.id,
          label: getNodeDisplayLabel(n),
          tag: getNodeTagLabel(n),
          props,
        });
      }
      if (n.slots) {
        for (const slotFrame of Object.values(n.slots)) {
          for (const child of slotFrame.children) {
            visit(child);
          }
        }
      }
    } else if (n.nodeType === "frame") {
      for (const child of n.children) {
        visit(child);
      }
    }
  };

  visit(repeatNode);
  return results;
}

export function findExistingLoopItemMappings(
  repeatNode: StudioNode,
  itemAlias: string,
): ExistingLoopItemMapping[] {
  const mappings: ExistingLoopItemMapping[] = [];

  const visit = (n: StudioNode) => {
    if (n.nodeType === "component") {
      if (n.bindings) {
        for (const [propKey, src] of Object.entries(n.bindings)) {
          if (src?.kind === "loopItem" && (src.itemAlias || "item") === itemAlias) {
            mappings.push({
              node: n,
              elementLabel: getNodeDisplayLabel(n),
              elementTag: getNodeTagLabel(n),
              propKey,
              propLabel: propKey,
              itemAlias: src.itemAlias || itemAlias,
              fieldPath: src.fieldPath,
              useIndex: src.useIndex,
            });
          }
        }
      }
      if (n.slots) {
        for (const slotFrame of Object.values(n.slots)) {
          for (const child of slotFrame.children) {
            visit(child);
          }
        }
      }
    } else if (n.nodeType === "frame") {
      for (const child of n.children) {
        visit(child);
      }
    }
  };

  visit(repeatNode);
  return mappings;
}

export function buildBindLoopItemToElementPatch(
  node: StudioComponentNode,
  propKey: string,
  params: { itemAlias: string; fieldPath?: string; useIndex?: boolean },
): { patch: Partial<StudioComponentNode>; propLabel: string } {
  const trimmedField = params.fieldPath?.trim();
  const nextBindings = {
    ...(node.bindings || {}),
    [propKey]: params.useIndex
      ? {
          kind: "loopItem" as const,
          itemAlias: params.itemAlias || "item",
          useIndex: true,
        }
      : {
          kind: "loopItem" as const,
          itemAlias: params.itemAlias || "item",
          ...(trimmedField ? { fieldPath: trimmedField } : {}),
        },
  };
  return {
    propLabel: propKey,
    patch: {
      bindings: nextBindings,
    },
  };
}

export function buildUnbindLoopItemFromElementPatch(
  node: StudioComponentNode,
  propKey: string,
): { patch: Partial<StudioComponentNode>; propLabel: string } {
  const nextBindings = { ...(node.bindings || {}) };
  delete nextBindings[propKey];
  return {
    propLabel: propKey,
    patch: {
      bindings: Object.keys(nextBindings).length > 0 ? nextBindings : undefined,
    },
  };
}

export function getBindableEventOptionsForElement(
  node: StudioNode,
  act?: UIEventItem,
): MappingPropOption[] {
  if (node.nodeType !== "component") return [];
  const schema = getPrimitiveBindingSchema(node.componentType);
  const opts: MappingPropOption[] = [];

  for (const ev of schema.events) {
    const isMatch = Boolean(act?.event && ev.event === act.event);
    opts.push({
      key: `event:${ev.event}`,
      label: isMatch ? `${ev.label} (${ev.event}) · matches` : `${ev.label} (${ev.event})`,
    });
  }

  if (node.componentType === "chat") {
    opts.push({
      key: "chat:onFetch",
      label: "Mount / Fetch History (chatOnFetch)",
    });
    opts.push({
      key: "chat:onSend",
      label: "Send Message (chatOnSend)",
    });
  }

  return opts;
}

export function findExistingStateMappings(
  elements: StudioElementOption[],
  stateName: string,
  storeName?: string,
): ExistingElementMapping[] {
  if (!stateName) return [];
  const mappings: ExistingElementMapping[] = [];

  for (const el of elements) {
    const node = el.node;
    const seenKeys = new Set<string>();
    const addMapping = (propKey: string, propLabel: string, fieldPath?: string) => {
      if (seenKeys.has(propKey)) return;
      seenKeys.add(propKey);
      mappings.push({
        node,
        elementLabel: el.label,
        elementTag: el.tag,
        propKey,
        propLabel,
        ...(fieldPath ? { fieldPath } : {}),
      });
    };

    if (node.nodeType === "component") {
      const schema = getPrimitiveBindingSchema(node.componentType);
      for (const prop of schema.props) {
        const b = node.bindings?.[prop.key];
        const matchesBinding =
          b?.kind === "state" &&
          b.stateName === stateName &&
          (!storeName || !b.storeName || b.storeName === storeName);
        const matchesLegacyVal =
          (prop.twoWay || prop.key === "rows" || prop.key === "messages") &&
          node.valueStateName === stateName &&
          (!storeName ||
            !node.valueStoreName ||
            node.valueStoreName === storeName);
        const matchesLegacyDisabled =
          prop.key === "disabled" &&
          node.disabledStateName === stateName &&
          (!storeName ||
            !node.disabledStoreName ||
            node.disabledStoreName === storeName);
        const matchesLegacyLoading =
          prop.key === "loading" &&
          node.loadingStateName === stateName &&
          (!storeName ||
            !node.loadingStoreName ||
            node.loadingStoreName === storeName);
        const matchesLegacyLabel =
          prop.key === "label" &&
          node.propMappings?.labelMode === "store_var" &&
          node.propMappings.labelBinding === stateName &&
          (!storeName ||
            !node.propMappings.labelStoreName ||
            node.propMappings.labelStoreName === storeName);

        if (
          matchesBinding ||
          matchesLegacyVal ||
          matchesLegacyDisabled ||
          matchesLegacyLoading ||
          matchesLegacyLabel
        ) {
          const fp = b?.kind === "state" ? b.fieldPath : undefined;
          addMapping(`prop:${prop.key}`, prop.key, fp);
        }
      }

      const cls = node.propMappings?.extraProps?.className;
      if (
        cls?.mode === "store_var" &&
        cls.value === stateName &&
        (!storeName || !cls.storeName || cls.storeName === storeName)
      ) {
        addMapping("extra:className", "className");
      }
    }

    if (
      node.visibilityRule &&
      node.visibilityRule.mode !== "always" &&
      node.visibilityRule.stateName === stateName &&
      (!storeName ||
        !node.visibilityRule.storeName ||
        node.visibilityRule.storeName === storeName)
    ) {
      addMapping("special:visibility", "if");
    }

    if (
      node.repeat?.enabled &&
      node.repeat.arrayStateName === stateName &&
      (!storeName || !node.repeat.storeName || node.repeat.storeName === storeName)
    ) {
      addMapping("special:repeat", ".map");
    }
  }

  return mappings;
}

export function findExistingActionMappings(
  elements: StudioElementOption[],
  act: UIEventItem,
): ExistingElementMapping[] {
  const mappings: ExistingElementMapping[] = [];

  for (const el of elements) {
    const node = el.node;
    if (node.nodeType !== "component") continue;
    const seenKeys = new Set<string>();
    const addMapping = (propKey: string, propLabel: string) => {
      if (seenKeys.has(propKey)) return;
      seenKeys.add(propKey);
      mappings.push({
        node,
        elementLabel: el.label,
        elementTag: el.tag,
        propKey,
        propLabel,
      });
    };

    if (node.eventBindings) {
      for (const [evName, eb] of Object.entries(node.eventBindings)) {
        if (eb.targetKind === "action" && eb.actionId === act.id) {
          addMapping(`event:${evName}`, evName);
        }
      }
    }

    if (node.actionId === act.id) {
      const evName = node.triggerEvent || "click";
      addMapping(`event:${evName}`, evName);
    }

    if (node.componentType === "chat") {
      if (node.propMappings?.chatOnFetchActionId === act.id) {
        addMapping("chat:onFetch", "chatOnFetch");
      }
      if (node.propMappings?.chatOnSendActionId === act.id) {
        addMapping("chat:onSend", "chatOnSend");
      }
    }
  }

  return mappings;
}

export function buildBindStateToElementPatch(
  node: StudioNode,
  optionKey: string,
  params: {
    stateName: string;
    sourceType: "local" | "store";
    storeId?: string;
    storeName?: string;
    fieldPath?: string;
  },
): { patch: Partial<StudioNode>; boundPropLabel: string } | null {
  const { stateName, sourceType, storeId, storeName, fieldPath } = params;
  const trimmedFieldPath = fieldPath
    ?.trim()
    .replace(/^\[(\d+)\]/, "$1")
    .replace(/\[(\d+)\]/g, ".$1") || undefined;

  if (optionKey === "special:visibility") {
    return {
      boundPropLabel: "if",
      patch: {
        visibilityRule: {
          mode: "state_truthy",
          stateName,
          ...(storeName ? { storeName } : {}),
        },
      },
    };
  }

  if (optionKey === "special:repeat") {
    const itemAlias = node.repeat?.itemAlias || "item";
    const repeatConfig = {
      enabled: true,
      arrayStateName: stateName,
      ...(storeName ? { storeName } : {}),
      itemAlias,
    };
    if (node.nodeType === "component") {
      const nextBindings = { ...(node.bindings || {}) };
      let bindingsChanged = false;
      const compPatch: Partial<StudioComponentNode> = { repeat: repeatConfig };
      for (const [k, src] of Object.entries(nextBindings)) {
        if (
          src?.kind === "state" &&
          src.stateName === stateName &&
          (!storeName || !src.storeName || src.storeName === storeName) &&
          k !== "rows" &&
          k !== "messages" &&
          k !== "options"
        ) {
          nextBindings[k] = { kind: "loopItem", itemAlias };
          bindingsChanged = true;
          if (k === "value") {
            compPatch.valueStateName = undefined;
            compPatch.valueStateId = undefined;
            compPatch.valueSourceType = undefined;
            compPatch.valueStoreName = undefined;
          }
        }
      }
      if (node.valueStateName === stateName && !nextBindings.value) {
        nextBindings.value = { kind: "loopItem", itemAlias };
        bindingsChanged = true;
        compPatch.valueStateName = undefined;
        compPatch.valueStateId = undefined;
        compPatch.valueSourceType = undefined;
        compPatch.valueStoreName = undefined;
      }
      if (bindingsChanged) {
        compPatch.bindings = nextBindings;
      }
      return {
        boundPropLabel: ".map",
        patch: compPatch,
      };
    }
    return {
      boundPropLabel: ".map",
      patch: { repeat: repeatConfig },
    };
  }

  if (node.nodeType !== "component") return null;

  if (optionKey === "extra:className") {
    const curExtra = { ...(node.propMappings?.extraProps || {}) };
    curExtra.className = {
      mode: "store_var",
      value: stateName,
      ...(storeId ? { storeId } : {}),
      ...(storeName ? { storeName } : {}),
      valueType: "string",
    };
    return {
      boundPropLabel: "className",
      patch: {
        propMappings: {
          ...(node.propMappings || {}),
          extraProps: curExtra,
        },
      },
    };
  }

  if (optionKey.startsWith("prop:")) {
    const propKey = optionKey.slice("prop:".length);
    const schema = getPrimitiveBindingSchema(node.componentType);
    const desc = schema.props.find((p) => p.key === propKey);
    const nextBindings = {
      ...(node.bindings || {}),
      [propKey]: {
        kind: "state" as const,
        stateName,
        sourceType,
        ...(storeName ? { storeName } : {}),
        ...(trimmedFieldPath ? { fieldPath: trimmedFieldPath } : {}),
      },
    };
    const patch: Partial<StudioComponentNode> = {
      bindings: nextBindings,
    };
    if (!trimmedFieldPath) {
      if (desc?.twoWay || propKey === "rows" || propKey === "messages") {
        patch.valueStateName = stateName;
        patch.valueSourceType = sourceType;
        patch.valueStoreName = storeName;
      } else if (propKey === "disabled") {
        patch.disabledStateName = stateName;
        patch.disabledStoreName = storeName;
      } else if (propKey === "loading") {
        patch.loadingStateName = stateName;
        patch.loadingStoreName = storeName;
      } else if (propKey === "label") {
        patch.propMappings = {
          ...(node.propMappings || {}),
          labelBinding: stateName,
          labelMode: "store_var",
          labelStoreName: storeName,
        };
      }
    }
    return {
      patch,
      boundPropLabel: trimmedFieldPath ? `${propKey} (.${trimmedFieldPath})` : propKey,
    };
  }

  return null;
}

export function buildUnbindStateFromElementPatch(
  node: StudioNode,
  optionKey: string,
): { patch: Partial<StudioNode>; propLabel: string } | null {
  if (optionKey === "special:visibility") {
    return {
      propLabel: "if",
      patch: { visibilityRule: { mode: "always" } },
    };
  }

  if (optionKey === "special:repeat") {
    return {
      propLabel: ".map",
      patch: { repeat: undefined },
    };
  }

  if (node.nodeType !== "component") return null;

  if (optionKey === "extra:className") {
    const curExtra = { ...(node.propMappings?.extraProps || {}) };
    delete curExtra.className;
    return {
      propLabel: "className",
      patch: {
        propMappings: {
          ...(node.propMappings || {}),
          extraProps: Object.keys(curExtra).length > 0 ? curExtra : undefined,
        },
      },
    };
  }

  if (optionKey.startsWith("prop:")) {
    const propKey = optionKey.slice("prop:".length);
    const schema = getPrimitiveBindingSchema(node.componentType);
    const desc = schema.props.find((p) => p.key === propKey);
    const nextBindings = { ...(node.bindings || {}) };
    delete nextBindings[propKey];

    const patch: Partial<StudioComponentNode> = {
      bindings: Object.keys(nextBindings).length > 0 ? nextBindings : undefined,
    };
    if (desc?.twoWay || propKey === "rows" || propKey === "messages") {
      patch.valueStateName = undefined;
      patch.valueStateId = undefined;
      patch.valueSourceType = undefined;
      patch.valueStoreName = undefined;
      if (
        node.propMappings &&
        (node.propMappings.valueBinding !== undefined ||
          node.propMappings.checkedBinding !== undefined ||
          node.propMappings.progressValueBinding !== undefined)
      ) {
        patch.propMappings = {
          ...node.propMappings,
          valueBinding: undefined,
          valueStoreName: undefined,
          checkedBinding: undefined,
          checkedStoreName: undefined,
          progressValueBinding: undefined,
          progressValueStoreName: undefined,
        };
      }
    } else if (propKey === "disabled") {
      patch.disabledStateName = undefined;
      patch.disabledStoreName = undefined;
      if (node.propMappings?.disabledBinding !== undefined) {
        patch.propMappings = {
          ...node.propMappings,
          disabledBinding: undefined,
          disabledStoreName: undefined,
        };
      }
    } else if (propKey === "loading") {
      patch.loadingStateName = undefined;
      patch.loadingStoreName = undefined;
    } else if (
      propKey === "label" &&
      node.propMappings?.labelMode === "store_var"
    ) {
      patch.propMappings = {
        ...(node.propMappings || {}),
        labelBinding: undefined,
        labelMode: undefined,
        labelStoreId: undefined,
        labelStoreName: undefined,
      };
    }
    return { patch, propLabel: propKey };
  }

  return null;
}

export function buildBindActionToElementPatch(
  node: StudioNode,
  optionKey: string,
  act: UIEventItem,
): { patch: Partial<StudioNode>; eventLabel: string } | null {
  if (node.nodeType !== "component") return null;

  if (optionKey === "chat:onFetch") {
    return {
      eventLabel: "chatOnFetch",
      patch: {
        propMappings: {
          ...(node.propMappings || {}),
          chatOnFetchActionId: act.id,
          chatOnFetchActionName: act.name,
        },
      },
    };
  }

  if (optionKey === "chat:onSend") {
    return {
      eventLabel: "chatOnSend",
      patch: {
        actionId: act.id,
        actionName: act.name,
        propMappings: {
          ...(node.propMappings || {}),
          chatOnSendActionId: act.id,
          chatOnSendActionName: act.name,
        },
      },
    };
  }

  if (optionKey.startsWith("event:")) {
    const evName = optionKey.slice("event:".length);
    const nextEventBindings = {
      ...(node.eventBindings || {}),
      [evName]: {
        event: evName,
        targetKind: "action" as const,
        actionId: act.id,
        actionName: act.name,
      },
    };
    const patch: Partial<StudioComponentNode> = {
      eventBindings:
        Object.keys(nextEventBindings).length > 0
          ? nextEventBindings
          : undefined,
    };
    if (evName === "click" || evName === "submit" || evName === "change") {
      patch.actionId = act.id;
      patch.actionName = act.name;
      patch.triggerEvent = evName;
    }
    return { patch, eventLabel: evName };
  }

  return null;
}

export function buildUnbindActionFromElementPatch(
  node: StudioNode,
  optionKey: string,
  actId: string,
): { patch: Partial<StudioNode>; eventLabel: string } | null {
  if (node.nodeType !== "component") return null;

  if (optionKey === "chat:onFetch") {
    return {
      eventLabel: "chatOnFetch",
      patch: {
        propMappings: {
          ...(node.propMappings || {}),
          chatOnFetchActionId: undefined,
          chatOnFetchActionName: undefined,
        },
      },
    };
  }

  if (optionKey === "chat:onSend") {
    return {
      eventLabel: "chatOnSend",
      patch: {
        ...(node.actionId === actId
          ? { actionId: undefined, actionName: undefined }
          : {}),
        propMappings: {
          ...(node.propMappings || {}),
          chatOnSendActionId: undefined,
          chatOnSendActionName: undefined,
        },
      },
    };
  }

  if (optionKey.startsWith("event:")) {
    const evName = optionKey.slice("event:".length);
    const nextEventBindings = { ...(node.eventBindings || {}) };
    if (nextEventBindings[evName]?.actionId === actId) {
      delete nextEventBindings[evName];
    } else {
      for (const [k, eb] of Object.entries(nextEventBindings)) {
        if (eb.targetKind === "action" && eb.actionId === actId) {
          delete nextEventBindings[k];
        }
      }
    }
    const patch: Partial<StudioComponentNode> = {
      eventBindings:
        Object.keys(nextEventBindings).length > 0
          ? nextEventBindings
          : undefined,
    };
    if (
      node.actionId === actId &&
      (node.triggerEvent || "click") === evName
    ) {
      patch.actionId = undefined;
      patch.actionName = undefined;
    }
    return { patch, eventLabel: evName };
  }

  return null;
}
