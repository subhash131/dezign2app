// @vitest-environment node
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import crypto from "node:crypto";
import {
  toTableName,
  toVarName,
  toPascalCase,
  toPascalServiceName,
  toFolderName,
  toSingular,
  toPlural,
  hasSingularPluralTableCollision,
  isUuid,
  toValidUuid,
  cleanUnusedImports,
} from "../utils";
import { generateConnectionFile } from "../databases/postgres/templates";
import { compileDatabaseNodes } from "../compileDatabaseNodes";
import { generateEntitiesModule } from "../generators/typesGenerator/entitiesGenerator";
import { generateTypesPackage } from "../generators/typesGenerator";
import { collectReferencedRequestHeaders } from "../generators/routeGenerator/pipeline/headerCollector";
import { renderPipeline } from "../generators/routeGenerator/pipeline";
import {
  coerceInlineValueForType,
  adaptInlineValueOnTypeChange,
} from "../variableValueUtils";
import { isPluralOrCollectionName } from "../webClients/nextjs/v16/storeActionResolver";
import { generateZustandStore, toPascalCase as toStorePascalCase } from "../webClients/nextjs/v16/storeGenerators";
import { generatePageAndComponentFiles } from "../webClients/nextjs/v16/pageFileGenerator";
import { generateSimpleButtonEventTemplate } from "../webClients/nextjs/v16/event-generators/templates/simpleButtonEventTemplate";
import {
  BETTER_AUTH_TABLE_DEFINITIONS,
  type BackendNode,
  type BackendEdge,
  type Endpoint,
  type PipelineStep,
  type GlobalStoreDefinition,
  type PageInfo,
  type StoreActionBinding,
  type FrontendActionStepDraft,
} from "@workspace/canvas";

