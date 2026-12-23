import type { BaseMessage } from "@langchain/core/messages";
import { normalizePageRoute } from "@workspace/canvas";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isDynamicSegment(segment: string): boolean {
  return (
    segment.startsWith(":") ||
    /^\{.+\}$/.test(segment) ||
    /^\[.+\]$/.test(segment)
  );
}

/**
 * Extracts all human-authored message text from LangGraph state messages.
 */
export function extractHumanConversationText(state?: {
  messages?: readonly BaseMessage[];
}): string {
  if (!state?.messages || state.messages.length === 0) return "";
  return state.messages
    .filter((m) => m?.type === "human")
    .map((m) =>
      typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? ""),
    )
    .join("\n");
}

/**
 * Returns true when the user explicitly wrote a hyphenated/underscored segment
 * (e.g. `chat-page`, `/chat-page`, `user-route`, `auth-endpoint`) in their prompt,
 * as opposed to plain English phrasing like "add a chat page" or "add a web page /chat".
 */
export function hasExplicitSuffixedSegment(
  userText: string | undefined,
  segment: string,
): boolean {
  if (!userText || !userText.trim() || !segment) return false;
  const cleanSeg = segment.trim().replace(/^\/+|\/+$/g, "").toLowerCase();
  if (!cleanSeg) return false;
  const variantUnderscore = cleanSeg.replace(/-/g, "_");
  const variantHyphen = cleanSeg.replace(/_/g, "-");
  const variants = Array.from(new Set([cleanSeg, variantHyphen, variantUnderscore]));

  for (const variant of variants) {
    const pattern = new RegExp(
      `(?:^|[\\s/"'\`(\\[=])${escapeRegExp(variant)}(?:$|[\\s/?"'\`),.!?:;\\]])`,
      "i",
    );
    if (pattern.test(userText)) {
      return true;
    }
  }
  return false;
}

function stripTrailingPageSuffixFromLabel(
  rawLabel: string,
  opts: { allowStripHyphenPage: boolean },
): string {
  let next = rawLabel.trim();
  if (!next) return "";

  // Strip trailing " Web Page", " Webpage", " Page" (word-separated)
  const wordStripped = next
    .replace(/\s+(?:web\s*page|webpage|page)$/i, "")
    .trim();
  if (wordStripped) {
    next = wordStripped;
  }

  // Strip camelCase/PascalCase trailing "Page" (e.g. "ChatPage" -> "Chat", "SettingsPage" -> "Settings")
  if (/[a-z0-9]Page$/.test(next) && next.toLowerCase() !== "homepage") {
    const camelStripped = next.replace(/Page$/, "").trim();
    if (camelStripped) {
      next = camelStripped;
    }
  }

  // Strip hyphen/underscore "-page" / "_page" when not explicitly requested
  if (opts.allowStripHyphenPage && /^.+[-_]page$/i.test(next)) {
    const slugStripped = next.replace(/[-_]page$/i, "").trim();
    if (slugStripped) {
      next = slugStripped;
    }
  }

  return next;
}

function sanitizePageRoutePath(
  rawRoute: string,
  opts: { userText?: string; labelHadSpacePageWord: boolean },
): string {
  const trimmed = rawRoute.trim();
  if (!trimmed) return trimmed;
  if (trimmed.toLowerCase() === "layout" || trimmed.toLowerCase() === "/layout") {
    return "layout";
  }

  const qIdx = trimmed.indexOf("?");
  const pathPart = qIdx >= 0 ? trimmed.slice(0, qIdx).trim() : trimmed;
  const queryPart = qIdx >= 0 ? trimmed.slice(qIdx) : "";
  if (pathPart === "/") return queryPart ? `/${queryPart}` : "/";

  const hasUserText = Boolean(opts.userText && opts.userText.trim().length > 0);
  const rawSegments = pathPart.split("/").filter(Boolean);
  const cleanedSegments = rawSegments.map((seg) => {
    const segTrimmed = seg.trim();
    if (!segTrimmed || isDynamicSegment(segTrimmed)) return segTrimmed;

    // Clean space-separated "... page" / "... route" before slugification
    let candidate = segTrimmed
      .replace(/\s+(?:web\s*page|webpage|page|route)$/i, "")
      .trim();
    if (!candidate) candidate = segTrimmed;

    const suffixMatch = /^(.+?)[-_](page|route)$/i.exec(candidate);
    if (suffixMatch) {
      const explicit = hasUserText && hasExplicitSuffixedSegment(opts.userText, candidate);
      const shouldStripWithoutUserText =
        !hasUserText && (opts.labelHadSpacePageWord || suffixMatch[2]!.toLowerCase() === "route");
      if (!explicit && (hasUserText || shouldStripWithoutUserText)) {
        candidate = suffixMatch[1]!.trim() || candidate;
      }
    }

    return candidate;
  });

  const rebuiltPath =
    cleanedSegments.length === 0
      ? "/"
      : `${pathPart.startsWith("/") ? "/" : ""}${cleanedSegments.join("/")}`;
  const normalizedBase = normalizePageRoute(rebuiltPath);
  return queryPart ? `${normalizedBase}${queryPart}` : normalizedBase;
}

/**
 * Sanitizes WebPage `label` and `route` so neither includes `"Page"` / `"-page"`
 * unless the user explicitly requested a hyphenated/underscored name like `"chat-page"`.
 */
