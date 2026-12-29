import { describe, it, expect } from "vitest";
import { compileDatabaseNodes } from "../compileDatabaseNodes";
import { compileMonorepo } from "../compileMonorepo";
import { BackendNode, BackendEdge } from "@/types/canvas";
import { PersonaSeed } from "../types/testPersona";
import { toValidUuid } from "../utils";

describe("Custom Test Accounts Seeding Integration", () => {
  const authNode: BackendNode = {
    id: "auth-1",
    type: "auth",
    fractionalIndex: "a0",
    position: { x: 0, y: 0 },
    data: {
      label: "Better Auth",
      provider: "better-auth",
      databaseId: "db-1",
      plugins: ["bearer", "admin", "organization", "jwt"],
    },
  };

  const sqliteDbNode: BackendNode = {
    id: "db-1",
    type: "database",
    fractionalIndex: "a1",
    position: { x: 200, y: 0 },
    data: {
      label: "SqliteDB",
      dbEngine: "sqlite",
    },
  };

  const postgresDbNode: BackendNode = {
    id: "db-2",
    type: "database",
    fractionalIndex: "a2",
    position: { x: 200, y: 0 },
    data: {
      label: "PostgresDB",
      dbEngine: "postgres",
    },
  };

  const edge: BackendEdge = {
    id: "e-auth-db",
    source: "auth-1",
    target: "db-1",
    type: "connection",
    fractionalIndex: "e0",
  };

  const customPersonas: PersonaSeed[] = [
    {
      id: "persona_manager",
      name: "Manager Jane",
      activeAuthToken: "eyJhbGciOiJIUzI1NiJ9.custom_manager_jwt.sig",
      records: [
        {
          id: "mgr_123",
          tableName: "user",
          fields: {
            id: "mgr_123",
            name: "Manager Jane",
            email: "jane@company.com",
            role: "manager",
          },
        },
        {
          id: "sess_mgr_123",
          tableName: "session",
          fields: {
            id: "sess_mgr_123",
            userId: "mgr_123",
            token: "temp_token",
          },
        },
      ],
    },
  ];

  it("seeds SQLite database with custom test personas and real JWTs", () => {
    const dbResult = compileDatabaseNodes([authNode, sqliteDbNode], [edge], customPersonas);

    const connectionFile = dbResult.files.find((f) => f.filename.endsWith("connection.ts"));
    expect(connectionFile).toBeDefined();

    // Check that custom persona is seeded
    expect(connectionFile!.content).toContain("mgr_123");
    expect(connectionFile!.content).toContain("Manager Jane");
    expect(connectionFile!.content).toContain("jane@company.com");
    expect(connectionFile!.content).toContain("manager");
    expect(connectionFile!.content).toContain("eyJhbGciOiJIUzI1NiJ9.custom_manager_jwt.sig");

    // Check that old hardcoded fake users are NOT seeded
    expect(connectionFile!.content).not.toContain("fake_admin_1");
    expect(connectionFile!.content).not.toContain("fake_user_1");
    expect(connectionFile!.content).not.toContain("fake_superadmin_1");
  });

  it("seeds PostgreSQL schema.sql with custom test personas", () => {
    const pgEdge: BackendEdge = {
      id: "e-auth-pg",
      source: "auth-1",
      target: "db-2",
      type: "connection",
      fractionalIndex: "e1",
    };

    const dbResult = compileDatabaseNodes([authNode, postgresDbNode], [pgEdge], customPersonas);

    const schemaFile = dbResult.files.find((f) => f.filename.endsWith("schema.sql"));
    expect(schemaFile).toBeDefined();

    // Check custom persona in schema.sql (converted to valid UUID for Postgres)
    expect(schemaFile!.content).toContain('INSERT INTO "user"');
    expect(schemaFile!.content).toContain(toValidUuid("mgr_123"));
    expect(schemaFile!.content).toContain("jane@company.com");
    expect(schemaFile!.content).toContain("manager");
    expect(schemaFile!.content).toContain('ON CONFLICT ("id") DO NOTHING');

    // Check session token synced
    expect(schemaFile!.content).toContain('INSERT INTO "session"');
    expect(schemaFile!.content).toContain("eyJhbGciOiJIUzI1NiJ9.custom_manager_jwt.sig");

    // Check old hardcoded fake users are NOT seeded
    expect(schemaFile!.content).not.toContain("fake_admin_1");
    expect(schemaFile!.content).not.toContain("fake_user_1");
    expect(schemaFile!.content).not.toContain("fake_superadmin_1");
  });

  it("threads custom personas through compileMonorepo", () => {
    const monorepo = compileMonorepo(
      [authNode, sqliteDbNode],
      [],
      [],
      [edge],
      [],
      "TestProject",
      customPersonas,
    );

    const dbConn = monorepo.files.find((f) => f.filename.endsWith("sqlitedb/connection.ts"));
    expect(dbConn).toBeDefined();
    expect(dbConn!.content).toContain("Manager Jane");
    expect(dbConn!.content).toContain("jane@company.com");
    expect(dbConn!.content).toContain("eyJhbGciOiJIUzI1NiJ9.custom_manager_jwt.sig");
    expect(dbConn!.content).toContain("export async function findAuthSessionByToken");
    expect(dbConn!.content).toContain("export async function findAuthUserById");
  });

  it("generates type-safe requireAuth middleware with jose HS256 verification and strict secret/claim checks", async () => {
    const { generateRequireAuthMiddleware } = await import(
      "../generators/auth-providers/better-auth/v1.6/generateRequireAuthMiddleware"
    );
    const { cleanUnusedImports } = await import("../utils");
    const { generateAuthConfig } = await import(
      "../auth/better-auth/v1.6/generators/generateAuthConfig"
    );
    const { generateFastApiMiddleware } = await import(
      "../auth/better-auth/v1.6/generators/generateFastApiMiddleware"
    );

    const middlewareCode = cleanUnusedImports(generateRequireAuthMiddleware("db"));
    const jwksMiddlewareCode = cleanUnusedImports(
      generateRequireAuthMiddleware("jwks", { authServerUrl: "http://localhost:3000" }),
    );
    expect(jwksMiddlewareCode).toContain(
      'import { jwtVerify, createRemoteJWKSet, type JWTPayload } from "jose";',
    );

    // Verify no hardcoded fallback secret and startup failure if BETTER_AUTH_SECRET is unset
    expect(middlewareCode).not.toContain("default_super_secret_key_change_in_production");
    expect(middlewareCode).toContain('throw new Error("BETTER_AUTH_SECRET environment variable is required")');

    // Verify jose HS256 verification and required exp claim enforcement
    expect(middlewareCode).toContain('import { jwtVerify, type JWTPayload } from "jose";');
    expect(middlewareCode).toContain('algorithms: ["HS256"]');
    expect(middlewareCode).toContain('requiredClaims: ["exp"]');

    // Verify no identity fabrication or raw claim spread
    expect(middlewareCode).not.toContain("_toValidUuid");
    expect(middlewareCode).not.toContain("a0000000-0000-4000-8000-000000000001");
    expect(middlewareCode).not.toContain("...resolvedUserClaims");
    expect(middlewareCode).not.toContain("...extraClaims");

    // Verify stateless fast-path does NOT execute write operations to "user" table
    expect(middlewareCode).not.toContain('INSERT INTO "user"');

    // Verify engine-agnostic DB auth helpers and complete elimination of 'any'
    expect(middlewareCode).toContain(
      'import { findAuthSessionByToken, findAuthUserById, findAuthOrgMemberRole } from "@workspace/db";',
    );
    expect(middlewareCode).toContain("const session = await findAuthSessionByToken(token);");
    expect(middlewareCode).toContain("const userRecord = await findAuthUserById(resolvedUserId);");
    expect(middlewareCode).not.toContain("as any");
    expect(middlewareCode).not.toContain("dbAny");

    // Verify Better Auth config and FastAPI middleware also throw when BETTER_AUTH_SECRET is unset
    const authConfigCode = generateAuthConfig({ label: "Auth" });
    expect(authConfigCode).not.toContain("default_super_secret_key_change_in_production");
    expect(authConfigCode).toContain('throw new Error("BETTER_AUTH_SECRET environment variable is required")');

    const fastApiMiddlewareCode = generateFastApiMiddleware({ label: "Auth" });
    expect(fastApiMiddlewareCode).not.toContain("default_super_secret_key_change_in_production");
    expect(fastApiMiddlewareCode).toContain('raise RuntimeError("BETTER_AUTH_SECRET environment variable is required")');
  });

  it("automatically includes BETTER_AUTH_SECRET in service env defaults and generated .env when auth is required", async () => {
    const { getDefaultNodeEnvVars } = await import("@workspace/canvas");
    const { serviceRequiresBetterAuthSecret } = await import(
      "../generators/routeGenerator/handlers/authResolver"
    );
    const { generateEnvFilesForNode } = await import("../generators/generateEnvFile");

    const serviceNode: BackendNode = {
      id: "srv-1",
      type: "service",
      fractionalIndex: "a2",
      position: { x: 400, y: 0 },
      data: {
        label: "OrdersService",
        port: "8080",
        grpcPort: "50051",
        interServiceProtocol: "grpc",
        envVars: [
          { id: "srv-port", name: "PORT" },
          { id: "srv-node-env", name: "NODE_ENV" },
          { id: "srv-grpc-port", name: "GRPC_PORT" },
        ],
      },
    };

    const protectedEndpoint = {
      id: "ep-1",
      nodeId: "srv-1",
      name: "/orders",
      type: "GET" as const,
      requireAuth: true,
    };

    const publicEndpoint = {
      id: "ep-2",
      nodeId: "srv-1",
      name: "/health",
      type: "GET" as const,
      requireAuth: false,
    };

    // Public-only service does not require BETTER_AUTH_SECRET
    expect(
      serviceRequiresBetterAuthSecret(serviceNode, [authNode, serviceNode], [], [publicEndpoint]),
    ).toBe(false);
    const publicEnv = generateEnvFilesForNode(
      serviceNode,
      [authNode, serviceNode],
      [],
      undefined,
      [publicEndpoint],
    );
    expect(publicEnv.env).not.toContain("BETTER_AUTH_SECRET");

    // Service with requireAuth endpoint automatically requires & emits BETTER_AUTH_SECRET
    expect(
      serviceRequiresBetterAuthSecret(serviceNode, [authNode, serviceNode], [], [protectedEndpoint]),
    ).toBe(true);
    const defaultVars = getDefaultNodeEnvVars("service", {
      ...serviceNode.data,
      requiresBetterAuthSecret: true,
    });
    expect(defaultVars.some((v) => v.name === "BETTER_AUTH_SECRET")).toBe(true);

    const authEnv = generateEnvFilesForNode(
      serviceNode,
      [authNode, serviceNode],
      [],
      undefined,
      [protectedEndpoint],
    );
    expect(authEnv.env).toContain("BETTER_AUTH_SECRET=");
    expect(authEnv.env).not.toContain("your_super_secret_key_change_in_production");
    expect(authEnv.envExample).toContain("BETTER_AUTH_SECRET=");
  });

  it("automatically adds BETTER_AUTH_SECRET to Better Auth WebApp env defaults and generated .env without a hardcoded fallback", async () => {
    const { getDefaultNodeEnvVars } = await import("@workspace/canvas");
    const { webAppRequiresBetterAuthSecret, authNodeRequiresBetterAuthSecret } = await import(
      "../generators/routeGenerator/handlers/authResolver"
    );
    const { generateEnvFilesForNode } = await import("../generators/generateEnvFile");

    const authNode: BackendNode = {
      id: "auth-1",
      type: "auth",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "Auth", framework: "better_auth" },
    };
    const webAppNode: BackendNode = {
      id: "web-1",
      type: "webApp",
      position: { x: 300, y: 0 },
      fractionalIndex: "a1",
      data: { label: "WebApp", authNodeId: "auth-1" },
    };
    Object.assign(webAppNode.data, { authMode: "better_auth" });
    const publicWebApp: BackendNode = {
      id: "web-2",
      type: "webApp",
      position: { x: 300, y: 200 },
      fractionalIndex: "a2",
      data: { label: "PublicWebApp" },
    };
    Object.assign(publicWebApp.data, { authMode: "none" });

    expect(authNodeRequiresBetterAuthSecret(authNode)).toBe(true);
    expect(webAppRequiresBetterAuthSecret(webAppNode, [authNode, webAppNode], [])).toBe(true);
    expect(webAppRequiresBetterAuthSecret(publicWebApp, [authNode, publicWebApp], [])).toBe(false);

    const webDefaults = getDefaultNodeEnvVars("webApp", {
      ...webAppNode.data,
      requiresBetterAuthSecret: true,
    });
    expect(webDefaults.some((v) => v.name === "BETTER_AUTH_SECRET")).toBe(true);

    const webEnv = generateEnvFilesForNode(webAppNode, [authNode, webAppNode], []);
    expect(webEnv.env).toContain("BETTER_AUTH_SECRET=");
    expect(webEnv.envExample).toContain("BETTER_AUTH_SECRET=");

    const publicWebEnv = generateEnvFilesForNode(publicWebApp, [authNode, publicWebApp], []);
    expect(publicWebEnv.env).not.toContain("BETTER_AUTH_SECRET");
  });
});
