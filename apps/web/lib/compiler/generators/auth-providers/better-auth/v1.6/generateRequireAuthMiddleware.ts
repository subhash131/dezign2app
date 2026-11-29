export type AuthStrategy = "db" | "jwks" | "http";

export interface RequireAuthMiddlewareOptions {
  /** Auth server / IdP base URL used for JWKS and HTTP session lookups. */
  authServerUrl?: string;
  /** Optional JWT issuer claim enforced during JWKS verification. */
  issuer?: string;
  /** Optional JWT audience claim enforced during JWKS verification. */
  audience?: string;
  /** Workspace Redis package name (e.g. "@workspace/redis") for instant JWT revocation checks. */
  redisRevocationPackageName?: string;
}

/**
 * Shared builder producing the core `AuthVerificationError` + `verifyAuthToken` implementation
 * so both standalone `src/middleware/requireAuth.ts` and `src/middleware/verifyToken.ts`
 * share identical JWKS / DB / HTTP + Redis revocation logic with zero duplication.
 */
function buildVerifyTokenCore(
  strategy: AuthStrategy,
  options: RequireAuthMiddlewareOptions,
): {
  extraImports: string;
  moduleScopeSetup: string;
  coreSource: string;
} {
  const defaultAuthUrl = options.authServerUrl || "http://localhost:3000";
  const redisImport = options.redisRevocationPackageName
    ? `import { getCache } from "${options.redisRevocationPackageName}";\n`
    : "";

  const redisRevocationBlock = options.redisRevocationPackageName
    ? `
  // Check Redis revocation blocklist so logged-out/banned users are rejected immediately
  // even if their short-lived JWT has not expired yet (or ignoreExpiration is enabled).
  const jti = typeof resolvedUser.jti === "string" ? resolvedUser.jti : undefined;
  if (jti) {
    const revokedToken = await getCache(\`auth:revoked:\${jti}\`);
    if (revokedToken) {
      throw new AuthVerificationError(401, "Unauthorized: Token has been revoked");
    }
  }
  const revokedBefore = await getCache(\`auth:user_revoked_before:\${resolvedUser.id}\`);
  const iat = typeof resolvedUser.iat === "number" ? resolvedUser.iat : undefined;
  if (revokedBefore && iat && iat * 1000 < Number(revokedBefore)) {
    throw new AuthVerificationError(401, "Unauthorized: Session has been revoked");
  }`
    : "";

  const moduleScopeSetup =
    strategy === "jwks"
      ? `
// Hoisted at module scope so jose caches the remote JWKS keys across requests
const AUTH_SERVER_URL =
  process.env.AUTH_SERVER_URL ?? process.env.BETTER_AUTH_URL ?? ${JSON.stringify(defaultAuthUrl)};
const JWKS = createRemoteJWKSet(new URL(\`\${AUTH_SERVER_URL}/api/auth/jwks\`));
`
      : strategy === "db"
        ? `
const BETTER_AUTH_SECRET = process.env.BETTER_AUTH_SECRET?.trim();
if (!BETTER_AUTH_SECRET) {
  throw new Error("BETTER_AUTH_SECRET environment variable is required");
}
const HS256_SECRET = new TextEncoder().encode(BETTER_AUTH_SECRET);
`
        : "";

  const strategyHelpers =
    strategy === "jwks"
      ? buildJwksHelpers(options)
      : strategy === "http"
        ? buildHttpHelpers(defaultAuthUrl)
        : buildDbHelpers(options);

  const coreSource = `export class AuthVerificationError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "AuthVerificationError";
  }
}

export interface VerifyTokenOptions {
  /** Required global user roles (resolvedUser.role); throws 403 if not satisfied. */
  roles?: string[];
  /** Required organization membership roles (resolvedUser.orgRole); throws 403 if not satisfied. */
  orgRoles?: string[];
  /**
   * Match rule when both roles and orgRoles are supplied:
   * - "all" (default): requires BOTH global user role AND organization role to match.
   * - "any": passes if EITHER global user role OR organization role matches.
   */
  roleMatchMode?: "all" | "any";
  /**
   * When true, skips JWT \`exp\` validation while still verifying cryptographic signature
   * (useful for delayed/retried Kafka consumer messages paired with Redis revocation).
   */
  ignoreExpiration?: boolean;
}

interface BuildAuthUserParams {
  id: string;
  role: string;
  sessionToken: string;
  username?: string;
  email?: string;
  name?: string;
  activeOrganizationId?: string;
  orgRole?: string;
  expiresAt?: number;
  jti?: string;
  iat?: number;
}

function buildAuthUser(params: BuildAuthUserParams): AuthUser {
  return {
    id: params.id,
    userId: params.id,
    username: params.username ?? params.name ?? params.id,
    role: params.role,
    ...(params.activeOrganizationId ? { activeOrganizationId: params.activeOrganizationId } : {}),
    ...(params.orgRole ? { orgRole: params.orgRole } : {}),
    ...(params.email ? { email: params.email } : {}),
    ...(params.name ? { name: params.name } : {}),
    ...(params.expiresAt !== undefined ? { expiresAt: params.expiresAt } : {}),
    ...(params.jti ? { jti: params.jti } : {}),
    ...(params.iat !== undefined ? { iat: params.iat } : {}),
    sessionToken: params.sessionToken,
  };
}

function checkRoles(resolvedUser: AuthUser, options: VerifyTokenOptions): void {
  const requiredUserRoles = options.roles?.filter(Boolean) ?? [];
  const requiredOrgRoles = options.orgRoles?.filter(Boolean) ?? [];
  if (requiredUserRoles.length === 0 && requiredOrgRoles.length === 0) {
    return;
  }

  const userRoleMatches =
    requiredUserRoles.length > 0 && requiredUserRoles.includes(resolvedUser.role);
  const orgRoleMatches =
    requiredOrgRoles.length > 0 &&
    typeof resolvedUser.orgRole === "string" &&
    requiredOrgRoles.includes(resolvedUser.orgRole);

  const matchMode = options.roleMatchMode ?? "all";
  const hasBoth = requiredUserRoles.length > 0 && requiredOrgRoles.length > 0;
  const authorized = hasBoth
    ? matchMode === "any"
      ? userRoleMatches || orgRoleMatches
      : userRoleMatches && orgRoleMatches
    : requiredUserRoles.length > 0
      ? userRoleMatches
      : orgRoleMatches;

  if (!authorized) {
    logger.warn("Auth failed: insufficient role", {
      userRole: resolvedUser.role,
      orgRole: resolvedUser.orgRole,
      requiredUserRoles,
      requiredOrgRoles,
      roleMatchMode: matchMode,
    });
    throw new AuthVerificationError(403, "Forbidden: Insufficient role");
  }
}

${strategyHelpers}

/**
 * Verifies a raw Bearer token (or "Bearer <token>" header string) and returns AuthUser.
 */
export async function verifyAuthToken(
  rawToken: string,
  options: VerifyTokenOptions = {},
): Promise<AuthUser> {
  const token = rawToken.startsWith("Bearer ") ? rawToken.slice(7).trim() : rawToken.trim();
  if (!token) {
    throw new AuthVerificationError(401, "Unauthorized: Missing Bearer token");
  }

  const resolvedUser = await resolveTokenIdentity(token, options);
${redisRevocationBlock}

  checkRoles(resolvedUser, options);

  return resolvedUser;
}`;

  return {
    extraImports: `${buildImports(strategy)}\n${redisImport}`.trimEnd(),
    moduleScopeSetup,
    coreSource,
  };
}

