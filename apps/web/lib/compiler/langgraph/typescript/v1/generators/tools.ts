import type { ToolNodeData } from "@workspace/canvas";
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

    let inputSchemaCode = "z.object({})";

    if (d.inputSchema) {
      try {
        const schema = JSON.parse(d.inputSchema);
        inputSchemaCode = jsonSchemaToZod(schema);
      } catch {
        inputSchemaCode = `z.object({})`;
      }
    }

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
      d.implementationMode !== "code" &&
      d.implementationMode !== "natural_language" &&
      Array.isArray(d.pipelineSteps) &&
      d.pipelineSteps.length > 0
    ) {
      const rendered = renderAgentPipelineSteps(
        d.pipelineSteps,
        undefined,
        ctx,
        null,
        { reqBodyRootVar: "input" },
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
        ? resolveLangGraphBinding(d.returnBinding, rendered.outputVarMap, {
            reqBodyRootVar: "input",
          })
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
