import {
  AUTH_FRAMEWORK_BETTER_AUTH,
  DEFAULT_AUTH_FRAMEWORK,
  SECTION_HOOK_IN_HANDLE_PREFIX,
  isClientOnlyHook,
} from "@workspace/canvas";
import { BackendNode, BackendEdge, Parameter } from "@/types/canvas";
import { buildNextjsServerGuardBlock } from "./layoutGenerators";
import { Endpoint, FrontendActionStepDraft, HookItem, UIEventItem, PageSection, CompiledFile, JSONValue } from "@workspace/canvas/types";
import {
  type CompiledFrontendResult,
  generateHookDeclarationLines,
  resolveUseStateSetterName,
  resolveUseStateValueType,
  sortHooksByEmissionOrder,
} from "../../../compileFrontendHelpers";
import type { HookSetterValueTypeMap } from "./event-generators/hookCallStepResolver";
import { PageInfo } from "./types";
import { resolveLinkedEndpoint, resolveActionStepEndpointLink, resolveEndpointById, resolvePageRefLink } from "./endpointResolver";
import { labelToSlug, slugToComponentName } from "./slugUtils";
import {
  generateEventComponent,
  generateSectionComponent,
  generatePageCode,
  generateAuthFormComponent,
  EventComponentMeta,
  SectionMeta,
  SectionUnmountHook,
  PageUnmountHandlerCall,
  hasTransformerActionSteps,
  hasGlobalTransformerActionSteps,
} from "./componentTemplates";
import {
  resolveBaseUrlInfo,
  resolveEventParameters,
  generateTypeDefinitions,
  generateLifecycleHandlerTemplate,
  partitionWebSocketEmitSteps,
  resolveWebSocketEmitImports,
  renderWebSocketEmitInvocationList,
  partitionWebRtcEmitSteps,
  resolveWebRtcEmitImports,
  renderWebRtcEmitInvocationList,
  partitionTransformerSteps,
  resolveTransformerImports,
  renderTransformerInvocationList,
  enrichActionStepsWithTransformerSchemas,
  partitionAuthSteps,
  resolveAuthImports,
  resolveAuthStepRequirements,
  renderAuthStepList,
  filterAuthSteps,
  type StorageUploadConfig,
} from "./event-generators";
import {
  generateIntervalEffects,
  generateParamChangeEffects,
  generateStateWatcherEffects,
  generateVisibilityEffects,
  generateBeforeUnloadEffects,
  generateJsonValueTypeDecl,
  type LifecycleActionMeta,
} from "./page-generators";
import { isAuthPage, isAuthLoginPage, isAuthRegisterPage } from "../../../compileAuth";
import { typeStrToTsAndZod } from "../../../generators/schemaToTypeScript";
import { generateApiClientFile } from "./apiClientTemplate";
import {
  STANDARD_TS_TYPES,
  toPascalCase as toStorePascalCase,
} from "./storeGenerators";
import { deriveRouteFileName, toPascalCase, toPascalServiceName, toVarName } from "../../../utils";
import { compileStudioTreeToFiles } from "./studioTreeCompiler";
import { resolveEventTiming } from "./eventTiming";

function collectCustomHookTypeImports(hooks: HookItem[]): string[] {
  const customTypes = new Set<string>();
  const primitiveLower = new Set([
    "string",
    "number",
    "boolean",
    "text",
    "uuid",
    "date",
    "datetime",
    "int",
    "integer",
    "float",
    "double",
    "bool",
    "record",
    "object",
    "array",
  ]);
  for (const h of hooks) {
    const raw = (h.valueType || "").trim();
    const base = raw.replace(/\[\]$/, "").trim();
    if (
      base &&
      /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(base) &&
      !STANDARD_TS_TYPES.has(base) &&
      !STANDARD_TS_TYPES.has(raw) &&
      !primitiveLower.has(base.toLowerCase())
    ) {
      customTypes.add(base);
    }
  }
  return Array.from(customTypes).sort();
}

function collectSectionProviderHookIds(sec: PageSection): string[] {
  const ids: string[] = [];
  (sec.hookRefs || []).forEach((ref) => {
    if (ref.hookId) ids.push(ref.hookId);
  });
  (sec.stateObjects || []).forEach((st) => {
    if (st.hookId) ids.push(st.hookId);
  });
  (sec.actions || []).forEach((act) => {
    (act.actionSteps || []).forEach((step) => {
      if (step.type === "hook_call" && typeof step.hookId === "string") {
        ids.push(step.hookId);
      }
    });
  });
  return ids;
}

function collectHookSetterValueTypes(
  hooks: HookItem[],
  states: Array<{ name?: string; type?: string }> = [],
  stateObjects: Array<{ name?: string; type?: string; storeName?: string; sourceType?: string; hookId?: string }> = [],
  providerHookIds: string[] = [],
  compiledFrontend?: CompiledFrontendResult,
  baseTypes?: HookSetterValueTypeMap,
): Map<string, string> {
  const map = new Map<string, string>(baseTypes);
  const mapSimpleStateType = (type?: string): string => {
    switch (type) {
      case "string":
        return "string";
      case "number":
        return "number";
      case "boolean":
        return "boolean";
      case "array":
        return "unknown[]";
      case "object":
        return "Record<string, unknown>";
      default:
        return "unknown";
    }
  };
  if (compiledFrontend) {
    for (const hookId of providerHookIds) {
      const providerMeta = compiledFrontend.providersByHookId.get(hookId);
      if (!providerMeta) continue;
      for (const exp of providerMeta.exports) {
        const match = exp.tsType.match(/^React\.Dispatch<React\.SetStateAction<(.+)>>$/);
        if (match?.[1]) {
          map.set(exp.name, match[1]);
        }
      }
    }
  }
  for (const st of states) {
    const name = st.name?.trim();
    if (!name) continue;
    const setter = `set${toPascalCase(toVarName(name))}`;
    if (!map.has(setter)) {
      map.set(setter, mapSimpleStateType(st.type));
    }
  }
  for (const st of stateObjects) {
    if (st.storeName || st.sourceType === "hook" || st.hookId) continue;
    const name = st.name?.trim();
    if (!name) continue;
    const setter = `set${toPascalCase(toVarName(name))}`;
    if (!map.has(setter)) {
      map.set(setter, mapSimpleStateType(st.type));
    }
  }
  for (const h of hooks) {
    if (h.hookType !== "useState") continue;
    const tsType = resolveUseStateValueType(h);
    const setter = resolveUseStateSetterName(h);
    map.set(setter, tsType);
    const rawSetter = h.setterName?.trim() ? toVarName(h.setterName.trim()) : "";
    if (rawSetter && !map.has(rawSetter)) {
      map.set(rawSetter, tsType);
    }
    const rawDerivedSetter = `set${toPascalCase(toVarName(h.name || "hookValue"))}`;
    if (!map.has(rawDerivedSetter)) {
      map.set(rawDerivedSetter, tsType);
    }
  }
  return map;
}

export interface GeneratePageAndComponentFilesParams {
  webClientNodes: BackendNode[];
  pagesInfo: PageInfo[];
  endpoints?: (Endpoint & { nodeId: string })[];
  allNodes?: BackendNode[];
  allEdges?: BackendEdge[];
  authNode?: BackendNode;
  files?: CompiledFile[];
  compiledFrontend?: CompiledFrontendResult;
}

export interface PageAndComponentFilesResult {
  pageFiles: CompiledFile[];
  hasExplicitRoot: boolean;
  hasTransformers?: boolean;
}

/**
 * Ensures @workspace/transformers dependency, tsconfig path mapping,
 * and next.config transpilePackages are configured when transformers are used.
 */
export function ensureTransformerDependencies(
  files: CompiledFile[],
  hasTransformers: boolean = true,
): void {
  if (!hasTransformers) return;

  // 1. package.json dependencies
  const pkgFileIdx = files.findIndex((f) => f.filename === "package.json");
  if (pkgFileIdx !== -1) {
    try {
      const pkgObj = JSON.parse(files[pkgFileIdx]!.content);
      pkgObj.dependencies = pkgObj.dependencies || {};
      if (!pkgObj.dependencies["@workspace/transformers"]) {
        pkgObj.dependencies["@workspace/transformers"] = "workspace:*";
        files[pkgFileIdx]!.content = JSON.stringify(pkgObj, null, 2);
      }
    } catch {
      // preserve
    }
  }

  // 2. tsconfig.json compilerOptions.paths
  const tsconfigFileIdx = files.findIndex((f) => f.filename === "tsconfig.json");
  if (tsconfigFileIdx !== -1) {
    try {
      const tsconfigObj = JSON.parse(files[tsconfigFileIdx]!.content);
      tsconfigObj.compilerOptions = tsconfigObj.compilerOptions || {};
      tsconfigObj.compilerOptions.paths = tsconfigObj.compilerOptions.paths || {};
      let changed = false;
      if (!tsconfigObj.compilerOptions.paths["@workspace/transformers"]) {
        tsconfigObj.compilerOptions.paths["@workspace/transformers"] = [
          "../../packages/transformers/src/index.ts",
        ];
        changed = true;
      }
      if (!tsconfigObj.compilerOptions.paths["@workspace/transformers/*"]) {
        tsconfigObj.compilerOptions.paths["@workspace/transformers/*"] = [
          "../../packages/transformers/src/*",
        ];
        changed = true;
      }
      if (changed) {
        files[tsconfigFileIdx]!.content = JSON.stringify(tsconfigObj, null, 2);
      }
    } catch {
      // preserve
    }
  }

  // 3. next.config.(mjs|ts|js) transpilePackages
  const nextConfigFileIdx = files.findIndex(
    (f) =>
      f.filename === "next.config.mjs" ||
      f.filename === "next.config.ts" ||
      f.filename === "next.config.js",
  );
  if (nextConfigFileIdx !== -1) {
    let content = files[nextConfigFileIdx]!.content;
    if (!content.includes('"@workspace/transformers"')) {
      content = content.replace(
        /transpilePackages:\s*\[([\s\S]*?)\]/,
        (match, group) => {
          const trimmed = group.trim();
          if (trimmed.length > 0) {
            return `transpilePackages: [${trimmed}, "@workspace/transformers"]`;
          }
          return `transpilePackages: ["@workspace/transformers"]`;
        },
      );
      files[nextConfigFileIdx]!.content = content;
    }
  }
}

/**
 * Generates page load fetch statements, event components, headers, auth components, and page files
 */