/**
 * Generates `src/middleware/verifyToken.ts` — a reusable token verification helper
 * used by `auth_verify` pipeline steps (including Kafka consumers, where no Express `req` exists).
 */
export function generateVerifyTokenHelper(
  strategy: AuthStrategy = "db",
  options: RequireAuthMiddlewareOptions = {},
): string {
  const { extraImports, moduleScopeSetup, coreSource } = buildVerifyTokenCore(strategy, options);
  return `import { createLogger } from "@workspace/logger";
import type { AuthUser } from "@workspace/types";
${extraImports ? `${extraImports}\n` : ""}
const logger = createLogger("auth:verifyToken");
${moduleScopeSetup}
${coreSource}
`;
}

/**
 * Generates `src/middleware/requireAuth.ts` for a compiled Express service.
 *
 * - Self-contained: embeds `verifyAuthToken` directly so standalone generation works cleanly.
 * - Strategy ("db" | "jwks" | "http") is resolved at compile time and baked directly
 *   into the generated source — no switch statement in the output.
 * - req.user is declared via Express namespace augmentation in the same file
 *   so no separate types.d.ts is needed.
 */
export function generateRequireAuthMiddleware(
  strategy: AuthStrategy = "db",
  options: RequireAuthMiddlewareOptions = {},
): string {
  const { extraImports, moduleScopeSetup, coreSource } = buildVerifyTokenCore(strategy, options);

  return `import type { Request, Response, NextFunction, RequestHandler } from "express";
import { createLogger } from "@workspace/logger";
import type { AuthUser } from "@workspace/types";
${extraImports ? `${extraImports}\n` : ""}
// Extend Express Request to carry the resolved user identity
declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

const logger = createLogger("middleware:requireAuth");
${moduleScopeSetup}
${coreSource}

interface AuthOptions {
  /** When provided, the request is rejected with 403 unless req.user.role is in this list. */
  roles?: string[];
  /** When provided, enforces active organization membership role (req.user.orgRole). */
  orgRoles?: string[];
  /** Match rule when both roles and orgRoles are provided ("all" | "any"). */
  roleMatchMode?: "all" | "any";
}

/**
 * Express middleware factory for authentication (and optional role-based authorization).
 *
 * Usage:
 *   router.get("/public",  handler);
 *   router.get("/private", requireAuth(), handler);
 *   router.post("/admin",  requireAuth({ roles: ["admin"] }), handler);
 *
 * On success, attaches \`req.user\` and calls next().
 * On failure, responds immediately with 401 (unauthenticated) or 403 (unauthorized).
 */
export function requireAuth<
  P = any,
  ResBody = any,
  ReqBody = any,
  ReqQuery = any
>(options: AuthOptions = {}): RequestHandler<P, ResBody, ReqBody, ReqQuery> {
  return async (req: Request<any, any, any, any>, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) {
      logger.warn("Auth failed: missing or malformed Authorization header", {
        headersReceived: Object.keys(req.headers),
      });
      return res.status(401).json({ error: "Unauthorized: Missing Bearer token" });
    }

    try {
      req.user = await verifyAuthToken(authHeader, {
        roles: options.roles,
        orgRoles: options.orgRoles,
        roleMatchMode: options.roleMatchMode,
      });
      next();
    } catch (err) {
      if (err instanceof AuthVerificationError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      logger.error("requireAuth: unexpected error during session resolution", {
        error: String(err),
      });
      return res.status(500).json({ error: "Internal Server Error during authentication" });
    }
  };
}
`;
}

