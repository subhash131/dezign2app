import type { BackendEdge, BackendNode } from "@/types/canvas";
import type { CustomTypeItem, Endpoint, GlobalStoreDefinition } from "@workspace/canvas/types";
import type { NodeCodeSnippet } from "@/app/(canvas)/project/[projectId]/_components/shared/business-logic-block/hooks/useTypeScriptDiagnostics";
import type { ImportedTransformerItem } from "@/app/(canvas)/project/[projectId]/_components/shared/business-logic-block/types";
import { toVarName } from "@/app/(canvas)/project/[projectId]/_components/shared/business-logic-block/utils";
import { compileNextjsV16WebClient } from "@/lib/compiler/webClients/nextjs/v16";
import { generateServiceRouteTypes } from "@/lib/compiler/generators/typesGenerator/serviceRoutesGenerator";
import { generateZustandStores } from "@/lib/compiler/webClients/nextjs/v16/storeGenerators";

const BASE_REACT_AND_UI_AMBIENT_DTS = `declare const process: { env: Record<string, string | undefined> };

declare namespace React {
  export type ReactNode = string | number | boolean | null | undefined | { [key: string]: unknown };
  export interface SyntheticEvent {
    preventDefault(): void;
    stopPropagation(): void;
    currentTarget: EventTarget & HTMLElement;
    target: EventTarget;
    nativeEvent: Event & { stopImmediatePropagation?: () => void; isComposing?: boolean };
  }
  export interface FormEvent extends SyntheticEvent {}
  export interface MouseEvent extends SyntheticEvent { button: number; }
  export interface ChangeEvent<T = HTMLElement> extends SyntheticEvent {
    target: EventTarget & T;
    currentTarget: EventTarget & T;
  }
  export namespace JSX {
    export interface IntrinsicElements {
      [elemName: string]: Record<string, any>;
    }
  }
}

declare namespace JSX {
  export interface IntrinsicElements {
    [elemName: string]: Record<string, any>;
  }
}

declare module "react/jsx-runtime" {
  export const jsx: (...args: any[]) => any;
  export const jsxs: (...args: any[]) => any;
  export const Fragment: any;
}

declare module "react" {
  export type ReactNode = React.ReactNode;
  export type SyntheticEvent = React.SyntheticEvent;
  export type FormEvent = React.FormEvent;
  export type MouseEvent = React.MouseEvent;
  export type ChangeEvent<T = HTMLElement> = React.ChangeEvent<T>;
  export function useState<T>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void];
  export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
  export function useRef<T>(initial: T): { current: T };
  export default React;
}

declare module "next/navigation" {
  export function useRouter(): { push: (href: string) => void; replace: (href: string) => void };
  export function useParams(): Record<string, string | string[] | undefined>;
  export function useSearchParams(): URLSearchParams;
}

declare module "sonner" {
  export const toast: {
    success: (msg: string) => void;
    error: (msg: string) => void;
    info: (msg: string) => void;
    warning: (msg: string) => void;
  };
}

declare module "@workspace/ui/components/button" {
  export const Button: (props: {
    children?: React.ReactNode;
    onClick?: (e: React.MouseEvent) => void;
    [key: string]: any;
  }) => unknown;
}
declare module "@workspace/ui/components/card" {
  export const Card: (props: Record<string, any>) => unknown;
  export const CardHeader: (props: Record<string, any>) => unknown;
  export const CardTitle: (props: Record<string, any>) => unknown;
  export const CardContent: (props: Record<string, any>) => unknown;
  export const CardFooter: (props: Record<string, any>) => unknown;
}
declare module "@workspace/ui/components/input" {
  export const Input: (props: {
    onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
    [key: string]: any;
  }) => unknown;
}
declare module "@workspace/ui/components/label" {
  export const Label: (props: Record<string, any>) => unknown;
}
declare module "@workspace/ui/components/textarea" {
  export const Textarea: (props: {
    onChange?: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
    [key: string]: any;
  }) => unknown;
}

declare module "@/lib/api-client" {
  export function executeApiAction<T = Record<string, unknown>>(params: {
    eventName: string;
    eventType: string;
    url: string;
    method: string;
    requireAuth?: boolean;
    customHeaders?: Record<string, string>;
    queryParams?: Record<string, string>;
    requestBody?: Record<string, string | number | boolean | null | undefined>;
  }): Promise<{ data: T; status: number; error?: string }>;
}

declare module "@/lib/auth-client" {
  export const authClient: Record<string, any>;
}

declare module "@/lib/ws-emitters" {
  export const _wsAny: (...args: unknown[]) => Promise<void>;
}

declare module "@/lib/rtc-emitters" {
  export const _rtcAny: (...args: unknown[]) => Promise<void>;
}`;

