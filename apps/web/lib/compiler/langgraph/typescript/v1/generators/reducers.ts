import type { CompiledFile, TransformerPackageImport } from "@workspace/canvas/types";
import type { CompileContext } from "../types";
import { toCamelCase, toPascalCase, getChannelReducerName } from "../utils";
import { formatPackageImportStatement } from "@/lib/utils/packageExportsRegistry";

function buildReducerPackageImportLines(
  packageImports: TransformerPackageImport[] | undefined,
  existingImports: string[],
): string[] {
  if (!Array.isArray(packageImports) || packageImports.length === 0) {
    return [];
  }
  const seen = new Set(existingImports.map((line) => line.trim()));
  const lines: string[] = [];
  for (const imp of packageImports) {
    const stmt = formatPackageImportStatement(imp).trim();
    if (stmt && !seen.has(stmt)) {
      seen.add(stmt);
      lines.push(stmt);
    }
  }
  return lines;
}

function buildLangChainMessageImports(
  code: string,
  packageImports: TransformerPackageImport[] | undefined,
  includeBaseMessageType: boolean,
): string[] {
  const pkgLines = buildReducerPackageImportLines(packageImports, []);
  const importedFromMessages = new Set<string>();
  for (const imp of packageImports || []) {
    if (imp.packageName === "@langchain/core/messages") {
      for (const name of imp.namedImports || []) {
        importedFromMessages.add(name);
      }
    }
  }

  const neededValues = ["HumanMessage", "SystemMessage", "AIMessage"].filter(
    (sym) => code.includes(sym) && !importedFromMessages.has(sym),
  );
  if (
    (code.includes("instanceof BaseMessage") ||
      code.includes("typeof BaseMessage")) &&
    !importedFromMessages.has("BaseMessage")
  ) {
    neededValues.push("BaseMessage");
  }

  const result: string[] = [];
  if (neededValues.length > 0) {
    result.push(
      `import { ${neededValues.join(", ")} } from "@langchain/core/messages";`,
    );
  }
  if (
    includeBaseMessageType &&
    !importedFromMessages.has("BaseMessage") &&
    !neededValues.includes("BaseMessage")
  ) {
    result.push(`import type { BaseMessage } from "@langchain/core/messages";`);
  }
  result.push(...pkgLines);
  return result;
}

