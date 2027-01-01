import {
  browserStorageKeySchema,
  browserStorageNodeDataSchema,
  conditionNodeSchema,
  customStudioComponentSchema,
  globalStoreActionSchema,
  globalStoreFieldSchema,
  hookNodeDataSchema,
  pageSectionSchema,
  parameterInputSchema,
  reactHookTypeSchema,
  stateStoreNodeDataSchema,
  studioFrameDisplaySchema,
  themeDesignTokensSchema,
  webAppDataSchema,
} from "@workspace/canvas";
import {
  safeParseAuthoritativeNodeData,
  safeParseWebPageData,
} from "../convexSchemaAdapter";
import { z } from "zod";
import {
  authRedirectsSchema,
  validateZoneHierarchy,
  webAppZoneInputSchema,
  type WebAppZoneToolInput,
} from "../gateway-and-auth/helpers";
import {
  upsertWebPageSectionBaseSchema,
  webPageActionInputSchema,
  webPageComponentBindingInputSchema,
  webPageStateObjectInputSchema,
} from "../gateway-and-auth/web-page/sectionInputNormalization";
import {
  resolveWebPageActionTriggerEvent,
  WEBPAGE_ACTION_NAMING_CONVENTION,
} from "../gateway-and-auth/web-page/webPageActionConvention";
import { configureWebPageRealtimeAndCleanupBaseSchema } from "../gateway-and-auth/web-page/configureWebPageRealtimeAndCleanupTool";
import {
  removeWebPageHookBaseSchema,
  upsertWebPageHookBaseSchema,
} from "../gateway-and-auth/web-page/webPageHookTools";
import { isAuthRoutePage } from "../gateway-and-auth/web-page/authPageGuard";
import {
  studioDraftNodePatchSchema,
  studioDraftNodeSchema,
} from "../gateway-and-auth/web-page/studioTools";
import {
  fetchProjectStudioState,
  resolveStudioRootForNode,
  summarizeStudioNodesForPrompt,
} from "../gateway-and-auth/web-page/studioHelpers";
import { getConvexClient } from "../../utils";
import { sliceAuthAndWebAppContext, sliceFrontendContext } from "./canvasSlice";
import { hookActionStepSchema } from "../frontendState";
import {
  extractAnchorDetails,
  findEndpointOnCanvas,
  findNodeByIdOrName,
  hasNonEmptyArrayProp,
  hasNonEmptyStringProp,
  invokeSemanticGenerator,
  normalizeRoute,
} from "./generatorRuntime";
import { defineActionGenerator, type ActionBodyGenerator, type BaseActionGeneratorContext } from "./types";
import {
  extractHumanConversationText,
  sanitizeServiceEndpointRoute,
  sanitizeWebPageLabelAndRoute,
} from "../routeNaming";

// ─── 1. design_web_app_and_pages ──────────────────────────────────────────────

const pageItemSchema = z.object({
  route: z.string(),
  label: z.string(),
  description: z.string().optional(),
  zoneId: z.string().optional(),
  accessType: z
    .enum(["public", "private", "role-gated", "payment-gated", "org-gated"])
    .optional(),
  allowedRoles: z.array(z.string()).optional(),
  allowedOrgRoles: z.array(z.string()).optional(),
  requiredPlans: z.array(z.string()).optional(),
  renderMode: z.enum(["server", "client"]).optional(),
  uiPrompt: z.string().optional(),
  websocketEnabled: z.boolean().optional(),
  websocketListeners: z
    .array(
      z.object({
        id: z.string().optional(),
        websocketNodeId: z.string().optional(),
        websocketListenerId: z.string().optional(),
        eventName: z.string().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),
});

const designWebAppOutputSchema = z.object({
  webAppNodeId: z.string().optional(),
  appName: z.string(),
  description: z.string().optional(),
  appSlug: z.string().optional(),
  port: z.number().optional(),
  securityPosture: z.enum(["public", "protected", "hybrid"]).optional(),
  protectionMode: z.enum(["middleware", "server-guard"]).optional(),
  defaultLoginRoute: z.string().optional(),
  defaultRegisterRoute: z.string().optional(),
  redirects: authRedirectsSchema,
  authNodeId: z.string().optional(),
  includeZoneLayouts: z.boolean().optional(),
  zones: z.array(webAppZoneInputSchema).optional(),
  pages: z.array(pageItemSchema),
});

const designWebAppIntentSchema = z
  .object({
    webAppNodeId: z.string().optional(),
    appName: z.string().optional(),
    securityPosture: z.enum(["public", "protected", "hybrid"]).optional(),
    routes: z.array(z.string()).optional(),
    intent: z.string().optional(),
  })
  .passthrough();

const WEBAPP_ZONE_RULES_PROMPT =
  'Zone hierarchy rules: `"private"` is the default root protected zone (omit `parentId` on root zones like `"public"` and `"private"`). Only set `parentId` on nested sub-zones to reference an existing protected zone `id` in the same `zones[]` array (e.g. `parentId: "private"`). NEVER set `parentId: "auth"` unless you also define a protected zone with `id: "auth"` in `zones[]`.';

function normalizeGeneratedWebAppZones(
  zones: WebAppZoneToolInput[] | undefined,
): WebAppZoneToolInput[] | undefined {
  if (!zones || zones.length === 0) return zones;

  const byId = new Map(zones.map((z) => [z.id, z]));
  const privateZone = byId.get("private");
  const hasProtectedPrivate = Boolean(
    privateZone && privateZone.accessType !== "public",
  );

  const sanitized: WebAppZoneToolInput[] = zones.map((z): WebAppZoneToolInput => {
    if (!z.parentId) return z;
    if (
      z.accessType === "public" ||
      z.parentId === z.id ||
      z.id === "private" ||
      z.id === "public"
    ) {
      const { parentId: _drop, ...rest } = z;
      return rest;
    }

    const parent = byId.get(z.parentId);
    if (!parent) {
      if (z.parentId === "auth" && hasProtectedPrivate) {
        return { ...z, parentId: "private" };
      }
      const { parentId: _drop, ...rest } = z;
      return rest;
    }

    if (parent.accessType === "public") {
      const { parentId: _drop, ...rest } = z;
      return rest;
    }

    return z;
  });

  // Guard against any multi-hop circular parentId chain
  if (validateZoneHierarchy(sanitized)) {
    const cleanMap = new Map(sanitized.map((z) => [z.id, z]));
    return sanitized.map((z): WebAppZoneToolInput => {
      if (!z.parentId) return z;
      const seen = new Set<string>([z.id]);
      let cursor: string | undefined = z.parentId;
      while (cursor) {
        if (seen.has(cursor)) {
          const { parentId: _drop, ...rest } = z;
          return rest;
        }
        seen.add(cursor);
        cursor = cleanMap.get(cursor)?.parentId;
      }
      return z;
    });
  }

  return sanitized;
}

export const designWebAppAndPagesGenerator = defineActionGenerator({
  toolName: "design_web_app_and_pages",
  intentSchema: designWebAppIntentSchema,
  outputSchema: designWebAppOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "appName") && hasNonEmptyArrayProp(raw, "pages"),
  generate: async (ctx) => {
    const { intentArgs, nodes, llm, config } = ctx;
    const existingWebApp =
      findNodeByIdOrName(nodes, "webApp", intentArgs.webAppNodeId, intentArgs.appName) ??
      nodes.find((n) => n.type === "webApp");
    const parsedApp = existingWebApp
      ? safeParseAuthoritativeNodeData("webApp", existingWebApp.data, webAppDataSchema)
      : undefined;
    const existingAuth = nodes.find((n) => n.type === "auth");

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "design_web_app_and_pages",
      semanticSchema: designWebAppOutputSchema.omit({ webAppNodeId: true, authNodeId: true }),
      systemPrompt: `Design the Next.js v16 WebApp metadata, securityPosture, zones[], and pages[] (UI page routes, accessType, zoneId, renderMode). On WebPage nodes, \`label\` and \`route\` are unified as the route itself (e.g. '/chat', '/c/[id]', NEVER 'Chat Page' or '/chat-page') unless the user explicitly requested that literal name (e.g. 'chat-page'). NEVER include \`/api/*\` routes (like \`/api/auth/login\`, \`/api/auth/register\`, \`/api/auth/callback\`, \`/api/auth/signout\`) as WebPages — Better Auth's \`/api/auth/[...all]\` catch-all handler is auto-generated when \`AuthNode\` connects to \`WebAppNode\`. ${WEBAPP_ZONE_RULES_PROMPT}`,
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceAuthAndWebAppContext(nodes)}`,
      config,
    });

    const userText = extractHumanConversationText(ctx.state);
    const fallbackPages = (intentArgs.routes ?? ["/"]).map((r) => {
      const route = normalizeRoute(r);
      const rawLabel = route === "/" ? "Home" : route.replace(/^\//, "").replace(/\//g, " ");
      const sanitized = sanitizeWebPageLabelAndRoute({
        label: rawLabel,
        route,
        userText,
      });
      return {
        route: sanitized.route || route,
        label: sanitized.label,
        accessType: "public" as const,
        zoneId: "public",
      };
    });

    const rawPages = semantic?.pages?.length ? semantic.pages : fallbackPages;
    const sanitizedPages = rawPages.map((p) => {
      const sanitized = sanitizeWebPageLabelAndRoute({
        label: p.label,
        route: p.route,
        userText,
      });
      return {
        ...p,
        label: sanitized.label,
        route: sanitized.route || p.route,
      };
    });

    const hasNonPublicPage = sanitizedPages.some(
      (p) => p.accessType !== undefined && p.accessType !== "public",
    );
    const normalizedZones = normalizeGeneratedWebAppZones(semantic?.zones);
    const hasProtectedZone = Boolean(
      normalizedZones?.some((z) => z.accessType === "protected"),
    );

    return {
      ...(existingWebApp ? { webAppNodeId: existingWebApp.id } : {}),
      ...(existingAuth ? { authNodeId: existingAuth.id } : {}),
      ...semantic,
      ...(normalizedZones ? { zones: normalizedZones } : {}),
      appName:
        semantic?.appName ??
        intentArgs.appName ??
        ((parsedApp?.success ? parsedApp.data.label : undefined) || "Web App"),
      securityPosture:
        semantic?.securityPosture ??
        intentArgs.securityPosture ??
        (hasNonPublicPage || hasProtectedZone || existingAuth ? "hybrid" : "public"),
      pages: sanitizedPages,
    };
  },
});

// ─── 2. upsert_web_app ────────────────────────────────────────────────────────

const upsertWebAppOutputSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string(),
  description: z.string().optional(),
  appSlug: z.string().optional(),
  port: z.number().optional(),
  authNodeId: z.string().optional(),
  defaultLoginRoute: z.string().optional(),
  zones: z.array(webAppZoneInputSchema).optional(),
});

const upsertWebAppIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    label: z.string().optional(),
    authNodeId: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertWebAppGenerator = defineActionGenerator({
  toolName: "upsert_web_app",
  intentSchema: upsertWebAppIntentSchema,
  outputSchema: upsertWebAppOutputSchema,
  hasRequiredStructure: (raw) => hasNonEmptyStringProp(raw, "label"),
  generate: async (ctx) => {
    const { intentArgs, nodes, llm, config } = ctx;
    const existing =
      findNodeByIdOrName(nodes, "webApp", intentArgs.nodeId, intentArgs.label) ??
      nodes.find((n) => n.type === "webApp");
    const parsedApp = existing
      ? safeParseAuthoritativeNodeData("webApp", existing.data, webAppDataSchema)
      : undefined;
    const authNode =
      findNodeByIdOrName(nodes, "auth", intentArgs.authNodeId) ??
      nodes.find((n) => n.type === "auth");

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_web_app",
      semanticSchema: upsertWebAppOutputSchema.omit({ nodeId: true, authNodeId: true }),
      systemPrompt: `Configure the Next.js WebApp label, description, defaultLoginRoute, and zones[]. ${WEBAPP_ZONE_RULES_PROMPT}`,
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceAuthAndWebAppContext(nodes)}`,
      config,
    });

    const normalizedZones = normalizeGeneratedWebAppZones(semantic?.zones);

    return {
      ...(existing ? { nodeId: existing.id } : {}),
      ...(authNode ? { authNodeId: authNode.id } : {}),
      ...semantic,
      ...(normalizedZones ? { zones: normalizedZones } : {}),
      label:
        semantic?.label ??
        intentArgs.label ??
        ((parsedApp?.success ? parsedApp.data.label : undefined) || "Web App"),
    };
  },
});

// ─── 3. manage_web_app_zone ───────────────────────────────────────────────────

