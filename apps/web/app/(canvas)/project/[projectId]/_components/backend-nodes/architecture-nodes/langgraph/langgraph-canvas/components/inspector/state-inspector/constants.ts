import {
  isTypesNode,
  isTypesRefNode,
  type CustomTypeItem,
  type CustomTypeField,
  type LangGraphStateChannel,
  type LangGraphCustomReducer,
  type LangGraphCanvasNode,
  type LangGraphTypesNode,
  isValuelessReducerAction,
} from "@workspace/canvas";

export interface BuiltInReducer {
  name: string;
  label: string;
  desc: string;
  typeHint: string;
}

export const DEFAULT_BUILT_IN_REDUCER: BuiltInReducer = {
  name: "replace",
  label: "replace (last-value-wins)",
  desc: "Direct assignment, overwriting previous value",
  typeHint: "primitive",
};

export const BUILT_IN_REDUCERS: BuiltInReducer[] = [
  DEFAULT_BUILT_IN_REDUCER,
  {
    name: "add_messages",
    label: "add_messages (LangGraph native: append, dedup & overwrite)",
    desc: "LangGraph's native addMessages with ID deduplication, message coercion, and Overwrite support",
    typeHint: "messages",
  },
  {
    name: "append",
    label: "append (array concat)",
    desc: "Appends incoming updates to the existing array",
    typeHint: "array",
  },
  {
    name: "concat_array",
    label: "concat_array (merge lists)",
    desc: "Concatenates array updates",
    typeHint: "array",
  },
  {
    name: "merge_object",
    label: "merge_object (dict merge)",
    desc: "Shallow dictionary merge: { ...prev, ...next }",
    typeHint: "object",
  },
];

export function getChannelReducerName(key?: string): string {
  const clean = (key || "var").replace(/[^a-zA-Z0-9_$]/g, "");
  if (!clean) return "stateReducer";
  const camel = clean.charAt(0).toLowerCase() + clean.slice(1);
  return `${camel}Reducer`;
}

export const DEFAULT_REDUCER_CODE = `(prev, next) => {
  // Check action sent by node (e.g. { action: "replace", payload: { value: ... } })
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next);
  const action = hasObjNext && "action" in next ? next.action : undefined;
  const payloadObj =
    hasObjNext && "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
      ? next.payload
      : (hasObjNext ? next : undefined);
  const incoming =
    payloadObj && "value" in payloadObj && payloadObj.value !== undefined
      ? payloadObj.value
      : (hasObjNext && "payload" in next ? undefined : next);

  // 1. Default update: when action is undefined, "", or "default"
  if (!action || action === "" || action === "default") {
    return incoming !== undefined ? incoming : prev;
  }

  // 2. Action: replace - explicitly replaces current value with incoming value
  // e.g. dispatch { my_var: { action: "replace", payload: { value: "new_value" } } }
  if (action === "replace") {
    return incoming;
  }

  // 3. Action: reset - resets to undefined or initial state
  // e.g. dispatch { my_var: { action: "reset" } }
  if (action === "reset") {
    return undefined;
  }

  return prev;
}`;