// ---------------------------------------------------------------------------
// Strategy-specific helpers
// ---------------------------------------------------------------------------

function buildImports(strategy: AuthStrategy): string {
  if (strategy === "db") {
    return `import { findAuthSessionByToken, findAuthUserById, findAuthOrgMemberRole } from "@workspace/db";
import { jwtVerify, type JWTPayload } from "jose";`;
  }
  if (strategy === "jwks") {
    return `import { jwtVerify, createRemoteJWKSet, type JWTPayload } from "jose";`;
  }
  return "";
}

function buildJwtClaimHelpers(): string {
  return `function getStringClaim(payload: JWTPayload, key: string): string | undefined {
  const value = payload[key];
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function getNumberClaim(payload: JWTPayload, key: string): number | undefined {
  const value = payload[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function extractJwtSubject(payload: JWTPayload): string | undefined {
  return (
    getStringClaim(payload, "sub") ??
    getStringClaim(payload, "userId") ??
    getStringClaim(payload, "id")
  );
}`;
}

function buildJwtVerifyOptionsExpr(options: RequireAuthMiddlewareOptions): string[] {
  const opts: string[] = [];
  if (options.issuer) opts.push(`issuer: ${JSON.stringify(options.issuer)}`);
  if (options.audience) opts.push(`audience: ${JSON.stringify(options.audience)}`);
  return opts;
}