const manageZoneOutputSchema = z.object({
  webAppNodeId: z.string(),
  zoneId: z.string(),
  name: z.string(),
  parentId: z.string().optional(),
  accessType: z.enum(["public", "protected"]).default("protected"),
  protectionMode: z.enum(["middleware", "server-guard"]).optional(),
  allowedRoles: z.array(z.string()).optional(),
  allowedOrgRoles: z.array(z.string()).optional(),
  requiredPlans: z.array(z.string()).optional(),
  requirePaidAccess: z.boolean().optional(),
  conditions: conditionNodeSchema.optional(),
  redirects: z.record(z.string(), z.string()).optional(),
});

const manageZoneIntentSchema = z
  .object({
    webAppNodeId: z.string().optional(),
    zoneId: z.string().optional(),
    name: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const manageWebAppZoneGenerator = defineActionGenerator({
  toolName: "manage_web_app_zone",
  intentSchema: manageZoneIntentSchema,
  outputSchema: manageZoneOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "webAppNodeId") &&
    hasNonEmptyStringProp(raw, "zoneId") &&
    hasNonEmptyStringProp(raw, "name"),
  generate: async (ctx) => {
    const { intentArgs, nodes, llm, config } = ctx;
    const webApp =
      findNodeByIdOrName(nodes, "webApp", intentArgs.webAppNodeId) ??
      nodes.find((n) => n.type === "webApp");

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "manage_web_app_zone",
      semanticSchema: manageZoneOutputSchema.omit({ webAppNodeId: true }),
      systemPrompt: `Configure the WebApp security zone (\`zoneId\`, \`name\`, \`parentId\`, \`accessType\`, \`protectionMode\`, roles/plans/redirects). ${WEBAPP_ZONE_RULES_PROMPT}`,
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceAuthAndWebAppContext(nodes)}`,
      config,
    });

    const zoneId = semantic?.zoneId ?? intentArgs.zoneId ?? "private";
    const accessType =
      semantic?.accessType ?? (zoneId === "public" ? "public" : "protected");
    const parsedWebApp = webApp
      ? safeParseAuthoritativeNodeData("webApp", webApp.data, webAppDataSchema)
      : undefined;
    const existingZones = parsedWebApp?.success ? parsedWebApp.data.zones ?? [] : [];
    let parentId = semantic?.parentId;

    if (parentId) {
      if (
        accessType === "public" ||
        parentId === zoneId ||
        zoneId === "private" ||
        zoneId === "public"
      ) {
        parentId = undefined;
      } else {
        const parentZone = existingZones.find((z) => z.id === parentId);
        if (!parentZone || parentZone.accessType === "public") {
          const hasProtectedPrivate = existingZones.some(
            (z) => z.id === "private" && z.accessType !== "public",
          );
          parentId =
            parentId === "auth" && hasProtectedPrivate ? "private" : undefined;
        }
      }
    }

    return {
      webAppNodeId: webApp?.id ?? intentArgs.webAppNodeId ?? "",
      ...semantic,
      parentId,
      zoneId,
      name: semantic?.name ?? intentArgs.name ?? zoneId,
      accessType,
    };
  },
});

// ─── 4. upsert_web_page ───────────────────────────────────────────────────────

const upsertWebPageOutputSchema = z.object({
  nodeId: z.string().optional(),
  webAppNodeId: z.string().optional(),
  zoneId: z.string().optional(),
  label: z.string(),
  route: z.string().optional(),
  pathParams: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string(),
        type: z.string().optional().default("string"),
        required: z.boolean().optional().default(true),
        description: z.string().optional(),
        defaultValue: z.string().optional(),
      }),
    )
    .optional(),
  queryParams: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string(),
        type: z.string().optional().default("string"),
        required: z.boolean().optional().default(false),
        description: z.string().optional(),
        defaultValue: z.string().optional(),
      }),
    )
    .optional(),
  description: z.string().optional(),
  isLayout: z.boolean().optional(),
  layoutSidebarInitialized: z.boolean().optional(),
  layoutTopbarInitialized: z.boolean().optional(),
  layoutNavVariant: z.enum(["topbar", "sidebar", "both"]).optional(),
  accessType: z
    .enum(["public", "private", "role-gated", "payment-gated", "org-gated"])
    .optional(),
  requireAuth: z.boolean().optional(),
  allowedRoles: z.array(z.string()).optional(),
  requiredPlans: z.array(z.string()).optional(),
  allowedOrgRoles: z.array(z.string()).optional(),
  redirectTo: z.string().optional(),
  renderMode: z.enum(["server", "client"]).optional(),
  uiPrompt: z.string().optional(),
  localHooks: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string(),
        hookType: reactHookTypeSchema.default("useState"),
        description: z.string().optional(),
        valueType: z.string().optional(),
        setterName: z.string().optional(),
        initialValue: z.string().optional(),
        deps: z.array(z.string()).optional(),
        effectTrigger: z.enum(["mount", "deps", "render"]).optional(),
        providerName: z.string().optional(),
      }),
    )
    .optional(),
  removeLocalHookNames: z.array(z.string()).optional(),
  clearLocalHooks: z.boolean().optional(),
  websocketEnabled: z.boolean().optional(),
  websocketListeners: z
    .array(
      z.object({
        id: z.string().optional(),
        websocketNodeId: z.string().optional(),
        websocketListenerId: z.string().optional(),
        eventName: z.string().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),
});

const upsertWebPageIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    webAppNodeId: z.string().optional(),
    zoneId: z.string().optional(),
    label: z.string().optional(),
    route: z.string().optional(),
    pathParams: z.array(z.any()).optional(),
    queryParams: z.array(z.any()).optional(),
    localHooks: z.array(z.any()).optional(),
    removeLocalHookNames: z.array(z.string()).optional(),
    clearLocalHooks: z.boolean().optional(),
    isLayout: z.boolean().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertWebPageGenerator = defineActionGenerator({
  toolName: "upsert_web_page",
  intentSchema: upsertWebPageIntentSchema,
  outputSchema: upsertWebPageOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "label") &&
    (hasNonEmptyStringProp(raw, "route") || hasNonEmptyStringProp(raw, "zoneId")),
  generate: async (ctx) => {
    const { intentArgs, nodes, llm, config } = ctx;
    const webApp =
      findNodeByIdOrName(nodes, "webApp", intentArgs.webAppNodeId) ??
      nodes.find((n) => n.type === "webApp");
    const existingPage =
      findNodeByIdOrName(nodes, "webPage", intentArgs.nodeId, intentArgs.route ?? intentArgs.label);
    const parsedPage = existingPage ? safeParseWebPageData(existingPage.data) : undefined;

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_web_page",
      semanticSchema: upsertWebPageOutputSchema.omit({ nodeId: true, webAppNodeId: true }),
      systemPrompt:
        "Configure the WebPage (`label`, `route`, `pathParams`, `queryParams`, `zoneId`, `accessType`, `requireAuth`, `allowedRoles`, `requiredPlans`, `allowedOrgRoles`, `redirectTo`, `isLayout`, `layoutNavVariant`, `renderMode`, `uiPrompt`, page-scoped `localHooks[]` / `removeLocalHookNames` / `clearLocalHooks`, and `websocketEnabled`/`websocketListeners[]` when subscribing to WebSocketNode clientListeners). On WebPage nodes, `label` and `route` are unified as the route itself (e.g. '/chat', '/c/[id]', or 'layout' when isLayout=true; NEVER 'Chat Page' or '/chat-page') unless the user explicitly asked for 'chat-page'. NEVER create `/api/*` routes as WebPages — API handlers live on `ServiceNode` or Better Auth's auto-generated `/api/auth/[...all]`.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceAuthAndWebAppContext(nodes)}${existingPage ? `\n\n${sliceFrontendContext(nodes, ctx.endpoints, existingPage.id)}` : ""}`,
      config,
    });

    const userText = extractHumanConversationText(ctx.state);
    const rawRoute =
      semantic?.route ??
      intentArgs.route ??
      (parsedPage?.success ? parsedPage.data.route : undefined);
    const isLayout = semantic?.isLayout ?? intentArgs.isLayout ?? false;
    const rawLabel =
      semantic?.label ??
      intentArgs.label ??
      (isLayout ? "layout" : undefined) ??
      ((parsedPage?.success ? parsedPage.data.label : undefined) ||
        (rawRoute ? normalizeRoute(rawRoute) : "Home"));
    const sanitized = sanitizeWebPageLabelAndRoute({
      label: rawLabel,
      route: rawRoute && !isLayout ? normalizeRoute(rawRoute) : rawRoute,
      isLayout,
      userText,
    });
    const unifiedRoute =
      !isLayout
        ? sanitized.route ||
        (sanitized.label.startsWith("/") ? sanitized.label : `/${sanitized.label}`)
        : undefined;
    return {
      ...(existingPage ? { nodeId: existingPage.id } : {}),
      ...(webApp ? { webAppNodeId: webApp.id } : {}),
      ...semantic,
      label: isLayout ? "layout" : unifiedRoute || "/",
      ...(unifiedRoute && !isLayout ? { route: normalizeRoute(unifiedRoute) } : {}),
      zoneId: semantic?.zoneId ?? intentArgs.zoneId ?? "public",
      isLayout,
    };
  },
});

// ─── 5. add_web_page_action ───────────────────────────────────────────────────

const addWebPageActionOutputSchema = z.object({
  webPageNodeId: z.string(),
  sectionId: z.string().optional(),
  sectionName: z.string().optional(),
  actionName: z.string(),
  event: z.string().optional(),
  buttonLabel: z.string().optional(),
  componentType: z.string().optional(),
  stateTargetKind: z.enum(["local", "store"]).optional(),
  stateStoreNodeId: z.string().optional(),
  stateKey: z.string().optional(),
  stateUpdateType: z.string().optional(),
  stateActionName: z.string().optional(),
  stateValueSource: z.object({ kind: z.string() }).passthrough().optional(),
  hookNodeId: z.string().optional(),
  hookId: z.string().optional(),
  hookName: z.string().optional(),
  hookCallMode: z.enum(["setter", "dispatch", "call"]).optional(),
  hookSetterName: z.string().optional(),
  hookActionName: z.string().optional(),
  hookValueSource: z.object({ kind: z.string() }).passthrough().optional(),
  serviceNodeId: z.string().optional(),
  endpointId: z.string().optional(),
  method: z.string().optional(),
  route: z.string().optional(),
  notifyMessage: z.string().optional(),
  authOperation: z
    .enum([
      "signOut",
      "signInWithEmail",
      "signUpWithEmail",
      "signInSocial",
      "setActiveOrg",
      "leaveOrg",
      "getSession",
    ])
    .optional(),
  authProvider: z.string().optional(),
  authCallbackUrl: z.string().optional(),
  websocketNodeId: z.string().optional(),
  websocketEmitterId: z.string().optional(),
  websocketEmitterName: z.string().optional(),
});

const addWebPageActionIntentSchema = z
  .object({
    webPageNodeId: z.string().optional(),
    sectionId: z.string().optional(),
    actionName: z.string().optional(),
    event: z.string().optional(),
    hookNodeId: z.string().optional(),
    hookName: z.string().optional(),
    hookCallMode: z.enum(["setter", "dispatch", "call"]).optional(),
    hookSetterName: z.string().optional(),
    stateTargetKind: z.enum(["local", "store"]).optional(),
    stateStoreNodeId: z.string().optional(),
    stateKey: z.string().optional(),
    stateUpdateType: z.string().optional(),
    stateActionName: z.string().optional(),
    method: z.string().optional(),
    route: z.string().optional(),
    websocketNodeId: z.string().optional(),
    websocketEmitterId: z.string().optional(),
    websocketEmitterName: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

const pageSectionsSummarySchema = z.object({
  sections: z
    .array(pageSectionSchema.pick({ id: true, name: true }).passthrough())
    .optional(),
});

function resolveWebPageForGenerator(
  nodes: readonly { id: string; type?: string; data?: Record<string, unknown> }[],
  opts: {
    webPageNodeId?: string;
    routeOrLabel?: string;
    intentText?: string;
  },
) {
  const byIdOrRef =
    findNodeByIdOrName(nodes, "webPage", opts.webPageNodeId, opts.routeOrLabel) ??
    (opts.webPageNodeId
      ? findNodeByIdOrName(nodes, "webPage", undefined, opts.webPageNodeId)
      : undefined);
  if (byIdOrRef) return byIdOrRef;

  const webPages = nodes.filter((n) => n.type === "webPage");
  if (opts.intentText) {
    const routeMatch = opts.intentText.match(/\/[a-z0-9_[\]/-]+/i);
    if (routeMatch?.[0]) {
      const byIntentRoute = findNodeByIdOrName(nodes, "webPage", undefined, routeMatch[0]);
      if (byIntentRoute) return byIntentRoute;
    }
  }

  // Only fall back automatically when there is a single non-layout page and no explicit nodeId was provided.
  if (!opts.webPageNodeId) {
    const nonLayoutPages = webPages.filter((n) => !n.data?.isLayout);
    if (nonLayoutPages.length === 1) return nonLayoutPages[0];
    if (webPages.length === 1) return webPages[0];
  }

  return undefined;
}

export const addWebPageActionGenerator = defineActionGenerator({
  toolName: "add_web_page_action",
  intentSchema: addWebPageActionIntentSchema,
  outputSchema: addWebPageActionOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "webPageNodeId") && hasNonEmptyStringProp(raw, "actionName"),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const page = resolveWebPageForGenerator(nodes, {
      webPageNodeId: intentArgs.webPageNodeId,
      routeOrLabel: intentArgs.route,
      intentText: intentArgs.intent,
    });
    const parsedSections = page ? pageSectionsSummarySchema.safeParse(page.data) : undefined;
    const defaultSectionId =
      intentArgs.sectionId ??
      (parsedSections?.success ? parsedSections.data.sections?.[0]?.id : undefined);
    const targetPageDesc = page
      ? `"${String(page.data?.route || page.data?.label || page.id)}" (${page.id})${isAuthRoutePage(page) ? " [AUTH PAGE: allow ONLY auth operations like signInWithEmail/signUpWithEmail/signInSocial — NEVER chat/messages/sendMessage or unrelated domain actions]" : ""}`
      : "(pick exact matching webPageNodeId from context)";

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "add_web_page_action",
      semanticSchema: addWebPageActionOutputSchema,
      systemPrompt:
        `Target WebPage: ${targetPageDesc}. Choose exact \`webPageNodeId\`, \`sectionId\`, \`actionName\`, and the RIGHT \`event\` trigger ('click', 'submit', 'change', 'input', 'onMount', 'unmount', 'effect', 'interval', 'paramChange', 'visibilityChange', 'beforeUnload', 'focus', 'blur', 'hover', 'keydown', 'keyup', 'navigateToPage').
${WEBPAGE_ACTION_NAMING_CONVENTION}
Match step fields to the action type:
- Input change / \`useState\` field value updates (\`handle<Field>Change\` with \`event: "change"\` or \`"input"\` — NEVER \`"click"\`): set \`hookNodeId\`/\`hookName\`/\`hookCallMode: "setter"\`/\`hookSetterName\`/\`hookValueSource: { kind: "event_target", targetRef: "currentTarget", propPath: "value" }\` for local \`useState\`/\`useReducer\` hooks, OR \`stateTargetKind: "store"\`/\`stateStoreNodeId\`/\`stateKey\`/\`stateUpdateType: "set"\`/\`stateValueSource: { kind: "event_target", targetRef: "currentTarget", propPath: "value" }\` for shared Zustand stores. NEVER attach \`api_call\` or \`/api/auth/*\` routes to state-update or onChange actions!
- Better Auth client actions (\`signOut\`, \`signInWithEmail\`, \`signUpWithEmail\`, \`signInSocial\`): set \`authOperation\`/\`authProvider\`/\`authCallbackUrl\`.
- Domain Service API calls: set \`serviceNodeId\`/\`endpointId\`/\`method\`/\`route\` from context (NEVER invent \`/api/auth/*\`).
- WebSocket emit: set \`websocketNodeId\`/\`websocketEmitterId\`/\`websocketEmitterName\`.
NEVER copy actions from other pages.`,
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceFrontendContext(nodes, endpoints, page?.id)}`,
      config,
    });

    const matchedEp = findEndpointOnCanvas(endpoints, {
      serviceNodeId: semantic?.serviceNodeId,
      endpointId: semantic?.endpointId,
      method: semantic?.method ?? intentArgs.method,
      route: semantic?.route ?? intentArgs.route,
    });

    const requestedWsNodeId = semantic?.websocketNodeId ?? intentArgs.websocketNodeId;
    const requestedWsEmitterId = semantic?.websocketEmitterId ?? intentArgs.websocketEmitterId;
    const requestedWsEmitterName =
      semantic?.websocketEmitterName ?? intentArgs.websocketEmitterName;
    const wsNodes = nodes.filter((n) => n.type === "websocket");
    const matchedWsNode =
      (requestedWsNodeId ? wsNodes.find((w) => w.id === requestedWsNodeId) : undefined) ??
      (wsNodes.length === 1 && (requestedWsEmitterId || requestedWsEmitterName)
        ? wsNodes[0]
        : undefined);
    const matchedClientEmitters = Array.isArray(matchedWsNode?.data?.clientEmitters)
      ? (matchedWsNode.data.clientEmitters as Array<{ id?: string; name?: string; eventName?: string }>)
      : [];
    const matchedWsEmitter =
      (requestedWsEmitterId
        ? matchedClientEmitters.find((e) => e.id === requestedWsEmitterId)
        : undefined) ??
      (requestedWsEmitterName
        ? matchedClientEmitters.find(
          (e) =>
            String(e.name || e.eventName || "")
              .trim()
              .toLowerCase() === requestedWsEmitterName.trim().toLowerCase(),
        )
        : undefined);

    const resolvedActionName =
      semantic?.actionName ?? intentArgs.actionName ?? "handleActionClick";
    const resolvedHookName = semantic?.hookName ?? intentArgs.hookName;
    const resolvedHookCallMode = semantic?.hookCallMode ?? intentArgs.hookCallMode;
    const resolvedHookSetterName = semantic?.hookSetterName ?? intentArgs.hookSetterName;
    const resolvedStateKey = semantic?.stateKey ?? intentArgs.stateKey;
    const resolvedStateStoreNodeId =
      semantic?.stateStoreNodeId ?? intentArgs.stateStoreNodeId;
    const isLocalOrStateUpdate = Boolean(
      resolvedHookName || resolvedHookCallMode || resolvedStateKey || resolvedStateStoreNodeId,
    );
    const resolvedHookValueSource = semantic?.hookValueSource;
    const resolvedStateValueSource = semantic?.stateValueSource;
    const syntheticSteps: Array<Record<string, unknown>> = [];
    if (resolvedHookName || resolvedHookCallMode || resolvedHookSetterName) {
      syntheticSteps.push({
        type: "hook_call",
        ...(resolvedHookName ? { hookName: resolvedHookName } : {}),
        ...(resolvedHookCallMode ? { hookCallMode: resolvedHookCallMode } : {}),
        ...(resolvedHookSetterName ? { hookSetterName: resolvedHookSetterName } : {}),
        ...(resolvedHookValueSource
          ? { hookValueSource: resolvedHookValueSource }
          : resolvedHookCallMode !== "call"
            ? { hookValueSource: { kind: "event_target", targetRef: "currentTarget", propPath: "value" } }
            : {}),
      });
    }
    if (resolvedStateKey || resolvedStateStoreNodeId) {
      syntheticSteps.push({
        type: "state_mutation",
        ...(resolvedStateKey ? { stateKey: resolvedStateKey } : {}),
        ...(resolvedStateStoreNodeId ? { stateStoreNodeId: resolvedStateStoreNodeId } : {}),
        ...(semantic?.stateUpdateType ?? intentArgs.stateUpdateType
          ? { stateUpdateType: semantic?.stateUpdateType ?? intentArgs.stateUpdateType }
          : {}),
        ...(semantic?.stateActionName ?? intentArgs.stateActionName
          ? { stateActionName: semantic?.stateActionName ?? intentArgs.stateActionName }
          : {}),
        ...(resolvedStateValueSource
          ? { stateValueSource: resolvedStateValueSource }
          : { stateValueSource: { kind: "event_target", targetRef: "currentTarget", propPath: "value" } }),
      });
    }
    const resolvedEvent = resolveWebPageActionTriggerEvent({
      rawEvent: semantic?.event ?? intentArgs.event,
      actionName: resolvedActionName,
      componentTypes: semantic?.componentType ? [semantic.componentType] : [],
      actionSteps: syntheticSteps,
      hasHookOrStateIntent: isLocalOrStateUpdate,
      authOperation: semantic?.authOperation,
    });
    const resolvedRawRoute = semantic?.route ?? intentArgs.route;
    const skipAuthPlaceholderRoute =
      typeof resolvedRawRoute === "string" &&
      /^\/api\/auth(?:\/|$)/i.test(resolvedRawRoute.trim());

    return {
      webPageNodeId: semantic?.webPageNodeId ?? page?.id ?? intentArgs.webPageNodeId ?? "",
      ...(semantic?.sectionId ?? defaultSectionId
        ? { sectionId: semantic?.sectionId ?? defaultSectionId }
        : {}),
      ...(semantic?.sectionName ? { sectionName: semantic.sectionName } : {}),
      actionName: resolvedActionName,
      event: resolvedEvent,
      ...(semantic?.buttonLabel ? { buttonLabel: semantic.buttonLabel } : {}),
      ...(semantic?.componentType ? { componentType: semantic.componentType } : {}),
      ...(resolvedHookName ? { hookName: resolvedHookName } : {}),
      ...(semantic?.hookNodeId ?? intentArgs.hookNodeId
        ? { hookNodeId: semantic?.hookNodeId ?? intentArgs.hookNodeId }
        : {}),
      ...(semantic?.hookId ? { hookId: semantic.hookId } : {}),
      ...(resolvedHookCallMode ? { hookCallMode: resolvedHookCallMode } : {}),
      ...(resolvedHookSetterName ? { hookSetterName: resolvedHookSetterName } : {}),
      ...(semantic?.hookActionName ? { hookActionName: semantic.hookActionName } : {}),
      ...(semantic?.hookValueSource ? { hookValueSource: semantic.hookValueSource } : {}),
      ...(resolvedStateKey ? { stateKey: resolvedStateKey } : {}),
      ...(resolvedStateStoreNodeId ? { stateStoreNodeId: resolvedStateStoreNodeId } : {}),
      ...(semantic?.stateTargetKind ?? intentArgs.stateTargetKind
        ? { stateTargetKind: semantic?.stateTargetKind ?? intentArgs.stateTargetKind }
        : {}),
      ...(semantic?.stateUpdateType ?? intentArgs.stateUpdateType
        ? { stateUpdateType: semantic?.stateUpdateType ?? intentArgs.stateUpdateType }
        : {}),
      ...(semantic?.stateActionName ?? intentArgs.stateActionName
        ? { stateActionName: semantic?.stateActionName ?? intentArgs.stateActionName }
        : {}),
      ...(semantic?.stateValueSource ? { stateValueSource: semantic.stateValueSource } : {}),
      ...(matchedEp && !isLocalOrStateUpdate
        ? {
          serviceNodeId: matchedEp.nodeId,
          endpointId: matchedEp.id,
          method: String(matchedEp.type || "GET").toUpperCase(),
          route: matchedEp.name,
        }
        : !isLocalOrStateUpdate && !skipAuthPlaceholderRoute
          ? {
            ...(semantic?.serviceNodeId ? { serviceNodeId: semantic.serviceNodeId } : {}),
            ...(semantic?.endpointId ? { endpointId: semantic.endpointId } : {}),
            ...(semantic?.method ?? intentArgs.method
              ? { method: semantic?.method ?? intentArgs.method }
              : {}),
            ...(resolvedRawRoute
              ? {
                route: sanitizeServiceEndpointRoute(
                  resolvedRawRoute,
                  extractHumanConversationText(ctx.state),
                ),
              }
              : {}),
          }
          : {}),
      ...(matchedWsNode ? { websocketNodeId: matchedWsNode.id } : requestedWsNodeId ? { websocketNodeId: requestedWsNodeId } : {}),
      ...(matchedWsEmitter?.id
        ? { websocketEmitterId: matchedWsEmitter.id }
        : requestedWsEmitterId
          ? { websocketEmitterId: requestedWsEmitterId }
          : {}),
      ...(matchedWsEmitter?.name || matchedWsEmitter?.eventName || requestedWsEmitterName
        ? {
          websocketEmitterName:
            matchedWsEmitter?.name ||
            matchedWsEmitter?.eventName ||
            requestedWsEmitterName,
        }
        : {}),
      ...(semantic?.notifyMessage ? { notifyMessage: semantic.notifyMessage } : {}),
      ...(semantic?.authOperation ? { authOperation: semantic.authOperation } : {}),
      ...(semantic?.authProvider ? { authProvider: semantic.authProvider } : {}),
      ...(semantic?.authCallbackUrl ? { authCallbackUrl: semantic.authCallbackUrl } : {}),
    };
  },
});

// ─── 5b. remove_web_page_action ──────────────────────────────────────────────

const removeWebPageActionOutputSchema = z.object({
  webPageNodeId: z.string(),
  sectionId: z.string().optional(),
  sectionName: z.string().optional(),
  actionId: z.string().optional(),
  actionName: z.string().optional(),
  removeBoundComponents: z.boolean().optional(),
});

const removeWebPageActionIntentSchema = z
  .object({
    webPageNodeId: z.string().optional(),
    sectionId: z.string().optional(),
    sectionName: z.string().optional(),
    actionId: z.string().optional(),
    actionName: z.string().optional(),
    removeBoundComponents: z.boolean().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const removeWebPageActionGenerator = defineActionGenerator({
  toolName: "remove_web_page_action",
  intentSchema: removeWebPageActionIntentSchema,
  outputSchema: removeWebPageActionOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "webPageNodeId") &&
    (hasNonEmptyStringProp(raw, "actionId") || hasNonEmptyStringProp(raw, "actionName")),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const referencedAction = (ctx.state.referencedEntities ?? []).find(
      (r) => r.kind === "subItem" && r.subKind === "sectionAction",
    );
    const refPageId =
      referencedAction?.kind === "subItem" ? referencedAction.parentNodeId : undefined;
    const refSectionId =
      referencedAction?.kind === "subItem" ? referencedAction.ancestorIds?.[0] : undefined;
    const refActionId = referencedAction?.kind === "subItem" ? referencedAction.id : undefined;
    const refActionName =
      referencedAction?.kind === "subItem" ? referencedAction.name : undefined;

    const resolvedPageId = intentArgs.webPageNodeId ?? refPageId;
    const resolvedActionId = intentArgs.actionId ?? refActionId;
    const resolvedActionName = intentArgs.actionName ?? refActionName;
    const resolvedSectionId = intentArgs.sectionId ?? refSectionId;

    const page = findNodeByIdOrName(nodes, "webPage", resolvedPageId);

    if (page && (resolvedActionId || resolvedActionName)) {
      return {
        webPageNodeId: page.id,
        ...(resolvedSectionId ? { sectionId: resolvedSectionId } : {}),
        ...(intentArgs.sectionName ? { sectionName: intentArgs.sectionName } : {}),
        ...(resolvedActionId ? { actionId: resolvedActionId } : {}),
        ...(resolvedActionName ? { actionName: resolvedActionName } : {}),
        ...(intentArgs.removeBoundComponents !== undefined
          ? { removeBoundComponents: intentArgs.removeBoundComponents }
          : {}),
      };
    }

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "remove_web_page_action",
      semanticSchema: removeWebPageActionOutputSchema,
      systemPrompt:
        "Select the exact `webPageNodeId`, optional `sectionId`, and `actionId`/`actionName` of the WebPage section action to delete.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceFrontendContext(nodes, endpoints, page?.id)}`,
      config,
    });

    return {
      webPageNodeId:
        semantic?.webPageNodeId ?? page?.id ?? resolvedPageId ?? "",
      ...(semantic?.sectionId ?? resolvedSectionId
        ? { sectionId: semantic?.sectionId ?? resolvedSectionId }
        : {}),
      ...(semantic?.sectionName ?? intentArgs.sectionName
        ? { sectionName: semantic?.sectionName ?? intentArgs.sectionName }
        : {}),
      ...(semantic?.actionId ?? resolvedActionId
        ? { actionId: semantic?.actionId ?? resolvedActionId }
        : {}),
      ...(semantic?.actionName ?? resolvedActionName
        ? { actionName: semantic?.actionName ?? resolvedActionName }
        : {}),
      ...(semantic?.removeBoundComponents !== undefined
        ? { removeBoundComponents: semantic.removeBoundComponents }
        : {}),
    };
  },
});

// ─── 5c. rename_web_page_action ──────────────────────────────────────────────

const renameWebPageActionOutputSchema = z.object({
  webPageNodeId: z.string(),
  sectionId: z.string().optional(),
  sectionName: z.string().optional(),
  actionId: z.string().optional(),
  actionName: z.string().optional(),
  newActionName: z.string(),
  updateBoundComponentLabels: z.boolean().optional(),
});

const renameWebPageActionIntentSchema = z
  .object({
    webPageNodeId: z.string().optional(),
    sectionId: z.string().optional(),
    sectionName: z.string().optional(),
    actionId: z.string().optional(),
    actionName: z.string().optional(),
    newActionName: z.string().optional(),
    updateBoundComponentLabels: z.boolean().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const renameWebPageActionGenerator = defineActionGenerator({
  toolName: "rename_web_page_action",
  intentSchema: renameWebPageActionIntentSchema,
  outputSchema: renameWebPageActionOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "webPageNodeId") &&
    hasNonEmptyStringProp(raw, "newActionName") &&
    (hasNonEmptyStringProp(raw, "actionId") || hasNonEmptyStringProp(raw, "actionName")),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const referencedAction = (ctx.state.referencedEntities ?? []).find(
      (r) => r.kind === "subItem" && r.subKind === "sectionAction",
    );
    const refPageId =
      referencedAction?.kind === "subItem" ? referencedAction.parentNodeId : undefined;
    const refSectionId =
      referencedAction?.kind === "subItem" ? referencedAction.ancestorIds?.[0] : undefined;
    const refActionId = referencedAction?.kind === "subItem" ? referencedAction.id : undefined;
    const refActionName =
      referencedAction?.kind === "subItem" ? referencedAction.name : undefined;

    const resolvedPageId = intentArgs.webPageNodeId ?? refPageId;
    const resolvedActionId = intentArgs.actionId ?? refActionId;
    const resolvedActionName = intentArgs.actionName ?? refActionName;
    const resolvedSectionId = intentArgs.sectionId ?? refSectionId;
    const resolvedNewName = intentArgs.newActionName;

    const page = findNodeByIdOrName(nodes, "webPage", resolvedPageId);

    if (page && resolvedNewName && (resolvedActionId || resolvedActionName)) {
      return {
        webPageNodeId: page.id,
        ...(resolvedSectionId ? { sectionId: resolvedSectionId } : {}),
        ...(intentArgs.sectionName ? { sectionName: intentArgs.sectionName } : {}),
        ...(resolvedActionId ? { actionId: resolvedActionId } : {}),
        ...(resolvedActionName ? { actionName: resolvedActionName } : {}),
        newActionName: resolvedNewName,
        ...(intentArgs.updateBoundComponentLabels !== undefined
          ? { updateBoundComponentLabels: intentArgs.updateBoundComponentLabels }
          : {}),
      };
    }

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "rename_web_page_action",
      semanticSchema: renameWebPageActionOutputSchema,
      systemPrompt:
        "Select the exact `webPageNodeId`, optional `sectionId`, existing `actionId`/`actionName`, and `newActionName` to rename the WebPage section action in place.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceFrontendContext(nodes, endpoints, page?.id)}`,
      config,
    });

    return {
      webPageNodeId:
        semantic?.webPageNodeId ?? page?.id ?? resolvedPageId ?? "",
      ...(semantic?.sectionId ?? resolvedSectionId
        ? { sectionId: semantic?.sectionId ?? resolvedSectionId }
        : {}),
      ...(semantic?.sectionName ?? intentArgs.sectionName
        ? { sectionName: semantic?.sectionName ?? intentArgs.sectionName }
        : {}),
      ...(semantic?.actionId ?? resolvedActionId
        ? { actionId: semantic?.actionId ?? resolvedActionId }
        : {}),
      ...(semantic?.actionName ?? resolvedActionName
        ? { actionName: semantic?.actionName ?? resolvedActionName }
        : {}),
      newActionName: semantic?.newActionName ?? resolvedNewName ?? "renamedAction",
      ...(semantic?.updateBoundComponentLabels !== undefined
        ? { updateBoundComponentLabels: semantic.updateBoundComponentLabels }
        : {}),
    };
  },
});

// ─── 5d. remove_web_page_component ───────────────────────────────────────────

const removeWebPageComponentOutputSchema = z.object({
  webPageNodeId: z.string(),
  sectionId: z.string().optional(),
  sectionName: z.string().optional(),
  componentId: z.string().optional(),
  componentName: z.string().optional(),
  componentType: z.string().optional(),
});

const removeWebPageComponentIntentSchema = z
  .object({
    webPageNodeId: z.string().optional(),
    sectionId: z.string().optional(),
    sectionName: z.string().optional(),
    componentId: z.string().optional(),
    componentName: z.string().optional(),
    componentType: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const removeWebPageComponentGenerator = defineActionGenerator({
  toolName: "remove_web_page_component",
  intentSchema: removeWebPageComponentIntentSchema,
  outputSchema: removeWebPageComponentOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "webPageNodeId") &&
    (hasNonEmptyStringProp(raw, "componentId") ||
      hasNonEmptyStringProp(raw, "componentName") ||
      hasNonEmptyStringProp(raw, "componentType")),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const referencedComp = (ctx.state.referencedEntities ?? []).find(
      (r) => r.kind === "subItem" && r.subKind === "sectionComponent",
    );
    const refPageId =
      referencedComp?.kind === "subItem" ? referencedComp.parentNodeId : undefined;
    const refSectionId =
      referencedComp?.kind === "subItem" ? referencedComp.ancestorIds?.[0] : undefined;
    const refCompId = referencedComp?.kind === "subItem" ? referencedComp.id : undefined;
    const refCompName =
      referencedComp?.kind === "subItem" ? referencedComp.name : undefined;

    const page = resolveWebPageForGenerator(nodes, {
      webPageNodeId: intentArgs.webPageNodeId ?? refPageId,
      intentText: intentArgs.intent,
    });
    const resolvedCompId = intentArgs.componentId ?? refCompId;
    const resolvedCompName = intentArgs.componentName ?? refCompName;
    const resolvedSectionId = intentArgs.sectionId ?? refSectionId;

    if (page && (resolvedCompId || resolvedCompName || intentArgs.componentType)) {
      return {
        webPageNodeId: page.id,
        ...(resolvedSectionId ? { sectionId: resolvedSectionId } : {}),
        ...(intentArgs.sectionName ? { sectionName: intentArgs.sectionName } : {}),
        ...(resolvedCompId ? { componentId: resolvedCompId } : {}),
        ...(resolvedCompName ? { componentName: resolvedCompName } : {}),
        ...(intentArgs.componentType ? { componentType: intentArgs.componentType } : {}),
      };
    }

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "remove_web_page_component",
      semanticSchema: removeWebPageComponentOutputSchema,
      systemPrompt:
        "Select the exact `webPageNodeId`, optional `sectionId`, and `componentId`/`componentName`/`componentType` of the UI component binding to delete.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceFrontendContext(nodes, endpoints, page?.id)}`,
      config,
    });

    return {
      webPageNodeId: semantic?.webPageNodeId ?? page?.id ?? intentArgs.webPageNodeId ?? refPageId ?? "",
      ...(semantic?.sectionId ?? resolvedSectionId
        ? { sectionId: semantic?.sectionId ?? resolvedSectionId }
        : {}),
      ...(semantic?.sectionName ?? intentArgs.sectionName
        ? { sectionName: semantic?.sectionName ?? intentArgs.sectionName }
        : {}),
      ...(semantic?.componentId ?? resolvedCompId
        ? { componentId: semantic?.componentId ?? resolvedCompId }
        : {}),
      ...(semantic?.componentName ?? resolvedCompName
        ? { componentName: semantic?.componentName ?? resolvedCompName }
        : {}),
      ...(semantic?.componentType ?? intentArgs.componentType
        ? { componentType: semantic?.componentType ?? intentArgs.componentType }
        : {}),
    };
  },
});

// ─── 6. upsert_web_page_section ───────────────────────────────────────────────

const upsertWebPageSectionIntentSchema = z
  .object({
    webPageNodeId: z.string().optional(),
    sectionId: z.string().optional(),
    name: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertWebPageSectionGenerator = defineActionGenerator({
  toolName: "upsert_web_page_section",
  intentSchema: upsertWebPageSectionIntentSchema,
  outputSchema: upsertWebPageSectionBaseSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "webPageNodeId") &&
    hasNonEmptyStringProp(raw, "name") &&
    (hasNonEmptyArrayProp(raw, "actions") ||
      hasNonEmptyArrayProp(raw, "stateObjects") ||
      hasNonEmptyArrayProp(raw, "hookRefs") ||
      hasNonEmptyArrayProp(raw, "localHooks") ||
      hasNonEmptyArrayProp(raw, "componentBindings") ||
      hasNonEmptyStringProp(raw, "renderMode") ||
      hasNonEmptyStringProp(raw, "loadStrategy") ||
      hasNonEmptyStringProp(raw, "uiPrompt") ||
      hasNonEmptyStringProp(raw, "description") ||
      hasNonEmptyArrayProp(raw, "libraries") ||
      hasNonEmptyArrayProp(raw, "images") ||
      hasNonEmptyStringProp(raw, "primaryImageUrl")),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const page = resolveWebPageForGenerator(nodes, {
      webPageNodeId: intentArgs.webPageNodeId,
      intentText: intentArgs.intent,
    });
    const parsedSections = page ? pageSectionsSummarySchema.safeParse(page.data) : undefined;
    const wantsNewSection =
      typeof intentArgs.intent === "string" &&
      /\bnew\b[\s\S]{0,25}\bsection\b|\bcreate\s+(?:a\s+)?section\b|\badd\s+(?:a\s+)?(?:new\s+)?section\b/i.test(
        intentArgs.intent,
      );
    const existingSection = parsedSections?.success
      ? parsedSections.data.sections?.find(
        (s) =>
          (intentArgs.sectionId && s.id === intentArgs.sectionId) ||
          (intentArgs.name &&
            s.name.trim().toLowerCase() === intentArgs.name.trim().toLowerCase()),
      ) ??
      (!intentArgs.name && !wantsNewSection ? parsedSections.data.sections?.[0] : undefined)
      : undefined;
    const targetPageDesc = page
      ? `"${String(page.data?.route || page.data?.label || page.id)}" (${page.id})${isAuthRoutePage(page) ? " [AUTH PAGE: ONLY auth fields/actions like email/password/signInWithEmail/signUpWithEmail — NEVER add chat/messages/inputText/sendMessage or unrelated domain state/actions]" : ""}`
      : "(unspecified WebPage)";

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_web_page_section",
      semanticSchema: upsertWebPageSectionBaseSchema.omit({ webPageNodeId: true, sectionId: true }),
      systemPrompt:
        `Target WebPage: ${targetPageDesc}. Design ONLY THIS WebPage section's \`localHooks[]\` (section-scoped React hooks like \`useState\`, \`useReducer\`, \`useMemo\`, \`useCallback\`, \`useRef\`, \`useEffect\`, \`useContext\` — USE THIS for single-page form inputs like \`email\`/\`password\`, local UI toggles, drafts, refs, and derived values), \`stateObjects[]\` (ONLY for UI-rendered slices of a shared cross-page/layout/multi-section \`StateStoreNode\` via \`storeId\`+\`fieldId\` and \`customTypeId\`), \`hookRefs[]\` (shared App/Zone HookNode items by \`hookNodeId\`+\`hookId\`/\`hookName\`), declarative \`actions[]\` (\`onMount\`, \`submit\`, \`click\`, \`sse\`, \`websocket\` with \`actionSteps[]\`: \`api_call\`, \`websocket_emit\`, \`hook_call\` for local hooks, \`state_mutation\` for shared stores, \`navigation\`, \`notification\`, \`auth\`, \`browser_storage\`, \`storage_put\`, \`condition\`), and \`componentBindings[]\`. NEVER emit \`custom_code\` and NEVER copy state/hooks/actions belonging to other WebPages.`,
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceFrontendContext(nodes, endpoints, page?.id)}`,
      config,
    });

    const resolvedName = semantic?.name ?? intentArgs.name ?? existingSection?.name ?? "Main Content";
    const matchedSectionByResolvedName =
      existingSection ??
      (parsedSections?.success && !wantsNewSection
        ? parsedSections.data.sections?.find(
          (s) => s.name.trim().toLowerCase() === resolvedName.trim().toLowerCase(),
        )
        : undefined);

    return {
      webPageNodeId: page?.id ?? intentArgs.webPageNodeId ?? "",
      ...(matchedSectionByResolvedName &&
        (intentArgs.sectionId ||
          (!intentArgs.name && !wantsNewSection) ||
          matchedSectionByResolvedName.name.trim().toLowerCase() === resolvedName.trim().toLowerCase())
        ? { sectionId: matchedSectionByResolvedName.id }
        : {}),
      ...semantic,
      name: resolvedName,
    };
  },
});

// ─── 7. upsert_page_ref ───────────────────────────────────────────────────────

const upsertPageRefOutputSchema = z.object({
  nodeId: z.string().optional(),
  targetPageId: z.string(),
  label: z.string().optional(),
  description: z.string().optional(),
});

const upsertPageRefIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    targetPageId: z.string().optional(),
    targetRoute: z.string().optional(),
    label: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertPageRefGenerator = defineActionGenerator({
  toolName: "upsert_page_ref",
  intentSchema: upsertPageRefIntentSchema,
  outputSchema: upsertPageRefOutputSchema,
  hasRequiredStructure: (raw) => hasNonEmptyStringProp(raw, "targetPageId"),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const directPage = findNodeByIdOrName(
      nodes,
      "webPage",
      intentArgs.targetPageId,
      intentArgs.targetRoute ?? intentArgs.label,
    );

    const semantic = directPage
      ? null
      : await invokeSemanticGenerator({
        llm,
        toolName: "upsert_page_ref",
        semanticSchema: upsertPageRefOutputSchema,
        systemPrompt: "Pick the exact target `webPage` `targetPageId` from context.",
        userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceFrontendContext(nodes, endpoints)}`,
        config,
      });

    const targetPage =
      directPage ??
      findNodeByIdOrName(nodes, "webPage", semantic?.targetPageId) ??
      nodes.find((n) => n.type === "webPage");
    const parsedTarget = targetPage ? safeParseWebPageData(targetPage.data) : undefined;
    const existingRef =
      findNodeByIdOrName(nodes, "page_ref", intentArgs.nodeId) ??
      nodes.find((n) => n.type === "page_ref" && n.data?.targetPageId === targetPage?.id);

    return {
      ...(existingRef ? { nodeId: existingRef.id } : {}),
      targetPageId: targetPage?.id ?? semantic?.targetPageId ?? intentArgs.targetPageId ?? "",
      label:
        semantic?.label ??
        intentArgs.label ??
        (parsedTarget?.success ? parsedTarget.data.label : "Page Ref"),
      ...(semantic?.description ? { description: semantic.description } : {}),
    };
  },
});

// ─── 8. upsert_state_store ────────────────────────────────────────────────────

const stateStoreFieldSchema = globalStoreFieldSchema
  .pick({
    name: true,
    isArray: true,
    required: true,
    description: true,
    customTypeId: true,
  })
  .extend({
    id: z.string().optional(),
    type: z.string().default("string"),
  });

const stateStoreActionSchema = globalStoreActionSchema
  .pick({
    name: true,
    targetFieldId: true,
    targetFieldName: true,
    actionType: true,
    code: true,
    description: true,
  })
  .extend({
    id: z.string().optional(),
  });

const stateStoreOutputSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string().optional(),
  storeName: z.string(),
  targetWebAppId: z.string().optional(),
  targetPageId: z.string().optional(),
  description: z.string().optional(),
  fields: z.array(stateStoreFieldSchema),
  actions: z.array(stateStoreActionSchema).optional(),
  bindToSection: z
    .object({
      webPageNodeId: z.string(),
      sectionId: z.string(),
      fieldNames: z.array(z.string()).optional(),
    })
    .optional(),
});

const stateStoreIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    storeName: z.string().optional(),
    label: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertStateStoreGenerator = defineActionGenerator({
  toolName: "upsert_state_store",
  intentSchema: stateStoreIntentSchema,
  outputSchema: stateStoreOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "storeName") && hasNonEmptyArrayProp(raw, "fields"),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const existing = findNodeByIdOrName(
      nodes,
      "state_store",
      intentArgs.nodeId,
      intentArgs.storeName ?? intentArgs.label,
    );
    const parsedExisting = existing
      ? safeParseAuthoritativeNodeData("state_store", existing.data, stateStoreNodeDataSchema)
      : undefined;
    const webApp = nodes.find((n) => n.type === "webApp");

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_state_store",
      semanticSchema: stateStoreOutputSchema.omit({ nodeId: true, targetWebAppId: true }),
      systemPrompt:
        "Design a domain-scoped Zustand StateStore ONLY for shared cross-page, layout-to-page, or multi-section client state (`storeName`, typed `fields[]` referencing `customTypeId` from TypesNode/entities when non-primitive, and reducer `actions[]`). Do NOT create stores for single-page form inputs or ephemeral UI toggles.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceFrontendContext(nodes, endpoints)}`,
      config,
    });

    const storeName =
      semantic?.storeName ??
      intentArgs.storeName ??
      ((parsedExisting?.success ? parsedExisting.data.storeName : undefined) || "useAppStore");
    return {
      ...(existing ? { nodeId: existing.id } : {}),
      ...(webApp ? { targetWebAppId: webApp.id } : {}),
      ...semantic,
      storeName,
      label: semantic?.label ?? intentArgs.label ?? storeName,
      fields: semantic?.fields?.length ? semantic.fields : [{ name: "items", type: "string[]" }],
    };
  },
});

// ─── 9. upsert_browser_storage ────────────────────────────────────────────────

const browserStorageOutputSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string().optional(),
  storageName: z.string().optional(),
  storageEngine: z.enum(["localStorage", "sessionStorage"]).default("localStorage"),
  namespace: z.string().optional(),
  description: z.string().optional(),
  targetWebAppId: z.string().optional(),
  targetPageId: z.string().optional(),
  targetPageIds: z.array(z.string()).optional(),
  keys: z.array(
    browserStorageKeySchema.extend({
      id: z.string().optional(),
    }),
  ),
});

const browserStorageIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    storageName: z.string().optional(),
    storageEngine: z.enum(["localStorage", "sessionStorage"]).optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertBrowserStorageGenerator = defineActionGenerator({
  toolName: "upsert_browser_storage",
  intentSchema: browserStorageIntentSchema,
  outputSchema: browserStorageOutputSchema,
  hasRequiredStructure: (raw) => hasNonEmptyArrayProp(raw, "keys"),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const existing = findNodeByIdOrName(
      nodes,
      "browser_storage",
      intentArgs.nodeId,
      intentArgs.storageName,
    );
    const parsedExisting = existing
      ? safeParseAuthoritativeNodeData(
        "browser_storage",
        existing.data,
        browserStorageNodeDataSchema,
      )
      : undefined;
    const webApp = nodes.find((n) => n.type === "webApp");

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_browser_storage",
      semanticSchema: browserStorageOutputSchema.omit({ nodeId: true, targetWebAppId: true }),
      systemPrompt: "Design the BrowserStorage keys (`localStorage` or `sessionStorage`).",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceFrontendContext(nodes, endpoints)}`,
      config,
    });

    return {
      ...(existing ? { nodeId: existing.id } : {}),
      ...(webApp ? { targetWebAppId: webApp.id } : {}),
      ...semantic,
      storageEngine:
        semantic?.storageEngine ??
        intentArgs.storageEngine ??
        ((parsedExisting?.success ? parsedExisting.data.storageEngine : undefined) || "localStorage"),
      keys: semantic?.keys?.length ? semantic.keys : [{ name: "preferences", type: "object" as const }],
    };
  },
});

// ─── 10. upsert_custom_hook ───────────────────────────────────────────────────

const customHookOutputSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string().optional(),
  hookName: z.string().optional(),
  scope: z.enum(["app", "zone"]).default("zone"),
  zoneId: z.string().optional(),
  hookType: z.enum(["custom", "useSyncExternalStore", "useContext"]).optional(),
  shareMode: z.enum(["provider", "custom-hook"]).optional(),
  targetWebAppId: z.string().optional(),
  description: z.string().optional(),
  valueType: z.string().optional(),
  initialValue: z.string().optional(),
  providerName: z.string().optional(),
  inputParams: z
    .array(
      parameterInputSchema
        .pick({ required: true, description: true })
        .extend({ name: z.string(), type: z.string() }),
    )
    .optional(),
  returnSchema: z
    .array(
      parameterInputSchema
        .pick({ description: true })
        .extend({ name: z.string(), type: z.string() }),
    )
    .optional(),
  logicMode: z.enum(["natural_language", "code", "steps"]).optional(),
  prompt: z.string().optional(),
  code: z.string().optional(),
  actionSteps: z.array(hookActionStepSchema).optional(),
  hasCleanup: z.boolean().optional(),
  cleanupSteps: z.array(hookActionStepSchema).optional(),
  attachToWebPageIds: z.array(z.string()).optional(),
  attachToSections: z
    .array(
      z.object({
        webPageNodeId: z.string(),
        sectionId: z.string().optional(),
        sectionName: z.string().optional(),
        hookName: z.string().optional(),
      }),
    )
    .optional(),
});

const customHookIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    hookName: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertCustomHookGenerator = defineActionGenerator({
  toolName: "upsert_custom_hook",
  intentSchema: customHookIntentSchema,
  outputSchema: customHookOutputSchema,
  hasRequiredStructure: (raw) => hasNonEmptyStringProp(raw, "hookName"),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const existing = findNodeByIdOrName(nodes, "hook", intentArgs.nodeId, intentArgs.hookName);
    const parsedExisting = existing
      ? safeParseAuthoritativeNodeData("hook", existing.data, hookNodeDataSchema)
      : undefined;
    const webApp = nodes.find((n) => n.type === "webApp");

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_custom_hook",
      semanticSchema: customHookOutputSchema.omit({ nodeId: true, targetWebAppId: true }),
      systemPrompt:
        "Design a shared App/Zone HookNode item (`hookName` starting with 'use', `scope`: 'app'|'zone', `zoneId` if zone, `hookType`: ONLY 'custom' | 'useSyncExternalStore' | 'useContext', `shareMode`: 'provider'|'custom-hook', `inputParams`, `returnSchema`, `logicMode`: 'steps'|'natural_language'|'code', `actionSteps` [for `hookType: 'custom'`, use `{ type: 'define_hook', defineHookType, defineHookVarName, defineHookSetterName, defineHookValueType, defineHookInitialValue, defineHookDeps, defineHookCode }` to declare internal useState/useReducer/useRef/useMemo/useCallback/useEffect hooks, plus `api_call`, `transform`, `state_mutation`, etc.], and `attachToSections` / `attachToWebPageIds`). Component-local hooks (useState, useMemo, useRef, useEffect) at page/section level belong in `upsert_web_page_section` `localHooks`, NOT as top-level items on HookNode.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceFrontendContext(nodes, endpoints)}`,
      config,
    });

    const existingHooks = parsedExisting?.success ? parsedExisting.data.reactHooks || [] : [];
    const matchedHookName = existingHooks.find((h) => h.name === intentArgs.hookName)?.name;
    const hookName = String(
      semantic?.hookName ?? intentArgs.hookName ?? matchedHookName ?? "useCustomHook",
    );

    return {
      ...(existing ? { nodeId: existing.id } : {}),
      ...(webApp ? { targetWebAppId: webApp.id } : {}),
      ...semantic,
      hookName,
      scope: semantic?.scope ?? "zone",
    };
  },
});

// ─── 11. inspect_studio_tree & inspect_studio_components ──────────────────────

const inspectStudioComponentsOutputSchema = z.object({
  category: z
    .enum(["layout", "form", "display", "overlay", "navigation", "ai", "html"])
    .optional(),
  query: z.string().optional(),
  componentTypes: z.array(z.string()).optional(),
  limit: z.number().int().min(1).max(60).optional(),
});

export const inspectStudioComponentsGenerator = defineActionGenerator({
  toolName: "inspect_studio_components",
  intentSchema: inspectStudioComponentsOutputSchema.extend({
    intent: z.string().optional(),
  }).passthrough(),
  outputSchema: inspectStudioComponentsOutputSchema,
  hasRequiredStructure: () => true,
  generate: async ({ intentArgs }) => ({
    ...(intentArgs.category ? { category: intentArgs.category } : {}),
    ...(intentArgs.query ? { query: intentArgs.query } : {}),
    ...(intentArgs.componentTypes ? { componentTypes: intentArgs.componentTypes } : {}),
    ...(intentArgs.limit ? { limit: intentArgs.limit } : {}),
  }),
});

const inspectStudioTreeOutputSchema = z.object({
  webPageNodeId: z.string().optional(),
  route: z.string().optional(),
  webAppNodeId: z.string().optional(),
  includeAvailableBindings: z.boolean().optional(),
  maxDepth: z.number().int().min(1).max(16).optional(),
});

const inspectStudioTreeIntentSchema = z
  .object({
    webPageNodeId: z.string().optional(),
    route: z.string().optional(),
    webAppNodeId: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const inspectStudioTreeGenerator = defineActionGenerator({
  toolName: "inspect_studio_tree",
  intentSchema: inspectStudioTreeIntentSchema,
  outputSchema: inspectStudioTreeOutputSchema,
  hasRequiredStructure: () => true,
  generate: async ({ intentArgs, nodes }) => {
    const page = findNodeByIdOrName(
      nodes,
      "webPage",
      intentArgs.webPageNodeId,
      intentArgs.route,
    );
    const webApp =
      findNodeByIdOrName(nodes, "webApp", intentArgs.webAppNodeId) ??
      nodes.find((n) => n.type === "webApp");
    return {
      ...(page ? { webPageNodeId: page.id } : intentArgs.webPageNodeId ? { webPageNodeId: intentArgs.webPageNodeId } : {}),
      ...(intentArgs.route ? { route: intentArgs.route } : {}),
      ...(webApp ? { webAppNodeId: webApp.id } : {}),
    };
  },
});

// ─── 12. upsert_studio_tree ───────────────────────────────────────────────────

function buildStudioSemanticLayoutFields() {
  return {
    frameLayout: z
      .object({
        display: z.enum(["stack-v", "stack-h", "grid", "free"]).optional(),
        gap: z.number().optional(),
        wrap: z.boolean().optional(),
        padding: z
          .object({
            top: z.number(),
            right: z.number(),
            bottom: z.number(),
            left: z.number(),
          })
          .optional(),
        alignItems: z.enum(["start", "center", "end", "stretch"]).optional(),
        justifyContent: z.enum(["start", "center", "end", "between", "around"]).optional(),
        gridColumns: z.number().optional(),
        gridMinColWidthPx: z.number().optional(),
      })
      .optional(),
    layout: z
      .object({
        widthMode: z.enum(["fill", "hug", "fixed", "relative", "viewport"]).optional(),
        widthValue: z.string().optional(),
        heightMode: z.enum(["fill", "hug", "fixed", "relative", "viewport"]).optional(),
        heightValue: z.string().optional(),
        minWidth: z.string().optional(),
        maxWidth: z.string().optional(),
        minHeight: z.string().optional(),
        maxHeight: z.string().optional(),
      })
      .optional(),
  };
}

function buildStudioSemanticNodeBaseFields() {
  return {
    id: z.string().optional(),
    nodeType: z.enum(["frame", "component", "children-slot"]).optional(),
    componentType: z
      .string()
      .optional()
      .describe(
        "Shadcn/Studio componentType (e.g. 'card', 'input', 'button', 'alert', 'text', 'label', 'form', 'field', 'badge', 'table', 'tabs', 'sidebar', 'topbar', 'children-slot')",
      ),
    name: z.string(),
    label: z.string().optional(),
    variant: z.string().optional(),
    placeholder: z.string().optional(),
    description: z.string().optional(),
    href: z.string().optional(),
    src: z.string().optional(),
    alt: z.string().optional(),
    htmlTag: z
      .enum(["div", "section", "header", "main", "aside", "footer", "nav"])
      .optional(),
    renderMode: z.enum(["server", "client"]).optional(),
    valueStateName: z.string().optional(),
    valueSourceType: z.enum(["store", "local"]).optional(),
    valueStoreName: z.string().optional(),
    disabledStateName: z.string().optional(),
    loadingStateName: z.string().optional(),
    triggerEvent: z.string().optional(),
    actionId: z.string().optional(),
    actionName: z.string().optional(),
    ...buildStudioSemanticLayoutFields(),
    style: z.record(z.string(), z.unknown()).optional(),
    propMappings: z.record(z.string(), z.unknown()).optional(),
    visibilityRule: z
      .object({
        mode: z.enum([
          "always",
          "state_truthy",
          "state_falsy",
          "equals",
          "not_equals",
          "expression",
        ]),
        stateName: z.string().optional(),
        storeName: z.string().optional(),
        compareValue: z.string().optional(),
        expression: z.string().optional(),
      })
      .optional(),
  };
}

// Fresh non-recursive Zod instances per level so `toJsonSchema` emits zero `$ref` pointers.
function buildStudioSemanticNodeSchema(depth: number): z.ZodObject<z.ZodRawShape> {
  if (depth <= 0) {
    return z.object(buildStudioSemanticNodeBaseFields());
  }
  return z.object({
    ...buildStudioSemanticNodeBaseFields(),
    children: z.array(buildStudioSemanticNodeSchema(depth - 1)).optional(),
    slots: z.record(z.string(), z.array(buildStudioSemanticNodeSchema(depth - 1))).optional(),
  });
}

function buildStudioSemanticPatchSchema() {
  return z
    .object({
      ...buildStudioSemanticNodeBaseFields(),
      display: z.enum(["stack-v", "stack-h", "grid", "free"]).optional(),
      gap: z.number().optional(),
      wrap: z.boolean().optional(),
      padding: z
        .object({
          top: z.number(),
          right: z.number(),
          bottom: z.number(),
          left: z.number(),
        })
        .optional(),
      alignItems: z.enum(["start", "center", "end", "stretch"]).optional(),
      justifyContent: z.enum(["start", "center", "end", "between", "around"]).optional(),
      gridColumns: z.number().optional(),
      widthMode: z.enum(["fill", "hug", "fixed", "relative", "viewport"]).optional(),
      widthValue: z.string().optional(),
      heightMode: z.enum(["fill", "hug", "fixed", "relative", "viewport"]).optional(),
      heightValue: z.string().optional(),
      maxWidth: z.string().optional(),
      minHeight: z.string().optional(),
    })
    .partial();
}

async function loadStudioTreeContextForGenerator(
  ctx: Pick<BaseActionGeneratorContext, "state" | "nodes">,
  page: Parameters<typeof resolveStudioRootForNode>[0] | undefined,
): Promise<string> {
  if (!page || !ctx.state.projectId || !ctx.state.convexUrl) {
    return "";
  }
  try {
    const studioState = await fetchProjectStudioState(
      getConvexClient(ctx.state),
      ctx.state.projectId,
    );
    const { root } = resolveStudioRootForNode(page, studioState.studioDocsMap);
    const summaryLines = summarizeStudioNodesForPrompt(root);
    return summaryLines.length > 0
      ? `\n\nExisting Studio Tree (${page.id}):\n${summaryLines.join("\n")}`
      : "";
  } catch {
    return "";
  }
}

function hasNonEmptyStudioChildren(raw: object): boolean {
  const rec = raw as Record<string, unknown>;
  const rootFrame = rec.rootFrame;
  if (!rootFrame || typeof rootFrame !== "object" || Array.isArray(rootFrame)) {
    return false;
  }
  const children = (rootFrame as Record<string, unknown>).children;
  return Array.isArray(children) && children.length > 0;
}

const upsertStudioTreeSemanticSchema = z.object({
  route: z.string().optional(),
  mode: z.enum(["replace_root", "append_children"]).optional(),
  targetFrameId: z.string().optional(),
  rootFrame: buildStudioSemanticNodeSchema(3),
});

const upsertStudioTreeOutputSchema = z.object({
  webPageNodeId: z.string().optional(),
  route: z.string().optional(),
  mode: z.enum(["replace_root", "append_children"]).optional(),
  targetFrameId: z.string().optional(),
  rootFrame: studioDraftNodeSchema,
});

const upsertStudioTreeIntentSchema = z
  .object({
    webPageNodeId: z.string().optional(),
    route: z.string().optional(),
    mode: z.enum(["replace_root", "append_children"]).optional(),
    targetFrameId: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertStudioTreeGenerator = defineActionGenerator({
  toolName: "upsert_studio_tree",
  intentSchema: upsertStudioTreeIntentSchema,
  outputSchema: upsertStudioTreeOutputSchema,
  hasRequiredStructure: (raw) => {
    const rec = raw as Record<string, unknown>;
    const rootFrame = rec?.rootFrame;
    if (!rootFrame || typeof rootFrame !== "object" || Array.isArray(rootFrame)) {
      return false;
    }
    if (rec.mode === "append_children") {
      return hasNonEmptyStudioChildren(raw);
    }
    return true;
  },
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const page = findNodeByIdOrName(
      nodes,
      "webPage",
      intentArgs.webPageNodeId,
      intentArgs.route,
    );
    const studioTreeContext = await loadStudioTreeContextForGenerator(ctx, page);
    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_studio_tree",
      semanticSchema: upsertStudioTreeSemanticSchema,
      systemPrompt:
        "Design a Webpage Studio v2 `rootFrame` (`nodeType: 'frame'`, `frameLayout: { display: 'stack-v'|'stack-h'|'grid', gap, padding }`, `children: [...]`) using Shadcn/Studio componentTypes (`card`, `button`, `input`, `alert`, `text`, `label`, `table`, `tabs`, `sidebar`, `topbar`, `badge`, `children-slot` on layouts) and valid `actionName`/`valueStateName` bindings. For `mode: 'append_children'`, `rootFrame.children[]` MUST be non-empty and contain the actual nodes to append.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceFrontendContext(nodes, endpoints, page?.id)}${studioTreeContext}`,
      config,
    });
    const rawRootFrame = (intentArgs as Record<string, unknown>).rootFrame;
    const fallbackRootFrame =
      rawRootFrame && typeof rawRootFrame === "object" && !Array.isArray(rawRootFrame)
        ? (rawRootFrame as z.infer<typeof studioDraftNodeSchema>)
        : {
          name: "Page Root",
          nodeType: "frame" as const,
          frameLayout: { display: "stack-v" as const, gap: 16 },
          children: [],
        };
    return {
      ...(page ? { webPageNodeId: page.id } : intentArgs.webPageNodeId ? { webPageNodeId: intentArgs.webPageNodeId } : {}),
      ...(intentArgs.route ? { route: intentArgs.route } : {}),
      ...(intentArgs.mode ? { mode: intentArgs.mode } : {}),
      ...(intentArgs.targetFrameId ? { targetFrameId: intentArgs.targetFrameId } : {}),
      ...(semantic ?? {}),
      mode: semantic?.mode ?? intentArgs.mode,
      targetFrameId: semantic?.targetFrameId ?? intentArgs.targetFrameId,
      rootFrame: (semantic?.rootFrame as z.infer<typeof studioDraftNodeSchema> | undefined) ?? fallbackRootFrame,
    };
  },
});

// ─── 13. mutate_studio_node ───────────────────────────────────────────────────

const mutateStudioOperationSchema = z.enum([
  "insert",
  "update",
  "move",
  "reorder",
  "wrap",
  "unwrap",
  "group",
  "duplicate",
  "delete",
]);

const mutateStudioNodeSemanticSchema = z.object({
  route: z.string().optional(),
  operation: z.enum([
    "insert",
    "update",
    "move",
    "reorder",
    "wrap",
    "unwrap",
    "group",
    "duplicate",
    "delete",
  ]),
  targetNodeId: z.string().optional(),
  targetNodeIds: z.array(z.string()).optional(),
  orderedChildIds: z.array(z.string()).min(1).optional(),
  parentFrameId: z.string().optional(),
  slotKey: z.string().optional(),
  index: z.number().int().min(0).optional(),
  wrapDisplay: z.enum(["stack-v", "stack-h", "grid", "free"]).optional(),
  node: buildStudioSemanticNodeSchema(2).optional(),
  patch: buildStudioSemanticPatchSchema().optional(),
});

const mutateStudioNodeOutputSchema = z.object({
  webPageNodeId: z.string().optional(),
  route: z.string().optional(),
  operation: mutateStudioOperationSchema,
  targetNodeId: z.string().optional(),
  targetNodeIds: z.array(z.string()).optional(),
  orderedChildIds: z.array(z.string()).min(1).optional(),
  parentFrameId: z.string().optional(),
  slotKey: z.string().optional(),
  index: z.number().int().min(0).optional(),
  wrapDisplay: studioFrameDisplaySchema.optional(),
  node: studioDraftNodeSchema.optional(),
  patch: studioDraftNodePatchSchema.optional(),
});

const mutateStudioNodeIntentSchema = z
  .object({
    webPageNodeId: z.string().optional(),
    route: z.string().optional(),
    operation: mutateStudioOperationSchema.optional(),
    targetNodeId: z.string().optional(),
    parentFrameId: z.string().optional(),
    slotKey: z.string().optional(),
    orderedChildIds: z.array(z.string()).optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const mutateStudioNodeGenerator = defineActionGenerator({
  toolName: "mutate_studio_node",
  intentSchema: mutateStudioNodeIntentSchema,
  outputSchema: mutateStudioNodeOutputSchema,
  hasRequiredStructure: (raw) => {
    const rec = raw as Record<string, unknown>;
    if (!hasNonEmptyStringProp(raw, "operation")) return false;
    switch (rec.operation) {
      case "insert": {
        const node = rec.node;
        return Boolean(
          node &&
          typeof node === "object" &&
          !Array.isArray(node) &&
          hasNonEmptyStringProp(node, "name"),
        );
      }
      case "update": {
        const patch = rec.patch;
        return (
          hasNonEmptyStringProp(raw, "targetNodeId") &&
          Boolean(
            patch &&
            typeof patch === "object" &&
            !Array.isArray(patch) &&
            Object.keys(patch).length > 0,
          )
        );
      }
      case "reorder":
        return hasNonEmptyArrayProp(raw, "orderedChildIds");
      case "group":
        return hasNonEmptyArrayProp(raw, "targetNodeIds");
      case "move":
      case "wrap":
      case "unwrap":
      case "duplicate":
      case "delete":
        return hasNonEmptyStringProp(raw, "targetNodeId");
      default:
        return false;
    }
  },
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const page = findNodeByIdOrName(
      nodes,
      "webPage",
      intentArgs.webPageNodeId,
      intentArgs.route,
    );
    const studioTreeContext = await loadStudioTreeContextForGenerator(ctx, page);
    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "mutate_studio_node",
      semanticSchema: mutateStudioNodeSemanticSchema,
      systemPrompt:
        "Specify the exact `operation` ('insert'|'update'|'move'|'reorder'|'wrap'|'unwrap'|'group'|'duplicate'|'delete') and matching required fields using IDs from the Existing Studio Tree: for 'insert' you MUST return a complete `node` object (with `name`, `nodeType`, `componentType`, `label`, `placeholder`, `valueStateName`, `actionName`, etc.); for 'update' return `targetNodeId` + non-empty `patch`; for 'reorder' return `orderedChildIds`.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceFrontendContext(nodes, endpoints, page?.id)}${studioTreeContext}`,
      config,
    });
    const rawArgs = intentArgs as Record<string, unknown>;
    return {
      ...(page ? { webPageNodeId: page.id } : intentArgs.webPageNodeId ? { webPageNodeId: intentArgs.webPageNodeId } : {}),
      ...(intentArgs.route ? { route: intentArgs.route } : {}),
      ...(intentArgs.targetNodeId ? { targetNodeId: intentArgs.targetNodeId } : {}),
      ...(intentArgs.parentFrameId ? { parentFrameId: intentArgs.parentFrameId } : {}),
      ...(intentArgs.slotKey ? { slotKey: intentArgs.slotKey } : {}),
      ...(Array.isArray(rawArgs.targetNodeIds)
        ? { targetNodeIds: rawArgs.targetNodeIds as string[] }
        : {}),
      ...(Array.isArray(intentArgs.orderedChildIds) && intentArgs.orderedChildIds.length > 0
        ? { orderedChildIds: intentArgs.orderedChildIds }
        : {}),
      ...(typeof rawArgs.index === "number" ? { index: rawArgs.index } : {}),
      ...(rawArgs.node && typeof rawArgs.node === "object" && !Array.isArray(rawArgs.node)
        ? { node: rawArgs.node as z.infer<typeof studioDraftNodeSchema> }
        : {}),
      ...(rawArgs.patch && typeof rawArgs.patch === "object" && !Array.isArray(rawArgs.patch)
        ? { patch: rawArgs.patch as z.infer<typeof studioDraftNodePatchSchema> }
        : {}),
      ...((semantic ?? {}) as Partial<z.infer<typeof mutateStudioNodeOutputSchema>>),
      operation: semantic?.operation ?? intentArgs.operation ?? "update",
    };
  },
});

// ─── 14. upsert_studio_theme_and_components ───────────────────────────────────

const upsertStudioThemeOutputSchema = z.object({
  webAppNodeId: z.string().optional(),
  themeTokens: themeDesignTokensSchema.optional(),
  upsertCustomComponents: z.array(customStudioComponentSchema).optional(),
  removeCustomComponentIds: z.array(z.string()).optional(),
});

const upsertStudioThemeIntentSchema = z
  .object({
    webAppNodeId: z.string().optional(),
    presetId: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertStudioThemeAndComponentsGenerator = defineActionGenerator({
  toolName: "upsert_studio_theme_and_components",
  intentSchema: upsertStudioThemeIntentSchema,
  outputSchema: upsertStudioThemeOutputSchema,
  hasRequiredStructure: (raw) =>
    Boolean(
      raw &&
      typeof raw === "object" &&
      ("themeTokens" in raw ||
        "upsertCustomComponents" in raw ||
        "removeCustomComponentIds" in raw),
    ),
  generate: async (ctx) => {
    const { intentArgs, nodes, llm, config } = ctx;
    const webApp =
      findNodeByIdOrName(nodes, "webApp", intentArgs.webAppNodeId) ??
      nodes.find((n) => n.type === "webApp");
    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_studio_theme_and_components",
      semanticSchema: upsertStudioThemeOutputSchema.omit({ webAppNodeId: true }),
      systemPrompt:
        "Configure WebApp Webpage Studio `themeTokens` (`presetId`, `light`/`dark` palette tokens, `radiusRem`, `fontSans`, `fontMono`, `darkModeDefault`) and/or `upsertCustomComponents`.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceAuthAndWebAppContext(nodes)}`,
      config,
    });
    return {
      ...(webApp ? { webAppNodeId: webApp.id } : {}),
      ...semantic,
    };
  },
});

// ─── 15. configure_web_page_realtime_and_cleanup ──────────────────────────────

const realtimeAndCleanupIntentSchema = z
  .object({
    webPageNodeId: z.string().optional(),
    route: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const configureWebPageRealtimeAndCleanupGenerator = defineActionGenerator({
  toolName: "configure_web_page_realtime_and_cleanup",
  intentSchema: realtimeAndCleanupIntentSchema,
  outputSchema: configureWebPageRealtimeAndCleanupBaseSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "webPageNodeId") &&
    Boolean(
      raw &&
      typeof raw === "object" &&
      ("websocketListeners" in raw ||
        "webrtcListeners" in raw ||
        "realtimeConnections" in raw ||
        "unmountCleanup" in raw ||
        "websocketEnabled" in raw ||
        "webrtcEnabled" in raw),
    ),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const page = resolveWebPageForGenerator(nodes, {
      webPageNodeId: intentArgs.webPageNodeId,
      routeOrLabel: intentArgs.route,
      intentText: intentArgs.intent,
    });
    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "configure_web_page_realtime_and_cleanup",
      semanticSchema: configureWebPageRealtimeAndCleanupBaseSchema.omit({ webPageNodeId: true }),
      systemPrompt:
        "Configure WebPage realtime listeners (`websocketEnabled`, `websocketListeners[]`, `webrtcEnabled`, `webrtcListeners[]`, `realtimeConnections[]` incl. `subscriptionBindings[]`, WebRTC media flags, LangGraph streaming fields, `actionSteps[]`) and/or `unmountCleanup` (`enabled`, `resetStoreIds`/`resetStoreNames`, `resetFields`, `actionSteps`, `keepalive`) for ONLY the targeted WebPage.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceFrontendContext(nodes, endpoints, page?.id)}`,
      config,
    });
    return {
      webPageNodeId: page?.id ?? intentArgs.webPageNodeId ?? intentArgs.route ?? "",
      ...semantic,
    };
  },
});

// ─── 16. upsert_web_page_action (full WebPageEventConfig) ────────────────────

const upsertWebPageActionFullOutputSchema = webPageActionInputSchema.extend({
  webPageNodeId: z.string(),
  sectionId: z.string().optional(),
  sectionName: z.string().optional(),
});

const upsertWebPageActionFullIntentSchema = z
  .object({
    webPageNodeId: z.string().optional(),
    sectionId: z.string().optional(),
    sectionName: z.string().optional(),
    name: z.string().optional(),
    event: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertWebPageActionGenerator = defineActionGenerator({
  toolName: "upsert_web_page_action",
  intentSchema: upsertWebPageActionFullIntentSchema,
  outputSchema: upsertWebPageActionFullOutputSchema,
  hasRequiredStructure: (raw) => {
    if (
      !hasNonEmptyStringProp(raw, "webPageNodeId") ||
      !hasNonEmptyStringProp(raw, "name") ||
      !hasNonEmptyStringProp(raw, "event") ||
      !hasNonEmptyArrayProp(raw, "actionSteps")
    ) {
      return false;
    }
    const steps = (raw as Record<string, unknown>).actionSteps as unknown[];
    return steps.every(
      (step) =>
        Boolean(step && typeof step === "object" && !Array.isArray(step)) &&
        hasNonEmptyStringProp(step as object, "type"),
    );
  },
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const page = resolveWebPageForGenerator(nodes, {
      webPageNodeId: intentArgs.webPageNodeId,
      intentText: intentArgs.intent,
    });
    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_web_page_action",
      semanticSchema: upsertWebPageActionFullOutputSchema.omit({ webPageNodeId: true }),
      systemPrompt:
        `Configure ONE WebPage action mirroring WebPageEventConfig.tsx: exact \`name\`, \`event\` ('onMount', 'unmount', 'effect', 'interval', 'paramChange', 'visibilityChange', 'beforeUnload', 'click', 'submit', 'change', 'focus', 'blur', 'hover', 'drag', 'dblclick', 'keydown', 'keyup', 'mouseenter', 'mouseleave', 'navigateToPage'), \`eventHandlerConfig\` (\`preventDefault\`, \`stopPropagation\`, \`stopImmediatePropagation\`, \`capture\`, \`passive\`, \`once\`, \`onlySelf\`, \`primaryButtonOnly\`, \`ignoreWhilePending\`, \`ignoreComposing\`, \`keyFilter\`, \`modifiers\`, \`defaultTargetRef\`), matching config object (\`mountConfig\`, \`effectConfig\`, \`intervalConfig\`, \`paramChangeConfig\`, \`unmountConfig\`), navigation fields (\`navigationType\`, \`navigationCondition\`, \`conditionCode\`, \`targetRoute\`), and complete declarative \`actionSteps[]\` (\`hook_call\` for local hooks on \`change\`, \`state_mutation\` for shared stores, \`auth\` for Better Auth, \`api_call\` ONLY for real Service endpoints — NEVER \`/api/auth/*\`, plus \`loop\`, \`parallel\`, \`try_catch\`, \`variable\`, \`early_return\`; use \`{ kind: 'event_target', targetRef: 'currentTarget' | 'target' | 'event', propPath }\` for DOM event element bindings).
${WEBPAGE_ACTION_NAMING_CONVENTION}
NEVER configure \`event: "click"\` for \`useState\` / \`state_mutation\` field-value updates — always use \`event: "change"\`.`,
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceFrontendContext(nodes, endpoints, page?.id)}`,
      config,
    });
    const nextName = semantic?.name ?? intentArgs.name ?? "handleActionClick";
    const nextSteps = Array.isArray(semantic?.actionSteps)
      ? (semantic.actionSteps as ReadonlyArray<Record<string, unknown>>)
      : [];
    const resolvedUpsertEvent = resolveWebPageActionTriggerEvent({
      rawEvent: semantic?.event ?? intentArgs.event,
      actionName: nextName,
      actionSteps: nextSteps,
    });
    return {
      webPageNodeId: page?.id ?? intentArgs.webPageNodeId ?? "",
      ...(intentArgs.sectionId ? { sectionId: intentArgs.sectionId } : {}),
      ...(intentArgs.sectionName ? { sectionName: intentArgs.sectionName } : {}),
      ...semantic,
      name: nextName,
      event: resolvedUpsertEvent,
    };
  },
});

// ─── 17. upsert_web_page_state (WebPageStateConfig) ───────────────────────────

const upsertWebPageStateFullOutputSchema = webPageStateObjectInputSchema.extend({
  webPageNodeId: z.string(),
  sectionId: z.string().optional(),
  sectionName: z.string().optional(),
});

const upsertWebPageStateFullIntentSchema = z
  .object({
    webPageNodeId: z.string().optional(),
    sectionId: z.string().optional(),
    sectionName: z.string().optional(),
    name: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertWebPageStateGenerator = defineActionGenerator({
  toolName: "upsert_web_page_state",
  intentSchema: upsertWebPageStateFullIntentSchema,
  outputSchema: upsertWebPageStateFullOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "webPageNodeId") &&
    hasNonEmptyStringProp(raw, "name"),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const page = resolveWebPageForGenerator(nodes, {
      webPageNodeId: intentArgs.webPageNodeId,
      intentText: intentArgs.intent,
    });
    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_web_page_state",
      semanticSchema: upsertWebPageStateFullOutputSchema.omit({ webPageNodeId: true }),
      systemPrompt:
        "Configure ONE rendered state slice mirroring WebPageStateConfig.tsx (`name`, `type`, `isArray`, `defaultValue`, `description`, Zustand `storeId`/`storeName`/`fieldId`, `customTypeId`, `renderConfig`). Only bind shared cross-page/layout/multi-section StateStoreNode slices here (not single-page form inputs).",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceFrontendContext(nodes, endpoints, page?.id)}`,
      config,
    });
    return {
      webPageNodeId: page?.id ?? intentArgs.webPageNodeId ?? "",
      ...(intentArgs.sectionId ? { sectionId: intentArgs.sectionId } : {}),
      ...(intentArgs.sectionName ? { sectionName: intentArgs.sectionName } : {}),
      ...semantic,
      name: semantic?.name ?? intentArgs.name ?? "state",
      type: semantic?.type ?? "string",
    };
  },
});

// ─── 18. upsert_web_page_component (WebPageComponentConfig) ───────────────────

const upsertWebPageComponentFullOutputSchema = webPageComponentBindingInputSchema.extend({
  webPageNodeId: z.string(),
  sectionId: z.string().optional(),
  sectionName: z.string().optional(),
});

const upsertWebPageComponentFullIntentSchema = z
  .object({
    webPageNodeId: z.string().optional(),
    sectionId: z.string().optional(),
    sectionName: z.string().optional(),
    name: z.string().optional(),
    component: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertWebPageComponentGenerator = defineActionGenerator({
  toolName: "upsert_web_page_component",
  intentSchema: upsertWebPageComponentFullIntentSchema,
  outputSchema: upsertWebPageComponentFullOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "webPageNodeId") &&
    hasNonEmptyStringProp(raw, "component"),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const page = resolveWebPageForGenerator(nodes, {
      webPageNodeId: intentArgs.webPageNodeId,
      intentText: intentArgs.intent,
    });
    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_web_page_component",
      semanticSchema: upsertWebPageComponentFullOutputSchema.omit({ webPageNodeId: true }),
      systemPrompt:
        "Configure ONE UI component binding mirroring WebPageComponentConfig.tsx: PascalCase `name`/`label`, `component` type, `variant`, `elements[]` (for multi-element cards/forms), `stateName` (exact variable NAME matching `stateObjects[].name` OR `localHooks[].name`, e.g. 'email' — NEVER a raw `hook-...` or `st-...` UUID, and never on buttons), `valueSourceType` ('local' for localHooks, 'store' for Zustand stores)/`valueStoreName`, `disabledStateName`/`loadingStateName`, `actionName` + `triggerEvent` (e.g. 'change' for inputs, 'click' for buttons), `visibilityRule` (`mode`, `stateName`, `compareValue`, `expression`), and `propMappings` (`labelBinding`, `valueBinding` set to the exact variable name like 'email' — NEVER a `hook-...` UUID, `valueStoreId: 'local:section:<sectionId>'` for section-local hooks, `onChangeActionId`, `extraProps`, sidebar/topbar/chat props).",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceFrontendContext(nodes, endpoints, page?.id)}`,
      config,
    });
    return {
      webPageNodeId: page?.id ?? intentArgs.webPageNodeId ?? "",
      ...(intentArgs.sectionId ? { sectionId: intentArgs.sectionId } : {}),
      ...(intentArgs.sectionName ? { sectionName: intentArgs.sectionName } : {}),
      ...semantic,
      component: semantic?.component ?? intentArgs.component ?? "card",
    };
  },
});

// ─── 19. upsert_web_page_hook & remove_web_page_hook ─────────────────────────

const upsertWebPageHookIntentSchema = z
  .object({
    webPageNodeId: z.string().optional(),
    scope: z.enum(["section", "page"]).optional(),
    sectionId: z.string().optional(),
    sectionName: z.string().optional(),
    name: z.string().optional(),
    hookType: reactHookTypeSchema.optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertWebPageHookGenerator = defineActionGenerator({
  toolName: "upsert_web_page_hook",
  intentSchema: upsertWebPageHookIntentSchema,
  outputSchema: upsertWebPageHookBaseSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "webPageNodeId") &&
    hasNonEmptyStringProp(raw, "name"),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const page = resolveWebPageForGenerator(nodes, {
      webPageNodeId: intentArgs.webPageNodeId,
      intentText: intentArgs.intent,
    });
    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_web_page_hook",
      semanticSchema: upsertWebPageHookBaseSchema.omit({ webPageNodeId: true }),
      systemPrompt:
        "Configure ONE React local hook (`useState`, `useReducer`, `useRef`, `useMemo`, `useCallback`, `useEffect`, `useContext`) for a WebPage section or page (`name`, `hookType`, `valueType`, `setterName`, `initialValue`, `deps`, etc.). Use clean variable names (e.g. 'email', 'password', 'isLoading', NOT 'useEmail').",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceFrontendContext(nodes, endpoints, page?.id)}`,
      config,
    });
    return {
      webPageNodeId: page?.id ?? intentArgs.webPageNodeId ?? "",
      ...(intentArgs.scope ? { scope: intentArgs.scope } : {}),
      ...(intentArgs.sectionId ? { sectionId: intentArgs.sectionId } : {}),
      ...(intentArgs.sectionName ? { sectionName: intentArgs.sectionName } : {}),
      ...semantic,
      name: semantic?.name ?? intentArgs.name ?? "value",
      hookType: semantic?.hookType ?? intentArgs.hookType ?? "useState",
    };
  },
});

const removeWebPageHookIntentSchema = z
  .object({
    webPageNodeId: z.string().optional(),
    scope: z.enum(["section", "page"]).optional(),
    sectionId: z.string().optional(),
    sectionName: z.string().optional(),
    hookId: z.string().optional(),
    hookName: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const removeWebPageHookGenerator = defineActionGenerator({
  toolName: "remove_web_page_hook",
  intentSchema: removeWebPageHookIntentSchema,
  outputSchema: removeWebPageHookBaseSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "webPageNodeId") &&
    (hasNonEmptyStringProp(raw, "hookId") || hasNonEmptyStringProp(raw, "hookName")),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const page = resolveWebPageForGenerator(nodes, {
      webPageNodeId: intentArgs.webPageNodeId,
      intentText: intentArgs.intent,
    });
    if (page && (intentArgs.hookId || intentArgs.hookName)) {
      return {
        webPageNodeId: page.id,
        ...(intentArgs.scope ? { scope: intentArgs.scope } : {}),
        ...(intentArgs.sectionId ? { sectionId: intentArgs.sectionId } : {}),
        ...(intentArgs.sectionName ? { sectionName: intentArgs.sectionName } : {}),
        ...(intentArgs.hookId ? { hookId: intentArgs.hookId } : {}),
        ...(intentArgs.hookName ? { hookName: intentArgs.hookName } : {}),
      };
    }
    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "remove_web_page_hook",
      semanticSchema: removeWebPageHookBaseSchema,
      systemPrompt:
        "Select the exact `webPageNodeId`, optional `sectionId`, and `hookId`/`hookName` of the local hook to delete.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceFrontendContext(nodes, endpoints, page?.id)}`,
      config,
    });
    return {
      webPageNodeId: semantic?.webPageNodeId ?? page?.id ?? intentArgs.webPageNodeId ?? "",
      ...(semantic?.scope ?? intentArgs.scope ? { scope: semantic?.scope ?? intentArgs.scope } : {}),
      ...(semantic?.sectionId ?? intentArgs.sectionId
        ? { sectionId: semantic?.sectionId ?? intentArgs.sectionId }
        : {}),
      ...(semantic?.sectionName ?? intentArgs.sectionName
        ? { sectionName: semantic?.sectionName ?? intentArgs.sectionName }
        : {}),
      ...(semantic?.hookId ?? intentArgs.hookId
        ? { hookId: semantic?.hookId ?? intentArgs.hookId }
        : {}),
      ...(semantic?.hookName ?? intentArgs.hookName
        ? { hookName: semantic?.hookName ?? intentArgs.hookName }
        : {}),
    };
  },
});

export const FRONTEND_GENERATORS: ActionBodyGenerator[] = [
  designWebAppAndPagesGenerator,
  upsertWebAppGenerator,
  manageWebAppZoneGenerator,
  upsertWebPageGenerator,
  configureWebPageRealtimeAndCleanupGenerator,
  addWebPageActionGenerator,
  upsertWebPageActionGenerator,
  upsertWebPageHookGenerator,
  removeWebPageHookGenerator,
  upsertWebPageStateGenerator,
  upsertWebPageComponentGenerator,
  removeWebPageActionGenerator,
  removeWebPageComponentGenerator,
  renameWebPageActionGenerator,
  upsertWebPageSectionGenerator,
  upsertPageRefGenerator,
  upsertStateStoreGenerator,
  upsertBrowserStorageGenerator,
  upsertCustomHookGenerator,
  inspectStudioComponentsGenerator,
  inspectStudioTreeGenerator,
  upsertStudioTreeGenerator,
  mutateStudioNodeGenerator,
  upsertStudioThemeAndComponentsGenerator,
];
