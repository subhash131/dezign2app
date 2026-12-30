import type { Parameter, ToolNodeData } from "@workspace/canvas";
import type { CompileContext, ToolMeta } from "../types";
import { jsonSchemaToZod, escapeStr, indent, toCamelCase } from "../utils";
import {
  renderAgentPipelineSteps,
  resolveLangGraphBinding,
} from "./agentPipelineSteps";

function wrapWithErrorHandling(
  body: string,
  errorHandling?: ToolNodeData["errorHandling"],
): string {
  if (!errorHandling?.enabled) return body;

  const retries = Math.max(0, Number(errorHandling.retryCount || 0));
  const customMsg = errorHandling.customErrorMessage?.trim();
  const catchBody = customMsg
    ? `throw new Error(${JSON.stringify(customMsg)});`
    : `throw err;`;

  if (retries > 0) {
    return [
      `    const maxAttempts = ${retries + 1};`,
      `    for (let attempt = 1; attempt <= maxAttempts; attempt++) {`,
      `      try {`,
      indent(body, 4),
      `      } catch (err) {`,
      `        if (attempt === maxAttempts) {`,
      `          ${customMsg ? `throw new Error(${JSON.stringify(customMsg)});` : `throw err;`}`,
      `        }`,
      `      }`,
      `    }`,
    ].join("\n");
  }

  return [
    `    try {`,
    indent(body, 2),
    `    } catch (err) {`,
    `      ${catchBody}`,
    `    }`,
  ].join("\n");
}

function buildCommandReturnLines(
  commandConfig: ToolNodeData["commandConfig"],
  toolResultExpr: string,
): string {
  const updates = commandConfig?.stateUpdates || [];
  if (updates.length === 0) {
    return `    return new Command({ update: {} });`;
  }

  const lines = [`    const toolResult = ${toolResultExpr};`, `    return new Command({`, `      update: {`];
  for (const upd of updates) {
    const key = upd.channelKey;
    if (!key) continue;
    if (upd.mode === "expression" && upd.value?.trim()) {
      lines.push(`        ${key}: ${upd.value.trim()},`);
    } else {
      lines.push(`        ${key}: toolResult,`);
    }
  }
  lines.push(`      },`);
  lines.push(`    });`);
  return lines.join("\n");
}

function parameterFieldsToZod(fields: Parameter[]): string {
  const validFields = fields.filter((f) => Boolean(f.name?.trim()));
  if (validFields.length === 0) return "z.object({})";

  const lines = validFields.map((f) => {
    const key = f.name.trim();
    let zodType: string;
    if (f.enumValues && f.enumValues.length > 0) {
      zodType = `z.enum([${f.enumValues.map((e) => `"${escapeStr(e)}"`).join(", ")}])`;
    } else {
      switch (f.type) {
        case "number":
        case "integer":
          zodType = "z.number()";
          break;
        case "boolean":
          zodType = "z.boolean()";
          break;
        case "array":
          zodType = "z.array(z.string())";
          break;
        case "object":
          zodType = "z.record(z.string())";
          break;
        default:
          zodType = "z.string()";
      }
    }
    if (f.isArray && f.type !== "array") {
      zodType = `z.array(${zodType})`;
    }
    if (f.required === false) {
      zodType += ".optional()";
    }
    if (f.description) {
      zodType += `.describe("${escapeStr(f.description)}")`;
    }
    return `  ${key}: ${zodType},`;
  });

  return `z.object({\n${lines.join("\n")}\n})`;
}

function inferInputFieldZodType(prop: string, rawBody: string): string {
  const escapedProp = prop.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp(`\\bNumber\\(\\s*input\\.${escapedProp}\\s*\\)`).test(rawBody)) {
    return "z.number()";
  }
  if (new RegExp(`\\bBoolean\\(\\s*input\\.${escapedProp}\\s*\\)`).test(rawBody)) {
    return "z.boolean()";
  }
  return "z.string()";
}

