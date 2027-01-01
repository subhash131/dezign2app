import { SystemMessage, HumanMessage } from "@langchain/core/messages";
import {
  createChatModel,
  resolveLlmConfig,
  type LlmRuntimeOverride,
} from "./llmFactory";
import { recordLangChainInvokeUsage, type UsageTrackingContext } from "./usageTracker";
import type { AiUsageFeature } from "@workspace/backend/ai/usageUtils";

async function invokeLlmWithUsage(params: {
  systemPrompt: SystemMessage;
  humanPrompt: HumanMessage;
  feature: AiUsageFeature;
  operation: string;
  trackingCtx: UsageTrackingContext;
  llmOverride?: LlmRuntimeOverride;
}): Promise<string | null> {
  const config = resolveLlmConfig(process.env, params.llmOverride);
  const hasCustomOverride = Boolean(
    params.llmOverride &&
      (params.llmOverride.model ||
        params.llmOverride.baseURL ||
        (params.llmOverride.provider && params.llmOverride.provider !== "platform")),
  );
  const extraFallbacks = hasCustomOverride
    ? []
    : (process.env.LLM_FALLBACK_MODELS || "")
        .split(",")
        .map((m) => m.trim())
        .filter(Boolean);

  const modelsToTry = [config.model, ...extraFallbacks].filter(
    (m, idx, arr) => arr.indexOf(m) === idx,
  );

  for (const apiKey of config.apiKeys) {
    for (const model of modelsToTry) {
      const startedAt = Date.now();
      try {
        const llm = createChatModel({
          apiKey,
          model,
          temperature: 0.1,
          streaming: false,
          llmOverride: params.llmOverride,
        });
        const response = await llm.invoke([params.systemPrompt, params.humanPrompt]);

        await recordLangChainInvokeUsage({
          ctx: params.trackingCtx,
          feature: params.feature,
          operation: params.operation,
          defaultModel: model,
          defaultProvider: config.provider,
          output: response,
          latencyMs: Date.now() - startedAt,
          status: "success",
        });

        const content = response.content.toString();
        const cleaned = content
          .replace(/^```(typescript|ts)?/gi, "")
          .replace(/```$/g, "")
          .trim();

        if (cleaned) {
          return cleaned;
        }
      } catch (err) {
        await recordLangChainInvokeUsage({
          ctx: params.trackingCtx,
          feature: params.feature,
          operation: params.operation,
          defaultModel: model,
          defaultProvider: config.provider,
          latencyMs: Date.now() - startedAt,
          status: "error",
          error: err,
        });
        console.warn(
          `System design engine LLM attempt failed for model ${model} (${config.provider}):`,
          err,
        );
      }
    }
  }

  return null;
}

export interface GenerateCodeParams {
  prompt?: string;
  crudConfig?: Array<{
    tableNodeId?: string;
    tableName?: string;
    operations?: string[];
  }>;
  availableTableNodes?: Array<{ id: string; label: string }>;
  publishedEvents?: Array<{ name?: string; topic?: string }>;
  endpointMethod?: string;
  endpointPath?: string;
  serviceName?: string;
  requestBody?: {
    fields?: Array<{ name: string; type?: string; required?: boolean }>;
    rawJson?: string;
  };
  convexUrl?: string;
  token?: string;
  projectId?: string;
  nodeId?: string;
  llmOverride?: LlmRuntimeOverride;
}

