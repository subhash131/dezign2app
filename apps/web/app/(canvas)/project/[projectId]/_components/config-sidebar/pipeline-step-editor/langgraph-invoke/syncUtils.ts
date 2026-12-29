import {
  BackendNode,
  Endpoint,
  LangGraphInputChannel,
  LangGraphMessagesConfig,
} from "@workspace/canvas/types";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { StepBinding } from "../types";
import { stepSourceToAccessor } from "./utils";

function extractLeafFromAccessor(rawAccessor: string, fallback: string): string {
  const trimmed = rawAccessor.trim();
  if (!trimmed) return fallback;
  const headerMatch = trimmed.match(/^(?:req\.)?headers\[['"]([^'"]+)['"]\]$/);
  if (headerMatch?.[1]) return headerMatch[1];
  if (
    trimmed.startsWith("inline:") ||
    trimmed.startsWith('"') ||
    trimmed.startsWith("'") ||
    trimmed.startsWith("`")
  ) {
    return fallback;
  }
  const prefixes = [
    "body.",
    "params.",
    "query.",
    "headers.",
    "event.",
    "auth.",
    "env.",
    "process.env.",
  ];
  for (const prefix of prefixes) {
    if (trimmed.startsWith(prefix)) {
      return trimmed.slice(prefix.length) || fallback;
    }
  }
  if (trimmed.includes(".")) {
    const parts = trimmed.split(".");
    return parts[parts.length - 1] || fallback;
  }
  return trimmed;
}