function extractStoreAmbientDts(
  allNodes: readonly BackendNode[],
  customTypes: CustomTypeItem[],
): string {
  const storeNodes = allNodes.filter((n) => n.type === "state_store");
  if (storeNodes.length === 0) return "";

  const defs: GlobalStoreDefinition[] = storeNodes.map((n) => {
    const rawData = (n.data || {}) as Record<string, unknown>;
    return {
      id: n.id,
      name: String(n.data?.storeName || n.data?.label || "App"),
      description: n.data?.description,
      scope: n.data?.scope === "local" ? "local" : "global",
      storage: n.data?.storage,
      fields: Array.isArray(n.data?.fields) ? n.data.fields : [],
      actions: Array.isArray(n.data?.actions) ? n.data.actions : [],
      disabledManipulators: Array.isArray(rawData.disabledManipulators)
        ? (rawData.disabledManipulators as string[])
        : undefined,
      customTypes,
    };
  });

  const storeFiles = generateZustandStores(defs, { customTypes });
  const moduleBody: string[] = [];
  const importedTypeNames = new Set<string>();
  const declaredHooks: Array<{ hookName: string; ifaceName: string }> = [];

  for (const sf of storeFiles) {
    if (sf.filename === "lib/stores/index.ts") continue;
    const importMatch = sf.content.match(/import type \{([^}]+)\} from "@workspace\/types";/);
    if (importMatch?.[1]) {
      importMatch[1]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((name) => importedTypeNames.add(name));
    }

    const ifaceMatch = sf.content.match(/export interface ([A-Za-z0-9_$]+State) \{[\s\S]*?\n\}/);
    const hookMatch = sf.content.match(/export const (use[A-Za-z0-9_$]+)\s*=/);
    if (ifaceMatch && hookMatch?.[1]) {
      const ifaceName = ifaceMatch[1]!;
      const hookName = hookMatch[1];
      moduleBody.push(ifaceMatch[0]);
      moduleBody.push(
        `export const ${hookName}: {\n  <T = ${ifaceName}>(selector?: (state: ${ifaceName}) => T): T;\n  getState: () => ${ifaceName};\n};`,
      );
      declaredHooks.push({ hookName, ifaceName });
    }
  }

  const indexFile = storeFiles.find((sf) => sf.filename === "lib/stores/index.ts");
  if (indexFile) {
    const aliasRe = /export \{ ([A-Za-z0-9_$]+) as ([A-Za-z0-9_$]+) \} from "\.\/[^"]+";/g;
    let m: RegExpExecArray | null;
    while ((m = aliasRe.exec(indexFile.content)) !== null) {
      const orig = m[1];
      const alias = m[2];
      if (orig && alias && declaredHooks.some((h) => h.hookName === orig)) {
        moduleBody.push(`export const ${alias}: typeof ${orig};`);
      }
    }
  }

  if (moduleBody.length === 0) return "";
  const typeImportLine =
    importedTypeNames.size > 0
      ? `  import type { ${Array.from(importedTypeNames).sort().join(", ")} } from "@workspace/types";\n`
      : "";
  return `declare module "@/lib/stores" {\n${typeImportLine}${moduleBody
    .join("\n")
    .split("\n")
    .map((l) => `  ${l}`)
    .join("\n")}\n}`;
}