function buildDbHelpers(options: RequireAuthMiddlewareOptions): string {
  const extraVerifyOpts = buildJwtVerifyOptionsExpr(options);
  const extraOptsStr = extraVerifyOpts.length > 0 ? `\n      ${extraVerifyOpts.join(",\n      ")},` : "";

  return `${buildJwtClaimHelpers()}

async function verifyJwt(token: string, options: VerifyTokenOptions): Promise<AuthUser | null> {
  let payload: JWTPayload;
  try {
    const verifyResult = await jwtVerify(token, HS256_SECRET, {
      algorithms: ["HS256"],
      ...(options.ignoreExpiration ? { currentDate: new Date(0) } : { requiredClaims: ["exp"] }),${extraOptsStr}
    });
    payload = verifyResult.payload;
  } catch (jwtErr) {
    const errCode = jwtErr instanceof Error && "code" in jwtErr ? String(jwtErr.code) : undefined;
    if (errCode === "ERR_JWT_EXPIRED" || errCode === "ERR_JWT_CLAIM_VALIDATION_FAILED") {
      logger.warn("Auth failed: JWT claim validation failed", { code: errCode });
      throw new AuthVerificationError(401, "Unauthorized: Invalid or expired token");
    }
    logger.debug("Auth: HS256 JWT verification skipped, falling back to DB session lookup", {
      error: String(jwtErr),
    });
    return null;
  }

  const resolvedUserId = extractJwtSubject(payload);
  if (!resolvedUserId) {
    logger.warn("Auth failed: JWT payload has no subject");
    throw new AuthVerificationError(401, "Unauthorized: Invalid token payload");
  }

  const userRecord = await findAuthUserById(resolvedUserId);
  if (!userRecord) {
    logger.warn("Auth failed: JWT user not found in database", { userId: resolvedUserId });
    throw new AuthVerificationError(401, "Unauthorized: User not found");
  }

  const resolvedActiveOrgId = getStringClaim(payload, "activeOrganizationId");
  const resolvedOrgRole = resolvedActiveOrgId
    ? await findAuthOrgMemberRole(resolvedUserId, resolvedActiveOrgId)
    : undefined;

  logger.debug("Auth: token resolved via HS256 JWT + DB user check", { userId: resolvedUserId });
  return buildAuthUser({
    id: resolvedUserId,
    role: userRecord.role ?? "user",
    username: userRecord.username ?? getStringClaim(payload, "username"),
    name: userRecord.name ?? getStringClaim(payload, "name"),
    email: userRecord.email ?? getStringClaim(payload, "email"),
    activeOrganizationId: resolvedActiveOrgId,
    orgRole: resolvedOrgRole,
    expiresAt: getNumberClaim(payload, "exp"),
    jti: getStringClaim(payload, "jti"),
    iat: getNumberClaim(payload, "iat"),
    sessionToken: token,
  });
}

async function lookupSession(token: string): Promise<AuthUser> {
  const session = await findAuthSessionByToken(token);
  const resolvedUserId =
    typeof session?.userId === "string" && session.userId.trim().length > 0
      ? session.userId.trim()
      : undefined;

  if (!resolvedUserId) {
    logger.warn("Auth failed: session not found and JWT invalid", {
      tokenPrefix: token.substring(0, 8) + "...",
    });
    throw new AuthVerificationError(401, "Unauthorized: Invalid or expired token");
  }

  if (session?.expiresAt && new Date(session.expiresAt).getTime() < Date.now()) {
    logger.warn("Auth failed: session expired", { expiresAt: String(session.expiresAt) });
    throw new AuthVerificationError(401, "Unauthorized: Session has expired");
  }

  const userRecord = await findAuthUserById(resolvedUserId);
  if (!userRecord) {
    logger.warn("Auth failed: session user not found in database", { userId: resolvedUserId });
    throw new AuthVerificationError(401, "Unauthorized: User not found");
  }

  const resolvedActiveOrgId =
    typeof session?.activeOrganizationId === "string" && session.activeOrganizationId.trim().length > 0
      ? session.activeOrganizationId.trim()
      : undefined;
  const resolvedOrgRole = resolvedActiveOrgId
    ? await findAuthOrgMemberRole(resolvedUserId, resolvedActiveOrgId)
    : undefined;

  const expiresAtMs = session?.expiresAt ? new Date(session.expiresAt).getTime() : NaN;
  logger.debug("Auth: session resolved via shared DB", { userId: resolvedUserId });
  return buildAuthUser({
    id: resolvedUserId,
    role: userRecord.role ?? "user",
    username: userRecord.username,
    name: userRecord.name,
    email: userRecord.email,
    activeOrganizationId: resolvedActiveOrgId,
    orgRole: resolvedOrgRole,
    expiresAt: Number.isFinite(expiresAtMs) ? Math.floor(expiresAtMs / 1000) : undefined,
    sessionToken: token,
  });
}

async function resolveTokenIdentity(token: string, options: VerifyTokenOptions): Promise<AuthUser> {
  const jwtUser = await verifyJwt(token, options);
  if (jwtUser) {
    return jwtUser;
  }
  return lookupSession(token);
}`;
}