export async function generateBusinessLogicCode(params: GenerateCodeParams): Promise<string> {

  const method = (params.endpointMethod || "POST").toUpperCase();
  const path = params.endpointPath || "/";
  const promptText = params.prompt || "";
  const crudList = params.crudConfig || [];
  const publishedEvents = params.publishedEvents || [];
  const tableNodes = params.availableTableNodes || [];

  const tableNames = crudList.map((c) => {
    const tableObj = tableNodes.find((t) => t.id === c.tableNodeId);
    return tableObj?.label || c.tableName || c.tableNodeId || "Table";
  });

  const eventNames = publishedEvents.map((e) => e.name || e.topic || "EVENT");

  let requestBodySchemaStr = "None specified";
  if (params.requestBody) {
    if (Array.isArray(params.requestBody.fields) && params.requestBody.fields.length > 0) {
      const fDefs = params.requestBody.fields
        .filter((f) => f && f.name)
        .map((f) => `${f.name}${f.required === false ? "?" : ""}: ${f.type || "string"}`);
      if (fDefs.length > 0) {
        requestBodySchemaStr = `{ ${fDefs.join(", ")} }`;
      }
    } else if (typeof params.requestBody.rawJson === "string" && params.requestBody.rawJson.trim()) {
      requestBodySchemaStr = params.requestBody.rawJson.trim();
    }
  }

  const systemPrompt = new SystemMessage(
    `You are an expert full-stack TypeScript engineer writing Express.js route handler code for high-performance microservices.

Your objective is to generate ONLY the inner body lines of an Express async handler for ${method} ${path}.

Context & Requirements:
1. Endpoint Method: ${method}
2. Endpoint Path: ${path}
3. Natural Language Business Specification / Directives:
${promptText ? promptText : "(No specific custom directives supplied; implement standard REST logic)"}

4. Configured Request Body Schema:
${requestBodySchemaStr}

5. Database Tables & Operations Available (@workspace/db helpers):
${tableNames.length > 0 ? tableNames.map((t, idx) => `- Table "${t}": operations [${crudList[idx]?.operations?.join(", ") || "read"}]`).join("\n") : "None"}
- DB helper functions are available as:
  - create<Table>(body)
  - find<Table>ById(req.params.id) / findAll<Table>()
  - update<Table>(req.params.id, body)
  - delete<Table>ById(req.params.id)

6. Kafka Events to Publish (@workspace/kafka/publishers):
${eventNames.length > 0 ? eventNames.map((e) => `- Topic: ${e}`).join("\n") : "None"}
- Publish function call format:
  await publishKafkaEvent(KAFKA_TOPICS.<TOPIC_KEY>, { action: "${method.toLowerCase()}", path: "${path}", payload: body });

Strict Rules for Output:
- Output ONLY valid TypeScript code lines that can be directly pasted into an Express handler.
- Do NOT include outer function definitions, imports, or markdown code blocks (\`\`\`ts or \`\`\`).
- Note: \`body\` (validated request payload) is ALREADY defined in handler scope before this block. Do NOT write \`if (!req.body)\` or redefine \`const body = ...\`.
- Check required business logic properties directly on \`body\` (e.g. \`if (!body.name) { return res.status(400).json({ error: "Name is required" }); }\`).
- Pass \`body\` to DB operations (e.g. \`const createdProduct = await createProducts(body);\`).
- Pass \`body\` to Kafka event publishing.
- Return an HTTP response with res.status(statusCode).json({ ... }).
- Use clean, modern TypeScript syntax. Do not output prose or comments explaining the rules.`,
  );

  const humanPrompt = new HumanMessage(
    `Generate the business logic code snippet for ${method} ${path}.`,
  );

  const generated = await invokeLlmWithUsage({
    systemPrompt,
    humanPrompt,
    feature: "code_generator",
    operation: "generate_endpoint_code",
    trackingCtx: {
      convexUrl: params.convexUrl,
      token: params.token,
      projectId: params.projectId,
      nodeId: params.nodeId,
    },
    llmOverride: params.llmOverride,
  });

  if (generated) {
    return generated;
  }

  // Fallback string if all AI calls fail
  return `// Default fallback logic for ${method} ${path}\nreturn res.status(200).json({ success: true, message: "Successfully executed ${method} ${path}" });`;
}

