import {
  DEFAULT_BETTER_AUTH_VERSION,
  EndpointHookConfig,
  DbHookConfig,
  AuthHookConfig,
  SessionClaimConfig,
} from "@workspace/canvas";
import { BetterAuthV16NodeData } from "../types";
import { getAdapterConfig } from "../adapters";
import { resolveOAuthProviders } from "../providers";
import { generateBetterAuthPermissions } from "./generateAuthPermissions";

/**
 * Interpolates `{{var}}` placeholders in an email template string into a JS string/template literal.
 */
function toJsEmailTemplateLiteral(
  rawTemplate: string,
  varMap: Record<string, string>,
): string {
  const escaped = rawTemplate
    .replace(/\\/g, "\\\\")
    .replace(/`/g, "\\`")
    .replace(/\$\{/g, "\\${");
  const interpolated = escaped.replace(
    /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g,
    (match, key: string) => {
      const expr = varMap[key];
      return expr ? `\${${expr}}` : match;
    },
  );
  return `\`${interpolated}\``;
}

/**
 * Generates the core `src/auth.ts` file for Better Auth
 */
export function generateAuthConfig(data: BetterAuthV16NodeData): string {
  const version = data.version || DEFAULT_BETTER_AUTH_VERSION;
  const dbAdapterKey = data.dbAdapter || "sqlite-raw";
  const adapterConfig = getAdapterConfig(version, dbAdapterKey);
  const generatedPermissions = generateBetterAuthPermissions(data);
  const permissionImports: string[] = [];

  const pluginImports = new Set<string>();
  const pluginCalls: string[] = [];

  // Always enable bearer plugin for API verification
  pluginImports.add("bearer");
  pluginCalls.push("bearer()");

  const enabledPlugins = data.plugins || ["bearer", "admin", "organization", "jwt"];

  if (enabledPlugins.includes("admin")) {
    pluginImports.add("admin");
    if (generatedPermissions.hasCustomAdminAccess) {
      permissionImports.push("adminAcInstance", "adminRolesMap");
      const adminLines = [
        "    ac: adminAcInstance,",
        "    roles: adminRolesMap,",
      ];
      if (generatedPermissions.defaultRole) {
        adminLines.push(`    defaultRole: ${JSON.stringify(generatedPermissions.defaultRole)},`);
      }
      if (generatedPermissions.adminRoles && generatedPermissions.adminRoles.length > 0) {
        adminLines.push(`    adminRoles: ${JSON.stringify(generatedPermissions.adminRoles)},`);
      }
      pluginCalls.push(`admin({\n${adminLines.join("\n")}\n  })`);
    } else {
      pluginCalls.push("admin()");
    }
  }

  if (enabledPlugins.includes("twoFactor")) {
    pluginImports.add("twoFactor");
    pluginCalls.push("twoFactor()");
  }

  let passkeyImportStr = "";
  if (enabledPlugins.includes("passkey")) {
    passkeyImportStr = `import { passkey } from "@better-auth/passkey";\n`;
    pluginCalls.push("passkey()");
  }

  const hasEmailPlugin = Boolean(data.emailPlugin);
  const emailApiKeyEnv = data.emailPlugin?.apiKeyEnv || "RESEND_API_KEY";
  const emailFromEnv = data.emailPlugin?.fromEmailEnv || "EMAIL_FROM";
  const emailDefaultFrom =
    data.emailPlugin?.defaultFromEmail || "Acme <onboarding@resend.dev>";
  const emailFlows = data.emailPlugin?.flows || {};
  const emailFlowTemplates = data.emailPlugin?.flowTemplates || {};

  if (enabledPlugins.includes("magicLink") || data.providers?.magicLink) {
    pluginImports.add("magicLink");
    if (hasEmailPlugin && emailFlows.magicLink !== false) {
      const magicTpl = emailFlowTemplates.magicLink;
      const magicVars = { email: "email", url: "url", token: "token" };
      const subjectExpr = magicTpl?.subject
        ? toJsEmailTemplateLiteral(magicTpl.subject, magicVars)
        : `"Your Magic Link Sign-In"`;
      const htmlExpr = magicTpl?.html
        ? toJsEmailTemplateLiteral(magicTpl.html, magicVars)
        : `\`<p>Click <a href="\${url}">here</a> to sign in to your account.</p>\``;
      pluginCalls.push(
        `magicLink({\n    sendMagicLink: async ({ email, url, token }) => {\n      if (!resendClient) return;\n      await resendClient.emails.send({\n        from: emailFromAddress,\n        to: email,\n        subject: ${subjectExpr},\n        html: ${htmlExpr},\n      });\n    },\n  })`,
      );
    } else {
      pluginCalls.push(
        `magicLink({\n    sendMagicLink: async ({ email, url }) => {\n      // Connect an Email (Resend) node to send magic links in production\n      console.warn(\`[auth] Email provider not configured. Magic link for \${email}: \${url}\`);\n    },\n  })`,
      );
    }
  }

  if (enabledPlugins.includes("emailOtp")) {
    pluginImports.add("emailOTP");
    if (hasEmailPlugin && emailFlows.emailOtp !== false) {
      const otpTpl = emailFlowTemplates.emailOtp;
      const otpVars = { email: "email", otp: "otp", type: "type" };
      const subjectExpr = otpTpl?.subject
        ? toJsEmailTemplateLiteral(otpTpl.subject, otpVars)
        : `subject`;
      const htmlExpr = otpTpl?.html
        ? toJsEmailTemplateLiteral(otpTpl.html, otpVars)
        : `\`<p>Your verification code is <strong>\${otp}</strong>.</p>\``;
      const defaultSubjectSetup = otpTpl?.subject
        ? ""
        : `\n      const subject =\n        type === "sign-in"\n          ? "Your Sign-In OTP Code"\n          : type === "forget-password"\n            ? "Your Password Reset OTP Code"\n            : "Verify Your Email Address";`;
      pluginCalls.push(
        `emailOTP({\n    sendVerificationOTP: async ({ email, otp, type }) => {\n      if (!resendClient) return;${defaultSubjectSetup}\n      await resendClient.emails.send({\n        from: emailFromAddress,\n        to: email,\n        subject: ${subjectExpr},\n        html: ${htmlExpr},\n      });\n    },\n  })`,
      );
    } else {
      pluginCalls.push(
        `emailOTP({\n    sendVerificationOTP: async ({ email, otp, type }) => {\n      // Connect an Email (Resend) node to send OTP emails in production\n      console.warn(\`[auth] Email provider not configured. OTP (\${type}) for \${email}: \${otp}\`);\n    },\n  })`,
      );
    }
  }

  if (enabledPlugins.includes("username")) {
    pluginImports.add("username");
    pluginCalls.push("username()");
  }

  if (enabledPlugins.includes("phoneNumber")) {
    pluginImports.add("phoneNumber");
    pluginCalls.push("phoneNumber()");
  }

  if (enabledPlugins.includes("apiKey")) {
    pluginImports.add("apiKey");
    pluginCalls.push("apiKey()");
  }

  const sessionConfig = data.session;
  const sessionClaims: SessionClaimConfig[] = sessionConfig?.claims || [];
  const org = data.organization;
  const hasOrganizationPlugin =
    org?.enabled !== false && (enabledPlugins.includes("organization") || Boolean(org?.enabled));
  const hasOrgDbLookup =
    hasOrganizationPlugin && adapterConfig.importStatement.includes("@workspace/db");

  if (enabledPlugins.includes("jwt")) {
    pluginImports.add("jwt");
    const jwtCfg = data.jwtConfig;
    const alg = jwtCfg?.algorithm || "EdDSA";
    const expTime = jwtCfg?.expirationTime || "15m";
    const jwtClaims = sessionClaims.filter(
      (c: SessionClaimConfig) =>
        (c.destination || c.deliveryMode) === "jwt" && c.key && c.key !== "orgRole",
    );
    const extraJwtClaimLines = jwtClaims.map((claim: SessionClaimConfig) => {
      const key = claim.key;
      const fallback = JSON.stringify(claim.targetValue || "");
      return `          ${key}: "${key}" in user ? user.${key} : ${fallback},`;
    });

    // Include global user role, activeOrganizationId, and active orgRole in JWT payload so stateless
    // JWKS middleware on decoupled services can enforce both global user and org roles without DB lookups.
    if (hasOrgDbLookup) {
      pluginCalls.push(
        `jwt({\n    jwks: {\n      keyPairConfig: { alg: "${alg}" },\n    },\n    jwt: {\n      expirationTime: "${expTime}",\n      definePayload: async ({ user, session }) => {\n        const activeOrganizationId =\n          "activeOrganizationId" in session && typeof session.activeOrganizationId === "string"\n            ? session.activeOrganizationId\n            : undefined;\n        const orgRole = activeOrganizationId\n          ? await findAuthOrgMemberRole(user.id, activeOrganizationId)\n          : undefined;\n        return {\n          id: user.id,\n          email: user.email,\n          name: user.name,\n          role: "role" in user && typeof user.role === "string" ? user.role : "user",\n          activeOrganizationId,\n          orgRole,\n${extraJwtClaimLines.join("\n")}${extraJwtClaimLines.length > 0 ? "\n" : ""}        };\n      },\n    },\n  })`,
      );
    } else {
      pluginCalls.push(
        `jwt({\n    jwks: {\n      keyPairConfig: { alg: "${alg}" },\n    },\n    jwt: {\n      expirationTime: "${expTime}",\n      definePayload: ({ user, session }) => ({\n        id: user.id,\n        email: user.email,\n        name: user.name,\n        role: "role" in user && typeof user.role === "string" ? user.role : "user",\n        activeOrganizationId: "activeOrganizationId" in session ? session.activeOrganizationId : undefined,\n${extraJwtClaimLines.join("\n")}${extraJwtClaimLines.length > 0 ? "\n" : ""}      }),\n    },\n  })`,
      );
    }
  }

  if (enabledPlugins.includes("multiSession")) {
    pluginImports.add("multiSession");
    pluginCalls.push("multiSession()");
  }

  if (enabledPlugins.includes("sso")) {
    pluginImports.add("oidcProvider");
    pluginCalls.push("oidcProvider()");
  }

  // Organization plugin configuration
  if (hasOrganizationPlugin) {
    pluginImports.add("organization");
    const teamsEnabled = Boolean(org?.teams);
    const orgAccessLines = generatedPermissions.hasCustomOrgAccess
      ? (() => {
          permissionImports.push("orgAcInstance", "orgRolesMap");
          return `\n    ac: orgAcInstance,\n    roles: orgRolesMap,`;
        })()
      : "";
    const orgInviteLine =
      hasEmailPlugin && emailFlows.orgInvitation !== false
        ? `\n    sendInvitationEmail: async (inviteData) => {\n      if (!resendClient) return;\n      const inviteLink = \`\${process.env.BETTER_AUTH_URL || "http://localhost:3000"}/accept-invitation/\${inviteData.id}\`;\n      await resendClient.emails.send({\n        from: emailFromAddress,\n        to: inviteData.email,\n        subject: \`You have been invited to join \${inviteData.organization.name}\`,\n        html: \`<p>\${inviteData.inviter?.user?.name || "A teammate"} invited you to join <strong>\${inviteData.organization.name}</strong> as \${inviteData.role}.</p><p><a href="\${inviteLink}">Accept invitation</a></p>\`,\n      });\n    },`
        : "";
    pluginCalls.push(
      `organization({${orgAccessLines}\n    teams: {\n      enabled: ${teamsEnabled},\n    },\n    allowUserToCreateOrganization: ${Boolean(org?.multiOrg ?? true)},${orgInviteLine}\n  })`
    );
  }

  // customSession plugin configuration for session claims & payments
  const customSessionClaims = sessionClaims.filter(
    (c: SessionClaimConfig) => c.deliveryMode === "session" || c.destination === "session"
  );
  const hasPayments = Boolean(data.paymentsPlugin);
  const useBetterAuthCreemPlugin =
    hasPayments && data.paymentsPlugin?.integrationMode !== "standalone_sdk";
  const gracePeriodDays = data.paymentsPlugin?.gracePeriodDays ?? 3;

  let creemImportStr = "";
  if (useBetterAuthCreemPlugin) {
    const apiKeyEnv = data.paymentsPlugin?.apiKeyEnv || "CREEM_API_KEY";
    const webhookSecretEnv = data.paymentsPlugin?.webhookSecretEnv || "CREEM_WEBHOOK_SECRET";
    const defaultSuccessUrl = data.paymentsPlugin?.defaultSuccessUrl || "/billing/success";
    creemImportStr = `import { creem } from "@creem_io/better-auth";\n`;
    pluginCalls.push(
      `creem({
    apiKey: process.env.${apiKeyEnv} || "",
    webhookSecret: process.env.${webhookSecretEnv} || "",
    testMode: process.env.CREEM_TEST_MODE === "true" || process.env.NODE_ENV !== "production",
    defaultSuccessUrl: "${defaultSuccessUrl}",
    persistSubscriptions: true,
    onGrantAccess: async ({ reason, customer, product, metadata }) => {
      const userId = (metadata?.referenceId || metadata?.userId) as string | undefined;
      console.log("[Creem BetterAuth] Grant access:", { reason, userId, email: customer?.email, product: product?.name });
    },
    onRevokeAccess: async ({ reason, customer, product, metadata }) => {
      const userId = (metadata?.referenceId || metadata?.userId) as string | undefined;
      console.log("[Creem BetterAuth] Revoke access:", { reason, userId, email: customer?.email, product: product?.name });
    },
  })`
    );
  }

  if (customSessionClaims.length > 0 || hasPayments) {
    pluginImports.add("customSession");
    const claimLines: string[] = customSessionClaims.map((claim: SessionClaimConfig) => {
      const key = claim.key || "claim";
      if (claim.source === "orgRole") {
        if (hasOrgDbLookup) {
          return `        ${key}: session.activeOrganizationId ? await findAuthOrgMemberRole(user.id, session.activeOrganizationId) : undefined,`;
        }
        return `        ${key}: session.activeOrganizationId ? "member" : undefined,`;
      }
      return `        ${key}: "${claim.targetValue || "default_value"}", // Resolved from ${claim.source}`;
    });

    let paymentResolutionBlock = "";
    if (hasPayments) {
      paymentResolutionBlock = `    const userPlan = "plan" in user && typeof user.plan === "string" ? user.plan : "free";
    const creemCustomerId = "creemCustomerId" in user && typeof user.creemCustomerId === "string" ? user.creemCustomerId : undefined;
    let subscriptionStatus = userPlan !== "free" ? "active" : "free";
    let accessExpiresAt: string | undefined = undefined;
    let inGracePeriod = false;
    let hasAccess = userPlan !== "free";
    try {
      const dbMod = await import("@workspace/db").catch(() => null);
      if (dbMod && "findSubscriptionsByUserId" in dbMod && typeof dbMod.findSubscriptionsByUserId === "function") {
        const subs = await Promise.resolve(dbMod.findSubscriptionsByUserId(user.id));
        const latestSub = Array.isArray(subs) && subs.length > 0 ? subs[0] : undefined;
        if (latestSub) {
          subscriptionStatus = String(latestSub.status || subscriptionStatus);
          accessExpiresAt = latestSub.currentPeriodEnd ? String(latestSub.currentPeriodEnd) : undefined;
          const periodEndMs = accessExpiresAt ? Date.parse(accessExpiresAt) : NaN;
          const nowMs = Date.now();
          const graceEndsMs = latestSub.gracePeriodEndsAt
            ? Date.parse(String(latestSub.gracePeriodEndsAt))
            : Number.isFinite(periodEndMs)
            ? periodEndMs + ${gracePeriodDays} * 24 * 60 * 60 * 1000
            : NaN;
          inGracePeriod = subscriptionStatus === "past_due" && Number.isFinite(graceEndsMs) && nowMs <= graceEndsMs;
          hasAccess =
            subscriptionStatus === "active" ||
            subscriptionStatus === "trialing" ||
            (subscriptionStatus === "scheduled_cancel" && (!Number.isFinite(periodEndMs) || nowMs <= periodEndMs)) ||
            inGracePeriod;
        }
      }
    } catch {
      // Fallback to user.plan when subscription table lookup is unavailable
    }\n`;
      claimLines.push(
        `        plan: userPlan,`,
        `        planId: userPlan,`,
        `        creemCustomerId,`,
        `        subscriptionStatus,`,
        `        hasAccess,`,
        `        accessExpiresAt,`,
        `        inGracePeriod,`,
      );
    }

    pluginCalls.push(
      `customSession(async ({ user, session }) => {\n${paymentResolutionBlock}    return {\n      user,\n      session: {\n        ...session,\n${claimLines.join("\n")}\n      },\n    };\n  })`
    );
  }

  // Process Endpoint Hooks (hooks.before & hooks.after)
  const hooks: AuthHookConfig[] = data.hooks || [];
  const endpointHooks = hooks.filter(
    (h: AuthHookConfig): h is EndpointHookConfig => h.hookType === "endpoint" || ("event" in h && !("model" in h))
  );

  const beforeHooks = endpointHooks.filter((h: EndpointHookConfig) => h.phase === "before");
  const afterHooks = endpointHooks.filter((h: EndpointHookConfig) => (h.phase || "after") === "after");

  const buildPhaseMiddleware = (phaseHooks: EndpointHookConfig[], phaseName: "before" | "after") => {
    if (phaseHooks.length === 0) return null;

    const branches = phaseHooks.map((h, i) => {
      const path = h.event || "/sign-up";
      const condition = i === 0 ? `if (ctx.path === "${path}")` : `else if (ctx.path === "${path}")`;
      let body = "";
      if (h.mode === "code" && h.code) {
        body = h.code;
      } else {
        const promptComment = h.prompt ? `// ${h.prompt}\n        ` : "";
        body = phaseName === "before"
          ? `${promptComment}if (!ctx.body) {\n          throw new Error("Invalid request payload");\n        }`
          : `${promptComment}// Executed after ${path}\n        console.log("${phaseName} hook for ${path}");`;
      }
      return `      ${condition} {\n        ${body}\n      }`;
    }).join(" ");

    return `createAuthMiddleware(async (ctx) => {\n${branches}\n    })`;
  };

  const beforeMiddleware = buildPhaseMiddleware(beforeHooks, "before");
  const afterMiddleware = buildPhaseMiddleware(afterHooks, "after");

  let hooksBlock = "";
  if (beforeMiddleware || afterMiddleware) {
    const parts: string[] = [];
    if (beforeMiddleware) parts.push(`    before: ${beforeMiddleware}`);
    if (afterMiddleware) parts.push(`    after: ${afterMiddleware}`);
    hooksBlock = `\n  hooks: {\n${parts.join(",\n")}\n  },`;
  }

  // Process Database Hooks (databaseHooks.model.op.phase)
  const dbHooks = hooks.filter((h: AuthHookConfig): h is DbHookConfig => h.hookType === "db" || "model" in h);
  let databaseHooksBlock = "";
  if (dbHooks.length > 0) {
    const modelTree: Record<string, Record<string, Record<string, string>>> = {};
    for (const h of dbHooks) {
      const model = h.model || "user";
      const op = h.operation || "create";
      const phase = h.phase || "after";
      let code = "";
      if (h.mode === "code" && h.code) {
        code = h.code;
      } else {
        const comment = h.prompt ? `// ${h.prompt}\n            ` : "";
        code = `async (${model}, ctx) => {\n            ${comment}// Post-${op} side effect for ${model}\n          }`;
      }

      if (!modelTree[model]) modelTree[model] = {};
      if (!modelTree[model][op]) modelTree[model][op] = {};
      modelTree[model][op][phase] = code;
    }

    const modelEntries = Object.entries(modelTree).map(([model, ops]) => {
      const opEntries = Object.entries(ops).map(([op, phases]) => {
        const phaseEntries = Object.entries(phases).map(([phase, code]) => `${phase}: ${code}`).join(",\n        ");
        return `      ${op}: {\n        ${phaseEntries}\n      }`;
      }).join(",\n");
      return `    ${model}: {\n${opEntries}\n    }`;
    }).join(",\n");

    databaseHooksBlock = `\n  databaseHooks: {\n${modelEntries}\n  },`;
  }

  // Providers Configuration
  const emailPassword = data.providers?.emailPassword;
  let emailPasswordBlock = "";
  if (emailPassword?.enabled !== false) {
    const resetPasswordBlock =
      hasEmailPlugin && emailFlows.passwordReset !== false
        ? `\n    sendResetPassword: async ({ user, url }) => {\n      if (!resendClient) return;\n      await resendClient.emails.send({\n        from: emailFromAddress,\n        to: user.email,\n        subject: "Reset your password",\n        html: \`<p>Hello \${user.name || "there"},</p><p>Click <a href="\${url}">here</a> to reset your password.</p>\`,\n      });\n    },`
        : "";
    emailPasswordBlock = `\n  emailAndPassword: {\n    enabled: true,\n    requireEmailVerification: ${Boolean(emailPassword?.requireVerification)},\n    minPasswordLength: ${emailPassword?.minLength || 8},${resetPasswordBlock}\n  },`;
  }

  let emailVerificationBlock = "";
  if (hasEmailPlugin && emailFlows.verification !== false) {
    emailVerificationBlock = `\n  emailVerification: {\n    sendOnSignUp: ${Boolean(emailPassword?.requireVerification)},\n    sendVerificationEmail: async ({ user, url }) => {\n      if (!resendClient) return;\n      await resendClient.emails.send({\n        from: emailFromAddress,\n        to: user.email,\n        subject: "Verify your email address",\n        html: \`<p>Welcome \${user.name || "there"}!</p><p>Click <a href="\${url}">here</a> to verify your email address.</p>\`,\n      });\n    },\n  },`;
  }

  // OAuth Social Providers
  const oauthProviders = resolveOAuthProviders(data);
  let socialProvidersBlock = "";
  if (oauthProviders.length > 0) {
    const providersList = oauthProviders.map((p) => {
      const providerName = (p.provider || "google").toLowerCase();
      const envPrefix = providerName.toUpperCase();
      const clientIdEnv = p.clientIdEnv || `${envPrefix}_CLIENT_ID`;
      const clientSecretEnv = p.clientSecretEnv || `${envPrefix}_CLIENT_SECRET`;
      return `    ${providerName}: {\n      clientId: process.env.${clientIdEnv} || "",\n      clientSecret: process.env.${clientSecretEnv} || "",\n    }`;
    }).join(",\n");
    socialProvidersBlock = `\n  socialProviders: {\n${providersList}\n  },`;
  }

  // Account Linking
  const accountLinking = data.providers?.accountLinking;
  let accountLinkingBlock = "";
  if (accountLinking) {
    const policy = accountLinking.policy || "merge";
    if (policy === "prompt") {
      accountLinkingBlock = `\n  account: {\n    accountLinking: {\n      enabled: true,\n      requireEmailVerification: false,\n      disableImplicitLinking: true,\n    },\n  },`;
    } else if (policy === "block") {
      accountLinkingBlock = `\n  account: {\n    accountLinking: {\n      enabled: false,\n    },\n  },`;
    } else {
      accountLinkingBlock = `\n  account: {\n    accountLinking: {\n      enabled: true,\n    },\n  },`;
    }
  }

  // Session Config
  let sessionBlock = "";
  const storeInDbLine =
    sessionConfig?.storeSessionInDatabase !== undefined
      ? `\n    storeSessionInDatabase: ${Boolean(sessionConfig.storeSessionInDatabase)},`
      : "";
  if (sessionConfig) {
    const cookieCache = sessionConfig.cookieCache;
    const strategyLine = cookieCache?.strategy ? `\n      strategy: "${cookieCache.strategy}",` : "";
    const refreshCacheLine =
      cookieCache?.refreshCache !== undefined
        ? `\n      refreshCache: ${Boolean(cookieCache.refreshCache)},`
        : "";
    const cookieCachePart = cookieCache?.enabled === true
      ? `\n    cookieCache: {\n      enabled: true,\n      maxAge: ${cookieCache?.maxAgeSeconds ?? 300},${strategyLine}${refreshCacheLine}\n    },`
      : `\n    cookieCache: {\n      enabled: false,\n    },`;

    sessionBlock = `\n  session: {\n    expiresIn: ${sessionConfig.expiresInSeconds ?? 604800},\n    updateAge: ${sessionConfig.updateAgeSeconds ?? 86400},${storeInDbLine}${cookieCachePart}\n  },`;
  } else {
    sessionBlock = `\n  session: {\n    expiresIn: 604800,\n    updateAge: 86400,\n    cookieCache: {\n      enabled: false,\n    },\n  },`;
  }

  // Redis Secondary Storage & Rate Limit (Better Auth multi-server session/rate-limit store)
  let redisImportStr = "";
  let secondaryStorageBlock = "";
  let rateLimitBlock = "";
  if (data.secondaryStorage?.enabled && data.redisPackageName) {
    const keyPrefix = data.secondaryStorage.keyPrefix ?? "better-auth:";
    redisImportStr = `import { getRedisClient } from "${data.redisPackageName}";\n`;
    secondaryStorageBlock = `\n  // Offload ephemeral sessions, verification tokens, and rate-limit counters to Redis\n  secondaryStorage: {\n    get: async (key) => {\n      const client = await getRedisClient();\n      const value = await client.get(${JSON.stringify(keyPrefix)} + key);\n      return value ?? null;\n    },\n    set: async (key, value, ttl) => {\n      const client = await getRedisClient();\n      if (ttl) {\n        await client.set(${JSON.stringify(keyPrefix)} + key, value, "EX", ttl);\n      } else {\n        await client.set(${JSON.stringify(keyPrefix)} + key, value);\n      }\n    },\n    delete: async (key) => {\n      const client = await getRedisClient();\n      await client.del(${JSON.stringify(keyPrefix)} + key);\n    },\n  },`;
    if (data.secondaryStorage.useForRateLimit !== false) {
      rateLimitBlock = `\n  rateLimit: {\n    enabled: true,\n    storage: "secondary-storage",\n  },`;
    }
  }

  // Trusted Origins
  const trustedOrigins = data.trustedOrigins || ["http://localhost:3000", "http://localhost:5173"];
  const trustedOriginsBlock = `\n  trustedOrigins: ${JSON.stringify(trustedOrigins)},`;

  // Secret Key & Base URL
  const secretBlock = `\n  secret: betterAuthSecret,`;
  const baseUrlBlock = `\n  baseURL: process.env.BETTER_AUTH_URL || "http://localhost:3000",`;

  const customCallback = data.redirects?.callbackUrl;
  let basePathBlock = "";
  if (customCallback) {
    const cleanPath = customCallback.replace(/\/callback\/?$/, "").replace(/\/$/, "");
    if (cleanPath && cleanPath !== "/api/auth") {
      basePathBlock = `\n  basePath: "${cleanPath}",`;
    }
  }

  // User Additional Fields (payments plan & customer ID)
  let userBlock = "";
  if (data.paymentsPlugin) {
    userBlock = `\n  user: {\n    additionalFields: {\n      plan: {\n        type: "string",\n        defaultValue: "free",\n      },\n      creemCustomerId: {\n        type: "string",\n        required: false,\n      },\n    },\n  },`;
  }

  // Imports
  const pluginImportStr = pluginImports.size > 0
    ? `import { ${Array.from(pluginImports).join(", ")} } from "better-auth/plugins";\n`
    : "";

  const createMiddlewareImport = (beforeMiddleware || afterMiddleware)
    ? `import { createAuthMiddleware } from "better-auth/api";\n`
    : "";

  // Advanced Database Configuration (UUID generation for PostgreSQL)
  const isPostgres =
    (data.dbEngine || "").toLowerCase().includes("postgres") ||
    (data.dbEngine || "").toLowerCase().includes("pg") ||
    dbAdapterKey.toLowerCase().includes("postgres") ||
    dbAdapterKey.toLowerCase().includes("pg") ||
    dbAdapterKey === "drizzle" ||
    dbAdapterKey === "prisma";

  const generateId =
    data.generateId ||
    (isPostgres ? "uuid" : undefined);

  const dbConfigLines: string[] = [];
  if (generateId === "uuid") {
    dbConfigLines.push("generateId: () => crypto.randomUUID(),");
  } else if (generateId) {
    dbConfigLines.push(`generateId: ${JSON.stringify(generateId)},`);
  }

  // Disable strict schema mismatch checks so pre-existing or auto-migrated tables
  // do not crash on startup with BetterAuthError Database schema mismatch (SCHEMA_MISMATCH)
  const validateSchema = data.validateSchema ?? false;
  if (!validateSchema) {
    dbConfigLines.push("validateSchema: false,");
  }

  let advancedBlock = "";
  if (dbConfigLines.length > 0) {
    advancedBlock = `\n  advanced: {\n    database: {\n      ${dbConfigLines.join("\n      ")}\n    },\n  },`;
  }

  const needsOrgMemberLookupImport =
    hasOrgDbLookup &&
    (enabledPlugins.includes("jwt") ||
      customSessionClaims.some((c: SessionClaimConfig) => c.source === "orgRole"));
  const dbOrgMemberImportStr = needsOrgMemberLookupImport
    ? `import { findAuthOrgMemberRole } from "@workspace/db";\n`
    : "";

  const permissionsImportStr =
    permissionImports.length > 0
      ? `import { ${permissionImports.join(", ")} } from "./auth-permissions";\n`
      : "";

  const resendImportStr = hasEmailPlugin
    ? `import { Resend } from "resend";\n`
    : "";
  const resendSetupStr = hasEmailPlugin
    ? `const resendClient = process.env.${emailApiKeyEnv}\n  ? new Resend(process.env.${emailApiKeyEnv})\n  : null;\nconst emailFromAddress = process.env.${emailFromEnv} || ${JSON.stringify(emailDefaultFrom)};\n\n`
    : "";

  return `import "dotenv/config";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
${adapterConfig.importStatement}
${dbOrgMemberImportStr}${redisImportStr}${createMiddlewareImport}${pluginImportStr}${passkeyImportStr}${creemImportStr}${resendImportStr}${permissionsImportStr}const isNextBuildPhase = process.env.NEXT_PHASE === "phase-production-build";
const betterAuthSecret = process.env.BETTER_AUTH_SECRET?.trim();
if (!betterAuthSecret && !isNextBuildPhase) {
  throw new Error("BETTER_AUTH_SECRET environment variable is required");
}

${resendSetupStr}export const auth = betterAuth({
  database: ${adapterConfig.adapterCall},${secretBlock}${baseUrlBlock}${basePathBlock}${userBlock}${emailPasswordBlock}${emailVerificationBlock}${socialProvidersBlock}${accountLinkingBlock}${sessionBlock}${secondaryStorageBlock}${rateLimitBlock}${trustedOriginsBlock}${hooksBlock}${databaseHooksBlock}${advancedBlock}
  plugins: [
    ${pluginCalls.join(",\n    ")},
    nextCookies(),
  ],
});

export type Auth = typeof auth;
`;
}