function buildToolInputSchemaCode(d: ToolNodeData, rawBody: string): string {
  let inputSchemaCode = "z.object({})";

  if (d.inputSchema) {
    try {
      const parsed =
        typeof d.inputSchema === "string"
          ? JSON.parse(d.inputSchema)
          : d.inputSchema;
      if (Array.isArray(parsed)) {
        inputSchemaCode = parameterFieldsToZod(parsed);
      } else if (parsed && typeof parsed === "object") {
        if ("fields" in parsed && Array.isArray(parsed.fields)) {
          inputSchemaCode = parameterFieldsToZod(parsed.fields);
        } else {
          inputSchemaCode = jsonSchemaToZod(parsed);
        }
      }
    } catch {
      inputSchemaCode = "z.object({})";
    }
  }

  if (
    inputSchemaCode === "z.object({})" &&
    Array.isArray(d.inputFields) &&
    d.inputFields.length > 0
  ) {
    inputSchemaCode = parameterFieldsToZod(d.inputFields);
  }

  if (inputSchemaCode === "z.object({})" && rawBody) {
    const inferredProps = new Set<string>();
    const inputPropRegex = /\binput\.([a-zA-Z_$][a-zA-Z0-9_$]*)\b/g;
    let match: RegExpExecArray | null;
    while ((match = inputPropRegex.exec(rawBody)) !== null) {
      if (match[1]) inferredProps.add(match[1]);
    }
    if (inferredProps.size > 0) {
      const fields = Array.from(inferredProps).map(
        (prop) => `  ${prop}: ${inferInputFieldZodType(prop, rawBody)},`,
      );
      inputSchemaCode = `z.object({\n${fields.join("\n")}\n})`;
    }
  }

  return inputSchemaCode;
}

function buildToolInputFieldMap(d: ToolNodeData): Map<string, string> {
  const map = new Map<string, string>();
  const registerKey = (rawKey?: string) => {
    const key = rawKey?.trim();
    if (!key) return;
    if (!map.has(key)) map.set(key, key);
    const camel = toCamelCase(key);
    if (camel && !map.has(camel)) map.set(camel, key);
  };

  if (d.inputSchema) {
    try {
      const parsed =
        typeof d.inputSchema === "string"
          ? JSON.parse(d.inputSchema)
          : d.inputSchema;
      if (Array.isArray(parsed)) {
        for (const f of parsed as Parameter[]) registerKey(f?.name);
      } else if (parsed && typeof parsed === "object") {
        if ("fields" in parsed && Array.isArray(parsed.fields)) {
          for (const f of parsed.fields as Parameter[]) registerKey(f?.name);
        } else if (
          "properties" in parsed &&
          parsed.properties &&
          typeof parsed.properties === "object"
        ) {
          for (const key of Object.keys(parsed.properties as Record<string, unknown>)) {
            registerKey(key);
          }
        }
      }
    } catch {
      // Ignore malformed JSON schema
    }
  }

  if (Array.isArray(d.inputFields)) {
    for (const f of d.inputFields) {
      registerKey(f?.name);
    }
  }

  return map;
}