export interface GenerateDbOperationParams {
  prompt?: string;
  contextType?: string;
  dbType?: string;
  tableName?: string;
  tableSchema?: {
    name: string;
    columns?: Array<{
      name: string;
      type?: string;
      isPrimaryKey?: boolean;
      isPrimary?: boolean;
      primaryKey?: boolean;
      isForeignKey?: boolean;
      references?: { table: string; column?: string };
      isNotNull?: boolean;
      isUnique?: boolean;
      defaultValue?: string;
    }>;
    indexes?: Array<{ name: string; columns: string; isUnique?: boolean }>;
  };
  allTableSchemas?: Array<{
    id?: string;
    name: string;
    columns?: Array<{ name: string; type?: string }>;
    indexes?: Array<{ name: string; columns: string; isUnique?: boolean }>;
  }>;
  convexUrl?: string;
  token?: string;
  projectId?: string;
  nodeId?: string;
  llmOverride?: LlmRuntimeOverride;
  operation?: {
    id?: string;
    name?: string;
    kind?: string;
    description?: string;
    signature?: string;
    params?: Array<{ name: string; type?: string; defaultValue?: string }>;
    returnType?: string;
    pagination?: {
      enabled?: boolean;
      defaultLimit?: number;
      maxLimit?: number;
      mode?: "offset" | "cursor";
    };
  };
}