function normalizeReducerCode(
  code: string,
  prevType: string,
  updateType: string,
  typeName?: string,
): string {
  let fn = code.trim();

  // Strip leading block comments
  fn = fn.replace(/^\s*\/\*[\s\S]*?\*\/\s*/, "");
  // Strip leading line comments
  fn = fn.replace(/^\s*\/\/[^\n]*\n\s*/, "");
  // Strip trailing semicolons
  fn = fn.replace(/;+\s*$/, "");
  // Strip variable declaration if user typed "const foo = ..." or "export const foo = ..."
  fn = fn.replace(/^\s*(?:export\s+)?(?:const|let|var)\s+[a-zA-Z0-9_$]+\s*=\s*/, "");

  // Match arrow function: (prev, next) => ...
  const arrowRegex = /^\s*\(\s*([a-zA-Z0-9_$]+)(?:\s*:[^,)]+)?\s*,\s*([a-zA-Z0-9_$]+)(?:\s*:[^)]+)?\s*\)\s*=>/;
  if (arrowRegex.test(fn)) {
    fn = fn.replace(
      arrowRegex,
      `($1: ${prevType}, $2: ${updateType}): ${prevType} =>`,
    );
  } else {
    // Match function declaration/expression: function(prev, next) or function foo(prev, next)
    const funcRegex = /^\s*function(?:\s+[a-zA-Z0-9_$]+)?\s*\(\s*([a-zA-Z0-9_$]+)(?:\s*:[^,)]+)?\s*,\s*([a-zA-Z0-9_$]+)(?:\s*:[^)]+)?\s*\)/;
    if (funcRegex.test(fn)) {
      fn = fn.replace(
        funcRegex,
        `function ($1: ${prevType}, $2: ${updateType}): ${prevType}`,
      );
    }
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

  if (prevType === "BaseMessage[]") {
    // Ensure incoming messages extraction from action envelope never falls back to the action container object
    fn = fn.replace(
      /const\s+incoming\s*=\s*typeof\s+next\s*===[^;]+;/g,
      `const incoming = typeof next === "object" && next !== null && "action" in next ? ("payload" in next && typeof next.payload === "object" && next.payload !== null && "value" in next.payload && next.payload.value !== undefined ? next.payload.value : ("value" in next && next.value !== undefined ? next.value : [])) : (typeof next === "object" && next !== null && "payload" in next && typeof next.payload === "object" && next.payload !== null && "value" in next.payload && next.payload.value !== undefined ? next.payload.value : (typeof next === "object" && next !== null && "value" in next && next.value !== undefined ? next.value : next));`,
    );
    // Annotate chat reducer helpers strictly without any, unknown, or as
    fn = fn.replace(
      /const\s+isObj\s*=\s*\(\s*v\s*\)\s*=>/g,
      `const isObj = (v: MessagesChannelUpdate | BaseMessage | null | undefined): v is ChatMessageInput =>`,
    );
    fn = fn.replace(
      /let\s+payload\s*=\s*next;/g,
      `let payload: MessagesChannelUpdate | undefined = next;`,
    );
    fn = fn.replace(
      /const\s+toMessage\s*=\s*\(\s*m\s*\)\s*=>/g,
      `const toMessage = (m: MessagesChannelUpdate | null | undefined): BaseMessage | null =>`,
    );
    fn = fn.replace(
      /const\s+toItems\s*=\s*\(\s*v\s*\)\s*=>/g,
      `const toItems = (v: MessagesChannelUpdate | null | undefined): BaseMessage[] =>`,
    );
    fn = fn.replace(
      /\.filter\(\s*\(\s*msg\s*\)\s*=>\s*msg\s+instanceof\s+BaseMessage\s*\)/g,
      `.filter((msg): msg is BaseMessage => msg instanceof BaseMessage)`,
    );
    fn = fn.replace(
      /const\s+sameItems\s*=\s*\(\s*a\s*,\s*b\s*\)\s*=>/g,
      `const sameItems = (a: BaseMessage[], b: BaseMessage[]): boolean =>`,
    );
    fn = fn.replace(
      /a\.every\(\s*\(\s*x\s*,\s*i\s*\)\s*=>/g,
      `a.every((x: BaseMessage, i: number) =>`,
    );
    fn = fn.replace(
      /const\s+src\s*=\s*isObj\(next\)\s*\?\s*next\s*:\s*\{\};/g,
      `const src: ChatMessageInput = isObj(next) ? next : {};`,
    );
  }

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

/**
 * Builds dedicated reducer files for state variables in src/reducers/<reducer>.ts
 */
export function buildReducerFiles(ctx: CompileContext): CompiledFile[] {
  const files: CompiledFile[] = [];
  const exportNames: string[] = [];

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

  for (const ch of ctx.input.stateChannels) {
    const reducerName = getChannelReducerName(ch.key);
    exportNames.push(reducerName);

    const customTypeMatch: string | undefined =
      (typeof ch.customTypeName === "string" ? ch.customTypeName : undefined) ||
      (typeof ch.customTypeSchema?.name === "string" ? ch.customTypeSchema.name : undefined) ||
      (ch.customTypeId && ctx.input.nodes
        ? (ctx.input.nodes.find((n) => n.id === ch.customTypeId)?.data as { name?: string } | undefined)?.name
        : undefined);
    const isCustomType = Boolean(customTypeMatch);

    let content = "";

    // 1. Messages channel
    if (ch.key === "messages" || ch.type === "messages" || ch.reducer === "add_messages") {
      if (ch.reducer === "custom" && ch.customReducerCode) {
        const hasExtraInputs = Boolean(
          (ch.reducerInputFields && ch.reducerInputFields.length > 0) ||
            (ch.reducerActions && ch.reducerActions.length > 0),
        );
        const updateType =
          codeUsesActionUpdates(ch.customReducerCode) || hasExtraInputs
            ? "MessagesChannelUpdate"
            : "BaseMessage[] | BaseMessage";
        const customFn = normalizeReducerCode(
          ch.customReducerCode,
          "BaseMessage[]",
          updateType,
        );
        const stateImport =
          updateType === "MessagesChannelUpdate"
            ? customFn.includes("ChatMessageInput")
              ? `import type { MessagesChannelUpdate, ChatMessageInput } from "../state";`
              : `import type { MessagesChannelUpdate } from "../state";`
            : "";
        const msgImports = buildLangChainMessageImports(
          customFn,
          ch.packageImports,
          true,
        );
        const allImports = [
          ...msgImports,
          ...(stateImport ? [stateImport] : []),
        ].join("\n");
        content = `${allImports}

/**
 * Reducer for "${ch.key}" messages channel
 */
export const ${reducerName} = ${customFn};
`;
      } else {
        const baseImports = [`import { addMessages } from "@langchain/langgraph";`];
        const pkgImportLines = buildReducerPackageImportLines(
          ch.packageImports,
          baseImports,
        );
        const allImports = [...baseImports, ...pkgImportLines].join("\n");
        content = `${allImports}

/**
 * Reducer for "${ch.key}" messages channel: LangGraph native append, ID deduplication & Overwrite support
 */
export const ${reducerName} = addMessages;
`;
      }
    } else if (ch.reducer === "custom" || ch.customReducerCode) {
      // 2. Custom reducer code
      let prevType = "string";
      let updateType = "string";

      const hasExtraInputs = Boolean(
        (ch.reducerInputFields && ch.reducerInputFields.length > 0) ||
          (ch.reducerActions && ch.reducerActions.length > 0),
      );
      const isCustomArray = Boolean(isCustomType && customTypeMatch && ch.type === "array");
      if (isCustomArray && customTypeMatch) {
        prevType = customTypeMatch.endsWith("[]") ? customTypeMatch : `${customTypeMatch}[]`;
        updateType =
          codeUsesActionUpdates(ch.customReducerCode) || hasExtraInputs
            ? `${toPascalCase(ch.key)}ChannelUpdate`
            : prevType;
      } else if (isCustomType && customTypeMatch) {
        prevType = customTypeMatch;
        updateType = `${customTypeMatch}Update`;
      } else if (ch.type === "string") {
        prevType = "string";
        updateType =
          codeUsesActionUpdates(ch.customReducerCode) || hasExtraInputs
            ? "StringChannelUpdate"
            : "string";
      } else if (ch.type === "number") {
        prevType = "number";
        updateType =
          codeUsesActionUpdates(ch.customReducerCode) || hasExtraInputs
            ? "NumberChannelUpdate"
            : "number";
      } else if (ch.type === "boolean") {
        prevType = "boolean";
        updateType =
          codeUsesActionUpdates(ch.customReducerCode) || hasExtraInputs
            ? "BooleanChannelUpdate"
            : "boolean";
      } else if (ch.type === "array") {
        prevType = "string[]";
        updateType =
          codeUsesActionUpdates(ch.customReducerCode) || hasExtraInputs
            ? `${toPascalCase(ch.key)}ChannelUpdate`
            : "string[]";
      } else if (ch.type === "object" || ch.type === "json") {
        prevType = "Record<string, string>";
        updateType =
          codeUsesActionUpdates(ch.customReducerCode) || hasExtraInputs
            ? `${toPascalCase(ch.key)}ChannelUpdate`
            : "Record<string, string>";
      }

      const customFn = normalizeReducerCode(
        ch.customReducerCode || `(prev, next) => next`,
        prevType,
        updateType,
        customTypeMatch,
      );

      const imports: string[] = [];
      if (isCustomType && customTypeMatch) {
        if (isCustomArray) {
          const typeDeps = updateType !== prevType ? `${customTypeMatch}, ${updateType}` : customTypeMatch;
          imports.push(`import type { ${typeDeps} } from "../state";`);
        } else {
          imports.push(`import type { ${customTypeMatch}, ${updateType} } from "../state";`);
        }
      } else if (updateType.endsWith("ChannelUpdate")) {
        imports.push(`import type { ${updateType} } from "../state";`);
      }
      const msgImports = buildLangChainMessageImports(
        customFn,
        ch.packageImports,
        customFn.includes("BaseMessage"),
      );
      for (const line of msgImports) {
        if (!imports.includes(line)) {
          imports.push(line);
        }
      }

      content = `${imports.length > 0 ? imports.join("\n") + "\n\n" : ""}/**
 * Reducer for "${ch.key}" state variable
 */
export const ${reducerName} = ${customFn};
`;
    } else if (isCustomType && customTypeMatch) {
      // 3. Custom type schema reducer
      const updateType = `${customTypeMatch}Update`;
      content = `import type { ${customTypeMatch}, ${updateType} } from "../state";

/**
 * Reducer for "${ch.key}" state variable (${customTypeMatch})
 */
export function ${reducerName}(
  prev: ${customTypeMatch},
  next: ${updateType},
): ${customTypeMatch} {
  const initial = { ...prev };
  if (typeof next === "object" && next !== null) {
    const payload =
      "payload" in next && typeof next.payload === "object" && next.payload !== null
        ? ("value" in next.payload && typeof next.payload.value === "object" && next.payload.value !== null ? next.payload.value : next.payload)
        : ("value" in next && typeof next.value === "object" && next.value !== null ? next.value : next);
    return { ...initial, ...payload };
  }
  return initial;
}
`;
    } else if (ch.type === "string") {
      // 4. String channel
      if (ch.reducer === "append") {
        content = `/**
 * Reducer for "${ch.key}" state variable (appends incoming string)
 */
export function ${reducerName}(prev: string = "", next: string): string {
  return (prev || "") + (next || "");
}
`;
      } else {
        content = `/**
 * Reducer for "${ch.key}" state variable
 */
export function ${reducerName}(_prev: string = "", next: string): string {
  return next;
}
`;
      }
    } else if (ch.type === "number") {
      // 5. Number channel
      if (ch.reducer === "append") {
        content = `/**
 * Reducer for "${ch.key}" state variable (sums numbers)
 */
export function ${reducerName}(prev: number = 0, next: number): number {
  return (prev || 0) + (next || 0);
}
`;
      } else {
        content = `/**
 * Reducer for "${ch.key}" state variable
 */
export function ${reducerName}(_prev: number = 0, next: number): number {
  return next;
}
`;
      }
    } else if (ch.type === "boolean") {
      // 6. Boolean channel
      content = `/**
 * Reducer for "${ch.key}" state variable
 */
export function ${reducerName}(_prev: boolean = false, next: boolean): boolean {
  return next;
}
`;
    } else if (ch.type === "array") {
      // 7. Array channel
      if (ch.reducer === "concat_array" || ch.reducer === "append") {
        content = `/**
 * Reducer for "${ch.key}" state variable (concatenates arrays)
 */
export function ${reducerName}(prev: string[] = [], next: string[]): string[] {
  const current = Array.isArray(prev) ? prev : [];
  return current.concat(Array.isArray(next) ? next : (next != null ? [next] : []));
}
`;
      } else {
        content = `/**
 * Reducer for "${ch.key}" state variable
 */
export function ${reducerName}(_prev: string[] = [], next: string[]): string[] {
  return next;
}
`;
      }
    } else if (ch.type === "object" || ch.type === "json") {
      // 8. Object channel
      if (ch.reducer === "merge_object") {
        content = `/**
 * Reducer for "${ch.key}" state variable (shallow merge)
 */
export function ${reducerName}(
  prev: Record<string, string> = {},
  next: Record<string, string>,
): Record<string, string> {
  return { ...(prev || {}), ...(next || {}) };
}
`;
      } else {
        content = `/**
 * Reducer for "${ch.key}" state variable
 */
export function ${reducerName}(
  _prev: Record<string, string> = {},
  next: Record<string, string>,
): Record<string, string> {
  return next;
}
`;
      }
    } else {
      content = `/**
 * Reducer for "${ch.key}" state variable
 */
export function ${reducerName}<T>(_prev: T, next: T): T {
  return next;
}
`;
    }

    files.push({
      filename: `src/reducers/${reducerName}.ts`,
      language: "typescript",
      content,
    });
  }

  // Generate index.ts in src/reducers/
  if (exportNames.length > 0) {
    const uniqueExports = Array.from(new Set(exportNames));
    const indexContent = uniqueExports
      .map((name) => `export * from "./${name}";`)
      .join("\n") + "\n";
    files.push({
      filename: "src/reducers/index.ts",
      language: "typescript",
      content: indexContent,
    });
  }

  return files;
}