export const REDUCER_CODE_PRESETS = {
  chat: `(prev, next) => {
  const list = Array.isArray(prev) ? prev : [];
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next) && !(next instanceof BaseMessage);

  // Bare array dispatch = replace
  const action = Array.isArray(next) ? "set" : (hasObjNext && "action" in next ? next.action : undefined);

  // Extract payload object ({ action, payload: { value, ... } } with flat fallback)
  const payloadObj =
    hasObjNext && "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
      ? next.payload
      : (hasObjNext ? next : undefined);
  const payload = hasObjNext
    ? (payloadObj && "value" in payloadObj && payloadObj.value !== undefined
        ? payloadObj.value
        : (payloadObj && payloadObj !== next
            ? payloadObj
            : ("value" in next ? next.value : next)))
    : next;

  // Helper for role-specific message actions taking only string content input
  // Constructing the full BaseMessage instance inside the reducer body
  const readRoleMsgInput = () => {
    const rawNextPayload = hasObjNext && "payload" in next ? next.payload : undefined;
    const rawContent =
      (payloadObj && "content" in payloadObj && payloadObj.content !== undefined ? payloadObj.content : undefined) ??
      (payloadObj && "text" in payloadObj && payloadObj.text !== undefined ? payloadObj.text : undefined) ??
      (payloadObj && "value" in payloadObj && payloadObj.value !== undefined ? payloadObj.value : undefined) ??
      (hasObjNext && "content" in next && next.content !== undefined ? next.content : undefined) ??
      (typeof rawNextPayload === "string" ? rawNextPayload : undefined) ??
      (typeof payload === "string" ? payload : undefined);
    if (typeof rawContent !== "string") return null;
    const msgId =
      payloadObj && "id" in payloadObj && (typeof payloadObj.id === "string" || typeof payloadObj.id === "number")
        ? String(payloadObj.id)
        : ("msg_" + list.length + "_" + Date.now());
    return { msgId, content: rawContent };
  };

  // 1a. Action: addUserMessage / appendUserMessage - takes string content and builds HumanMessage
  // e.g. dispatch { action: "addUserMessage", payload: { content: "Hello!" } }
  if (action === "addUserMessage" || action === "appendUserMessage") {
    const input = readRoleMsgInput();
    if (!input) return list;
    return [...list, new HumanMessage({ id: input.msgId, content: input.content })];
  }

  // 1b. Action: addAssistantMessage / appendAssistantMessage - takes string content and builds AIMessage
  // e.g. dispatch { action: "addAssistantMessage", payload: { content: "Hi there!" } }
  if (action === "addAssistantMessage" || action === "appendAssistantMessage") {
    const input = readRoleMsgInput();
    if (!input) return list;
    return [...list, new AIMessage({ id: input.msgId, content: input.content })];
  }

  // 1c. Action: addSystemMessage / appendSystemMessage - takes string content and builds SystemMessage
  // e.g. dispatch { action: "addSystemMessage", payload: { content: "Be helpful." } }
  if (action === "addSystemMessage" || action === "appendSystemMessage") {
    const input = readRoleMsgInput();
    if (!input) return list;
    return [...list, new SystemMessage({ id: input.msgId, content: input.content })];
  }

  // 1. Action: reset / clear - clears conversation history
  if (action === "reset" || action === "clear") {
    return list.length === 0 ? list : [];
  }

  // 2. Action: pop - removes last message
  if (action === "pop") {
    return list.length ? list.slice(0, -1) : list;
  }

  // 3. Action: remove / filter - removes message by id or index
  if (action === "remove" || action === "filter") {
    const index = payloadObj && "index" in payloadObj && typeof payloadObj.index === "number"
      ? payloadObj.index
      : (typeof payload === "number" ? payload : undefined);

    if (index !== undefined) {
      return index >= 0 && index < list.length ? list.filter((_, i) => i !== index) : list;
    }

    const targetId = payloadObj && "id" in payloadObj
      ? payloadObj.id
      : (typeof payload === "object" && payload !== null && "id" in payload
          ? payload.id
          : (typeof payload === "string" || typeof payload === "number" ? payload : undefined));
    if (targetId === undefined) return list;

    const out = list.filter((it) => typeof it === "object" && it !== null && "id" in it ? it.id !== String(targetId) : true);
    return out.length === list.length ? list : out;
  }

  // 4. Action: update / upsert - in-place streaming message update by id
  if (action === "update" || action === "upsert") {
    if (typeof payload !== "object" || payload === null || Array.isArray(payload) || !("id" in payload) || payload.id === undefined) {
      return list;
    }
    const patchId = String(payload.id);
    const i = list.findIndex((m) => typeof m === "object" && m !== null && "id" in m && m.id === patchId);
    const nextContent = ("content" in payload && payload.content !== undefined)
      ? payload.content
      : (("text" in payload && payload.text !== undefined) ? payload.text : undefined);
    const existing = i !== -1 ? list[i] : undefined;
    const rawResolvedContent = nextContent !== undefined
      ? nextContent
      : (existing && typeof existing.content === "string" ? existing.content : "");
    const resolvedContent = typeof rawResolvedContent === "string"
      ? rawResolvedContent
      : JSON.stringify(rawResolvedContent);
    const nextRole = "role" in payload && typeof payload.role === "string"
      ? payload.role.toLowerCase()
      : ("sender" in payload && typeof payload.sender === "string"
          ? payload.sender.toLowerCase()
          : (existing && typeof existing.getType === "function" ? existing.getType() : "assistant"));
    const msgInit = { id: patchId, content: resolvedContent };
    const updated =
      nextRole === "system"
        ? new SystemMessage(msgInit)
        : (nextRole === "user" || nextRole === "human")
          ? new HumanMessage(msgInit)
          : new AIMessage(msgInit);
    if (i === -1) {
      return [...list, updated];
    }
    return list.map((m, j) => (j === i ? updated : m));
  }

  // 5. Action: stream / append_stream / chunk - appends a text delta to a streaming message
  if (action === "stream" || action === "append_stream" || action === "chunk") {
    const src = payloadObj || {};
    const delta =
      ("delta" in src && typeof src.delta === "string" ? src.delta : undefined) ??
      ("chunk" in src && typeof src.chunk === "string" ? src.chunk : undefined) ??
      ("text" in src && typeof src.text === "string" ? src.text : undefined) ??
      ("value" in src && typeof src.value === "string" ? src.value : "");
    const role = "role" in src && typeof src.role === "string" ? src.role : "assistant";
    const srcId = "id" in src && src.id !== undefined ? String(src.id) : undefined;

    let i = -1;
    if (srcId !== undefined) {
      i = list.findIndex((m) => typeof m === "object" && m !== null && "id" in m && m.id === srcId);
    } else {
      const last = list[list.length - 1];
      if (last && typeof last.getType === "function" && last.getType() === role && last.additional_kwargs?.streaming === true) {
        i = list.length - 1;
      }
    }

    if ("done" in src && src.done) {
      const doneTarget = i !== -1 ? list[i] : undefined;
      if (!doneTarget || doneTarget.additional_kwargs?.streaming !== true) return list;
      const doneContent = typeof doneTarget.content === "string" ? doneTarget.content : "";
      const finalized = doneTarget instanceof SystemMessage
        ? new SystemMessage({ id: doneTarget.id, content: doneContent })
        : doneTarget instanceof HumanMessage
          ? new HumanMessage({ id: doneTarget.id, content: doneContent })
          : new AIMessage({ id: doneTarget.id, content: doneContent });
      return list.map((m, j) => (j === i ? finalized : m));
    }

    if (typeof delta !== "string" || delta === "") return list;

    if (i === -1) {
      const msgId = srcId ?? ("msg_" + list.length + "_" + Date.now());
      const normRole = role.toLowerCase();
      const msg =
        normRole === "system"
          ? new SystemMessage({ id: msgId, content: delta, additional_kwargs: { streaming: true } })
          : (normRole === "user" || normRole === "human")
            ? new HumanMessage({ id: msgId, content: delta, additional_kwargs: { streaming: true } })
            : new AIMessage({ id: msgId, content: delta, additional_kwargs: { streaming: true } });
      return [...list, msg];
    }

    const target = list[i];
    if (!target) return list;
    const prevContent = typeof target.content === "string" ? target.content : "";
    const nextContent = prevContent + delta;
    const msgId = target.id ?? srcId;
    const normRole = role.toLowerCase();
    const updated =
      target instanceof SystemMessage || normRole === "system"
        ? new SystemMessage({ id: msgId, content: nextContent, additional_kwargs: { streaming: true } })
        : target instanceof HumanMessage || normRole === "user" || normRole === "human"
          ? new HumanMessage({ id: msgId, content: nextContent, additional_kwargs: { streaming: true } })
          : new AIMessage({ id: msgId, content: nextContent, additional_kwargs: { streaming: true } });
    return list.map((m, j) => (j === i ? updated : m));
  }

  const rawArr =
    payload == null || typeof payload === "number" ? [] :
    Array.isArray(payload) ? payload :
    (typeof payload === "object" && !(payload instanceof BaseMessage) && Object.keys(payload).length === 0 ? [] : [payload]);

  const items = [];
  for (let idx = 0; idx < rawArr.length; idx++) {
    const m = rawArr[idx];
    if (m == null || typeof m === "number") continue;
    if (m instanceof BaseMessage) {
      items.push(m);
      continue;
    }
    if (typeof m === "string") {
      items.push(new HumanMessage(m));
      continue;
    }
    if (typeof m === "object" && !Array.isArray(m)) {
      const rawRole = "role" in m && typeof m.role === "string"
        ? m.role.toLowerCase()
        : ("sender" in m && typeof m.sender === "string" ? m.sender.toLowerCase() : "user");
      const content = ("content" in m && m.content !== undefined)
        ? m.content
        : ("text" in m && m.text !== undefined ? m.text : "");
      const msgInit = "id" in m && m.id !== undefined ? { id: String(m.id), content } : content;
      if (rawRole === "system") {
        items.push(new SystemMessage(msgInit));
      } else if (rawRole === "assistant" || rawRole === "ai" || rawRole === "bot" || rawRole === "model") {
        items.push(new AIMessage(msgInit));
      } else {
        items.push(new HumanMessage(msgInit));
      }
    }
  }

  // 6. Action: set / replace - overwrites entire message history
  if (action === "set" || action === "replace") {
    return items.length === list.length && items.every((x, i) => Object.is(x, list[i])) ? list : items;
  }

  // 7. Action: append / add - appends messages
  if (action === "append" || action === "add") {
    return items.length ? [...list, ...items] : list;
  }

  // 8. Action: prepend - adds messages to start
  if (action === "prepend") {
    return items.length ? [...items, ...list] : list;
  }

  // 9. Default update: appends incoming messages or replaces if bare array is passed
  if (!action || action === "" || action === "default") {
    return items.length ? [...list, ...items] : list;
  }

  return list;
}`,
  array: `(prev, next) => {
  const list = Array.isArray(prev) ? prev : [];
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next);

  // Bare array dispatch = replace
  const action = Array.isArray(next) ? "set" : (hasObjNext && "action" in next ? next.action : undefined);

  // Extract payload object ({ action, payload: { value, ... } } with flat fallback)
  const payloadObj =
    hasObjNext && "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
      ? next.payload
      : (hasObjNext ? next : undefined);
  const incomingValue = hasObjNext
    ? (payloadObj && "value" in payloadObj && payloadObj.value !== undefined
        ? payloadObj.value
        : ("value" in next && next.value !== undefined ? next.value : undefined))
    : next;

  const items =
    incomingValue == null ? [] :
    Array.isArray(incomingValue) ? incomingValue :
    [incomingValue];

  // 1. Action: reset / clear - empties array
  // e.g. dispatch { items: { action: "reset" } }
  if (action === "reset" || action === "clear") {
    return list.length === 0 ? list : [];
  }

  // 2. Action: set / replace - overwrites entire array
  // e.g. dispatch { items: { action: "set", payload: { value: [1, 2, 3] } } }
  if (action === "set" || action === "replace") {
    return items.length === list.length && items.every((x, i) => Object.is(x, list[i])) ? list : items;
  }

  // 3. Action: append / add - appends items
  // e.g. dispatch { items: { action: "append", payload: { value: newItem } } }
  if (action === "append" || action === "add") {
    return items.length ? [...list, ...items] : list;
  }

  // 4. Action: prepend - adds items to front
  // e.g. dispatch { items: { action: "prepend", payload: { value: newItem } } }
  if (action === "prepend") {
    return items.length ? [...items, ...list] : list;
  }

  // 5. Action: pop - removes last element
  // e.g. dispatch { items: { action: "pop" } }
  if (action === "pop") {
    return list.length ? list.slice(0, -1) : list;
  }

  // 6. Action: remove / filter - removes by id or index or value
  // e.g. dispatch { items: { action: "remove", payload: { id: "123" } } }
  if (action === "remove" || action === "filter") {
    const index = payloadObj && "index" in payloadObj && typeof payloadObj.index === "number"
      ? payloadObj.index
      : (typeof incomingValue === "number" ? incomingValue : undefined);

    if (index !== undefined) {
      return index >= 0 && index < list.length ? list.filter((_, i) => i !== index) : list;
    }

    const target = payloadObj && "id" in payloadObj
      ? payloadObj.id
      : (typeof incomingValue === "object" && incomingValue !== null && "id" in incomingValue ? incomingValue.id : incomingValue);
    if (target === undefined) return list;

    const out = list.filter((it) =>
      !(typeof it === "object" && it !== null && "id" in it ? it.id === target : Object.is(it, target))
    );
    return out.length === list.length ? list : out;
  }

  // 7. Action: update / upsert - in-place update by id
  // e.g. dispatch { items: { action: "update", payload: { value: { id: "123", status: "done" } } } }
  if (action === "update" || action === "upsert") {
    const patchSource =
      typeof incomingValue === "object" && incomingValue !== null && !Array.isArray(incomingValue)
        ? incomingValue
        : (payloadObj && payloadObj !== next ? payloadObj : undefined);
    if (typeof patchSource !== "object" || patchSource === null || Array.isArray(patchSource) || !("id" in patchSource) || patchSource.id === undefined) {
      return list;
    }
    const patchId = patchSource.id;
    const i = list.findIndex((m) => typeof m === "object" && m !== null && "id" in m && m.id === patchId);
    if (i === -1) {
      return typeof incomingValue === "object" && incomingValue !== null && !Array.isArray(incomingValue)
        ? [...list, incomingValue]
        : list;
    }
    const existing = list[i];
    if (typeof existing !== "object" || existing === null) return list;
    const merged = { ...existing, ...patchSource };
    const unchanged = Object.keys(merged).every((k) => Object.is(Reflect.get(merged, k), Reflect.get(existing, k)));
    return unchanged ? list : list.map((m, j) => (j === i ? merged : m));
  }

  // 8. Default update: when action is undefined, "", or "default" (appends items or replaces if array)
  // e.g. dispatch { items: [newItem] } or { items: newItem }
  if (!action || action === "" || action === "default") {
    return items.length ? [...list, ...items] : list;
  }

  return list;
}`,
  primitiveArray: `(prev, next) => {
  const list = Array.isArray(prev) ? prev : [];
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next);

  // Bare array dispatch = replace
  const action = Array.isArray(next) ? "set" : (hasObjNext && "action" in next ? next.action : undefined);

  const payloadObj =
    hasObjNext && "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
      ? next.payload
      : (hasObjNext ? next : undefined);
  const payload = hasObjNext
    ? (payloadObj && "value" in payloadObj && payloadObj.value !== undefined
        ? payloadObj.value
        : ("value" in next && next.value !== undefined ? next.value : undefined))
    : next;

  const items = payload == null ? [] : (Array.isArray(payload) ? payload : [payload]);

  // 1. Action: reset / clear - empties array
  if (action === "reset" || action === "clear") {
    return list.length === 0 ? list : [];
  }

  // 2. Action: set / replace - overwrites entire array
  if (action === "set" || action === "replace") {
    return list.length === items.length && list.every((x, i) => Object.is(x, items[i])) ? list : items;
  }

  // 3. Action: append / add - appends items
  if (action === "append" || action === "add") {
    return items.length ? [...list, ...items] : list;
  }

  // 4. Action: prepend - adds items to front
  if (action === "prepend") {
    return items.length ? [...items, ...list] : list;
  }

  // 5. Action: pop - removes last element
  if (action === "pop") {
    return list.length ? list.slice(0, -1) : list;
  }

  // 6. Action: remove / filter - removes by index or by value
  if (action === "remove" || action === "filter") {
    const target = payloadObj && "value" in payloadObj ? payloadObj.value : payload;
    const index = payloadObj && "index" in payloadObj && typeof payloadObj.index === "number"
      ? payloadObj.index
      : (typeof payload === "number" ? payload : undefined);
    return list.filter((it, idx) => idx !== index && !Object.is(it, target));
  }

  // 7. Default: append or replace if array
  if (!action || action === "" || action === "default") {
    return items.length ? [...list, ...items] : list;
  }

  return list;
}`,
  object: `(prev, next) => {
  const hasObjPrev = typeof prev === "object" && prev !== null && !Array.isArray(prev);
  const current = hasObjPrev ? prev : {};
  if (typeof next !== "object" || next === null || Array.isArray(next)) return current;

  const action = "action" in next ? next.action : undefined;
  const nextPayload = "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
    ? next.payload
    : undefined;
  const valueObj = "value" in next && typeof next.value === "object" && next.value !== null && !Array.isArray(next.value)
    ? next.value
    : undefined;
  const nestedValue = nextPayload && "value" in nextPayload && typeof nextPayload.value === "object" && nextPayload.value !== null && !Array.isArray(nextPayload.value)
    ? nextPayload.value
    : undefined;
  const cleanPayload = nestedValue
    ? nestedValue
    : valueObj
      ? valueObj
      : Object.fromEntries(
          Object.entries(nextPayload || next).flatMap(([k, v]) =>
            k !== "action" && k !== "payload" && k !== "value" && typeof v === "string"
              ? [[k, v]]
              : [],
          ),
        );

  // 1. Action: reset / clear - empties object
  // e.g. dispatch { profile: { action: "reset" } }
  if (action === "reset" || action === "clear") {
    return hasObjPrev && Object.keys(prev).length === 0 ? prev : {};
  }

  // 2. Action: replace / set - overwrites entire object
  // e.g. dispatch { profile: { action: "replace", payload: { value: { status: "fresh" } } } }
  if (action === "replace" || action === "set") {
    return { ...cleanPayload };
  }

  // 3. Default update: shallow merges keys (when action is undefined, "", "default", "update", "patch")
  // e.g. dispatch { profile: { status: "active" } }
  if (!action || action === "" || action === "default" || action === "update" || action === "patch") {
    const merged = { ...current, ...cleanPayload };
    const prevKeys = Object.keys(current);
    const mergedKeys = Object.keys(merged);
    const unchanged = hasObjPrev && prevKeys.length === mergedKeys.length && prevKeys.every((k) => Object.is(Reflect.get(current, k), Reflect.get(merged, k)));
    return unchanged ? prev : merged;
  }

  return current;
}`,
  number: `(prev, next) => {
  const current = typeof prev === "number" && !Number.isNaN(prev) ? prev : 0;
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next);
  const action = hasObjNext && "action" in next ? next.action : undefined;

  // Extract payload object ({ action, payload: { value, amount } } with flat fallback)
  const payloadObj =
    hasObjNext && "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
      ? next.payload
      : (hasObjNext ? next : undefined);
  const rawValue =
    payloadObj && "value" in payloadObj && payloadObj.value !== undefined
      ? payloadObj.value
      : (hasObjNext && "payload" in next ? undefined : next);
  const numValue = Number(rawValue);
  const isValidNum = !Number.isNaN(numValue) && rawValue !== undefined && rawValue !== null;

  // 1. Default update: when action is undefined, "", or "default"
  // e.g. dispatch { count: 1 } or { count: { payload: { value: 1 } } }
  if (!action || action === "" || action === "default") {
    return isValidNum ? numValue : current;
  }

  // 2. Action: replace - explicitly replaces current number with new value
  // e.g. dispatch { count: { action: "replace", payload: { value: 42 } } }
  if (action === "replace" || action === "set") {
    return isValidNum ? numValue : current;
  }

  // 3. Action: increment - adds amount (default 1)
  // e.g. dispatch { count: { action: "increment", payload: { amount: 1 } } }
  if (action === "increment" || action === "add") {
    const step = isValidNum ? numValue : (payloadObj && "amount" in payloadObj ? Number(payloadObj.amount) || 1 : 1);
    return current + step;
  }

  // 4. Action: decrement - subtracts amount (default 1)
  // e.g. dispatch { count: { action: "decrement", payload: { amount: 1 } } }
  if (action === "decrement" || action === "subtract") {
    const step = isValidNum ? numValue : (payloadObj && "amount" in payloadObj ? Number(payloadObj.amount) || 1 : 1);
    return current - step;
  }

  // 5. Action: reset - resets counter to 0 or target value
  // e.g. dispatch { count: { action: "reset" } }
  if (action === "reset" || action === "clear") {
    return isValidNum ? numValue : 0;
  }

  return current;
}`,
  counterActions: `(prev, next) => {
  const current = typeof prev === "number" && !Number.isNaN(prev) ? prev : 0;
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next);
  const action = hasObjNext && "action" in next ? next.action : undefined;

  const payloadObj =
    hasObjNext && "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
      ? next.payload
      : (hasObjNext ? next : undefined);
  const rawValue =
    payloadObj && "value" in payloadObj && payloadObj.value !== undefined
      ? payloadObj.value
      : (hasObjNext && "payload" in next ? undefined : next);
  const numValue = Number(rawValue);
  const isValidNum = !Number.isNaN(numValue) && rawValue !== undefined && rawValue !== null;

  // 1. Default update: when action is undefined, "", or "default"
  if (!action || action === "" || action === "default") {
    return isValidNum ? numValue : current;
  }

  // 2. Action: replace - explicitly replaces current number
  if (action === "replace" || action === "set") {
    return isValidNum ? numValue : current;
  }

  // 3. Action: increment
  if (action === "increment" || action === "add") {
    const step = isValidNum ? numValue : (payloadObj && "amount" in payloadObj ? Number(payloadObj.amount) || 1 : 1);
    return current + step;
  }

  // 4. Action: decrement
  if (action === "decrement" || action === "subtract") {
    const step = isValidNum ? numValue : (payloadObj && "amount" in payloadObj ? Number(payloadObj.amount) || 1 : 1);
    return current - step;
  }

  // 5. Action: reset
  if (action === "reset" || action === "clear") {
    return isValidNum ? numValue : 0;
  }

  return current;
}`,
  string: `(prev, next) => {
  const current = typeof prev === "string" ? prev : "";
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next);
  const action = hasObjNext && "action" in next ? next.action : undefined;

  // Extract payload object ({ action, payload: { value, separator } } with flat fallback)
  const payloadObj =
    hasObjNext && "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
      ? next.payload
      : (hasObjNext ? next : undefined);
  const rawValue =
    payloadObj && "value" in payloadObj && payloadObj.value !== undefined
      ? payloadObj.value
      : (hasObjNext && "payload" in next ? undefined : next);
  const incoming = rawValue !== undefined && rawValue !== null ? String(rawValue) : "";

  // 1. Action: replace / set - explicitly replaces current string
  // e.g. dispatch { notes: { action: "replace", payload: { value: "new text" } } }
  if (action === "replace" || action === "set") {
    return incoming;
  }

  // 2. Action: append / concat - appends incoming text (supports optional separator)
  // e.g. dispatch { notes: { action: "append", payload: { value: "world" } } }
  if (action === "append" || action === "concat") {
    const sep = payloadObj && "separator" in payloadObj && payloadObj.separator !== undefined ? String(payloadObj.separator) : "";
    return current ? \`\${current}\${sep}\${incoming}\` : incoming;
  }

  // 3. Action: prepend - adds incoming text before the current string
  // e.g. dispatch { notes: { action: "prepend", payload: { value: "[INFO] " } } }
  if (action === "prepend") {
    const sep = payloadObj && "separator" in payloadObj && payloadObj.separator !== undefined ? String(payloadObj.separator) : "";
    return current ? \`\${incoming}\${sep}\${current}\` : incoming;
  }

  // 4. Action: reset / clear - clears the string
  // e.g. dispatch { notes: { action: "reset" } }
  if (action === "reset" || action === "clear") {
    return "";
  }

  // 5. Default update: concats incoming text directly (with optional separator)
  // e.g. dispatch { message: " second" }
  if (!action || action === "" || action === "default") {
    const sep = payloadObj && "separator" in payloadObj && payloadObj.separator !== undefined ? String(payloadObj.separator) : "";
    return current ? \`\${current}\${sep}\${incoming}\` : incoming;
  }

  return current;
}`,
  boolean: `(prev, next) => {
  const current = Boolean(prev);
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next);
  const action = hasObjNext && "action" in next ? next.action : undefined;
  const payloadObj =
    hasObjNext && "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
      ? next.payload
      : (hasObjNext ? next : undefined);
  const val =
    payloadObj && "value" in payloadObj && payloadObj.value !== undefined
      ? payloadObj.value
      : (hasObjNext && "payload" in next ? undefined : next);

  // 1. Default update: when action is undefined, "", or "default"
  // e.g. dispatch { is_active: true }
  if (!action || action === "" || action === "default") {
    return val !== undefined ? Boolean(val) : false;
  }

  // 2. Action: replace - explicitly sets boolean value
  // e.g. dispatch { is_active: { action: "replace", payload: { value: false } } }
  if (action === "replace" || action === "set") {
    return val !== undefined ? Boolean(val) : false;
  }

  // 3. Action: toggle - inverts boolean
  // e.g. dispatch { is_active: { action: "toggle" } }
  if (action === "toggle") {
    return !current;
  }

  // 4. Action: reset - resets to false
  // e.g. dispatch { is_active: { action: "reset" } }
  if (action === "reset" || action === "clear") {
    return false;
  }

  return current;
}`,
};