export async function generateDbOperationCode(params: GenerateDbOperationParams): Promise<string> {

  const dbType = (params.dbType || "sqlite").toLowerCase();
  const rawTableName = params.tableName || params.tableSchema?.name || "table";
  const tableName = rawTableName.toLowerCase().replace(/[^a-z0-9_]/g, "_");
  const Pascal = tableName.charAt(0).toUpperCase() + tableName.slice(1);
  const promptText = params.prompt || "";
  const op = params.operation;
  const opName = op?.name || `query${Pascal}`;
  const opKind = op?.kind || "custom";
  const opParams = op?.params || [];
  const returnType = op?.returnType || `${Pascal}`;

  const columns = params.tableSchema?.columns || [];
  const formattedColumns =
    columns.length > 0
      ? columns
          .map((c) => {
            const tags: string[] = [];
            if (c.isPrimaryKey || c.isPrimary || c.primaryKey) tags.push("PRIMARY KEY");
            if (c.isForeignKey) tags.push(c.references ? `FOREIGN KEY -> ${c.references.table}.${c.references.column || "id"}` : "FOREIGN KEY");
            if (c.isNotNull) tags.push("NOT NULL");
            if (c.isUnique) tags.push("UNIQUE");
            if (c.defaultValue) tags.push(`DEFAULT ${c.defaultValue}`);
            const tagStr = tags.length > 0 ? ` (${tags.join(", ")})` : "";
            return `  - "${c.name}": ${c.type || "string"}${tagStr}`;
          })
          .join("\n")
      : "  - (No explicit columns defined)";

  const indexes = params.tableSchema?.indexes || [];
  const formattedIndexes =
    indexes.length > 0
      ? indexes.map((idx) => `  - ${idx.name}: (${idx.columns})${idx.isUnique ? " UNIQUE" : ""}`).join("\n")
      : "  None";

  const otherTables = (params.allTableSchemas || [])
    .filter((t) => t.name.toLowerCase() !== tableName)
    .map((t) => {
      const colNames = (t.columns || []).map((c) => `${c.name} (${c.type})`).join(", ");
      return `  - Table "${t.name}": [${colNames}]`;
    })
    .join("\n");

  const formattedParams =
    opParams.length > 0
      ? opParams.map((p) => `${p.name}: ${p.type || "string"}${p.defaultValue ? ` = ${p.defaultValue}` : ""}`).join(", ")
      : "None";

  const isPredicate =
    opName.startsWith("is") ||
    opName.startsWith("has") ||
    opName.startsWith("can") ||
    opName.startsWith("check") ||
    opName.startsWith("should");

  const promptIndicatesBoolean =
    /\b(return\s+(true|false|boolean)|check\s+if|active\s+then\s+true|is\s+active)\b/i.test(promptText);

  const effectiveReturnType =
    (isPredicate || promptIndicatesBoolean) &&
    (returnType.includes("[]") || returnType === `${Pascal}` || returnType === `${Pascal}Row` || returnType === "any")
      ? "boolean"
      : returnType;

  const systemPrompt = new SystemMessage(
    `You are an expert full-stack TypeScript and database engineer writing high-performance, injection-safe database query helper functions for a modular database package (@workspace/db).

Your objective is to generate ONLY the standalone TypeScript exported function implementation for database operation "${opName}" on table "${tableName}" using ${dbType.toUpperCase()}.

=== TARGET DATABASE & SCHEMA ===
- Database Engine: ${dbType.toUpperCase()}
- Table Name: "${tableName}"
- Table Columns (Type Schema):
${formattedColumns}
- Table Indexes:
${formattedIndexes}

=== OTHER ACCESSIBLE TABLES IN DATABASE (for relations / joins) ===
${otherTables || "  None"}

=== FUNCTION SPECIFICATION ===
- Function Name: ${opName}
- Operation Kind: ${opKind}
- Function Description: ${op?.description || "Database operation"}
- Input Parameters: ${formattedParams}
- Expected Return Type: ${effectiveReturnType}
${op?.pagination?.enabled ? `- Pagination: ${op.pagination.mode || "offset"} mode (defaultLimit: ${op.pagination.defaultLimit || 20}, maxLimit: ${op.pagination.maxLimit || 100})` : ""}

=== NATURAL LANGUAGE USER DIRECTIVES / SPECIFICATION ===
${promptText || `Implement standard ${opKind} query for table ${tableName}`}

=== STRICT IMPLEMENTATION RULES ===
1. OUTPUT FORMAT:
   - Output ONLY the standalone exported TypeScript function:
     * SQLite: \`export function ${opName}(...): ... { ... }\` (or async if returning Promise)
     * PostgreSQL / MySQL / Redis: \`export async function ${opName}(...): Promise<...> { ... }\`
   - Do NOT wrap in markdown code fences (\`\`\`typescript or \`\`\`).
   - Do NOT include import statements or conversational prose.

2. ABSOLUTELY NO HTTP OR EXPRESS CODE (CRITICAL):
   - NEVER use 'req', 'res', 'res.status', 'res.json', 'req.body', 'req.params', or HTTP status codes!
   - This is an INTERNAL DATABASE ACCESS HELPER FUNCTION, NOT an HTTP / REST endpoint.

3. ABSOLUTELY NO EVENT STREAMING OR KAFKA (CRITICAL):
   - NEVER call 'publishKafkaEvent', 'KAFKA_TOPICS', or emit events inside this database helper.

4. ABSOLUTELY NO IN-MEMORY TABLE SCANS (CRITICAL):
   - NEVER call 'findAll...()' and then run '.filter()' or '.some()' or '.find()' in JavaScript!
   - ALWAYS write an actual database query with WHERE clauses!

5. PREDICATE & BOOLEAN RETURN INFERENCE (CRITICAL):
   - If the function name starts with "is", "has", "can", "should", "check", OR if user prompt specifies returning true/false (e.g. "if active then return true"):
     * The return type MUST BE 'boolean' (or 'Promise<boolean>').
     * NEVER return an array of rows or call '.all()' for existence/predicate checks!
     * Use 'SELECT 1 FROM ${tableName} WHERE ... LIMIT 1' and return Boolean(row) or (res.rowCount ?? 0) > 0.
     * SQLite: \`const row = db.prepare("SELECT 1 FROM ${tableName} WHERE ... LIMIT 1").get(...); return Boolean(row);\`.
     * PostgreSQL: \`const res = await query('SELECT 1 FROM "${tableName}" WHERE ... LIMIT 1', [...]); return (res.rowCount ?? 0) > 0;\`.

6. SQL INJECTION PREVENTION & PARAMETERIZATION:
   - SQLite: Use parameterized statements with '?' placeholders (e.g. \`db.prepare("SELECT 1 FROM ${tableName} WHERE ... LIMIT 1").get(...)\`). NEVER interpolate variables directly into SQL strings.
   - PostgreSQL: Use parameterized queries with '$1, $2' (e.g. \`await query('SELECT 1 FROM "${tableName}" WHERE "col" = $1 LIMIT 1', [val])\`).
   - MySQL: Use parameterized queries with '?' (e.g. \`await pool.execute("SELECT 1 FROM \\\`${tableName}\\\` WHERE \\\`col\\\` = ? LIMIT 1", [val])\`).
   - Redis: Use redis client commands (\`await redis.get(...)\`, \`await redis.set(...)\`, etc.).

7. STRICT COLUMN & SCHEMA ADHERENCE:
   - Use ONLY column names that are explicitly defined in the Table Columns schema above.
   - If the table column is 'user_id', use 'user_id' in SQL. If it is 'userId', use 'userId'.
   - NEVER invent or hallucinate non-existent column names.

8. EXACT ENGINE CODE PATTERNS:
   - For SQLite: \`db.prepare(...).get(...)\` or \`db.prepare(...).all(...)\`.
   - For PostgreSQL: \`await query('...', [...])\`.
   - For Redis: \`const redis = await getRedisClient(); await redis.get(...)\`.`
  );

  const humanPrompt = new HumanMessage(
    `Generate the standalone TypeScript database query function "${opName}" for table "${tableName}" (${dbType.toUpperCase()}) based on:
- Function Name: ${opName}
- Parameters: ${formattedParams}
- Expected Return Type: ${effectiveReturnType}
- Directives: ${promptText || `Implement query for ${tableName}`}`
  );

  const generated = await invokeLlmWithUsage({
    systemPrompt,
    humanPrompt,
    feature: "db_code_generator",
    operation: "generate_db_operation_code",
    trackingCtx: {
      convexUrl: params.convexUrl,
      token: params.token,
      projectId: params.projectId,
      nodeId: params.nodeId,
    },
    llmOverride: params.llmOverride,
  });

  if (generated) {
    return generated;
  }

  // Fallback deterministic function signature
  const isBoolean = opName.startsWith("is") || opName.startsWith("has") || returnType.toLowerCase().includes("boolean");
  if (dbType === "postgres" || dbType === "mysql") {
    return `export async function ${opName}(${formattedParams}): Promise<${returnType}> {\n  ${isBoolean ? 'const res = await query(\'SELECT 1 FROM "' + tableName + '" LIMIT 1\');\n  return (res.rowCount ?? 0) > 0;' : 'const res = await query<any>(\'SELECT * FROM "' + tableName + '" LIMIT 1\');\n  return res.rows[0] || null;'}\n}`;
  }
  return `export function ${opName}(${formattedParams}): ${returnType} {\n  ${isBoolean ? 'const row = db.prepare("SELECT 1 FROM ' + tableName + ' LIMIT 1").get();\n  return Boolean(row);' : 'return db.prepare("SELECT * FROM ' + tableName + ' LIMIT 1").get() as unknown as ' + returnType + ';'}\n}`;
}

