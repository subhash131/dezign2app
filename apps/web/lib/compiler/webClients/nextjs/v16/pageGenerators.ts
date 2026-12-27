import { PageInfo } from "./types";
import { BackendNodeData } from "@workspace/canvas";
import { isAuthPage, AuthCompilerNodeData } from "../../../compileAuth";
import { SectionMeta } from "./sectionGenerators";
import { generateAuthPageCode } from "./authPageGenerators";
import {
  generatePageLoadState,
  generatePageLoadEffect,
  generatePageLoadSection,
  generateJsonValueTypeDecl,
  generateSseEffects,
  generateWebSocketEffects,
  generateWebRtcEffects,
  resolveWebRtcMediaCapabilities,
  generateMediaStateJsx,
  generateMediaSectionJsx,
  generateTriggerLogsState,
  generateTriggerHandler,
  generateTriggerLogsSection,
} from "./page-generators";

export interface PageUnmountHandlerCall {
  secFolder: string;
  fileName: string;
  exportedHandlerName: string;
  needsRouter?: boolean;
  needsParams?: boolean;
  needsSearchParams?: boolean;
  hookCallbackKeys?: string[];
}

export interface ExtraPageCodeOptions {
  importStatements?: string[];
  reactImports?: string[];
  reactDomImports?: string[];
  helperLines?: string[];
  hookDeclarationLines?: string[];
  needsRouter?: boolean;
  needsParams?: boolean;
  needsSearchParams?: boolean;
}

