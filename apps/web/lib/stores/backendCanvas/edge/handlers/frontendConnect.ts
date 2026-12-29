import {
  BackendNode,
  CustomTypeItem,
  GlobalStoreAction,
  GlobalStoreField,
  PageSection,
  PageStateObject,
  RealtimeConnection,
  StoreActionBinding,
  StoreActionType,
  UIEventItem,
} from "@/types/canvas";
import { generateKeyBetween } from "fractional-indexing";
import { getLastIndex } from "../../utils";
import { ConnectionContext } from "../types";
import { isStorageRefNode } from "../utils";
import {
  buildStoreFieldComponentPatch,
  canUseHookInScope,
  parseSectionComponentInHandle,
} from "@workspace/canvas";
import { toast } from "sonner";
import { getSupportedActionsForType } from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/nodes/frontend/StateStoreNode";
import { getSuggestedReducerCodeForChannelType } from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/langgraph/langgraph-canvas/components/inspector/state-inspector/constants";

/**
 * Handles frontend Hook and StateStore connections to WebPages, Endpoints, or each other.
 * HooksNodes connect directly to WebPages via per-row `hook-out-<hookId>` handles with scope checks.
 *
 * @returns boolean `true` if direct edge was intercepted and handled, `false` otherwise.
 */
export function handleFrontendConnect({
  set,
  get,
  connection,
  sourceNode,
  targetNode,
  newEdge,
}: ConnectionContext): boolean {
  // Case 1: HooksNode -> WebPage (direct per-row hook-reference edge with scope enforcement)
  if (sourceNode.type === "hook" && targetNode.type === "webPage") {
    const sourceHandle = connection.sourceHandle ?? "";
    const hookId = sourceHandle.startsWith("hook-out-")
      ? sourceHandle.slice("hook-out-".length)
      : "";
    const hooks = Array.isArray(sourceNode.data?.reactHooks) ? sourceNode.data.reactHooks : [];
    const matchedHook = hooks.find((h) => h.id === hookId);

    const hookScope = sourceNode.data?.scope === "app" ? "app" : "zone";
    if (matchedHook && !canUseHookInScope(matchedHook.hookType, hookScope)) {
      toast.error(
        `Hook "${matchedHook.name}" (${matchedHook.hookType}) is component-local and cannot be shared from a ${hookScope}-scoped Hooks node. Move it to Page or Section config.`,
      );
      return true;
    }

    if (
      sourceNode.data?.scope === "zone" &&
      sourceNode.data?.zoneId &&
      targetNode.data?.zoneId &&
      sourceNode.data.zoneId !== targetNode.data.zoneId
    ) {
      toast.error(
        "Zone-scoped hooks can only connect to pages in the same zone. Promote this hook to App scope to share it across zones.",
      );
      return true;
    }

    const exists = get().edges.some(
      (e) =>
        e.source === sourceNode.id &&
        e.target === targetNode.id &&
        e.sourceHandle === sourceHandle,
    );
    if (exists) return true;

    get().addEdge({
      ...newEdge,
      id: newEdge.id || crypto.randomUUID(),
      type: "hook-reference",
      sourceHandle: sourceHandle || undefined,
      targetHandle: connection.targetHandle || "page-in",
      data: {
        ...newEdge.data,
        ...(matchedHook
          ? {
              hookId: matchedHook.id,
              hookName: matchedHook.name,
              hookType: matchedHook.hookType,
              hookScope: sourceNode.data?.scope === "app" ? "app" : "zone",
            }
          : {}),
      },
    });
    return true;
  }

  // Case 2: Endpoint -> Hook row (binds endpoint to specific HookItem)
  if (sourceNode.type === "service" && targetNode.type === "hook") {
    const targetHandle = connection.targetHandle ?? "";
    const sourceHandle = connection.sourceHandle ?? "";
    const endpointId = sourceHandle.replace(/^endpoint-(in|out)-/, "");
    const hookId = targetHandle.startsWith("hook-in-")
      ? targetHandle.slice("hook-in-".length)
      : "";
    const hooks = Array.isArray(targetNode.data?.reactHooks) ? targetNode.data.reactHooks : [];

    if (hookId && hooks.some((h) => h.id === hookId)) {
      get().updateNode(targetNode.id, {
        data: {
          ...targetNode.data,
          reactHooks: hooks.map((h) =>
            h.id === hookId ? { ...h, targetEndpointId: endpointId } : h,
          ),
        },
      });
    }
  }

  // Case 3: StateStore -> WebPage (binds store field to rendered state in section)
  if (sourceNode.type === "state_store" && targetNode.type === "webPage") {
    const sourceHandle = connection.sourceHandle ?? "";
    const targetHandle = connection.targetHandle ?? "";
    const storeName = sourceNode.data?.label || sourceNode.data?.storeName || "Store";
    const storeFields: GlobalStoreField[] = sourceNode.data?.fields || [];

    if (sourceHandle.startsWith("store-field-out-")) {
      const fieldId = sourceHandle.replace("store-field-out-", "");
      const field = storeFields.find((f: GlobalStoreField) => f.id === fieldId);
      if (field) {
        const sections: PageSection[] = targetNode.data?.sections || [];
        const parsedCompTarget = parseSectionComponentInHandle(targetHandle);

        // Scenario 0: Target is a direct UI component / nested element handle (`component-in:<secId>:<compId>[:<elId>]`)
        if (parsedCompTarget) {
          let boundLabel = field.name;
          let matchedAny = false;
          const updatedSections: PageSection[] = sections.map((sec: PageSection): PageSection => {
            if (sec.id !== parsedCompTarget.sectionId) return sec;
            const existingStates = sec.stateObjects || [];
            const existingBacking = existingStates.find(
              (st) =>
                st.fieldId === field.id ||
                (st.storeId === sourceNode.id && st.name === field.name),
            );
            const backingStateId =
              existingBacking?.id ||
              `state-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            const nextStateObjects: PageStateObject[] = existingBacking
              ? existingStates
              : [
                  ...existingStates,
                  {
                    id: backingStateId,
                    name: field.name,
                    type: field.type,
                    defaultValue: field.defaultValue,
                    sourceType: "store",
                    storeId: sourceNode.id,
                    storeName,
                    fieldId: field.id,
                    renderConfig: { enabled: false, component: "badge" },
                  },
                ];

            const nextBindings = (sec.componentBindings || []).map((comp) => {
              if (comp.id !== parsedCompTarget.componentId) return comp;
              matchedAny = true;
              if (parsedCompTarget.elementId) {
                return {
                  ...comp,
                  elements: (comp.elements || []).map((el) => {
                    if (el.id !== parsedCompTarget.elementId) return el;
                    boundLabel = el.label || el.name || el.elementType;
                    const patch = buildStoreFieldComponentPatch({
                      existing: el,
                      componentType: el.elementType,
                      storeNodeId: sourceNode.id,
                      storeName,
                      field,
                      valueStateId: backingStateId,
                    });
                    return { ...el, ...patch };
                  }),
                };
              }
              boundLabel = comp.label || comp.name || comp.componentType;
              const patch = buildStoreFieldComponentPatch({
                existing: comp,
                componentType: comp.componentType,
                storeNodeId: sourceNode.id,
                storeName,
                field,
                valueStateId: backingStateId,
              });
              return { ...comp, ...patch };
            });

            return {
              ...sec,
              stateObjects: nextStateObjects,
              componentBindings: nextBindings,
            };
          });

          if (matchedAny) {
            get().updateNode(targetNode.id, {
              data: {
                ...targetNode.data,
                sections: updatedSections,
                metadata: {
                  ...(targetNode.data?.metadata || {}),
                  sectionsUpdatedAt: Date.now(),
                },
              },
            });

            // Replace any prior store-field-out edge pointing to this exact component handle
            const currentEdges = get().edges;
            const updatedEdges = currentEdges
              .filter(
                (e) =>
                  e.id === newEdge.id ||
                  !(
                    e.target === targetNode.id &&
                    e.targetHandle === targetHandle &&
                    e.sourceHandle?.startsWith("store-field-out-")
                  ),
              )
              .map((e) =>
                e.id === newEdge.id
                  ? {
                      ...e,
                      data: {
                        ...e.data,
                        isStateSubscription: true,
                        storeName,
                        fieldName: field.name,
                        componentId: parsedCompTarget.componentId,
                        ...(parsedCompTarget.elementId
                          ? { elementId: parsedCompTarget.elementId }
                          : {}),
                      },
                    }
                  : e,
              );
            set({ edges: updatedEdges });
            toast.success(`Mapped ${storeName}.${field.name} to ${boundLabel}`);
            return true;
          }
        }

        // Scenario A: Target is a specific section-state-in handle (legacy compatibility)
        if (targetHandle.startsWith("section-state-in-")) {
          let matchedSec: PageSection | undefined = undefined;
          let matchedStateId: string | undefined = undefined;

          for (const sec of sections) {
            for (const st of sec.stateObjects || []) {
              if (targetHandle === `section-state-in-${sec.id}-${st.id}`) {
                matchedSec = sec;
                matchedStateId = st.id;
                break;
              }
            }
            if (matchedSec) break;
          }

          if (matchedSec && matchedStateId) {
            const targetSecId = matchedSec.id;
            const targetStateId = matchedStateId;
            const updatedSections: PageSection[] = sections.map((sec: PageSection): PageSection => {
              if (sec.id !== targetSecId) return sec;
              const nextStateObjects: PageStateObject[] = (sec.stateObjects || []).map((st: PageStateObject): PageStateObject => {
                if (st.id === targetStateId) {
                  return {
                    ...st,
                    name: field.name,
                    type: field.type,
                    defaultValue: field.defaultValue,
                    storeId: sourceNode.id,
                    storeName,
                    fieldId: field.id,
                  };
                }
                return st;
              });
              return { ...sec, stateObjects: nextStateObjects };
            });

            get().updateNode(targetNode.id, {
              data: {
                ...targetNode.data,
                sections: updatedSections,
              },
            });
          }
        } else {
          // Scenario B: Dropped on page-in or general page target
          let targetSec = sections[0];
          let updatedSections: PageSection[];

          if (!targetSec) {
            targetSec = {
              id: `sec-${Date.now()}`,
              name: "Main",
              renderMode: "client",
              actions: [],
              stateObjects: [],
            };
            sections.push(targetSec);
          }

          const existingSt = (targetSec.stateObjects || []).find(
            (s: PageStateObject) => s.fieldId === field.id || (s.storeId === sourceNode.id && s.name === field.name),
          );

          let stateId = existingSt?.id;

          if (!existingSt) {
            stateId = `state-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            const newObj: PageStateObject = {
              id: stateId,
              name: field.name,
              type: field.type,
              defaultValue: field.defaultValue,
              storeId: sourceNode.id,
              storeName,
              fieldId: field.id,
            };

            const activeTargetSecId = targetSec.id;
            updatedSections = sections.map((sec: PageSection): PageSection =>
              sec.id === activeTargetSecId
                ? { ...sec, stateObjects: [...(sec.stateObjects || []), newObj] }
                : sec,
            );

            get().updateNode(targetNode.id, {
              data: {
                ...targetNode.data,
                sections: updatedSections,
              },
            });
          }

          // Retarget edge to specific section-state-in handle
          if (stateId) {
            const specificTargetHandle = `section-state-in-${targetSec.id}-${stateId}`;
            const currentEdges = get().edges;
            const updatedEdges = currentEdges.map((e) =>
              e.id === newEdge.id
                ? {
                    ...e,
                    targetHandle: specificTargetHandle,
                    data: {
                      ...e.data,
                      isStateSubscription: true,
                      storeName,
                      fieldName: field.name,
                    },
                  }
                : e,
            );
            set({ edges: updatedEdges });
          }
        }

        // Enrich newEdge data
        const currentEdges = get().edges;
        const updatedEdges = currentEdges.map((e) =>
          e.id === newEdge.id
            ? {
                ...e,
                data: {
                  ...e.data,
                  isStateSubscription: true,
                  storeName,
                  fieldName: field.name,
                },
              }
            : e,
        );
        set({ edges: updatedEdges });
      }
    }
  }

  // Case 4: TypesNode -> WebPage / StateStore (data contract wiring)
  if (sourceNode.type === "types") {
    const sourceHandle = connection.sourceHandle ?? "";
    const targetHandle = connection.targetHandle ?? "";
    const typeId = sourceHandle.replace(/^type-out-/, "");
    const typesList: CustomTypeItem[] = sourceNode.data?.types || [];
    const typeItem = typesList.find((t: CustomTypeItem) => t.id === typeId);

    if (typeItem) {
      // Subcase 4A: TypesNode -> WebPage (binding type to a section state object)
      if (targetNode.type === "webPage" && targetHandle.startsWith("section-state-in-")) {
        const sections: PageSection[] = targetNode.data?.sections || [];
        const updatedSections: PageSection[] = sections.map((sec: PageSection): PageSection => ({
          ...sec,
          stateObjects: (sec.stateObjects || []).map((st: PageStateObject): PageStateObject => {
            if (targetHandle === `section-state-in-${sec.id}-${st.id}`) {
              const isArray = Boolean(st.type?.endsWith("[]"));
              return {
                ...st,
                type: isArray ? `${typeItem.name}[]` : typeItem.name,
              };
            }
            return st;
          }),
        }));
        get().updateNode(targetNode.id, {
          data: {
            ...targetNode.data,
            sections: updatedSections,
          },
        });
      }

      // Subcase 4B: TypesNode -> StateStore (binding custom type to a store field)
      if (targetNode.type === "state_store" && targetHandle.startsWith("store-field-in-")) {
        const fieldId = targetHandle.replace("store-field-in-", "");
        const fields: GlobalStoreField[] = targetNode.data?.fields || [];
        const updatedFields: GlobalStoreField[] = fields.map((f: GlobalStoreField): GlobalStoreField => {
          if (f.id === fieldId) {
            const isArray = Boolean(f.isArray || f.type?.endsWith("[]"));
            const targetType = isArray ? `${typeItem.name}[]` : typeItem.name;
            const targetActions = getSupportedActionsForType(targetType, isArray);
            const generatedReducerCode = getSuggestedReducerCodeForChannelType(
              targetType,
              typeItem,
              isArray,
            );
            return {
              ...f,
              type: targetType,
              actions: targetActions,
              customReducerCode: generatedReducerCode,
            };
          }
          return f;
        });
        get().updateNode(targetNode.id, {
          data: {
            ...targetNode.data,
            fields: updatedFields,
          },
        });
      }
    }
  }

  // Case 5: WebPage <-> StateStore (Action or Real-Time Connection mutates State Store)
  const isWebPageToStateStore =
    (sourceNode.type === "webPage" && targetNode.type === "state_store") ||
    (sourceNode.type === "state_store" && targetNode.type === "webPage");

  // Case 5B: WebPage <-> BrowserStorage
  const isWebPageToBrowserStorage =
    (sourceNode.type === "webPage" && targetNode.type === "browser_storage") ||
    (sourceNode.type === "browser_storage" && targetNode.type === "webPage");

  if (isWebPageToBrowserStorage) {
    const webPageNode = sourceNode.type === "webPage" ? sourceNode : targetNode;
    const storageNode = sourceNode.type === "browser_storage" ? sourceNode : targetNode;
    const existingTargetPageIds = storageNode.data?.targetPageIds || [];
    if (!existingTargetPageIds.includes(webPageNode.id)) {
      get().updateNode(storageNode.id, {
        data: {
          ...storageNode.data,
          targetPageId: webPageNode.id,
          targetPageIds: [...existingTargetPageIds, webPageNode.id],
        },
      });
    }
  }

  if (isWebPageToStateStore) {
    const webPageNode = sourceNode.type === "webPage" ? sourceNode : targetNode;
    const storeNode = sourceNode.type === "state_store" ? sourceNode : targetNode;
    const isForward = sourceNode.type === "webPage";
    const webHandle = isForward ? (connection.sourceHandle ?? "") : (connection.targetHandle ?? "");
    const storeHandle = isForward ? (connection.targetHandle ?? "") : (connection.sourceHandle ?? "");

    // Check if webHandle is an action or realtime connection
    const isActionHandle =
      webHandle.startsWith("events-") ||
      webHandle.startsWith("event-in-") ||
      webHandle.startsWith("pageload-in-") ||
      webHandle.startsWith("mount-in-") ||
      webHandle.startsWith("onmount-in-") ||
      webHandle.startsWith("unmount-in-") ||
      webHandle.startsWith("interval-in-") ||
      webHandle.startsWith("effect-in-") ||
      webHandle.startsWith("action-in-") ||
      webHandle.startsWith("sse-in-") ||
      webHandle.startsWith("websocket-in-") ||
      webHandle.startsWith("ws-in-") ||
      webHandle.startsWith("webrtc-in-");
    const isRealtimeHandle = webHandle.startsWith("rtc-out-") || webHandle.startsWith("rtc-in-");

    if (isActionHandle || isRealtimeHandle) {
      const storeName = storeNode.data?.label || storeNode.data?.storeName || "Store";
      const storeActions: GlobalStoreAction[] = storeNode.data?.actions || [];
      const storeFields: GlobalStoreField[] = storeNode.data?.fields || [];

      // Determine action type and name
      let actionType: StoreActionType = "mutate";
      let actionName = "mutate";
      let actionId: string | undefined = undefined;
      let targetFieldId: string | undefined = undefined;
      let targetFieldName: string | undefined = undefined;

      if (storeHandle === "populate-in" || storeHandle === "populate-in-left" || storeHandle === "populate-out") {
        actionType = "populate";
        actionName = "populate";
      } else if (storeHandle === "reset-in" || storeHandle === "reset-in-left" || storeHandle === "reset-out") {
        actionType = "reset";
        actionName = "reset";
      } else if (
        storeHandle.startsWith("store-action-in-left-") ||
        storeHandle.startsWith("store-action-in-") ||
        storeHandle.startsWith("store-action-out-")
      ) {
        const idPart = storeHandle.replace(/^store-action-(in-left-|in-|out-)/, "");
        const matchedAction = storeActions.find((a: GlobalStoreAction) => a.id === idPart);
        if (matchedAction) {
          actionId = matchedAction.id;
          actionName = matchedAction.name;
          actionType = matchedAction.actionType || "mutate";
          targetFieldId = matchedAction.targetFieldId;
          targetFieldName = matchedAction.targetFieldName;
        }
      } else if (
        storeHandle.startsWith("setter-in-left-") ||
        storeHandle.startsWith("setter-in-") ||
        storeHandle.startsWith("setter-out-") ||
        storeHandle.startsWith("mutate-in-left-") ||
        storeHandle.startsWith("mutate-in-") ||
        storeHandle.startsWith("mutate-out-")
      ) {
        const fId = storeHandle.replace(/^(setter-|mutate-)(in-left-|in-|out-)/, "");
        const matchedField = storeFields.find((f: GlobalStoreField) => f.id === fId);
        if (matchedField) {
          targetFieldId = matchedField.id;
          targetFieldName = matchedField.name;
          const cap = matchedField.name.charAt(0).toUpperCase() + matchedField.name.slice(1);
          const defaultSetterName = `set${cap}`;
          const setterAction = storeActions.find(
            (a: GlobalStoreAction) =>
              (a.defaultManipulatorType === "setter" && a.targetFieldId === fId) ||
              (a.targetFieldId === fId && a.name.toLowerCase() === defaultSetterName.toLowerCase()),
          );
          if (setterAction) {
            actionId = setterAction.id;
            actionName = setterAction.name;
            actionType = setterAction.actionType || "set";
          } else {
            actionId = `setter-${fId}`;
            actionName = defaultSetterName;
            actionType = "set";
          }
        }
      } else if (
        storeHandle.startsWith("append-in-left-") ||
        storeHandle.startsWith("append-in-") ||
        storeHandle.startsWith("append-out-")
      ) {
        const fId = storeHandle.replace(/^append-(in-left-|in-|out-)/, "");
        const matchedField = storeFields.find((f: GlobalStoreField) => f.id === fId);
        if (matchedField) {
          targetFieldId = matchedField.id;
          targetFieldName = matchedField.name;
          const cap = matchedField.name.charAt(0).toUpperCase() + matchedField.name.slice(1);
          const defaultAppendName = `append${cap}`;
          const appendAction = storeActions.find(
            (a: GlobalStoreAction) =>
              (a.defaultManipulatorType === "append" && a.targetFieldId === fId) ||
              ((a.name.toLowerCase() === defaultAppendName.toLowerCase() || a.actionType === "append") &&
                (!a.targetFieldId || a.targetFieldId === fId)),
          );
          if (appendAction) {
            actionId = appendAction.id;
            actionName = appendAction.name;
            actionType = appendAction.actionType || "append";
          } else {
            actionId = `append-${fId}`;
            actionName = defaultAppendName;
            actionType = "append";
          }
        }
      } else if (
        storeHandle.startsWith("pop-in-left-") ||
        storeHandle.startsWith("pop-in-") ||
        storeHandle.startsWith("pop-out-")
      ) {
        const fId = storeHandle.replace(/^pop-(in-left-|in-|out-)/, "");
        const matchedField = storeFields.find((f: GlobalStoreField) => f.id === fId);
        if (matchedField) {
          targetFieldId = matchedField.id;
          targetFieldName = matchedField.name;
          const cap = matchedField.name.charAt(0).toUpperCase() + matchedField.name.slice(1);
          const defaultPopName = `pop${cap}`;
          const popAction = storeActions.find(
            (a: GlobalStoreAction) =>
              (a.defaultManipulatorType === "pop" && a.targetFieldId === fId) ||
              (a.name.toLowerCase() === defaultPopName.toLowerCase() &&
                (!a.targetFieldId || a.targetFieldId === fId)),
          );
          if (popAction) {
            actionId = popAction.id;
            actionName = popAction.name;
            actionType = popAction.actionType || "pop";
          } else {
            actionId = `pop-${fId}`;
            actionName = defaultPopName;
            actionType = "pop";
          }
        }
      } else if (storeHandle.startsWith("store-field-in-") || storeHandle.startsWith("store-field-out-")) {
        const fId = storeHandle.replace(/^store-field-(in-|out-)/, "");
        const matchedField = storeFields.find((f: GlobalStoreField) => f.id === fId);
        if (matchedField) {
          targetFieldId = matchedField.id;
          targetFieldName = matchedField.name;
          actionName = `set${matchedField.name.charAt(0).toUpperCase()}${matchedField.name.slice(1)}`;
          actionType = "set";
        }
      } else {
        actionType = "mutate";
        actionName = "mutate";
      }

      if (isActionHandle) {
        const actionIdToBind = webHandle.replace(/^(events-|event-in-|pageload-in-|mount-in-|onmount-in-|unmount-in-|interval-in-|effect-in-|action-in-|sse-in-|websocket-in-|ws-in-|webrtc-in-)/, "");
        const sections: PageSection[] = webPageNode.data?.sections || [];
        let updatedActionName = "";

        const targetAction = sections.flatMap((sec: PageSection) => sec.actions || []).find((a: UIEventItem) => a.id === actionIdToBind);
        const isPageLoad =
          targetAction?.event === "pageLoad" ||
          targetAction?.event === "mount" ||
          targetAction?.event === "onMount" ||
          targetAction?.name === "pageLoad" ||
          targetAction?.name === "mount" ||
          targetAction?.name === "onMount";
        const isUnmount = targetAction?.event === "unmount" || targetAction?.name === "unmount";
        const isInterval = targetAction?.event === "interval";
        const isEffect = targetAction?.event === "effect" || targetAction?.event === "paramChange" || targetAction?.event === "visibilityChange" || targetAction?.event === "beforeUnload";

        if (isUnmount && actionType === "mutate") {
          actionType = "reset";
          actionName = "reset";
        }

        const newBindingId = `bnd-${actionIdToBind}-${Date.now()}`;
        const newBinding: StoreActionBinding = {
          id: newBindingId,
          storeNodeId: storeNode.id,
          storeName,
          actionId,
          actionName,
          actionType,
          targetFieldId,
          targetFieldName,
          updateSource: "response",
        };

        const updatedSections: PageSection[] = sections.map((sec: PageSection): PageSection => ({
          ...sec,
          actions: (sec.actions || []).map((act: UIEventItem): UIEventItem => {
            if (act.id === actionIdToBind) {
              updatedActionName = act.name || "Action";
              const existingBindings =
                Array.isArray(act.storeActionBindings) && act.storeActionBindings.length > 0
                  ? act.storeActionBindings
                  : act.storeActionBinding
                  ? [act.storeActionBinding]
                  : [];
              const exists = existingBindings.some(
                (b) => b.storeNodeId === storeNode.id && b.actionName === actionName && b.targetFieldId === targetFieldId,
              );
              const nextBindings = exists ? existingBindings : [...existingBindings, newBinding];
              return {
                ...act,
                storeActionBinding: newBinding,
                storeActionBindings: nextBindings,
              };
            }
            return act;
          }),
        }));

        get().updateNode(webPageNode.id, {
          data: {
            ...webPageNode.data,
            sections: updatedSections,
          },
        });

        // Normalize edge direction: always from StateStore (source) to WebPage action (target)
        const normalizedTargetHandle = isPageLoad
          ? `pageload-in-${actionIdToBind}`
          : isUnmount
          ? `unmount-in-${actionIdToBind}`
          : isInterval
          ? `interval-in-${actionIdToBind}`
          : isEffect
          ? `effect-in-${actionIdToBind}`
          : `event-in-${actionIdToBind}`;
        const normalizedSourceHandle =
          actionType === "populate"
            ? "populate-out"
            : actionType === "reset"
            ? "reset-out"
            : targetFieldId
            ? `store-field-out-${targetFieldId}`
            : actionId && !actionId.startsWith("builtin-")
            ? `store-action-out-${actionId}`
            : "mutate-out";

        const currentEdges = get().edges;
        const updatedEdges = currentEdges.map((e) =>
          e.id === newEdge.id
            ? {
                ...e,
                source: storeNode.id,
                target: webPageNode.id,
                sourceHandle: normalizedSourceHandle,
                targetHandle: normalizedTargetHandle,
                data: {
                  ...e.data,
                  isStoreAction: true,
                  isStoreActionBinding: true,
                  bindingId: newBindingId,
                  storeName,
                  actionName,
                  actionType,
                  targetFieldId,
                  targetFieldName,
                },
              }
            : e,
        );
        set({ edges: updatedEdges });

        toast.success(`Action "${updatedActionName}" bound to update ${storeName}.${actionName}()`);
        return true;
      }

      if (isRealtimeHandle) {
        const connIdToBind = webHandle.replace(/^rtc-(out|in)-/, "");
        const rtcList: RealtimeConnection[] = webPageNode.data?.realtimeConnections || [];
        let updatedConnName = "";

        const newBindingId = `bnd-rtc-${connIdToBind}-${Date.now()}`;
        const newBinding: StoreActionBinding = {
          id: newBindingId,
          storeNodeId: storeNode.id,
          storeName,
          actionId,
          actionName,
          actionType,
          targetFieldId,
          targetFieldName,
          updateSource: "full_message",
        };

        const updatedRtcList: RealtimeConnection[] = rtcList.map((c: RealtimeConnection): RealtimeConnection => {
          if (c.id === connIdToBind) {
            updatedConnName = c.eventName || c.description || "Realtime connection";
            const existingBindings =
              Array.isArray(c.storeActionBindings) && c.storeActionBindings.length > 0
                ? c.storeActionBindings
                : c.storeActionBinding
                ? [c.storeActionBinding]
                : [];
            const exists = existingBindings.some(
              (b) => b.storeNodeId === storeNode.id && b.actionName === actionName && b.targetFieldId === targetFieldId,
            );
            const nextBindings = exists ? existingBindings : [...existingBindings, newBinding];
            return {
              ...c,
              storeActionBinding: newBinding,
              storeActionBindings: nextBindings,
            };
          }
          return c;
        });

        get().updateNode(webPageNode.id, {
          data: {
            ...webPageNode.data,
            realtimeConnections: updatedRtcList,
          },
        });

        const currentEdges = get().edges;
        const updatedEdges = currentEdges.map((e) =>
          e.id === newEdge.id
            ? {
                ...e,
                data: {
                  ...e.data,
                  isStoreAction: true,
                  isStoreActionBinding: true,
                  bindingId: newBindingId,
                  storeName,
                  actionName,
                  actionType,
                  targetFieldId,
                  targetFieldName,
                },
              }
            : e,
        );
        set({ edges: updatedEdges });

        toast.success(`Realtime listener "${updatedConnName}" bound to update ${storeName}.${actionName}()`);
        return true;
      }
    }
  }

  // Case 6: WebPage Action <-> StorageOperationRefNode
  // Flow: webpage action -> storageref operation -> service endpoint
  const isWebPageToStorageRef =
    (sourceNode.type === "webPage" && isStorageRefNode(targetNode.type)) ||
    (isStorageRefNode(sourceNode.type) && targetNode.type === "webPage");

  if (isWebPageToStorageRef) {
    const webPageNode = sourceNode.type === "webPage" ? sourceNode : targetNode;
    const storageRefNode = isStorageRefNode(sourceNode.type)
      ? sourceNode
      : targetNode;
    const isForward = sourceNode.type === "webPage";
    const webHandle = isForward
      ? (connection.sourceHandle ?? "")
      : (connection.targetHandle ?? "");
    const storageHandle = isForward
      ? (connection.targetHandle ?? "")
      : (connection.sourceHandle ?? "");

    if (webHandle.startsWith("events-") || webHandle.startsWith("event-in-")) {
      const actionId = webHandle.replace(/^(?:events-|event-in-)/, "");
      const opName =
        storageHandle.replace(/^func-(?:in-)?/, "") || "uploadObject";
      const storageNodeId = storageRefNode.data?.storageNodeId;
      const bucketName =
        storageRefNode.data?.bucketId ||
        storageRefNode.data?.bucketName ||
        "default-bucket";

      // Check if storageRefNode is already connected outbound to a Service endpoint
      const currentEdges = get().edges;
      const outboundServiceEdge = currentEdges.find(
        (e) =>
          e.source === storageRefNode.id &&
          (e.sourceHandle === `func-out-${opName}` ||
            e.sourceHandle ===
              `func-out-${storageHandle.replace(/^func-/, "")}` ||
            e.sourceHandle?.startsWith("func-out-")),
      );
      let targetEndpointId: string | undefined = undefined;
      let targetServiceId: string | undefined = undefined;
      if (outboundServiceEdge) {
        targetServiceId = outboundServiceEdge.target;
        targetEndpointId = outboundServiceEdge.targetHandle?.replace(
          /^(?:routeEndpoints|endpoints|endpoint)-(?:in|out)-/,
          "",
        );
      }

      const sections: PageSection[] = webPageNode.data?.sections || [];
      let updatedActionName = "";

      const updatedSections: PageSection[] = sections.map(
        (sec: PageSection): PageSection => ({
          ...sec,
          actions: (sec.actions || []).map((act: UIEventItem): UIEventItem => {
            if (act.id === actionId) {
              updatedActionName = act.name || "Action";
              return {
                ...act,
                storageOperationBinding: {
                  storageNodeId,
                  bucketId: bucketName,
                  operationName: opName,
                  refNodeId: storageRefNode.id,
                  ...(targetEndpointId
                    ? {
                        endpointId: targetEndpointId,
                        serviceNodeId: targetServiceId,
                      }
                    : {}),
                },
              };
            }
            return act;
          }),
        }),
      );

      get().updateNode(webPageNode.id, {
        data: {
          ...webPageNode.data,
          sections: updatedSections,
          connectedStorageNodeId:
            storageNodeId || webPageNode.data?.connectedStorageNodeId,
          uploadBucketId: bucketName || webPageNode.data?.uploadBucketId,
          ...(targetEndpointId && opName.toLowerCase().includes("presign")
            ? { presignEndpointId: targetEndpointId }
            : {}),
        },
      });

      // Update newEdge data
      const existingStepNumber =
        currentEdges.filter(
          (e) => e.source === webPageNode.id && e.sourceHandle === webHandle,
        ).length || 1;

      set({
        edges: currentEdges.map((e) =>
          e.id === newEdge.id
            ? {
                ...e,
                data: {
                  ...e.data,
                  label: e.data?.label ?? String(existingStepNumber),
                  sequenceOrder: e.data?.sequenceOrder ?? existingStepNumber,
                  isStorageOperationBinding: true,
                  actionId,
                  operationName: opName,
                  bucketId: bucketName,
                  storageNodeId,
                  refNodeId: storageRefNode.id,
                },
              }
            : e,
        ),
      });

      toast.success(
        `Action "${updatedActionName || "Action"}" linked to bucket operation "${opName}"`,
      );
      return true;
    }
  }

  return false;
}
