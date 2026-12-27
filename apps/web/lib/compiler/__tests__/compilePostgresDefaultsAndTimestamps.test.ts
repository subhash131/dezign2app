import { describe, it, expect, vi } from "vitest";
import ts from "typescript";
import { compilePostgresDatabase } from "../databases/postgres";
import {
  resolvePostgresColumnDefault,
  isColumnOptionalOnInsert,
} from "../databases/postgres/defaults";
import { buildTableDDL, BETTERAUTH_PG_SCHEMAS } from "../databases/postgres/ddl";
import { generatePostgresTableHelpers } from "../databases/postgres/helpers";
import { compilePostgres16TableSchema } from "../schemas/databases/postgres/v16";
import { generatePostgresDbOperations } from "@/lib/utils/entity-operations/postgresGenerator";
import { buildEntityData } from "@workspace/canvas";
import type { BackendNode } from "@/types/canvas";
import type { CanvasEntityColumn } from "@workspace/canvas/types";

const makeEntityNode = (
  id: string,
  label: string,
  columns: CanvasEntityColumn[],
): BackendNode => ({
  id,
  type: "entity",
  position: { x: 0, y: 0 },
  fractionalIndex: "a0",
  data: { label, columns },
});

function transpileTsToJs(tsSource: string): string {
  return ts.transpileModule(tsSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
}

describe("Postgres defaults, timestamps, and safe migrations", () => {
  const messageEntity = makeEntityNode("ent-message", "Message", [
    { name: "id", type: "UUID", isPrimaryKey: true, isNotNull: true },
    { name: "channelId", type: "UUID", isNotNull: true },
    { name: "content", type: "TEXT", isNotNull: true },
    { name: "status", type: "TEXT", isNotNull: true, defaultValue: "sent" },
    { name: "isEdited", type: "BOOLEAN", isNotNull: true, defaultValue: "false" },
    { name: "createdAt", type: "TIMESTAMPTZ", isNotNull: true },
    { name: "updatedAt", type: "TIMESTAMPTZ", isNotNull: true },
    { name: "deletedAt", type: "TIMESTAMPTZ", isNotNull: false },
  ]);

  describe("resolvePostgresColumnDefault & isColumnOptionalOnInsert", () => {
    it("resolves constrained safe defaults and rejects arbitrary SQL", () => {
      expect(
        resolvePostgresColumnDefault({ name: "createdAt", type: "TIMESTAMPTZ" }),
      ).toEqual({
        kind: "now",
        sqlExpr: "NOW()",
        drizzleExpr: ".defaultNow()",
        isBackfillSafe: false,
      });

      expect(
        resolvePostgresColumnDefault({
          name: "status",
          type: "TEXT",
          defaultValue: "it's ok",
        }),
      ).toEqual({
        kind: "string",
        sqlExpr: "'it''s ok'",
        drizzleExpr: `.default("it's ok")`,
        isBackfillSafe: true,
      });

      expect(
        resolvePostgresColumnDefault({
          name: "isActive",
          type: "BOOLEAN",
          defaultValue: "true",
        }),
      ).toEqual({
        kind: "boolean",
        sqlExpr: "TRUE",
        drizzleExpr: ".default(true)",
        isBackfillSafe: true,
      });

      expect(
        resolvePostgresColumnDefault({
          name: "retries",
          type: "INTEGER",
          defaultValue: "3",
        }),
      ).toEqual({
        kind: "number",
        sqlExpr: "3",
        drizzleExpr: ".default(3)",
        isBackfillSafe: true,
      });

      // Unsafe SQL expression on a non-text column must be rejected
      expect(
        resolvePostgresColumnDefault({
          name: "score",
          type: "INTEGER",
          defaultValue: "1; DROP TABLE users; --",
        }),
      ).toBeNull();

      // Non-timestamp column named createdAt must NOT get implicit NOW()
      expect(
        resolvePostgresColumnDefault({
          name: "createdAt",
          type: "TEXT",
        }),
      ).toBeNull();
    });

    it("only makes NOT NULL columns optional on insert when a default is guaranteed", () => {
      expect(
        isColumnOptionalOnInsert({
          name: "createdAt",
          type: "TIMESTAMPTZ",
          isNotNull: true,
        }),
      ).toBe(true);
      expect(
        isColumnOptionalOnInsert({
          name: "createdAt",
          type: "TEXT",
          isNotNull: true,
        }),
      ).toBe(false);
      expect(
        isColumnOptionalOnInsert({
          name: "status",
          type: "TEXT",
          isNotNull: true,
          defaultValue: "sent",
        }),
      ).toBe(true);
      expect(
        isColumnOptionalOnInsert({
          name: "content",
          type: "TEXT",
          isNotNull: true,
        }),
      ).toBe(false);
    });
  });

  describe("DDL, Drizzle schema, and Better Auth / non-Postgres scope", () => {
    it("emits DEFAULT expressions in Postgres DDL and tableSchemas metadata", () => {
      const tableSchemas: Parameters<typeof buildTableDDL>[3] = {};
      const stmts = buildTableDDL(
        "message",
        messageEntity.data.columns || [],
        [],
        tableSchemas,
      );
      const createSql = stmts[0]!;
      expect(createSql).toContain('"status" TEXT DEFAULT \'sent\' NOT NULL');
      expect(createSql).toContain('"isEdited" BOOLEAN DEFAULT FALSE NOT NULL');
      expect(createSql).toContain('"createdAt" TIMESTAMPTZ DEFAULT NOW() NOT NULL');
      expect(createSql).toContain('"updatedAt" TIMESTAMPTZ DEFAULT NOW() NOT NULL');
      expect(createSql).toContain('"deletedAt" TIMESTAMPTZ\n');

      const createdAtMeta = tableSchemas.message?.find(
        (c) => c.name === "createdAt",
      );
      expect(createdAtMeta).toMatchObject({
        pgType: "TIMESTAMPTZ",
        isNotNull: true,
        defaultExpr: "NOW()",
        isNowDefault: true,
      });

      const statusMeta = tableSchemas.message?.find((c) => c.name === "status");
      expect(statusMeta).toMatchObject({
        pgType: "TEXT",
        isNotNull: true,
        defaultExpr: "'sent'",
        isNowDefault: false,
      });
    });

    it("emits matching defaults in Drizzle pg16 schema", () => {
      const result = compilePostgres16TableSchema(messageEntity);
      expect(result.file.content).toContain(`.default("sent").notNull()`);
      expect(result.file.content).toContain(`.default(false).notNull()`);
      expect(result.file.content).toContain(`.defaultNow().notNull()`);
    });

    it("leaves Better Auth schemas nullable and default entity builder non-Postgres-safe", () => {
      const userCreatedAt = BETTERAUTH_PG_SCHEMAS.user?.find(
        (c) => c.name === "createdAt",
      );
      expect(userCreatedAt?.isNotNull).toBeUndefined();

      // Default engine-agnostic builder must stay isNotNull: false until SQLite/MySQL are updated
      const built = buildEntityData({ label: "Note" });
      const createdAtCol = built.columns.find((c) => c.name === "createdAt");
      expect(createdAtCol?.isNotNull).toBe(false);
    });
  });

  describe("Generated helpers: insert, upsert, update, and timestamp normalization", () => {
    it("separates row vs insert types and never emits COALESCE(..., DEFAULT)", () => {
      const { code } = generatePostgresTableHelpers(
        messageEntity,
        [messageEntity],
        "@workspace/db",
      );

      // Row interface keeps required timestamps when isNotNull: true
      const rowIface =
        code.match(/export interface Message\s*\{([^}]+)\}/)?.[1] || "";
      expect(rowIface).toContain("createdAt: string;");
      expect(rowIface).toContain("updatedAt: string;");
      expect(rowIface).toContain("deletedAt?: string;");

      // Create interface marks defaulted fields optional
      const createIface =
        code.match(/export interface CreateMessageData\s*\{([^}]+)\}/)?.[1] || "";
      expect(createIface).toContain("content: string;");
      expect(createIface).toContain("status?: string;");
      expect(createIface).toContain("isEdited?: boolean;");
      expect(createIface).toContain("createdAt?: string;");
      expect(createIface).toContain("updatedAt?: string;");

      // Must never emit invalid Postgres syntax COALESCE($n, DEFAULT)
      expect(code).not.toMatch(/COALESCE\([^)]*,\s*DEFAULT\s*\)/i);

      // Must not mutate global pg.types
      expect(code).not.toContain("setTypeParser");
    });

    it("keeps entity-operations postgresGenerator consistent with helpers", () => {
      const ops = generatePostgresDbOperations(
        "Message",
        messageEntity.data.columns || [],
      );
      const createOp = ops.find((o) => o.kind === "create")!;
      const upsertOp = ops.find((o) => o.kind === "upsert")!;
      const updateOp = ops.find((o) => o.kind === "update")!;

      expect(createOp.code).toContain("COALESCE(");
      expect(createOp.code).toContain("NOW()");
      expect(createOp.code).not.toMatch(/COALESCE\([^)]*,\s*DEFAULT\s*\)/i);

      const conflictClause =
        upsertOp.code?.match(/DO UPDATE SET[^']+/)?.[0] || "";
      expect(conflictClause).not.toContain('"createdAt"');
      expect(conflictClause).toContain('"updatedAt"');

      const updateSetClause =
        updateOp.code?.match(/UPDATE "message" SET ([^']+) WHERE/)?.[1] || "";
      expect(updateSetClause).not.toContain('"createdAt"');
      expect(updateSetClause).toMatch(/"updatedAt" = COALESCE\(\$\d+::timestamptz, NOW\(\)\)/);
    });

    it("executes generated helpers: insert without createdAt, upsert preserving createdAt, update changing updatedAt, Date -> ISO string", async () => {
      const { code } = generatePostgresTableHelpers(
        messageEntity,
        [messageEntity],
        "@workspace/db",
      );

      // Execute compiled helper against an in-memory fake pg query function
      // that mimics Postgres returning Date objects for TIMESTAMPTZ columns.
      const rows = new Map<string, Record<string, unknown>>();
      const executedQueries: Array<{ sql: string; params: unknown[] }> = [];
      let clock = Date.parse("2026-01-01T00:00:00.000Z");
      const nextDate = () => new Date((clock += 1000));

      const fakeQuery = async (sql: string, params: unknown[] = []) => {
        executedQueries.push({ sql, params });

        if (sql.startsWith('INSERT INTO "message"')) {
          const isUpsert = sql.includes("ON CONFLICT");
          const [id, channelId, content, status, isEdited, createdAt, updatedAt, deletedAt] =
            params as [string, string, string, string | null, boolean | null, string | null, string | null, string | null];
          const existing = rows.get(id);
          if (isUpsert && existing) {
            // Preserve createdAt; refresh updatedAt when omitted
            const updated: Record<string, unknown> = {
              ...existing,
              channelId,
              content,
              status: status ?? "sent",
              isEdited: isEdited ?? false,
              updatedAt: updatedAt ? new Date(updatedAt) : nextDate(),
              deletedAt: deletedAt ? new Date(deletedAt) : null,
            };
            rows.set(id, updated);
            return { rows: [updated], rowCount: 1 };
          }
          const created: Record<string, unknown> = {
            id,
            channelId,
            content,
            status: status ?? "sent",
            isEdited: isEdited ?? false,
            createdAt: createdAt ? new Date(createdAt) : nextDate(),
            updatedAt: updatedAt ? new Date(updatedAt) : nextDate(),
            deletedAt: deletedAt ? new Date(deletedAt) : null,
          };
          rows.set(id, created);
          return { rows: [created], rowCount: 1 };
        }

        if (sql.startsWith('UPDATE "message"')) {
          const [id, channelId, content, status, isEdited, updatedAt, deletedAt] =
            params as [string, string, string, string | null, boolean | null, string | null, string | null];
          const existing = rows.get(id);
          if (!existing) return { rows: [], rowCount: 0 };
          // Notice createdAt is NOT in UPDATE SET, so it stays untouched
          const updated: Record<string, unknown> = {
            ...existing,
            channelId,
            content,
            status: status ?? existing.status,
            isEdited: isEdited ?? existing.isEdited,
            updatedAt: updatedAt ? new Date(updatedAt) : nextDate(),
            deletedAt: deletedAt ? new Date(deletedAt) : null,
          };
          rows.set(id, updated);
          return { rows: [updated], rowCount: 1 };
        }

        return { rows: [], rowCount: 0 };
      };

      const js = transpileTsToJs(code);
      const exportsObj: Record<string, (...args: unknown[]) => Promise<Record<string, unknown>>> = {};
      const mod = { exports: exportsObj };
      const fakeRequire = (id: string) => {
        if (id === "../connection") {
          return {
            query: fakeQuery,
            withTransaction: async (fn: (c: unknown) => unknown) => fn({}),
            isUuid: (s?: string | null) =>
              typeof s === "string" &&
              /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s),
            toValidUuid: (s: string) => s,
          };
        }
        if (id === "node:crypto") {
          return { randomUUID: () => "11111111-1111-4111-8111-111111111111" };
        }
        throw new Error(`Unexpected import: ${id}`);
      };
      new Function("exports", "require", "module", js)(exportsObj, fakeRequire, mod);

      // 1. Insert WITHOUT createdAt, updatedAt, status, isEdited
      const created = await mod.exports.createMessage!({
        channelId: "22222222-2222-4222-8222-222222222222",
        content: "hello",
      });
      expect(typeof created.createdAt).toBe("string");
      expect(typeof created.updatedAt).toBe("string");
      expect(created.deletedAt).toBeUndefined();
      expect(created.status).toBe("sent");
      expect(created.isEdited).toBe(false);
      expect(executedQueries[0]!.sql).toContain("COALESCE($");
      expect(executedQueries[0]!.sql).toContain("NOW()");
      expect(executedQueries[0]!.sql).not.toContain("DEFAULT)");

      const originalCreatedAt = created.createdAt;
      const originalUpdatedAt = created.updatedAt;

      // 2. Upsert existing row WITHOUT createdAt — must preserve createdAt
      const upsertSql = executedQueries.length;
      const upserted = await mod.exports.upsertMessage!({
        id: created.id,
        channelId: "22222222-2222-4222-8222-222222222222",
        content: "hello edited via upsert",
      });
      expect(executedQueries[upsertSql]!.sql.split("DO UPDATE SET")[1]).not.toContain('"createdAt"');
      expect(upserted.createdAt).toBe(originalCreatedAt);
      expect(upserted.content).toBe("hello edited via upsert");

      // 3. Update existing row WITHOUT updatedAt — must advance updatedAt & keep createdAt
      const updateSql = executedQueries.length;
      const updated = await mod.exports.updateMessage!(created.id, {
        channelId: "22222222-2222-4222-8222-222222222222",
        content: "hello edited via update",
      });
      expect(executedQueries[updateSql]!.sql).not.toContain('"createdAt"');
      expect(updated.createdAt).toBe(originalCreatedAt);
      expect(updated.updatedAt).not.toBe(originalUpdatedAt);
      expect(typeof updated.updatedAt).toBe("string");
    });
  });

  describe("Migration safety with NULL rows", () => {
    it("never emits hardcoded NOT NULL DEFAULT '' and handles NULLs safely on startup", async () => {
      const result = compilePostgresDatabase([messageEntity], []);
      const connCode = result.files.find((f) => f.filename === "connection.ts")!.content;
      const syncCode = result.files.find((f) => f.filename === "sync.ts")!.content;

      expect(connCode).not.toContain("NOT NULL DEFAULT ''");
      expect(syncCode).not.toContain("NOT NULL DEFAULT ''");
      expect(connCode).not.toContain("setTypeParser");
      expect(connCode).toContain("export async function runStartupMigrations");

      // Run the generated runStartupMigrations() against a mock Pool
      const queries: string[] = [];
      const warnings: string[] = [];
      const colState: Record<
        string,
        { is_nullable: string; column_default: string | null; nullCount: number }
      > = {
        "message.status": { is_nullable: "YES", column_default: null, nullCount: 2 },
        "message.createdAt": { is_nullable: "YES", column_default: null, nullCount: 3 },
        "message.updatedAt": { is_nullable: "YES", column_default: null, nullCount: 0 },
      };

      const fakePool = {
        on: vi.fn(),
        query: vi.fn(async (sql: string, params?: unknown[]) => {
          queries.push(sql);
          if (sql.includes("FROM information_schema.columns")) {
            const key = `${params?.[0]}.${params?.[1]}`;
            const st = colState[key];
            return { rows: st ? [{ is_nullable: st.is_nullable, column_default: st.column_default }] : [] };
          }
          const countMatch = sql.match(/FROM "([^"]+)" WHERE "([^"]+)" IS NULL/);
          if (sql.startsWith("SELECT COUNT") && countMatch) {
            const key = `${countMatch[1]}.${countMatch[2]}`;
            return { rows: [{ cnt: colState[key]?.nullCount ?? 0 }] };
          }
          const updateMatch = sql.match(/^UPDATE "([^"]+)" SET "([^"]+)" = .* WHERE "([^"]+)" IS NULL/);
          if (updateMatch) {
            const key = `${updateMatch[1]}.${updateMatch[2]}`;
            if (colState[key]) colState[key]!.nullCount = 0;
            return { rows: [], rowCount: 1 };
          }
          const defMatch = sql.match(/^ALTER TABLE "([^"]+)" ALTER COLUMN "([^"]+)" SET DEFAULT (.+)$/);
          if (defMatch) {
            const key = `${defMatch[1]}.${defMatch[2]}`;
            if (colState[key]) colState[key]!.column_default = defMatch[3]!;
            return { rows: [] };
          }
          const nnMatch = sql.match(/^ALTER TABLE "([^"]+)" ALTER COLUMN "([^"]+)" SET NOT NULL$/);
          if (nnMatch) {
            const key = `${nnMatch[1]}.${nnMatch[2]}`;
            if (colState[key]) colState[key]!.is_nullable = "NO";
            return { rows: [] };
          }
          return { rows: [] };
        }),
      };

      const js = transpileTsToJs(connCode);
      const exportsObj: Record<string, () => Promise<void>> = {};
      const mod = { exports: exportsObj };
      const fakeRequire = (id: string) => {
        if (id === "dotenv/config") return {};
        if (id === "pg") return { Pool: function () { return fakePool; } };
        if (id === "@workspace/logger") {
          return {
            logger: {
              debug: vi.fn(),
              info: vi.fn(),
              warn: (msg: string) => warnings.push(msg),
              error: vi.fn(),
            },
          };
        }
        if (id === "node:crypto") return {};
        throw new Error(`Unexpected import: ${id}`);
      };
      new Function("exports", "require", "module", js)(exportsObj, fakeRequire, mod);
      // Wait for the startup IIFE to finish (or call directly)
      await new Promise((r) => setTimeout(r, 20));
      queries.length = 0;
      warnings.length = 0;

      // Reset state and invoke runStartupMigrations explicitly so assertions are deterministic
      colState["message.status"] = { is_nullable: "YES", column_default: null, nullCount: 2 };
      colState["message.createdAt"] = { is_nullable: "YES", column_default: null, nullCount: 3 };
      colState["message.updatedAt"] = { is_nullable: "YES", column_default: null, nullCount: 0 };

      await mod.exports.runStartupMigrations!();

      // 1. Literal default (`status`): SET DEFAULT, backfill NULLs, SET NOT NULL
      expect(queries).toContain('ALTER TABLE "message" ALTER COLUMN "status" SET DEFAULT \'sent\'');
      expect(queries).toContain('UPDATE "message" SET "status" = \'sent\' WHERE "status" IS NULL');
      expect(queries).toContain('ALTER TABLE "message" ALTER COLUMN "status" SET NOT NULL');

      // 2. NOW() default WITH NULL rows (`createdAt`): SET DEFAULT, warn, DO NOT backfill or SET NOT NULL
      expect(queries).toContain('ALTER TABLE "message" ALTER COLUMN "createdAt" SET DEFAULT NOW()');
      expect(queries.some((q) => q.includes('UPDATE "message" SET "createdAt"'))).toBe(false);
      expect(queries).not.toContain('ALTER TABLE "message" ALTER COLUMN "createdAt" SET NOT NULL');
      expect(warnings.some((w) => w.includes('"message"."createdAt"') && w.includes("3"))).toBe(true);

      // 3. NOW() default WITH 0 NULL rows (`updatedAt`): SET DEFAULT, SET NOT NULL
      expect(queries).toContain('ALTER TABLE "message" ALTER COLUMN "updatedAt" SET DEFAULT NOW()');
      expect(queries).toContain('ALTER TABLE "message" ALTER COLUMN "updatedAt" SET NOT NULL');

      // 4. Re-running on an already-migrated DB is idempotent (no ALTERs or UPDATEs for message.status/updatedAt)
      queries.length = 0;
      warnings.length = 0;
      await mod.exports.runStartupMigrations!();
      expect(
        queries.some(
          (q) =>
            q.includes('"message"') &&
            q.includes('"status"') &&
            (q.startsWith("ALTER") || q.startsWith("UPDATE")),
        ),
      ).toBe(false);
      expect(
        queries.some(
          (q) =>
            q.includes('"message"') &&
            q.includes('"updatedAt"') &&
            (q.startsWith("ALTER") || q.startsWith("UPDATE")),
        ),
      ).toBe(false);
      // createdAt already has DEFAULT NOW(), so only the NULL check + warning repeats (never fabricates timestamps)
      expect(queries.some((q) => q.includes('SET DEFAULT NOW()') && q.includes('"createdAt"'))).toBe(false);
      expect(queries.some((q) => q.includes('UPDATE "message" SET "createdAt"'))).toBe(false);
    });
  });
});
