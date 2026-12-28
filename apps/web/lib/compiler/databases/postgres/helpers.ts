import type { BackendNode } from "@/types/canvas";
import type {
  ReusableFunction,
  DbOperationFunction,
} from "@workspace/canvas/types";
import { toTableName, toVarName, toSingular, toPlural, resolveMasterEntityNode, hasSingularPluralTableCollision } from "../../utils";
import {
  generateDefaultDbOperationsForEngine,
  getEntityDbOperations,
} from "@/lib/utils/entityOperationsHelper";
import { parseDbFunctionSignature } from "@/lib/utils/entity-operations/signatureHelper";
import { toPascal, getColumns, toTsType, toPostgresType } from "./utils";
import {
  escapeSqlForJsSingleQuote,
  isColumnOptionalOnInsert,
  isCreatedAtColumn,
  isTimestampPgType,
  isUpdatedAtColumn,
  resolvePostgresColumnDefault,
} from "./defaults";
import type { InlinePgOpContext, PgColumnMeta, TableHelperResult } from "./types";

function buildInsertPlaceholder(c: PgColumnMeta, paramIndex: number): string {
  const resolved = resolvePostgresColumnDefault(c);
  if (!resolved) return `$${paramIndex}`;
  const pgCast = toPostgresType(c.type, false).toLowerCase();
  return `COALESCE($${paramIndex}::${pgCast}, ${escapeSqlForJsSingleQuote(resolved.sqlExpr)})`;
}

function buildUpdateSetClause(c: PgColumnMeta, paramIndex: number): string {
  if (isUpdatedAtColumn(c.name)) {
    const resolved = resolvePostgresColumnDefault(c);
    if (resolved) {
      const pgCast = toPostgresType(c.type, false).toLowerCase();
      return `"${c.name}" = COALESCE($${paramIndex}::${pgCast}, ${escapeSqlForJsSingleQuote(resolved.sqlExpr)})`;
    }
  }
  return `"${c.name}" = $${paramIndex}`;
}

function buildInsertArgVal(c: PgColumnMeta): string {
  const colName = c.name;
  const isColUuid = (c.type || "").toLowerCase().includes("uuid");
  if (isColUuid) {
    return `(${colName} && isUuid(${colName})) ? ${colName} : (${colName} ? toValidUuid(${colName}) : null)`;
  }
  return `${colName} ?? null`;
}

/**
 * Inline fallback code generator for standard Postgres operation kinds.
 */
