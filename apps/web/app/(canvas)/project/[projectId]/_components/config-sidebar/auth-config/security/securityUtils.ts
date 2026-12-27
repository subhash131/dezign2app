import { BackendNode } from "@/types/canvas";
import { labelToSlug } from "@/lib/compiler/webClients/nextjs/v16/slugUtils";
import { computeCompiledPageRoute, arePageRoutesEqual, RedirectsConfig } from "@workspace/canvas";
import { ConfiguredPage } from "./types";

export const getConfiguredPages = (allNodes: BackendNode[]): ConfiguredPage[] => {
  const pagesList: ConfiguredPage[] = [];
  const seenPaths = new Set<string>();

  // 1. WebPage nodes from Canvas
  const webPageNodes = (allNodes || []).filter((n) => n.type === "webPage");

  webPageNodes.forEach((node, idx) => {
    const rawLabel = node.data?.label || node.data?.path || `Page ${idx + 1}`;
    const cleanLabel = rawLabel.trim().toLowerCase();

    // Layouts are structural and cannot be redirect destinations
    const isLayout = Boolean(node.data?.isLayout) || cleanLabel === "layout";
    if (isLayout) return;

    // Use current label as primary source of truth, deriving canonical URL path
    let path: string;
    if (cleanLabel === "/" || cleanLabel === "home" || cleanLabel === "index") {
      path = "/";
    } else if (node.data?.label && node.data.label.trim()) {
      path = computeCompiledPageRoute({
        label: rawLabel,
        pathParams: node.data?.pathParams,
        isLayout: false,
      });
    } else {
      path = node.data?.path || node.data?.pageSlug || node.data?.route || `/${labelToSlug(rawLabel, idx)}`;
    }

    if (!path.startsWith("/")) path = `/${path}`;
    if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);

    pagesList.push({
      id: node.id,
      path,
      label: rawLabel,
      isCanvasPage: true,
    });
    seenPaths.add(path);
  });

  // 2. WebApp node routes
  const webAppNode = (allNodes || []).find((n) => n.type === "webApp");
  if (webAppNode?.data?.routes && Array.isArray(webAppNode.data.routes)) {
    webAppNode.data.routes.forEach((r, idx) => {
      if (r.path) {
        const p = r.path.startsWith("/") ? r.path : `/${r.path}`;
        const id = r.id || `webapp-route-${idx}`;
        if (!seenPaths.has(p)) {
          pagesList.push({
            id,
            path: p,
            label: r.name || p,
            isCanvasPage: true,
          });
          seenPaths.add(p);
        }
      }
    });
  }

  return pagesList;
};

export const AUTH_REDIRECT_PAGE_FIELDS: Array<{
  urlKey: keyof RedirectsConfig;
  nodeIdKey: keyof RedirectsConfig;
  label: string;
  placeholder: string;
}> = [
  { urlKey: "signInPageUrl", nodeIdKey: "signInPageNodeId", label: "Sign-In Page", placeholder: "/login" },
  { urlKey: "signUpPageUrl", nodeIdKey: "signUpPageNodeId", label: "Sign-Up Page", placeholder: "/register" },
  { urlKey: "signInRedirectUrl", nodeIdKey: "signInRedirectNodeId", label: "Sign-In Redirect", placeholder: "/dashboard" },
  { urlKey: "signUpRedirectUrl", nodeIdKey: "signUpRedirectNodeId", label: "Sign-Up Redirect", placeholder: "/onboarding" },
  { urlKey: "signOutRedirectUrl", nodeIdKey: "signOutRedirectNodeId", label: "Sign-Out Redirect", placeholder: "/login" },
  { urlKey: "unauthorizedUrl", nodeIdKey: "unauthorizedNodeId", label: "Unauthorized Redirect", placeholder: "/unauthorized" },
  { urlKey: "pricingUrl", nodeIdKey: "pricingNodeId", label: "Payment-Gated Redirect", placeholder: "/pricing" },
];

/**
 * Resolves the canvas page matching an Auth redirect route by node ID or normalized route path.
 */
export function matchConfiguredPageForRedirect(
  configuredPages: ConfiguredPage[],
  value?: string,
  nodeIdValue?: string,
): ConfiguredPage | undefined {
  const matchingByNodeId = nodeIdValue
    ? configuredPages.find((p) => p.id === nodeIdValue)
    : undefined;
  const matchingByPath = configuredPages.find((p) =>
    arePageRoutesEqual(p.path, value || ""),
  );
  return matchingByNodeId &&
    (!value ||
      arePageRoutesEqual(matchingByNodeId.path, value) ||
      arePageRoutesEqual(matchingByNodeId.label, value))
    ? matchingByNodeId
    : matchingByPath;
}

export interface MissingAuthRedirectRoute {
  urlKey: keyof RedirectsConfig;
  label: string;
  route: string;
}

/**
 * Returns Auth redirect fields whose target route does not match any canvas WebPage/WebApp route.
 * When `onlyConfigured` is true, empty/unset redirect fields are ignored.
 */
export function getMissingAuthRedirectRoutes(
  redirects: RedirectsConfig | undefined,
  configuredPages: ConfiguredPage[],
  options?: { onlyConfigured?: boolean },
): MissingAuthRedirectRoute[] {
  const r = redirects || {};
  const onlyConfigured = options?.onlyConfigured ?? false;
  const missing: MissingAuthRedirectRoute[] = [];

  for (const field of AUTH_REDIRECT_PAGE_FIELDS) {
    const rawValue = typeof r[field.urlKey] === "string" ? (r[field.urlKey] as string).trim() : "";
    const nodeIdValue = typeof r[field.nodeIdKey] === "string" ? (r[field.nodeIdKey] as string) : undefined;
    if (onlyConfigured && !rawValue && !nodeIdValue) continue;

    const matchedPage = matchConfiguredPageForRedirect(
      configuredPages,
      rawValue,
      nodeIdValue,
    );
    if (!matchedPage?.isCanvasPage) {
      missing.push({
        urlKey: field.urlKey,
        label: field.label,
        route: rawValue || field.placeholder,
      });
    }
  }

  return missing;
}
