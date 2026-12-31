import type {
  CustomTypeItem,
  CustomTypeField,
  LangGraphTypesNode,
} from "@workspace/canvas";
import { isTypesNode, isTypesRefNode } from "@workspace/canvas";
import type { CompileContext } from "../types";
import { toPascalCase, toCamelCase, getChannelReducerName } from "../utils";

function normalizeReducerCode(code: string, updateType?: string, typeName?: string): string {
  let fn = code.trim();

  // If updateType is provided, type parameter 'next' with updateType
  if (updateType) {
    fn = fn.replace(
      /^\s*\(\s*(?:prev|x|current)\s*,\s*(?:next|y|update)(?:\s*:\s*[^)]+)?\s*\)\s*=>/,
      `(prev, next: ${updateType}) =>`,
    );
  }

  // Type-safe guards for action checking without any/as
  fn = fn.replace(
    /const\s+action\s*=\s*next\?\.action;/g,
    `const action = typeof next === "object" && next !== null && "action" in next ? next.action : undefined;`,
  );

  // Type-safe guard for payload checking without any/as
  fn = fn.replace(
    /typeof\s+next\s*===\s*"object"\s*&&\s*next\s*!==\s*null\s*&&\s*typeof\s+next\.payload\s*===\s*"object"/g,
    `typeof next === "object" && next !== null && "payload" in next && typeof next.payload === "object"`,
  );

  // Type-safe guard for separator without any/as
  fn = fn.replace(
    /next\?\.separator\s*!==\s*undefined\s*\?\s*String\(next\.separator\)\s*:\s*""/g,
    `typeof next === "object" && next !== null && "separator" in next && next.separator !== undefined ? String(next.separator) : ""`,
  );

  // Type-safe guard for amount without any/as
  fn = fn.replace(
    /\(Number\(next\?\.amount\)\s*\|\|\s*1\)/g,
    `(typeof next === "object" && next !== null && "amount" in next ? Number(next.amount) || 1 : 1)`,
  );

  // Type-safe guard for next?.value
  fn = fn.replace(
    /next\?\.value\s*!==\s*undefined\s*\?\s*next\.value/g,
    `typeof next === "object" && next !== null && "value" in next && next.value !== undefined ? next.value`,
  );

  // Destructuring rawPayload replaced with strongly-typed payload
  if (typeName) {
    fn = fn.replace(
      /const\s+payload\s*=\s*typeof\s+next\s*===/g,
      `const payload: Partial<${typeName}> = typeof next ===`,
    );
    fn = fn.replace(
      /const\s+rawPayload\s*=[\s\S]*?const\s*\{\s*action:\s*_action\s*,\s*\.\.\.payload\s*\}\s*=\s*rawPayload;/g,
      `const payload: Partial<${typeName}> = typeof next === "object" && next !== null && "payload" in next && typeof next.payload === "object" && next.payload !== null ? ("value" in next.payload && typeof next.payload.value === "object" && next.payload.value !== null ? next.payload.value : next.payload) : (typeof next === "object" && next !== null && "value" in next && typeof next.value === "object" && next.value !== null ? next.value : (typeof next === "object" && next !== null ? next : {}));`,
    );
    fn = fn.replace(
      /const\s+initial\s*=\s*\{/g,
      `const initial: ${typeName} = {`,
    );
    fn = fn.replace(
      /const\s+current\s*=\s*\(prev/g,
      `const current: ${typeName} = (prev`,
    );
  }

  return fn;
}

export function buildStateFile(ctx: CompileContext): string {
  const schemaName = `${toPascalCase(ctx.graphId)}State`;
  const imports: string[] = ["Annotation"];

  if (ctx.usesMessages) {
    imports.push("MessagesAnnotation");
  }

  const hasCustomMessages = ctx.input.stateChannels.some(
    (c) =>
      c.key !== "messages" &&
      (c.type === "messages" || c.reducer === "add_messages"),
  );

  // Extract all available custom types across graph nodes and state channels
  const customTypes: CustomTypeItem[] = [];
  const seenTypeNames = new Set<string>();

  const addCustomType = (t?: CustomTypeItem | null) => {
    if (t && t.name && !seenTypeNames.has(t.name)) {
      seenTypeNames.add(t.name);
      customTypes.push(t);
    }
  };

  if (Array.isArray(ctx.input.nodes)) {
    ctx.input.nodes.forEach((n) => {
      if (!n) return;
      if (isTypesNode(n)) {
        if (n.data?.types && Array.isArray(n.data.types)) {
          n.data.types.forEach(addCustomType);
        }
      } else if (isTypesRefNode(n)) {
        if (n.data?.typesRef) {
          const master = ctx.input.nodes.find(
            (m): m is LangGraphTypesNode => isTypesNode(m) && m.id === n.data.typesRef,
          );
          if (master?.data?.types && Array.isArray(master.data.types)) {
            master.data.types.forEach(addCustomType);
          }
        }
      }
    });
  }

  if (Array.isArray(ctx.input.stateChannels)) {
    ctx.input.stateChannels.forEach((ch) => {
      if (ch.customTypeSchema) {
        addCustomType(ch.customTypeSchema);
      }
    });
  }

  const mapInputFieldTsType = (rawType?: string): string => {
    const t = (rawType || "string").trim();
    const lower = t.toLowerCase();
    if (lower === "array") return "string[]";
    if (lower === "object" || lower === "json") return "Record<string, string>";
    return t;
  };

  const collectExtraFieldsForMatchingChannels = (
    predicate: (ch: CompileContext["input"]["stateChannels"][number]) => boolean,
    builtInNames: Set<string>,
    indent: string = "    ",
  ): string => {
    const seen = new Set<string>(builtInNames);
    const lines: string[] = [];
    for (const ch of ctx.input.stateChannels) {
      if (!predicate(ch) || !Array.isArray(ch.reducerInputFields)) continue;
      for (const f of ch.reducerInputFields) {
        const name = f.name?.trim();
        if (!name || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) || seen.has(name)) continue;
        seen.add(name);
        lines.push(`${indent}${name}${f.required ? "" : "?"}: ${mapInputFieldTsType(f.type)};`);
      }
    }
    return lines.length > 0 ? `\n${lines.join("\n")}` : "";
  };

  const collectActionEnumForMatchingChannels = (
    predicate: (ch: CompileContext["input"]["stateChannels"][number]) => boolean,
  ): string => {
    const actions = new Set<string>();
    for (const ch of ctx.input.stateChannels) {
      if (!predicate(ch) || !Array.isArray(ch.reducerActions)) continue;
      for (const a of ch.reducerActions) {
        const clean = a.trim();
        if (clean && /^[A-Za-z0-9_.-]+$/.test(clean)) {
          actions.add(clean);
        }
      }
    }
    return actions.size > 0
      ? Array.from(actions)
          .map((a) => JSON.stringify(a))
          .join(" | ")
      : "string";
  };

  // Generate interface / type definitions for all defined custom types
  const customTypeDefs: string[] = [];
  for (const ct of customTypes) {
    if (ct.rawCode && ct.rawCode.trim()) {
      customTypeDefs.push(ct.rawCode.trim());
      continue;
    }
    const typeName = ct.name.trim();
    const matchesCt = (ch: CompileContext["input"]["stateChannels"][number]) =>
      ch.customTypeName === typeName ||
      (Boolean(ct.id) && ch.customTypeId === ct.id) ||
      ch.customTypeSchema?.name === typeName;
    const ctActionType = collectActionEnumForMatchingChannels(matchesCt);
    const ctExtraPayloadFields = collectExtraFieldsForMatchingChannels(
      matchesCt,
      new Set(["action", "value"]),
      "    ",
    );
    const ctExtraTopFields = collectExtraFieldsForMatchingChannels(
      matchesCt,
      new Set(["action", "value"]),
      "  ",
    );

    if (ct.kind === "enum") {
      const vals = ct.enumValues || [];
      const enumLines = vals.map((v) => `  ${v} = "${v}",`).join("\n");
      customTypeDefs.push(`export enum ${typeName} {\n${enumLines}\n}`);
    } else if (ct.kind === "type") {
      if (ct.typeAliasValue) {
        customTypeDefs.push(`export type ${typeName} = ${ct.typeAliasValue};`);
      } else {
        const fields = ct.fields || [];
        const fieldLines = fields
          .map((f) => {
            const isArr = Boolean(f.isArray || f.type?.endsWith("[]"));
            const base = (f.type || "string").replace(/\[\]$/, "");
            const finalType = isArr ? `${base}[]` : base;
            return `  ${f.name}${f.required === false ? "?" : ""}: ${finalType};`;
          })
          .join("\n");
        customTypeDefs.push(`export type ${typeName} = {\n${fieldLines}\n};`);
      }
      customTypeDefs.push(`export type ${typeName}Update = Partial<${typeName}> & {\n  action?: ${ctActionType};\n  payload?: {\n    value?: Partial<${typeName}>;${ctExtraPayloadFields}\n  };\n  value?: Partial<${typeName}>;${ctExtraTopFields}\n};`);
    } else {
      const fields = ct.fields || [];
      const fieldLines = fields
        .map((f) => {
          const isArr = Boolean(f.isArray || f.type?.endsWith("[]"));
          const base = (f.type || "string").replace(/\[\]$/, "");
          const finalType = isArr ? `${base}[]` : base;
          return `  ${f.name}${f.required === false ? "?" : ""}: ${finalType};`;
        })
        .join("\n");
      customTypeDefs.push(`export interface ${typeName} {\n${fieldLines}\n}`);
      customTypeDefs.push(`export type ${typeName}Update = Partial<${typeName}> & {\n  action?: ${ctActionType};\n  payload?: {\n    value?: Partial<${typeName}>;${ctExtraPayloadFields}\n  };\n  value?: Partial<${typeName}>;${ctExtraTopFields}\n};`);
    }
  }

  // Check if primitive update helper types are needed
  const codeUsesActionUpdates = (code?: string): boolean => {
    if (!code) return false;
    return (
      code.includes(".action") ||
      code.includes('"action"') ||
      code.includes("'action'") ||
      code.includes(".payload") ||
      code.includes('"payload"') ||
      code.includes("'payload'") ||
      code.includes(".amount") ||
      code.includes('"amount"') ||
      code.includes("'amount'") ||
      code.includes(".separator") ||
      code.includes('"separator"') ||
      code.includes("'separator'")
    );
  };

  const hasChannelActionConfig = (
    c: CompileContext["input"]["stateChannels"][number],
  ): boolean =>
    codeUsesActionUpdates(c.customReducerCode) ||
    Boolean(c.reducerInputFields && c.reducerInputFields.length > 0) ||
    Boolean(c.reducerActions && c.reducerActions.length > 0);

  const collectExtraFields = (
    channelType: string,
    builtInNames: Set<string>,
    indent: string = "    ",
  ): string =>
    collectExtraFieldsForMatchingChannels(
      (ch) => ch.type === channelType,
      builtInNames,
      indent,
    );

  const collectActionEnumType = (channelType: string): string =>
    collectActionEnumForMatchingChannels((ch) => ch.type === channelType);

  const stringActionType = collectActionEnumType("string");
  const numberActionType = collectActionEnumType("number");
  const booleanActionType = collectActionEnumType("boolean");
  const messageActionType = collectActionEnumType("messages");

  const extraStringPayloadFields = collectExtraFields("string", new Set(["action", "value", "separator"]), "    ");
  const extraStringTopFields = collectExtraFields("string", new Set(["action", "value", "separator"]), "  ");
  const extraNumberPayloadFields = collectExtraFields("number", new Set(["action", "value", "amount"]), "    ");
  const extraNumberTopFields = collectExtraFields("number", new Set(["action", "value", "amount"]), "  ");
  const extraBooleanPayloadFields = collectExtraFields("boolean", new Set(["action", "value"]), "    ");
  const extraBooleanTopFields = collectExtraFields("boolean", new Set(["action", "value"]), "  ");
  const msgBuiltInSet = new Set([
    "id",
    "action",
    "index",
    "role",
    "sender",
    "content",
    "text",
    "delta",
    "chunk",
    "done",
    "streaming",
    "value",
    "additional_kwargs",
    "getType",
    "_getType",
  ]);
  const extraMessagePayloadFields = collectExtraFields("messages", msgBuiltInSet, "  ");
  const extraMessageTopFields = collectExtraFields("messages", msgBuiltInSet, "  ");

  const needsMessagesUpdate = ctx.input.stateChannels.some(
    (c) =>
      (c.key === "messages" || c.type === "messages" || c.reducer === "add_messages") &&
      c.reducer === "custom" &&
      hasChannelActionConfig(c),
  );

  const primitiveUpdateDefs: string[] = [
    `export type StringChannelUpdate = string | {
  action?: ${stringActionType};
  payload?: {
    value?: string;
    separator?: string;${extraStringPayloadFields}
  };
  value?: string;
  separator?: string;${extraStringTopFields}
};`,
    `export type NumberChannelUpdate = number | {
  action?: ${numberActionType};
  payload?: {
    value?: number;
    amount?: number;${extraNumberPayloadFields}
  };
  value?: number;
  amount?: number;${extraNumberTopFields}
};`,
    `export type BooleanChannelUpdate = boolean | {
  action?: ${booleanActionType};
  payload?: {
    value?: boolean;${extraBooleanPayloadFields}
  };
  value?: boolean;${extraBooleanTopFields}
};`,
  ];

  // Generate per-channel update types for array / object / json channels that use actions or defined input fields
  for (const ch of ctx.input.stateChannels) {
    if (
      (ch.type === "array" || ch.type === "object" || ch.type === "json") &&
      (ch.reducer === "custom" || Boolean(ch.customReducerCode)) &&
      hasChannelActionConfig(ch)
    ) {
      const pascalKey = toPascalCase(ch.key);
      const customTypeMatch =
        ch.customTypeName ||
        (ch.customTypeId && customTypes.find((t) => t.id === ch.customTypeId)?.name) ||
        ch.customTypeSchema?.name;
      const baseTsType =
        ch.type === "array"
          ? customTypeMatch
            ? customTypeMatch.endsWith("[]")
              ? customTypeMatch
              : `${customTypeMatch}[]`
            : "string[]"
          : customTypeMatch || "Record<string, string>";
      const itemTsType = baseTsType.endsWith("[]") ? baseTsType.slice(0, -2) : undefined;
      const valueType = itemTsType ? `${baseTsType} | ${itemTsType}` : `Partial<${baseTsType}>`;
      const chActionType = collectActionEnumForMatchingChannels((c) => c.key === ch.key);
      const chBuiltIns = new Set(ch.type === "array" ? ["action", "value", "index", "id"] : ["action", "value"]);
      const chExtraPayload = collectExtraFieldsForMatchingChannels((c) => c.key === ch.key, chBuiltIns, "    ");
      const chExtraTop = collectExtraFieldsForMatchingChannels((c) => c.key === ch.key, chBuiltIns, "  ");
      const arrayMetaPayload = ch.type === "array" ? "\n    index?: number;\n    id?: string | number;" : "";
      const arrayMetaTop = ch.type === "array" ? "\n  index?: number;\n  id?: string | number;" : "";
      primitiveUpdateDefs.push(
        `export type ${pascalKey}ChannelUpdate = ${baseTsType} | {
  action?: ${chActionType};
  payload?: {
    value?: ${valueType};${arrayMetaPayload}${chExtraPayload}
  };
  value?: ${valueType};${arrayMetaTop}${chExtraTop}
};`,
      );
    }
  }

  if (needsMessagesUpdate) {
    primitiveUpdateDefs.push(`export interface ChatMessagePayload {
  id?: string | number;
  index?: number;
  role?: string;
  sender?: string;
  content?: string;
  text?: string;
  delta?: string;
  chunk?: string;
  done?: boolean;
  streaming?: boolean;
  value?: BaseMessage[] | BaseMessage | ChatMessageInput[] | ChatMessageInput | string[] | string;
  additional_kwargs?: Record<string, string | number | boolean>;${extraMessagePayloadFields}
}

export interface ChatMessageInput {
  id?: string | number;
  action?: ${messageActionType};
  payload?: ChatMessagePayload;
  index?: number;
  role?: string;
  sender?: string;
  content?: string;
  text?: string;
  delta?: string;
  chunk?: string;
  done?: boolean;
  streaming?: boolean;
  value?: BaseMessage[] | BaseMessage | ChatMessageInput[] | ChatMessageInput | string[] | string;
  additional_kwargs?: Record<string, string | number | boolean>;
  getType?: () => string;
  _getType?: () => string;${extraMessageTopFields}
}

export type MessagesChannelValue =
  | BaseMessage[]
  | BaseMessage
  | ChatMessageInput[]
  | ChatMessageInput
  | string[]
  | string;

export type MessagesChannelUpdate =
  | MessagesChannelValue
  | number;`);
  }

  const channelLines: string[] = [];
  const importedReducers: string[] = [];

  for (const ch of ctx.input.stateChannels) {
    const field = toCamelCase(ch.key);
    const reducerName = getChannelReducerName(ch.key);

    if (
      (ch.key === "messages" && ch.reducer !== "custom") ||
      (ch.type === "messages" && ch.key === "messages" && ch.reducer !== "custom")
    ) {
      channelLines.push(`  ...MessagesAnnotation.spec,`);
      continue;
    }

    importedReducers.push(reducerName);

    const customTypeMatch =
      ch.customTypeName ||
      (ch.customTypeId && customTypes.find((t) => t.id === ch.customTypeId)?.name) ||
      ch.customTypeSchema?.name;
    const isCustomType = Boolean(customTypeMatch);

    const typeMap: Record<string, string> = {
      string: "string",
      number: "number",
      boolean: "boolean",
      array: "string[]",
      object: customTypeMatch || "Record<string, string>",
      json: customTypeMatch || "Record<string, string>",
      messages: "BaseMessage[]",
    };
    const isCustomArray = Boolean(isCustomType && customTypeMatch && ch.type === "array");
    const tsType = isCustomArray
      ? customTypeMatch!.endsWith("[]")
        ? customTypeMatch!
        : `${customTypeMatch}[]`
      : customTypeMatch || typeMap[ch.type] || "string";

    if (ch.key === "messages" || ch.type === "messages" || ch.reducer === "add_messages") {
      const isCustomMessages = ch.reducer === "custom" && Boolean(ch.customReducerCode);
      const updateType =
        isCustomMessages && hasChannelActionConfig(ch)
          ? "MessagesChannelUpdate"
          : "BaseMessage[] | BaseMessage";
      channelLines.push(
        `  ${field}: Annotation<BaseMessage[], ${updateType}>({
    reducer: ${reducerName},
    default: () => [],
  }),`,
      );
      continue;
    }

    if (isCustomType && customTypeMatch && !isCustomArray) {
      const updateType = `${customTypeMatch}Update`;
      const defaultVal =
        ch.defaultValue !== undefined && ch.defaultValue !== ""
          ? JSON.stringify(ch.defaultValue)
          : undefined;

      channelLines.push(
        `  ${field}: Annotation<${tsType}, ${updateType}>({
    reducer: ${reducerName},${defaultVal !== undefined ? `\n    default: () => ${defaultVal},` : ""}
  }),`,
      );
      continue;
    }

    if (ch.reducer === "custom" || ch.customReducerCode) {
      let updateType: string | undefined;
      if (isCustomType && customTypeMatch && !isCustomArray) {
        updateType = `${customTypeMatch}Update`;
      } else if (ch.type === "string" && hasChannelActionConfig(ch)) {
        updateType = "StringChannelUpdate";
      } else if (ch.type === "number" && hasChannelActionConfig(ch)) {
        updateType = "NumberChannelUpdate";
      } else if (ch.type === "boolean" && hasChannelActionConfig(ch)) {
        updateType = "BooleanChannelUpdate";
      } else if ((ch.type === "array" || ch.type === "object" || ch.type === "json") && hasChannelActionConfig(ch)) {
        updateType = `${toPascalCase(ch.key)}ChannelUpdate`;
      }

      const defaultVal =
        ch.defaultValue !== undefined && ch.defaultValue !== ""
          ? JSON.stringify(ch.defaultValue)
          : undefined;

      const annotationGeneric = updateType ? `${tsType}, ${updateType}` : tsType;
      channelLines.push(
        `  ${field}: Annotation<${annotationGeneric}>({
    reducer: ${reducerName},${defaultVal !== undefined ? `\n    default: () => ${defaultVal},` : ""}
  }),`,
      );
      continue;
    }

    if (ch.type === "string") {
      const isBlank =
        ch.defaultValue === undefined ||
        ch.defaultValue === "" ||
        ch.defaultValue === '""' ||
        ch.defaultValue === "''" ||
        String(ch.defaultValue).trim() === "";
      const defaultVal = isBlank ? '""' : JSON.stringify(ch.defaultValue);
      channelLines.push(
        `  ${field}: Annotation<string>({
    reducer: ${reducerName},
    default: () => ${defaultVal},
  }),`,
      );
    } else if (ch.type === "number") {
      const defaultVal = Number(ch.defaultValue ?? 0);
      channelLines.push(
        `  ${field}: Annotation<number>({
    reducer: ${reducerName},
    default: () => ${defaultVal},
  }),`,
      );
    } else if (ch.type === "boolean") {
      const defaultVal = Boolean(ch.defaultValue ?? false);
      channelLines.push(
        `  ${field}: Annotation<boolean>({
    reducer: ${reducerName},
    default: () => ${defaultVal},
  }),`,
      );
    } else if (ch.type === "array") {
      const defArr = Array.isArray(ch.defaultValue) ? ch.defaultValue : [];
      channelLines.push(
        `  ${field}: Annotation<string[]>({
    reducer: ${reducerName},
    default: () => ${JSON.stringify(defArr)},
  }),`,
      );
    } else if (ch.type === "object" || ch.type === "json") {
      channelLines.push(
        `  ${field}: Annotation<Record<string, string>>({
    reducer: ${reducerName},
    default: () => ({}),
  }),`,
      );
    } else {
      channelLines.push(`  ${field}: Annotation<string>(),`);
    }
  }

  const extraImports: string[] = [];
  if (
    hasCustomMessages ||
    channelLines.some((line) => line.includes("BaseMessage")) ||
    needsMessagesUpdate
  ) {
    extraImports.push(`import type { BaseMessage } from "@langchain/core/messages";`);
  }

  const allTypeDefs = [...customTypeDefs, ...primitiveUpdateDefs];
  const customTypesSection =
    allTypeDefs.length > 0 ? `\n\n${allTypeDefs.join("\n\n")}` : "";

  const uniqueReducers = Array.from(new Set(importedReducers));
  const reducersImportSection =
    uniqueReducers.length > 0
      ? `\nimport {\n  ${uniqueReducers.join(",\n  ")},\n} from "./reducers";`
      : "";

  return `import { ${imports.sort().join(", ")} } from "@langchain/langgraph";${reducersImportSection}${extraImports.length > 0 ? "\n" + extraImports.join("\n") : ""}${customTypesSection}

/**
 * Graph State Schema Definition
 */
export const ${schemaName} = Annotation.Root({
${channelLines.join("\n")}
});

export type ${schemaName}Type = typeof ${schemaName}.State;
export type ${schemaName}UpdateType = typeof ${schemaName}.Update;
`;
}
