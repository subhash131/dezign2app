import { BackendNode, BackendEdge } from "@/types/canvas";
import {
  CompiledDatabaseResult,
  CompiledDatabasePackage,
  CompiledFile,
  ReusableFunction,
  CanvasDatabaseNodeData,
} from "@workspace/canvas/types";
import {
  BETTER_AUTH_TABLE_DEFINITIONS,
  isBetterAuthTableRequired,
  PAYMENTS_SUBSCRIPTION_TABLE_DEFINITION,
  PAYMENTS_WEBHOOK_EVENT_TABLE_DEFINITION,
  PAYMENTS_ORDER_TABLE_DEFINITION,
  PAYMENTS_LICENSE_TABLE_DEFINITION,
  PAYMENTS_CREDIT_ACCOUNT_TABLE_DEFINITION,
  PAYMENTS_CREDIT_LEDGER_TABLE_DEFINITION,
  PaymentsTableDefinition,
  EMAIL_MESSAGE_TABLE_DEFINITION,
  EMAIL_ATTACHMENT_TABLE_DEFINITION,
  EMAIL_WEBHOOK_EVENT_TABLE_DEFINITION,
  EmailTableDefinition,
  CanvasEntityColumn,
} from "@workspace/canvas";
import {
  toTableName,
  toVarName,
  toSingular,
  toPlural,
  normalizeDbEngine,
  toDbFolderBase,
  resolveMasterEntityNode,
} from "./utils";
import { compileRawSqliteDatabase } from "./databases/sqlite/raw";
import { compilePostgresDatabase } from "./databases/postgres";
import { compileMysqlDatabase } from "./databases/mysql";
import { compileConvexDatabase } from "./databases/convex";
import { generateCentralDbTest } from "./generators/databaseTestGenerator";
import { PersonaSeed } from "./types/testPersona";

/**
 * Resolves a unique, clean folder name for a database package under packages/db/.
 */
function resolveDbFolderName(dbNode: BackendNode, existingFolders: Set<string>): string {
  const base = toDbFolderBase(
    dbNode.data?.label,
    dbNode.data?.dbEngine || dbNode.data?.provider || dbNode.data?.dbType,
    dbNode.id,
  );
  let folder = base || "db";
  let counter = 1;
  while (existingFolders.has(folder)) {
    counter++;
    folder = `${base}-${counter}`;
  }
  existingFolders.add(folder);
  return folder;
}

/**
 * Compiles database nodes into modular packages under packages/db/ (or packages/db for single database).
 * Supports database isolation (shared DB, DB-per-service, polyglot persistence with Postgres, MySQL, Convex, SQLite).
 */