/**
 * Extracts fields from a CustomTypeItem, supporting:
 * 1. Explicit fields array
 * 2. Visual editor custom types
 * 3. Raw TypeScript interface / type code (regex parser)
 */
export function extractFieldsFromCustomType(
  customType?: CustomTypeItem | null,
): CustomTypeField[] {
  if (!customType) return [];

  // 1. Direct fields list from visual editor or package type
  if (Array.isArray(customType.fields) && customType.fields.length > 0) {
    return customType.fields.filter((f) => !f.isOmitted);
  }

  // 2. Parse from rawCode or typeAliasValue (e.g. interface / type definitions)
  const codeToParse = customType.rawCode || customType.typeAliasValue || "";
  if (!codeToParse) return [];

  let targetBlock = codeToParse;
  if (customType.name) {
    const blockRegex = new RegExp(
      `(?:interface|type)\\s+${customType.name}\\b[^{=]*[={]([^}]+)\\}?`,
      "s",
    );
    const blockMatch = blockRegex.exec(codeToParse);
    if (blockMatch && blockMatch[1]) {
      targetBlock = blockMatch[1];
    }
  }

  const fields: CustomTypeField[] = [];
  const fieldRegex = /([a-zA-Z_$][a-zA-Z0-9_$]*)\s*(\??)\s*:\s*([^;,\n}]+)/g;
  let match: RegExpExecArray | null;
  while ((match = fieldRegex.exec(targetBlock)) !== null) {
    const fieldName = match[1]?.trim();
    if (
      !fieldName ||
      fieldName === "interface" ||
      fieldName === "type" ||
      fieldName === "export"
    ) {
      continue;
    }
    const isOpt = match[2] === "?";
    const rawType = match[3]?.trim() || "string";
    fields.push({
      id: fieldName,
      name: fieldName,
      type: rawType,
      required: !isOpt,
    });
  }
  return fields;
}

/**
 * Extracts allowed string literal values from enumValues or union string types (e.g. '"AI" | "HUMAN" | "SYSTEM"').
 */
export function getAllowedEnumValues(field?: CustomTypeField | null): string[] {
  if (!field) return [];
  if (Array.isArray(field.enumValues) && field.enumValues.length > 0) {
    return field.enumValues;
  }
  if (field.type && field.type.includes("|")) {
    const parts = field.type.split("|").map((p) => p.trim());
    const literals = parts
      .map((p) => {
        const match = p.match(/^["']([^"']+)["']$/);
        return match ? match[1] : null;
      })
      .filter((v): v is string => Boolean(v));
    if (literals.length > 0) {
      return literals;
    }
  }
  return [];
}

/**
 * Algorithmically checks whether a given field configuration represents an array of chat/message objects
 * or a streamable string.
 * Primitive arrays (string[], number[], boolean[], any[]) and non-message object arrays (User[], Product[], {id, name}[])
 * are NEVER streamable message streams.
 */
export function isFieldStreamable(
  type?: string,
  isArray?: boolean,
  name?: string,
  customTypeSchema?: CustomTypeItem | null,
): boolean {
  const isArr = Boolean(isArray || type?.endsWith("[]") || type === "array");

  if (!isArr) {
    const cleanType = (type || "string").toLowerCase().trim();
    return cleanType === "string";
  }

  const cleanBase = (type || "").replace(/\[\]$/, "").toLowerCase().trim();

  // Primitive arrays are never streaming message streams
  if (["string", "number", "boolean", "any", "unknown"].includes(cleanBase)) {
    return false;
  }

  // If a custom schema is provided, inspect its structure algorithmically
  if (customTypeSchema) {
    const typeName = (customTypeSchema.name || "").toLowerCase();
    const isNamedMessage = typeName.includes("message") || typeName.includes("chat");
    const fields = extractFieldsFromCustomType(customTypeSchema);
    const hasContent = fields.some((sf) =>
      ["content", "text", "delta", "chunk", "body"].includes(sf.name.toLowerCase()),
    );
    const hasSenderOrRole = fields.some((sf) =>
      ["sender", "role", "author", "speaker"].includes(sf.name.toLowerCase()),
    );
    const hasStreaming = fields.some((sf) =>
      ["streaming", "isstreaming"].includes(sf.name.toLowerCase()),
    );

    if (isNamedMessage && hasContent) return true;
    if (hasContent && (hasSenderOrRole || hasStreaming)) return true;
    return false;
  }

  // If no schema loaded yet, check type name (must explicitly be Message / Chat related)
  if (cleanBase.includes("message") || cleanBase.includes("chat")) {
    return true;
  }

  // Generic "array" or "object" with explicit chat/message field name
  if ((cleanBase === "array" || cleanBase === "object" || !cleanBase) && name) {
    const cleanName = name.toLowerCase();
    return cleanName.includes("message") || cleanName.includes("chat");
  }

  return false;
}

/**
 * Returns a safe default value literal string for a field based on its type.
 */
export function getDefaultValueForField(field: CustomTypeField): string {
  if (field.defaultValue !== undefined && field.defaultValue !== "") {
    const raw = String(field.defaultValue);
    if (
      (raw.startsWith('"') && raw.endsWith('"')) ||
      (raw.startsWith("'") && raw.endsWith("'")) ||
      raw === "true" ||
      raw === "false" ||
      !Number.isNaN(Number(raw)) ||
      raw.startsWith("{") ||
      raw.startsWith("[")
    ) {
      return raw;
    }
    return JSON.stringify(raw);
  }
  if (field.required === false) {
    return "undefined";
  }
  if (Array.isArray(field.enumValues) && field.enumValues.length > 0) {
    return JSON.stringify(field.enumValues[0]);
  }
  const t = (field.type || "string").toLowerCase().trim();
  if (field.isArray || t.endsWith("[]") || t.startsWith("array<") || t === "array") {
    return "[]";
  }
  if (t === "number" || t === "float" || t === "int" || t === "integer") {
    return "0";
  }
  if (t === "boolean" || t === "bool") {
    return "false";
  }
  if (t === "string" || t === "text") {
    return '""';
  }
  if (t === "object" || t.startsWith("{") || t.startsWith("record<")) {
    return "{}";
  }
  if (t === "enum") {
    return '""';
  }
  if (field.type && field.type.includes("|")) {
    const parts = field.type.split("|").map((p) => p.trim());
    const firstLiteral = parts.find(
      (p) => (p.startsWith('"') && p.endsWith('"')) || (p.startsWith("'") && p.endsWith("'")),
    );
    if (firstLiteral) {
      return firstLiteral;
    }
  }
  return '""';
}