export function sanitizeWebPageLabelAndRoute(params: {
  label: string;
  route?: string;
  isLayout?: boolean;
  userText?: string;
}): { label: string; route?: string } {
  const rawLabel = (params.label || "").trim();
  if (params.isLayout || rawLabel.toLowerCase() === "layout") {
    return { label: "layout", route: params.route };
  }

  const hasUserText = Boolean(params.userText && params.userText.trim().length > 0);
  const labelHadSpacePageWord =
    /\s+(?:web\s*page|webpage|page)$/i.test(rawLabel) ||
    (/[a-z0-9]Page$/.test(rawLabel) && rawLabel.toLowerCase() !== "homepage");

  const sanitizedRoute =
    params.route && params.route.trim()
      ? sanitizePageRoutePath(params.route, {
          userText: params.userText,
          labelHadSpacePageWord,
        })
      : params.route;

  const routeLastSegment = sanitizedRoute
    ? sanitizedRoute
        .split("?")[0]!
        .split("/")
        .filter(Boolean)
        .pop()
        ?.toLowerCase()
    : undefined;

  const labelCandidateSlug = rawLabel
    .replace(/^\/+|\/+$/g, "")
    .replace(/\s+/g, "-")
    .toLowerCase();
  const userExplicitlyAskedLabelSlug =
    hasUserText && hasExplicitSuffixedSegment(params.userText, labelCandidateSlug);
  const routeExplicitlyHasPageSlug = Boolean(
    routeLastSegment && /^.+[-_]page$/i.test(routeLastSegment),
  );

  // If the user explicitly asked for e.g. "chat-page", keep it clean without space-Page corruption
  if (userExplicitlyAskedLabelSlug) {
    return {
      label: rawLabel.includes(" ") ? labelCandidateSlug : rawLabel,
      route: sanitizedRoute,
    };
  }

  let nextLabel = stripTrailingPageSuffixFromLabel(rawLabel, {
    allowStripHyphenPage:
      !routeExplicitlyHasPageSlug && (hasUserText || labelHadSpacePageWord),
  });

  // If stripping left only generic "web page" / "page", derive from route
  if (!nextLabel || /^(?:web\s*page|webpage|page)$/i.test(nextLabel)) {
    if (sanitizedRoute) {
      nextLabel = sanitizedRoute === "/" ? "/" : sanitizedRoute.replace(/^\//, "");
    } else {
      nextLabel = rawLabel || "Home";
    }
  }

  // If label is still a space-containing string whose slug matches the route or is just "<route> page",
  // keep it clean; if route itself is "/", keep "Landing" / "Home" / "/" without "Page".
  return {
    label: nextLabel,
    route: sanitizedRoute,
  };
}

/**
 * Sanitizes a backend Service endpoint route so it does not include spurious
 * `-endpoint`, `-route`, or `-page` suffixes unless the user explicitly requested
 * that exact path segment (e.g. `/chat-page`).
 */
export function sanitizeServiceEndpointRoute(
  rawRoute: string,
  userText?: string,
): string {
  const trimmed = rawRoute.trim();
  if (!trimmed) return rawRoute;

  const qIdx = trimmed.indexOf("?");
  const pathPart = qIdx >= 0 ? trimmed.slice(0, qIdx).trim() : trimmed;
  const queryPart = qIdx >= 0 ? trimmed.slice(qIdx) : "";
  if (!pathPart || pathPart === "/") {
    return queryPart ? `/${queryPart}` : pathPart || "/";
  }

  const hasLeadingSlash = pathPart.startsWith("/");
  const hasTrailingSlash = pathPart.length > 1 && pathPart.endsWith("/");
  const hasUserText = Boolean(userText && userText.trim().length > 0);

  const segments = pathPart.split("/").filter(Boolean);
  const cleanedSegments = segments.map((seg) => {
    const segTrimmed = seg.trim();
    if (!segTrimmed || isDynamicSegment(segTrimmed)) return segTrimmed;

    // Strip space-separated trailing "endpoint", "route", or "page"
    let candidate = segTrimmed
      .replace(/\s+(?:endpoint|route|page)$/i, "")
      .trim();
    if (!candidate) candidate = segTrimmed;

    const suffixMatch = /^(.+?)[-_](endpoint|route|page)$/i.exec(candidate);
    if (suffixMatch) {
      const explicit = hasUserText && hasExplicitSuffixedSegment(userText, candidate);
      if (!explicit) {
        candidate = suffixMatch[1]!.trim() || candidate;
      }
    }

    return candidate.replace(/\s+/g, "-");
  });

  if (cleanedSegments.length === 0) {
    return queryPart ? `/${queryPart}` : "/";
  }

  let rebuilt = `${hasLeadingSlash ? "/" : ""}${cleanedSegments.join("/")}`;
  if (hasTrailingSlash && rebuilt !== "/") {
    rebuilt = `${rebuilt}/`;
  }
  return queryPart ? `${rebuilt}${queryPart}` : rebuilt;
}

/**
 * Returns true when a route path targets Next.js API Route Handlers (`/api` or `/api/...`),
 * which must never be created as UI `WebPageNode`s (`page.tsx`).
 */
export function isApiRoutePath(rawRoute: string | undefined): boolean {
  if (!rawRoute) return false;
  const pathPart = rawRoute.trim().split("?")[0] || "";
  return /^\/api(?:\/|$)/i.test(pathPart);
}

/**
 * Returns true when an endpoint route duplicates Better Auth's built-in
 * `/api/auth/[...all]` catch-all handler (sign-in, sign-up, sign-out, OAuth callback, session).
 */
export function isBetterAuthBuiltinEndpointRoute(rawRoute: string | undefined): boolean {
  if (!rawRoute) return false;
  const pathPart = (rawRoute.trim().split("?")[0] || "").replace(/\/+$/, "");
  return /^\/(?:api\/)?auth\/(?:login|signin|sign-in|register|signup|sign-up|signout|sign-out|logout|callback|session|get-session)(?:\/|$)/i.test(
    pathPart,
  );
}