export function compileDatabaseNodes(
  allNodes: BackendNode[],
  allEdges: BackendEdge[],
  personas: PersonaSeed[] = [],
): CompiledDatabaseResult {
  const entityNodes = allNodes.filter(
    (n) => n.type === "entity" || n.type === "db_ref",
  );

  let effectiveNodes = [...allNodes];

  // 1. Find Auth nodes
  const allAuthNodes = allNodes.filter((n) => n.type === "auth");
  const connectedAuthNodes = allAuthNodes.filter((n) => {
    const hasEdge = allEdges.some((e) => {
      if (e.source !== n.id && e.target !== n.id) return false;
      const otherId = e.source === n.id ? e.target : e.source;
      const other = allNodes.find((o) => o.id === otherId);
      return (
        other &&
        (other.type === "webApp" ||
          other.type === "webPage" ||
          other.type === "service" ||
          other.type === "database" ||
          other.type === "entity" ||
          other.type === "db_ref")
      );
    });
    const hasRef = allNodes.some((other) => other.data?.authNodeId === n.id);
    return hasEdge || hasRef;
  });

  const dbNodes = allNodes.filter(
    (n) => n.type === "database" && n.data?.dbEngine !== "redis",
  );

  // 2. Synthesize BetterAuth tables if auth nodes exist
  const effectiveAuthNodes = connectedAuthNodes.length > 0 ? connectedAuthNodes : allAuthNodes;
  if (effectiveAuthNodes.length > 0) {
    const existingEntityNames = new Set<string>();
    entityNodes.forEach((n) => {
      const resolved = resolveMasterEntityNode(n, allNodes);
      const raw = resolved.data?.label || resolved.data?.tableName || resolved.data?.tableRef || "";
      if (!raw) return;
      const clean = toTableName(raw);
      existingEntityNames.add(clean.toLowerCase());
      existingEntityNames.add(toSingular(clean).toLowerCase());
      existingEntityNames.add(toPlural(clean).toLowerCase());
      existingEntityNames.add(raw.toLowerCase());
    });

    const syntheticEntities: BackendNode[] = [];

    effectiveAuthNodes.forEach((authNode) => {
      const enabledPlugins: string[] =
        authNode.data?.plugins || ["bearer", "admin", "organization", "jwt"];
      const isOrgEnabled: boolean =
        authNode.data?.organization?.enabled ?? true;

      const authNodeId = authNode.id || authNode.nodeId;
      // Find if authNode is connected to a specific DB node
      const authDbEdge = allEdges.find(
        (e) =>
          ((e.source === authNode.id || e.source === authNodeId) &&
            dbNodes.some((d) => d.id === e.target || d.nodeId === e.target)) ||
          ((e.target === authNode.id || e.target === authNodeId) &&
            dbNodes.some((d) => d.id === e.source || d.nodeId === e.source)),
      );
      const targetDbId = authDbEdge
        ? authDbEdge.source === authNode.id || authDbEdge.source === authNodeId
          ? authDbEdge.target
          : authDbEdge.source
        : (authNode.data?.databaseId || dbNodes[0]?.id || dbNodes[0]?.nodeId);
      const targetDbNode = dbNodes.find((d) => (d.id || d.nodeId) === targetDbId);
      const targetEngine = targetDbNode?.data?.dbEngine || "postgres";

      // Backfill missing required columns on pre-existing canvas entities
      BETTER_AUTH_TABLE_DEFINITIONS.forEach((def) => {
        if (
          !isBetterAuthTableRequired(def, {
            isOrgEnabled,
            enabledPlugins,
            providers: authNode.data?.providers,
            tableMappings: authNode.data?.tableMappings,
          })
        ) {
          return;
        }

        const isExactDefMatch = (n: BackendNode) => {
          const raw = (n.data?.label || n.data?.tableName || n.data?.tableRef || "").trim();
          if (!raw) return false;
          const normRaw = raw.toLowerCase().replace(/[-_\s]/g, "");
          const normDef = def.name.toLowerCase().replace(/[-_\s]/g, "");
          if (normRaw === normDef) return true;
          const cleanRaw = toTableName(raw).replace(/[-_\s]/g, "");
          const cleanDef = toTableName(def.name).replace(/[-_\s]/g, "");
          return cleanRaw === cleanDef;
        };
        const existingEntity =
          entityNodes.find(isExactDefMatch) ||
          entityNodes.find((n) => {
            const raw = (n.data?.label || n.data?.tableName || n.data?.tableRef || "").trim();
            if (!raw) return false;
            const normRaw = raw.toLowerCase().replace(/[-_\s]/g, "");
            const normDef = def.name.toLowerCase().replace(/[-_\s]/g, "");
            return toSingular(normRaw) === normDef || toPlural(normRaw) === normDef;
          });

        if (existingEntity) {
          const existingCols: CanvasEntityColumn[] = existingEntity.data?.columns || [];
          let hasColChanges = false;
          // Deduplicate columns by case-insensitive name to prevent duplicate columns
          const seenColNames = new Set<string>();
          const dedupedExistingCols = existingCols.filter((c: CanvasEntityColumn) => {
            const lower = (c.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
            if (!lower) return false;
            if (seenColNames.has(lower)) {
              hasColChanges = true;
              return false;
            }
            seenColNames.add(lower);
            return true;
          });

          // Filter out timestamps not expected on this Better Auth table (e.g. updatedAt on org plugin tables, or any timestamps on rateLimit),
          // and ensure any expected timestamps are nullable (strip isNotNull: true).
          const expectedNames = new Set(def.defaultColumns.map((c) => (c.name || "").toLowerCase()));
          const filteredCols = dedupedExistingCols
            .filter((c: CanvasEntityColumn) => {
              const n = (c.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
              if (n === "createdat" || n === "updatedat") {
                const canonicalName = n === "createdat" ? "createdAt" : "updatedAt";
                const inDef = expectedNames.has(canonicalName.toLowerCase());
                if (!inDef || c.name !== canonicalName) {
                  hasColChanges = true;
                  return false;
                }
              }
              return true;
            })
            .map((c: CanvasEntityColumn) => {
              const n = (c.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
              if ((n === "createdat" || n === "updatedat") && c.isNotNull === true) {
                hasColChanges = true;
                const { isNotNull: _, ...rest } = c;
                return rest as CanvasEntityColumn;
              }
              return c;
            });
          const repairedCols: CanvasEntityColumn[] = filteredCols.map((c: CanvasEntityColumn) => {
            const defCol = def.defaultColumns.find(
              (dc) => (dc.name || "").toLowerCase() === (c.name || "").toLowerCase(),
            );
            if (!defCol) return c;
            let colChanged = false;
            const updated: CanvasEntityColumn = { ...c };
            if (defCol.isPrimaryKey && !updated.isPrimaryKey) {
              updated.isPrimaryKey = true;
              colChanged = true;
            }
            if (defCol.isNotNull && !updated.isNotNull) {
              updated.isNotNull = true;
              colChanged = true;
            }
            // Do NOT mark columns as non-nullable if the definition does not require it (e.g. createdAt/updatedAt),
            // preventing Better Auth SCHEMA_MISMATCH (unexpected-required-column) errors.
            if (!defCol.isNotNull && !defCol.isPrimaryKey && updated.isNotNull) {
              delete updated.isNotNull;
              colChanged = true;
            }
            if (defCol.isUnique && !updated.isUnique) {
              updated.isUnique = true;
              colChanged = true;
            }
            if (defCol.isForeignKey && !updated.isForeignKey) {
              updated.isForeignKey = true;
              updated.references = defCol.references;
              colChanged = true;
            }
            if (
              targetEngine.toLowerCase() !== "sqlite" &&
              defCol.type &&
              (defCol.isPrimaryKey || defCol.isForeignKey || defCol.name.toLowerCase() === "id") &&
              updated.type !== defCol.type
            ) {
              updated.type = defCol.type;
              colChanged = true;
            }
            if (colChanged) hasColChanges = true;
            return updated;
          });

          const existingColNames = new Set(
            repairedCols.map((c: { name?: string }) => (c.name || "").toLowerCase()),
          );
          const missingCols = def.defaultColumns.filter(
            (dc) => !existingColNames.has((dc.name || "").toLowerCase()),
          );
          const existingIdxs = existingEntity.data?.indexes || [];
          const missingIdxs = (def.defaultIndexes || []).filter(
            (reqIdx) => !existingIdxs.some((idx: { name?: string; columns?: string }) =>
              (idx.name || "").toLowerCase() === reqIdx.name.toLowerCase() ||
              (idx.columns || "").replace(/\s+/g, "").toLowerCase() === reqIdx.columns.replace(/\s+/g, "").toLowerCase()
            )
          );

          if (hasColChanges || missingCols.length > 0 || missingIdxs.length > 0) {
            existingEntity.data = {
              ...existingEntity.data,
              columns: missingCols.length > 0 ? [...repairedCols, ...missingCols] : repairedCols,
              indexes: missingIdxs.length > 0 ? [...existingIdxs, ...missingIdxs] : existingIdxs,
            };
          }
        }
      });

      const neededDefs = BETTER_AUTH_TABLE_DEFINITIONS.filter(
        (def) =>
          isBetterAuthTableRequired(def, {
            isOrgEnabled,
            enabledPlugins,
            providers: authNode.data?.providers,
            tableMappings: authNode.data?.tableMappings,
          }) &&
          !existingEntityNames.has(def.name.toLowerCase()) &&
          !existingEntityNames.has(toSingular(def.name).toLowerCase()) &&
          !existingEntityNames.has(toPlural(def.name).toLowerCase()) &&
          !syntheticEntities.some(
            (s) => s.data?.label?.toLowerCase() === def.name.toLowerCase(),
          ),
      );

      neededDefs.forEach((def) => {
        const resolvedCols = targetEngine.toLowerCase() === "sqlite"
          ? def.defaultColumns.map((c) => c.type === "UUID" ? { ...c, type: "TEXT" } : c)
          : def.defaultColumns;
        syntheticEntities.push({
          id: `synthetic-auth-${def.key}`,
          type: "entity",
          fractionalIndex: "a0",
          position: { x: 0, y: 0 },
          data: {
            label: def.name,
            description: def.description,
            columns: resolvedCols,
            indexes: def.defaultIndexes ? [...def.defaultIndexes] : [],
            databaseId: targetDbId,
          },
        });
      });
    });

    if (syntheticEntities.length > 0) {
      effectiveNodes = [...effectiveNodes, ...syntheticEntities];
    }
  }

  // 2.5 Synthesize or enrich Subscription/User and Email/Mailbox tables
  const ensureIntegrationTable = (
    def: PaymentsTableDefinition | EmailTableDefinition,
    aliases: string[],
    allowSynthesize: boolean,
    syntheticPrefix: string,
  ) => {
    const aliasSet = new Set(aliases.map((a) => a.toLowerCase()));
    const existingEntity = effectiveNodes.find((n) => {
      if (n.type !== "entity" && n.type !== "db_ref") return false;
      const lbl = (n.data?.label || "").toLowerCase();
      return aliasSet.has(lbl);
    });

    if (existingEntity) {
      const existingCols = existingEntity.data?.columns || [];
      const existingColNames = new Set(
        existingCols.map((c: { name?: string }) => (c.name || "").toLowerCase()),
      );
      const missingRequiredCols = def.defaultColumns.filter(
        (dc) => !existingColNames.has((dc.name || "").toLowerCase()),
      );
      const existingIdxs = existingEntity.data?.indexes || [];
      const missingIdxs = (def.defaultIndexes || []).filter(
        (reqIdx) =>
          !existingIdxs.some(
            (idx: { name?: string; columns?: string }) =>
              (idx.name || "").toLowerCase() === reqIdx.name.toLowerCase() ||
              (idx.columns || "").replace(/\s+/g, "").toLowerCase() ===
                reqIdx.columns.replace(/\s+/g, "").toLowerCase(),
          ),
      );
      if (missingRequiredCols.length > 0 || missingIdxs.length > 0) {
        existingEntity.data = {
          ...existingEntity.data,
          columns:
            missingRequiredCols.length > 0
              ? [...existingCols, ...missingRequiredCols]
              : existingCols,
          indexes:
            missingIdxs.length > 0
              ? [...existingIdxs, ...missingIdxs]
              : existingIdxs,
        };
      }
    } else if (allowSynthesize) {
      const targetDbId = dbNodes[0]?.id || dbNodes[0]?.nodeId;
      const targetDbNode = dbNodes.find((d) => (d.id || d.nodeId) === targetDbId);
      const targetEngine = targetDbNode?.data?.dbEngine || "postgres";
      const resolvedCols =
        targetEngine.toLowerCase() === "sqlite"
          ? def.defaultColumns.map((c) =>
              c.type === "UUID" ? { ...c, type: "TEXT" } : c,
            )
          : def.defaultColumns;
      effectiveNodes = [
        ...effectiveNodes,
        {
          id: `${syntheticPrefix}-${def.name}`,
          type: "entity",
          fractionalIndex: "a0",
          position: { x: 0, y: 0 },
          data: {
            label: def.name,
            description: def.description,
            columns: resolvedCols,
            indexes: def.defaultIndexes ? [...def.defaultIndexes] : [],
            databaseId: targetDbId,
          },
        },
      ];
    }
  };

  const paymentsNodes = allNodes.filter((n) => n.type === "payments");
  const hasPayments = paymentsNodes.length > 0 || connectedAuthNodes.some((a) => Boolean(a.data?.paymentsPlugin));
  if (hasPayments) {
    // Ensure User entity has plan and creemCustomerId columns (preferring exact "user" over "users")
    const userEntity =
      effectiveNodes.find((n) => {
        if (n.type !== "entity" && n.type !== "db_ref") return false;
        const lbl = (n.data?.label || n.data?.tableRef || "").toLowerCase();
        return lbl === "user";
      }) ||
      effectiveNodes.find((n) => {
        if (n.type !== "entity" && n.type !== "db_ref") return false;
        const lbl = (n.data?.label || n.data?.tableRef || "").toLowerCase();
        return lbl === "users";
      });
    if (userEntity) {
      const existingCols = userEntity.data?.columns || [];
      const existingColNames = new Set(existingCols.map((c: { name?: string }) => (c.name || "").toLowerCase()));
      const paymentUserCols = [
        { name: "plan", type: "string" },
        { name: "creemCustomerId", type: "string" },
      ];
      const missing = paymentUserCols.filter((pc) => !existingColNames.has(pc.name.toLowerCase()));
      if (missing.length > 0) {
        userEntity.data = {
          ...userEntity.data,
          columns: [...existingCols, ...missing],
        };
      }
    }

    const hasPaymentsNodes = paymentsNodes.length > 0;
    const anyTransactions = paymentsNodes.some(
      (p) =>
        p.data?.capabilities?.transactions !== false ||
        (p.data?.plans || []).some((pl) => pl.billingType === "onetime" || pl.interval === "once"),
    );
    const anyLicenses = paymentsNodes.some((p) => Boolean(p.data?.capabilities?.licenses));
    const anyCredits = paymentsNodes.some((p) => Boolean(p.data?.capabilities?.credits));

    ensureIntegrationTable(PAYMENTS_SUBSCRIPTION_TABLE_DEFINITION, ["subscription", "subscriptions"], hasPaymentsNodes, "synthetic-payments");
    ensureIntegrationTable(PAYMENTS_WEBHOOK_EVENT_TABLE_DEFINITION, ["webhook_event", "webhook_events"], hasPaymentsNodes, "synthetic-payments");
    if (anyTransactions) {
      ensureIntegrationTable(PAYMENTS_ORDER_TABLE_DEFINITION, ["payment_order", "payment_orders"], hasPaymentsNodes, "synthetic-payments");
    }
    if (anyLicenses) {
      ensureIntegrationTable(PAYMENTS_LICENSE_TABLE_DEFINITION, ["license", "licenses"], hasPaymentsNodes, "synthetic-payments");
    }
    if (anyCredits) {
      ensureIntegrationTable(PAYMENTS_CREDIT_ACCOUNT_TABLE_DEFINITION, ["credit_account", "credit_accounts"], hasPaymentsNodes, "synthetic-payments");
      ensureIntegrationTable(PAYMENTS_CREDIT_LEDGER_TABLE_DEFINITION, ["credit_ledger", "credit_ledgers"], hasPaymentsNodes, "synthetic-payments");
    }
  }

  const emailNodes = effectiveNodes.filter((n) => n.type === "email");
  const anyMailboxOrReceiving = emailNodes.some(
    (e) =>
      e.data?.capabilities?.mailbox !== false ||
      e.data?.capabilities?.receiving !== false,
  );
  const anyEmailWebhooks = emailNodes.some(
    (e) =>
      e.data?.capabilities?.webhooks !== false ||
      e.data?.capabilities?.receiving !== false ||
      e.data?.capabilities?.mailbox !== false,
  );
  if (anyMailboxOrReceiving) {
    ensureIntegrationTable(EMAIL_MESSAGE_TABLE_DEFINITION, ["email_message", "email_messages"], true, "synthetic-email");
    ensureIntegrationTable(EMAIL_ATTACHMENT_TABLE_DEFINITION, ["email_attachment", "email_attachments"], true, "synthetic-email");
  }
  if (anyEmailWebhooks) {
    ensureIntegrationTable(EMAIL_WEBHOOK_EVENT_TABLE_DEFINITION, ["email_webhook_event", "email_webhook_events"], true, "synthetic-email");
  }

  const existingEntityIds = new Set(
    effectiveNodes.filter((n) => n.type === "entity").map((n) => n.id),
  );
  const allEntityNodes = effectiveNodes.filter(
    (n) =>
      ((n.type === "entity") ||
        (n.type === "db_ref" && (!n.data?.tableRef || !existingEntityIds.has(n.data.tableRef)))) &&
      n.data?.dbType !== "redis",
  );

  // Check if anything DB-related exists
  if (dbNodes.length === 0 && allEntityNodes.length === 0 && effectiveAuthNodes.length === 0) {
    return {
      files: [],
      packages: [],
      reusableFunctions: [],
    };
  }

  // -------------------------------------------------------------------------
  // Case A: No explicit database nodes on canvas (Default single SQLite DB)
  // -------------------------------------------------------------------------
  if (dbNodes.length === 0) {
    const singleResult = compileRawSqliteDatabase(effectiveNodes, allEdges, {
      packageName: "@workspace/db",
      packageFolder: "",
    });
    const pkg: CompiledDatabasePackage = {
      packageName: "@workspace/db",
      packageFolder: "",
      dbEngine: "sqlite",
      files: singleResult.files,
      reusableFunctions: singleResult.reusableFunctions,
    };
    return {
      files: singleResult.files,
      packages: [pkg],
      reusableFunctions: singleResult.reusableFunctions,
    };
  }

  // -------------------------------------------------------------------------
  // Case B: Explicit Database Nodes (Database Isolation & Polyglot Persistence)
  // -------------------------------------------------------------------------
  const packages: CompiledDatabasePackage[] = [];
  const mergedFiles: CompiledFile[] = [];
  const mergedReusableFunctions: ReusableFunction[] = [];
  const existingFolders = new Set<string>();

  // Map each entity to its parent database node
  const entitiesByDbId = new Map<string, BackendNode[]>();
  dbNodes.forEach((d) => {
    entitiesByDbId.set(d.id, []);
    const altId = d.nodeId;
    if (altId && altId !== d.id) {
      entitiesByDbId.set(altId, entitiesByDbId.get(d.id)!);
    }
  });

  const primaryDbNode = dbNodes.find((d) => d.data?.isDefault) || dbNodes[0]!;

  allEntityNodes.forEach((ent) => {
    const entId = ent.id || ent.nodeId;
    // 1. Check explicit databaseId
    let targetDbId = ent.data?.databaseId;

    // 2. Check edges connecting DB to Entity
    if (!targetDbId) {
      const dbEdge = allEdges.find(
        (e) =>
          ((e.source === entId || e.source === ent.id) &&
            dbNodes.some((d) => d.id === e.target || d.nodeId === e.target)) ||
          ((e.target === entId || e.target === ent.id) &&
            dbNodes.some((d) => d.id === e.source || d.nodeId === e.source)),
      );
      if (dbEdge) {
        targetDbId =
          dbEdge.source === entId || dbEdge.source === ent.id
            ? dbEdge.target
            : dbEdge.source;
      }
    }

    // 3. Fall back to primary DB
    if (!targetDbId || !entitiesByDbId.has(targetDbId)) {
      targetDbId = primaryDbNode.id;
    }

    const bucket = entitiesByDbId.get(targetDbId);
    if (bucket && !bucket.includes(ent)) {
      bucket.push(ent);
    }
  });

  // Compile each database node in isolation
  dbNodes.forEach((dbNode) => {
    const dbEntities = entitiesByDbId.get(dbNode.id) || [];
    const engine = normalizeDbEngine(
      dbNode.data?.dbEngine ||
      dbNode.data?.provider ||
      dbNode.data?.dbType,
    );
    const folderName = resolveDbFolderName(dbNode, existingFolders);
    const packageName = `@workspace/db-${folderName}`;

    // Pass only the entities for this DB along with other non-entity nodes (for reference)
    const scopedNodes = [
      ...effectiveNodes.filter((n) => n.type !== "entity" && n.type !== "db_ref"),
      ...dbEntities,
    ];

    let pkgResult: CompiledDatabaseResult;

    switch (engine) {
      case "postgres":
        pkgResult = compilePostgresDatabase(scopedNodes, allEdges, {
          packageName,
          packageFolder: folderName,
          dbNode,
          personas,
        });
        break;
      case "mysql":
        pkgResult = compileMysqlDatabase(scopedNodes, allEdges, {
          packageName,
          packageFolder: folderName,
          dbNode,
        });
        break;
      case "convex":
        pkgResult = compileConvexDatabase(scopedNodes, allEdges, {
          packageName,
          packageFolder: folderName,
          dbNode,
        });
        break;
      case "sqlite":
      default:
        pkgResult = compileRawSqliteDatabase(scopedNodes, allEdges, {
          packageName,
          packageFolder: folderName,
          dbNode,
          personas,
        });
        break;
    }

    // Prefix files for top-level files array
    pkgResult.files.forEach((f) => {
      mergedFiles.push({
        filename: folderName ? `packages/db/${folderName}/${f.filename}` : `packages/db/${f.filename}`,
        language: f.language,
        content: f.content,
      });
    });

    packages.push({
      packageName,
      packageFolder: folderName,
      dbEngine: engine,
      databaseNodeId: dbNode.id,
      databaseLabel: dbNode.data?.label || folderName || "db",
      files: pkgResult.files,
      reusableFunctions: pkgResult.reusableFunctions,
    });

    mergedReusableFunctions.push(...pkgResult.reusableFunctions);
  });

  // Generate the unified central @workspace/db package
  // so that all microservices and web clients can seamlessly depend on @workspace/db
  if (dbNodes.length >= 1 && packages.length > 0) {
    const primaryPkg =
      packages.find((p) => p.databaseNodeId === primaryDbNode.id) ||
      packages[0]!;
    const primaryFolder = primaryPkg.packageFolder;

    const childPackageDeps: Record<string, string> = {};
    packages.forEach((pkg) => {
      if (pkg.packageName && pkg.packageName !== "@workspace/db") {
        childPackageDeps[pkg.packageName] = "workspace:*";
      }
    });

    const rootPackageJson = JSON.stringify(
      {
        name: "@workspace/db",
        version: "0.0.0",
        private: true,
        description:
          "Central database access package re-exporting primary database and microservice table helpers",
        main: "index.ts",
        types: "index.ts",
        exports: {
          ".": "./index.ts",
          "./connection": "./connection.ts",
          "./sync": primaryFolder ? `./${primaryFolder}/sync.ts` : "./sync.ts",
          "./helpers": "./helpers/index.ts",
          "./helpers/*": "./helpers/*.ts",
        },
        scripts: {
          build: "tsc",
          "check-types": "tsc --noEmit",
          test: "vitest run",
          "db:validate": primaryFolder ? `tsx ./${primaryFolder}/scripts/validate.ts` : "tsx ./scripts/validate.ts",
          "db:sync": primaryFolder ? `tsx ./${primaryFolder}/scripts/sync.ts` : "tsx ./scripts/sync.ts",
        },
        dependencies: {
          "@workspace/logger": "workspace:*",
          dotenv: "^16.4.5",
          ...childPackageDeps,
        },
        devDependencies: {
          "@workspace/typescript-config": "workspace:*",
          "@types/node": "^20.11.0",
          typescript: "^5.3.3",
          vitest: "^1.6.0",
        },
      },
      null,
      2,
    );

    const rootTsConfig = JSON.stringify(
      {
        extends: "@workspace/typescript-config/base.json",
        compilerOptions: { outDir: "dist" },
        include: ["index.ts", "connection.ts", "helpers/**/*", "tests/**/*"],
      },
      null,
      2,
    );

    const rootIndex = [
      "/**",
      " * @workspace/db — Central database access package.",
      " * Re-exports primary database connection, clients, and table helpers.",
      " */",
      `export * from "./${primaryFolder}";`,
      "",
      ...packages.map(
        (p) =>
          `export * as ${toVarName(p.packageFolder)} from "./${p.packageFolder}";`,
      ),
    ].join("\n");

    const hasConnectionFile = primaryPkg.files.some((f) => f.filename === "connection.ts");

    const rootConnection = hasConnectionFile
      ? [
          "/**",
          " * @workspace/db/connection — Central database connection pool & runner.",
          " * Re-exports connection from primary database.",
          " */",
          "/* turbopackIgnore: true */",
          `export * from "./${primaryFolder}/connection";`,
        ].join("\n")
      : [
          "/**",
          " * @workspace/db/connection — Central database connection pool & runner.",
          " */",
          "/* turbopackIgnore: true */",
          `export * from "./${primaryFolder}/client";`,
        ].join("\n");

    const rootHelpersIndex = [
      "/**",
      " * Barrel export for all database table helpers across isolated databases.",
      " */",
      ...packages.map((p) => `export * from "../${p.packageFolder}/helpers";`),
    ].join("\n");

    const centralFiles: CompiledFile[] = [
      { filename: "package.json", language: "json", content: rootPackageJson },
      { filename: "tsconfig.json", language: "json", content: rootTsConfig },
      { filename: "index.ts", language: "typescript", content: rootIndex },
      { filename: "connection.ts", language: "typescript", content: rootConnection },
      { filename: "helpers/index.ts", language: "typescript", content: rootHelpersIndex },
      generateCentralDbTest(packages, primaryFolder),
    ];

    // Helper forwarders for every helper file in child packages (one canonical forwarder per table)
    const seenHelperFiles = new Set<string>();
    packages.forEach((p) => {
      p.files.forEach((f) => {
        if (f.filename.startsWith("helpers/") && f.filename !== "helpers/index.ts") {
          const helperSubPath = f.filename.slice("helpers/".length);
          const helperBase = helperSubPath.replace(/\.ts$/, "");
          if (helperBase && !seenHelperFiles.has(helperBase)) {
            seenHelperFiles.add(helperBase);
            centralFiles.push({
              filename: `helpers/${helperBase}.ts`,
              language: "typescript",
              content: `export * from "../${p.packageFolder}/helpers/${helperBase}";\n`,
            });
          }
        }
      });
    });

    // Add central files to mergedFiles
    centralFiles.forEach((f) => {
      mergedFiles.push({
        filename: `packages/db/${f.filename}`,
        language: f.language,
        content: f.content,
      });
    });

    const rootDbPkg: CompiledDatabasePackage = {
      packageName: "@workspace/db",
      packageFolder: "",
      dbEngine: primaryDbNode.data?.dbEngine || "postgres",
      databaseNodeId: primaryDbNode.id,
      databaseLabel: "db",
      files: centralFiles,
      reusableFunctions: mergedReusableFunctions,
    };

    packages.unshift(rootDbPkg);
  }

  return {
    files: mergedFiles,
    packages,
    reusableFunctions: mergedReusableFunctions,
  };
}