/**
 * Generates an action-aware, schema-safe reducer for a custom type / interface.
 * Guarantees required properties exist and never outputs raw {} or leaked action metadata.
 */
export function generateSchemaAwareReducerCode(
  customType: CustomTypeItem,
): string {
  const fields = extractFieldsFromCustomType(customType);

  const initialLines = fields.length > 0
    ? fields.map((f) => `    ${f.name}: ${getDefaultValueForField(f)},`).join("\n") + "\n"
    : "";

  const typeLabel = customType.name ? ` for ${customType.name}` : "";

  return `(prev, next) => {
  // Initial shape guaranteed by type schema${typeLabel}
  const initial = {
${initialLines}  };

  const hasObjPrev = typeof prev === "object" && prev !== null && !Array.isArray(prev);
  if (typeof next !== "object" || next === null || Array.isArray(next)) {
    return hasObjPrev ? prev : initial;
  }

  const action = "action" in next ? next.action : undefined;
  const nextPayload = "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
    ? next.payload
    : undefined;
  const valueObj = "value" in next && typeof next.value === "object" && next.value !== null && !Array.isArray(next.value)
    ? next.value
    : undefined;
  const rawPayload = nextPayload
    ? ("value" in nextPayload && typeof nextPayload.value === "object" && nextPayload.value !== null && !Array.isArray(nextPayload.value)
        ? nextPayload.value
        : nextPayload)
    : (valueObj || next);
  const payload = Object.fromEntries(
    Object.entries(rawPayload).filter(([k, v]) => k !== "action" && v !== undefined)
  );

  // 1. Action: reset / clear - restores initial typed shape
  // e.g. dispatch { action: "reset" }
  if (action === "reset" || action === "clear") {
    const unchanged =
      hasObjPrev &&
      Object.keys(prev).length === Object.keys(initial).length &&
      Object.keys(prev).every((k) => Object.is(Reflect.get(prev, k), Reflect.get(initial, k)));
    return unchanged ? prev : initial;
  }

  // 2. Action: replace / set - overwrites with incoming values (defaults missing fields)
  // e.g. dispatch { action: "replace", payload: { value: { ... } } }
  if (action === "replace" || action === "set") {
    const nextState = { ...initial, ...payload };
    const unchanged =
      hasObjPrev &&
      Object.keys(prev).length === Object.keys(nextState).length &&
      Object.keys(prev).every((k) => Object.is(Reflect.get(prev, k), Reflect.get(nextState, k)));
    return unchanged ? prev : nextState;
  }

  // 3. Default update: shallow merges keys while preserving schema integrity
  // e.g. dispatch { id: "1" } or { action: "update", payload: { value: { name: "Alice" } } }
  if (!action || action === "" || action === "default" || action === "update" || action === "patch") {
    const definedPrev = hasObjPrev
      ? Object.fromEntries(Object.entries(prev).filter(([, v]) => v !== undefined))
      : {};
    const base = hasObjPrev ? { ...initial, ...definedPrev } : initial;
    const merged = { ...base, ...payload };
    const unchanged =
      hasObjPrev &&
      Object.keys(prev).length === Object.keys(merged).length &&
      Object.keys(prev).every((k) => Object.is(Reflect.get(prev, k), Reflect.get(merged, k)));
    return unchanged ? prev : merged;
  }

  return hasObjPrev ? prev : initial;
};`;
}

/**
 * Generates an action-aware, schema-safe array reducer for a custom type / interface.
 * Handles append, prepend, pop, remove by id/index, replace/set, and reset.
 */