export function generateInlinePostgresOp(
  kind: string,
  ctx: InlinePgOpContext,
): string {
  const {
    tableName,
    pascal,
    pascalSingular,
    pkColName,
    pkVarName,
    pkTsType,
    isStringPk,
    isUuidPk = isStringPk,
    writableCols,
    effectiveName,
  } = ctx;

  const hasTimestampCols = writableCols.some((c) =>
    isTimestampPgType(toPostgresType(c.type, false)),
  );
  const queryType = hasTimestampCols ? `${pascal}DbRow` : pascal;
  const mapRow = (expr: string) =>
    hasTimestampCols ? `normalize${pascal}(${expr})` : expr;
  const mapNullableRow = (expr: string) =>
    hasTimestampCols
      ? `${expr} ? normalize${pascal}(${expr}) : null`
      : `${expr} || null`;
  const mapRows = (expr: string) =>
    hasTimestampCols ? `${expr}.map(normalize${pascal})` : expr;

  const updateCols = writableCols.filter((c) => !isCreatedAtColumn(c.name));

  switch (kind) {
    case "findAll":
      return (
        `export async function ${effectiveName}(limit = 20, offset = 0): Promise<${pascal}[]> {\n` +
        `  const res = await query<${queryType}>(\n` +
        `    'SELECT * FROM "${tableName}" ORDER BY "${pkColName}" LIMIT $1 OFFSET $2',\n` +
        `    [limit, offset]\n` +
        `  );\n` +
        `  return ${mapRows("res.rows")};\n` +
        `}`
      );
    case "findById": {
      if (isUuidPk) {
        return (
          `export async function ${effectiveName}(${pkVarName}: ${pkTsType}): Promise<${pascal} | null> {\n` +
          `  if (!isUuid(${pkVarName})) {\n` +
          `    return null;\n` +
          `  }\n` +
          `  const res = await query<${queryType}>(\n` +
          `    'SELECT * FROM "${tableName}" WHERE "${pkColName}" = $1 LIMIT 1',\n` +
          `    [${pkVarName}]\n` +
          `  );\n` +
          `  return ${mapNullableRow("res.rows[0]")};\n` +
          `}`
        );
      }
      return (
        `export async function ${effectiveName}(${pkVarName}: ${pkTsType}): Promise<${pascal} | null> {\n` +
        `  const res = await query<${queryType}>(\n` +
        `    'SELECT * FROM "${tableName}" WHERE "${pkColName}" = $1 LIMIT 1',\n` +
        `    [${pkVarName}]\n` +
        `  );\n` +
        `  return ${mapNullableRow("res.rows[0]")};\n` +
        `}`
      );
    }
    case "create": {
      if (writableCols.length === 0 && !isStringPk) {
        return (
          `export async function ${effectiveName}({ ${pkVarName} }: Create${pascal}Data = {}): Promise<${pascal}> {\n` +
          `  const res = ${pkVarName} !== undefined\n` +
          `    ? await query<${queryType}>(\n` +
          `        'INSERT INTO "${tableName}" ("${pkColName}") VALUES ($1) RETURNING *',\n` +
          `        [${pkVarName}]\n` +
          `      )\n` +
          `    : await query<${queryType}>(\n` +
          `        'INSERT INTO "${tableName}" DEFAULT VALUES RETURNING *',\n` +
          `        []\n` +
          `      );\n` +
          `  const row = res.rows[0];\n` +
          `  if (!row) {\n` +
          `    throw new Error("Failed to insert record into ${tableName}");\n` +
          `  }\n` +
          `  return ${mapRow("row")};\n` +
          `}`
        );
      }
      const insertCols = writableCols.map((c) => `"${c.name}"`).join(", ");
      const insertParams = writableCols
        .map((c, i) => buildInsertPlaceholder(c, isStringPk ? i + 2 : i + 1))
        .join(", ");
      const destructuredFields = [
        ...(isStringPk ? [pkVarName] : []),
        ...writableCols.map((c) => c.name),
      ].join(", ") || pkVarName;
      const insertArgVals = writableCols.map(buildInsertArgVal).join(", ");
      if (isStringPk) {
        const idAssign = isUuidPk
          ? `  const _id = (${pkVarName} && isUuid(${pkVarName})) ? ${pkVarName} : randomUUID();\n`
          : `  const _id = ${pkVarName} || randomUUID();\n`;
        return (
          `export async function ${effectiveName}({ ${destructuredFields} }: Create${pascal}Data): Promise<${pascal}> {\n` +
          idAssign +
          `  const res = await query<${queryType}>(\n` +
          `    'INSERT INTO "${tableName}" ("${pkColName}"${insertCols ? `, ${insertCols}` : ""}) VALUES ($1${insertParams ? `, ${insertParams}` : ""}) RETURNING *',\n` +
          `    [_id${insertArgVals ? `, ${insertArgVals}` : ""}]\n` +
          `  );\n` +
          `  const row = res.rows[0];\n` +
          `  if (!row) {\n` +
          `    throw new Error("Failed to insert record into ${tableName}");\n` +
          `  }\n` +
          `  return ${mapRow("row")};\n` +
          `}`
        );
      }
      return (
        `export async function ${effectiveName}({ ${destructuredFields} }: Create${pascal}Data): Promise<${pascal}> {\n` +
        `  const res = await query<${queryType}>(\n` +
        `    'INSERT INTO "${tableName}" (${insertCols}) VALUES (${insertParams}) RETURNING *',\n` +
        `    [${insertArgVals}]\n` +
        `  );\n` +
        `  const row = res.rows[0];\n` +
        `  if (!row) {\n` +
        `    throw new Error("Failed to insert record into ${tableName}");\n` +
        `  }\n` +
        `  return ${mapRow("row")};\n` +
        `}`
      );
    }
    case "update": {
      if (updateCols.length > 0) {
        const updateDestructured = updateCols.map((c) => c.name).join(", ");
        const setClauses = updateCols
          .map((c, i) => buildUpdateSetClause(c, i + 2))
          .join(", ");
        const setArgs = updateCols.map(buildInsertArgVal).join(", ");
        if (isUuidPk) {
          return (
            `export async function ${effectiveName}(${pkVarName}: ${pkTsType}, { ${updateDestructured} }: Update${pascal}Data): Promise<${pascal} | null> {\n` +
            `  if (!isUuid(${pkVarName})) {\n` +
            `    return null;\n` +
            `  }\n` +
            `  const res = await query<${queryType}>(\n` +
            `    'UPDATE "${tableName}" SET ${setClauses} WHERE "${pkColName}" = $1 RETURNING *',\n` +
            `    [${pkVarName}, ${setArgs}]\n` +
            `  );\n` +
            `  return ${mapNullableRow("res.rows[0]")};\n` +
            `}`
          );
        }
        return (
          `export async function ${effectiveName}(${pkVarName}: ${pkTsType}, { ${updateDestructured} }: Update${pascal}Data): Promise<${pascal} | null> {\n` +
          `  const res = await query<${queryType}>(\n` +
          `    'UPDATE "${tableName}" SET ${setClauses} WHERE "${pkColName}" = $1 RETURNING *',\n` +
          `    [${pkVarName}, ${setArgs}]\n` +
          `  );\n` +
          `  return ${mapNullableRow("res.rows[0]")};\n` +
          `}`
        );
      }
      if (isUuidPk) {
        return (
          `export async function ${effectiveName}(${pkVarName}: ${pkTsType}): Promise<${pascal} | null> {\n` +
          `  if (!isUuid(${pkVarName})) {\n` +
          `    return null;\n` +
          `  }\n` +
          `  const res = await query<${queryType}>(\n` +
          `    'SELECT * FROM "${tableName}" WHERE "${pkColName}" = $1 LIMIT 1',\n` +
          `    [${pkVarName}]\n` +
          `  );\n` +
          `  return ${mapNullableRow("res.rows[0]")};\n` +
          `}`
        );
      }
      return (
        `export async function ${effectiveName}(${pkVarName}: ${pkTsType}): Promise<${pascal} | null> {\n` +
        `  const res = await query<${queryType}>(\n` +
        `    'SELECT * FROM "${tableName}" WHERE "${pkColName}" = $1 LIMIT 1',\n` +
        `    [${pkVarName}]\n` +
        `  );\n` +
        `  return ${mapNullableRow("res.rows[0]")};\n` +
        `}`
      );
    }
    case "upsert": {
      const pgConflictSets =
        updateCols.length > 0
          ? `DO UPDATE SET ` +
            updateCols.map((c) => `"${c.name}" = EXCLUDED."${c.name}"`).join(", ")
          : `DO NOTHING`;
      if (writableCols.length === 0 && !isStringPk) {
        return (
          `export async function ${effectiveName}({ ${pkVarName} }: Upsert${pascal}Data = {}): Promise<${pascal}> {\n` +
          `  const res = ${pkVarName} !== undefined\n` +
          `    ? await query<${queryType}>(\n` +
          `        'INSERT INTO "${tableName}" ("${pkColName}") VALUES ($1) ON CONFLICT ("${pkColName}") ${pgConflictSets} RETURNING *',\n` +
          `        [${pkVarName}]\n` +
          `      )\n` +
          `    : await query<${queryType}>(\n` +
          `        'INSERT INTO "${tableName}" DEFAULT VALUES RETURNING *',\n` +
          `        []\n` +
          `      );\n` +
          `  const row = res.rows[0];\n` +
          `  if (!row) {\n` +
          `    throw new Error("Failed to upsert record into ${tableName}");\n` +
          `  }\n` +
          `  return ${mapRow("row")};\n` +
          `}`
        );
      }
      const insertCols = writableCols.map((c) => `"${c.name}"`).join(", ");
      const insertParams = writableCols
        .map((c, i) => buildInsertPlaceholder(c, isStringPk ? i + 2 : i + 1))
        .join(", ");
      const destructuredFields = [
        ...(isStringPk ? [pkVarName] : []),
        ...writableCols.map((c) => c.name),
      ].join(", ") || pkVarName;
      const insertArgVals = writableCols.map(buildInsertArgVal).join(", ");

      if (isStringPk) {
        const idAssign = isUuidPk
          ? `  const _id = (${pkVarName} && isUuid(${pkVarName})) ? ${pkVarName} : randomUUID();\n`
          : `  const _id = ${pkVarName} || randomUUID();\n`;
        return (
          `export async function ${effectiveName}({ ${destructuredFields} }: Upsert${pascal}Data): Promise<${pascal}> {\n` +
          idAssign +
          `  const res = await query<${queryType}>(\n` +
          `    'INSERT INTO "${tableName}" ("${pkColName}"${insertCols ? `, ${insertCols}` : ""}) VALUES ($1${insertParams ? `, ${insertParams}` : ""}) ON CONFLICT ("${pkColName}") ${pgConflictSets} RETURNING *',\n` +
          `    [_id${insertArgVals ? `, ${insertArgVals}` : ""}]\n` +
          `  );\n` +
          `  const row = res.rows[0];\n` +
          `  if (!row) {\n` +
          `    throw new Error("Failed to upsert record into ${tableName}");\n` +
          `  }\n` +
          `  return ${mapRow("row")};\n` +
          `}`
        );
      }
      return (
        `export async function ${effectiveName}({ ${destructuredFields} }: Upsert${pascal}Data): Promise<${pascal}> {\n` +
        `  const res = await query<${queryType}>(\n` +
        `    'INSERT INTO "${tableName}" (${insertCols}) VALUES (${insertParams}) ON CONFLICT ("${pkColName}") ${pgConflictSets} RETURNING *',\n` +
        `    [${insertArgVals}]\n` +
        `  );\n` +
        `  const row = res.rows[0];\n` +
        `  if (!row) {\n` +
        `    throw new Error("Failed to upsert record into ${tableName}");\n` +
        `  }\n` +
        `  return ${mapRow("row")};\n` +
        `}`
      );
    }
    case "delete": {
      if (isUuidPk) {
        return (
          `export async function ${effectiveName}(${pkVarName}: ${pkTsType}): Promise<{ success: boolean; message: string }> {\n` +
          `  if (!isUuid(${pkVarName})) {\n` +
          `    return { success: false, message: "Record not found (invalid UUID)" };\n` +
          `  }\n` +
          `  await query(\n` +
          `    'DELETE FROM "${tableName}" WHERE "${pkColName}" = $1',\n` +
          `    [${pkVarName}]\n` +
          `  );\n` +
          `  return { success: true, message: "${pascalSingular} deleted successfully" };\n` +
          `}`
        );
      }
      return (
        `export async function ${effectiveName}(${pkVarName}: ${pkTsType}): Promise<{ success: boolean; message: string }> {\n` +
        `  await query(\n` +
        `    'DELETE FROM "${tableName}" WHERE "${pkColName}" = $1',\n` +
        `    [${pkVarName}]\n` +
        `  );\n` +
        `  return { success: true, message: "${pascalSingular} deleted successfully" };\n` +
        `}`
      );
    }
    default:
      return (
        `export async function ${effectiveName}(): Promise<void> {\n` +
        `  // Custom operation\n` +
        `}`
      );
  }
}