function buildJwksHelpers(options: RequireAuthMiddlewareOptions): string {
  const extraVerifyOpts = buildJwtVerifyOptionsExpr(options);
  const extraOptsStr = extraVerifyOpts.length > 0 ? `\n      ${extraVerifyOpts.join(",\n      ")},` : "";

  return `${buildJwtClaimHelpers()}

async function resolveTokenIdentity(token: string, options: VerifyTokenOptions): Promise<AuthUser> {
  let payload: JWTPayload;
  try {
    const verifyResult = await jwtVerify(token, JWKS, {
      ...(options.ignoreExpiration ? { currentDate: new Date(0) } : { requiredClaims: ["exp"] }),${extraOptsStr}
    });
    payload = verifyResult.payload;
  } catch (jwtErr) {
    logger.warn("Auth failed: JWKS token verification failed", { error: String(jwtErr) });
    throw new AuthVerificationError(401, "Unauthorized: Invalid or expired token");
  }

  const resolvedSub = extractJwtSubject(payload);
  if (!resolvedSub) {
    logger.warn("Auth failed: JWT payload has no subject");
    throw new AuthVerificationError(401, "Unauthorized: Invalid token payload");
  }

  const payloadUsername = getStringClaim(payload, "username");
  const payloadName = getStringClaim(payload, "name");
  const payloadRole = getStringClaim(payload, "role") ?? "user";
  const payloadActiveOrgId = getStringClaim(payload, "activeOrganizationId");
  const payloadOrgRole = getStringClaim(payload, "orgRole");
  const payloadEmail = getStringClaim(payload, "email");

  logger.debug("Auth: session resolved via JWKS", { userId: resolvedSub });
  return buildAuthUser({
    id: resolvedSub,
    username: payloadUsername,
    name: payloadName,
    role: payloadRole,
    activeOrganizationId: payloadActiveOrgId,
    orgRole: payloadOrgRole,
    email: payloadEmail,
    expiresAt: getNumberClaim(payload, "exp"),
    jti: getStringClaim(payload, "jti"),
    iat: getNumberClaim(payload, "iat"),
    sessionToken: token,
  });
}`;
}

function buildHttpHelpers(defaultAuthUrl: string): string {
  return `interface BetterAuthSessionResponse {
  user?: { id?: string; role?: string; email?: string; name?: string; username?: string };
  session?: { userId?: string; activeOrganizationId?: string };
}

async function resolveTokenIdentity(token: string, _options: VerifyTokenOptions): Promise<AuthUser> {
  const authServerUrl =
    process.env.AUTH_SERVER_URL ?? process.env.BETTER_AUTH_URL ?? ${JSON.stringify(defaultAuthUrl)};

  const forwardHeaders = {
    authorization: \`Bearer \${token}\`,
    "x-better-auth-session-token": token,
    cookie: \`better-auth.session_token=\${token}\`,
  };
  const authRes = await fetch(\`\${authServerUrl}/api/auth/get-session\`, {
    headers: forwardHeaders,
  });

  if (!authRes.ok) {
    logger.warn("Auth failed: auth server returned non-OK", { status: authRes.status });
    throw new AuthVerificationError(401, "Unauthorized: Invalid or expired token");
  }

  const contentType = authRes.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    logger.warn("Auth failed: unexpected content-type from auth server", { contentType });
    throw new AuthVerificationError(401, "Unauthorized: Invalid auth server response");
  }

  const data: BetterAuthSessionResponse = await authRes.json();
  const userId = data.user?.id ?? data.session?.userId;
  if (!userId) {
    logger.warn("Auth failed: no userId in auth server response");
    throw new AuthVerificationError(401, "Unauthorized: User not found");
  }

  const activeOrganizationId = data.session?.activeOrganizationId;
  let orgRole: string | undefined;
  if (activeOrganizationId) {
    try {
      const memberRes = await fetch(\`\${authServerUrl}/api/auth/organization/get-active-member\`, {
        headers: forwardHeaders,
      });
      if (memberRes.ok && (memberRes.headers.get("content-type") ?? "").includes("application/json")) {
        const memberData: { role?: string } | null = await memberRes.json();
        if (typeof memberData?.role === "string") {
          orgRole = memberData.role;
        }
      }
    } catch {
      // Ignore if organization endpoint is not enabled on the auth server
    }
  }

  logger.debug("Auth: session resolved via HTTP get-session", { userId: String(userId) });
  return buildAuthUser({
    id: String(userId),
    username: data.user?.username,
    name: data.user?.name,
    role: String(data.user?.role ?? "user"),
    activeOrganizationId,
    orgRole,
    email: data.user?.email,
    sessionToken: token,
  });
}`;
}