export function buildToolsFile(
  ctx: CompileContext,
  toolMetaMap: Map<string, ToolMeta>,
): string {
  if (ctx.toolNodes.length === 0) return "// No tools defined";

  const importMap = new Map<string, Set<string>>();
  const addImport = (source: string, specifiers: string[]) => {
    if (!importMap.has(source)) importMap.set(source, new Set());
    const set = importMap.get(source)!;
    specifiers.forEach((s) => set.add(s));
  };

  addImport("@langchain/core/tools", ["tool"]);
  addImport("zod", ["z"]);

  const toolDefinitions: string[] = [];
  const seenVarNames = new Set<string>();
  const seenNodeIds = new Set<string>();

  for (const toolNode of ctx.toolNodes) {
    if (seenNodeIds.has(toolNode.id)) continue;
    seenNodeIds.add(toolNode.id);

    const d = toolNode.data;
    const meta = toolMetaMap.get(toolNode.id);
    const fnName = meta
      ? meta.varName
      : `tool_${toolNode.id.replace(/[^a-zA-Z0-9_]/g, "_")}`;

    if (seenVarNames.has(fnName)) continue;
    seenVarNames.add(fnName);

    let rawBody = "";

    if (d.source === "api_endpoint") {
      rawBody = `    const response = await fetch("${d.endpointUrl || "https://api.example.com"}", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!response.ok) throw new Error(\`API error: \${response.status}\`);
    return response.json();`;
    } else if (
      (d.source || "inline") === "inline" &&
      !d.headless &&
      Array.isArray(d.pipelineSteps) &&
      d.pipelineSteps.length > 0
    ) {
      const toolBindingOptions = {
        reqBodyRootVar: "input",
        preserveReqBodyFieldNames: true,
        reqBodyFieldMap: buildToolInputFieldMap(d),
        localTransformerImportPrefix: "./transformers",
      };

      const rendered = renderAgentPipelineSteps(
        d.pipelineSteps,
        undefined,
        ctx,
        null,
        toolBindingOptions,
      );

      for (const imp of rendered.imports) {
        addImport(imp.source, imp.specifiers);
      }

      const bodyLines: string[] = [];
      for (const line of rendered.bodyLines) {
        bodyLines.push(`  ${line}`);
      }

      const enabledSteps = d.pipelineSteps.filter((s) => s.enabled !== false);
      const lastStep = enabledSteps[enabledSteps.length - 1];
      const lastOutVar = lastStep
        ? rendered.outputVarMap.get(lastStep.id) ||
          lastStep.outputVariable?.trim() ||
          toCamelCase(lastStep.label || `${lastStep.type}_${enabledSteps.length}`)
        : undefined;

      const returnExpr = d.returnBinding
        ? resolveLangGraphBinding(
            d.returnBinding,
            rendered.outputVarMap,
            toolBindingOptions,
          )
        : lastOutVar || `{ success: true }`;

      if (d.returnType === "command") {
        addImport("@langchain/langgraph", ["Command"]);
        bodyLines.push(buildCommandReturnLines(d.commandConfig, returnExpr));
      } else {
        bodyLines.push(`    return ${returnExpr};`);
      }

      rawBody = bodyLines.join("\n");
    } else {
      const promptText = (d.prompt || "").trim();
      const codeBlock = (d.functionBody || "").trim();

      const bodyLines: string[] = [];
      if (promptText) {
        bodyLines.push(`    // --- Natural Language Instructions ---`);
        promptText.split("\n").forEach((line: string, idx: number) => {
          if (line.trim())
            bodyLines.push(`    // STEP ${idx + 1}: ${line.trim()}`);
        });
      }
      if (codeBlock) {
        bodyLines.push(indent(codeBlock, 4));
      } else if (!promptText) {
        bodyLines.push(`    return "Tool execution success";`);
      }
      rawBody = bodyLines.join("\n");
    }

    const inputSchemaCode = buildToolInputSchemaCode(d, rawBody);
    const finalBody = wrapWithErrorHandling(rawBody, d.errorHandling);

    toolDefinitions.push(`export const ${fnName} = tool(
  async (input) => {
${finalBody}
  },
  {
    name: "${d.name || fnName}",
    description: "${escapeStr(d.description)}",
    schema: ${inputSchemaCode},
  }
);`);
  }

  const importLines: string[] = [];
  for (const [source, specifiers] of importMap.entries()) {
    importLines.push(
      `import { ${Array.from(specifiers).join(", ")} } from "${source}";`,
    );
  }

  return `${importLines.join("\n")}\n\n${toolDefinitions.join("\n\n")}`;
}