export interface GenerateTransformerCodeParams {
  prompt?: string;
  functionName?: string;
  isAsync?: boolean;
  inputTypeName?: string;
  outputTypeName?: string;
  inputSchema?: Array<{ name: string; type?: string; required?: boolean; description?: string }>;
  returnSchema?: Array<{ name: string; type?: string; required?: boolean; description?: string }>;
  packageImports?: Array<{
    packageName: string;
    namedImports?: string[];
    defaultImport?: string;
    namespaceImport?: string;
    isTypeOnly?: boolean;
  }>;
  importedTransformers?: Array<{
    name: string;
    isAsync?: boolean;
    inputSignature?: string;
    outputSignature?: string;
    exampleCall?: string;
  }>;
  convexUrl?: string;
  token?: string;
  projectId?: string;
  nodeId?: string;
  llmOverride?: LlmRuntimeOverride;
}

export async function generateTransformerCode(
  params: GenerateTransformerCodeParams,
): Promise<string> {
  const fnName = params.functionName || "transformData";
  const inputFields = (params.inputSchema || []).filter((f) => f?.name);
  const returnFields = (params.returnSchema || []).filter((f) => f?.name);
  const pkgLines = (params.packageImports || [])
    .filter((p) => p?.packageName && !p.isTypeOnly)
    .map((p) => {
      const syms = [
        p.defaultImport,
        p.namespaceImport,
        ...(p.namedImports || []),
      ].filter(Boolean);
      return `- "${p.packageName}": [${syms.join(", ") || "imported"}]`;
    });
  const trLines = (params.importedTransformers || []).map(
    (t) =>
      `- ${t.isAsync ? "async " : ""}${t.name}(${t.inputSignature || ""}): ${t.outputSignature || "Record<string, unknown>"}`,
  );

  const systemPrompt = new SystemMessage(
    `You are an expert TypeScript engineer writing the inner body of a pure data transformation function "${fnName}".

Function Signature (already wrapped around your output):
export ${params.isAsync ? "async " : ""}function ${fnName}(${
      inputFields.length > 0
        ? `{ ${inputFields.map((f) => f.name).join(", ")} }: ${params.inputTypeName || "Input"}`
        : ""
    }): ${params.isAsync ? `Promise<${params.outputTypeName || "Output"}>` : params.outputTypeName || "Output"} {
  // <-- YOUR CODE GOES HERE -->
}

Input Parameters (already destructured in scope):
${inputFields.length > 0 ? inputFields.map((f) => `- ${f.name}${f.required === false ? "?" : ""}: ${f.type || "string"}${f.description ? ` (${f.description})` : ""}`).join("\n") : "- None"}

Expected Return Object Fields:
${returnFields.length > 0 ? returnFields.map((f) => `- ${f.name}${f.required === false ? "?" : ""}: ${f.type || "string"}${f.description ? ` (${f.description})` : ""}`).join("\n") : "- Return an object with meaningful typed keys matching the specification"}

Available Package Imports (already imported at top of file):
${pkgLines.length > 0 ? pkgLines.join("\n") : "- None"}

Available Imported Transformers (already imported at top of file):
${trLines.length > 0 ? trLines.join("\n") : "- None"}

Natural Language Specification:
${params.prompt?.trim() || "Transform the input fields cleanly into the expected return object."}

Strict Rules:
- Output ONLY the inner function body statements.
- Do NOT include \`export function\`, \`import\` statements, outer \`{\` / \`}\` braces, or markdown code fences.
- Do NOT invent undeclared variables; use only the destructured input fields, imported symbols, and standard TypeScript/JS APIs.
- Always end with a \`return { ... };\` statement matching the expected return shape.`,
  );

  const humanPrompt = new HumanMessage(
    `Generate the TypeScript inner function body for transformer "${fnName}".`,
  );

  const generated = await invokeLlmWithUsage({
    systemPrompt,
    humanPrompt,
    feature: "code_generator",
    operation: "generate_transformer_code",
    trackingCtx: {
      convexUrl: params.convexUrl,
      token: params.token,
      projectId: params.projectId,
      nodeId: params.nodeId,
    },
    llmOverride: params.llmOverride,
  });

  if (generated) {
    return generated;
  }

  const firstField = inputFields[0]?.name;
  if (returnFields.length > 0) {
    const entries = returnFields.map((f) =>
      inputFields.some((inf) => inf.name === f.name)
        ? `  ${f.name},`
        : `  ${f.name}: ${firstField || `"transformed"`},`,
    );
    return `return {\n${entries.join("\n")}\n};`;
  }
  return firstField
    ? `return {\n  result: ${firstField},\n};`
    : `return {\n  result: "transformed",\n};`;
}

