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
  // Check action sent by node (e.g. { action: "replace", value: ... })
  const action = next?.action;

  // 1. Default update: when action is undefined, "", or "default"
  if (!action || action === "" || action === "default") {
    return typeof next === "object" && next !== null && "value" in next && next.value !== undefined ? next.value : (next !== undefined ? next : prev);
  }

  // 2. Action: replace - explicitly replaces current value with incoming value
  // e.g. dispatch { my_var: { action: "replace", value: "new_value" } }
  if (action === "replace") {
    return typeof next === "object" && next !== null && "value" in next && next.value !== undefined ? next.value : next;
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
  const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  const list = Array.isArray(prev) ? prev : [];

  // Bare array dispatch = replace
  const action = Array.isArray(next) ? "set" : (isObj(next) ? next.action : undefined);

  // Payload with action metadata stripped
  let payload = next;
  if (isObj(next)) {
    if ("value" in next) payload = next.value;
    else if ("action" in next) {
      const { action: _a, index: _i, ...rest } = next;
      payload = rest;
    }
  }

  const toMessage = (m) => {
    if (m == null) return m;
    if (typeof BaseMessage === "function" && m instanceof BaseMessage) return m;
    if (typeof m === "string") {
      return typeof HumanMessage === "function"
        ? new HumanMessage(m)
        : { role: "user", content: m };
    }
    if (isObj(m)) {
      if (typeof m.getType === "function" || typeof m._getType === "function") return m;
      const role = typeof m.role === "string"
        ? m.role.toLowerCase()
        : (typeof m.sender === "string" ? m.sender.toLowerCase() : "user");
      const content = m.content ?? m.text ?? "";
      const msgInit = m.id !== undefined ? { id: String(m.id), content } : content;
      if (role === "system") {
        return typeof SystemMessage === "function"
          ? new SystemMessage(msgInit)
          : { ...m, role: "system", content };
      }
      if (role === "assistant" || role === "ai" || role === "bot" || role === "model") {
        return typeof AIMessage === "function"
          ? new AIMessage(msgInit)
          : { ...m, role: "assistant", content };
      }
      return typeof HumanMessage === "function"
        ? new HumanMessage(msgInit)
        : { ...m, role: "user", content };
    }
    return m;
  };

  const toItems = (v) => {
    const raw =
      v == null ? [] :
      Array.isArray(v) ? v :
      isObj(v) && Object.keys(v).length === 0 ? [] :
      [v];
    return raw.map(toMessage);
  };

  const sameItems = (a, b) =>
    a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

  // 1. Action: reset / clear - clears conversation history
  if (action === "reset" || action === "clear") {
    return list.length === 0 ? list : [];
  }

  // 2. Action: set / replace - overwrites entire message history
  if (action === "set" || action === "replace") {
    const items = toItems(payload);
    return sameItems(items, list) ? list : items;
  }

  // 3. Action: append / add - appends messages
  if (action === "append" || action === "add") {
    const items = toItems(payload);
    return items.length ? [...list, ...items] : list;
  }

  // 4. Action: prepend - adds messages to start
  if (action === "prepend") {
    const items = toItems(payload);
    return items.length ? [...items, ...list] : list;
  }

  // 5. Action: pop - removes last message
  if (action === "pop") {
    return list.length ? list.slice(0, -1) : list;
  }

  // 6. Action: remove / filter - removes message by id or index
  if (action === "remove" || action === "filter") {
    const index = isObj(next) && typeof next.index === "number"
      ? next.index
      : typeof payload === "number" ? payload : undefined;

    if (index !== undefined) {
      return index >= 0 && index < list.length ? list.filter((_, i) => i !== index) : list;
    }

    const target = isObj(next) && "id" in next ? next.id
      : isObj(payload) && "id" in payload ? payload.id
      : payload;
    if (target === undefined) return list;

    const out = list.filter((it) =>
      !(isObj(it) && "id" in it ? it.id === target : Object.is(it, target))
    );
    return out.length === list.length ? list : out;
  }

  // 7. Action: update / upsert - in-place streaming message update by id (keeps other messages stable)
  if (action === "update" || action === "upsert") {
    const patch = payload;
    if (!isObj(patch) || patch.id === undefined) return list;
    const i = list.findIndex((m) => isObj(m) && m.id === patch.id);
    if (i === -1) return [...list, patch];
    const merged = { ...list[i], ...patch };
    return Object.keys(merged).every((k) => Object.is(merged[k], list[i][k]))
      ? list
      : list.map((m, j) => (j === i ? merged : m));
  }

  // 8. Action: stream / append_stream / chunk - appends a text delta to a streaming message
  if (action === "stream" || action === "append_stream" || action === "chunk") {
    const src = isObj(next) ? next : {};
    const delta =
      src.delta ?? src.chunk ?? src.text ??
      (typeof src.value === "string" ? src.value : "");
    const role = src.role ?? "assistant";

    let i = -1;
    if (src.id !== undefined) {
      i = list.findIndex((m) => isObj(m) && m.id === src.id);
    } else {
      const last = list[list.length - 1];
      if (isObj(last) && last.role === role && last.streaming === true) i = list.length - 1;
    }

    if (src.done) {
      if (i === -1 || list[i].streaming === false) return list;
      return list.map((m, j) => (j === i ? { ...m, streaming: false } : m));
    }

    if (typeof delta !== "string" || delta === "") return list;

    if (i === -1) {
      const msgId = src.id ?? ("msg_" + list.length + "_" + Date.now());
      const normRole = typeof role === "string" ? role.toLowerCase() : "assistant";
      const msg =
        normRole === "system" && typeof SystemMessage === "function"
          ? new SystemMessage({ id: msgId, content: delta, additional_kwargs: { streaming: true } })
          : (normRole === "user" || normRole === "human") && typeof HumanMessage === "function"
            ? new HumanMessage({ id: msgId, content: delta, additional_kwargs: { streaming: true } })
            : typeof AIMessage === "function"
              ? new AIMessage({ id: msgId, content: delta, additional_kwargs: { streaming: true } })
              : { id: msgId, role, content: delta, streaming: true };
      return [...list, msg];
    }

    const target = list[i];
    const prevContent = typeof target.content === "string" ? target.content : "";
    if (typeof BaseMessage === "function" && target instanceof BaseMessage) {
      const nextContent = prevContent + delta;
      const msgId = target.id ?? src.id;
      const normRole = typeof role === "string" ? role.toLowerCase() : "assistant";
      const updated =
        target instanceof SystemMessage || (normRole === "system" && typeof SystemMessage === "function")
          ? new SystemMessage({ id: msgId, content: nextContent, additional_kwargs: { streaming: true } })
          : target instanceof HumanMessage || ((normRole === "user" || normRole === "human") && typeof HumanMessage === "function")
            ? new HumanMessage({ id: msgId, content: nextContent, additional_kwargs: { streaming: true } })
            : typeof AIMessage === "function"
              ? new AIMessage({ id: msgId, content: nextContent, additional_kwargs: { streaming: true } })
              : { ...target, content: nextContent, streaming: true };
      return list.map((m, j) => (j === i ? updated : m));
    }
    return list.map((m, j) =>
      j === i ? { ...m, content: prevContent + delta, streaming: true } : m
    );
  }

  // 7. Default update: appends incoming messages or replaces if bare array is passed
  if (!action || action === "" || action === "default") {
    const items = toItems(payload);
    return items.length ? [...list, ...items] : list;
  }

  return list;
}`,
  array: `(prev, next) => {
  const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  const list = Array.isArray(prev) ? prev : [];

  // Bare array dispatch = replace
  const action = Array.isArray(next) ? "set" : (isObj(next) ? next.action : undefined);

  // Payload with action metadata stripped
  let payload = next;
  if (isObj(next)) {
    if ("value" in next) payload = next.value;
    else if ("action" in next) {
      const { action: _a, index: _i, ...rest } = next;
      payload = rest;
    }
  }

  // 2. Action: reset / clear - empties array
  const toItems = (v) =>
    v == null ? [] :
    Array.isArray(v) ? v :
    isObj(v) && Object.keys(v).length === 0 ? [] :
    [v];

  const sameItems = (a, b) =>
    a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

  // 1. Action: reset / clear - empties array
  // e.g. dispatch { items: { action: "reset" } }
  if (action === "reset" || action === "clear") {
    return list.length === 0 ? list : [];
  }

  // 2. Action: set / replace - overwrites entire array
  // e.g. dispatch { items: { action: "set", value: [1, 2, 3] } }
  if (action === "set" || action === "replace") {
    const items = toItems(payload);
    return sameItems(items, list) ? list : items;
  }

  // 3. Action: append / add - appends items
  // e.g. dispatch { items: { action: "append", value: newItem } }
  if (action === "append" || action === "add") {
    const items = toItems(payload);
    return items.length ? [...list, ...items] : list;
  }

  // 4. Action: prepend - adds items to front
  // e.g. dispatch { items: { action: "prepend", value: newItem } }
  if (action === "prepend") {
    const items = toItems(payload);
    return items.length ? [...items, ...list] : list;
  }

  // 5. Action: pop - removes last element
  // e.g. dispatch { items: { action: "pop" } }
  if (action === "pop") {
    return list.length ? list.slice(0, -1) : list;
  }

  // 6. Action: remove / filter - removes by id or index or value
  // e.g. dispatch { items: { action: "remove", id: "123" } }
  if (action === "remove" || action === "filter") {
    const index = isObj(next) && typeof next.index === "number"
      ? next.index
      : typeof payload === "number" ? payload : undefined;

    if (index !== undefined) {
      return index >= 0 && index < list.length ? list.filter((_, i) => i !== index) : list;
    }

    const target = isObj(next) && "id" in next ? next.id
      : isObj(payload) && "id" in payload ? payload.id
      : payload;
    if (target === undefined) return list;

    const out = list.filter((it) =>
      !(isObj(it) && "id" in it ? it.id === target : Object.is(it, target))
    );
    return out.length === list.length ? list : out;
  }

  // 7. Action: update / upsert - in-place update by id
  // e.g. dispatch { items: { action: "update", id: "123", status: "done" } }
  if (action === "update" || action === "upsert") {
    const patch = payload;
    if (!isObj(patch) || patch.id === undefined) return list;
    const i = list.findIndex((m) => isObj(m) && m.id === patch.id);
    if (i === -1) return [...list, patch];
    const merged = { ...list[i], ...patch };
    return Object.keys(merged).every((k) => Object.is(merged[k], list[i][k]))
      ? list
      : list.map((m, j) => (j === i ? merged : m));
  }

  // 8. Default update: when action is undefined, "", or "default" (appends items or replaces if array)
  // e.g. dispatch { items: [newItem] } or { items: newItem }
  if (!action || action === "" || action === "default") {
    const items = toItems(payload);
    return items.length ? [...list, ...items] : list;
  }

  return list;
}`,
  primitiveArray: `(prev, next) => {
  const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  const list = Array.isArray(prev) ? prev : [];

  // Bare array dispatch = replace
  const action = Array.isArray(next) ? "set" : (isObj(next) ? next.action : undefined);

  let payload = next;
  if (isObj(next)) {
    if ("value" in next) payload = next.value;
    else if ("action" in next) {
      const { action: _a, index: _i, ...rest } = next;
      payload = rest;
    }
  }

  const toItems = (v) =>
    v == null ? [] :
    Array.isArray(v) ? v :
    [v];

  // 1. Action: reset / clear - empties array
  if (action === "reset" || action === "clear") {
    return list.length === 0 ? list : [];
  }

  // 2. Action: set / replace - overwrites entire array
  if (action === "set" || action === "replace") {
    const items = toItems(payload);
    return list.length === items.length && list.every((x, i) => Object.is(x, items[i])) ? list : items;
  }

  // 3. Action: append / add - appends items
  if (action === "append" || action === "add") {
    const items = toItems(payload);
    return items.length ? [...list, ...items] : list;
  }

  // 4. Action: prepend - adds items to front
  if (action === "prepend") {
    const items = toItems(payload);
    return items.length ? [...items, ...list] : list;
  }

  // 5. Action: pop - removes last element
  if (action === "pop") {
    return list.length ? list.slice(0, -1) : list;
  }

  // 6. Action: remove / filter - removes by index or by value
  if (action === "remove" || action === "filter") {
    const target = isObj(next) && "value" in next ? next.value : payload;
    const index = isObj(next) && typeof next.index === "number" ? next.index : (typeof payload === "number" ? payload : undefined);
    return list.filter((it, idx) => idx !== index && !Object.is(it, target));
  }

  // 7. Default: append or replace if array
  if (!action || action === "" || action === "default") {
    const items = toItems(payload);
    return items.length ? [...list, ...items] : list;
  }

  return list;
}`,
  object: `(prev, next) => {
  const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  if (!isObj(next)) return prev;

  const current = isObj(prev) ? prev : {};
  const { action, value, ...rest } = next;
  const rawPayload = isObj(value) ? value : rest;
  const { action: _ignored, ...cleanPayload } = rawPayload;

  // 1. Action: reset / clear - empties object
  // e.g. dispatch { profile: { action: "reset" } }
  if (action === "reset" || action === "clear") {
    return isObj(prev) && Object.keys(prev).length === 0 ? prev : {};
  }

  // 2. Action: replace / set - overwrites entire object
  // e.g. dispatch { profile: { action: "replace", value: { status: "fresh" } } }
  if (action === "replace" || action === "set") {
    return { ...cleanPayload };
  }

  // 3. Default update: shallow merges keys (when action is undefined, "", "default", "update", "patch")
  // e.g. dispatch { profile: { status: "active" } }
  if (!action || action === "" || action === "default" || action === "update" || action === "patch") {
    const merged = { ...current, ...cleanPayload };
    const prevKeys = Object.keys(current);
    const mergedKeys = Object.keys(merged);
    const unchanged = isObj(prev) && prevKeys.length === mergedKeys.length && prevKeys.every((k) => Object.is(current[k], merged[k]));
    return unchanged ? prev : merged;
  }

  return current;
}`,
  number: `(prev, next) => {
  const current = typeof prev === "number" && !Number.isNaN(prev) ? prev : 0;
  const action = next?.action;

  // Extract raw incoming value
  const rawValue = typeof next === "object" && next !== null && "value" in next
    ? next.value
    : next;
  const numValue = Number(rawValue);
  const isValidNum = !Number.isNaN(numValue) && rawValue !== undefined && rawValue !== null;

  // 1. Default update: when action is undefined, "", or "default" (adds delta or sets value)
  // e.g. dispatch { count: 1 } or { count: { value: 1 } }
  if (!action || action === "" || action === "default") {
    return isValidNum ? numValue : current;
  }

  // 2. Action: replace - explicitly replaces current number with new value
  // e.g. dispatch { count: { action: "replace", value: 42 } }
  if (action === "replace" || action === "set") {
    return isValidNum ? numValue : current;
  }

  // 3. Action: increment - adds amount (default 1)
  // e.g. dispatch { count: { action: "increment", amount: 1 } }
  if (action === "increment" || action === "add") {
    const step = isValidNum ? numValue : (typeof next === "object" && next !== null && "amount" in next ? Number(next.amount) || 1 : 1);
    return current + step;
  }

  // 4. Action: decrement - subtracts amount (default 1)
  // e.g. dispatch { count: { action: "decrement", amount: 1 } }
  if (action === "decrement" || action === "subtract") {
    const step = isValidNum ? numValue : (typeof next === "object" && next !== null && "amount" in next ? Number(next.amount) || 1 : 1);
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
  const action = next?.action;

  const rawValue = typeof next === "object" && next !== null && "value" in next
    ? next.value
    : next;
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
    const step = isValidNum ? numValue : (typeof next === "object" && next !== null && "amount" in next ? Number(next.amount) || 1 : 1);
    return current + step;
  }

  // 4. Action: decrement
  if (action === "decrement" || action === "subtract") {
    const step = isValidNum ? numValue : (typeof next === "object" && next !== null && "amount" in next ? Number(next.amount) || 1 : 1);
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
  const action = next?.action;

  // Extract raw incoming string
  const rawValue = typeof next === "object" && next !== null && "value" in next
    ? next.value
    : next;
  const incoming = rawValue !== undefined && rawValue !== null ? String(rawValue) : "";

  // 1. Action: replace / set - explicitly replaces current string
  // e.g. dispatch { notes: { action: "replace", value: "new text" } }
  if (action === "replace" || action === "set") {
    return incoming;
  }

  // 2. Action: append / concat - appends incoming text (supports optional separator)
  // e.g. dispatch { notes: { action: "append", value: "world" } }
  if (action === "append" || action === "concat") {
    const sep = typeof next === "object" && next !== null && "separator" in next && next.separator !== undefined ? String(next.separator) : "";
    return current ? \`\${current}\${sep}\${incoming}\` : incoming;
  }

  // 3. Action: prepend - adds incoming text before the current string
  // e.g. dispatch { notes: { action: "prepend", value: "[INFO] " } }
  if (action === "prepend") {
    const sep = typeof next === "object" && next !== null && "separator" in next && next.separator !== undefined ? String(next.separator) : "";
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
    const sep = typeof next === "object" && next !== null && "separator" in next && next.separator !== undefined ? String(next.separator) : "";
    return current ? \`\${current}\${sep}\${incoming}\` : incoming;
  }

  return current;
}`,
  boolean: `(prev, next) => {
  const current = Boolean(prev);
  const action = next?.action;

  // 1. Default update: when action is undefined, "", or "default"
  // e.g. dispatch { is_active: true }
  if (!action || action === "" || action === "default") {
    const val = typeof next === "object" && next !== null && "value" in next ? next.value : next;
    return val !== undefined ? Boolean(val) : false;
  }

  // 2. Action: replace - explicitly sets boolean value
  // e.g. dispatch { is_active: { action: "replace", value: false } }
  if (action === "replace" || action === "set") {
    const val = typeof next === "object" && next !== null && "value" in next ? next.value : next;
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

  const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  if (!isObj(next)) return isObj(prev) ? prev : initial;

  const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  const shallowEqual = (a, b) => {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => Object.is(a[k], b[k]));
  };

  const { action, value, ...rest } = next;
  const rawPayload = isObj(value) ? value : rest;
  const { action: _ignored, ...cleanPayload } = rawPayload;
  const payload = defined(cleanPayload);

  // 1. Action: reset / clear - restores initial typed shape
  // e.g. dispatch { action: "reset" }
  if (action === "reset" || action === "clear") {
    return isObj(prev) && shallowEqual(prev, initial) ? prev : initial;
  }

  // 2. Action: replace / set - overwrites with incoming values (defaults missing fields)
  // e.g. dispatch { action: "replace", value: { ... } }
  if (action === "replace" || action === "set") {
    const nextState = { ...initial, ...payload };
    return isObj(prev) && shallowEqual(nextState, prev) ? prev : nextState;
  }

  // 3. Default update: shallow merges keys while preserving schema integrity
  // e.g. dispatch { id: "1" } or { action: "update", value: { name: "Alice" } }
  if (!action || action === "" || action === "default" || action === "update" || action === "patch") {
    const base = isObj(prev) ? { ...initial, ...defined(prev) } : initial;
    const merged = { ...base, ...payload };
    return isObj(prev) && shallowEqual(merged, prev) ? prev : merged;
  }

  return isObj(prev) ? prev : initial;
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
  let senderReducerExpr = `(isObj(src) && typeof src.role === "string" && src.role.toLowerCase() === "user" ? ${JSON.stringify(userSenderVal)} : ${JSON.stringify(aiSenderVal)})`;
  if (senderEnumValues.length > 0) {
    const branches = senderEnumValues
      .map((v) => `(isObj(src) && "sender" in src && src.sender === ${JSON.stringify(v)}) ? ${JSON.stringify(v)} : `)
      .join("");
    senderReducerExpr = `${branches}${senderReducerExpr}`;
  } else {
    senderReducerExpr = `(isObj(src) && "sender" in src && typeof src.sender === "string") ? src.sender : ${senderReducerExpr}`;
  }
  const senderCode = hasSender ? `          sender: ${senderReducerExpr},\n` : "";

  const roleField = fields.find((f) => f.name === "role");
  const roleEnumValues = getAllowedEnumValues(roleField);
  const assistantRoleVal =
    roleEnumValues.find((v) => /assistant|ai|bot|model/i.test(v)) ||
    roleEnumValues[0] ||
    "assistant";

  let roleReducerExpr = `${JSON.stringify(assistantRoleVal)}`;
  if (roleEnumValues.length > 0) {
    const branches = roleEnumValues
      .map((v) => `(isObj(src) && "role" in src && src.role === ${JSON.stringify(v)}) ? ${JSON.stringify(v)} : `)
      .join("");
    roleReducerExpr = `${branches}${roleReducerExpr}`;
  } else {
    roleReducerExpr = `(isObj(src) && "role" in src && typeof src.role === "string") ? src.role : ${roleReducerExpr}`;
  }
  const roleCode = hasRole ? `          role: ${roleReducerExpr},\n` : "";
  const streamingCode = hasStreaming
    ? `          streaming: true,\n`
    : "";
  const updateStreamingCode = hasStreaming
    ? `, streaming: true`
    : "";

  const targetLastCheck = hasRole
    ? `isObj(last) && last.role === role${hasStreaming ? ` && last.streaming === true` : ""}`
    : hasSender
    ? `isObj(last) && last.sender === (isObj(src) && "sender" in src ? src.sender : ${JSON.stringify(aiSenderVal)})${hasStreaming ? ` && last.streaming === true` : ""}`
    : `${hasStreaming ? `isObj(last) && last.streaming === true` : `isObj(last)`}`;

  const streamBlock = isMsg
    ? `

  // 9. Action: stream / append_stream / chunk - appends a text delta to a streaming message
  // e.g. dispatch { action: "stream", id: "a1", delta: "Hel" }   // starts or appends to a1
  //      dispatch { action: "stream", id: "a1", done: true }     // closes a1
  //      dispatch { action: "stream", delta: "lo" }              // no id => current streaming msg
  if (action === "stream" || action === "append_stream" || action === "chunk") {
    const src = isObj(next) ? next : {};
    const delta =
      src.delta ?? src.chunk ?? src.text ??
      (typeof src.value === "string" ? src.value : "");
    const role = src.role ?? "assistant";

    // Find target: by id if given, otherwise the last message that is actively streaming
    let i = -1;
    if (src.id !== undefined) {
      i = list.findIndex((m) => isObj(m) && ("${idField}" in m ? m.${idField} === src.id : m.id === src.id));
    } else {
      const last = list[list.length - 1];
      if (${targetLastCheck}) i = list.length - 1;
    }

    // done => mark the target as finished
    if (src.done) {
      if (i === -1${hasStreaming ? ` || list[i].streaming === false` : ""}) return list;
      return list.map((m, j) => (j === i ? { ...m${hasStreaming ? ", streaming: false" : ""} } : m));
    }

    if (typeof delta !== "string" || delta === "") return list;

    // No target => start a new message (uses the provided id, or generates one)
    if (i === -1) {
      return [
        ...list,
        {
          ${idField}: src.id ?? \`msg_\${list.length}_\${Date.now()}\`,
${senderCode}${roleCode}          ${contentProp}: delta,
${streamingCode}        },
      ];
    }

    // Target found => append the delta
    const target = list[i];
    const prevContent = typeof target.${contentProp} === "string" ? target.${contentProp} : "";
    return list.map((m, j) =>
      j === i ? { ...m, ${contentProp}: prevContent + delta${updateStreamingCode} } : m
    );
  }`
    : "";

  return `(prev, next) => {
  // Array reducer${typeLabel}
  const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  const list = Array.isArray(prev) ? prev : [];

  // Bare array dispatch = replace
  const action = Array.isArray(next) ? "set" : (isObj(next) ? next.action : undefined);

  // Payload with action metadata stripped
  let payload = next;
  if (isObj(next)) {
    if ("value" in next) payload = next.value;
    else if ("action" in next) {
      const { action: _a, index: _i, ...rest } = next;
      payload = rest;
    }
  }

  ${isLangChainMsg ? `const toMessage = (m) => {
    if (m == null) return m;
    if (typeof BaseMessage === "function" && m instanceof BaseMessage) return m;
    if (typeof m === "string") {
      return typeof HumanMessage === "function"
        ? new HumanMessage(m)
        : { role: "user", content: m };
    }
    if (isObj(m)) {
      if (typeof m.getType === "function" || typeof m._getType === "function") return m;
      const role = typeof m.role === "string"
        ? m.role.toLowerCase()
        : (typeof m.sender === "string" ? m.sender.toLowerCase() : "user");
      const content = m.content ?? m.text ?? "";
      const msgInit = m.id !== undefined ? { id: String(m.id), content } : content;
      if (role === "system") {
        return typeof SystemMessage === "function"
          ? new SystemMessage(msgInit)
          : { ...m, role: "system", content };
      }
      if (role === "assistant" || role === "ai" || role === "bot" || role === "model") {
        return typeof AIMessage === "function"
          ? new AIMessage(msgInit)
          : { ...m, role: "assistant", content };
      }
      return typeof HumanMessage === "function"
        ? new HumanMessage(msgInit)
        : { ...m, role: "user", content };
    }
    return m;
  };

  const toItems = (v) => {
    const raw =
      v == null ? [] :
      Array.isArray(v) ? v :
      isObj(v) && Object.keys(v).length === 0 ? [] :
      [v];
    return raw.map(toMessage);
  };` : `const toItems = (v) =>
    v == null ? [] :
    Array.isArray(v) ? v :
    isObj(v) && Object.keys(v).length === 0 ? [] :
    [v];`}

  const sameItems = (a, b) =>
    a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

  // 1. Action: reset / clear - resets array to empty
  // e.g. dispatch { action: "reset" }
  if (action === "reset" || action === "clear") {
    return list.length === 0 ? list : [];
  }

  // 2. Action: set / replace - overwrites entire array
  // e.g. dispatch { action: "set", value: [...] }
  if (action === "set" || action === "replace") {
    const items = toItems(payload);
    return sameItems(items, list) ? list : items;
  }

  // 3. Action: append / add - appends item(s) to array
  // e.g. dispatch { action: "append", value: newItem }
  if (action === "append" || action === "add") {
    const items = toItems(payload);
    return items.length ? [...list, ...items] : list;
  }

  // 4. Action: prepend - adds item(s) to front of array
  // e.g. dispatch { action: "prepend", value: newItem }
  if (action === "prepend") {
    const items = toItems(payload);
    return items.length ? [...items, ...list] : list;
  }

  // 5. Action: pop - removes last element
  // e.g. dispatch { action: "pop" }
  if (action === "pop") {
    return list.length ? list.slice(0, -1) : list;
  }

  // 6. Action: remove / filter - removes item by id or index
  // e.g. dispatch { action: "remove", id: "123" } or { action: "remove", value: 0 }
  if (action === "remove" || action === "filter") {
    const index = isObj(next) && typeof next.index === "number"
      ? next.index
      : typeof payload === "number" ? payload : undefined;

    if (index !== undefined) {
      return index >= 0 && index < list.length ? list.filter((_, i) => i !== index) : list;
    }

    const target = isObj(next) && "id" in next ? next.id
      : isObj(payload) && "${idField}" in payload ? payload.${idField}
      : (isObj(payload) && "id" in payload ? payload.id : payload);
    if (target === undefined) return list;

    const out = list.filter((item) => {
      if (isObj(item) && "${idField}" in item) {
        return item.${idField} !== target;
      }
      return !Object.is(item, target);
    });
    return out.length === list.length ? list : out;
  }

  // 7. Action: update / upsert - in-place update by id (keeps other items' references stable)
  if (action === "update" || action === "upsert") {
    const patch = payload;
    const targetId = isObj(patch) ? ("${idField}" in patch ? patch.${idField} : patch.id) : undefined;
    if (!isObj(patch) || targetId === undefined) return list;
    const i = list.findIndex((m) => isObj(m) && ("${idField}" in m ? m.${idField} === targetId : m.id === targetId));
    if (i === -1) return [...list, patch];
    const merged = { ...list[i], ...patch };
    return Object.keys(merged).every((k) => Object.is(merged[k], list[i][k]))
      ? list
      : list.map((m, j) => (j === i ? merged : m));
  }

  // 8. Default update: appends item(s) or replaces if bare array is passed
  // e.g. dispatch [item1, item2] or dispatch newItem
  if (!action || action === "" || action === "default") {
    const items = toItems(payload);
    return items.length ? [...list, ...items] : list;
  }${streamBlock}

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

