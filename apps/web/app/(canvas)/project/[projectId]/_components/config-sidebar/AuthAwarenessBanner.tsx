import React from "react";
import { Info, ShieldCheck, ShieldOff } from "lucide-react";
import { Switch } from "@workspace/ui/components/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/tooltip";
import { cn } from "@workspace/ui/lib/utils";

interface AuthAwarenessBannerProps {
  zoneName: string | null;
  isProtected?: boolean;
  requireAuth?: boolean;
  hasAuthVerifyStep?: boolean;
  routeMethod?: string;
  routePath?: string;
  routeHandlerName?: string;
  requiredRoles?: string[];
  onRequireAuthChange?: (enabled: boolean) => void;
}

/**
 * Compact, context-aware endpoint authentication bar in EndpointConfig.
 * Shows the exact generated Express router registration (`requireAuth(...)` vs bare route)
 * and notes when an in-pipeline `Verify Auth` step is redundant or active.
 */
export const AuthAwarenessBanner: React.FC<AuthAwarenessBannerProps> = ({
  zoneName,
  isProtected = true,
  requireAuth = true,
  hasAuthVerifyStep = false,
  routeMethod = "post",
  routePath = "/route",
  routeHandlerName = "routeHandler",
  requiredRoles,
  onRequireAuthChange,
}) => {
  const isPipelineOnlyAuth = !requireAuth && hasAuthVerifyStep;
  const isDoubleVerified = requireAuth && hasAuthVerifyStep;

  const containerStyle = requireAuth
    ? "border-amber-500/25 bg-amber-500/[0.06]"
    : isPipelineOnlyAuth
    ? "border-indigo-500/25 bg-indigo-500/[0.06]"
    : "border-border/60 bg-muted/20";

  const title = requireAuth
    ? "Route Auth Middleware"
    : isPipelineOnlyAuth
    ? "Verified in Pipeline"
    : "Public Endpoint";

  const methodLower = (routeMethod || "get").toLowerCase();
  const normalizedPath = routePath.startsWith("/") ? routePath : `/${routePath}`;
  const authArg =
    requiredRoles && requiredRoles.length > 0
      ? JSON.stringify({ roles: requiredRoles })
      : "";
  const routeCode = requireAuth
    ? `router.${methodLower}("${normalizedPath}", requireAuth(${authArg}), ${routeHandlerName});`
    : `router.${methodLower}("${normalizedPath}", ${routeHandlerName});`;

  return (
    <div
      className={cn(
        "flex flex-col gap-1.5 rounded-lg border px-3 py-2 transition-colors",
        containerStyle,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          {requireAuth ? (
            <ShieldCheck
              size={15}
              className="shrink-0 text-amber-500 dark:text-amber-400"
            />
          ) : isPipelineOnlyAuth ? (
            <ShieldCheck
              size={15}
              className="shrink-0 text-indigo-500 dark:text-indigo-400"
            />
          ) : (
            <ShieldOff size={15} className="shrink-0 text-muted-foreground" />
          )}

          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
            <span
              className={cn(
                "text-xs font-semibold leading-tight",
                requireAuth
                  ? "text-amber-700 dark:text-amber-300"
                  : isPipelineOnlyAuth
                  ? "text-indigo-700 dark:text-indigo-300"
                  : "text-foreground",
              )}
            >
              {title}
            </span>

            {isPipelineOnlyAuth && (
              <span className="text-[9px] font-mono font-medium px-1.5 py-0.2 rounded bg-indigo-500/15 text-indigo-400 border border-indigo-500/30">
                Verify Auth
              </span>
            )}

            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label="About route auth middleware"
                  className="text-muted-foreground/70 hover:text-foreground transition-colors rounded-full p-0.5 cursor-help"
                >
                  <Info size={11} />
                </button>
              </TooltipTrigger>
              <TooltipContent
                side="top"
                align="start"
                className="max-w-[295px] p-2.5 text-[11px] leading-snug z-[110] bg-popover text-popover-foreground border border-border shadow-xl"
                arrowClassName="bg-popover fill-popover"
              >
                <div className="flex flex-col gap-1.5">
                  <span className="font-semibold text-foreground">
                    Route Auth Middleware (requireAuth)
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    When enabled, wraps this route in{" "}
                    <code className="font-mono text-foreground">requireAuth()</code> before
                    steps run, populates <code className="font-mono text-foreground">req.user</code>,
                    and auto-attaches{" "}
                    <code className="font-mono text-foreground">Authorization: Bearer</code> from
                    client actions &amp; tests.
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    Keep this off if you validate tokens mid-pipeline with a{" "}
                    <code className="font-mono text-foreground">Verify Auth</code> step instead.
                  </span>
                </div>
              </TooltipContent>
            </Tooltip>
          </div>
        </div>

        {onRequireAuthChange && (
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[10px] font-medium text-muted-foreground">
              {requireAuth ? "Enabled" : "Disabled"}
            </span>
            <Switch
              size="sm"
              checked={requireAuth}
              onCheckedChange={onRequireAuthChange}
            />
          </div>
        )}
      </div>

      <code
        className={cn(
          "block text-[10px] font-mono px-2 py-1 rounded border truncate",
          requireAuth
            ? "bg-amber-500/10 border-amber-500/20 text-amber-800 dark:text-amber-200"
            : isPipelineOnlyAuth
            ? "bg-indigo-500/10 border-indigo-500/20 text-indigo-800 dark:text-indigo-200"
            : "bg-background/60 border-border/50 text-muted-foreground",
        )}
        title={routeCode}
      >
        {routeCode}
      </code>

      {isDoubleVerified && (
        <span className="text-[10px] text-amber-700/90 dark:text-amber-300/90 leading-snug">
          <strong>Verify Auth</strong> step is not needed —{" "}
          <code className="font-mono">requireAuth()</code> already verifies the token before the
          handler runs.
        </span>
      )}

      {requireAuth && !isDoubleVerified && isProtected && zoneName && (
        <span className="text-[10px] text-amber-700/75 dark:text-amber-400/75 leading-snug">
          Auto-forwards Bearer token from{" "}
          <span className="font-mono font-semibold">{zoneName}</span>.
        </span>
      )}

      {isPipelineOnlyAuth && (
        <span className="text-[10px] text-indigo-600/85 dark:text-indigo-300/85 leading-snug">
          <strong>Verify Auth</strong> step is active inside the handler (route-level{" "}
          <code className="font-mono">requireAuth()</code> middleware is off).
        </span>
      )}

      {!requireAuth && !hasAuthVerifyStep && (
        <span className="text-[10px] text-muted-foreground leading-snug">
          Unauthenticated — enable Route Auth Middleware or add a{" "}
          <strong className="text-foreground/85">Verify Auth</strong> pipeline step to protect this
          endpoint.
        </span>
      )}
    </div>
  );
};