export function generatePageCode(
  pageMeta: PageInfo,
  pageLoadFetchStatements: string,
  sectionsMeta: SectionMeta[],
  authNodeData?: AuthCompilerNodeData,
  /** TypeScript type name to use for pageLoadData state (e.g. "PageLoadData" or "JSONValue") */
  pageLoadDataType: string = "JSONValue",
  /** Optional interface declaration to emit for the above type (empty string if using JSONValue) */
  pageLoadDataTypeDecl: string = "",
  /** Optional unmount cleanup statements (e.g. useCartStore.getState().reset()) */
  unmountCleanups: string = "",
  /** Optional store imports (e.g. import { useCartStore } from "@/lib/stores") */
  storeImports: string = "",
  /** Optional reactive & timer lifecycle effects JSX (interval, paramChange, effect, visibilityChange, beforeUnload) */
  lifecycleEffectsJsx: string = "",
  /** Whether the page has route or query parameter watchers */
  hasParamWatcher: boolean = false,
  /** Whether this component is rendered as a client view for an SSR page */
  isSsr: boolean = false,
  /** Client view component name override (e.g. "DashboardPageClient") */
  clientComponentName?: string,
  /** Optional Zustand store population statements for SSR initial data */
  ssrStorePopulation: string = "",
  /** Optional headless unmount handler invocations wired into page unmount cleanup */
  unmountHandlers: PageUnmountHandlerCall[] = [],
  /** Optional extra imports & hook flags needed by pageLoad / lifecycle action steps */
  extraOptions?: ExtraPageCodeOptions,
): string {
  const isAuth = isAuthPage(pageMeta, authNodeData);
  const hasCanvasMappedAuthUi = sectionsMeta.some(
    (s) => s.hasComponentBindings || s.hasAuthActions,
  );

  if (isAuth && !hasCanvasMappedAuthUi) {
    return generateAuthPageCode(pageMeta, authNodeData);
  }

  const eagerSections = sectionsMeta.filter(
    (s) => !s.loadStrategy || s.loadStrategy === "eager",
  );
  const dynamicSections = sectionsMeta.filter(
    (s) => s.loadStrategy === "dynamic" || s.loadStrategy === "dynamic-no-ssr",
  );

  const dynamicNextImport =
    dynamicSections.length > 0 ? 'import dynamic from "next/dynamic";' : "";

  // Any view rendered inside `_components/` (SSR client view or protected page client view)
  // imports sibling section folders relative to `_components/`.
  const isNestedClientView = isSsr || Boolean(clientComponentName);

  const staticSectionImports = eagerSections
    .map(
      (s) =>
        isNestedClientView
          ? `import { ${s.componentName} } from "./${s.folderName}";`
          : `import { ${s.componentName} } from "./_components/${s.folderName}";`,
    )
    .join("\n");

  const dynamicSectionDecls = dynamicSections
    .map((s) => {
      const relPath = isNestedClientView ? `./${s.folderName}` : `./_components/${s.folderName}`;
      if (s.loadStrategy === "dynamic-no-ssr") {
        return `const ${s.componentName} = dynamic(\n  () => import("${relPath}").then((mod) => mod.${s.componentName}),\n  { ssr: false }\n);`;
      }
      return `const ${s.componentName} = dynamic(\n  () => import("${relPath}").then((mod) => mod.${s.componentName})\n);`;
    })
    .join("\n\n");

  const sectionImportsBlock = [dynamicNextImport, staticSectionImports]
    .filter(Boolean)
    .join("\n");

  const allImports = [
    sectionImportsBlock,
    dynamicSectionDecls ? `${dynamicSectionDecls}\n` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const hasActionStepType = (
    steps: unknown[] | undefined,
    targetType: string,
  ): boolean => {
    if (!Array.isArray(steps)) return false;
    return steps.some((step) => {
      if (!step || typeof step !== "object") return false;
      const s = step as {
        type?: string;
        thenSteps?: unknown[];
        elseSteps?: unknown[];
        onExecutingSteps?: unknown[];
        onSuccessSteps?: unknown[];
        onErrorSteps?: unknown[];
      };
      return (
        s.type === targetType ||
        hasActionStepType(s.thenSteps, targetType) ||
        hasActionStepType(s.elseSteps, targetType) ||
        hasActionStepType(s.onExecutingSteps, targetType) ||
        hasActionStepType(s.onSuccessSteps, targetType) ||
        hasActionStepType(s.onErrorSteps, targetType)
      );
    });
  };

  const allActions = sectionsMeta.flatMap((s) => s.actions || []);
  const hasApiActions = allActions.some(
    (a) => a.eventType !== "navigateToPage" && Boolean(a.url && a.url !== "#"),
  );
  const hasWsEmitActions = allActions.some(
    (a) =>
      a.eventType === "WebSocket" ||
      a.method === "WS" ||
      hasActionStepType(a.eventItem?.actionSteps, "websocket_emit") ||
      hasActionStepType(a.eventItem?.actionSteps, "webrtc_emit"),
  );
  // Only generate streaming plumbing when at least one action uses SSE / WebSocket / WebRTC.
  // Plain REST actions do not need it.
  const STREAMING_EVENT_TYPES = new Set(["SSE", "WebSocket", "WebRTC"]);
  const hasStreamingActions =
    (pageMeta.realtimeConnections || []).some((c) => Boolean(c.streamUrl)) ||
    allActions.some((a) => STREAMING_EVENT_TYPES.has(a.eventType)) ||
    hasWsEmitActions;

  const sectionsJsx = sectionsMeta
    .map((s) => `        <${s.componentName}${hasApiActions ? " onTrigger={handleTriggerAction}" : ""} />`)
    .join("\n\n");


  const resolvedUnmountHandlers = (() => {
    const usedNames = new Map<string, number>();
    return unmountHandlers.map((h) => {
      const count = (usedNames.get(h.exportedHandlerName) || 0) + 1;
      usedNames.set(h.exportedHandlerName, count);
      const localName =
        count === 1 ? h.exportedHandlerName : `${h.exportedHandlerName}_${count}`;
      const folderPrefix = h.secFolder ? `${h.secFolder}/` : "";
      const importPath = isNestedClientView
        ? `./${folderPrefix}${h.fileName}`
        : `./_components/${folderPrefix}${h.fileName}`;
      const importStmt =
        localName === h.exportedHandlerName
          ? `import { ${h.exportedHandlerName} } from "${importPath}";`
          : `import { ${h.exportedHandlerName} as ${localName} } from "${importPath}";`;
      return { ...h, localName, importStmt };
    });
  })();

  const unmountHandlerImports = resolvedUnmountHandlers
    .map((h) => h.importStmt)
    .join("\n");

  const effectiveUnmountCleanups = [
    unmountCleanups?.trim() || "",
    ...resolvedUnmountHandlers.map((h) => {
      const ctxArgs: string[] = [];
      if (h.needsRouter) ctxArgs.push("router");
      if (h.needsParams) ctxArgs.push("routeParams");
      if (h.needsSearchParams) ctxArgs.push("routeSearchParams");
      if (h.hookCallbackKeys && h.hookCallbackKeys.length > 0) {
        ctxArgs.push(`hooks: { ${h.hookCallbackKeys.join(", ")} }`);
      }
      const argStr = ctxArgs.length > 0 ? `{ ${ctxArgs.join(", ")} }` : "";
      return `void ${h.localName}(${argStr});`;
    }),
  ]
    .filter(Boolean)
    .join("\n      ");

  const hasPageLoad = Boolean(pageLoadFetchStatements);
  const hasAuth = Boolean(authNodeData);
  const hasLifecycleEffects = Boolean(lifecycleEffectsJsx && lifecycleEffectsJsx.trim());

  const sseConnections = (pageMeta.realtimeConnections || []).filter(
    (c) => c.protocol === "SSE" && c.streamUrl,
  );
  const hasSse = sseConnections.length > 0;

  const wsConnections = (pageMeta.realtimeConnections || []).filter(
    (c) => c.protocol === "WEBSOCKET" && c.streamUrl,
  );
  const hasWs = wsConnections.length > 0;

  const webrtcConnections = (pageMeta.realtimeConnections || []).filter(
    (c) => c.protocol === "WEBRTC" && c.streamUrl,
  );
  const hasWebRtc = webrtcConnections.length > 0;

  const mediaCaps = resolveWebRtcMediaCapabilities(webrtcConnections);
  const hasRealtime = hasSse || hasWs || hasWebRtc;
  const hasLogsSection = hasApiActions || hasRealtime || hasPageLoad || hasLifecycleEffects || hasWsEmitActions;
  const hasUnmount = Boolean(effectiveUnmountCleanups && effectiveUnmountCleanups.trim());

  const hooksList: string[] = [];
  if (hasPageLoad || isSsr || hasRealtime || hasUnmount || hasLifecycleEffects) {
    if (hasPageLoad || isSsr || hasRealtime || hasLifecycleEffects) {
      hooksList.push("useState");
    }
    hooksList.push("useEffect");
  } else if (hasLogsSection) {
    hooksList.push("useState");
    hooksList.push("useEffect");
  }
  if (mediaCaps.hasMediaStream) {
    hooksList.push("useRef");
  }
  (extraOptions?.reactImports || []).forEach((h) => {
    if (!hooksList.includes(h)) hooksList.push(h);
  });
  if (!hooksList.includes("Suspense")) {
    hooksList.push("Suspense");
  }

  const reactImport = hooksList.length > 0
    ? `import React, { ${hooksList.join(", ")} } from "react";`
    : `import React from "react";`;
  const reactDomImports = Array.from(new Set(extraOptions?.reactDomImports || []));
  const reactDomImportLine =
    reactDomImports.length > 0
      ? `import { ${reactDomImports.join(", ")} } from "react-dom";\n`
      : "";
  const extraHookHelperBlock =
    (extraOptions?.helperLines || []).length > 0
      ? `${extraOptions!.helperLines!.join("\n\n")}\n\n`
      : "";
  const extraHookDeclBlock =
    (extraOptions?.hookDeclarationLines || []).length > 0
      ? `${extraOptions!.hookDeclarationLines!.join("\n")}\n`
      : "";

  // Page Load Data & Lifecycle
  const pageLoadStateJsx = generatePageLoadState(hasPageLoad || isSsr, pageLoadDataType, isSsr);
  const pageLoadEffectJsx = generatePageLoadEffect(
    hasPageLoad || isSsr,
    pageMeta,
    pageLoadFetchStatements,
    effectiveUnmountCleanups,
    isSsr,
    ssrStorePopulation,
  );
  const pageLoadSectionJsx = generatePageLoadSection(hasPageLoad || isSsr);
  const jsonValueTypeDecl = pageLoadDataType.includes("JSONValue") ? generateJsonValueTypeDecl(hasPageLoad || isSsr) : "";

  const compName = clientComponentName || pageMeta.componentName;
  const compPropsDecl = isSsr
    ? `export interface ${compName}Props {\n  initialData?: ${pageLoadDataType} | null;\n  initialError?: string | null;\n}\n\n`
    : "";
  const compSignature = isSsr
    ? `export default function ${compName}({ initialData = null, initialError = null }: ${compName}Props)`
    : `export default function ${compName}()`;

  // Realtime Effects
  const sseEffectsJsx = generateSseEffects(sseConnections);
  const wsEffectsJsx = generateWebSocketEffects(wsConnections, hasAuth);
  const webrtcEffectsJsx = generateWebRtcEffects(webrtcConnections, hasAuth);

  // WebRTC Media Stream
  const mediaStateJsx = generateMediaStateJsx(mediaCaps);
  const mediaSectionJsx = generateMediaSectionJsx(mediaCaps);

  // Trigger Actions & Output Logs
  const triggerLogsStateJsx = generateTriggerLogsState(hasLogsSection, hasStreamingActions);
  const triggerHandlerJsx = generateTriggerHandler(hasApiActions, hasStreamingActions);
  const triggerLogsSectionJsx = generateTriggerLogsSection({
    hasLogsSection,
    hasSse,
    hasWs,
    hasWebRtc,
    hasRealtime,
    hasStreamingActions,
  });

  // Assemble UI Imports
  const hasDynamicRoute = Boolean(
    hasParamWatcher ||
    pageMeta.isDynamic ||
    (pageMeta.routePath && /(?:\/|^):[a-zA-Z0-9_-]+|\[[a-zA-Z0-9_.-]+\]/.test(pageMeta.routePath)) ||
    (pageMeta.realtimeConnections || []).some(
      (c) =>
        (c.pathParamBindings && Object.keys(c.pathParamBindings).length > 0) ||
        (c.queryParamBindings && Object.keys(c.queryParamBindings).length > 0) ||
        (c.streamUrl && /(?:\/|^):[a-zA-Z0-9_-]+|\[[a-zA-Z0-9_.-]+\]/.test(c.streamUrl)) ||
        (c.room && /\$\{/.test(c.room)),
    ),
  );

  const unmountNeedsRouter =
    resolvedUnmountHandlers.some((h) => h.needsRouter) || Boolean(extraOptions?.needsRouter);
  const unmountNeedsParams =
    resolvedUnmountHandlers.some((h) => h.needsParams) || Boolean(extraOptions?.needsParams);
  const unmountNeedsSearchParams =
    resolvedUnmountHandlers.some((h) => h.needsSearchParams) || Boolean(extraOptions?.needsSearchParams);
  const needsRouteParamHooks =
    hasDynamicRoute || unmountNeedsParams || unmountNeedsSearchParams;

  const pageNavHookImports: string[] = [];
  if (unmountNeedsRouter) pageNavHookImports.push("useRouter");
  if (needsRouteParamHooks) {
    pageNavHookImports.push("useParams", "useSearchParams");
  }

  const dynamicNavigationImport =
    pageNavHookImports.length > 0
      ? `import { ${pageNavHookImports.join(", ")} } from "next/navigation";\n`
      : "";

  const routeHookDeclarations = [
    unmountNeedsRouter ? "  const router = useRouter();" : "",
    needsRouteParamHooks
      ? "  const routeParams = useParams();\n  const routeSearchParams = useSearchParams();"
      : "",
  ].filter(Boolean);

  const routeParamsHookJsx =
    routeHookDeclarations.length > 0
      ? `${routeHookDeclarations.join("\n")}\n\n`
      : "";

  const cardComponentsNeeded = hasPageLoad || mediaCaps.hasMediaStream;
  const uiImports: string[] = [];
  if (hasLogsSection || mediaCaps.hasMediaStream) {
    uiImports.push(`import { Button } from "@workspace/ui/components/button";`);
  }
  if (hasLogsSection) {
    uiImports.push(`import { ChevronDown, ChevronUp, Trash2, Terminal } from "lucide-react";`);
  }
  if (hasApiActions) {
    uiImports.push(`import { executeApiAction } from "@/lib/api-client";`);
  }
  if (cardComponentsNeeded) {
    uiImports.push(`import { Card, CardHeader, CardTitle, CardContent } from "@workspace/ui/components/card";`);
  }
  if (hasRealtime || hasLogsSection) {
    uiImports.push(`import { Badge } from "@workspace/ui/components/badge";`);
  }
  const pageLoadNeedsAuth = pageLoadFetchStatements.includes("getAuthBearerToken");
  if (hasAuth && (pageLoadNeedsAuth || hasWs || hasWebRtc)) {
    uiImports.push(`import { getAuthBearerToken } from "@/lib/auth-token";`);
  }
  if (hasWs && wsConnections.some((c) => c.wsEngine === "socket.io")) {
    uiImports.push(`import { io as ioClient, type Socket } from "socket.io-client";`);
  }

  const extraActionImports = Array.from(
    new Set((extraOptions?.importStatements || []).filter(Boolean)),
  ).join("\n");

  if (pageMeta.slug === "not-found") {
    const notFoundUiImports = uiImports.length > 0 ? `${uiImports.join("\n")}\n` : "";
    return `"use client";

${reactImport}
import Link from "next/link";
${dynamicNavigationImport}${notFoundUiImports}${storeImports ? `${storeImports}\n` : ""}${extraActionImports ? `${extraActionImports}\n` : ""}${allImports ? `${allImports}\n` : ""}export default function ${pageMeta.componentName}() {
${routeParamsHookJsx}${pageLoadStateJsx}${triggerLogsStateJsx}${pageLoadEffectJsx}${lifecycleEffectsJsx ? `${lifecycleEffectsJsx}\n` : ""}${triggerHandlerJsx}  return (
    <main className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-6 md:p-10 font-sans text-center">
      <div className="max-w-md mx-auto space-y-6">
        <div className="space-y-2">
          <h1 className="text-8xl font-extrabold tracking-tight text-primary">404</h1>
          <h2 className="text-2xl font-bold tracking-tight">Page Not Found</h2>
          <p className="text-muted-foreground text-sm">
            Sorry, the page you are looking for does not exist or has been moved.
          </p>
        </div>
        <div className="pt-2 flex justify-center">
${sectionsJsx ? `${sectionsJsx}` : `          <Link
            href="/"
            className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 bg-primary text-primary-foreground shadow hover:bg-primary/90 h-9 px-4 py-2 cursor-pointer"
          >
            Back to Home
          </Link>`}
        </div>
${hasLogsSection ? `${triggerLogsSectionJsx}` : ""}      </div>
    </main>
  );
}
`;
  }

  const namedTypeDecl = pageLoadDataTypeDecl ? `${pageLoadDataTypeDecl}\n\n` : "";
  const sidebarSection = sectionsMeta.find((s) => s.hasSidebar);
  const hasSidebar = Boolean(sidebarSection);
  const hasChat = sectionsMeta.some((s) => s.hasChat);

  if (hasChat) {
    if (hasSidebar && sidebarSection) {
      const sidebarJsx = `      <${sidebarSection.componentName}${hasApiActions ? " onTrigger={handleTriggerAction}" : ""} />`;
      const contentSections = sectionsMeta.filter((s) => !s.hasSidebar);
      const contentSectionsJsx = contentSections
        .map((s) => `          <${s.componentName}${hasApiActions ? " onTrigger={handleTriggerAction}" : ""} />`)
        .join("\n\n");

      return `"use client";

${reactImport}
${reactDomImportLine}${dynamicNavigationImport}${uiImports.join("\n")}${uiImports.length > 0 ? "\n" : ""}${storeImports ? `${storeImports}\n` : ""}${extraActionImports ? `${extraActionImports}\n` : ""}${unmountHandlerImports ? `${unmountHandlerImports}\n` : ""}${allImports ? `${allImports}\n` : ""}${extraHookHelperBlock}${jsonValueTypeDecl}${namedTypeDecl}${compPropsDecl}${compSignature} {
${routeParamsHookJsx}${extraHookDeclBlock}${pageLoadStateJsx}${mediaStateJsx}${triggerLogsStateJsx}${pageLoadEffectJsx}${lifecycleEffectsJsx ? `${lifecycleEffectsJsx}\n` : ""}${sseEffectsJsx}${wsEffectsJsx}${webrtcEffectsJsx}${triggerHandlerJsx}  return (
    <div className="h-screen w-full bg-background text-foreground flex overflow-hidden">
${sidebarJsx}
      <main className="flex-1 min-w-0 flex flex-col h-full overflow-hidden relative">
${pageLoadSectionJsx}${mediaSectionJsx}${contentSectionsJsx ? `        {/* Page Content Sections */}\n        <Suspense fallback={null}>\n${contentSectionsJsx}\n        </Suspense>\n` : ""}${triggerLogsSectionJsx}      </main>
    </div>
  );
}
`;
    }

    return `"use client";

${reactImport}
${reactDomImportLine}${dynamicNavigationImport}${uiImports.join("\n")}${uiImports.length > 0 ? "\n" : ""}${storeImports ? `${storeImports}\n` : ""}${extraActionImports ? `${extraActionImports}\n` : ""}${unmountHandlerImports ? `${unmountHandlerImports}\n` : ""}${allImports ? `${allImports}\n` : ""}${extraHookHelperBlock}${jsonValueTypeDecl}${namedTypeDecl}${compPropsDecl}${compSignature} {
${routeParamsHookJsx}${extraHookDeclBlock}${pageLoadStateJsx}${mediaStateJsx}${triggerLogsStateJsx}${pageLoadEffectJsx}${lifecycleEffectsJsx ? `${lifecycleEffectsJsx}\n` : ""}${sseEffectsJsx}${wsEffectsJsx}${webrtcEffectsJsx}${triggerHandlerJsx}  return (
    <main className="h-screen w-full bg-background text-foreground flex flex-col overflow-hidden font-sans relative">
${pageLoadSectionJsx}${mediaSectionJsx}${sectionsJsx ? `      {/* Page Sections */}\n      <Suspense fallback={null}>\n${sectionsJsx}\n      </Suspense>\n` : ""}${triggerLogsSectionJsx}    </main>
  );
}
`;
  }

  if (hasSidebar && sidebarSection) {
    const sidebarJsx = `      <${sidebarSection.componentName}${hasApiActions ? " onTrigger={handleTriggerAction}" : ""} />`;
    const contentSections = sectionsMeta.filter((s) => !s.hasSidebar);
    const contentSectionsJsx = contentSections
      .map((s) => `          <${s.componentName}${hasApiActions ? " onTrigger={handleTriggerAction}" : ""} />`)
      .join("\n\n");

    return `"use client";

${reactImport}
${reactDomImportLine}${dynamicNavigationImport}${uiImports.join("\n")}${uiImports.length > 0 ? "\n" : ""}${storeImports ? `${storeImports}\n` : ""}${extraActionImports ? `${extraActionImports}\n` : ""}${unmountHandlerImports ? `${unmountHandlerImports}\n` : ""}${allImports ? `${allImports}\n` : ""}${extraHookHelperBlock}${jsonValueTypeDecl}${namedTypeDecl}${compPropsDecl}${compSignature} {
${routeParamsHookJsx}${extraHookDeclBlock}${pageLoadStateJsx}${mediaStateJsx}${triggerLogsStateJsx}${pageLoadEffectJsx}${lifecycleEffectsJsx ? `${lifecycleEffectsJsx}\n` : ""}${sseEffectsJsx}${wsEffectsJsx}${webrtcEffectsJsx}${triggerHandlerJsx}  return (
    <div className="min-h-screen bg-background text-foreground flex w-full">
${sidebarJsx}
      <main className="flex-1 min-w-0 p-6 md:p-10 space-y-8">
        <div className="max-w-5xl space-y-8">
${pageLoadSectionJsx}${mediaSectionJsx}${contentSectionsJsx ? `          {/* Page Content Sections */}\n          <Suspense fallback={null}>\n${contentSectionsJsx}\n          </Suspense>\n` : ""}${triggerLogsSectionJsx}        </div>
      </main>
    </div>
  );
}
`;
  }


  const hasStudioPageView = sectionsMeta.some((s) => s.id === "studio-page-view");
  if (hasStudioPageView) {
    const auxSections = [pageLoadSectionJsx, mediaSectionJsx, triggerLogsSectionJsx]
      .filter(Boolean)
      .join("");
    return `"use client";

${reactImport}
${reactDomImportLine}${dynamicNavigationImport}${uiImports.join("\n")}${uiImports.length > 0 ? "\n" : ""}${storeImports ? `${storeImports}\n` : ""}${extraActionImports ? `${extraActionImports}\n` : ""}${unmountHandlerImports ? `${unmountHandlerImports}\n` : ""}${allImports ? `${allImports}\n` : ""}${extraHookHelperBlock}${jsonValueTypeDecl}${namedTypeDecl}${compPropsDecl}${compSignature} {
${routeParamsHookJsx}${extraHookDeclBlock}${pageLoadStateJsx}${mediaStateJsx}${triggerLogsStateJsx}${pageLoadEffectJsx}${lifecycleEffectsJsx ? `${lifecycleEffectsJsx}\n` : ""}${sseEffectsJsx}${wsEffectsJsx}${webrtcEffectsJsx}${triggerHandlerJsx}  return (
    <main className="min-h-screen w-full bg-background text-foreground flex flex-col font-sans">
${sectionsJsx ? `      {/* Page Sections */}\n      <Suspense fallback={null}>\n${sectionsJsx}\n      </Suspense>\n` : ""}${auxSections ? `      <div className="w-full max-w-5xl mx-auto px-6 py-4 space-y-6">\n${auxSections}      </div>\n` : ""}    </main>
  );
}
`;
  }

  const containerClass = isAuth
    ? "min-h-screen bg-background text-foreground flex items-center justify-center p-4 font-sans"
    : "min-h-screen bg-background text-foreground p-6 md:p-10 font-sans";
  const innerClass = isAuth ? "w-full max-w-md mx-auto space-y-6" : "max-w-5xl mx-auto space-y-8";

  return `"use client";

${reactImport}
${reactDomImportLine}${dynamicNavigationImport}${uiImports.join("\n")}${uiImports.length > 0 ? "\n" : ""}${storeImports ? `${storeImports}\n` : ""}${extraActionImports ? `${extraActionImports}\n` : ""}${unmountHandlerImports ? `${unmountHandlerImports}\n` : ""}${allImports ? `${allImports}\n` : ""}${extraHookHelperBlock}${jsonValueTypeDecl}${namedTypeDecl}${compPropsDecl}${compSignature} {
${routeParamsHookJsx}${extraHookDeclBlock}${pageLoadStateJsx}${mediaStateJsx}${triggerLogsStateJsx}${pageLoadEffectJsx}${lifecycleEffectsJsx ? `${lifecycleEffectsJsx}\n` : ""}${sseEffectsJsx}${wsEffectsJsx}${webrtcEffectsJsx}${triggerHandlerJsx}  return (
    <main className="${containerClass}">
      <div className="${innerClass}">
${pageLoadSectionJsx}${mediaSectionJsx}${sectionsJsx ? `        {/* Page Sections */}\n        <Suspense fallback={null}>\n${sectionsJsx}\n        </Suspense>\n` : ""}${triggerLogsSectionJsx}      </div>
    </main>
  );
}
`;
}
