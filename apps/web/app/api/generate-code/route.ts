import { NextRequest, NextResponse } from "next/server";
import Groq from "groq-sdk";
import { log } from "@/lib/logger";
import { getAuthToken } from "@/lib/auth-server";
import { getServerSystemDesignEngineUrl } from "@/lib/ai/engineUrl";
import { recordGroqSdkUsage } from "@/lib/ai/usageTracker";
import type { AiUsageFeature } from "@workspace/backend/ai/usageUtils";
import {
  generateSyncedEndpointCode,
  generateSyncedDbOperationCode,
  generateSyncedAuthHookCode,
  generateSyncedMiddlewareCode,
  generateSyncedLangGraphHookCode,
  type GenerateEndpointCodeParams,
} from "@/app/(canvas)/project/[projectId]/_components/shared/business-logic-block/generator";
import { generateDefaultTransformerCode } from "@/lib/utils/transformerCodeGenerator";

export interface GenerateCodeRequestBody extends GenerateEndpointCodeParams {
  projectId?: string;
  nodeId?: string;
  endpoint?: {
    id: string;
    name?: string;
    type?: string;
    description?: string;
    path?: string;
  };
}

async function invokeDirectGroqCodeGen(params: {
  systemPrompt: string;
  userPrompt: string;
  feature: AiUsageFeature;
  operation: string;
  token?: string;
  projectId?: string;
  nodeId?: string;
  logPrefix: string;
}): Promise<string | null> {
  const apiKeyStr = process.env.GROQ_API_KEY;
  if (!apiKeyStr || apiKeyStr === "dummy_key") {
    console.warn("[GENERATE_CODE_API] GROQ_API_KEY is missing or set to dummy_key in environment.");
    return null;
  }

  const apiKeys = apiKeyStr
    .split(",")
    .map((k) => k.trim())
    .filter((k) => k.length > 0);

  if (apiKeys.length === 0) {
    console.warn("[GENERATE_CODE_API] GROQ_API_KEY provided no valid non-empty keys.");
    return null;
  }

  const model = process.env.GROQ_LLM_MODEL || "openai/gpt-oss-120b";
  const fallbackModels = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"];

  for (let keyIdx = 0; keyIdx < apiKeys.length; keyIdx++) {
    const apiKey = apiKeys[keyIdx];
    if (!apiKey) continue;
    const maskedKey = `${apiKey.slice(0, 4)}...${apiKey.slice(-4)}`;
    for (const m of [model, ...fallbackModels.filter((fm) => fm !== model)]) {
      const startedAt = Date.now();
      try {
        log(`[GENERATE_CODE_API] ${params.logPrefix} with key index ${keyIdx} (${maskedKey}) on model=${m}`);
        const groq = new Groq({ apiKey });
        const completion = await groq.chat.completions.create({
          messages: [
            { role: "system", content: params.systemPrompt },
            { role: "user", content: params.userPrompt },
          ],
          model: m,
          temperature: 0.1,
          max_tokens: 1500,
        });

        await recordGroqSdkUsage({
          ctx: {
            token: params.token,
            projectId: params.projectId,
            nodeId: params.nodeId,
          },
          feature: params.feature,
          operation: params.operation,
          defaultModel: m,
          payload: completion,
          latencyMs: Date.now() - startedAt,
          status: "success",
        });

        const content = completion.choices[0]?.message?.content;
        if (content) {
          const cleaned = content
            .replace(/^```(typescript|ts)?/gi, "")
            .replace(/```$/g, "")
            .trim();
          if (cleaned) {
            log(`[GENERATE_CODE_API] Successfully generated code via Groq model=${m} (length=${cleaned.length} chars)`);
            return cleaned;
          }
        }
      } catch (err) {
        await recordGroqSdkUsage({
          ctx: {
            token: params.token,
            projectId: params.projectId,
            nodeId: params.nodeId,
          },
          feature: params.feature,
          operation: params.operation,
          defaultModel: m,
          latencyMs: Date.now() - startedAt,
          status: "error",
          error: err,
        });
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[GENERATE_CODE_API] Groq attempt failed with key index ${keyIdx} (${maskedKey}) on model=${m}: ${message}`);
      }
    }
  }

  console.warn("[GENERATE_CODE_API] All Groq API key/model combinations exhausted without returning code.");
  return null;
}

async function generateCodeWithGroq(
  body: GenerateCodeRequestBody,
  token?: string,
): Promise<string | null> {

  const method = (body.endpointMethod || "POST").toUpperCase();
  const path = body.endpointPath || "/";
  const promptText = body.prompt || "";
  const crudList = body.crudConfig || [];
  const publishedEvents = body.publishedEvents || [];
  const tableNodes = body.availableTableNodes || [];

  log(`[GENERATE_CODE_API] Starting direct Groq generation. Target method=${method}, path=${path}`);

  const tableNames = crudList.map((c) => {
    const tableObj = tableNodes.find((t) => t.id === c.tableNodeId);
    return tableObj?.label || c.tableName || c.tableNodeId || "Table";
  });

  const eventNames = publishedEvents.map((e) => e.name || e.topic || "EVENT");

  let requestBodySchemaStr = "None specified";
  if (body.requestBody) {
    if (Array.isArray(body.requestBody.fields) && body.requestBody.fields.length > 0) {
      const fDefs = body.requestBody.fields
        .filter((f) => f && f.name)
        .map((f) => `${f.name}${f.required === false ? "?" : ""}: ${f.type || "string"}`);
      if (fDefs.length > 0) {
        requestBodySchemaStr = `{ ${fDefs.join(", ")} }`;
      }
    } else if (typeof body.requestBody.rawJson === "string" && body.requestBody.rawJson.trim()) {
      requestBodySchemaStr = body.requestBody.rawJson.trim();
    }
  }

  const systemPrompt = `You are an expert full-stack TypeScript engineer writing Express.js route handler code for high-performance microservices.

Your objective is to generate ONLY the inner body lines of an Express async handler for ${method} ${path}.

Context & Requirements:
1. Endpoint Method: ${method}
2. Endpoint Path: ${path}
3. Natural Language Business Specification / Directives:
${promptText ? promptText : "(No specific custom directives supplied; implement standard REST logic)"}

4. Configured Request Body Schema:
${requestBodySchemaStr}

5. Database Tables & Operations Available (@workspace/db helpers):
${tableNames.length > 0 ? tableNames.map((t: string, idx: number) => `- Table/Cache "${t}": operations [${crudList[idx]?.operations?.join(", ") || "read"}]`).join("\n") : "None"}
- DB helper functions are available as:
  - create<Table>(body)
  - find<Table>ById(req.params.id) / findAll<Table>()
  - update<Table>(req.params.id, body)
  - delete<Table>ById(req.params.id)
- Redis Cache helper functions (@workspace/redis helpers):
  - get<Cache>(id) / get<Cache>Field(id, field) (Check cache before DB if caching pattern is used)
  - set<Cache>(id, body) / set<Cache>Field(id, field, value)
  - invalidate<Cache>(id) / invalidateAll<Cache>()

6. Kafka Events to Publish (@workspace/kafka/publishers):
${eventNames.length > 0 ? eventNames.map((e: string) => `- Topic: ${e}`).join("\n") : "None"}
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
- Use clean, modern TypeScript syntax. Do not output prose or comments explaining the rules.`;

  return invokeDirectGroqCodeGen({
    systemPrompt,
    userPrompt: `Generate the business logic code snippet for ${method} ${path}.`,
    feature: "code_generator",
    operation: "generate_endpoint_code",
    token,
    projectId: body.projectId,
    nodeId: body.nodeId ?? body.endpoint?.id,
    logPrefix: "Invoking Groq SDK",
  });
}

async function generateDbOperationCodeWithGroq(
  body: GenerateCodeRequestBody,
  token?: string,
): Promise<string | null> {

  const dbType = (body.dbType || "sqlite").toLowerCase();
  const rawTableName = body.tableName || body.tableSchema?.name || "table";
  const tableName = rawTableName.toLowerCase().replace(/[^a-z0-9_]/g, "_");
  const Pascal = tableName.charAt(0).toUpperCase() + tableName.slice(1);
  const promptText = body.prompt || "";
  const op = body.operation;
  const opName = op?.name || `query${Pascal}`;
  const opKind = op?.kind || "custom";
  const opParams = op?.params || [];
  const returnType = op?.returnType || `${Pascal}Row`;

  const columns = body.tableSchema?.columns || [];
  const formattedColumns =
    columns.length > 0
      ? columns
          .map((c) => {
            const tags: string[] = [];
            if (c.isPrimaryKey || c.isPrimary || c.primaryKey) tags.push("PRIMARY KEY");
            if (c.isForeignKey) {
              tags.push(
                c.references
                  ? `FOREIGN KEY -> ${c.references.table}.${c.references.column || "id"}`
                  : "FOREIGN KEY",
              );
            }
            if (c.isNotNull) tags.push("NOT NULL");
            if (c.isUnique) tags.push("UNIQUE");
            if (c.defaultValue) tags.push(`DEFAULT ${c.defaultValue}`);
            const tagStr = tags.length > 0 ? ` (${tags.join(", ")})` : "";
            return `  - "${c.name}": ${c.type || "string"}${tagStr}`;
          })
          .join("\n")
      : "  - (No explicit columns defined)";

  const indexes = body.tableSchema?.indexes || [];
  const formattedIndexes =
    indexes.length > 0
      ? indexes
          .map(
            (idx) =>
              `  - ${idx.name}: (${idx.columns})${idx.isUnique ? " UNIQUE" : ""}`,
          )
          .join("\n")
      : "  None";

  const otherTables = (body.allTableSchemas || [])
    .filter((t) => t.name.toLowerCase() !== tableName)
    .map((t) => {
      const colNames = (t.columns || [])
        .map((c) => `${c.name} (${c.type})`)
        .join(", ");
      return `  - Table "${t.name}": [${colNames}]`;
    })
    .join("\n");

  const formattedParams =
    opParams.length > 0
      ? opParams
          .map(
            (p) =>
              `${p.name}: ${p.type || "string"}${p.defaultValue ? ` = ${p.defaultValue}` : ""}`,
          )
          .join(", ")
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
    (returnType.includes("[]") || returnType === `${Pascal}Row` || returnType === "any")
      ? "boolean"
      : returnType;

  const systemPrompt = `You are an expert full-stack TypeScript and database engineer writing high-performance, injection-safe database query helper functions for a modular database package (@workspace/db).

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
   - If checking status = 'active', make sure 'status' column exists in schema.
   - NEVER invent or hallucinate non-existent column names.

8. EXACT ENGINE CODE PATTERNS:
   - For SQLite:
     * Available in scope: \`db\` (better-sqlite3 Database instance), \`${Pascal}Row\` type.
     * Boolean check example:
       \`\`\`
       export function ${opName}(${formattedParams}): boolean {
         const row = db.prepare("SELECT 1 FROM ${tableName} WHERE ... LIMIT 1").get(...);
         return Boolean(row);
       }
       \`\`\`
     * Record query example:
       \`\`\`
       export function ${opName}(${formattedParams}): ${Pascal}Row | undefined {
         return db.prepare("SELECT * FROM ${tableName} WHERE ... LIMIT 1").get(...) as unknown as ${Pascal}Row | undefined;
       }
       \`\`\`
   - For PostgreSQL:
     * Available in scope: \`query\` (pg pool query helper), \`${Pascal}Row\` type.
     * Boolean check example:
       \`\`\`
       export async function ${opName}(${formattedParams}): Promise<boolean> {
         const res = await query('SELECT 1 FROM "${tableName}" WHERE ... LIMIT 1', [...]);
         return (res.rowCount ?? 0) > 0;
       }
       \`\`\`
   - For Redis:
     * Available in scope: \`getRedisClient\` function.
     * Example:
       \`\`\`
       export async function ${opName}(${formattedParams}): Promise<${effectiveReturnType}> {
         const redis = await getRedisClient();
         const raw = await redis.get(\`${tableName}:\${...}\`);
         return ...;
       }
       \`\`\``;

  return invokeDirectGroqCodeGen({
    systemPrompt,
    userPrompt: `Generate the standalone TypeScript database query function "${opName}" for table "${tableName}" (${dbType.toUpperCase()}) based on:
- Function Name: ${opName}
- Parameters: ${formattedParams}
- Expected Return Type: ${effectiveReturnType}
- Directives: ${promptText || `Implement query for ${tableName}`}`,
    feature: "db_code_generator",
    operation: "generate_db_operation_code",
    token,
    projectId: body.projectId,
    nodeId: body.nodeId,
    logPrefix: "Invoking Groq SDK for DB operation",
  });
}

async function generateTransformerCodeWithGroq(
  body: GenerateCodeRequestBody,
  token?: string,
): Promise<string | null> {
  const fnName = body.functionName || "transformData";
  const inputFields = (body.inputSchema || []).filter((f) => f?.name);
  const returnFields = (body.returnSchema || []).filter((f) => f?.name);
  const pkgLines = (body.packageImports || [])
    .filter((p) => p?.packageName && !p.isTypeOnly)
    .map((p) => {
      const syms = [
        p.defaultImport,
        p.namespaceImport,
        ...(p.namedImports || []),
      ].filter(Boolean);
      return `- "${p.packageName}": [${syms.join(", ") || "imported"}]`;
    });
  const trLines = (body.importedTransformers || []).map(
    (t) =>
      `- ${t.isAsync ? "async " : ""}${t.name}(${t.inputSignature || ""}): ${t.outputSignature || "Record<string, unknown>"}`,
  );

  const systemPrompt = `You are an expert TypeScript engineer writing the inner body of a pure data transformation function "${fnName}".

Function Signature (already wrapped around your output):
export ${body.isAsync ? "async " : ""}function ${fnName}(${
    inputFields.length > 0
      ? `{ ${inputFields.map((f) => f.name).join(", ")} }: ${body.inputTypeName || "Input"}`
      : ""
  }): ${body.isAsync ? `Promise<${body.outputTypeName || "Output"}>` : body.outputTypeName || "Output"} {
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
${body.prompt?.trim() || "Transform the input fields cleanly into the expected return object."}

Strict Rules:
- Output ONLY the inner function body statements.
- Do NOT include \`export function\`, \`import\` statements, outer \`{\` / \`}\` braces, or markdown code fences.
- Do NOT invent undeclared variables; use only the destructured input fields, imported symbols, and standard TypeScript/JS APIs.
- Always end with a \`return { ... };\` statement matching the expected return shape.`;

  return invokeDirectGroqCodeGen({
    systemPrompt,
    userPrompt: `Generate the TypeScript inner function body for transformer "${fnName}".`,
    feature: "code_generator",
    operation: "generate_transformer_code",
    token,
    projectId: body.projectId,
    nodeId: body.nodeId,
    logPrefix: "Invoking Groq SDK for Transformer",
  });
}

async function generateAuthHookCodeWithGroq(
  body: GenerateCodeRequestBody,
  token?: string,
): Promise<string | null> {
  const hook = body.authHook;
  const hookType = hook?.hookType || "endpoint";
  const phase = hook?.phase || "after";

  const systemPrompt =
    hookType === "endpoint"
      ? `You are an expert TypeScript engineer writing Better Auth v1.6 endpoint middleware logic inside \`createAuthMiddleware(async (ctx) => { ... })\`.

Target Endpoint Path: ${hook?.event || "/sign-up"}
Hook Phase: hooks.${phase}
Natural Language Requirement:
${body.prompt?.trim() || `Implement ${phase} middleware logic for ${hook?.event || "/sign-up"}`}

Context Available in Scope:
- \`ctx.path\`, \`ctx.body\`, \`ctx.headers\`, \`ctx.request\`
- \`ctx.context.newSession\`, \`ctx.context.returned\`, \`ctx.context.runInBackground(async () => { ... })\`
- \`APIError\` from "better-auth/api"

Strict Rules:
- Output ONLY the inner TypeScript statements to execute inside the \`if (ctx.path === "${hook?.event || "/sign-up"}") { ... }\` branch.
- Do NOT include \`createAuthMiddleware\`, imports, or markdown code fences.`
      : `You are an expert TypeScript engineer writing a Better Auth v1.6 \`databaseHooks\` handler for \`databaseHooks.${hook?.model || "user"}.${hook?.operation || "create"}.${phase}\`.

Target Model: ${hook?.model || "user"}
Operation: ${hook?.operation || "create"}
Phase: ${phase}
Model Columns:
${hook?.modelColumns && hook.modelColumns.length > 0 ? hook.modelColumns.map((c) => `- ${c.name}: ${c.type || "string"}`).join("\n") : "- standard Better Auth model fields (id, email, name, etc.)"}

Natural Language Requirement:
${body.prompt?.trim() || `Implement ${phase} ${hook?.operation || "create"} hook for ${hook?.model || "user"}`}

Strict Rules:
- Output ONLY a single TypeScript arrow function: \`async (${hook?.model || "user"}, ctx) => {\n  ...\n}\`
- In \`before\` hooks: return \`{ data: { ...${hook?.model || "user"}, ... } }\` or \`false\`.
- Do NOT include \`import\` statements, property keys (\`${phase}:\`), or markdown code fences.`;

  return invokeDirectGroqCodeGen({
    systemPrompt,
    userPrompt:
      hookType === "endpoint"
        ? `Generate the Better Auth endpoint ${phase} hook body for ${hook?.event || "/sign-up"}.`
        : `Generate the Better Auth database hook arrow function for ${hook?.model || "user"}.${hook?.operation || "create"}.${phase}.`,
    feature: "code_generator",
    operation: "generate_auth_hook_code",
    token,
    projectId: body.projectId,
    nodeId: body.nodeId,
    logPrefix: "Invoking Groq SDK for Auth Hook",
  });
}

async function generateMiddlewareCodeWithGroq(
  body: GenerateCodeRequestBody,
  token?: string,
): Promise<string | null> {
  const systemPrompt = `You are an expert TypeScript engineer writing custom LangGraph agent middleware body code for "${body.middlewareName || "CustomMiddleware"}".

Available Variables in Scope:
- \`request\`: the incoming model/tool request object
- \`state\`: the current LangGraph agent state
- \`next\`: \`() => Promise<any>\` function to invoke the next step/model and get \`response\`

Natural Language Specification:
${body.prompt?.trim() || "Log the request, execute next(), and return the response."}

Strict Rules:
- Output ONLY the inner TypeScript body statements (no outer function wrapper, no imports, no markdown fences).
- Always call \`const response = await next();\` (unless intentionally short-circuiting) and return \`response\`.`;

  return invokeDirectGroqCodeGen({
    systemPrompt,
    userPrompt: `Generate the custom middleware body for "${body.middlewareName || "CustomMiddleware"}".`,
    feature: "code_generator",
    operation: "generate_middleware_code",
    token,
    projectId: body.projectId,
    nodeId: body.nodeId,
    logPrefix: "Invoking Groq SDK for Middleware",
  });
}

async function generateLangGraphHookCodeWithGroq(
  body: GenerateCodeRequestBody,
  token?: string,
): Promise<string | null> {
  const phase = body.langGraphPhase || "pre_invoke";
  const channels = (body.stateChannels || [])
    .map((c) => `- ${c.key}: ${c.type || "string"}`)
    .join("\n");

  const systemPrompt = `You are an expert TypeScript engineer writing Express.js route handler ${
    phase === "post_invoke" ? "post-processing" : "pre-invoke"
  } logic around a LangGraph \`graph.invoke(state)\` call for ${body.endpointMethod || "POST"} ${body.endpointPath || "/"}.

Variables Available in Scope:
${
  phase === "post_invoke"
    ? "- `req`, `res`, `state`, `result` (the output returned by `await graph.invoke(state)`)"
    : "- `req`, `res`, `state` (the mapped LangGraph input state object before `await graph.invoke(state)`)"
}

LangGraph State Channels:
${channels || "- messages: BaseMessage[]"}

Natural Language Specification:
${body.prompt?.trim() || (phase === "post_invoke" ? "Format or filter the graph result before responding." : "Validate req.body and enrich state before invoking the graph.")}

Strict Rules:
- Output ONLY the inner TypeScript statements to paste inside the Express handler.
- Do NOT include outer function definitions, imports, or markdown code fences.
- Do NOT call \`graph.invoke(state)\` yourself; it runs right ${phase === "post_invoke" ? "before" : "after"} your snippet.`;

  return invokeDirectGroqCodeGen({
    systemPrompt,
    userPrompt: `Generate the ${phase} TypeScript snippet for ${body.endpointMethod || "POST"} ${body.endpointPath || "/"}.`,
    feature: "code_generator",
    operation: `generate_langgraph_${phase}_code`,
    token,
    projectId: body.projectId,
    nodeId: body.nodeId,
    logPrefix: `Invoking Groq SDK for LangGraph ${phase}`,
  });
}

export async function POST(req: NextRequest) {
  log(`[GENERATE_CODE_API] Incoming POST request to /api/generate-code`);
  try {
    const body: GenerateCodeRequestBody = await req.json();
    const token = await getAuthToken();
    const isDbOperation =
      body.contextType === "db_operation" ||
      Boolean(body.dbType) ||
      Boolean(body.tableSchema) ||
      Boolean(body.operation);
    const isTransformer = body.contextType === "transformer";
    const isAuthHook = body.contextType === "auth_hook" || Boolean(body.authHook);
    const isMiddleware = body.contextType === "middleware";
    const isLangGraph = body.contextType === "langgraph" || Boolean(body.langGraphPhase);

    log(
      `[GENERATE_CODE_API] Request payload parsed. contextType=${body.contextType || (isDbOperation ? "db_operation" : "endpoint")}, promptLength=${body.prompt?.length || 0}`,
    );

    // Try system-design-engine first across all context types so custom llmConfig & platform models work uniformly
    const systemDesignEngineUrl = getServerSystemDesignEngineUrl();

    if (systemDesignEngineUrl) {
      log(`[GENERATE_CODE_API] Attempting backend engine fetch at: ${systemDesignEngineUrl}/generate-code`);
      try {
        const response = await fetch(`${systemDesignEngineUrl}/generate-code`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            ...body,
            token,
            convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL,
          }),
          signal: AbortSignal.timeout(30000),
        });

        log(`[GENERATE_CODE_API] Engine response status: ${response.status} ${response.statusText}`);
        if (response.ok) {
          const data = await response.json();
          if (data && data.code) {
            log(`[GENERATE_CODE_API] Successfully received code from engine (length=${data.code.length} chars)`);
            return NextResponse.json(data);
          } else {
            console.warn(`[GENERATE_CODE_API] Engine responded 200 but missing data.code payload.`);
          }
        } else {
          const errText = await response.text();
          console.warn(`[GENERATE_CODE_API] Engine responded error ${response.status}: ${errText}`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[GENERATE_CODE_API] Backend engine fetch failed/timed out: ${msg}`);
      }
    } else {
      log(`[GENERATE_CODE_API] No system design engine URL configured in env.`);
    }

    // Fallback to direct Groq SDK in Next.js route handler
    if (isDbOperation) {
      const dbCode = await generateDbOperationCodeWithGroq(body, token);
      if (dbCode) {
        return NextResponse.json({ code: dbCode, source: "groq-db" });
      }
      const fallbackDbCode = generateSyncedDbOperationCode(body);
      return NextResponse.json({ code: fallbackDbCode, source: "fallback-db" });
    }

    if (isTransformer) {
      const trCode = await generateTransformerCodeWithGroq(body, token);
      if (trCode) {
        return NextResponse.json({ code: trCode, source: "groq-transformer" });
      }
      const fallbackTrCode = generateDefaultTransformerCode({
        functionName: body.functionName,
        prompt: body.prompt,
        inputSchema: body.inputSchema || body.requestBody?.fields,
        returnSchema: body.returnSchema,
        outputTypeName: body.outputTypeName,
        packageImports: body.packageImports,
        importedTransformers: body.importedTransformers,
      });
      return NextResponse.json({ code: fallbackTrCode, source: "fallback-transformer" });
    }

    if (isAuthHook) {
      const authCode = await generateAuthHookCodeWithGroq(body, token);
      if (authCode) {
        return NextResponse.json({ code: authCode, source: "groq-auth-hook" });
      }
      return NextResponse.json({
        code: generateSyncedAuthHookCode(body),
        source: "fallback-auth-hook",
      });
    }

    if (isMiddleware) {
      const mwCode = await generateMiddlewareCodeWithGroq(body, token);
      if (mwCode) {
        return NextResponse.json({ code: mwCode, source: "groq-middleware" });
      }
      return NextResponse.json({
        code: generateSyncedMiddlewareCode(body),
        source: "fallback-middleware",
      });
    }

    if (isLangGraph) {
      const lgCode = await generateLangGraphHookCodeWithGroq(body, token);
      if (lgCode) {
        return NextResponse.json({ code: lgCode, source: "groq-langgraph" });
      }
      return NextResponse.json({
        code: generateSyncedLangGraphHookCode(body),
        source: "fallback-langgraph",
      });
    }

    log(`[GENERATE_CODE_API] Attempting direct Groq endpoint generation in Next.js route handler...`);
    const aiCode = await generateCodeWithGroq(body, token);
    if (aiCode) {
      return NextResponse.json({ code: aiCode, source: "groq" });
    }

    const fallbackCode = generateSyncedEndpointCode(body);
    return NextResponse.json({ code: fallbackCode, source: "fallback" });
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : "Internal Server Error";
    console.error("[GENERATE_CODE_API] Unexpected error in /api/generate-code handler:", error);
    try {
      const fallbackCode = generateSyncedEndpointCode({});
      log(`[GENERATE_CODE_API] Emergency deterministic fallback executed after error.`);
      return NextResponse.json({ code: fallbackCode, source: "emergency-fallback" });
    } catch (emergencyErr) {
      console.error("[GENERATE_CODE_API] Emergency fallback also failed:", emergencyErr);
      return NextResponse.json(
        { error: errorMsg },
        { status: 500 }
      );
    }
  }
}

