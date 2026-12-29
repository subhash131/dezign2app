import { describe, it, expect } from "vitest";
import ts from "typescript";
import { BackendNode, BackendEdge } from "@/types/canvas";
import { compileMonorepo } from "../compileMonorepo";
import {
  compileFrontendNodes,
  generateContextProviderFile,
  generateHookDeclarationLines,
  generateHookFile,
} from "../compileFrontendHelpers";

describe("Frontend Hooks Compilation", () => {
  it("compiles app-scoped hooks to packages/ui/ and zone-scoped hooks to their owning apps", () => {
    const adminApp: BackendNode = {
      id: "webapp-admin",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Admin Portal",
        appSlug: "admin-portal",
      },
    };

    const storeApp: BackendNode = {
      id: "webapp-store",
      type: "webApp",
      position: { x: 500, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Storefront",
        appSlug: "storefront",
      },
    };

    const adminDashboard: BackendNode = {
      id: "page-admin-dash",
      type: "webPage",
      position: { x: 0, y: 200 },
      fractionalIndex: "a2",
      data: {
        label: "/dashboard",
        appSlug: "admin-portal",
        zoneId: "zone-private",
      },
    };

    const storeHome: BackendNode = {
      id: "page-store-home",
      type: "webPage",
      position: { x: 500, y: 200 },
      fractionalIndex: "a3",
      data: {
        label: "/",
        appSlug: "storefront",
        isRoot: true,
        zoneId: "zone-public",
        localHooks: [
          {
            id: "h-page-memo",
            name: "sortedItems",
            hookType: "useMemo",
            deps: ["items"],
            code: "return [...items];",
          },
        ],
        sections: [
          {
            id: "sec-hero",
            name: "HeroSection",
            renderMode: "server",
            actions: [],
            localHooks: [
              {
                id: "h-sec-ref",
                name: "heroInputRef",
                hookType: "useRef",
                valueType: "HTMLInputElement | null",
              },
            ],
          },
          {
            id: "sec-split",
            name: "SplitSection",
            renderMode: "client",
            separateUiAndCode: true,
            actions: [],
            localHooks: [
              {
                id: "h-split-memo",
                name: "derivedLabel",
                hookType: "useMemo",
                code: 'return "ready";',
              },
            ],
          },
        ],
      },
    };

    const sharedAppHooks: BackendNode = {
      id: "hooks-shared",
      type: "hook",
      position: { x: 200, y: -200 },
      fractionalIndex: "a4",
      data: {
        label: "App Hooks",
        scope: "app",
        reactHooks: [
          {
            id: "h-debounce",
            name: "useDebounce",
            hookType: "custom",
            inputParams: [{ id: "1", name: "value", type: "string", required: true }],
            returnSchema: [{ id: "2", name: "debouncedValue", type: "string", required: true }],
          },
        ],
      },
    };

    const adminZoneHooks: BackendNode = {
      id: "hooks-admin-zone",
      type: "hook",
      position: { x: -200, y: 200 },
      fractionalIndex: "a6",
      data: {
        label: "Admin Zone Hooks",
        scope: "zone",
        targetWebAppId: "webapp-admin",
        zoneId: "zone-private",
        reactHooks: [
          {
            id: "h-admin-stats",
            name: "useAdminStats",
            hookType: "useSyncExternalStore",
            valueType: "number",
            initialValue: "0",
          },
        ],
      },
    };

    const storeZoneHooks: BackendNode = {
      id: "hooks-store-zone",
      type: "hook",
      position: { x: 700, y: 200 },
      fractionalIndex: "a8",
      data: {
        label: "Store Zone Hooks",
        scope: "zone",
        targetWebAppId: "webapp-store",
        zoneId: "zone-public",
        reactHooks: [
          {
            id: "h-cart-sync",
            name: "useCartSync",
            hookType: "custom",
            code: "useEffect(() => {\n  return () => {};\n}, []);\nreturn { synced: true };",
            returnSchema: [{ id: "r1", name: "synced", type: "boolean", required: true }],
          },
          {
            id: "h-zone-theme",
            name: "useZoneTheme",
            hookType: "useContext",
            providerName: "ZoneThemeProvider",
            valueType: "string",
            initialValue: "light",
          },
        ],
      },
    };

    const allNodes = [
      adminApp,
      storeApp,
      adminDashboard,
      storeHome,
      sharedAppHooks,
      adminZoneHooks,
      storeZoneHooks,
    ];

    const edges: BackendEdge[] = [
      {
        id: "edge-admin-page",
        source: "webapp-admin",
        target: "page-admin-dash",
        type: "connection",
        fractionalIndex: "e0",
      },
      {
        id: "edge-store-page",
        source: "webapp-store",
        target: "page-store-home",
        type: "connection",
        fractionalIndex: "e1",
      },
      {
        id: "edge-debounce-store-home",
        source: "hooks-shared",
        target: "page-store-home",
        sourceHandle: "hook-out-h-debounce",
        targetHandle: "page-in",
        type: "hook-reference",
        fractionalIndex: "e2",
        data: {
          hookId: "h-debounce",
          hookName: "useDebounce",
          hookType: "custom",
          hookScope: "app",
        },
      },
    ];

    const result = compileMonorepo(
      allNodes,
      [],
      [],
      edges,
      [],
      "MultiAppFrontendMonorepo",
    );

    const fileMap = new Map(result.files.map((f) => [f.filename, f.content]));

    // 1. Cross-app custom hook emitted to packages/ui and imported by consuming page
    expect(fileMap.has("packages/ui/src/hooks/useDebounce.ts")).toBe(true);
    const debounceContent = fileMap.get("packages/ui/src/hooks/useDebounce.ts")!;
    expect(debounceContent).toContain("export function useDebounce");
    expect(debounceContent).toContain("DebounceArgs");

    const storeHomePage = fileMap.get("apps/storefront/app/(public)/page.tsx") || "";
    expect(storeHomePage).toContain('import { useDebounce } from "@workspace/ui/hooks/useDebounce";');
    expect(storeHomePage).toContain("useMemo");
    expect(storeHomePage).toContain("sortedItems");

    // 2. Zone useSyncExternalStore emits standalone custom hook (never a Context Provider)
    expect(fileMap.has("apps/admin-portal/hooks/useAdminStats.ts")).toBe(true);
    const adminHook = fileMap.get("apps/admin-portal/hooks/useAdminStats.ts")!;
    expect(adminHook).toContain("export function useAdminStats");
    expect(adminHook).toContain("useSyncExternalStore");
    expect(fileMap.has("apps/admin-portal/context/AdminStatsContext.tsx")).toBe(false);

    // 3. Zone custom hook with useEffect emits standalone custom hook module
    expect(fileMap.has("apps/storefront/hooks/useCartSync.ts")).toBe(true);
    expect(fileMap.get("apps/storefront/hooks/useCartSync.ts")!).toContain("useEffect");

    // 3b. Zone useContext emits a Context Provider + consumer hook (no self-recursion)
    const themeCtxFile = fileMap.get("apps/storefront/context/ZoneThemeContext.tsx");
    expect(themeCtxFile).toBeDefined();
    expect(themeCtxFile).toContain("export function ZoneThemeProvider");
    expect(themeCtxFile).toContain("export function useZoneTheme");
    expect(themeCtxFile).toContain("useState<string>");
    expect(themeCtxFile).toContain("createContext<ZoneThemeContextValue | undefined>");

    // 4. App isolation
    expect(fileMap.has("apps/storefront/hooks/useAdminStats.ts")).toBe(false);
    expect(fileMap.has("apps/admin-portal/hooks/useCartSync.ts")).toBe(false);

    // 5. Section localHooks inlined (forcing client boundary on that section)
    const heroEntry = [...fileMap.entries()].find(
      ([k]) => k.startsWith("apps/storefront/") && k.toLowerCase().includes("hero") && k.endsWith(".tsx"),
    );
    expect(heroEntry, `Available storefront files: ${[...fileMap.keys()].filter((k) => k.startsWith("apps/storefront/")).join(", ")}`).toBeDefined();
    const heroFile = heroEntry![1];
    expect(heroFile).toContain('"use client";');
    expect(heroFile).toContain("useRef");
    expect(heroFile).toContain("heroInputRef");

    // 6. separateUiAndCode section compiles localHooks into controller hook
    const ctrlEntry = [...fileMap.entries()].find(([k]) => k.endsWith("Controller.ts"));
    expect(ctrlEntry).toBeDefined();
    expect(ctrlEntry![1]).toContain("derivedLabel");
    expect(ctrlEntry![1]).toContain("useMemo");
  });

  it("throws on invalid hook types (including useState) inside app/zone HookNodes", () => {
    const badRefNode: BackendNode = {
      id: "hooks-bad-ref",
      type: "hook",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Bad App Hooks",
        scope: "app",
        reactHooks: [{ id: "h-ref", name: "myRef", hookType: "useRef" }],
      },
    };
    const badStateNode: BackendNode = {
      id: "hooks-bad-state",
      type: "hook",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Bad App State",
        scope: "zone",
        reactHooks: [{ id: "h-state", name: "count", hookType: "useState" }],
      },
    };
    expect(() => compileFrontendNodes([badRefNode])).toThrow(/not allowed at "app" scope/i);
    expect(() => compileFrontendNodes([badStateNode])).toThrow(/not allowed at "zone" scope/i);
  });

  it("avoids filename collisions for same-named hooks across zones", () => {
    const app: BackendNode = {
      id: "app-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "Main", appSlug: "main" },
    };
    const zoneA: BackendNode = {
      id: "hooks-a",
      type: "hook",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Zone A Hooks",
        scope: "zone",
        targetWebAppId: "app-1",
        zoneId: "zone-public",
        reactHooks: [{ id: "ha", name: "useFilter", hookType: "custom" }],
      },
    };
    const zoneB: BackendNode = {
      id: "hooks-b",
      type: "hook",
      position: { x: 0, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "Zone B Hooks",
        scope: "zone",
        targetWebAppId: "app-1",
        zoneId: "zone-private",
        reactHooks: [{ id: "hb", name: "useFilter", hookType: "custom" }],
      },
    };
    const compiled = compileFrontendNodes([app, zoneA, zoneB]);
    const files = (compiled.appLocalFiles.get("main") || []).map((f) => f.filename);
    expect(new Set(files).size).toBe(2);
  });

  it("prevents duplicate section imports and excludes malformed section-hook-in page edges", () => {
    const app: BackendNode = {
      id: "app-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "App", appSlug: "app" },
    };
    const sharedHooks: BackendNode = {
      id: "hooks-1",
      type: "hook",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Shared App Hooks",
        scope: "app",
        targetWebAppId: "app-1",
        reactHooks: [
          {
            id: "h-shared",
            name: "useCount",
            hookType: "custom",
            returnSchema: [{ id: "r1", name: "count", type: "number", required: true }],
          },
        ],
      },
    };
    const page: BackendNode = {
      id: "page-1",
      type: "webPage",
      position: { x: 0, y: 100 },
      fractionalIndex: "a2",
      data: {
        label: "/",
        appSlug: "app",
        isRoot: true,
        zoneId: "zone-public",
        sections: [
          {
            id: "sec-1",
            name: "CounterSection",
            renderMode: "client",
            separateUiAndCode: true,
            actions: [],
            hookRefs: [{ hookNodeId: "hooks-1", hookId: "h-shared", hookName: "count", hookScope: "app" }],
            stateObjects: [{ id: "st-1", name: "count", type: "number", hookId: "h-shared" }],
            localHooks: [
              { id: "lh-1", name: "localNum", hookType: "useState", valueType: "number", initialValue: "1" },
              { id: "lh-2", name: "syncEffect", hookType: "useEffect", code: "return () => {};" },
            ],
          },
        ],
      },
    };
    const edges: BackendEdge[] = [
      { id: "e-conn", source: "app-1", target: "page-1", type: "connection", fractionalIndex: "e0" },
      {
        id: "e-sec",
        source: "hooks-1",
        target: "page-1",
        sourceHandle: "hook-out-h-shared",
        targetHandle: "section-hook-in:sec-1:bad:extra",
        type: "hook-reference",
        fractionalIndex: "e1",
        data: { hookId: "h-shared" },
      },
    ];

    const result = compileMonorepo([app, sharedHooks, page], [], [], edges, [], "DedupeTest");
    const fileMap = new Map(result.files.map((f) => [f.filename, f.content]));

    const pageCode = fileMap.get("apps/app/app/(public)/page.tsx") || "";
    expect(pageCode).not.toContain("useCount");

    const secEntry = [...fileMap.entries()].find(
      ([k]) => k.toLowerCase().includes("counter") && k.endsWith(".tsx"),
    );
    expect(
      secEntry,
      `Available app files: ${[...fileMap.keys()].filter((k) => k.startsWith("apps/app/")).join(", ")}`,
    ).toBeDefined();
    const importMatches = secEntry![1].match(/import \{ useCount \}/g) || [];
    expect(importMatches).toHaveLength(1);
    expect(secEntry![1]).toContain("const countResult = useCount();");

    const ctrlEntry = [...fileMap.entries()].find(([k]) => k.endsWith("Controller.ts"));
    expect(ctrlEntry).toBeDefined();
    expect(ctrlEntry![1]).toContain("return { localNum, setLocalNum };");
    expect(ctrlEntry![1]).not.toContain("syncEffect");
  });

  it("emits type-safe TypeScript for providers and hook files (real tsc diagnostics)", () => {
    const samples: Array<{ filename: string; content: string }> = [
      (() => {
        const res = generateContextProviderFile(
          { id: "p1", name: "count", hookType: "useState", valueType: "number", initialValue: "0" },
          "app",
        );
        return { filename: res.file.filename, content: res.file.content };
      })(),
      (() => {
        const res = generateContextProviderFile(
          {
            id: "p2",
            name: "cart",
            hookType: "useReducer",
            valueType: "number",
            initialValue: "0",
            actions: [{ id: "a1", name: "INC" }],
          },
          "app",
        );
        return { filename: res.file.filename, content: res.file.content };
      })(),
      (() => {
        const res = generateContextProviderFile(
          { id: "p3", name: "untypedReducer", hookType: "useReducer" },
          "app",
        );
        return { filename: res.file.filename, content: res.file.content };
      })(),
      generateHookFile({ id: "h1", name: "useCount", hookType: "useState", valueType: "number", initialValue: "0" }),
      generateHookFile({ id: "h2", name: "useCart", hookType: "useReducer", valueType: "number", initialValue: "0", actions: [{ id: "a1", name: "INC" }] }),
      generateHookFile({ id: "h3", name: "useStatus", hookType: "useFormStatus" }),
      generateHookFile({ id: "h4", name: "useExternal", hookType: "useSyncExternalStore", valueType: "number", initialValue: "0" }),
      generateHookFile({ id: "h5", name: "useTrans", hookType: "useTransition" }),
      generateHookFile({ id: "h6", name: "useOpt", hookType: "useOptimistic", valueType: "string", initialValue: '""' }),
      generateHookFile({ id: "h7", name: "useAct", hookType: "useActionState", valueType: "string", initialValue: '""' }),
      generateHookFile({ id: "h8", name: "useEff", hookType: "useEffect", code: "return () => {};" }),
      generateHookFile({
        id: "h9",
        name: "useCustomTyped",
        hookType: "custom",
        code: "const [open, setOpen] = useState(false);\nreturn { open, setOpen };",
        returnSchema: [
          { id: "r1", name: "open", type: "boolean", required: true },
          { id: "r2", name: "setOpen", type: "(v: boolean) => void", required: true },
        ],
      }),
    ];

    const reactStub = `
      declare module "react" {
        export type ReactNode = string | number | boolean | null | undefined;
        export type SetStateAction<S> = S | ((prevState: S) => S);
        export type Dispatch<A> = (value: A) => void;
        export type TransitionStartFunction = (callback: () => void) => void;
        export interface Context<T> { Provider: (props: { value: T; children?: ReactNode }) => ReactNode; }
        export function createContext<T>(defaultValue: T): Context<T>;
        export function useContext<T>(context: Context<T>): T;
        export function useState<S>(initialState: S | (() => S)): [S, Dispatch<SetStateAction<S>>];
        export function useReducer<S, A>(reducer: (prev: S, action: A) => S, initialState: S): [S, Dispatch<A>];
        export function useMemo<T>(factory: () => T, deps: readonly unknown[]): T;
        export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
        export function useTransition(): [boolean, TransitionStartFunction];
        export function useOptimistic<State, Action = State>(passthrough: State, reducer: (state: State, action: Action) => State): [State, (action: Action) => void];
        export function useActionState<State, Payload>(action: (state: State, payload: Payload) => State | Promise<State>, initialState: State): [State, (payload: Payload) => void, boolean];
        export function useSyncExternalStore<Snapshot>(subscribe: (onStoreChange: () => void) => () => void, getSnapshot: () => Snapshot, getServerSnapshot?: () => Snapshot): Snapshot;
        const React: {
          ReactNode: ReactNode;
          SetStateAction: SetStateAction<unknown>;
          Dispatch: Dispatch<unknown>;
          TransitionStartFunction: TransitionStartFunction;
        };
        export default React;
        export namespace React {
          export type ReactNode = string | number | boolean | null | undefined;
          export type SetStateAction<S> = S | ((prevState: S) => S);
          export type Dispatch<A> = (value: A) => void;
          export type TransitionStartFunction = (callback: () => void) => void;
        }
      }
      declare module "react-dom" {
        export function useFormStatus(): { pending: boolean; data: FormData | null; method: string | null; action: string | null };
      }
    `;

    const fileContents = new Map<string, string>();
    fileContents.set("/virtual/stubs.d.ts", reactStub);
    samples.forEach((s, idx) => {
      fileContents.set(`/virtual/sample_${idx}_${s.filename.replace(/\//g, "_")}`, s.content);
    });

    const compilerOptions: ts.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
    };

    const defaultHost = ts.createCompilerHost(compilerOptions);
    const host: ts.CompilerHost = {
      ...defaultHost,
      fileExists: (f) => fileContents.has(f) || defaultHost.fileExists(f),
      readFile: (f) => fileContents.get(f) ?? defaultHost.readFile(f),
      getSourceFile: (f, langVersion) => {
        const text = fileContents.get(f);
        if (text !== undefined) return ts.createSourceFile(f, text, langVersion);
        return defaultHost.getSourceFile(f, langVersion);
      },
    };

    const program = ts.createProgram(Array.from(fileContents.keys()), compilerOptions, host);
    const diagnostics = ts
      .getPreEmitDiagnostics(program)
      .filter((d) => !d.file || d.file.fileName.startsWith("/virtual/sample_"))
      .filter((d) => d.code !== 2875 && d.code !== 2307); // ignore missing react/jsx-runtime in virtual host
    const formatted = diagnostics.map(
      (d) => `${d.file?.fileName ?? ""}: TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`,
    );
    expect(formatted).toEqual([]);
  });

  it("does not emit bogus Zustand store imports or duplicate useState for section-local hook bindings", () => {
    const app: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "Web", appSlug: "web" },
    };

    const page: BackendNode = {
      id: "page-c",
      type: "webPage",
      position: { x: 0, y: 200 },
      fractionalIndex: "a1",
      data: {
        label: "/c",
        appSlug: "web",
        zoneId: "zone-public",
        sections: [
          {
            id: "sec-main",
            name: "Main Section",
            renderMode: "client",
            actions: [],
            localHooks: [
              {
                id: "lh-reducer",
                name: "state2",
                hookType: "useReducer",
                valueType: "string",
                initialValue: '""',
              },
            ],
            stateObjects: [
              {
                id: "st-hook",
                name: "state2",
                type: "string",
                sourceType: "hook",
                hookNodeId: "local:section:sec-main",
                hookId: "lh-reducer",
                hookName: "Main Section",
                hookScope: "section",
                hookType: "useReducer",
              },
            ],
            componentBindings: [
              {
                id: "comp-input",
                name: "SearchInput",
                componentType: "input",
                valueStateName: "state2",
                valueStoreName: "Main Section Hooks",
                valueSourceType: "local",
                propMappings: {
                  valueBinding: "state2",
                  valueStoreName: "Main Section Hooks",
                  valueStoreId: "local:section:sec-main",
                },
              },
            ],
          },
        ],
      },
    };

    const result = compileMonorepo([app, page], [], [], [], [], "TestProject");
    const mainSectionFile = result.files.find((f) =>
      f.filename.endsWith("/_components/main-section/MainSection.tsx"),
    );
    expect(mainSectionFile).toBeDefined();
    const content = mainSectionFile!.content;
    expect(content).not.toContain("Main Section HooksStore");
    expect(content).not.toContain("useMain Section");
    expect(content).not.toMatch(/const \[state2,\s*setState2\] = useState/);

    const sf = ts.createSourceFile(
      mainSectionFile!.filename,
      content,
      ts.ScriptTarget.ES2022,
      true,
      ts.ScriptKind.TSX,
    );
    const rawParseDiagnostics = Reflect.get(sf, "parseDiagnostics");
    const parseDiagnostics = Array.isArray(rawParseDiagnostics)
      ? rawParseDiagnostics
      : [];
    expect(parseDiagnostics).toEqual([]);
  });

  it("wires hooks: { setDemo } at section call sites for hook_call action steps", () => {
    const app: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "Web", appSlug: "web" },
    };

    const page: BackendNode = {
      id: "page-c",
      type: "webPage",
      position: { x: 0, y: 200 },
      fractionalIndex: "a1",
      data: {
        label: "/c",
        appSlug: "web",
        zoneId: "zone-public",
        sections: [
          {
            id: "sec-main",
            name: "Main Section",
            renderMode: "client",
            localHooks: [
              {
                id: "lh-demo",
                name: "demo",
                hookType: "useState",
                valueType: "string",
                initialValue: '""',
              },
            ],
            actions: [
              {
                id: "act-click",
                name: "handleDemoClick",
                event: "click",
                actionSteps: [
                  {
                    id: "step-1",
                    order: 1,
                    type: "hook_call",
                    hookNodeId: "local:section:sec-main",
                    hookId: "lh-demo",
                    hookName: "demo",
                    hookType: "useState",
                    hookCallMode: "setter",
                    hookSetterName: "setDemo",
                    hookValueSource: { kind: "literal", value: "clicked" },
                  },
                ],
              },
            ],
            componentBindings: [
              {
                id: "comp-btn",
                name: "ClickBtn",
                label: "Click Me",
                componentType: "button",
                actionId: "act-click",
                actionName: "handleDemoClick",
                triggerEvent: "click",
              },
            ],
          },
        ],
      },
    };

    const result = compileMonorepo([app, page], [], [], [], [], "TestProject");
    const mainSectionFile = result.files.find((f) =>
      f.filename.endsWith("/_components/main-section/MainSection.tsx"),
    );
    expect(mainSectionFile).toBeDefined();
    expect(mainSectionFile!.content).toContain("hooks: { setDemo }");

    const actionFile = result.files.find(
      (f) =>
        !f.filename.endsWith("MainSection.tsx") &&
        f.content.includes('ctx.hooks?.setDemo?.("clicked");'),
    );
    expect(actionFile).toBeDefined();
    expect(actionFile!.content).toContain("hooks?: {");
    expect(actionFile!.content).toMatch(/setDemo\?:\s*\(value:\s*string\)\s*=>\s*void;/);
    expect(actionFile!.content).not.toMatch(/:\s*any\b/);
  });

  it("compiles useEffect effectTrigger, actionSteps, and cleanup", () => {
    const mountEffect = generateHookDeclarationLines(
      {
        id: "eff-mount",
        name: "fetchOnMount",
        hookType: "useEffect",
        effectTrigger: "mount",
        logicMode: "steps",
        actionSteps: [
          {
            id: "s1",
            order: 1,
            type: "api_call",
            endpointId: "ep-1",
            outputVariable: "itemsRes",
          },
          {
            id: "s2",
            order: 2,
            type: "hook_call",
            hookName: "setItems",
          },
        ],
        hasCleanup: true,
        cleanupMode: "code",
        cleanupCode: "console.log('cleaned up');",
      },
      [{ id: "ep-1", nodeId: "svc-1", name: "/api/items", type: "GET" }],
    );
    const mountCode = mountEffect.lines.join("\n");
    expect(mountCode).toContain("useEffect(() => {");
    expect(mountCode).toContain("let isMounted = true;");
    expect(mountCode).toContain('fetch("/api/items"');
    expect(mountCode).toContain("setItems();");
    expect(mountCode).toContain("return () => {");
    expect(mountCode).toContain("isMounted = false;");
    expect(mountCode).toContain("console.log('cleaned up');");
    expect(mountCode).toContain("}, []);");

    const renderEffect = generateHookDeclarationLines({
      id: "eff-render",
      name: "trackRender",
      hookType: "useEffect",
      effectTrigger: "render",
      code: "console.log('rendered');",
    });
    expect(renderEffect.lines.join("\n")).toContain("console.log('rendered');\n  });");

    const customHookWithEffect = generateHookFile({
      id: "hk-imp",
      name: "useDebouncedSync",
      hookType: "custom",
      shareMode: "custom-hook",
      code: "useEffect(() => { const id = setTimeout(() => {}, 200); return () => clearTimeout(id); }, []);\nreturn { ready: true };",
      returnSchema: [{ id: "r1", name: "ready", type: "boolean", required: true }],
    });
    expect(customHookWithEffect.content).toContain('import { useEffect } from "react";');

    const customHookWithSteps = generateHookFile({
      id: "hk-steps",
      name: "useCounterSync",
      hookType: "custom",
      shareMode: "custom-hook",
      logicMode: "steps",
      returnSchema: [{ id: "r1", name: "count", type: "number", required: true }],
      actionSteps: [
        {
          id: "s1",
          order: 0,
          type: "define_hook",
          defineHookType: "useState",
          defineHookVarName: "count",
          defineHookSetterName: "setCount",
          defineHookValueType: "number",
          defineHookInitialValue: "0",
        },
        {
          id: "s2",
          order: 1,
          type: "define_hook",
          defineHookType: "useEffect",
          defineHookVarName: "syncEffect",
          defineHookDeps: ["count"],
          defineHookCode: "console.log(count);",
        },
      ],
    });
    expect(customHookWithSteps.content).toContain("useState");
    expect(customHookWithSteps.content).toContain("useEffect");
    expect(customHookWithSteps.content).toContain("const [count, setCount] = useState<number>(0);");
    expect(customHookWithSteps.content).toContain("return { count };");
  });

  it("sanitizes use-prefixed useState variable names in generateHookDeclarationLines", () => {
    const decl = generateHookDeclarationLines({
      id: "hk-email",
      name: "useEmail",
      hookType: "useState",
      valueType: "string",
      setterName: "setUseEmail",
    });
    expect(decl.symbolName).toBe("email");
    expect(decl.lines.join("\n")).toContain('const [email, setEmail] = useState<string>("");');

    const unquoted = generateHookDeclarationLines({
      id: "hk-demo-mail",
      name: "email",
      hookType: "useState",
      valueType: "string",
      initialValue: "demo mail",
    });
    expect(unquoted.lines.join("\n")).toContain('const [email, setEmail] = useState<string>("demo mail");');
  });
});