export function generateSchemaAwareArrayReducerCode(
  customType: CustomTypeItem,
): string {
  const fields = extractFieldsFromCustomType(customType);
  const typeLabel = customType.name ? ` for ${customType.name}[]` : "";
  const idField = fields.find((f) => f.name === "id" || f.name === "_id")?.name || "id";
  const typeNameLower = (customType.name || "").toLowerCase();
  const isNamedMessage = typeNameLower.includes("message") || typeNameLower.includes("chat");
  const hasContentField = fields.some((f) => f.name === "content" || f.name === "text" || f.name === "delta");
  const hasSenderOrRoleField = fields.some((f) => f.name === "sender" || f.name === "role");

  // Only message/chat types should have a streaming action block
  const isMsg = isNamedMessage || (hasContentField && hasSenderOrRoleField);
  const isLangChainMsg = ["basemessage", "humanmessage", "systemmessage", "aimessage"].includes(
    typeNameLower,
  );

  const hasSender = fields.some((f) => f.name === "sender") || customType.name === "Message";
  const hasRole = fields.some((f) => f.name === "role") || (!hasSender && customType.name === "ChatMessage");
  const hasStreaming = fields.some((f) => f.name === "streaming");
  const contentProp = fields.find((f) => f.name === "content" || f.name === "text" || f.name === "delta")?.name || "content";

  const idFieldType = (fields.find((f) => f.name === idField)?.type || "string").toLowerCase().trim();
  const isNumericId = idFieldType === "number" || idFieldType === "int" || idFieldType === "integer" || idFieldType === "float";

  const senderField = fields.find((f) => f.name === "sender");
  const senderEnumValues = getAllowedEnumValues(senderField);
  const userSenderVal =
    senderEnumValues.find((v) => /user|human/i.test(v)) ||
    (senderEnumValues.length > 1 ? senderEnumValues[1] : senderEnumValues[0]) ||
    "USER";
  const aiSenderVal =
    senderEnumValues.find((v) => /ai|assistant|bot|model/i.test(v)) ||
    senderEnumValues[0] ||
    "AI";
  const systemSenderVal =
    senderEnumValues.find((v) => /system/i.test(v)) ||
    (senderEnumValues.length > 0 ? aiSenderVal : (/^[A-Z_]+$/.test(userSenderVal) ? "SYSTEM" : "system"));
  let senderReducerExpr = `(typeof src === "object" && src !== null && "role" in src && typeof src.role === "string" && src.role.toLowerCase() === "user" ? ${JSON.stringify(userSenderVal)} : ${JSON.stringify(aiSenderVal)})`;
  if (senderEnumValues.length > 0) {
    const branches = senderEnumValues
      .map((v) => `(typeof src === "object" && src !== null && "sender" in src && src.sender === ${JSON.stringify(v)}) ? ${JSON.stringify(v)} : `)
      .join("");
    senderReducerExpr = `${branches}${senderReducerExpr}`;
  } else {
    senderReducerExpr = `(typeof src === "object" && src !== null && "sender" in src && typeof src.sender === "string") ? src.sender : ${senderReducerExpr}`;
  }
  const senderCode = hasSender ? `          sender: ${senderReducerExpr},\n` : "";

  const roleField = fields.find((f) => f.name === "role");
  const roleEnumValues = getAllowedEnumValues(roleField);
  const assistantRoleVal =
    roleEnumValues.find((v) => /assistant|ai|bot|model/i.test(v)) ||
    roleEnumValues[0] ||
    "assistant";
  const userRoleVal =
    roleEnumValues.find((v) => /user|human/i.test(v)) ||
    (roleEnumValues.length > 0 ? assistantRoleVal : (/^[A-Z_]+$/.test(assistantRoleVal) ? "USER" : "user"));
  const systemRoleVal =
    roleEnumValues.find((v) => /system/i.test(v)) ||
    (roleEnumValues.length > 0 ? assistantRoleVal : (/^[A-Z_]+$/.test(assistantRoleVal) ? "SYSTEM" : "system"));

  let roleReducerExpr = `${JSON.stringify(assistantRoleVal)}`;
  if (roleEnumValues.length > 0) {
    const branches = roleEnumValues
      .map((v) => `(typeof src === "object" && src !== null && "role" in src && src.role === ${JSON.stringify(v)}) ? ${JSON.stringify(v)} : `)
      .join("");
    roleReducerExpr = `${branches}${roleReducerExpr}`;
  } else {
    roleReducerExpr = `(typeof src === "object" && src !== null && "role" in src && typeof src.role === "string") ? src.role : ${roleReducerExpr}`;
  }
  const roleCode = hasRole ? `          role: ${roleReducerExpr},\n` : "";

  const buildMsgObjectProps = (opts: {
    indent: string;
    idExpr: string;
    contentExpr: string;
    roleExpr: string;
    senderExpr: string;
    streamingExpr: string;
    srcVar?: string;
  }): string => {
    const lines: string[] = [];
    const seen = new Set<string>();
    const pushLine = (prop: string, expr: string) => {
      if (seen.has(prop)) return;
      seen.add(prop);
      lines.push(`${opts.indent}${prop}: ${expr},`);
    };

    if (fields.length > 0) {
      for (const f of fields) {
        const fname = f.name;
        const fType = (f.type || "string").toLowerCase().trim();
        if (fname === idField) {
          pushLine(fname, opts.idExpr);
        } else if (fname === contentProp) {
          pushLine(fname, opts.contentExpr);
        } else if (fname === "role") {
          pushLine(fname, opts.roleExpr);
        } else if (fname === "sender") {
          pushLine(fname, opts.senderExpr);
        } else if (fname === "streaming") {
          pushLine(fname, opts.streamingExpr);
        } else if (/^(timestamp|createdat|created_at|updatedat|updated_at)$/i.test(fname)) {
          const tsFallback = fType === "number" ? "Date.now()" : "new Date().toISOString()";
          const tsExpr = opts.srcVar
            ? `("${fname}" in ${opts.srcVar} && typeof ${opts.srcVar}.${fname} === ${JSON.stringify(fType === "number" ? "number" : "string")} ? ${opts.srcVar}.${fname} : ${tsFallback})`
            : tsFallback;
          pushLine(fname, tsExpr);
        } else if (f.required !== false || f.defaultValue !== undefined) {
          const defVal = getDefaultValueForField(f);
          const enums = getAllowedEnumValues(f);
          if (opts.srcVar && enums.length > 0) {
            const branches = enums
              .map((v) => `("${fname}" in ${opts.srcVar} && ${opts.srcVar}.${fname} === ${JSON.stringify(v)}) ? ${JSON.stringify(v)} : `)
              .join("");
            pushLine(fname, `${branches}${defVal}`);
          } else if (opts.srcVar && (fType === "string" || fType === "number" || fType === "boolean")) {
            pushLine(
              fname,
              `("${fname}" in ${opts.srcVar} && typeof ${opts.srcVar}.${fname} === ${JSON.stringify(fType)} ? ${opts.srcVar}.${fname} : ${defVal})`,
            );
          } else {
            pushLine(fname, defVal);
          }
        }
      }
    }

    if (!seen.has(idField)) pushLine(idField, opts.idExpr);
    if (hasSender && !seen.has("sender")) pushLine("sender", opts.senderExpr);
    if (hasRole && !seen.has("role")) pushLine("role", opts.roleExpr);
    if (!seen.has(contentProp)) pushLine(contentProp, opts.contentExpr);
    if (hasStreaming && !seen.has("streaming")) pushLine("streaming", opts.streamingExpr);

    return lines.join("\n");
  };

  const roleSrcMExpr = roleEnumValues.length > 0
    ? `${roleEnumValues.map((v) => `("role" in m && m.role === ${JSON.stringify(v)}) ? ${JSON.stringify(v)} : `).join("")}${JSON.stringify(userRoleVal)}`
    : `("role" in m && typeof m.role === "string" ? m.role : ${JSON.stringify(userRoleVal)})`;
  const senderSrcMExpr = senderEnumValues.length > 0
    ? `${senderEnumValues.map((v) => `("sender" in m && m.sender === ${JSON.stringify(v)}) ? ${JSON.stringify(v)} : `).join("")}${JSON.stringify(userSenderVal)}`
    : `("sender" in m && typeof m.sender === "string" ? m.sender : ("role" in m && typeof m.role === "string" && (m.role.toLowerCase() === "assistant" || m.role.toLowerCase() === "ai") ? ${JSON.stringify(aiSenderVal)} : ${JSON.stringify(userSenderVal)}))`;

  const streamingCode = hasStreaming
    ? `          streaming: true,\n`
    : "";
  const updateStreamingCode = hasStreaming
    ? `, streaming: true`
    : "";

  const targetLastCheck = hasRole
    ? `typeof last === "object" && last !== null && "role" in last && last.role === role${hasStreaming ? ` && "streaming" in last && last.streaming === true` : ""}`
    : hasSender
    ? `typeof last === "object" && last !== null && "sender" in last && last.sender === ("sender" in src ? src.sender : ${JSON.stringify(aiSenderVal)})${hasStreaming ? ` && "streaming" in last && last.streaming === true` : ""}`
    : `${hasStreaming ? `typeof last === "object" && last !== null && "streaming" in last && last.streaming === true` : `typeof last === "object" && last !== null`}`;

  const streamBlock = isMsg
    ? isLangChainMsg
      ? `

  // 9. Action: stream / append_stream / chunk - appends a text delta to a streaming message
  // e.g. dispatch { action: "stream", payload: { id: "a1", delta: "Hel" } }
  //      dispatch { action: "stream", payload: { id: "a1", done: true } }
  //      dispatch { action: "stream", payload: { delta: "lo" } }
  if (action === "stream" || action === "append_stream" || action === "chunk") {
    const src = payloadObj || {};
    const delta =
      ("delta" in src && typeof src.delta === "string" ? src.delta : undefined) ??
      ("chunk" in src && typeof src.chunk === "string" ? src.chunk : undefined) ??
      ("text" in src && typeof src.text === "string" ? src.text : undefined) ??
      ("value" in src && typeof src.value === "string" ? src.value : "");
    const role = "role" in src && typeof src.role === "string" ? src.role : "assistant";
    const srcId = "id" in src && src.id !== undefined ? String(src.id) : undefined;

    let i = -1;
    if (srcId !== undefined) {
      i = list.findIndex((m) => m instanceof BaseMessage && m.id === srcId);
    } else {
      const last = list[list.length - 1];
      if (last instanceof BaseMessage && last.getType() === role && last.additional_kwargs?.streaming === true) {
        i = list.length - 1;
      }
    }

    if ("done" in src && src.done) {
      const doneTarget = i !== -1 ? list[i] : undefined;
      if (!doneTarget || doneTarget.additional_kwargs?.streaming !== true) return list;
      const doneContent = typeof doneTarget.content === "string" ? doneTarget.content : "";
      const finalized = doneTarget instanceof SystemMessage
        ? new SystemMessage({ id: doneTarget.id, content: doneContent })
        : doneTarget instanceof HumanMessage
          ? new HumanMessage({ id: doneTarget.id, content: doneContent })
          : new AIMessage({ id: doneTarget.id, content: doneContent });
      return list.map((m, j) => (j === i ? finalized : m));
    }

    if (typeof delta !== "string" || delta === "") return list;

    if (i === -1) {
      const msgId = srcId ?? ("msg_" + list.length + "_" + Date.now());
      const normRole = role.toLowerCase();
      const msg =
        normRole === "system"
          ? new SystemMessage({ id: msgId, content: delta, additional_kwargs: { streaming: true } })
          : (normRole === "user" || normRole === "human")
            ? new HumanMessage({ id: msgId, content: delta, additional_kwargs: { streaming: true } })
            : new AIMessage({ id: msgId, content: delta, additional_kwargs: { streaming: true } });
      return [...list, msg];
    }

    const target = list[i];
    if (!target) return list;
    const prevContent = typeof target.content === "string" ? target.content : "";
    const nextContent = prevContent + delta;
    const msgId = target.id ?? srcId;
    const normRole = role.toLowerCase();
    const updated =
      target instanceof SystemMessage || normRole === "system"
        ? new SystemMessage({ id: msgId, content: nextContent, additional_kwargs: { streaming: true } })
        : target instanceof HumanMessage || normRole === "user" || normRole === "human"
          ? new HumanMessage({ id: msgId, content: nextContent, additional_kwargs: { streaming: true } })
          : new AIMessage({ id: msgId, content: nextContent, additional_kwargs: { streaming: true } });
    return list.map((m, j) => (j === i ? updated : m));
  }`
      : `

  // 9. Action: stream / append_stream / chunk - appends a text delta to a streaming message
  // e.g. dispatch { action: "stream", payload: { id: "a1", delta: "Hel" } }
  //      dispatch { action: "stream", payload: { id: "a1", done: true } }
  //      dispatch { action: "stream", payload: { delta: "lo" } }
  if (action === "stream" || action === "append_stream" || action === "chunk") {
    const src = payloadObj || {};
    const delta =
      ("delta" in src && typeof src.delta === "string" ? src.delta : undefined) ??
      ("chunk" in src && typeof src.chunk === "string" ? src.chunk : undefined) ??
      ("text" in src && typeof src.text === "string" ? src.text : undefined) ??
      ("value" in src && typeof src.value === "string" ? src.value : "");
    const role = "role" in src && typeof src.role === "string" ? src.role : "assistant";
    const rawSrcId = "id" in src && (typeof src.id === "string" || typeof src.id === "number") ? src.id : undefined;
    const srcId = ${isNumericId ? 'rawSrcId !== undefined ? Number(rawSrcId) : undefined' : 'rawSrcId !== undefined ? String(rawSrcId) : undefined'};

    // Find target: by id if given, otherwise the last message that is actively streaming
    let i = -1;
    if (srcId !== undefined) {
      i = list.findIndex((m) => typeof m === "object" && m !== null && (${idField === "id" ? `"id" in m && m.id === srcId` : `"${idField}" in m ? m.${idField} === srcId : ("id" in m && m.id === srcId)`}));
    } else {
      const last = list[list.length - 1];
      if (${targetLastCheck}) i = list.length - 1;
    }

    // done => mark the target as finished
    if ("done" in src && src.done) {
      const doneTarget = i !== -1 ? list[i] : undefined;
      if (typeof doneTarget !== "object" || doneTarget === null${hasStreaming ? ` || ("streaming" in doneTarget && doneTarget.streaming === false)` : ""}) return list;
      return list.map((m, j) => (j === i && typeof m === "object" && m !== null ? { ...m${hasStreaming ? ", streaming: false" : ""} } : m));
    }

    if (typeof delta !== "string" || delta === "") return list;

    // No target => start a new message (uses the provided id, or generates one)
    if (i === -1) {
      return [
        ...list,
        {
${buildMsgObjectProps({
  indent: "          ",
  idExpr: isNumericId ? `(typeof srcId === "number" ? srcId : list.length + 1)` : `srcId ?? \`msg_\${list.length}_\${Date.now()}\``,
  contentExpr: "delta",
  roleExpr: roleReducerExpr,
  senderExpr: senderReducerExpr,
  streamingExpr: "true",
})}
        },
      ];
    }

    // Target found => append the delta
    const target = list[i];
    if (typeof target !== "object" || target === null) return list;
    const prevContent = "${contentProp}" in target && typeof target.${contentProp} === "string" ? target.${contentProp} : "";
    return list.map((m, j) =>
      j === i && typeof m === "object" && m !== null ? { ...m, ${contentProp}: prevContent + delta${updateStreamingCode} } : m
    );
  }`
    : "";

  return `(prev, next) => {
  // Array reducer${typeLabel}
  const list = Array.isArray(prev) ? prev : [];
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next)${isLangChainMsg ? " && !(next instanceof BaseMessage)" : ""};

  // Bare array dispatch = replace
  const action = Array.isArray(next) ? "set" : (hasObjNext && "action" in next ? next.action : undefined);

  // Extract payload object ({ action, payload: { value, ... } } with flat fallback)
  const payloadObj =
    hasObjNext && "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
      ? next.payload
      : (hasObjNext ? next : undefined);
  const payload = hasObjNext
    ? (payloadObj && "value" in payloadObj && payloadObj.value !== undefined
        ? payloadObj.value
        : (payloadObj && payloadObj !== next
            ? payloadObj
            : ("value" in next ? next.value : next)))
    : next;

  const rawList =
    payload == null${isLangChainMsg ? " || typeof payload === \"number\"" : ""} ? [] :
    Array.isArray(payload) ? payload :
    (typeof payload === "object"${isLangChainMsg ? " && !(payload instanceof BaseMessage)" : ""} && Object.keys(payload).length === 0 ? [] : [payload]);

  ${isLangChainMsg ? `const items = [];
  for (let idx = 0; idx < rawList.length; idx++) {
    const m = rawList[idx];
    if (m == null || typeof m === "number") continue;
    if (m instanceof BaseMessage) {
      items.push(m);
      continue;
    }
    if (typeof m === "string") {
      items.push(new HumanMessage(m));
      continue;
    }
    if (typeof m === "object" && !Array.isArray(m)) {
      const role = "role" in m && typeof m.role === "string"
        ? m.role.toLowerCase()
        : ("sender" in m && typeof m.sender === "string" ? m.sender.toLowerCase() : "user");
      const rawContent = ("content" in m && m.content !== undefined)
        ? m.content
        : ("text" in m && m.text !== undefined ? m.text : "");
      const content = typeof rawContent === "string" ? rawContent : JSON.stringify(rawContent);
      const msgInit = "id" in m && m.id !== undefined ? { id: String(m.id), content } : content;
      if (role === "system") {
        items.push(new SystemMessage(msgInit));
      } else if (role === "assistant" || role === "ai" || role === "bot" || role === "model") {
        items.push(new AIMessage(msgInit));
      } else {
        items.push(new HumanMessage(msgInit));
      }
    }
  }` : isMsg ? `const items = list.slice(0, 0);
  for (let idx = 0; idx < rawList.length; idx++) {
    const m = rawList[idx];
    if (m == null || typeof m === "number" || typeof m === "boolean" || Array.isArray(m)) continue;
    const fallbackId = ${isNumericId ? "list.length + items.length + 1" : '`msg_${list.length + items.length}_${Date.now()}`'};
    if (typeof m === "string") {
      items.push({
${buildMsgObjectProps({
  indent: "        ",
  idExpr: "fallbackId",
  contentExpr: "m",
  roleExpr: JSON.stringify(userRoleVal),
  senderExpr: JSON.stringify(userSenderVal),
  streamingExpr: "false",
})}
      });
      continue;
    }
    if (typeof m === "object") {
      const resolvedContent =
        ("${contentProp}" in m && typeof m.${contentProp} === "string" ? m.${contentProp} : undefined) ??
        ("content" in m && typeof m.content === "string" ? m.content : undefined) ??
        ("text" in m && typeof m.text === "string" ? m.text : "");
      items.push({
${buildMsgObjectProps({
  indent: "        ",
  idExpr: isNumericId
    ? `("${idField}" in m && typeof m.${idField} === "number" ? m.${idField} : ("id" in m && typeof m.id === "number" ? m.id : fallbackId))`
    : `("${idField}" in m && (typeof m.${idField} === "string" || typeof m.${idField} === "number") ? String(m.${idField}) : ("id" in m && (typeof m.id === "string" || typeof m.id === "number") ? String(m.id) : fallbackId))`,
  contentExpr: "resolvedContent",
  roleExpr: roleSrcMExpr,
  senderExpr: senderSrcMExpr,
  streamingExpr: `("streaming" in m && typeof m.streaming === "boolean" ? m.streaming : false)`,
  srcVar: "m",
})}
      });
    }
  }` : `const items = rawList;`}${isMsg ? `

  // Helper for role-specific message actions taking only string content input
  // Constructs remaining message fields inside the reducer body
  const readRoleMsgInput = () => {
    const rawNextPayload = hasObjNext && "payload" in next ? next.payload : undefined;
    const rawContent =
      (payloadObj && "content" in payloadObj && payloadObj.content !== undefined ? payloadObj.content : undefined) ??
      (payloadObj && "text" in payloadObj && payloadObj.text !== undefined ? payloadObj.text : undefined) ??
      (payloadObj && "value" in payloadObj && payloadObj.value !== undefined ? payloadObj.value : undefined) ??
      (hasObjNext && "content" in next && next.content !== undefined ? next.content : undefined) ??
      (typeof rawNextPayload === "string" ? rawNextPayload : undefined) ??
      (typeof payload === "string" ? payload : undefined);
    if (typeof rawContent !== "string") return null;
    const msgId = ${isNumericId
      ? `(payloadObj && "id" in payloadObj && typeof payloadObj.id === "number" ? payloadObj.id : (list.length + 1))`
      : `(payloadObj && "id" in payloadObj && (typeof payloadObj.id === "string" || typeof payloadObj.id === "number") ? String(payloadObj.id) : ("msg_" + list.length + "_" + Date.now()))`};
    return { msgId, content: rawContent };
  };

  // 0a. Action: addUserMessage / appendUserMessage - takes string content and builds full message
  if (action === "addUserMessage" || action === "appendUserMessage") {
    const input = readRoleMsgInput();
    if (!input) return list;
    return [
      ...list,
${isLangChainMsg ? `      new HumanMessage({ id: input.msgId, content: input.content }),` : `      {\n${buildMsgObjectProps({
  indent: "        ",
  idExpr: "input.msgId",
  contentExpr: "input.content",
  roleExpr: JSON.stringify(userRoleVal),
  senderExpr: JSON.stringify(userSenderVal),
  streamingExpr: "false",
})}\n      },`}
    ];
  }

  // 0b. Action: addAssistantMessage / appendAssistantMessage - takes string content and builds full message
  if (action === "addAssistantMessage" || action === "appendAssistantMessage") {
    const input = readRoleMsgInput();
    if (!input) return list;
    return [
      ...list,
${isLangChainMsg ? `      new AIMessage({ id: input.msgId, content: input.content }),` : `      {\n${buildMsgObjectProps({
  indent: "        ",
  idExpr: "input.msgId",
  contentExpr: "input.content",
  roleExpr: JSON.stringify(assistantRoleVal),
  senderExpr: JSON.stringify(aiSenderVal),
  streamingExpr: "false",
})}\n      },`}
    ];
  }

  // 0c. Action: addSystemMessage / appendSystemMessage - takes string content and builds full message
  if (action === "addSystemMessage" || action === "appendSystemMessage") {
    const input = readRoleMsgInput();
    if (!input) return list;
    return [
      ...list,
${isLangChainMsg ? `      new SystemMessage({ id: input.msgId, content: input.content }),` : `      {\n${buildMsgObjectProps({
  indent: "        ",
  idExpr: "input.msgId",
  contentExpr: "input.content",
  roleExpr: JSON.stringify(systemRoleVal),
  senderExpr: JSON.stringify(systemSenderVal),
  streamingExpr: "false",
})}\n      },`}
    ];
  }` : ""}

  // 1. Action: reset / clear - resets array to empty
  // e.g. dispatch { action: "reset" }
  if (action === "reset" || action === "clear") {
    return list.length === 0 ? list : [];
  }

  // 2. Action: set / replace - overwrites entire array
  // e.g. dispatch { action: "set", payload: { value: [...] } }
  if (action === "set" || action === "replace") {
    return items.length === list.length && items.every((x, i) => Object.is(x, list[i])) ? list : items;
  }

  // 3. Action: append / add - appends item(s) to array
  // e.g. dispatch { action: "append", payload: { value: newItem } }
  if (action === "append" || action === "add") {
    return items.length ? [...list, ...items] : list;
  }

  // 4. Action: prepend - adds item(s) to front of array
  // e.g. dispatch { action: "prepend", payload: { value: newItem } }
  if (action === "prepend") {
    return items.length ? [...items, ...list] : list;
  }

  // 5. Action: pop - removes last element
  // e.g. dispatch { action: "pop" }
  if (action === "pop") {
    return list.length ? list.slice(0, -1) : list;
  }

  // 6. Action: remove / filter - removes item by id or index
  // e.g. dispatch { action: "remove", payload: { id: "123" } } or { action: "remove", payload: { value: 0 } }
  if (action === "remove" || action === "filter") {
    const index = payloadObj && "index" in payloadObj && typeof payloadObj.index === "number"
      ? payloadObj.index
      : (typeof payload === "number" ? payload : undefined);

    if (index !== undefined) {
      return index >= 0 && index < list.length ? list.filter((_, i) => i !== index) : list;
    }

    const target = payloadObj && "id" in payloadObj
      ? payloadObj.id
      : (typeof payload === "object" && payload !== null && ${idField === "id" ? `"id" in payload ? payload.id : payload` : `"${idField}" in payload ? payload.${idField} : ("id" in payload ? payload.id : payload)`});
    if (target === undefined) return list;

    const out = list.filter((item) => {
      if (typeof item === "object" && item !== null && "${idField}" in item) {
        return item.${idField} !== target;
      }
      return !Object.is(item, target);
    });
    return out.length === list.length ? list : out;
  }

  // 7. Action: update / upsert - in-place update by id (keeps other items' references stable)
  if (action === "update" || action === "upsert") {
    ${isLangChainMsg ? `if (typeof payload !== "object" || payload === null || Array.isArray(payload) || !("id" in payload) || payload.id === undefined) {
      return list;
    }
    const patchId = String(payload.id);
    const i = list.findIndex((m) => m instanceof BaseMessage && m.id === patchId);
    const nextContent = ("content" in payload && payload.content !== undefined)
      ? payload.content
      : (("text" in payload && payload.text !== undefined) ? payload.text : undefined);
    const existing = i !== -1 ? list[i] : undefined;
    const rawResolvedContent = nextContent !== undefined
      ? nextContent
      : (existing && typeof existing.content === "string" ? existing.content : "");
    const resolvedContent = typeof rawResolvedContent === "string"
      ? rawResolvedContent
      : JSON.stringify(rawResolvedContent);
    const nextRole = "role" in payload && typeof payload.role === "string"
      ? payload.role.toLowerCase()
      : ("sender" in payload && typeof payload.sender === "string"
          ? payload.sender.toLowerCase()
          : (existing ? existing.getType() : "assistant"));
    const msgInit = { id: patchId, content: resolvedContent };
    const updated =
      nextRole === "system"
        ? new SystemMessage(msgInit)
        : (nextRole === "user" || nextRole === "human")
          ? new HumanMessage(msgInit)
          : new AIMessage(msgInit);
    if (i === -1) {
      return [...list, updated];
    }
    return list.map((m, j) => (j === i ? updated : m));` : isMsg ? `if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return list;
    const rawTargetId = ${idField === "id" ? `"id" in payload ? payload.id : undefined` : `"${idField}" in payload ? payload.${idField} : ("id" in payload ? payload.id : undefined)`};
    if (rawTargetId === undefined) return list;
    const i = list.findIndex((m) => typeof m === "object" && m !== null && (${idField === "id" ? `"id" in m && m.id === rawTargetId` : `"${idField}" in m ? m.${idField} === rawTargetId : ("id" in m && m.id === rawTargetId)`}));
    const nextContent = (${contentProp === "content" ? "" : `"${contentProp}" in payload && typeof payload.${contentProp} === "string" ? payload.${contentProp} : `}"content" in payload && typeof payload.content === "string"
      ? payload.content
      : ("text" in payload && typeof payload.text === "string" ? payload.text : undefined));
    if (i === -1) {
      if (${isNumericId ? 'typeof rawTargetId !== "number"' : 'typeof rawTargetId !== "string" && typeof rawTargetId !== "number"'}) return list;
      const m = payload;
      return [
        ...list,
        {
${buildMsgObjectProps({
  indent: "          ",
  idExpr: isNumericId ? "rawTargetId" : "String(rawTargetId)",
  contentExpr: 'nextContent ?? ""',
  roleExpr: roleSrcMExpr,
  senderExpr: senderSrcMExpr,
  streamingExpr: `("streaming" in m && typeof m.streaming === "boolean" ? m.streaming : false)`,
  srcVar: "m",
})}
        },
      ];
    }
    const existing = list[i];
    if (typeof existing !== "object" || existing === null) return list;
    const merged = {
      ...existing,
      ...(nextContent !== undefined ? { ${contentProp}: nextContent } : {}),
${hasStreaming ? `      ...("streaming" in payload && typeof payload.streaming === "boolean" ? { streaming: payload.streaming } : {}),\n` : ""}    };
    const unchanged = Object.keys(merged).every((k) => Object.is(Reflect.get(merged, k), Reflect.get(existing, k)));
    return unchanged ? list : list.map((m, j) => (j === i ? merged : m));` : `if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return list;
    const targetId = "${idField}" in payload
      ? payload.${idField}
      : ("id" in payload ? payload.id : undefined);
    if (targetId === undefined) return list;
    const i = list.findIndex((m) => typeof m === "object" && m !== null && ("${idField}" in m ? m.${idField} === targetId : ("id" in m && m.id === targetId)));
    if (i === -1) return [...list, payload];
    const existing = list[i];
    if (typeof existing !== "object" || existing === null) return list;
    const merged = { ...existing, ...payload };
    const unchanged = Object.keys(merged).every((k) => Object.is(Reflect.get(merged, k), Reflect.get(existing, k)));
    return unchanged ? list : list.map((m, j) => (j === i ? merged : m));`}
  }${streamBlock}

  // 8. Default update: appends item(s) or replaces if bare array is passed
  // e.g. dispatch [item1, item2] or dispatch newItem
  if (!action || String(action) === "" || String(action) === "default") {
    return items.length ? [...list, ...items] : list;
  }

  return list;
};`;
}

export function getSuggestedReducerCodeForChannelType(
  type?: string,
  customTypeSchema?: CustomTypeItem | null,
  isArray?: boolean,
): string {
  const cleanType = (type || "string").trim();
  const isTargetArray = Boolean(
    isArray ||
    cleanType.endsWith("[]") ||
    cleanType.toLowerCase() === "array" ||
    cleanType.toLowerCase() === "messages" ||
    cleanType.toLowerCase().startsWith("array<")
  );

  // 1. Array of custom type schema
  if (isTargetArray && customTypeSchema) {
    return generateSchemaAwareArrayReducerCode(customTypeSchema);
  }

  // 1b. Synthesize Message[] schema if type is Message/Message[] and no schema was explicitly passed
  if (isTargetArray && (cleanType === "Message" || cleanType === "Message[]")) {
    const synthMessageSchema: CustomTypeItem = {
      id: "Message",
      name: "Message",
      kind: "interface",
      fields: [
        { id: "id", name: "id", type: "string" },
        { id: "sender", name: "sender", type: '"AI" | "USER" | "SYSTEM"', enumValues: ["AI", "USER", "SYSTEM"] },
        { id: "content", name: "content", type: "string" },
      ],
    };
    return generateSchemaAwareArrayReducerCode(synthMessageSchema);
  }

  // 2. Single object of custom type schema
  if (!isTargetArray && customTypeSchema) {
    const schemaCode = generateSchemaAwareReducerCode(customTypeSchema);
    if (schemaCode) return schemaCode;
  }

  // 3. Messages / Chat (array only)
  const cleanLower = cleanType.toLowerCase();
  if (
    isTargetArray &&
    (cleanLower.includes("message") ||
      cleanLower.includes("chat") ||
      cleanType === "messages")
  ) {
    return REDUCER_CODE_PRESETS.chat;
  }

  // 4a. Primitive array (string[], number[], boolean[])
  const cleanBase = cleanType.replace(/\[\]$/, "").toLowerCase().trim();
  const isPrimitiveBase = ["string", "number", "boolean", "any", "unknown"].includes(cleanBase);
  if (isTargetArray && isPrimitiveBase && !customTypeSchema) {
    return REDUCER_CODE_PRESETS.primitiveArray;
  }

  // 4b. Array (generic object[] or custom type[])
  if (isTargetArray) {
    return REDUCER_CODE_PRESETS.array;
  }

  // 5. Primitive number
  if (cleanType === "number") {
    return REDUCER_CODE_PRESETS.number;
  }

  // 6. Primitive object or json
  if (cleanType === "object" || cleanType === "json") {
    return REDUCER_CODE_PRESETS.object;
  }

  // 7. Primitive string
  if (cleanType === "string") {
    return REDUCER_CODE_PRESETS.string;
  }

  // 8. Primitive boolean
  if (cleanType === "boolean") {
    return REDUCER_CODE_PRESETS.boolean;
  }

  return DEFAULT_REDUCER_CODE;
}

export interface SuggestedReducerPayloadSchema {
  reducerActions?: string[];
  reducerInputFields?: Array<{ name: string; type: string; required?: boolean }>;
}

/**
 * Returns the recommended `reducerActions` and `reducerInputFields` payload schema
 * for a reducer preset or state variable/channel type.
 *
 * For message/chat arrays (`messages`, `BaseMessage[]`, `ChatMessage[]`, `Message[]`),
 * actions such as `addUserMessage` / `addAssistantMessage` / `addSystemMessage` take only a string
 * `content` input while constructing `id`, `role`/`sender`, `timestamp`, `streaming`, etc. in the reducer body.
 */
export function getSuggestedReducerPayloadSchemaForType(
  type?: string,
  customTypeSchema?: CustomTypeItem | null,
  isArray?: boolean,
  name?: string,
  presetCode?: string,
): SuggestedReducerPayloadSchema {
  if (
    presetCode &&
    /\baddMessages\b/.test(presetCode) &&
    !/\baction\b/.test(presetCode)
  ) {
    return {
      reducerActions: undefined,
      reducerInputFields: undefined,
    };
  }

  const effectiveCode =
    presetCode && presetCode.trim()
      ? presetCode
      : getSuggestedReducerCodeForChannelType(type, customTypeSchema, isArray);

  const extractedActions = extractActionsFromReducerCode(effectiveCode);
  const reducerActions = extractedActions.length > 0 ? extractedActions : undefined;

  const cleanType = (type || "string").trim();
  const lowerType = cleanType.toLowerCase();
  const isTargetArray = Boolean(
    isArray ||
      cleanType.endsWith("[]") ||
      lowerType === "array" ||
      lowerType === "messages" ||
      lowerType.startsWith("array<"),
  );
  const cleanBase = lowerType.replace(/\[\]$/, "").trim();
  const customNameLower = (customTypeSchema?.name || "").toLowerCase();
  const isMessageType =
    isFieldStreamable(type, isTargetArray, name, customTypeSchema) ||
    lowerType === "messages" ||
    [
      "basemessage",
      "humanmessage",
      "aimessage",
      "systemmessage",
      "chatmessage",
      "message",
    ].includes(cleanBase) ||
    customNameLower.includes("message") ||
    customNameLower.includes("chat");

  if (isMessageType && isTargetArray) {
    return {
      reducerActions,
      reducerInputFields: [{ name: "content", type: "string", required: true }],
    };
  }

  if (!isTargetArray && (lowerType === "string" || lowerType === "number" || lowerType === "boolean")) {
    return {
      reducerActions,
      reducerInputFields: [{ name: "value", type: lowerType, required: true }],
    };
  }

  return {
    reducerActions,
    reducerInputFields: undefined,
  };
}

/**
 * Checks whether a given custom reducer code is compatible with the channel's type.
 * Used to detect when a channel type changed (e.g. from string to number) so that an
 * incompatible preset (e.g. string multiline concatenation) is automatically refreshed.
 */
export function isReducerCodeCompatibleWithType(
  code?: string,
  type?: string,
  isArray?: boolean,
): boolean {
  if (!code || typeof code !== "string" || !code.trim()) return false;
  if (!type) return true;

  const clean = type.trim();
  const isTargetArray = Boolean(
    isArray ||
    clean.endsWith("[]") ||
    clean.toLowerCase() === "array" ||
    clean.toLowerCase() === "messages" ||
    clean.toLowerCase().startsWith("array<")
  );

  if (isTargetArray) {
    if (
      code.includes('typeof prev === "string"') ||
      code.includes('typeof prev === "number"') ||
      code.includes("Boolean(prev)") ||
      code.includes("Initial shape guaranteed by type schema") ||
      (!code.includes("Array.isArray(prev)") && !code.includes("prevArr") && !code.includes("Array reducer"))
    ) {
      return false;
    }
    return true;
  }

  if (clean === "number") {
    // If code has string-specific concatenation or array-specific functions, it's incompatible with number
    if (
      code.includes('typeof prev === "string"') ||
      code.includes("Array.isArray(prev)") ||
      code.includes("Array.isArray(v)") ||
      code.includes("${current}\\n") ||
      code.includes("Boolean(prev)")
    ) {
      return false;
    }
    return true;
  }

  if (clean === "string") {
    if (
      code.includes('typeof prev === "number"') ||
      code.includes("Array.isArray(prev)") ||
      code.includes("Array.isArray(v)") ||
      code.includes("Boolean(prev)")
    ) {
      return false;
    }
    return true;
  }

  if (clean === "boolean") {
    if (
      code.includes('typeof prev === "string"') ||
      code.includes('typeof prev === "number"') ||
      code.includes("Array.isArray(prev)") ||
      code.includes("Array.isArray(v)")
    ) {
      return false;
    }
    return true;
  }

  if (clean === "object" || clean === "json" || !isTargetArray) {
    if (
      code.includes('typeof prev === "string"') ||
      code.includes('typeof prev === "number"') ||
      code.includes("Boolean(prev)") ||
      code.includes("Array reducer") ||
      (code.includes("const prevArr = Array.isArray(prev)") && !code.includes("Initial shape guaranteed by type schema"))
    ) {
      return false;
    }
    return true;
  }

  return true;
}

export interface ReducerActionMeta {
  action: string;
  label: string;
  description: string;
  requiresValue: boolean;
  aliases?: string[];
}

/**
 * Checks if an action is typically valueless (e.g. reset, clear, toggle, pop).
 * Supports composite action labels like "reset | clear".
 */
export function isValuelessAction(action?: string): boolean {
  return isValuelessReducerAction(action);
}

/**
 * Extracts grouped action names from reducer JavaScript code.
 * If actions are evaluated in an OR condition (e.g. action === "reset" || action === "clear",
 * or ["set", "replace"].includes(action), or fall-through switch cases), they are returned
 * as a single array group, e.g. ["set", "replace"].
 */
export function extractActionGroupsFromReducerCode(code?: string): string[][] {
  if (!code || typeof code !== "string") return [];

  const groups: string[][] = [];
  const assigned = new Set<string>();

  const addGroup = (rawActions: string[]) => {
    const cleaned: string[] = [];
    for (const a of rawActions) {
      const act = a?.trim();
      if (act && act !== "default" && act !== "" && !cleaned.includes(act)) {
        cleaned.push(act);
      }
    }
    if (cleaned.length === 0) return;

    // Filter out actions already assigned to earlier groups
    const newActions = cleaned.filter((a) => !assigned.has(a));
    if (newActions.length === 0) return;

    // Prioritize canonical action names to be first in the group
    const preferredOrder = [
      "addUserMessage",
      "addAssistantMessage",
      "addSystemMessage",
      "set",
      "reset",
      "remove",
      "append",
      "prepend",
      "pop",
      "update",
      "increment",
      "decrement",
      "toggle",
      "stream",
    ];
    newActions.sort((a, b) => {
      const idxA = preferredOrder.indexOf(a);
      const idxB = preferredOrder.indexOf(b);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return 0;
    });

    for (const a of newActions) assigned.add(a);
    groups.push(newActions);
  };

  // 1. Match if (...) or else if (...) statements with balanced parentheses
  const ifRegex = /\b(?:if|else\s+if)\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = ifRegex.exec(code)) !== null) {
    const startIdx = match.index + match[0].length;
    let depth = 1;
    let endIdx = startIdx;
    while (depth > 0 && endIdx < code.length) {
      if (code[endIdx] === "(") depth++;
      else if (code[endIdx] === ")") depth--;
      endIdx++;
    }
    const cond = code.slice(startIdx, endIdx - 1);
    const actionsInCond: string[] = [];

    // Check array includes: ['a', 'b'].includes(action)
    const incRegex = /\[([^\]]+)\]\.includes\(\s*(?:action|\.action)\s*\)/g;
    let incMatch: RegExpExecArray | null;
    while ((incMatch = incRegex.exec(cond)) !== null) {
      const inner = incMatch[1];
      if (inner) {
        const strRegex = /["']([^"']+)["']/g;
        let sm: RegExpExecArray | null;
        while ((sm = strRegex.exec(inner)) !== null) {
          if (sm[1]) actionsInCond.push(sm[1]);
        }
      }
    }

    // Check equality checks: action === 'x' or 'x' === action
    const eqRegex = /(?:action|\.action)\s*===?\s*["']([^"']+)["']/g;
    let eqMatch: RegExpExecArray | null;
    while ((eqMatch = eqRegex.exec(cond)) !== null) {
      if (eqMatch[1]) actionsInCond.push(eqMatch[1]);
    }
    const revEqRegex = /["']([^"']+)["']\s*===?\s*(?:action|\.action)/g;
    let revMatch: RegExpExecArray | null;
    while ((revMatch = revEqRegex.exec(cond)) !== null) {
      if (revMatch[1]) actionsInCond.push(revMatch[1]);
    }

    if (actionsInCond.length > 0) {
      addGroup(actionsInCond);
    }
  }

  // 2. Match switch statement fallthrough cases
  const caseBlockRegex = /(?:case\s*["']([^"']+)["']\s*:\s*)+/g;
  while ((match = caseBlockRegex.exec(code)) !== null) {
    const strRegex = /case\s*["']([^"']+)["']\s*:/g;
    const caseActions: string[] = [];
    let sm: RegExpExecArray | null;
    while ((sm = strRegex.exec(match[0])) !== null) {
      if (sm[1]) caseActions.push(sm[1]);
    }
    if (caseActions.length > 0) {
      addGroup(caseActions);
    }
  }

  // 3. Fallback for any other .includes: ['a', 'b'].includes(action)
  const includesRegex = /\[([^\]]+)\]\.includes\(\s*(?:action|\.action)\s*\)/g;
  while ((match = includesRegex.exec(code)) !== null) {
    const inner = match[1];
    if (inner) {
      const strRegex = /["']([^"']+)["']/g;
      const incActions: string[] = [];
      let sm: RegExpExecArray | null;
      while ((sm = strRegex.exec(inner)) !== null) {
        if (sm[1]) incActions.push(sm[1]);
      }
      if (incActions.length > 0) {
        addGroup(incActions);
      }
    }
  }

  // 4. Any leftover action === 'x'
  const leftoverEq = /(?:action|\.action)\s*===?\s*["']([^"']+)["']/g;
  while ((match = leftoverEq.exec(code)) !== null) {
    if (match[1]) addGroup([match[1]]);
  }

  return groups;
}

/**
 * Extracts action names from custom reducer JavaScript code.
 * Detects patterns like:
 * - action === "name" or action == "name"
 * - "name" === action
 * - case "name":
 * - ["reset", "clear"].includes(action)
 */
export function extractActionsFromReducerCode(code?: string): string[] {
  const groups = extractActionGroupsFromReducerCode(code);
  const seen = new Set<string>();
  const actions: string[] = [];
  for (const group of groups) {
    for (const act of group) {
      if (!seen.has(act)) {
        seen.add(act);
        actions.push(act);
      }
    }
  }
  return actions;
}

/**
 * Returns formatted action metadata for an action name or group of actions.
 * If multiple aliases exist (e.g. from an OR condition), formats label as "set | replace".
 * Omits "(value)" and "(no value)" hint labels to keep dropdown options clean.
 */
export function getActionMetadata(
  action: string,
  _channelType?: string,
  group?: string[],
): ReducerActionMeta {
  const isValueless = isValuelessAction(action);
  const aliases = group && group.length > 0 ? group : [action];
  let label = aliases.length > 1 ? aliases.join(" | ") : action;
  let desc = `Dispatches { action: "${action}" }`;

  if (action === "default") {
    label = "default (direct)";
    desc = "Standard reducer update passing value directly";
  }

  return {
    action,
    label,
    description: desc,
    requiresValue: !isValueless,
    aliases,
  };
}

/**
 * Returns the list of available actions for a channel.
 * If custom reducer code is present, it returns the auto-detected action groups (plus default).
 */
export function getActionsForReducer(
  channelType?: string,
  reducerName?: string,
  customCode?: string,
): ReducerActionMeta[] {
  const actions: ReducerActionMeta[] = [];
  const seen = new Set<string>();

  const add = (meta: ReducerActionMeta) => {
    if (!seen.has(meta.action)) {
      seen.add(meta.action);
      actions.push(meta);
    }
  };

  // 1. Default update action (always first)
  add({
    action: "default",
    label: "default (direct)",
    description: "Standard reducer update passing value directly",
    requiresValue: true,
    aliases: ["default"],
  });

  // 2. Extract actions from custom reducer code or preset code for channel type
  const effectiveCode =
    customCode && typeof customCode === "string" && customCode.trim()
      ? customCode
      : getSuggestedReducerCodeForChannelType(channelType);

  if (effectiveCode) {
    const groups = extractActionGroupsFromReducerCode(effectiveCode);
    if (groups.length > 0) {
      for (const group of groups) {
        let primaryAction = group[0];
        if (
          (channelType === "number" || channelType === "boolean") &&
          group.includes("replace")
        ) {
          primaryAction = "replace";
        }
        if (primaryAction) {
          add(getActionMetadata(primaryAction, channelType, group));
        }
      }
      return actions;
    }
  }

  // 3. Built-in reducers
  if (reducerName === "replace") {
    add(getActionMetadata("replace", channelType));
    return actions;
  }
  if (reducerName === "add_messages") {
    add(getActionMetadata("append", channelType, ["append", "add"]));
    add(getActionMetadata("replace", channelType, ["replace", "set"]));
    add(getActionMetadata("reset", channelType, ["reset", "clear"]));
    return actions;
  }
  if (reducerName === "append" || reducerName === "concat_array") {
    add(getActionMetadata("append", channelType, ["append", "add"]));
    add(getActionMetadata("replace", channelType, ["replace", "set"]));
    add(getActionMetadata("reset", channelType, ["reset", "clear"]));
    return actions;
  }
  if (reducerName === "merge_object") {
    add(getActionMetadata("merge", channelType));
    add(getActionMetadata("replace", channelType, ["replace", "set"]));
    add(getActionMetadata("reset", channelType, ["reset", "clear"]));
    return actions;
  }

  // 4. Fallback type-specific actions ONLY if no specific reducer code was found
  if (channelType === "number") {
    add(getActionMetadata("increment", channelType, ["increment", "add"]));
    add(getActionMetadata("decrement", channelType, ["decrement", "subtract"]));
    add(getActionMetadata("replace", channelType, ["replace", "set"]));
    add(getActionMetadata("reset", channelType, ["reset", "clear"]));
  } else if (channelType === "boolean") {
    add(getActionMetadata("toggle", channelType));
    add(getActionMetadata("replace", channelType, ["replace", "set"]));
    add(getActionMetadata("reset", channelType, ["reset", "clear"]));
  } else if (channelType === "array" || channelType === "messages") {
    add(getActionMetadata("append", channelType, ["append", "add"]));
    add(getActionMetadata("set", channelType, ["set", "replace"]));
    add(getActionMetadata("reset", channelType, ["reset", "clear"]));
  } else if (channelType === "object") {
    add(getActionMetadata("merge", channelType));
    add(getActionMetadata("replace", channelType, ["replace", "set"]));
    add(getActionMetadata("reset", channelType, ["reset", "clear"]));
  } else if (channelType === "string") {
    add(getActionMetadata("replace", channelType, ["replace", "set"]));
    add(getActionMetadata("reset", channelType, ["reset", "clear"]));
  } else {
    add(getActionMetadata("replace", channelType, ["replace", "set"]));
    add(getActionMetadata("reset", channelType, ["reset", "clear"]));
  }

  return actions;
}

/**
 * Gathers and prioritizes custom types from canvas nodes.
 * User-created types in standalone TypesNode take FIRST priority,
 * followed by Service Types, Database Entity Types, and external Package Types (e.g. @workspace/langgraph-agent).
 */
export function getAvailableCustomTypes(
  nodes: Array<{
    type?: string;
    data?: {
      types?: CustomTypeItem[];
      isServiceEndpointSchemas?: boolean;
      sourceServiceId?: string;
      isEntitySchemas?: boolean;
      label?: string;
      isPackageNode?: boolean;
      packageSources?: unknown[];
      isExtended?: boolean;
      packageName?: string;
      sourceEntityId?: string;
    };
    id?: string;
  }>,
): CustomTypeItem[] {
  const userTypes: CustomTypeItem[] = [];
  const serviceTypes: CustomTypeItem[] = [];
  const entityTypes: CustomTypeItem[] = [];
  const packageTypes: CustomTypeItem[] = [];

  nodes.forEach((n) => {
    if (n.type !== "types" || !Array.isArray(n.data?.types)) return;

    const isServiceDerived = Boolean(
      n.data?.isServiceEndpointSchemas ||
        n.data?.sourceServiceId ||
        (typeof n.id === "string" && n.id.startsWith("types-service-")),
    );
    const isEntitySchemas = Boolean(
      n.data?.isEntitySchemas ||
        n.id === "types-entity-schemas" ||
        n.data?.sourceEntityId ||
        n.data?.label === "Entity Types",
    );
    const isPackageNode = Boolean(
      n.data?.isPackageNode ||
        (n.data?.packageSources && n.data.packageSources.length > 0 && !n.data?.isExtended) ||
        n.data?.packageName,
    );

    n.data.types.forEach((t: CustomTypeItem) => {
      if (!t || !t.name) return;
      if (isServiceDerived) {
        if (!serviceTypes.some((ex) => ex.id === t.id)) serviceTypes.push(t);
      } else if (isEntitySchemas) {
        if (!entityTypes.some((ex) => ex.id === t.id)) entityTypes.push(t);
      } else if (isPackageNode) {
        if (!packageTypes.some((ex) => ex.id === t.id)) packageTypes.push(t);
      } else {
        if (!userTypes.some((ex) => ex.id === t.id)) userTypes.push(t);
      }
    });
  });

  // User-created custom types take precedence over package/agent types!
  return [...userTypes, ...serviceTypes, ...entityTypes, ...packageTypes];
}

/**
 * Resolves the matching CustomTypeItem for a field.
 * Prefers exact matching by typeId if present, otherwise finds by type name
 * using the prioritized availableTypes list.
 */
export function resolveCustomType({
  availableTypes,
  typeName,
  typeId,
}: {
  availableTypes: CustomTypeItem[];
  typeName?: string;
  typeId?: string;
}): CustomTypeItem | undefined {
  if (typeId) {
    const byId = availableTypes.find((t) => t.id === typeId);
    if (byId) return byId;
  }
  if (!typeName) return undefined;
  const clean = typeName.replace(/\[\]$/, "").trim();
  return availableTypes.find((t) => t.name === clean);
}

export interface BackendTypesNodeLike {
  id?: string;
  type?: string;
  data?: {
    types?: CustomTypeItem[];
    isPackageNode?: boolean;
    packageName?: string;
    packageSources?: unknown[];
    isExtended?: boolean;
    isEntitySchemas?: boolean;
    sourceEntityId?: string;
    isServiceEndpointSchemas?: boolean;
    sourceServiceId?: string;
    isLangGraphPackage?: boolean;
  };
}

/**
 * Collects custom and package types from both local LangGraph Studio nodes
 * and ArchitectureView (`backendNodes`) TypesNodes (e.g. `@workspace/langgraph-*`, `@langchain/*`).
 */