describe("Compiler Property Tests (Historical Bug Fixes & Implicit Invariants)", () => {
  // Commits 471c7a72, 8e4061cb, and toSingular/toPlural invariant + prototype safety
  it("toTableName produces valid whitespace-free SQL identifiers and is idempotent", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), (raw) => {
        const t1 = toTableName(raw);
        const t2 = toTableName(t1);
        expect(/^[a-z_][a-z0-9_]*$/.test(t1)).toBe(true);
        expect(t1).not.toMatch(/\s/);
        expect(t2).toBe(t1);
      }),
      { numRuns: 400 },
    );
  });

  it("toSingular(toPlural(w)) === w for unambiguous alpha singular nouns and handles Object.prototype keys safely", () => {
    // Excludes words ending in -s/-z/-x/-sh/-ch(+e?) ("axe"->"axes"->"ax", "cache"->"caches"->"cach"),
    // irregulars ("data","media"), and stems whose +s is a singular-s word ("len"->"lens", "ga"->"gas", "new"->"news").
    const singularSCollisions = new Set(["len", "bu", "ga", "new", "plu", "minu", "thu", "axi", "iri", "bia", "alia", "canva", "atla", "bonu", "viru", "genu", "redi"]);
    const alphaWord = fc
      .stringMatching(/^[a-z]{3,12}$/)
      .filter(
        (w) =>
          !w.endsWith("s") &&
          !w.endsWith("z") &&
          !w.endsWith("x") &&
          !w.endsWith("ie") &&
          !/(?:s|z|x|sh|ch)e?$/i.test(w) &&
          !singularSCollisions.has(w) &&
          !["data", "media", "species", "series", "bus", "gas", "news", "lens"].includes(w),
      );

    fc.assert(
      fc.property(alphaWord, (w) => {
        const plural = toPlural(w);
        const back = toSingular(plural);
        expect(back.toLowerCase()).toBe(w.toLowerCase());
      }),
      { numRuns: 400 },
    );

    expect(toSingular(toPlural("status"))).toBe("status");
    expect(toSingular(toPlural("process"))).toBe("process");
    expect(toSingular(toPlural("cookie"))).toBe("cookie");
    expect(toSingular(toPlural("menu"))).toBe("menu");
    expect(toSingular(toPlural("category"))).toBe("category");

    for (const protoKey of ["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"]) {
      expect(() => toSingular(protoKey)).not.toThrow();
      expect(() => toPlural(protoKey)).not.toThrow();
    }
  });

  // Commit 8e4061cb & 4a4d3b7f: singular/plural table collision suppression & single canonical helper file
  it("suppresses shadowing Plural=Singular aliases and emits 1 canonical helper per table when singular and plural tables collide", () => {
    const baseNounArb = fc.constantFrom("user", "order", "item", "product", "comment");
    fc.assert(
      fc.property(baseNounArb, (base) => {
        const plural = toPlural(base);
        const n1: BackendNode = {
          id: "e1",
          type: "entity",
          fractionalIndex: "a0",
          position: { x: 0, y: 0 },
          data: { label: base, tableName: base, columns: [{ name: "id", type: "uuid", isPrimary: true }] },
        };
        const n2: BackendNode = {
          id: "e2",
          type: "entity",
          fractionalIndex: "a1",
          position: { x: 100, y: 0 },
          data: { label: plural, tableName: plural, columns: [{ name: "id", type: "uuid", isPrimary: true }] },
        };
        const db: BackendNode = {
          id: "db1",
          type: "database",
          fractionalIndex: "a2",
          position: { x: 0, y: -100 },
          data: { label: "DB", dbEngine: "sqlite" },
        };
        const edges: BackendEdge[] = [
          { id: "ed1", source: "db1", target: "e1", type: "database-connection", fractionalIndex: "a0" },
          { id: "ed2", source: "db1", target: "e2", type: "database-connection", fractionalIndex: "a1" },
        ];

        expect(hasSingularPluralTableCollision(base, [n1, n2])).toBe(true);
        const entitiesCode = generateEntitiesModule([n1, n2], new Set([toPascalCase(base), toPascalCase(plural)]));
        expect(entitiesCode).not.toMatch(new RegExp(`export type ${toPascalCase(plural)}\\s*=\\s*${toPascalCase(base)};`));

        const compiledDb = compileDatabaseNodes([db, n1, n2], edges);
        const helperFiles = compiledDb.files.filter((f) => f.filename.startsWith("helpers/"));
        const baseHelperCount = helperFiles.filter((f) => f.filename === `helpers/${toVarName(base)}.ts`).length;
        const pluralHelperCount = helperFiles.filter((f) => f.filename === `helpers/${toVarName(plural)}.ts`).length;
        expect(baseHelperCount).toBeLessThanOrEqual(1);
        expect(pluralHelperCount).toBeLessThanOrEqual(1);
      }),
      { numRuns: 20 },
    );
  });

  // Commits f9290758 & UUID parity proof
  it("compile-time toValidUuid and Postgres runtime toValidUuid agree byte-for-byte, and isUuid agrees on Nil/v1-v8 UUIDs", () => {
    const connCode = generateConnectionFile("db", "DATABASE_URL", {});
    const isUuidMatch = connCode.match(/export function isUuid[\s\S]*?\n\}/)![0]
      .replace("export function isUuid(id?: string | null): boolean", "function isUuid(id)");
    const toValidUuidMatch = connCode.match(/export function toValidUuid[\s\S]*?\n\}/)![0]
      .replace("export function toValidUuid(id?: string | null): string", "function toValidUuid(id)")
      .replace(/hash\[6\]!/g, "hash[6]")
      .replace(/hash\[8\]!/g, "hash[8]");

    const pgIsUuid = new Function(`${isUuidMatch}\nreturn isUuid;`)();
    const pgToValidUuid = new Function("crypto", `${isUuidMatch}\n${toValidUuidMatch}\nreturn toValidUuid;`)(crypto);

    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 40 }), (s) => {
        const compiledUuid = toValidUuid(s);
        expect(isUuid(compiledUuid)).toBe(true);
        expect(toValidUuid(compiledUuid)).toBe(compiledUuid);
        if (!isUuid(s)) {
          expect(pgToValidUuid(s)).toBe(compiledUuid);
        }
      }),
      { numRuns: 200 },
    );

    for (const edgeUuid of [
      "00000000-0000-0000-0000-000000000000",
      "01936b3a-7f20-7000-8000-000000000001",
      "550e8400-e29b-41d4-a716-446655440000",
    ]) {
      expect(pgIsUuid(edgeUuid)).toBe(isUuid(edgeUuid));
    }
  });

  // Commits 194347f0, 2d2fa791, 52f5e316: Better Auth schema timestamp fidelity
  it("Better Auth table definitions enforce strict timestamp nullability and plugin column rules", () => {
    const coreTables = new Set(["user", "session", "account", "verification"]);
    const createdAtOnlyTables = new Set(["organization", "member", "invitation", "passkey"]);
    const noTimestampTables = new Set(["team", "teamMember", "jwks", "twoFactor", "rateLimit"]);

    for (const def of BETTER_AUTH_TABLE_DEFINITIONS) {
      const cols = def.defaultColumns || [];
      const createdCol = cols.find((c) => c.name === "createdAt");
      const updatedCol = cols.find((c) => c.name === "updatedAt");
      if (coreTables.has(def.name)) {
        if (createdCol) expect(Boolean(createdCol.isNotNull)).toBe(false);
        if (updatedCol) expect(Boolean(updatedCol.isNotNull)).toBe(false);
      } else if (createdAtOnlyTables.has(def.name)) {
        expect(createdCol).toBeDefined();
        expect(updatedCol).toBeUndefined();
      } else if (noTimestampTables.has(def.name)) {
        expect(createdCol).toBeUndefined();
        expect(updatedCol).toBeUndefined();
      }
      if (def.name === "jwks") {
        const expCol = cols.find((c) => c.name === "expiresAt");
        expect(Boolean(expCol?.isNotNull)).toBe(false);
      }
    }
  });

  // Commits cd2815d3, f09d4c31, a288f467: @workspace/types barrel never emits export * across routes
  it("generateTypesPackage never emits wildcard export * from route modules and keeps toPascalServiceName deterministic", () => {
    const svcLabels = fc.array(fc.constantFrom("AI", "AI Service", "OAuth2", "UserService", "billing"), { minLength: 1, maxLength: 4 });
    fc.assert(
      fc.property(svcLabels, (labels) => {
        const nodes: BackendNode[] = labels.map((label, idx) => ({
          id: `srv-${idx}`,
          type: "service",
          fractionalIndex: `a${idx}`,
          position: { x: idx * 100, y: 0 },
          data: { label },
        }));
        const endpoints: (Endpoint & { nodeId: string })[] = labels.map((_, idx) => ({
          id: `ep-${idx}`,
          nodeId: `srv-${idx}`,
          name: "/status",
          type: "GET",
          pipelineSteps: [],
        }));
        const files = generateTypesPackage(nodes, endpoints, [], undefined, []);
        const rootIndex = files.find((f) => f.filename === "index.ts" || f.filename === "src/index.ts")?.content ?? "";
        const routeFiles = files.filter((f) => f.filename.startsWith("src/") && f.filename.endsWith(".ts"));
        expect(routeFiles.length).toBeGreaterThan(0);
        // No wildcard re-exports from service route folders
        expect(rootIndex).not.toMatch(/export\s+\*\s+from\s+"\.\/[^"]*\/[^"]*"/);
        for (const l of labels) {
          expect(toPascalServiceName(l)).toBe(toPascalCase(toFolderName(l)));
        }
      }),
      { numRuns: 30 },
    );
  });

  // Commits 0164687e, 34b2c512: collectReferencedRequestHeaders recursively collects lowercased headers
  it("collectReferencedRequestHeaders recursively collects lowercased req_headers across nested branches and unbound auth_verify", () => {
    const headerNameArb = fc.stringMatching(/^[A-Za-z][A-Za-z0-9-]{2,12}$/);
    fc.assert(
      fc.property(headerNameArb, headerNameArb, (h1, h2) => {
        const steps: PipelineStep[] = [
          {
            id: "cond-1",
            name: "cond",
            type: "condition",
            thenSteps: [
              { id: "v1", name: "v1", type: "variable", inputBindings: [{ argName: "x", source: { kind: "req_headers", field: h1 } }] },
            ],
            elseSteps: [
              {
                id: "tc-1",
                name: "tc",
                type: "try_catch",
                trySteps: [{ id: "a1", name: "auth", type: "auth_verify", inputBindings: [] }],
                catchSteps: [{ id: "v2", name: "v2", type: "variable", inputBindings: [{ argName: "y", source: { kind: "req_headers", field: h2 } }] }],
              },
            ],
          },
        ];
        const collected = collectReferencedRequestHeaders(steps);
        expect(collected).toContain(h1.toLowerCase());
        expect(collected).toContain(h2.toLowerCase());
        expect(collected).toContain("authorization");
      }),
      { numRuns: 100 },
    );
  });

  // Commit cfaae448: pipeline variable disambiguation avoids TS2451 redeclarations & reserved handler params
  it("renderPipeline never emits duplicate const/let declarations for colliding step outputVariables", () => {
    const varArb = fc.constantFrom("result", "req", "res", "data", "item");
    fc.assert(
      fc.property(varArb, fc.integer({ min: 2, max: 5 }), (varName, count) => {
        const steps: PipelineStep[] = Array.from({ length: count }, (_, i) => ({
          id: `st-${i}`,
          name: `step_${i}`,
          type: "variable",
          variableOperation: "declare",
          variableDataType: "string",
          outputVariable: varName,
          inputBindings: [{ argName: "value", source: { kind: "inline", value: `v${i}` } }],
        }));
        const code = renderPipeline(steps, "body").join("\n");

        const declMatches = Array.from(code.matchAll(/\b(?:const|let)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\b/g)).map((m) => m[1]);
        expect(new Set(declMatches).size).toBe(declMatches.length);
        expect(declMatches).not.toContain("req");
        expect(declMatches).not.toContain("res");
      }),
      { numRuns: 50 },
    );
  });

  // Commit c09216bf: variable inline coercion & type adaptation invariants
  it("coerceInlineValueForType preserves template strings and partial numeric inputs while coercing literals", () => {
    fc.assert(
      fc.property(fc.integer({ min: -10000, max: 10000 }), (n) => {
        expect(coerceInlineValueForType(String(n), "number")).toBe(n);
      }),
      { numRuns: 100 },
    );
    expect(coerceInlineValueForType("1.", "number")).toBe("1.");
    expect(coerceInlineValueForType("-", "number")).toBe("-");
    expect(coerceInlineValueForType("true", "boolean")).toBe(true);
    expect(coerceInlineValueForType("false", "boolean")).toBe(false);
    expect(coerceInlineValueForType("${userId}", "string")).toBe("${userId}");
    expect(adaptInlineValueOnTypeChange("", "string", "number")).toBe(0);
    expect(adaptInlineValueOnTypeChange("", "string", "boolean")).toBe(false);
  });

  // Commits 3ae426a2, 08e11f87: plural/collection heuristic excludes singular -ss/-us/-is/-as/-ness
  it("isPluralOrCollectionName never misclassifies singular -ss/-us/-is/-as/-ness words as collections", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("status", "address", "alias", "business", "darkness", "progress", "access", "redis"),
        (singular) => {
          expect(isPluralOrCollectionName(singular)).toBe(false);
        },
      ),
      { numRuns: 20 },
    );
  });

  // Commits a00af2a1, 5b89b477: zero undeclared resData when hasApiUrl is false & single executeApiAction
  it("generateSimpleButtonEventComponent never references undeclared resData when hasApiUrl is false", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-zA-Z]{3,10}$/), (storeField) => {
        const storeActionBinding: StoreActionBinding = {
          storeNodeId: "st1",
          storeName: "appStore",
          actionName: `set${toPascalCase(storeField)}`,
          actionType: "set",
          targetFieldName: storeField,
          updateSource: "response",
        };
        const actionSteps: FrontendActionStepDraft[] = [
          {
            id: "s1",
            order: 0,
            type: "state_mutation",
            stateStoreNodeId: "st1",
            stateKey: storeField,
            stateValueSource: { kind: "prev_response", stepId: "api-1", fieldPath: storeField },
          },
        ];
        const code = generateSimpleButtonEventTemplate({
          componentName: "BtnAction",
          eventName: "Click",
          eventType: "onClick",
          url: "#",
          upperMethod: "POST",
          requireAuth: false,
          typeDefs: [],
          storeActionBinding,
          actionSteps,
        });
        expect(code).not.toMatch(/\bresData\b/);
      }),
      { numRuns: 30 },
    );
  });

  // Commit b1463cd4 + unmountCleanup store hook parity fix
  it("generateZustandStore hook name matches pageFileGenerator unmountCleanup hook name across hyphen/underscore/space store names", () => {
    const storeNameArb = fc.stringMatching(/^[a-zA-Z][a-zA-Z0-9_-]{2,14}$/).filter((s) => !s.endsWith("-") && !s.endsWith("_"));
    fc.assert(
      fc.property(storeNameArb, (storeName) => {
        const storeDef: GlobalStoreDefinition = {
          id: "st1",
          name: storeName,
          fields: [{ id: "f1", name: "count", type: "number", defaultValue: "0", actions: ["reset"] }],
          actions: [],
        };
        const storeCode = generateZustandStore(storeDef).content;
        const exportedHook = storeCode.match(/export const (use[A-Za-z0-9_]+Store)\b/)?.[1];
        expect(exportedHook).toBeDefined();
        expect(`use${toStorePascalCase(storeName.replace(/Store$/i, ""))}Store`).toBe(exportedHook);

        const pageNode: BackendNode = {
          id: "p1",
          type: "webPage",
          fractionalIndex: "a0",
          position: { x: 0, y: 0 },
          data: {
            label: "Home",
            route: "/",
            unmountCleanup: {
              enabled: true,
              resetStoreIds: ["st1"],
              resetFields: [{ storeId: "st1", storeName, fieldId: "f1", fieldName: "count" }],
            },
          },
        };
        const stNode: BackendNode = {
          id: "st1",
          type: "state_store",
          fractionalIndex: "a1",
          position: { x: 0, y: 0 },
          data: { storeName, label: storeName, fields: [{ id: "f1", name: "count", type: "number", defaultValue: "0" }] },
        };
        const pagesInfo: PageInfo[] = [
          {
            nodeId: pageNode.id,
            label: "Home",
            slug: "home",
            routePath: "/",
            componentName: "HomePage",
            isRoot: true,
            routeGroup: "public",
            routeGroupPath: "(public)",
            realtimeConnections: [],
          },
        ];
        const res = generatePageAndComponentFiles({
          webClientNodes: [pageNode],
          allNodes: [pageNode, stNode],
          allEdges: [],
          endpoints: [],
          pagesInfo,
        });
        const pageFile = res.pageFiles.find((f) => f.filename.endsWith("page.tsx"))?.content ?? "";
        expect(pageFile).toContain(exportedHook!);
      }),
      { numRuns: 40 },
    );
  });

  // cleanUnusedImports preserves used identifiers, strips unused ones, and is idempotent
  it("cleanUnusedImports is idempotent and preserves referenced symbols", () => {
    fc.assert(
      fc.property(fc.boolean(), fc.boolean(), (useA, useB) => {
        const body = [useA ? "const x = A();" : "", useB ? "const y = B();" : ""].filter(Boolean).join("\n");
        const src = `import { A, B, UnusedC } from "./mod";\n${body}\n`;
        const once = cleanUnusedImports(src);
        const twice = cleanUnusedImports(once);
        expect(twice).toBe(once);
        expect(once).not.toContain("UnusedC");
        if (useA) expect(once).toContain("A");
        if (useB) expect(once).toContain("B");
      }),
      { numRuns: 20 },
    );
  });
});