function ensureTypedPostgresQuery(
  code: string,
  opts: {
    pascal: string;
    declaredTypes: Set<string>;
    hasTimestampCols: boolean;
  },
): string {
  const fnMatch = code.match(
    /export\s+async\s+function\s+[A-Za-z0-9_]+\s*\([\s\S]*?\)\s*:\s*Promise<\s*([A-Za-z0-9_]+)(\[\])?(?:\s*\|\s*(?:null|undefined))?\s*>\s*\{/,
  );
  if (!fnMatch) return code;

  const returnBaseType = fnMatch[1]!;
  if (!opts.declaredTypes.has(returnBaseType)) return code;

  const isArrayReturn = Boolean(fnMatch[2]);
  const queryRowType = opts.hasTimestampCols
    ? `${opts.pascal}DbRow`
    : returnBaseType;

  let updated = code;

  // Match untyped `const <var> = await query(` declarations (no `<T>` generic)
  const declRe = /\bconst\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*await\s+query\s*\(/g;
  const matches = Array.from(updated.matchAll(declRe));

  for (let i = matches.length - 1; i >= 0; i--) {
    const m = matches[i]!;
    const resVar = m[1]!;
    const declStart = m.index!;
    const declEnd = declStart + m[0].length;

    if (isArrayReturn) {
      const returnRowsRe = new RegExp(`\\breturn\\s+${resVar}\\.rows\\s*;`);
      if (!returnRowsRe.test(updated)) continue;
      updated =
        updated.slice(0, declEnd - 1) +
        `<${queryRowType}>(` +
        updated.slice(declEnd);
      if (opts.hasTimestampCols) {
        updated = updated.replace(
          returnRowsRe,
          `return ${resVar}.rows.map(normalize${opts.pascal});`,
        );
      }
    } else {
      const returnNullableRe = new RegExp(
        `\\breturn\\s+${resVar}\\.rows\\[0\\]\\s*(?:\\|\\||\\?\\?)\\s*null\\s*;`,
      );
      const returnDirectRe = new RegExp(
        `\\breturn\\s+${resVar}\\.rows\\[0\\]\\s*;`,
      );
      if (returnNullableRe.test(updated)) {
        updated =
          updated.slice(0, declEnd - 1) +
          `<${queryRowType}>(` +
          updated.slice(declEnd);
        if (opts.hasTimestampCols) {
          updated = updated.replace(
            returnNullableRe,
            `return ${resVar}.rows[0] ? normalize${opts.pascal}(${resVar}.rows[0]) : null;`,
          );
        }
      } else if (returnDirectRe.test(updated)) {
        updated =
          updated.slice(0, declEnd - 1) +
          `<${queryRowType}>(` +
          updated.slice(declEnd);
        if (opts.hasTimestampCols) {
          updated = updated.replace(
            returnDirectRe,
            `return ${resVar}.rows[0] ? normalize${opts.pascal}(${resVar}.rows[0]) : undefined;`,
          );
        }
      }
    }
  }

  return updated;
}

/**
 * Generates per-table typed CRUD helpers and interfaces for a single entity node.
 */
export function generatePostgresTableHelpers(
  tableNode: BackendNode,
  allNodes: BackendNode[] = [],
  packageName: string = "@workspace/db",
): TableHelperResult {
  const resolvedNode = resolveMasterEntityNode(tableNode, allNodes);
  const rawName = resolvedNode.data?.label || resolvedNode.data?.tableName || resolvedNode.data?.tableRef || "table";
  const tableName = toTableName(rawName);
  const hasCollision = hasSingularPluralTableCollision(tableName, allNodes);
  const singularName = hasCollision ? tableName : toSingular(tableName);
  const pluralName = hasCollision ? tableName : toPlural(tableName);
  const pascal = toPascal(tableName);
  const pascalSingular = toPascal(singularName);
  const pascalPlural = toPascal(pluralName);
  const varName = toVarName(tableName);
  const rawCols = getColumns(resolvedNode, allNodes);
  // Deduplicate columns by variable name to prevent TS2300 duplicate identifier errors
  const seenColVars = new Set<string>();
  const cols = rawCols.filter((c) => {
    const vName = toVarName(c.name).toLowerCase();
    if (!vName || seenColVars.has(vName)) return false;
    seenColVars.add(vName);
    return true;
  });
  const pkCol =
    cols.find((c) => c.isPrimaryKey) || cols[0] || { name: "id", type: "string" };
  const pkColName = pkCol.name || "id";
  const pkVarName = toVarName(pkColName);
  const pkTsType = toTsType(pkCol.type);
  const isStringPk = pkTsType === "string";
  const isUuidPk =
    (pkCol.type || "").toLowerCase().includes("uuid") ||
    pkCol.type?.toUpperCase() === "UUID";
  const writableCols = cols.filter((c) => !c.isPrimaryKey);
  const colVarNames = new Set(cols.map((c) => toVarName(c.name)));

  const fns: ReusableFunction[] = [];
  const importPath = `${packageName}/helpers/${varName}`;

  // ── Types ─────────────────────────────────────────────────────────────────
  let code = `/**\n * Auto-generated async PostgreSQL helpers for table: "${tableName}"\n *\n * ALL queries use parameterized $1, $2, ... placeholders — safe from SQL injection.\n * Never concatenate user-supplied values into query strings.\n */\n`;
  code += `import { query, withTransaction, isUuid, toValidUuid } from "../connection";\n`;
  if (isStringPk) {
    code += `import { randomUUID } from "node:crypto";\n`;
  }
  code += `\n`;

  // Type declarations
  code += `// ── Types ────────────────────────────────────────────────────────────────────\n\n`;
  code += `export interface ${pascal} {\n`;
  cols.forEach((c) => {
    const tsType = toTsType(c.type);
    const opt = c.isPrimaryKey || c.isNotNull ? "" : "?";
    code += `  ${c.name}${opt}: ${tsType};\n`;
  });
  if (!cols.some((c) => c.name === "message")) {
    code += `  message?: string;\n`;
  }
  if (!cols.some((c) => c.name === "success")) {
    code += `  success?: boolean;\n`;
  }
  code += `}\n\n`;

  // Create data type — optional when nullable OR guaranteed by a resolved default
  const createFields = writableCols
    .map((c) => {
      const opt = isColumnOptionalOnInsert(c) ? "?" : "";
      return `  ${c.name}${opt}: ${toTsType(c.type)};`;
    })
    .join("\n");
  code += `export interface Create${pascal}Data {\n  ${pkVarName}?: ${pkTsType};\n${pkColName !== pkVarName ? `  ${pkColName}?: ${pkTsType};\n` : ""}${createFields ? `${createFields}\n` : ""}}\n\n`;

  code += `export type Update${pascal}Data = Partial<Create${pascal}Data>;\n\n`;
  code += `export type Upsert${pascal}Data = Create${pascal}Data;\n\n`;

  // Normalize `pg` Date values on timestamp/date columns to ISO-8601 strings
  // without mutating global `pg.types` (so Better Auth keeps receiving Dates).
  const timestampCols = cols.filter((c) =>
    isTimestampPgType(toPostgresType(c.type, c.isPrimaryKey)),
  );
  if (timestampCols.length > 0) {
    const hasNullableTs = timestampCols.some(
      (c) => !c.isPrimaryKey && !c.isNotNull,
    );
    const omitKeys = timestampCols.map((c) => JSON.stringify(c.name)).join(" | ");
    code += `interface ${pascal}DbRow extends Omit<${pascal}, ${omitKeys}> {\n`;
    timestampCols.forEach((c) => {
      const isReq = Boolean(c.isPrimaryKey || c.isNotNull);
      code += `  ${c.name}${isReq ? "" : "?"}: string | Date${isReq ? "" : " | null"};\n`;
    });
    code += `}\n\n`;
    if (timestampCols.some((c) => c.isPrimaryKey || c.isNotNull)) {
      code += `function toIsoTimestamp(value: string | Date): string {\n`;
      code += `  return value instanceof Date ? value.toISOString() : value;\n`;
      code += `}\n\n`;
    }
    if (hasNullableTs) {
      code += `function toOptionalIsoTimestamp(value: string | Date | null | undefined): string | undefined {\n`;
      code += `  if (value === null || value === undefined) return undefined;\n`;
      code += `  return value instanceof Date ? value.toISOString() : value;\n`;
      code += `}\n\n`;
    }
    code += `function normalize${pascal}(row: ${pascal}DbRow): ${pascal} {\n`;
    code += `  return {\n`;
    code += `    ...row,\n`;
    timestampCols.forEach((c) => {
      const isReq = Boolean(c.isPrimaryKey || c.isNotNull);
      const fn = isReq ? "toIsoTimestamp" : "toOptionalIsoTimestamp";
      code += `    ${c.name}: ${fn}(row.${c.name}),\n`;
    });
    code += `  };\n`;
    code += `}\n\n`;
  }

  const declaredTypes = new Set<string>([
    pascal,
    `Create${pascal}Data`,
    `Update${pascal}Data`,
    `Upsert${pascal}Data`,
  ]);

  if (pascalSingular !== pascal) {
    code += `export type ${pascalSingular} = ${pascal};\n`;
    code += `export type Create${pascalSingular}Data = Create${pascal}Data;\n`;
    code += `export type Update${pascalSingular}Data = Update${pascal}Data;\n`;
    code += `export type Upsert${pascalSingular}Data = Upsert${pascal}Data;\n`;
    declaredTypes.add(pascalSingular);
    declaredTypes.add(`Create${pascalSingular}Data`);
    declaredTypes.add(`Update${pascalSingular}Data`);
    declaredTypes.add(`Upsert${pascalSingular}Data`);
  }
  if (pascalPlural !== pascal && pascalPlural !== pascalSingular) {
    code += `export type ${pascalPlural} = ${pascal};\n`;
    code += `export type Create${pascalPlural}Data = Create${pascal}Data;\n`;
    code += `export type Update${pascalPlural}Data = Update${pascal}Data;\n`;
    code += `export type Upsert${pascalPlural}Data = Upsert${pascal}Data;\n`;
    declaredTypes.add(pascalPlural);
    declaredTypes.add(`Create${pascalPlural}Data`);
    declaredTypes.add(`Update${pascalPlural}Data`);
    declaredTypes.add(`Upsert${pascalPlural}Data`);
  }
  code += `\n`;

  // ── Canvas DB Operations ──────────────────────────────────────────────────
  const dbOps: DbOperationFunction[] = getEntityDbOperations(
    resolvedNode,
    allNodes,
    "postgres",
  );
  const defaultOps = generateDefaultDbOperationsForEngine(
    rawName,
    cols,
    resolvedNode.data?.indexes || [],
    allNodes,
    "postgres",
  );

  const exportedValueSymbols: string[] = [];
  const seenFunctionNames = new Set<string>();

  dbOps.forEach((op) => {
    if (op.enabled === false) return;

    const isSingletonKind =
      op.kind === "findAll" ||
      op.kind === "findById" ||
      op.kind === "create" ||
      op.kind === "update" ||
      op.kind === "upsert" ||
      op.kind === "delete";

    const matchingDefault = defaultOps.find(
      (d) =>
        d.id === op.id ||
        d.name === op.name ||
        (isSingletonKind && d.kind === op.kind) ||
        (op.kind === "fetchByIndex" &&
          d.kind === "fetchByIndex" &&
          Boolean(d.indexName && op.indexName && d.indexName.toLowerCase() === op.indexName.toLowerCase())),
    );
    const effectiveName =
      op.isAutoGenerated && matchingDefault ? matchingDefault.name : op.name;
    if (!effectiveName) return;
    if (seenFunctionNames.has(effectiveName)) return;

    const effectiveSignature =
      (op.isAutoGenerated && matchingDefault
        ? matchingDefault.signature
        : op.signature) || `${effectiveName}(): Promise<void>`;

    let effectiveCode =
      (op.isAutoGenerated ||
        op.kind !== "custom" ||
        !op.code ||
        !op.code.trim()) &&
      matchingDefault
        ? matchingDefault.code
        : op.code || "";

    if (!effectiveCode || !effectiveCode.trim()) {
      if ((op.kind || "custom") === "custom" && effectiveSignature) {
        const parsedSig = parseDbFunctionSignature(effectiveSignature);
        if (parsedSig) {
          const rowTypeNames = [pascal, pascalSingular, pascalPlural].filter(
            Boolean,
          );
          const rowTypeRe = new RegExp(
            `\\b(?:${rowTypeNames.join("|")})Row\\b`,
            "g",
          );
          const params = parsedSig.params.replace(rowTypeRe, pascal);
          const rawRet = parsedSig.returnType?.replace(rowTypeRe, pascal);
          const retType = rawRet
            ? /^Promise\s*</.test(rawRet)
              ? rawRet
              : `Promise<${rawRet}>`
            : "Promise<void>";
          effectiveCode =
            `export async function ${effectiveName}(${params}): ${retType} {\n` +
            `  throw new Error("Custom operation ${effectiveName} is not implemented");\n` +
            `}`;
        }
      }
      if (!effectiveCode || !effectiveCode.trim()) {
        effectiveCode = generateInlinePostgresOp(op.kind || "custom", {
          tableName,
          pascal,
          pascalSingular,
          pkColName,
          pkVarName,
          pkTsType,
          isStringPk,
          isUuidPk,
          writableCols,
          colVarNames,
          effectiveName,
        });
      }
    }

    if (effectiveCode && effectiveCode.trim()) {
      effectiveCode = effectiveCode
        .replace(/\s+as\s+unknown\s+as\s+[A-Za-z0-9_]+(?:Row)?(?:\[\])?/g, "")
        .replace(/\s+as\s+[A-Za-z0-9_]+(?:Row)?(?:\[\])?/g, "")
        .replace(/\s+as\s+unknown\s+as\s+[A-Za-z0-9_]+(?:\[\])?/g, "")
        .replace(/\s+as\s+any(?:\[\])?/g, "");
      effectiveCode = ensureTypedPostgresQuery(effectiveCode, {
        pascal,
        declaredTypes,
        hasTimestampCols: timestampCols.length > 0,
      });

      seenFunctionNames.add(effectiveName);
      if (!exportedValueSymbols.includes(effectiveName)) {
        exportedValueSymbols.push(effectiveName);
      }
      fns.push({
        name: effectiveName,
        importPath,
        signature: effectiveSignature,
        targetName: tableName,
        kind:
          op.kind === "fetchByIndex" || op.kind === "join"
            ? "custom"
            : op.kind,
      });

      code += `/** ${op.description || effectiveName} */\n`;
      code += `${effectiveCode.trim()}\n\n`;
    }
  });

  return {
    code,
    fns,
    typeExports: Array.from(declaredTypes),
    valueExports: exportedValueSymbols,
  };
}