export function generatePageAndComponentFiles({
  webClientNodes,
  pagesInfo,
  endpoints = [],
  allNodes = [],
  allEdges = [],
  authNode,
  files: parentFiles,
  compiledFrontend,
}: GeneratePageAndComponentFilesParams): PageAndComponentFilesResult {
  const pageFiles: CompiledFile[] = [];
  let hasExplicitRoot = false;
  let hasTransformers = false;

  const hasAuthInSteps = (steps?: FrontendActionStepDraft[]): boolean => {
    if (!Array.isArray(steps)) return false;
    return steps.some((s) => {
      if (s.type === "auth") {
        return true;
      }
      if (s.type !== "api_call") {
        return false;
      }
      const bindings = Array.isArray(s.requestBindings) ? s.requestBindings : [];
      return bindings.some((b) => {
        const targetField =
          typeof b.targetField === "string" ? b.targetField.toLowerCase() : "";
        const slot = typeof b.slot === "string" ? b.slot : "";
        const sourceKind = b.source?.kind || "";
        return (
          (slot === "header" || !slot) &&
          (sourceKind === "auth_token" ||
            targetField === "authorization" ||
            targetField === "auth-bearer-header")
        );
      });
    });
  };

  const hasStepAuthAnywhere = webClientNodes.some((node) => {
    if (hasAuthInSteps(node.data?.unmountCleanup?.actionSteps)) {
      return true;
    }
    const rawSections = Array.isArray(node.data?.sections) ? node.data.sections : [];
    return rawSections.some((sec) => {
      if (!sec || typeof sec !== "object" || !("actions" in sec) || !Array.isArray(sec.actions)) {
        return false;
      }
      return sec.actions.some((act) => {
        if (!act || typeof act !== "object" || !("actionSteps" in act)) {
          return false;
        }
        return hasAuthInSteps(act.actionSteps);
      });
    });
  });

  const hasGlobalAuth = Boolean(
    hasStepAuthAnywhere ||
      authNode ||
      pagesInfo.some((p) => p.accessType !== "public") ||
      webClientNodes.some(
        (n) =>
          n.data?.requireAuth === true ||
          (n.data?.useZoneDefault === false && n.data?.protectionOverride?.accessType === "protected"),
      ),
  );
  pageFiles.push(generateApiClientFile(hasGlobalAuth));

  webClientNodes.forEach((node, idx) => {
    const pageMeta = pagesInfo[idx]!;
    // Layout nodes are compiled as layout.tsx via generateRouteGroupLayouts, not as route pages
    if (pageMeta.isLayout) {
      return;
    }

    if (pageMeta.isRoot) {
      hasExplicitRoot = true;
    }

    const effectiveAuthNode = authNode;

    const isPageProtected =
      pageMeta.accessType !== "public" ||
      node.data?.requireAuth === true ||
      Boolean(
        node.data?.useZoneDefault === false &&
          node.data?.protectionOverride?.accessType === "protected",
      );

    const nodeHeaders: Record<string, string> = {};
    (node.data?.headers || [])
      .filter(
        (h: Parameter) =>
          h.name?.toLowerCase() !== "authorization" &&
          h.id !== "auth-bearer-header" &&
          !h.id?.startsWith("auth-"),
      )
      .forEach((h: Parameter) => {
        const hKey = h.key || h.name;
        const hVal = h.value || h.defaultValue || "";
        if (hKey) {
          nodeHeaders[hKey] = hVal;
        }
      });

    const nodeQueryParams: Record<string, string> = {};
    (node.data?.queryParams || []).forEach((p) => {
      const pKey = p.key || p.name;
      const pVal = p.value || p.defaultValue || "";
      if (pKey) {
        nodeQueryParams[pKey] = pVal;
      }
    });

    let nodeRequestBody: JSONValue | undefined = undefined;
    if (node.data?.requestBody?.rawJson) {
      try {
        const parsed: JSONValue = JSON.parse(node.data.requestBody.rawJson);
        nodeRequestBody = parsed;
      } catch {}
    } else if (node.data?.requestBody?.fields && node.data.requestBody.fields.length > 0) {
      const bodyObj: Record<string, JSONValue> = {};
      node.data.requestBody.fields.forEach((f) => {
        const fKey = f.name || f.key;
        if (fKey) {
          const val: JSONValue = f.value ?? f.defaultValue ?? (f.type === "number" ? 0 : f.type === "boolean" ? true : "");
          bodyObj[fKey] = val;
        }
      });
      nodeRequestBody = bodyObj;
    }

    const rawSections: PageSection[] = node.data?.sections || [];
    const normalizedSections: PageSection[] =
      rawSections.length > 0
        ? rawSections
        : node.data?.events && node.data.events.length > 0
        ? [
            {
              id: "sec-default",
              name: "Main Section",
              renderMode: "server",
              loadStrategy: "eager",
              actions: node.data.events,
            },
          ]
        : [];

    const allActions: UIEventItem[] = normalizedSections.flatMap((s) => s.actions || []);
    const pageLoadEvents = allActions.filter(
      (e) =>
        e.event === "pageLoad" ||
        e.event === "mount" ||
        e.event === "onMount" ||
        e.name === "pageLoad" ||
        e.name === "mount" ||
        e.name === "onMount",
    );

    let pageLoadFetchStatements = "";
    let pageLoadStorePopulationLines = "";
    const pageLoadImportStatements: string[] = [];
    const pageLoadExtraStoreNames: string[] = [];
    let pageLoadNeedsRouter = false;
    let pageLoadNeedsParams = false;
    let pageLoadNeedsSearchParams = false;
    // Derive a typed PageLoadData interface from the first pageLoad endpoint
    let pageLoadDataType = "JSONValue";
    let pageLoadDataTypeDecl = "";
    if (pageLoadEvents.length > 0) {
      const allPageLoadSteps = pageLoadEvents.flatMap((e) => e.actionSteps || []);
      const pageLoadWsImports = resolveWebSocketEmitImports(allPageLoadSteps);
      const pageLoadRtcImports = resolveWebRtcEmitImports(allPageLoadSteps);
      const pageLoadTransSteps = allPageLoadSteps.filter((s) => s.type === "transform");
      const pageLoadTransImports = resolveTransformerImports(pageLoadTransSteps);
      const pageLoadAuthImports = resolveAuthImports(allPageLoadSteps);
      const pageLoadAuthReqs = resolveAuthStepRequirements(filterAuthSteps(allPageLoadSteps));

      pageLoadImportStatements.push(
        ...pageLoadWsImports.importStatements,
        ...pageLoadRtcImports.importStatements,
        ...pageLoadTransImports.importStatements,
      );
      if (pageLoadAuthImports.importStatement) {
        pageLoadAuthImports.importStatement
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean)
          .forEach((l) => pageLoadImportStatements.push(l));
      }
      pageLoadExtraStoreNames.push(
        ...pageLoadWsImports.uniqueStoreNames,
        ...pageLoadRtcImports.uniqueStoreNames,
        ...pageLoadTransImports.uniqueStoreNames,
        ...pageLoadAuthReqs.storeNames,
      );
      if (
        pageLoadWsImports.needsUseParams ||
        pageLoadRtcImports.needsUseParams ||
        pageLoadTransImports.needsUseParams ||
        pageLoadAuthReqs.needsUseParams
      ) {
        pageLoadNeedsParams = true;
      }
      if (
        pageLoadWsImports.needsUseSearchParams ||
        pageLoadRtcImports.needsUseSearchParams ||
        pageLoadTransImports.needsUseSearchParams ||
        pageLoadAuthReqs.needsUseSearchParams
      ) {
        pageLoadNeedsSearchParams = true;
      }
      if (pageLoadAuthReqs.needsUseRouter) {
        pageLoadNeedsRouter = true;
      }
      if (
        pageLoadEvents.some((e) => hasGlobalTransformerActionSteps(e)) ||
        pageLoadTransImports.importStatements.some((imp) => imp.includes("@workspace/transformers"))
      ) {
        hasTransformers = true;
      }

      const firstPageLoadLink =
        resolveLinkedEndpoint(
          node.id,
          pageLoadEvents[0]!.id,
          allNodes,
          allEdges,
          endpoints,
        ) ||
        resolveActionStepEndpointLink(
          pageLoadEvents[0]!.actionSteps,
          allNodes,
          endpoints,
        );
      const effectiveServiceName =
        firstPageLoadLink?.serviceName || firstPageLoadLink?.targetNodeName;
      if (firstPageLoadLink?.endpoint && effectiveServiceName) {
        const routeFileName = deriveRouteFileName(
          firstPageLoadLink.endpoint,
          0,
          effectiveServiceName,
        );
        // Normalize service name through toPascalServiceName to match how serviceRoutesGenerator derives
        // pascalServiceName from folderName (e.g. "AI" -> "Ai", "AI Service" -> "AiService", not "AIService")
        const pascalServiceName = toPascalServiceName(effectiveServiceName);
        const pascalName = `${pascalServiceName}${toPascalCase(routeFileName)}`;
        pageLoadDataType = `${pascalName}Response | null`;
        pageLoadDataTypeDecl = `import type { ${pascalName}Response } from "@workspace/types";`;
      } else {
        const responseBody = firstPageLoadLink?.endpoint?.responseBody;
        const fields = responseBody?.fields?.filter((f) => f.name && f.name.trim());

        if (fields && fields.length > 0) {
          // Build a typed interface from the configured response fields
          const fieldLines = fields
            .map((f) => {
              const key = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(f.name.trim())
                ? f.name.trim()
                : JSON.stringify(f.name.trim());
              const enumValues = f.enumValues;
              const { ts } = typeStrToTsAndZod(f.type || "string", enumValues);
              const opt = f.required ? "" : "?";
              return `  ${key}${opt}: ${ts};`;
            })
            .join("\n");
          const typeName =
            pageLoadEvents.length === 1
              ? "PageLoadData"
              : `${pageLoadEvents[0]!.name || "PageLoad"}Data`;
          pageLoadDataType = `${typeName} | null`;
          pageLoadDataTypeDecl = `interface ${typeName} {\n${fieldLines}\n}`;
        } else if (responseBody?.rawJson) {
          // Attempt to infer types from raw JSON example
          try {
            const parsed: JSONValue = JSON.parse(responseBody.rawJson);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              const fieldLines = Object.entries(parsed)
                .map(([k, v]) => {
                  const key = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k) ? k : JSON.stringify(k);
                  const ts =
                    v === null ? "null" :
                    typeof v === "number" ? "number" :
                    typeof v === "boolean" ? "boolean" :
                    Array.isArray(v) ? "JSONValue[]" :
                    typeof v === "object" ? "Record<string, JSONValue>" :
                    "string";
                  return `  ${key}?: ${ts};`;
                })
                .join("\n");
              pageLoadDataType = "PageLoadData | null";
              pageLoadDataTypeDecl = `interface PageLoadData {\n${fieldLines}\n}`;
            }
          } catch {
            // rawJson not parseable — keep JSONValue fallback
          }
        }
      }

      const statements: string[] = [];
      const usedSuffixes = new Set<string>();
      const evtSuffixMap = new Map<string, string>();
      const isSingleLoadWithEndpoint = Boolean(
        firstPageLoadLink?.endpoint && effectiveServiceName && pageLoadEvents.length === 1,
      );
      let declaredBodyFields = false;

      pageLoadEvents.forEach((evt) => {
        const link =
          resolveLinkedEndpoint(
            node.id,
            evt.id,
            allNodes,
            allEdges,
            endpoints,
          ) ||
          resolveActionStepEndpointLink(evt.actionSteps, allNodes, endpoints);
        const evtKey = evt.name || "pageLoad";

        const actionSteps = Array.isArray(evt.actionSteps) ? evt.actionSteps : [];
        const hasEndpoint = Boolean(link);
        const { preSteps, postSteps } = partitionTransformerSteps(actionSteps, hasEndpoint);
        const { preWsSteps, postWsSteps } = partitionWebSocketEmitSteps(actionSteps, hasEndpoint);
        const { preRtcSteps, postRtcSteps } = partitionWebRtcEmitSteps(actionSteps, hasEndpoint);
        const { preAuthSteps, postAuthSteps } = partitionAuthSteps(actionSteps, hasEndpoint);
        const stepOutputMap = new Map<string, string>();

        const preAuthCode = renderAuthStepList(preAuthSteps, stepOutputMap, {
          hasTriggerResult: false,
          indent: "        ",
        });
        const preStepsCode = renderTransformerInvocationList(preSteps, stepOutputMap, {
          hasTriggerResult: false,
          indent: "        ",
        });
        const preWsEmitCode = renderWebSocketEmitInvocationList(
          preWsSteps,
          stepOutputMap,
          {
            stepOutputMap,
            hasTriggerResult: false,
          },
          "        ",
        );
        const preRtcEmitCode = renderWebRtcEmitInvocationList(
          preRtcSteps,
          stepOutputMap,
          {
            stepOutputMap,
            hasTriggerResult: false,
          },
          "        ",
        );
        const preStepCode = `${preAuthCode}${preStepsCode}${preWsEmitCode}${preRtcEmitCode}`.trimEnd();

        // Derive meaningful variable suffix from TargetServiceName + EndpointName (e.g. UserServiceGetData)
        let suffix = "";
        if (pageLoadEvents.length > 1) {
          const servicePart = link?.targetNodeName
            ? link.targetNodeName
                .replace(/[^a-zA-Z0-9]+/g, " ")
                .trim()
                .split(/\s+/)
                .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                .join("")
            : "";

          const endpointPart = (link?.endpointName || (evt.name && evt.name !== "pageLoad" ? evt.name : "") || "Data")
            .replace(/[^a-zA-Z0-9]+/g, " ")
            .trim()
            .split(/\s+/)
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join("");

          let cleanName = `${servicePart}${endpointPart}` || "Data";
          if (/^[0-9]/.test(cleanName)) {
            cleanName = `data${cleanName}`;
          }

          suffix = `_${cleanName}`;
          let collisionCount = 2;
          while (usedSuffixes.has(suffix)) {
            suffix = `_${cleanName}_${collisionCount}`;
            collisionCount++;
          }
          usedSuffixes.add(suffix);
        }
        evtSuffixMap.set(evt.id, suffix);

        if (link) {
          const responseTargetVar = isSingleLoadWithEndpoint
            ? "data"
            : `results[${JSON.stringify(evtKey)}]`;
          const apiStep = actionSteps.find((s) => s.type === "api_call");
          if (apiStep?.id) {
            stepOutputMap.set(apiStep.id, responseTargetVar);
            if (apiStep.name) stepOutputMap.set(apiStep.name, responseTargetVar);
          }
          stepOutputMap.set("api_call", responseTargetVar);
          stepOutputMap.set("trigger", responseTargetVar);
          stepOutputMap.set("triggerResult", responseTargetVar);
          stepOutputMap.set("endpoint", responseTargetVar);
          stepOutputMap.set("api", responseTargetVar);
          stepOutputMap.set("resData", responseTargetVar);

          const postAuthCode = renderAuthStepList(postAuthSteps, stepOutputMap, {
            hasTriggerResult: true,
            resDataVar: responseTargetVar,
            indent: "        ",
          });
          const postStepsCode = renderTransformerInvocationList(postSteps, stepOutputMap, {
            hasTriggerResult: true,
            resDataVar: responseTargetVar,
            indent: "        ",
          });
          const postWsEmitCode = renderWebSocketEmitInvocationList(
            postWsSteps,
            stepOutputMap,
            {
              stepOutputMap,
              hasTriggerResult: true,
              resDataVar: responseTargetVar,
            },
            "        ",
          );
          const postRtcEmitCode = renderWebRtcEmitInvocationList(
            postRtcSteps,
            stepOutputMap,
            {
              stepOutputMap,
              hasTriggerResult: true,
              resDataVar: responseTargetVar,
            },
            "        ",
          );
          const postStepCode = `${postAuthCode}${postStepsCode}${postWsEmitCode}${postRtcEmitCode}`.trimEnd();

          if (
            !declaredBodyFields &&
            (preStepCode.includes("bodyFields") || postStepCode.includes("bodyFields"))
          ) {
            declaredBodyFields = true;
            statements.push(`const bodyFields: Record<string, JSONValue> = {};`);
          }
          if (preStepCode) {
            statements.push(preStepCode.trimStart());
          }

          const requireAuth = Boolean(effectiveAuthNode) && (isPageProtected ? link.requireAuth !== false : Boolean(link.requireAuth));
          const headersEntries = Object.entries(nodeHeaders)
            .map(([k, v]) => `"${k}": "${v}",`)
            .join("\n          ");
          const linkUrlInfo = resolveBaseUrlInfo(link.fullUrl, link.serviceName || link.targetNodeName);
          const fetchUrlExpr = linkUrlInfo.hasBaseUrl ? linkUrlInfo.urlExpression : `"${link.fullUrl}"`;

          statements.push(`const headers${suffix}: Record<string, string> = {
          "Content-Type": "application/json",
          ${headersEntries}
        };
        ${requireAuth ? `const token${suffix} = await getAuthBearerToken();
        if (token${suffix}) {
          headers${suffix}["Authorization"] = token${suffix};
        }` : ""}
        ${linkUrlInfo.hasBaseUrl ? `${linkUrlInfo.baseUrlDeclaration}\n        ` : ""}const res${suffix} = await fetch(${fetchUrlExpr}, {
          method: "${link.method || "GET"}",
          headers: headers${suffix},
          ${link.method === "POST" || link.method === "PUT" || link.method === "PATCH" ? `body: JSON.stringify(${nodeRequestBody !== undefined ? JSON.stringify(nodeRequestBody) : `{ eventName: "${evt.name || "pageLoad"}", eventType: "pageLoad" }`}),` : ""}
        });
        if (!res${suffix}.ok) {
          throw new Error("HTTP " + res${suffix}.status + ": " + (res${suffix}.statusText || "Failed to load page data"));
        }
        ${isSingleLoadWithEndpoint
          ? `const data: ${pageLoadDataType.replace(/\s*\|\s*null$/, "")} = await res${suffix}.json();`
          : `results["${evtKey}"] = await res${suffix}.json();`}`);

          if (postStepCode) {
            statements.push(postStepCode.trimStart());
          }
        } else if (preStepCode) {
          if (!declaredBodyFields && preStepCode.includes("bodyFields")) {
            declaredBodyFields = true;
            statements.push(`const bodyFields: Record<string, JSONValue> = {};`);
          }
          statements.push(preStepCode.trimStart());
          if (preSteps.length > 0) {
            const lastTransVar = stepOutputMap.get(preSteps[preSteps.length - 1]!.id);
            statements.push(
              `results["${evtKey}"] = ${lastTransVar ? `(${lastTransVar} as JSONValue) ?? { executed: true }` : `{ executed: true }`};`,
            );
          } else if (preWsSteps.length > 0) {
            statements.push(
              `results["${evtKey}"] = { emitted: true, action: ${JSON.stringify(evtKey)} };`,
            );
          } else {
            statements.push(`results["${evtKey}"] = { executed: true };`);
          }
        } else {
          statements.push(`results["${evtKey}"] = {
          message: "pageLoad event triggered on mount (no target endpoint connected in canvas)",
        };`);
        }
      });

      const storePopulationLines = pageLoadEvents
        .flatMap((e) => {
          const bindings = e.storeActionBindings && e.storeActionBindings.length > 0
            ? e.storeActionBindings
            : e.storeActionBinding
            ? [e.storeActionBinding]
            : [];
          return bindings.map((binding) => ({ e, binding }));
        })
        .filter(({ binding }) => Boolean(binding.storeName))
        .map(({ e, binding }) => {
          const clean = binding.storeName!.replace(/Store$/i, "");
          const hookName = `use${toStorePascalCase(clean)}Store`;
          const actionMethod = binding.actionName || "populate";
          const resKey = e.name || "pageLoad";

          let dispatchArg = isSingleLoadWithEndpoint ? "data" : `results["${resKey}"]`;
          if (binding.updateSource === "static" && binding.customValue) {
            dispatchArg = binding.customValue;
          } else if (binding.valuePath && binding.valuePath.trim()) {
            const accessor = binding.valuePath.trim()
              .split(".")
              .map((p, i) => (i === 0 ? p : `?.${p}`))
              .join("");
            dispatchArg = isSingleLoadWithEndpoint ? `data?.${accessor}` : `results["${resKey}"]?.${accessor}`;
          }

          if (actionMethod === "populate") {
            if (binding.parameterMappings && Object.keys(binding.parameterMappings).length > 0) {
              const mappedEntries = Object.entries(binding.parameterMappings)
                .filter(([_, path]) => path && path.trim())
                .map(([fieldName, path]) => {
                  const accessor = path.trim().split(".").map((p, i) => (i === 0 ? p : `?.${p}`)).join("");
                  const val = isSingleLoadWithEndpoint ? `data?.${accessor}` : `results["${resKey}"]?.${accessor}`;
                  return `${fieldName}: ${val}`;
                });
              if (mappedEntries.length > 0) {
                return `${hookName}.getState().populate({ ${mappedEntries.join(", ")} });`;
              }
            }
            if (binding.targetFieldName) {
              const fieldVal = (!binding.valuePath && (binding.updateSource === "response" || !binding.updateSource))
                ? `("data" in (${dispatchArg} || {}) ? ${dispatchArg}.data : ${dispatchArg})`
                : dispatchArg;
              return `${hookName}.getState().populate({ ${binding.targetFieldName}: ${fieldVal} });`;
            }
          }

          if (binding.actionType === "custom" && binding.parameterMappings && Object.keys(binding.parameterMappings).length > 0) {
            const paramArgs = Object.values(binding.parameterMappings).map((path) => {
              if (!path || !path.trim()) return "undefined";
              const accessor = path.trim().split(".").map((p, i) => (i === 0 ? p : `?.${p}`)).join("");
              return isSingleLoadWithEndpoint ? `data?.${accessor}` : `results["${resKey}"]?.${accessor}`;
            });
            return `${hookName}.getState().${actionMethod}(${paramArgs.join(", ")});`;
          }

          if (actionMethod.startsWith("set") && binding.targetFieldName && !binding.valuePath && (binding.updateSource === "response" || !binding.updateSource)) {
            const fieldVal = `("data" in (${dispatchArg} || {}) ? ${dispatchArg}.data : ${dispatchArg})`;
            return `${hookName}.getState().${actionMethod}(${fieldVal});`;
          }

          return `${hookName}.getState().${actionMethod}(${dispatchArg});`;
        })
        .join("\n          ");

      pageLoadStorePopulationLines = storePopulationLines;

      const pageLoadDataExpr = pageLoadEvents.length === 1
        ? `results["${pageLoadEvents[0]?.name || "pageLoad"}"]`
        : `results`;

      if (isSingleLoadWithEndpoint) {
        pageLoadFetchStatements = `${statements.join("\n        ")}
        if (isMounted) {
          setPageLoadData(data);
          ${storePopulationLines ? `${storePopulationLines}\n          ` : ""}if (showDebugLogs) {
            const pageLoadEntry = {
              id: Math.random().toString(36).substring(2, 9),
              eventName: "${pageLoadEvents[0]?.name || "pageLoad"}",
              eventType: "pageLoad",
              timestamp: new Date().toLocaleTimeString(),
              url: ${firstPageLoadLink ? (resolveBaseUrlInfo(firstPageLoadLink.fullUrl, firstPageLoadLink.serviceName || firstPageLoadLink.targetNodeName).hasBaseUrl ? resolveBaseUrlInfo(firstPageLoadLink.fullUrl, firstPageLoadLink.serviceName || firstPageLoadLink.targetNodeName).urlExpression : `"${firstPageLoadLink.fullUrl}"`) : `"N/A"`},
              method: "${firstPageLoadLink?.method || "GET"}",
              status: res.status,
              data: data,
            };
            setTriggerLogs((prev) => [
              pageLoadEntry,
              ...prev,
            ]);
            if (typeof window !== "undefined") {
              window.dispatchEvent(new CustomEvent("dezign:layout-log", { detail: pageLoadEntry }));
            }
          }
        };`;
      } else {
        const logEntries = pageLoadEvents
          .map((evt) => {
            const link = resolveLinkedEndpoint(
              node.id,
              evt.id,
              allNodes,
              allEdges,
              endpoints,
            );
            const evtKey = evt.name || "pageLoad";
            const suffix = evtSuffixMap.get(evt.id) || "";
            return `{
              id: Math.random().toString(36).substring(2, 9),
              eventName: "${evt.name || "pageLoad"}",
              eventType: "pageLoad",
              timestamp: new Date().toLocaleTimeString(),
              url: ${link ? (resolveBaseUrlInfo(link.fullUrl, link.serviceName || link.targetNodeName).hasBaseUrl ? resolveBaseUrlInfo(link.fullUrl, link.serviceName || link.targetNodeName).urlExpression : `"${link.fullUrl}"`) : `"N/A"`},
              method: "${link?.method || "LOAD"}",
              ${link ? `status: res${suffix}.status,` : ""}
              data: results["${evtKey}"],
            }`;
          })
          .join(",\n            ");

        pageLoadFetchStatements = `const results: Record<string, JSONValue> = {};
        ${statements.join("\n        ")}
        if (isMounted) {
          setPageLoadData(${pageLoadDataExpr} ?? null);
          ${storePopulationLines ? `${storePopulationLines}\n          ` : ""}if (showDebugLogs) {
            const pageLoadEntries = [
              ${logEntries}
            ];
            setTriggerLogs((prev) => [
              ...pageLoadEntries,
              ...prev,
            ]);
            if (typeof window !== "undefined") {
              pageLoadEntries.forEach((entry) => {
                window.dispatchEvent(new CustomEvent("dezign:layout-log", { detail: entry }));
              });
            }
          }
        };`;
      }
    }

    const EXECUTABLE_ACTION_STEP_TYPES = new Set([
      "api_call",
      "auth",
      "transform",
      "storage_put",
      "state_mutation",
      "hook_call",
      "browser_storage",
      "websocket_emit",
      "webrtc_emit",
      "custom_code",
      "notification",
      "navigation",
    ]);

    const resolveActionExecutionTarget = (evt: UIEventItem, evtType: string) => {
      let url = "";
      let method = "POST";
      let targetRoute: string | undefined = undefined;
      let targetPageLabel: string | undefined = undefined;
      let requireAuth = Boolean(effectiveAuthNode);
      let link: ReturnType<typeof resolveLinkedEndpoint> = null;

      const navStep = Array.isArray(evt.actionSteps)
        ? evt.actionSteps.find((s) => s.type === "navigation")
        : undefined;

      if (evtType === "navigateToPage" || navStep || evt.targetRoute || evt.targetPageId) {
        const rawTargetRoute = navStep?.targetRoute || evt.targetRoute;
        const rawTargetPageId = navStep?.targetPageId || evt.targetPageId;
        const pageRefLink = resolvePageRefLink(
          node.id,
          evt.id,
          allNodes,
          allEdges,
          rawTargetPageId,
          rawTargetRoute,
        );
        targetRoute = pageRefLink.targetRoute;
        targetPageLabel = pageRefLink.targetNodeName;
      }

      const hasExecutionSteps = (evt.actionSteps || []).some((s) =>
        EXECUTABLE_ACTION_STEP_TYPES.has(s.type) && s.type !== "navigation",
      );

      const isPureNavigation =
        evtType === "navigateToPage" ||
        (Boolean(navStep) &&
          !hasExecutionSteps &&
          navStep?.navCondition !== "on_success" &&
          navStep?.navCondition !== "on_error");

      if (!isPureNavigation) {
        link = resolveLinkedEndpoint(
          node.id,
          evt.id,
          allNodes,
          allEdges,
          endpoints,
        );

        if (!link && Array.isArray(evt.actionSteps)) {
          link = resolveActionStepEndpointLink(evt.actionSteps, allNodes, endpoints);
        }

        if (!link && evt.unmountConfig?.triggerEndpointId) {
          link = resolveEndpointById(
            evt.unmountConfig.triggerEndpointId,
            allNodes,
            endpoints,
          );
        }

        const isBuiltinAuthOnly =
          (evt.actionType === "auth_builtin" ||
            (evt.actionSteps || []).some((s) => s.type === "auth")) &&
          !link &&
          !(evt.actionSteps || []).some((s) => s.type === "api_call");

        url = isBuiltinAuthOnly ? "" : (link ? link.fullUrl : (evt.url || ""));
        method = link ? link.method : (evt.method || "POST");
        const hasStepAuth = (evt.actionSteps || []).some(
          (s) =>
            s.type === "api_call" &&
            (s.requestBindings || []).some(
              (b) =>
                (b.slot === "header" || !b.slot) &&
                (b.source?.kind === "auth_token" ||
                  b.targetField?.toLowerCase() === "authorization" ||
                  b.targetField?.toLowerCase() === "auth-bearer-header"),
            ),
        );
        requireAuth =
          hasStepAuth ||
          ((Boolean(effectiveAuthNode) || isPageProtected) &&
            (link ? link.requireAuth !== false : true));
      }

      const hasExecutableStepsOrEndpoint = Boolean(
        link ||
          (url && url.trim() && url !== "#") ||
          evt.actionType === "auth_builtin" ||
          (evt.actionSteps || []).some((s) => EXECUTABLE_ACTION_STEP_TYPES.has(s.type)),
      );

      return {
        url,
        method,
        targetRoute,
        targetPageLabel,
        requireAuth,
        link,
        hasExecutableStepsOrEndpoint,
      };
    };

    const unmountActions = allActions.filter((a) => a.event === "unmount");
    const storeOnlyPageUnmountActions = unmountActions.filter((act) => {
      if (act.unmountConfig?.scope === "section") return false;
      const target = resolveActionExecutionTarget(act, "unmount");
      return !target.hasExecutableStepsOrEndpoint;
    });
    const unmountCleanupsList: string[] = [];
    const pushUnmountCleanup = (stmt: string) => {
      if (stmt && !unmountCleanupsList.includes(stmt)) {
        unmountCleanupsList.push(stmt);
      }
    };

    storeOnlyPageUnmountActions.forEach((act) => {
      const bindings = act.storeActionBindings && act.storeActionBindings.length > 0
        ? act.storeActionBindings
        : act.storeActionBinding
        ? [act.storeActionBinding]
        : [];
      bindings.forEach((b) => {
        if (b?.storeName) {
          const clean = b.storeName.replace(/Store$/i, "");
          const capClean = toStorePascalCase(clean);
          const hookName = `use${capClean}Store`;
          const method = b.actionName || (b.actionType === "reset" ? "reset" : "reset");
          pushUnmountCleanup(`${hookName}.getState().${method}();`);
        }
      });
    });

    const pageStoreCleanNames = new Set<string>();
    const addStoreName = (name?: string) => {
      if (!name) return;
      const clean = name.replace(/Store$/i, "");
      if (clean) {
        pageStoreCleanNames.add(toStorePascalCase(clean));
      }
    };

    // Page-level Unmount State Cleanup config (whole stores + specific store fields)
    const unmountCleanup = node.data?.unmountCleanup;
    if (unmountCleanup && unmountCleanup.enabled !== false) {
      const fullResetStoreIds = new Set<string>(unmountCleanup.resetStoreIds || []);
      const fullResetStoreNames = new Set<string>();

      fullResetStoreIds.forEach((storeId) => {
        const stNode = allNodes.find((n) => n.id === storeId && n.type === "state_store");
        const rawStoreName = stNode?.data?.storeName || stNode?.data?.label;
        if (rawStoreName) {
          const clean = rawStoreName.replace(/Store$/i, "");
          if (clean) {
            const capClean = toStorePascalCase(clean);
            const hookName = `use${capClean}Store`;
            addStoreName(rawStoreName);
            fullResetStoreNames.add(capClean.toLowerCase());
            pushUnmountCleanup(`${hookName}.getState().reset();`);
          }
        }
      });

      (unmountCleanup.resetFields || []).forEach((rf) => {
        if (!rf?.fieldName) return;
        const stNode = rf.storeId
          ? allNodes.find((n) => n.id === rf.storeId)
          : undefined;
        const rawStoreName = stNode?.data?.storeName || stNode?.data?.label || rf.storeName;
        if (!rawStoreName) return;
        const clean = rawStoreName.replace(/Store$/i, "");
        if (!clean) return;
        const capClean = toStorePascalCase(clean);
        if (fullResetStoreIds.has(rf.storeId) || fullResetStoreNames.has(capClean.toLowerCase())) {
          return; // Already doing a full store reset
        }
        const hookName = `use${capClean}Store`;
        const fieldPascal = toPascalCase(rf.fieldName);
        if (fieldPascal) {
          addStoreName(rawStoreName);
          pushUnmountCleanup(`${hookName}.getState().reset${fieldPascal}();`);
        }
      });
    }

    pageLoadExtraStoreNames.forEach((storeName) => addStoreName(storeName));
    pageLoadEvents.forEach((evt) => {
      (evt.storeActionBindings || (evt.storeActionBinding ? [evt.storeActionBinding] : [])).forEach((b) => {
        addStoreName(b?.storeName);
      });
    });
    storeOnlyPageUnmountActions.forEach((evt) => {
      (evt.storeActionBindings || (evt.storeActionBinding ? [evt.storeActionBinding] : [])).forEach((b) => {
        addStoreName(b?.storeName);
      });
    });
    (pageMeta.realtimeConnections || []).forEach((c) => {
      (c.storeActionBindings || (c.storeActionBinding ? [c.storeActionBinding] : [])).forEach((b) => {
        addStoreName(b?.storeName);
      });
    });
    allActions.forEach((evt) => {
      evt.effectConfig?.variableMappings?.forEach((m) => {
        if (m.source === "store" && m.storeName) {
          addStoreName(m.storeName);
        }
      });
    });

    const pageStoreImports = Array.from(pageStoreCleanNames)
      .map((clean) => `import { use${clean}Store } from "@/lib/stores";`)
      .join("\n");

    const groupFolder = pageMeta.routeGroupPath || (pageMeta.routeGroup ? `(${pageMeta.routeGroup})` : "(public)");
    const baseComponentsDir = pageMeta.isRoot
      ? `app/${groupFolder}/_components`
      : `app/${groupFolder}/${pageMeta.slug}/_components`;

    const sectionsMeta: SectionMeta[] = [];
    const pageUnmountHandlers: PageUnmountHandlerCall[] = [];
    const pageLocalHooks: HookItem[] = Array.isArray(node.data?.localHooks)
      ? sortHooksByEmissionOrder(node.data.localHooks)
      : [];
    const pageProviderHookIds = allEdges
      .filter(
        (e) =>
          e.target === node.id &&
          e.type === "hook-reference" &&
          !(typeof e.targetHandle === "string" && e.targetHandle.startsWith(SECTION_HOOK_IN_HANDLE_PREFIX)),
      )
      .map((e) => (typeof e.data?.hookId === "string" ? e.data.hookId : ""))
      .filter(Boolean);
    const pageSetterTypes = collectHookSetterValueTypes(
      pageLocalHooks,
      [],
      [],
      pageProviderHookIds,
      compiledFrontend,
    );
    const hasUnifiedStudioTree = Boolean(
      node.data?.studioSchemaVersion === 2 && node.data?.studioRoot,
    );
    const unifiedSetterTypes = hasUnifiedStudioTree
      ? collectHookSetterValueTypes(
          normalizedSections.flatMap((s) => (Array.isArray(s.localHooks) ? s.localHooks : [])),
          normalizedSections.flatMap((s) => s.states || []),
          normalizedSections.flatMap((s) => s.stateObjects || []),
          normalizedSections.flatMap((s) => collectSectionProviderHookIds(s)),
          compiledFrontend,
          pageSetterTypes,
        )
      : pageSetterTypes;

    const compileLifecycleActionModule = (
      act: UIEventItem,
      eventType: string,
      evtName: string,
      baseHandlerName: string,
      outputDir: string,
      secFolderForImport: string,
      hookSetterTypes?: HookSetterValueTypeMap,
    ) => {
      const enrichedLifecycleSteps = enrichActionStepsWithTransformerSchemas(act.actionSteps, allNodes);
      const enrichedAct =
        enrichedLifecycleSteps !== act.actionSteps
          ? { ...act, actionSteps: enrichedLifecycleSteps }
          : act;
      const target = resolveActionExecutionTarget(enrichedAct, eventType);
      if (!target.hasExecutableStepsOrEndpoint) {
        return null;
      }

      const params = resolveEventParameters({
        url: target.url,
        method: target.method,
        requireAuth: target.requireAuth,
        customHeaders: Object.keys(nodeHeaders).length > 0 ? nodeHeaders : undefined,
        customQueryParams:
          Object.keys(nodeQueryParams).length > 0 ? nodeQueryParams : undefined,
        customRequestBody: nodeRequestBody,
        eventItem: enrichedAct,
        endpoint: target.link?.endpoint,
      });

      const endpointLink =
        (target.link?.serviceName || target.link?.targetNodeName) &&
        target.link?.endpoint
          ? {
              serviceName: target.link.serviceName || target.link.targetNodeName,
              endpoint: target.link.endpoint,
            }
          : undefined;
      const typeDefs = generateTypeDefinitions(
        baseHandlerName,
        params,
        endpointLink,
      );

      const handlerResult = generateLifecycleHandlerTemplate({
        componentName: baseHandlerName,
        eventName: evtName,
        eventType,
        url: target.url,
        upperMethod: params.upperMethod,
        requireAuth: target.requireAuth,
        keepalive: eventType === "unmount" ? enrichedAct.unmountConfig?.keepalive !== false : false,
        typeDefs,
        libraries: enrichedAct.libraries || [],
        storeActionBinding: enrichedAct.storeActionBinding,
        storeActionBindings: enrichedAct.storeActionBindings,
        serviceName: target.link?.serviceName || target.link?.targetNodeName,
        actionSteps: enrichedAct.actionSteps,
        targetRoute: target.targetRoute,
        pathParamBindings: enrichedAct.pathParamBindings,
        queryParamBindings: enrichedAct.queryParamBindings,
        hasEndpointLink: Boolean(target.link?.endpoint),
        endpoint: target.link?.endpoint,
        hookSetterTypes,
      });

      if (
        hasGlobalTransformerActionSteps(enrichedAct) ||
        handlerResult.code.includes("@workspace/transformers")
      ) {
        hasTransformers = true;
      }

      pageFiles.push({
        filename: `${outputDir}/${baseHandlerName}.ts`,
        language: "typescript",
        content: handlerResult.code,
      });

      return {
        secFolder: secFolderForImport,
        fileName: baseHandlerName,
        exportedHandlerName: `handle${baseHandlerName}`,
        needsRouter: handlerResult.needsRouter,
        needsParams: handlerResult.needsParams,
        needsSearchParams: handlerResult.needsSearchParams,
        hookCallbackKeys: handlerResult.hookCallbackKeys,
      };
    };

    const compileUnmountActionModule = (
      act: UIEventItem,
      evtName: string,
      baseHandlerName: string,
      outputDir: string,
      secFolderForImport: string,
      hookSetterTypes?: HookSetterValueTypeMap,
    ) =>
      compileLifecycleActionModule(
        act,
        "unmount",
        evtName,
        baseHandlerName,
        outputDir,
        secFolderForImport,
        hookSetterTypes,
      );

    // Compile page-level Unmount Functions configured directly on WebPageNode.data.unmountCleanup.actionSteps
    if (
      unmountCleanup &&
      unmountCleanup.enabled !== false &&
      Array.isArray(unmountCleanup.actionSteps) &&
      unmountCleanup.actionSteps.length > 0
    ) {
      const syntheticPageUnmount: UIEventItem = {
        id: `${node.id}-page-unmount-cleanup`,
        name: "pageUnmountCleanup",
        event: "unmount",
        actionSteps: unmountCleanup.actionSteps,
        unmountConfig: {
          scope: "page",
          keepalive: unmountCleanup.keepalive !== false,
        },
      };
      const compiledPageUnmount = compileUnmountActionModule(
        syntheticPageUnmount,
        "pageUnmountCleanup",
        "PageUnmountCleanupAction",
        baseComponentsDir,
        "",
        unifiedSetterTypes,
      );
      if (compiledPageUnmount) {
        pageUnmountHandlers.push(compiledPageUnmount);
      }
    }

    const unifiedActionMetas: EventComponentMeta[] = [];
    const unifiedUnmountHooks: SectionUnmountHook[] = [];
    const unifiedUnmountInlineStatements: string[] = [];
    const unifiedHookImports: string[] = [];
    const unifiedHookDeclLines: string[] = [];
    const unifiedHookHelperLines: string[] = [];
    const unifiedHookReactImports = new Set<string>();
    const unifiedHookReactDomImports = new Set<string>();
    const unifiedEmittedHookSymbols = new Set<string>();
    let unifiedHookRequiresClient = false;

    normalizedSections.forEach((sec, secIdx) => {
      const secName = sec.name || `Section ${secIdx + 1}`;
      const secFolder = labelToSlug(secName, secIdx);
      const baseComp = slugToComponentName(secFolder).replace(/Page$/, "");
      const secCompName = baseComp.endsWith("Section") ? baseComp : `${baseComp}Section`;
      const sectionImportFolder = hasUnifiedStudioTree ? "studio" : secFolder;
      const sectionDir = `${baseComponentsDir}/${sectionImportFolder}`;
      const secSetterTypes = hasUnifiedStudioTree
        ? unifiedSetterTypes
        : collectHookSetterValueTypes(
            Array.isArray(sec.localHooks) ? sec.localHooks : [],
            sec.states || [],
            sec.stateObjects || [],
            collectSectionProviderHookIds(sec),
            compiledFrontend,
            pageSetterTypes,
          );

      const secActionMetas: EventComponentMeta[] = [];
      const usedSectionHandlerFiles = new Set<string>();
      const sectionUnmountHooks: SectionUnmountHook[] = [];
      const sectionUnmountInlineStatements: string[] = [];

      const PAGE_LEVEL_LIFECYCLE_EVENTS = new Set([
        "onMount",
        "mount",
        "pageLoad",
        "unmount",
        "interval",
        "paramChange",
        "effect",
        "visibilityChange",
        "beforeUnload",
      ]);
      const nonPageLoadActions = (sec.actions || []).filter(
        (e) =>
          !PAGE_LEVEL_LIFECYCLE_EVENTS.has(e.event || "") &&
          !PAGE_LEVEL_LIFECYCLE_EVENTS.has(e.name || ""),
      );

      nonPageLoadActions.forEach((rawEvt, evtIdx) => {
        const enrichedSteps = enrichActionStepsWithTransformerSchemas(rawEvt.actionSteps, allNodes);
        const evt = enrichedSteps !== rawEvt.actionSteps ? { ...rawEvt, actionSteps: enrichedSteps } : rawEvt;
        const evtName = evt.name || `Action ${evtIdx + 1}`;
        const evtType = evt.event || "click";
        const compName = slugToComponentName(labelToSlug(evtName, evtIdx)).replace(/Page$/, "Action");
        usedSectionHandlerFiles.add(compName);

        const {
          url,
          method,
          targetRoute,
          targetPageLabel,
          requireAuth,
          link,
        } = resolveActionExecutionTarget(evt, evtType);

        // Detect storage node connected to this WebPage action via edges or bindings
        const STORAGE_NODE_TYPES = new Set([
          "storage_operation_ref",
          "storage_ref",
          "storage_bucket_ref",
          "bucket_ref",
          "StorageBucketRefNode",
          "StorageOperationRefNode",
          "storage",
        ]);

        const parseSizeMb = (val: unknown): number => {
          if (typeof val === "number" && !isNaN(val)) return val;
          if (typeof val === "string") {
            const num = parseFloat(val);
            if (!isNaN(num)) {
              if (val.toUpperCase().includes("KB")) return Math.max(1, Math.round(num / 1024));
              if (val.toUpperCase().includes("GB")) return Math.round(num * 1024);
              return Math.round(num);
            }
          }
          return 10;
        };

        const extractBucketConfig = (
          storageNode: BackendNode,
          preferredBucketId?: string,
        ): StorageUploadConfig => {
          const rawBuckets = (storageNode.data?.buckets as Array<{
            id?: string;
            name?: string;
            maxFileSizeMb?: number;
            maxFileSize?: string | number;
            acceptedMimeTypes?: string[] | string;
            allowedExtensions?: string;
          }> | undefined) || [];

          const matchedBucket =
            (preferredBucketId
              ? rawBuckets.find(
                  (b) => b.id === preferredBucketId || b.name === preferredBucketId,
                )
              : undefined) ||
            rawBuckets[0];

          const storageExtra = storageNode.data as
            | (typeof storageNode.data & {
                maxFileSizeMb?: number | string;
                maxFileSize?: number | string;
                uploadMaxFileSizeMb?: number | string;
                acceptedMimeTypes?: string | string[];
                uploadAcceptedMimeTypes?: string | string[];
              })
            | undefined;
          const rawSize =
            matchedBucket?.maxFileSizeMb ??
            matchedBucket?.maxFileSize ??
            storageExtra?.maxFileSizeMb ??
            storageExtra?.maxFileSize ??
            storageExtra?.uploadMaxFileSizeMb ??
            10;
          const maxSizeMb = parseSizeMb(rawSize);

          const rawMimes =
            matchedBucket?.acceptedMimeTypes ??
            matchedBucket?.allowedExtensions ??
            storageExtra?.acceptedMimeTypes ??
            storageExtra?.uploadAcceptedMimeTypes ??
            [];

          const acceptedMimeTypes = Array.isArray(rawMimes)
            ? rawMimes.join(",")
            : typeof rawMimes === "string" && rawMimes.trim()
            ? rawMimes
            : "image/jpeg,image/png,image/webp,image/gif";

          return {
            maxSizeMb,
            acceptedMimeTypes,
            showPreview:
              acceptedMimeTypes.includes("image/") ||
              acceptedMimeTypes.includes("png") ||
              acceptedMimeTypes.includes("jpg") ||
              acceptedMimeTypes.includes("webp"),
          };
        };

        let storageConfig: StorageUploadConfig | undefined = undefined;

        // 1. Direct edge connecting this action to a storage node
        const evtHandle = evt.id;
        const storageEdge = allEdges.find(
          (e) =>
            (e.source === node.id || e.target === node.id) &&
            (e.sourceHandle?.includes(evtHandle) || e.targetHandle?.includes(evtHandle)) &&
            allNodes.some(
              (n) =>
                STORAGE_NODE_TYPES.has(n.type as string) &&
                (n.id === e.source || n.id === e.target) &&
                n.id !== node.id,
            ),
        );
        if (storageEdge) {
          const storageNodeId =
            storageEdge.source !== node.id ? storageEdge.source : storageEdge.target;
          const storageNode = allNodes.find((n) => n.id === storageNodeId);
          if (storageNode) {
            const underlyingStorageId =
              storageNode.type === "storage"
                ? storageNode.id
                : storageNode.data?.storageNodeId;
            const underlyingNode =
              (underlyingStorageId
                ? allNodes.find((n) => n.id === underlyingStorageId)
                : undefined) || storageNode;
            const preferredBucket =
              storageNode.data?.bucketId || storageNode.data?.bucketName;
            storageConfig = extractBucketConfig(underlyingNode, preferredBucket);
          }
        }

        // 2. Action storageOperationBinding (e.g. from canvas connection)
        const storageBinding = evt?.storageOperationBinding;
        if (!storageConfig && storageBinding) {
          const sNodeId = storageBinding.storageNodeId || storageBinding.refNodeId;
          const sNode = allNodes.find((n) => n.id === sNodeId);
          if (sNode) {
            const underlyingStorageId =
              sNode.type === "storage" ? sNode.id : sNode.data?.storageNodeId;
            const underlyingNode =
              (underlyingStorageId
                ? allNodes.find((n) => n.id === underlyingStorageId)
                : undefined) || sNode;
            storageConfig = extractBucketConfig(underlyingNode, storageBinding.bucketId);
          }
        }

        // 3. Connected service endpoint has a storage step or edge to a storage node
        if (!storageConfig && link?.endpoint && link.targetNodeId) {
          const hasStorageStep = (link.endpoint.pipelineSteps || []).some(
            (s: { type?: string; functionRef?: { name?: string; importPath?: string } }) =>
              s.type === "storage_operation" ||
              s.type === "storage" ||
              s.functionRef?.importPath?.includes("/storage") ||
              s.functionRef?.name?.toLowerCase().includes("upload"),
          );
          if (hasStorageStep) {
            const serviceStorageEdge = allEdges.find(
              (e) =>
                (e.source === link.targetNodeId || e.target === link.targetNodeId) &&
                allNodes.some(
                  (n) =>
                    STORAGE_NODE_TYPES.has(n.type as string) &&
                    (n.id === e.source || n.id === e.target) &&
                    n.id !== link.targetNodeId,
                ),
            );
            if (serviceStorageEdge) {
              const sId =
                serviceStorageEdge.source === link.targetNodeId
                  ? serviceStorageEdge.target
                  : serviceStorageEdge.source;
              const sNode = allNodes.find((n) => n.id === sId);
              if (sNode) {
                const underlyingStorageId =
                  sNode.type === "storage" ? sNode.id : sNode.data?.storageNodeId;
                const underlyingNode =
                  (underlyingStorageId
                    ? allNodes.find((n) => n.id === underlyingStorageId)
                    : undefined) || sNode;
                const preferredBucket = sNode.data?.bucketId || sNode.data?.bucketName;
                storageConfig = extractBucketConfig(underlyingNode, preferredBucket);
              }
            }
          }
        }

        // 4. Fallback from event-level or endpoint-level upload flags
        if (!storageConfig) {
          const evtAny = evt as {
            eventType?: string;
            actionType?: string;
            storageNodeId?: string;
            uploadBucketId?: string;
            storageOperationBinding?: { bucketId?: string };
            uploadMaxFileSizeMb?: number;
            uploadAcceptedMimeTypes?: string;
          };
          const epAny = link?.endpoint as {
            connectedStorageNodeId?: string;
            uploadMaxFileSizeMb?: number;
            uploadAcceptedMimeTypes?: string;
          } | undefined;
          const isUploadEvent =
            evtType === "fileUpload" ||
            evt.event === "fileUpload" ||
            evtAny?.eventType === "fileUpload" ||
            evtAny?.actionType === "upload" ||
            Boolean(evtAny?.storageNodeId) ||
            Boolean(evtAny?.uploadBucketId) ||
            Boolean(evtAny?.storageOperationBinding);
          if (isUploadEvent || epAny?.connectedStorageNodeId) {
            const bucketId =
              evtAny?.uploadBucketId ||
              evtAny?.storageOperationBinding?.bucketId;
            const sNodeId =
              evtAny?.storageNodeId ||
              epAny?.connectedStorageNodeId;
            const sNode = sNodeId ? allNodes.find((n) => n.id === sNodeId) : undefined;
            if (sNode) {
              storageConfig = extractBucketConfig(sNode, bucketId);
            } else if (isUploadEvent) {
              storageConfig = {
                maxSizeMb:
                  node.data?.uploadMaxFileSizeMb ??
                  evtAny?.uploadMaxFileSizeMb ??
                  epAny?.uploadMaxFileSizeMb ??
                  10,
                acceptedMimeTypes:
                  (Array.isArray(node.data?.uploadAcceptedMimeTypes)
                    ? node.data?.uploadAcceptedMimeTypes.join(",")
                    : undefined) ??
                  evtAny?.uploadAcceptedMimeTypes ??
                  epAny?.uploadAcceptedMimeTypes ??
                  "image/jpeg,image/png,image/webp,image/gif",
                showPreview: true,
              };
            }
          }
        }

        const actionMeta: EventComponentMeta = {
          componentName: compName,
          eventName: evtName,
          eventType: evtType,
          url,
          method,
          targetRoute,
          targetPageLabel,
          requireAuth,
          customHeaders: Object.keys(nodeHeaders).length > 0 ? nodeHeaders : undefined,
          queryParams: Object.keys(nodeQueryParams).length > 0 ? nodeQueryParams : undefined,
          requestBody: nodeRequestBody,
          eventItem: evt,
          endpoint: link?.endpoint,
          serviceName: link?.serviceName || link?.targetNodeName,
        };
        secActionMetas.push(actionMeta);

        if (hasGlobalTransformerActionSteps(evt)) {
          hasTransformers = true;
        }

        // Resolve any additional sequential api_call steps beyond the primary endpoint
        const orderedApiSteps = (Array.isArray(evt.actionSteps) ? [...evt.actionSteps] : [])
          .filter((s) => s.type === "api_call" && (Boolean(s.serviceNodeId) || Boolean(s.endpointId)))
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        const primaryEndpointId = link?.endpoint?.id;
        let primaryStepSkipped = false;
        const secondaryApiCalls = orderedApiSteps
          .filter((step) => {
            if (!primaryStepSkipped) {
              if (!primaryEndpointId || step.endpointId === primaryEndpointId) {
                primaryStepSkipped = true;
                return false;
              }
            }
            return true;
          })
          .map((step) => {
            const secLink = resolveActionStepEndpointLink([step], allNodes, endpoints);
            const secUrl = secLink?.fullUrl || secLink?.path || "";
            if (!secUrl) return null;
            const secServiceName = secLink?.serviceName || secLink?.targetNodeName;
            let responseTypeName: string | undefined;
            if (secLink?.endpoint && secServiceName) {
              const routeFileName = deriveRouteFileName(secLink.endpoint, 0, secServiceName);
              const pascalServiceName = toPascalServiceName(secServiceName);
              responseTypeName = `${pascalServiceName}${toPascalCase(routeFileName)}Response`;
            }
            return {
              stepId: step.id,
              stepName: step.name,
              url: secUrl,
              method: secLink?.method || "GET",
              requireAuth: secLink?.requireAuth ?? requireAuth,
              serviceName: secServiceName,
              responseTypeName,
              step,
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null);

        // Action component file INSIDE section folder under _components
        const componentFilePath = `${sectionDir}/${compName}.tsx`;
        const actionComponentCode = generateEventComponent(
          evtName,
          evtType,
          url,
          method,
          compName,
          targetRoute,
          targetPageLabel,
          requireAuth,
          Object.keys(nodeHeaders).length > 0 ? nodeHeaders : undefined,
          Object.keys(nodeQueryParams).length > 0 ? nodeQueryParams : undefined,
          nodeRequestBody,
          evt,
          link?.endpoint,
          link?.serviceName || link?.targetNodeName,
          storageConfig,
          secondaryApiCalls.length > 0 ? secondaryApiCalls : undefined,
          secSetterTypes,
        );
        if (actionComponentCode.includes("@workspace/transformers")) {
          hasTransformers = true;
        }
        pageFiles.push({
          filename: componentFilePath,
          language: "typescript",
          content: actionComponentCode,
        });
      });

      const secUnmountActions = (sec.actions || []).filter(
        (e) => e.event === "unmount",
      );

      secUnmountActions.forEach((act, actIdx) => {
        const evtName = act.name || `Unmount Cleanup ${actIdx + 1}`;
        const isSectionScope = act.unmountConfig?.scope === "section";
        const target = resolveActionExecutionTarget(act, "unmount");

        if (!target.hasExecutableStepsOrEndpoint) {
          if (isSectionScope) {
            const bindings =
              act.storeActionBindings && act.storeActionBindings.length > 0
                ? act.storeActionBindings
                : act.storeActionBinding
                ? [act.storeActionBinding]
                : [];
            bindings.forEach((b) => {
              if (b?.storeName) {
                const clean = b.storeName.replace(/Store$/i, "");
                const hookName = `use${toStorePascalCase(clean)}Store`;
                const method = b.actionName || "reset";
                const stmt = `${hookName}.getState().${method}();`;
                if (!sectionUnmountInlineStatements.includes(stmt)) {
                  sectionUnmountInlineStatements.push(stmt);
                }
              }
            });
          }
          return;
        }

        let baseHandlerName = slugToComponentName(
          labelToSlug(evtName, actIdx),
        ).replace(/Page$/, "Action");
        while (usedSectionHandlerFiles.has(baseHandlerName)) {
          baseHandlerName = `${baseHandlerName}Unmount`;
        }
        usedSectionHandlerFiles.add(baseHandlerName);

        const compiledHandler = compileUnmountActionModule(
          act,
          evtName,
          baseHandlerName,
          sectionDir,
          sectionImportFolder,
          secSetterTypes,
        );
        if (!compiledHandler) return;

        if (isSectionScope) {
          sectionUnmountHooks.push({
            handlerName: compiledHandler.exportedHandlerName,
            importPath: `./${baseHandlerName}`,
            needsRouter: compiledHandler.needsRouter,
            needsParams: compiledHandler.needsParams,
            needsSearchParams: compiledHandler.needsSearchParams,
            hookCallbackKeys: compiledHandler.hookCallbackKeys,
          });
        } else {
          pageUnmountHandlers.push(compiledHandler);
        }
      });


      if (hasUnifiedStudioTree) {
        unifiedActionMetas.push(...secActionMetas);
        unifiedUnmountHooks.push(...sectionUnmountHooks);
        unifiedUnmountInlineStatements.push(...sectionUnmountInlineStatements);

        const secLocal: HookItem[] = Array.isArray(sec.localHooks)
          ? sortHooksByEmissionOrder(sec.localHooks)
          : [];
        const registerUnifiedShared = (hookId?: string) => {
          if (!hookId || !compiledFrontend) return;
          const providerMeta = compiledFrontend.providersByHookId.get(hookId);
          if (providerMeta) {
            if (!unifiedEmittedHookSymbols.has(providerMeta.hookSymbol)) {
              unifiedEmittedHookSymbols.add(providerMeta.hookSymbol);
              unifiedHookImports.push(
                `import { ${providerMeta.hookSymbol} } from "${providerMeta.importPath}";`,
              );
              if (providerMeta.exports.length > 0) {
                const fields = providerMeta.exports.map((e) => e.name).join(", ");
                unifiedHookDeclLines.push(`  const { ${fields} } = ${providerMeta.hookSymbol}();`);
              } else {
                const fallbackVar =
                  providerMeta.hookSymbol
                    .replace(/^use/, "")
                    .replace(/^[A-Z]/, (c) => c.toLowerCase()) || "contextValue";
                unifiedHookDeclLines.push(`  const ${fallbackVar} = ${providerMeta.hookSymbol}();`);
              }
            }
            unifiedHookRequiresClient = true;
            return;
          }
          const customMeta = compiledFrontend.customHooksByHookId.get(hookId);
          if (customMeta && !unifiedEmittedHookSymbols.has(customMeta.hookSymbol)) {
            unifiedEmittedHookSymbols.add(customMeta.hookSymbol);
            unifiedHookImports.push(
              `import { ${customMeta.hookSymbol} } from "${customMeta.importPath}";`,
            );
            const varName =
              `${customMeta.hookSymbol.replace(/^use/, "").replace(/^[A-Z]/, (c) => c.toLowerCase()) || "hook"}Result`;
            unifiedHookDeclLines.push(`  const ${varName} = ${customMeta.hookSymbol}();`);
            unifiedHookRequiresClient = true;
          }
        };
        (sec.hookRefs || []).forEach((ref) => registerUnifiedShared(ref.hookId));
        (sec.stateObjects || []).forEach((st) => registerUnifiedShared(st.hookId));
        (sec.actions || []).forEach((act) => {
          (act.actionSteps || []).forEach((step) => {
            if (step.type === "hook_call" && typeof step.hookId === "string") {
              registerUnifiedShared(step.hookId);
            }
          });
        });
        const unifiedCustomTypes = collectCustomHookTypeImports(secLocal);
        if (unifiedCustomTypes.length > 0) {
          unifiedHookImports.push(
            `import type { ${unifiedCustomTypes.join(", ")} } from "@workspace/types";`,
          );
        }
        secLocal.forEach((h) => {
          const decl = generateHookDeclarationLines(h, endpoints, { indent: "  " });
          decl.reactImports.forEach((i) => unifiedHookReactImports.add(i));
          decl.reactDomImports.forEach((i) => unifiedHookReactDomImports.add(i));
          unifiedHookHelperLines.push(...decl.helperLines);
          unifiedHookDeclLines.push(...decl.lines);
          if (isClientOnlyHook(h.hookType)) unifiedHookRequiresClient = true;
        });
        return;
      }

      // Resolve section.localHooks + any shared HookNode hooks referenced by stateObjects / hook_call steps
      const sectionLocalHooks: HookItem[] = Array.isArray(sec.localHooks)
        ? sortHooksByEmissionOrder(sec.localHooks)
        : [];
      const hookImportStatements: string[] = [];
      const hookDeclLines: string[] = [];
      const hookHelperLines: string[] = [];
      const hookReactImports = new Set<string>();
      const hookReactDomImports = new Set<string>();
      let hookRequiresClient = false;
      const emittedHookSymbols = new Set<string>();

      const registerSharedHookRef = (hookId?: string, localVarHint?: string) => {
        if (!hookId || !compiledFrontend) return;
        const providerMeta = compiledFrontend.providersByHookId.get(hookId);
        if (providerMeta) {
          if (!emittedHookSymbols.has(providerMeta.hookSymbol)) {
            emittedHookSymbols.add(providerMeta.hookSymbol);
            hookImportStatements.push(
              `import { ${providerMeta.hookSymbol} } from "${providerMeta.importPath}";`,
            );
            const fallbackVar =
              localVarHint ||
              providerMeta.hookSymbol
                .replace(/^use/, "")
                .replace(/^[A-Z]/, (c) => c.toLowerCase()) ||
              "contextValue";
            if (providerMeta.exports.length > 0 && !localVarHint) {
              const fields = providerMeta.exports.map((e) => e.name).join(", ");
              hookDeclLines.push(`  const { ${fields} } = ${providerMeta.hookSymbol}();`);
            } else {
              hookDeclLines.push(`  const ${fallbackVar} = ${providerMeta.hookSymbol}();`);
            }
          }
          hookRequiresClient = true;
          return;
        }
        const customMeta = compiledFrontend.customHooksByHookId.get(hookId);
        if (customMeta) {
          if (!emittedHookSymbols.has(customMeta.hookSymbol)) {
            emittedHookSymbols.add(customMeta.hookSymbol);
            hookImportStatements.push(
              `import { ${customMeta.hookSymbol} } from "${customMeta.importPath}";`,
            );
            const varName =
              localVarHint ||
              `${customMeta.hookSymbol.replace(/^use/, "").replace(/^[A-Z]/, (c) => c.toLowerCase()) || "hook"}Result`;
            hookDeclLines.push(`  const ${varName} = ${customMeta.hookSymbol}();`);
          }
          hookRequiresClient = true;
        }
      };

      (sec.hookRefs || []).forEach((ref) => {
        if (ref.hookId) registerSharedHookRef(ref.hookId);
      });
      (sec.stateObjects || []).forEach((st) => {
        if (st.hookId) registerSharedHookRef(st.hookId);
      });
      (sec.actions || []).forEach((act) => {
        (act.actionSteps || []).forEach((step) => {
          if (step.type === "hook_call" && typeof step.hookId === "string") {
            registerSharedHookRef(step.hookId);
          }
        });
      });

      const localHookLines: string[] = [];
      const localHookHelpers: string[] = [];
      const localHookReactImports = new Set<string>();
      const localHookReactDomImports = new Set<string>();
      const localHookReturnNames: string[] = [];

      const sectionCustomTypes = collectCustomHookTypeImports(sectionLocalHooks);
      if (sectionCustomTypes.length > 0) {
        hookImportStatements.push(
          `import type { ${sectionCustomTypes.join(", ")} } from "@workspace/types";`,
        );
      }
      sectionLocalHooks.forEach((h) => {
        const decl = generateHookDeclarationLines(h, endpoints, { indent: "  " });
        decl.reactImports.forEach((i) => localHookReactImports.add(i));
        decl.reactDomImports.forEach((i) => localHookReactDomImports.add(i));
        localHookHelpers.push(...decl.helperLines);
        localHookLines.push(...decl.lines);
        decl.exports.forEach((exp) => localHookReturnNames.push(exp.name));
        if (isClientOnlyHook(h.hookType)) hookRequiresClient = true;
      });

      let controllerHookMeta: { symbolName: string; importPath: string } | undefined;
      if (sec.separateUiAndCode && sectionLocalHooks.length > 0) {
        const ctrlSymbol = `use${secCompName}Controller`;
        const ctrlReactLine =
          localHookReactImports.size > 0
            ? `import { ${Array.from(localHookReactImports).join(", ")} } from "react";\n`
            : "";
        const ctrlDomLine =
          localHookReactDomImports.size > 0
            ? `import { ${Array.from(localHookReactDomImports).join(", ")} } from "react-dom";\n`
            : "";
        const ctrlHelpers =
          localHookHelpers.length > 0 ? `${localHookHelpers.join("\n\n")}\n\n` : "";
        const uniqueReturn = Array.from(new Set(localHookReturnNames));
        const returnStmt =
          uniqueReturn.length > 0 ? `  return { ${uniqueReturn.join(", ")} };` : "  return {};";
        pageFiles.push({
          filename: `${sectionDir}/${ctrlSymbol}.ts`,
          language: "typescript",
          content: `"use client";\n\n${ctrlReactLine}${ctrlDomLine}${ctrlHelpers}export function ${ctrlSymbol}() {\n${localHookLines.join("\n")}\n${returnStmt}\n}\n`,
        });
        controllerHookMeta = { symbolName: ctrlSymbol, importPath: `./${ctrlSymbol}` };
      } else {
        localHookReactImports.forEach((i) => hookReactImports.add(i));
        localHookReactDomImports.forEach((i) => hookReactDomImports.add(i));
        hookHelperLines.push(...localHookHelpers);
        hookDeclLines.push(...localHookLines);
      }

      // Section component file INSIDE section folder under _components
      const sectionFilePath = `${sectionDir}/${secCompName}.tsx`;
      pageFiles.push({
        filename: sectionFilePath,
        language: "typescript",
        content: generateSectionComponent(sec, secCompName, secActionMetas, {
          unmountHooks: sectionUnmountHooks,
          unmountInlineStatements: sectionUnmountInlineStatements,
          hookInjection: {
            importStatements: hookImportStatements,
            declarationLines: hookDeclLines,
            helperLines: hookHelperLines,
            reactImports: Array.from(hookReactImports),
            reactDomImports: Array.from(hookReactDomImports),
            requiresClient: hookRequiresClient,
            ...(controllerHookMeta ? { controllerHook: controllerHookMeta } : {}),
          },
        }),
      });

      // Section index file re-exporting the section component
      pageFiles.push({
        filename: `${sectionDir}/index.ts`,
        language: "typescript",
        content: `export * from "./${secCompName}";\nexport { default } from "./${secCompName}";\n`,
      });

      sectionsMeta.push({
        id: sec.id,
        name: secName,
        folderName: secFolder,
        componentName: secCompName,
        renderMode: sec.renderMode,
        loadStrategy: sec.loadStrategy || "eager",
        actions: secActionMetas,
        hasSidebar: (sec.componentBindings || []).some(
          (cb) => cb.componentType === "sidebar",
        ),
        hasChat: (sec.componentBindings || []).some(
          (cb) => cb.componentType === "chat",
        ),
        hasComponentBindings: (sec.componentBindings || []).length > 0,
        hasAuthActions: secActionMetas.some((a) =>
          (a.eventItem?.actionSteps || []).some((s) => s.type === "auth"),
        ),
      });
    });

    if (hasUnifiedStudioTree && node.data?.studioRoot) {
      const webAppCustomComponents =
        allNodes.find(
          (n) =>
            n.type === "webApp" &&
            Array.isArray(n.data?.customComponents) &&
            n.data.customComponents.length > 0,
        )?.data?.customComponents || [];
      const studioDir = `${baseComponentsDir}/studio`;
      const studioFiles = compileStudioTreeToFiles({
        rootFrame: node.data.studioRoot,
        outputDir: studioDir,
        compName: "StudioPageView",
        isLayout: false,
        sections: normalizedSections,
        eventComponents: unifiedActionMetas,
        sectionUnmountOptions: {
          unmountHooks: unifiedUnmountHooks,
          unmountInlineStatements: unifiedUnmountInlineStatements,
          ...(unifiedHookImports.length > 0 ||
          unifiedHookDeclLines.length > 0 ||
          unifiedHookHelperLines.length > 0
            ? {
                hookInjection: {
                  importStatements: unifiedHookImports,
                  declarationLines: unifiedHookDeclLines,
                  helperLines: unifiedHookHelperLines,
                  reactImports: Array.from(unifiedHookReactImports),
                  reactDomImports: Array.from(unifiedHookReactDomImports),
                  requiresClient: unifiedHookRequiresClient,
                },
              }
            : {}),
        },
        customComponents: webAppCustomComponents,
      });
      pageFiles.push(...studioFiles);
      pageFiles.push({
        filename: `${studioDir}/index.ts`,
        language: "typescript",
        content: `export * from "./StudioPageView";\nexport { default } from "./StudioPageView";\n`,
      });
      sectionsMeta.push({
        id: "studio-page-view",
        name: "StudioPageView",
        folderName: "studio",
        componentName: "StudioPageView",
        renderMode: "client",
        loadStrategy: "eager",
        actions: unifiedActionMetas,
        hasSidebar: false,
        hasChat: false,
        hasComponentBindings: true,
        hasAuthActions: unifiedActionMetas.some((a) =>
          (a.eventItem?.actionSteps || []).some((s) => s.type === "auth"),
        ),
      });
    }

    const isAuth = isAuthPage(pageMeta, effectiveAuthNode?.data);
    const hasCanvasMappedAuthUi = sectionsMeta.some(
      (s) => s.hasComponentBindings || s.hasAuthActions,
    );
    if (isAuth && !hasCanvasMappedAuthUi) {
      const baseName = pageMeta.componentName.replace(/Page$/, "");
      const formCompName = baseName.endsWith("Form") ? baseName : `${baseName}Form`;
      const formFilePath = pageMeta.isRoot
        ? `app/${groupFolder}/_components/${formCompName}.tsx`
        : `app/${groupFolder}/${pageMeta.slug}/_components/${formCompName}.tsx`;

      pageFiles.push({
        filename: formFilePath,
        language: "typescript",
        content: generateAuthFormComponent(pageMeta, effectiveAuthNode?.data, pagesInfo),
      });
    }

    const ssrMountEvent = pageLoadEvents.find((e) => e.mountConfig?.strategy === "ssr");
    const isSsrMount = Boolean(ssrMountEvent);

    const isBetterAuthConnected =
      Boolean(effectiveAuthNode) &&
      (effectiveAuthNode?.data?.framework || DEFAULT_AUTH_FRAMEWORK) === AUTH_FRAMEWORK_BETTER_AUTH;
    const isProtectedServerGuardedPage =
      isBetterAuthConnected &&
      !isAuthPage(pageMeta, effectiveAuthNode?.data) &&
      Boolean(pageMeta.accessType && pageMeta.accessType !== "public");

    const isNestedClientView = isSsrMount || isProtectedServerGuardedPage;
    const usedLifecycleHandlerFiles = new Set<string>(
      pageUnmountHandlers.map((h) => h.fileName),
    );
    const lifecycleHandlerImportStatements: string[] = [];
    let lifecycleNeedsRouter = pageLoadNeedsRouter;
    let lifecycleNeedsParams = pageLoadNeedsParams;
    let lifecycleNeedsSearchParams = pageLoadNeedsSearchParams;

    const resolveLifecycleMeta = (
      act: UIEventItem,
      eventType: string,
      idx: number,
    ): LifecycleActionMeta => {
      const link = resolveLinkedEndpoint(
        node.id,
        act.id,
        allNodes,
        allEdges,
        endpoints,
      );
      const actUrl = link?.path || link?.fullUrl || link?.endpoint?.name || act.url || "";
      const actMethod = link?.method || link?.endpoint?.type || act.method || "GET";
      const actName = act.name || act.event || "action";

      const hasActionSteps = (act.actionSteps || []).some((s) =>
        EXECUTABLE_ACTION_STEP_TYPES.has(s.type),
      );
      if (hasActionSteps) {
        let baseHandlerName = slugToComponentName(
          labelToSlug(actName, idx),
        ).replace(/Page$/, "Action");
        while (usedLifecycleHandlerFiles.has(baseHandlerName)) {
          baseHandlerName = `${baseHandlerName}Lifecycle`;
        }
        usedLifecycleHandlerFiles.add(baseHandlerName);

        const compiled = compileLifecycleActionModule(
          act,
          eventType,
          actName,
          baseHandlerName,
          baseComponentsDir,
          "",
          unifiedSetterTypes,
        );
        if (compiled) {
          const importPath = isNestedClientView
            ? `./${compiled.fileName}`
            : `./_components/${compiled.fileName}`;
          lifecycleHandlerImportStatements.push(
            `import { ${compiled.exportedHandlerName} } from "${importPath}";`,
          );
          if (compiled.needsRouter) lifecycleNeedsRouter = true;
          if (compiled.needsParams) lifecycleNeedsParams = true;
          if (compiled.needsSearchParams) lifecycleNeedsSearchParams = true;

          const ctxArgs: string[] = [];
          if (compiled.needsRouter) ctxArgs.push("router");
          if (compiled.needsParams) ctxArgs.push("routeParams");
          if (compiled.needsSearchParams) ctxArgs.push("routeSearchParams");
          if (compiled.hookCallbackKeys && compiled.hookCallbackKeys.length > 0) {
            ctxArgs.push(`hooks: { ${compiled.hookCallbackKeys.join(", ")} }`);
          }
          const argStr = ctxArgs.length > 0 ? `{ ${ctxArgs.join(", ")} }` : "";
          return {
            action: act,
            actName,
            actUrl,
            actMethod,
            handlerCall: `void ${compiled.exportedHandlerName}(${argStr});`,
          };
        }
      }

      return { action: act, actName, actUrl, actMethod };
    };

    const intervalActions = allActions.filter((a) => a.event === "interval");
    const paramChangeActions = allActions.filter((a) => a.event === "paramChange");
    const effectActions = allActions.filter((a) => a.event === "effect");
    const visibilityActions = allActions.filter((a) => a.event === "visibilityChange");
    const beforeUnloadActions = allActions.filter((a) => a.event === "beforeUnload");

    const lifecycleEffectsJsx = [
      generateIntervalEffects(intervalActions.map((a, i) => resolveLifecycleMeta(a, "interval", i))),
      generateParamChangeEffects(paramChangeActions.map((a, i) => resolveLifecycleMeta(a, "paramChange", i))),
      generateStateWatcherEffects(effectActions.map((a, i) => resolveLifecycleMeta(a, "effect", i))),
      generateVisibilityEffects(visibilityActions.map((a, i) => resolveLifecycleMeta(a, "visibilityChange", i))),
      generateBeforeUnloadEffects(beforeUnloadActions.map((a, i) => resolveLifecycleMeta(a, "beforeUnload", i))),
    ]
      .filter(Boolean)
      .join("\n");

    const hasParamWatcher = paramChangeActions.length > 0;
    const needsLifecycleUseRef = paramChangeActions.some(
      (a) => resolveEventTiming(a)?.mode === "throttle",
    );

    // Page-level localHooks + hook-reference edges targeting this page
    const pageHookImports: string[] = [];
    const pageHookReactImports: string[] = [];
    const pageHookReactDomImports: string[] = [];
    const pageHookHelperLines: string[] = [];
    const pageHookDeclLines: string[] = [];
    const emittedPageHookSymbols = new Set<string>();

    // Import shared custom/provider hooks connected directly to this page (exclude section-hook-in: handles)
    allEdges
      .filter(
        (e) =>
          e.target === node.id &&
          e.type === "hook-reference" &&
          !(typeof e.targetHandle === "string" && e.targetHandle.startsWith(SECTION_HOOK_IN_HANDLE_PREFIX)),
      )
      .forEach((edge) => {
        const hookId = typeof edge.data?.hookId === "string" ? edge.data.hookId : undefined;
        if (!hookId || !compiledFrontend) return;
        const providerMeta = compiledFrontend.providersByHookId.get(hookId);
        if (providerMeta && !emittedPageHookSymbols.has(providerMeta.hookSymbol)) {
          emittedPageHookSymbols.add(providerMeta.hookSymbol);
          pageHookImports.push(
            `import { ${providerMeta.hookSymbol} } from "${providerMeta.importPath}";`,
          );
          if (providerMeta.exports.length > 0) {
            const fields = providerMeta.exports.map((e) => e.name).join(", ");
            pageHookDeclLines.push(`  const { ${fields} } = ${providerMeta.hookSymbol}();`);
          } else {
            const varName =
              providerMeta.hookSymbol.replace(/^use/, "").replace(/^[A-Z]/, (c) => c.toLowerCase()) ||
              "contextValue";
            pageHookDeclLines.push(`  const ${varName} = ${providerMeta.hookSymbol}();`);
          }
          return;
        }
        const customMeta = compiledFrontend.customHooksByHookId.get(hookId);
        if (customMeta && !emittedPageHookSymbols.has(customMeta.hookSymbol)) {
          emittedPageHookSymbols.add(customMeta.hookSymbol);
          pageHookImports.push(
            `import { ${customMeta.hookSymbol} } from "${customMeta.importPath}";`,
          );
          const varName =
            `${customMeta.hookSymbol.replace(/^use/, "").replace(/^[A-Z]/, (c) => c.toLowerCase()) || "hook"}Result`;
          pageHookDeclLines.push(`  const ${varName} = ${customMeta.hookSymbol}();`);
        }
      });

    const pageCustomTypes = collectCustomHookTypeImports(pageLocalHooks);
    if (pageCustomTypes.length > 0) {
      pageHookImports.push(
        `import type { ${pageCustomTypes.join(", ")} } from "@workspace/types";`,
      );
    }
    pageLocalHooks.forEach((h) => {
      const decl = generateHookDeclarationLines(h, endpoints, { indent: "  " });
      pageHookReactImports.push(...decl.reactImports);
      pageHookReactDomImports.push(...decl.reactDomImports);
      pageHookHelperLines.push(...decl.helperLines);
      pageHookDeclLines.push(...decl.lines);
    });

    if (needsLifecycleUseRef && !pageHookReactImports.includes("useRef")) {
      pageHookReactImports.push("useRef");
    }

    const extraPageCodeOptions = {
      importStatements: [
        ...pageLoadImportStatements,
        ...lifecycleHandlerImportStatements,
        ...pageHookImports,
      ],
      reactImports: pageHookReactImports,
      reactDomImports: pageHookReactDomImports,
      helperLines: pageHookHelperLines,
      hookDeclarationLines: pageHookDeclLines,
      needsRouter: lifecycleNeedsRouter,
      needsParams: lifecycleNeedsParams,
      needsSearchParams: lifecycleNeedsSearchParams,
    };

    const authRedirects = effectiveAuthNode?.data?.redirects;
    const pageFailRedirect =
      pageMeta.redirectTo || authRedirects?.signInPageUrl || "/login";
    const pageRoleRedirect =
      pageMeta.redirectTo || authRedirects?.unauthorizedUrl || "/unauthorized";
    const pagePlanRedirect =
      pageMeta.redirectTo || authRedirects?.pricingUrl || "/pricing";

    const pageGuardBlock = isProtectedServerGuardedPage
      ? buildNextjsServerGuardBlock({
          allowedUserRoles: pageMeta.allowedRoles || [],
          allowedOrgRoles: pageMeta.allowedOrgRoles || [],
          requiredPlans: pageMeta.requiredPlans || [],
          failRedirect: pageFailRedirect,
          roleRedirect: pageRoleRedirect,
          planRedirect: pagePlanRedirect,
        })
      : "";

    let pageCode = "";
    if (isSsrMount) {
      const clientComponentName = `${pageMeta.componentName}Client`;
      const clientComponentFilePath = pageMeta.isRoot
        ? `app/${groupFolder}/_components/${clientComponentName}.tsx`
        : `app/${groupFolder}/${pageMeta.slug}/_components/${clientComponentName}.tsx`;

      const clientViewCode = generatePageCode(
        pageMeta,
        "",
        sectionsMeta,
        effectiveAuthNode?.data,
        pageLoadDataType,
        pageLoadDataTypeDecl,
        unmountCleanupsList.join("\n      "),
        pageStoreImports,
        lifecycleEffectsJsx,
        hasParamWatcher,
        true, // isSsr = true
        clientComponentName,
        pageLoadStorePopulationLines,
        pageUnmountHandlers,
        extraPageCodeOptions,
      );

      pageFiles.push({
        filename: clientComponentFilePath,
        language: "typescript",
        content: clientViewCode,
      });

      const link = resolveLinkedEndpoint(
        node.id,
        ssrMountEvent!.id,
        allNodes,
        allEdges,
        endpoints,
      );
      const hasConfiguredEndpoint = Boolean(link || ssrMountEvent?.url);

      const linkUrlInfo = link
        ? resolveBaseUrlInfo(link.fullUrl, link.serviceName || link.targetNodeName)
        : null;
      const fetchUrlExpr = link
        ? (linkUrlInfo?.hasBaseUrl ? linkUrlInfo.urlExpression : `"${link.fullUrl}"`)
        : (ssrMountEvent?.url ? `"${ssrMountEvent.url}"` : `""`);
      const cacheMode = ssrMountEvent!.mountConfig?.cacheMode || "no-store";
      const revalidateSeconds = ssrMountEvent!.mountConfig?.revalidateSeconds ?? 60;
      const fetchCachingOption =
        cacheMode === "revalidate"
          ? `next: { revalidate: ${revalidateSeconds} },`
          : `cache: "${cacheMode}",`;

      const serverJsonValueDecl =
        pageLoadDataType.includes("JSONValue") && hasConfiguredEndpoint
          ? generateJsonValueTypeDecl(true)
          : "";

      if (hasConfiguredEndpoint) {
        pageCode = `import React from "react";
import ${clientComponentName} from "./_components/${clientComponentName}";
${pageLoadDataTypeDecl ? `${pageLoadDataTypeDecl}\n` : ""}${serverJsonValueDecl}export default async function ${pageMeta.componentName}() {
${pageGuardBlock ? `${pageGuardBlock}\n\n` : ""}  let initialData: ${pageLoadDataType} = null;
  let initialError: string | null = null;

  try {
    ${linkUrlInfo?.hasBaseUrl ? `${linkUrlInfo.baseUrlDeclaration}\n    ` : ""}const res = await fetch(${fetchUrlExpr}, {
      method: "${link?.method || "GET"}",
      headers: {
        "Content-Type": "application/json",
      },
      ${fetchCachingOption}
    });
    if (!res.ok) {
      initialError = "HTTP " + res.status + ": " + (res.statusText || "Failed to load page data");
    } else {
      initialData = await res.json();
    }
  } catch (err) {
    initialError = err instanceof Error ? err.message : "Failed to load page data";
  }

  return (
    <${clientComponentName} initialData={initialData} initialError={initialError} />
  );
}
`;
      } else {
        pageCode = `import React from "react";
import ${clientComponentName} from "./_components/${clientComponentName}";

export default async function ${pageMeta.componentName}() {
${pageGuardBlock ? `${pageGuardBlock}\n\n` : ""}  return (
    <${clientComponentName} initialData={null} initialError={null} />
  );
}
`;
      }
    } else if (isProtectedServerGuardedPage) {
      // Split protected non-SSR pages into a Server Component guard wrapper + Client Component view
      // so Tier 2 auth/role checks run directly at the page boundary per Next.js 16 guidance.
      const clientComponentName = `${pageMeta.componentName}Client`;
      const clientComponentFilePath = pageMeta.isRoot
        ? `app/${groupFolder}/_components/${clientComponentName}.tsx`
        : `app/${groupFolder}/${pageMeta.slug}/_components/${clientComponentName}.tsx`;

      const clientViewCode = generatePageCode(
        pageMeta,
        pageLoadFetchStatements,
        sectionsMeta,
        effectiveAuthNode?.data,
        pageLoadDataType,
        pageLoadDataTypeDecl,
        unmountCleanupsList.join("\n      "),
        pageStoreImports,
        lifecycleEffectsJsx,
        hasParamWatcher,
        false,
        clientComponentName,
        "",
        pageUnmountHandlers,
        extraPageCodeOptions,
      );

      pageFiles.push({
        filename: clientComponentFilePath,
        language: "typescript",
        content: clientViewCode,
      });

      pageCode = `import React from "react";
import ${clientComponentName} from "./_components/${clientComponentName}";

/**
 * Next.js Protected Page (Server Component Boundary)
 * Tier 2 Validation: enforces session and role/orgRole/plan per navigation.
 */
export default async function ${pageMeta.componentName}() {
${pageGuardBlock}

  return (
    <${clientComponentName} />
  );
}
`;
    } else {
      pageCode = generatePageCode(
        pageMeta,
        pageLoadFetchStatements,
        sectionsMeta,
        effectiveAuthNode?.data,
        pageLoadDataType,
        pageLoadDataTypeDecl,
        unmountCleanupsList.join("\n      "),
        pageStoreImports,
        lifecycleEffectsJsx,
        hasParamWatcher,
        false,
        undefined,
        "",
        pageUnmountHandlers,
        extraPageCodeOptions,
      );
    }

    const targetFilePath = pageMeta.isRoot
      ? `app/${groupFolder}/page.tsx`
      : `app/${groupFolder}/${pageMeta.slug}/page.tsx`;

    // If the node has AI-edited page source code, use it directly.
    // This prevents compiler re-runs from overwriting UI edits made via
    // the page visual editor. The AI-edited content is stored in Convex
    // and syncs to all collaborators automatically.
    const finalPageContent = node.data?.pageSourceCode
      ? String(node.data.pageSourceCode)
      : pageCode;

    pageFiles.push({
      filename: targetFilePath,
      language: "typescript",
      content: finalPageContent,
    });

    if (pageMeta.slug === "not-found") {
      pageFiles.push({
        filename: "app/not-found.tsx",
        language: "typescript",
        content: `export { default } from "./${groupFolder}/${pageMeta.slug}/page";\n`,
      });

      pageFiles.push({
        filename: "app/[...not_found]/page.tsx",
        language: "typescript",
        content: `import { notFound } from "next/navigation";\n\nexport default function NotFoundCatchAll() {\n  notFound();\n}\n`,
      });
    }
  });

  // If an AuthNode is connected, ensure default sign-in and sign-up pages exist if not explicitly on canvas
  if (authNode) {
    const hasSignIn = pagesInfo.some((p) => isAuthLoginPage(p, authNode.data));
    const hasSignUp = pagesInfo.some((p) => isAuthRegisterPage(p, authNode.data));

    const redirects = authNode.data?.redirects || {};
    const rawSignInNode = redirects.signInPageNodeId
      ? pagesInfo.find((p) => p.nodeId === redirects.signInPageNodeId)
      : undefined;
    const rawSignUpNode = redirects.signUpPageNodeId
      ? pagesInfo.find((p) => p.nodeId === redirects.signUpPageNodeId)
      : undefined;

    const rawSignIn = (rawSignInNode ? rawSignInNode.routePath : (redirects.signInPageUrl || "/login")).replace(/^\/+/, "");
    const rawSignUp = (rawSignUpNode ? rawSignUpNode.routePath : (redirects.signUpPageUrl || "/register")).replace(/^\/+/, "");

    if (!hasSignIn) {
      const signInSlug = rawSignIn || "login";
      const signInCompName = slugToComponentName(signInSlug);
      const baseName = signInCompName.replace(/Page$/, "");
      const formCompName = baseName.endsWith("Form") ? baseName : `${baseName}Form`;
      const pageMeta: PageInfo = {
        nodeId: `synthetic-${signInSlug}`,
        label: `/${signInSlug}`,
        slug: signInSlug,
        routePath: `/${signInSlug}`,
        componentName: signInCompName,
        isRoot: false,
        isAuthPage: true,
      };

      pageFiles.push({
        filename: `app/(public)/${signInSlug}/_components/${formCompName}.tsx`,
        language: "typescript",
        content: generateAuthFormComponent(pageMeta, authNode.data, pagesInfo),
      });

      pageFiles.push({
        filename: `app/(public)/${signInSlug}/page.tsx`,
        language: "typescript",
        content: generatePageCode(pageMeta, "", [], authNode.data),
      });
    }

    if (!hasSignUp) {
      const signUpSlug = rawSignUp || "register";
      const signUpCompName = slugToComponentName(signUpSlug);
      const baseName = signUpCompName.replace(/Page$/, "");
      const formCompName = baseName.endsWith("Form") ? baseName : `${baseName}Form`;
      const pageMeta: PageInfo = {
        nodeId: `synthetic-${signUpSlug}`,
        label: `/${signUpSlug}`,
        slug: signUpSlug,
        routePath: `/${signUpSlug}`,
        componentName: signUpCompName,
        isRoot: false,
        isAuthPage: true,
      };

      pageFiles.push({
        filename: `app/(public)/${signUpSlug}/_components/${formCompName}.tsx`,
        language: "typescript",
        content: generateAuthFormComponent(pageMeta, authNode.data, pagesInfo),
      });

      pageFiles.push({
        filename: `app/(public)/${signUpSlug}/page.tsx`,
        language: "typescript",
        content: generatePageCode(pageMeta, "", [], authNode.data),
      });
    }
  }

  if (
    !hasTransformers &&
    allNodes.some(
      (n) =>
        ((n.type === "transformer" && n.data?.scope !== "local") || n.type === "transformer_ref") &&
        (webClientNodes.some((w) => w.id === n.data?.targetWebPageId) ||
          allEdges.some(
            (e) =>
              webClientNodes.some((w) => w.id === e.source || w.id === e.target) &&
              (e.source === n.id || e.target === n.id),
          )),
    )
  ) {
    hasTransformers = true;
  }

  if (parentFiles && hasTransformers) {
    ensureTransformerDependencies(parentFiles, true);
  }

  return { pageFiles, hasExplicitRoot, hasTransformers };
}