export function collectLangGraphAvailableTypes(
  studioNodes: LangGraphCanvasNode[] = [],
  backendNodes: BackendTypesNodeLike[] = [],
): CustomTypeItem[] {
  const types: CustomTypeItem[] = [];
  const pushType = (t?: CustomTypeItem | null) => {
    if (!t || !t.name) return;
    if (!types.some((existing) => existing.id === t.id)) {
      types.push(t);
    }
  };

  // 1. Local LangGraph Studio TypesNodes & TypesRefNodes
  studioNodes.forEach((n) => {
    if (isTypesNode(n) && Array.isArray(n.data.types)) {
      n.data.types.forEach(pushType);
    } else if (isTypesRefNode(n) && n.data.typesRef) {
      const master = studioNodes.find(
        (m): m is LangGraphTypesNode =>
          isTypesNode(m) && m.id === n.data.typesRef,
      );
      master?.data.types?.forEach(pushType);
    }
  });

  // 2. ArchitectureView TypesNodes (package contracts like BaseMessage, entity/service schemas, custom types)
  const archTypes = getAvailableCustomTypes(backendNodes);
  archTypes.forEach(pushType);

  return types;
}

/**
 * Resolves the effective CustomTypeItem for a LangGraph state channel,
 * matching explicit customTypeId/customTypeName first and falling back to
 * `BaseMessage` from ArchitectureView package TypesNodes for `messages` channels.
 */