export interface GenerateAuthHookCodeParams {
  prompt?: string;
  authHook?: {
    hookType: "endpoint" | "db";
    event?: string;
    model?: string;
    operation?: string;
    phase: "before" | "after";
    modelColumns?: Array<{ name: string; type?: string }>;
  };
  convexUrl?: string;
  token?: string;
  projectId?: string;
  nodeId?: string;
  llmOverride?: LlmRuntimeOverride;
}

export async function generateAuthHookCode(
  params: GenerateAuthHookCodeParams,
): Promise<string> {
  const hook = params.authHook;
  const hookType = hook?.hookType || "endpoint";
  const phase = hook?.phase || "after";

  const systemPrompt =
    hookType === "endpoint"
      ? new SystemMessage(
          `You are an expert TypeScript engineer writing Better Auth v1.6 endpoint middleware logic inside \`createAuthMiddleware(async (ctx) => { ... })\`.

Target Endpoint Path: ${hook?.event || "/sign-up"}
Hook Phase: hooks.${phase}
Natural Language Requirement:
${params.prompt?.trim() || `Implement ${phase} middleware logic for ${hook?.event || "/sign-up"}`}

Context Available in Scope:
- \`ctx.path\`: current auth endpoint path
- \`ctx.body\`: parsed request JSON body (in \`before\` hooks)
- \`ctx.headers\`, \`ctx.request\`
- \`ctx.context.newSession\`: newly created \`{ user, session }\` (in \`after\` hooks)
- \`ctx.context.returned\`: response payload (in \`after\` hooks)
- \`ctx.context.runInBackground(async () => { ... })\`: non-blocking async work
- \`APIError\` from "better-auth/api" (e.g. \`throw new APIError("BAD_REQUEST", { message: "..." })\`)

Strict Rules:
- Output ONLY the inner TypeScript statements to execute inside the \`if (ctx.path === "${hook?.event || "/sign-up"}") { ... }\` branch (do NOT wrap in \`createAuthMiddleware\` or another \`if (ctx.path === ...)\` unless needed, and do NOT include imports or markdown code fences).
- Keep code concise, type-safe, and production-ready.`,
        )
      : new SystemMessage(
          `You are an expert TypeScript engineer writing a Better Auth v1.6 \`databaseHooks\` handler for \`databaseHooks.${hook?.model || "user"}.${hook?.operation || "create"}.${phase}\`.

Target Model: ${hook?.model || "user"}
Operation: ${hook?.operation || "create"}
Phase: ${phase}
Model Columns:
${hook?.modelColumns && hook.modelColumns.length > 0 ? hook.modelColumns.map((c) => `- ${c.name}: ${c.type || "string"}`).join("\n") : "- standard Better Auth model fields (id, email, name, etc.)"}

Natural Language Requirement:
${params.prompt?.trim() || `Implement ${phase} ${hook?.operation || "create"} hook for ${hook?.model || "user"}`}

Strict Rules:
- Output ONLY a single TypeScript arrow function:
  \`async (${hook?.model || "user"}, ctx) => {\n  ...\n}\`
- In \`before\` hooks: mutate/validate and return \`{ data: { ...${hook?.model || "user"}, ... } }\` (or return \`false\` to abort).
- In \`after\` hooks: perform side effects using \`${hook?.model || "user"}\` and \`ctx\`.
- Do NOT include \`import\` statements, property keys (\`${phase}:\`), or markdown code fences.`,
        );

  const humanPrompt = new HumanMessage(
    hookType === "endpoint"
      ? `Generate the Better Auth endpoint ${phase} hook body for ${hook?.event || "/sign-up"}.`
      : `Generate the Better Auth database hook arrow function for ${hook?.model || "user"}.${hook?.operation || "create"}.${phase}.`,
  );

  const generated = await invokeLlmWithUsage({
    systemPrompt,
    humanPrompt,
    feature: "code_generator",
    operation: "generate_auth_hook_code",
    trackingCtx: {
      convexUrl: params.convexUrl,
      token: params.token,
      projectId: params.projectId,
      nodeId: params.nodeId,
    },
    llmOverride: params.llmOverride,
  });

  if (generated) {
    return generated;
  }

  if (hookType === "endpoint") {
    return phase === "before"
      ? `if (!ctx.body) {\n  throw new APIError("BAD_REQUEST", { message: "Invalid payload" });\n}`
      : `const newSession = ctx.context.newSession;\nif (newSession) {\n  ctx.context.runInBackground(async () => {\n    // Execute background side-effects\n  });\n}`;
  }
  const model = hook?.model || "user";
  return phase === "before"
    ? `async (${model}, ctx) => {\n  return { data: { ...${model} } };\n}`
    : `async (${model}, ctx) => {\n  // Perform post-${hook?.operation || "create"} side effects\n}`;
}