export function syncAgentInputChannelsToStore({
  selectedAgentNode,
  bindings,
  endpoint,
  langGraphMessagesConfig,
  stateMapping,
  store = useBackendCanvasStore.getState(),
}: {
  selectedAgentNode?: BackendNode;
  bindings: StepBinding[];
  endpoint?: Endpoint;
  langGraphMessagesConfig?: LangGraphMessagesConfig;
  stateMapping?: Record<string, string>;
  store?: ReturnType<typeof useBackendCanvasStore.getState>;
}) {
  if (!selectedAgentNode) return;
  const currentChannels: LangGraphInputChannel[] =
    selectedAgentNode.data?.inputChannels &&
    Array.isArray(selectedAgentNode.data.inputChannels)
      ? [...selectedAgentNode.data.inputChannels]
      : [];

  const customChannels = currentChannels.filter((c) => c.source === "custom");
  const existingRequestChannels = currentChannels.filter(
    (c) => c.source !== "custom",
  );
  const newRequestChannels: LangGraphInputChannel[] = [];

  const resolveFieldType = (fieldName: string): LangGraphInputChannel["type"] => {
    const epField = endpoint?.requestBody?.fields?.find(
      (f) => f.name === fieldName || f.key === fieldName,
    );
    if (epField?.type === "number") return "number";
    if (epField?.type === "boolean") return "boolean";
    if (epField?.type === "object") return "object";
    if (epField?.type === "array") return "array";
    return "string";
  };

  const upsertRequestChannel = (params: {
    fieldKey: string;
    stateKey: string;
    type?: LangGraphInputChannel["type"];
    required?: boolean;
    transitionHint?: LangGraphInputChannel["transition"];
  }) => {
    const { fieldKey, stateKey, type, required = true, transitionHint } = params;
    if (!fieldKey) return;

    const existingInNext = newRequestChannels.find((c) => c.key === fieldKey);
    if (existingInNext) {
      const currentMapped = existingInNext.stateChannelKey
        ? existingInNext.stateChannelKey.split(",").map((s) => s.trim())
        : [];
      if (stateKey && !currentMapped.includes(stateKey)) {
        currentMapped.push(stateKey);
        existingInNext.stateChannelKey = currentMapped.join(",");
      }
      return;
    }

    const prev = existingRequestChannels.find((c) => c.key === fieldKey);
    newRequestChannels.push({
      id: prev?.id || `input_${fieldKey}_${Date.now()}`,
      key: fieldKey,
      type: type || resolveFieldType(fieldKey),
      source: "request",
      required: prev?.required ?? required,
      ...(prev?.description ? { description: prev.description } : {}),
      ...(prev?.defaultValue !== undefined ? { defaultValue: prev.defaultValue } : {}),
      stateChannelKey: stateKey,
      ...(prev?.transition
        ? { transition: prev.transition }
        : transitionHint
          ? { transition: transitionHint }
          : {}),
      ...(prev?.reducerAction ? { reducerAction: prev.reducerAction } : {}),
      ...(prev?.transformerRef ? { transformerRef: prev.transformerRef } : {}),
    });
  };

  // 1. Messages Channel Mapping (Single Turn or Bulk History)
  if (langGraphMessagesConfig) {
    if (langGraphMessagesConfig.mode === "bulk") {
      const bulkSrc =
        langGraphMessagesConfig.bulkMessagesSource?.trim() ||
        stateMapping?.messages ||
        "body.messages";
      upsertRequestChannel({
        fieldKey: extractLeafFromAccessor(bulkSrc, "messages"),
        stateKey: "messages",
        type: "messages",
        required: true,
        transitionHint: "direct",
      });
    } else {
      const userSrc =
        langGraphMessagesConfig.userMessageSource?.trim() ||
        stateMapping?.messages ||
        "body.message";
      const userKey = extractLeafFromAccessor(userSrc, "message");
      upsertRequestChannel({
        fieldKey: userKey,
        stateKey: "messages",
        type: resolveFieldType(userKey),
        required: true,
        transitionHint: "as_human_message",
      });
    }

    if (langGraphMessagesConfig.systemMessageSource?.trim()) {
      const sysKey = extractLeafFromAccessor(
        langGraphMessagesConfig.systemMessageSource,
        "systemPrompt",
      );
      upsertRequestChannel({
        fieldKey: sysKey,
        stateKey: "messages",
        type: resolveFieldType(sysKey),
        required: false,
        transitionHint: "direct",
      });
    }

    if (langGraphMessagesConfig.aiMessageSource?.trim()) {
      const aiKey = extractLeafFromAccessor(
        langGraphMessagesConfig.aiMessageSource,
        "aiMessage",
      );
      upsertRequestChannel({
        fieldKey: aiKey,
        stateKey: "messages",
        type: resolveFieldType(aiKey),
        required: false,
        transitionHint: "direct",
      });
    }
  }

  // 2. Structured inputBindings
  const boundArgNames = new Set<string>();
  for (const b of bindings) {
    if (!b.argName) continue;
    boundArgNames.add(b.argName);
    // thread_id is configurable.thread_id (checkpointer config), NOT a state channel — skip it
    if (b.argName === "thread_id" || b.argName === "threadId") continue;
    if (
      langGraphMessagesConfig &&
      (b.argName === "messages" || b.argName === "message")
    ) {
      continue;
    }

    let fieldKey = "";
    if ("field" in b.source && b.source.field) {
      fieldKey = b.source.field;
    } else {
      const acc = stepSourceToAccessor(b.source);
      fieldKey = extractLeafFromAccessor(acc, b.argName);
    }

    upsertRequestChannel({
      fieldKey,
      stateKey: b.argName,
    });
  }

  // 3. Fallback stateMapping entries not yet in bindings
  if (stateMapping) {
    for (const [stKey, rawAccessor] of Object.entries(stateMapping)) {
      if (!rawAccessor?.trim()) continue;
      if (stKey === "thread_id" || stKey === "threadId") continue;
      if (boundArgNames.has(stKey)) continue;
      if (
        langGraphMessagesConfig &&
        (stKey === "messages" || stKey === "message")
      ) {
        continue;
      }

      const fieldKey = extractLeafFromAccessor(rawAccessor, stKey);
      upsertRequestChannel({
        fieldKey,
        stateKey: stKey,
      });
    }
  }

  const updatedChannels = [...newRequestChannels, ...customChannels];

  const areChannelsEqual = (
    a: LangGraphInputChannel[],
    b: LangGraphInputChannel[],
  ): boolean => {
    if (a.length !== b.length) return false;
    return a.every((chA, idx) => {
      const chB = b[idx];
      if (!chB) return false;
      return (
        chA.key === chB.key &&
        chA.type === chB.type &&
        chA.source === chB.source &&
        chA.required === chB.required &&
        chA.stateChannelKey === chB.stateChannelKey &&
        chA.transition === chB.transition &&
        chA.reducerAction === chB.reducerAction &&
        chA.transformerRef === chB.transformerRef
      );
    });
  };

  if (areChannelsEqual(currentChannels, updatedChannels)) {
    return;
  }

  store.updateNode(selectedAgentNode.id, {
    data: {
      ...selectedAgentNode.data,
      inputChannels: updatedChannels,
    },
  });
}

export function removeChannelsFromAgentStore({
  selectedAgentNode,
  keysToDelete,
  store = useBackendCanvasStore.getState(),
}: {
  selectedAgentNode?: BackendNode;
  keysToDelete: Set<string>;
  store?: ReturnType<typeof useBackendCanvasStore.getState>;
}) {
  if (
    !selectedAgentNode?.data?.inputChannels ||
    !Array.isArray(selectedAgentNode.data.inputChannels)
  ) {
    return;
  }

  const updatedChannels = selectedAgentNode.data.inputChannels.filter(
    (c) =>
      !keysToDelete.has(c.key) &&
      (!c.stateChannelKey ||
        !c.stateChannelKey.split(",").some((sk) => keysToDelete.has(sk.trim()))),
  );

  if (updatedChannels.length !== selectedAgentNode.data.inputChannels.length) {
    store.updateNode(selectedAgentNode.id, {
      data: {
        ...selectedAgentNode.data,
        inputChannels: updatedChannels,
      },
    });
  }
}