export function resolveChannelTypeSchema(
  channel:
    | Pick<
        LangGraphStateChannel,
        "key" | "type" | "customTypeId" | "customTypeName" | "customTypeSchema"
      >
    | undefined,
  availableTypes: CustomTypeItem[] = [],
): CustomTypeItem | undefined {
  if (!channel) return undefined;
  const resolved = resolveCustomType({
    availableTypes,
    typeId: channel.customTypeId,
    typeName: channel.customTypeName,
  });
  if (resolved) return resolved;
  if (channel.customTypeSchema) return channel.customTypeSchema;
  if (channel.key === "messages" || channel.type === "messages") {
    return (
      availableTypes.find((t) => t.name === "BaseMessage") ||
      availableTypes.find((t) => t.name === "HumanMessage")
    );
  }
  return undefined;
}

export interface ResolvedChannelReducerInfo {
  reducerName: string;
  isCustom: boolean;
  effectiveCode?: string;
  actions: ReducerActionMeta[];
  nonDefaultActions: ReducerActionMeta[];
}

/**
 * Resolves a state channel's effective reducer name, custom/suggested code, and supported actions.
 */
export function resolveChannelReducerInfo(
  channel:
    | Pick<
        LangGraphStateChannel,
        | "key"
        | "type"
        | "reducer"
        | "customReducerCode"
        | "customTypeId"
        | "customTypeName"
        | "customTypeSchema"
      >
    | undefined,
  customReducers: LangGraphCustomReducer[] = [],
  availableTypes: CustomTypeItem[] = [],
): ResolvedChannelReducerInfo | undefined {
  if (!channel) return undefined;
  const reducerName = channel.reducer || "replace";
  const matchedCustom = customReducers.find((r) => r.name === reducerName);
  const customCode = matchedCustom?.code || channel.customReducerCode;
  const isCustom = Boolean(
    matchedCustom || (channel.customReducerCode && channel.customReducerCode.trim()),
  );
  const resolvedSchema = resolveChannelTypeSchema(channel, availableTypes);
  const effectiveCode =
    customCode && customCode.trim()
      ? customCode
      : getSuggestedReducerCodeForChannelType(
          channel.type,
          resolvedSchema,
        );
  const actions = getActionsForReducer(channel.type, reducerName, effectiveCode);
  return {
    reducerName,
    isCustom,
    effectiveCode,
    actions,
    nonDefaultActions: actions.filter((a) => a.action !== "default"),
  };
}