export interface GenerateMiddlewareCodeParams {
  prompt?: string;
  middlewareName?: string;
  convexUrl?: string;
  token?: string;
  projectId?: string;
  nodeId?: string;
  llmOverride?: LlmRuntimeOverride;
}

export async function generateMiddlewareCode(
  params: GenerateMiddlewareCodeParams,
): Promise<string> {
  const systemPrompt = new SystemMessage(
    `You are an expert TypeScript engineer writing custom LangGraph agent middleware body code for "${params.middlewareName || "CustomMiddleware"}".

Available Variables in Scope:
- \`request\`: the incoming model/tool request object
- \`state\`: the current LangGraph agent state
- \`next\`: \`() => Promise<any>\` function to invoke the next step/model and get \`response\`

Natural Language Specification:
${params.prompt?.trim() || "Log the request, execute next(), and return the response."}

Strict Rules:
- Output ONLY the inner TypeScript body statements (no outer function wrapper, no imports, no markdown fences).
- Always call \`const response = await next();\` (unless intentionally short-circuiting) and return \`response\`.`,
  );

  const generated = await invokeLlmWithUsage({
    systemPrompt,
    humanPrompt: new HumanMessage(
      `Generate the custom middleware body for "${params.middlewareName || "CustomMiddleware"}".`,
    ),
    feature: "code_generator",
    operation: "generate_middleware_code",
    trackingCtx: {
      convexUrl: params.convexUrl,
      token: params.token,
      projectId: params.projectId,
      nodeId: params.nodeId,
    },
    llmOverride: params.llmOverride,
  });

  if (generated) {
    return generated;
  }

  return `const response = await next();\nreturn response;`;
}

