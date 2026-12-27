import type { PgColumnMeta } from "./types";
import { toPostgresType } from "./utils";

export interface ResolvedPostgresDefault {
  kind: "now" | "boolean" | "number" | "string";
  /** Safe PostgreSQL SQL expression (e.g. `NOW()`, `true`, `0`, `'active'`). */
  sqlExpr: string;
  /** Safe Drizzle pg-core method call (e.g. `.defaultNow()`, `.default(true)`). */
  drizzleExpr: string;
  /**
   * True only for deterministic literal defaults safe to backfill into existing
   * NULL rows during migrations. False for `NOW()` so historical `createdAt`
   * rows are never silently fabricated with the migration timestamp.
   */
  isBackfillSafe: boolean;
}

const normalizeColKey = (name?: string): string =>
  (name || "").toLowerCase().replace(/[^a-z0-9]/g, "");

export function isCreatedAtColumn(name?: string): boolean {
  return normalizeColKey(name) === "createdat";
}

export function isUpdatedAtColumn(name?: string): boolean {
  return normalizeColKey(name) === "updatedat";
}

export function isAutoTimestampColumn(name?: string): boolean {
  return isCreatedAtColumn(name) || isUpdatedAtColumn(name);
}

export function isTimestampPgType(pgType?: string): boolean {
  const t = (pgType || "").toUpperCase();
  return t === "TIMESTAMPTZ" || t === "TIMESTAMP" || t === "DATE";
}

function escapeSqlStringLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Resolves a safe, dialect-specific PostgreSQL default for a column.
 *
 * Only supports a constrained, injection-safe set of defaults:
 * - `now` (`NOW()`) for timestamp/date columns (explicit or implicit for `createdAt`/`updatedAt`)
 * - boolean literals (`true` / `false`)
 * - finite numeric literals
 * - escaped string literals
 *
 * Arbitrary SQL expressions are intentionally ignored (returns `null`).
 */
export function resolvePostgresColumnDefault(
  col: Pick<PgColumnMeta, "name" | "type" | "isPrimaryKey" | "defaultValue">,
): ResolvedPostgresDefault | null {
  if (col.isPrimaryKey) return null;

  const pgType = toPostgresType(col.type, false);
  const rawDefault =
    typeof col.defaultValue === "string" ? col.defaultValue.trim() : "";

  if (rawDefault) {
    const lower = rawDefault.toLowerCase();

    if (
      isTimestampPgType(pgType) &&
      (lower === "now" ||
        lower === "now()" ||
        lower === "current_timestamp" ||
        lower === "current_timestamp()")
    ) {
      return {
        kind: "now",
        sqlExpr: pgType === "DATE" ? "CURRENT_DATE" : "NOW()",
        drizzleExpr: ".defaultNow()",
        isBackfillSafe: false,
      };
    }

    if (pgType === "BOOLEAN" && (lower === "true" || lower === "false")) {
      const boolVal = lower === "true";
      return {
        kind: "boolean",
        sqlExpr: boolVal ? "TRUE" : "FALSE",
        drizzleExpr: `.default(${boolVal ? "true" : "false"})`,
        isBackfillSafe: true,
      };
    }

    const isNumericPg =
      pgType === "INTEGER" ||
      pgType === "BIGINT" ||
      pgType === "SMALLINT" ||
      pgType === "REAL" ||
      pgType === "DOUBLE PRECISION" ||
      pgType === "NUMERIC" ||
      pgType === "DECIMAL";

    if (isNumericPg && /^-?\d+(?:\.\d+)?$/.test(rawDefault)) {
      const numVal = Number(rawDefault);
      if (Number.isFinite(numVal)) {
        return {
          kind: "number",
          sqlExpr: String(numVal),
          drizzleExpr: `.default(${String(numVal)})`,
          isBackfillSafe: true,
        };
      }
    }

    // Escape string literals for text-like columns (accept either `'foo'` or `foo`).
    const isTextPg =
      pgType === "TEXT" ||
      pgType === "VARCHAR" ||
      pgType.startsWith("VARCHAR(") ||
      pgType.startsWith("CHAR(");
    if (isTextPg) {
      let unquoted = rawDefault;
      if (
        rawDefault.length >= 2 &&
        rawDefault.startsWith("'") &&
        rawDefault.endsWith("'")
      ) {
        unquoted = rawDefault.slice(1, -1).replace(/''/g, "'");
      }
      return {
        kind: "string",
        sqlExpr: escapeSqlStringLiteral(unquoted),
        drizzleExpr: `.default(${JSON.stringify(unquoted)})`,
        isBackfillSafe: true,
      };
    }

    // Reject unknown/free-form default expressions rather than interpolating unsafe SQL.
    return null;
  }

  // Implicit NOW() / CURRENT_DATE default only for standard timestamp columns whose PG type is timestamp/date.
  if (isAutoTimestampColumn(col.name) && isTimestampPgType(pgType)) {
    return {
      kind: "now",
      sqlExpr: pgType === "DATE" ? "CURRENT_DATE" : "NOW()",
      drizzleExpr: ".defaultNow()",
      isBackfillSafe: false,
    };
  }

  return null;
}

/**
 * Escapes a SQL expression so it can safely sit inside a single-quoted JS/TS
 * string literal (e.g. `'INSERT INTO "t" VALUES (COALESCE($1::text, \'sent\'))'`).
 */
export function escapeSqlForJsSingleQuote(sqlExpr: string): string {
  return sqlExpr.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

/**
 * Returns true if a column may be omitted by callers on `INSERT` / `UPSERT`
 * (either nullable, or guaranteed to be filled by a resolved default).
 */
export function isColumnOptionalOnInsert(
  col: Pick<PgColumnMeta, "name" | "type" | "isPrimaryKey" | "isNotNull" | "defaultValue">,
): boolean {
  if (!col.isNotNull) return true;
  return resolvePostgresColumnDefault(col) !== null;
}