function extractServiceTypesAmbientDts(
  allNodes: readonly BackendNode[],
  endpoints: (Endpoint & { nodeId: string })[],
  allEdges: readonly BackendEdge[],
  customTypes: CustomTypeItem[],
): string {
  const { files, referencedEntities } = generateServiceRouteTypes(
    [...allNodes],
    endpoints,
    undefined,
    [...allEdges],
  );
  if (files.length === 0) return "";

  const existingCustomNames = new Set(customTypes.map((c) => c.name?.trim()).filter(Boolean));
  const entityStubs: string[] = [];
  referencedEntities.forEach((ent) => {
    if (!existingCustomNames.has(ent)) {
      entityStubs.push(`  export type ${ent} = Record<string, unknown>;`);
    }
  });

  const routeDecls: string[] = [];
  for (const f of files) {
    // Keep only TypeScript interface / type declarations (strip zod schemas & imports)
    const lines = f.content.split("\n");
    let i = 0;
    while (i < lines.length) {
      const line = lines[i]!;
      if (/^export\s+type\s+[A-Za-z0-9_$]+\s*=/.test(line)) {
        routeDecls.push(`  ${line}`);
        i++;
        continue;
      }
      if (/^export\s+interface\s+[A-Za-z0-9_$]+\s*\{/.test(line)) {
        const block: string[] = [`  ${line}`];
        i++;
        while (i < lines.length) {
          const inner = lines[i]!;
          block.push(`  ${inner}`);
          i++;
          if (inner.trim() === "}") break;
        }
        routeDecls.push(block.join("\n"));
        continue;
      }
      i++;
    }
  }

  const body = [...entityStubs, ...routeDecls];
  if (body.length === 0) return "";
  return `declare module "@workspace/types" {\n${body.join("\n")}\n}`;
}

function collectCustomTypesFromNodes(allNodes: readonly BackendNode[]): CustomTypeItem[] {
  const items: CustomTypeItem[] = [];
  for (const n of allNodes) {
    if (n.type !== "types") continue;
    if (Array.isArray(n.data?.types)) {
      for (const t of n.data.types as CustomTypeItem[]) {
        if (t?.name) items.push(t);
      }
    }
  }
  return items;
}

function collectTransformersFromNodes(allNodes: readonly BackendNode[]): ImportedTransformerItem[] {
  return allNodes
    .filter((n) => n.type === "transformer")
    .map((n) => ({
      id: n.id,
      name: toVarName(String(n.data?.functionName || n.data?.label || n.id)),
      isAsync: Boolean(n.data?.isAsync),
      inputSchema: Array.isArray(n.data?.inputSchema)
        ? (n.data.inputSchema as Array<{ name: string; type: string; required?: boolean }>)
        : undefined,
      returnSchema: Array.isArray(n.data?.returnSchema)
        ? (n.data.returnSchema as Array<{ name: string; type: string; required?: boolean }>)
        : undefined,
      importPath: "@workspace/transformers",
    }));
}

/**
 * Compiles a `webPage` node's generated `*Action.tsx` files and returns
 * self-contained Monaco TypeScript diagnostic snippets for `useNodeCodeDiagnostics`.
 */
export function buildWebPageActionTsSnippets(params: {
  pageNode: BackendNode;
  allNodes: readonly BackendNode[];
  allEdges: readonly BackendEdge[];
  endpoints: (Endpoint & { nodeId: string })[];
}): NodeCodeSnippet[] {
  const { pageNode, allNodes, allEdges, endpoints } = params;
  if (pageNode.type !== "webPage") return [];

  const sections = Array.isArray(pageNode.data?.sections) ? pageNode.data.sections : [];
  const pageEvents = Array.isArray(pageNode.data?.events) ? pageNode.data.events : [];
  const hasAnyActions =
    sections.some((s) => Array.isArray(s.actions) && s.actions.length > 0) ||
    pageEvents.length > 0;
  if (!hasAnyActions) return [];

  const compiled = compileNextjsV16WebClient(
    [pageNode],
    endpoints,
    [],
    [...allNodes],
    [...allEdges],
    "Diagnostics",
    [],
    "web",
  );

  const actionFiles = compiled.files.filter((f) =>
    /\/_components\/(?:[^/]+\/)?[^/]+Action\.tsx$/.test(f.filename) ||
    /^app\/.*Action\.tsx$/.test(f.filename),
  );
  if (actionFiles.length === 0) return [];

  const customTypes = collectCustomTypesFromNodes(allNodes);
  const importedTransformers = collectTransformersFromNodes(allNodes);
  const storeAmbient = extractStoreAmbientDts(allNodes, customTypes);
  const serviceTypesAmbient = extractServiceTypesAmbientDts(
    allNodes,
    endpoints,
    allEdges,
    customTypes,
  );
  const extraAmbientDts = [
    BASE_REACT_AND_UI_AMBIENT_DTS,
    storeAmbient,
    serviceTypesAmbient,
  ]
    .filter(Boolean)
    .join("\n\n");

  return actionFiles.map((file) => {
    const baseName = file.filename.split("/").pop()?.replace(/\.tsx$/, "") || "Action";
    return {
      key: `action-${baseName}`,
      fullFileContent: file.content,
      headerLineCount: 0,
      isTsx: true,
      availableCustomTypes: customTypes,
      importedTransformers,
      extraAmbientDts,
    };
  });
}