export interface GenerateLangGraphHookCodeParams {
  prompt?: string;
  langGraphPhase?: "pre_invoke" | "post_invoke";
  endpointMethod?: string;
  endpointPath?: string;
  stateChannels?: Array<{ key: string; type?: string; reducer?: string }>;
  payloadMapping?: Record<string, string>;
  responseOutputMode?: string;
  responseFields?: string[];
  convexUrl?: string;
  token?: string;
  projectId?: string;
  nodeId?: string;
  llmOverride?: LlmRuntimeOverride;
}

export async function generateLangGraphHookCode(
  params: GenerateLangGraphHookCodeParams,
): Promise<string> {
  const phase = params.langGraphPhase || "pre_invoke";
  const channels = (params.stateChannels || [])
    .map((c) => `- ${c.key}: ${c.type || "string"}`)
    .join("\n");

  const systemPrompt = new SystemMessage(
    `You are an expert TypeScript engineer writing Express.js route handler ${
      phase === "post_invoke" ? "post-processing" : "pre-invoke"
    } logic around a LangGraph \`graph.invoke(state)\` call for ${params.endpointMethod || "POST"} ${params.endpointPath || "/"}.

Variables Available in Scope:
${
  phase === "post_invoke"
    ? "- `req`, `res`, `state`, `result` (the output returned by `await graph.invoke(state)`)"
    : "- `req`, `res`, `state` (the mapped LangGraph input state object before `await graph.invoke(state)`)"
}

LangGraph State Channels:
${channels || "- messages: BaseMessage[]"}

Natural Language Specification:
${params.prompt?.trim() || (phase === "post_invoke" ? "Format or filter the graph result before responding." : "Validate req.body and enrich state before invoking the graph.")}

Strict Rules:
- Output ONLY the inner TypeScript statements to paste inside the Express handler.
- Do NOT include outer function definitions, imports, or markdown code fences.
- Do NOT call \`graph.invoke(state)\` yourself; it runs right ${phase === "post_invoke" ? "before" : "after"} your snippet.`,
  );

  const generated = await invokeLlmWithUsage({
    systemPrompt,
    humanPrompt: new HumanMessage(
      `Generate the ${phase} TypeScript snippet for ${params.endpointMethod || "POST"} ${params.endpointPath || "/"}.`,
    ),
    feature: "code_generator",
    operation: `generate_langgraph_${phase}_code`,
    trackingCtx: {
      convexUrl: params.convexUrl,
      token: params.token,
      projectId: params.projectId,
      nodeId: params.nodeId,
    },
    llmOverride: params.llmOverride,
  });

  if (generated) {
    return generated;
  }

  return phase === "post_invoke"
    ? `if (!result) {\n  return res.status(500).json({ error: "Graph execution produced no result" });\n}`
    : `if (!state) {\n  return res.status(400).json({ error: "Invalid graph input state" });\n}`;
}
