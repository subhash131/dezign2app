import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
  type StudioFrameNode,
} from "@workspace/canvas";
import type { BackendNode } from "@/types/canvas";
import { compileMonorepo } from "../compileMonorepo";

describe("Next.js v16 Studio-tree parent event delegation", () => {
  it("compiles frame eventBindings, child dataset attributes, and DOM eventTarget forwarding with zero tsc errors", () => {
    const app: BackendNode = {
      id: "webapp-calc",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "CalcApp", appSlug: "calc-app" },
    };

    const storeNode: BackendNode = {
      id: "store-app",
      type: "state_store",
      position: { x: -200, y: 0 },
      fractionalIndex: "a0a",
      data: {
        label: "useAppStore",
        storeName: "useAppStore",
        fields: [{ id: "fld-display", name: "display", type: "string", defaultValue: "0" }],
      },
    };

    const transformerNode: BackendNode = {
      id: "tr-calc",
      type: "transformer",
      position: { x: -200, y: 200 },
      fractionalIndex: "a0b",
      data: {
        label: "applyCalculatorButton",
        functionName: "applyCalculatorButton",
        inputSchema: [
          { id: "p-disp", name: "currentDisplay", type: "string", required: true },
          { id: "p-btn", name: "button", type: "string", required: true },
        ],
        returnSchema: [
          { id: "r-next", name: "nextDisplay", type: "string", required: true },
        ],
        code: 'return { nextDisplay: `${currentDisplay}${button}` };',
      },
    };

    const btn7 = buildDefaultStudioNode({
      id: "btn-7",
      name: "Button 7",
      componentType: "button",
    });
    if (btn7.nodeType === "component") {
      btn7.label = "7";
      btn7.dataset = { value: "7" };
    }

    const btnEq = buildDefaultStudioNode({
      id: "btn-eq",
      name: "Button =",
      componentType: "button",
    });
    if (btnEq.nodeType === "component") {
      btnEq.label = "=";
      btnEq.dataset = { value: "=" };
    }

    const keypadFrame: StudioFrameNode = {
      id: "keypad-frame",
      nodeType: "frame",
      name: "Keypad",
      label: "Keypad",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      frameLayout: { display: "grid", gridColumns: 2, gap: 8 },
      eventBindings: {
        click: {
          event: "click",
          targetKind: "action",
          actionId: "act-calc-click",
          actionName: "handleCalculatorButtonClick",
        },
      },
      children: [btn7, btnEq],
    };

    let root = buildDefaultPageStudioRoot("/", false);
    root = insertStudioNode(root, root.id, keypadFrame, 0);

    const pageNode: BackendNode = {
      id: "page-home",
      type: "webPage",
      position: { x: 0, y: 200 },
      fractionalIndex: "a1",
      data: {
        label: "/",
        route: "/",
        isRoot: true,
        appSlug: "calc-app",
        zoneId: "public",
        studioEnabled: true,
        studioSchemaVersion: 2,
        studioRoot: root,
        sections: [
          {
            id: "sec-main",
            name: "Main",
            renderMode: "client",
            stateObjects: [
              {
                id: "st-display",
                name: "display",
                type: "string",
                defaultValue: "0",
                storeId: "store-app",
                storeNodeId: "store-app",
                storeName: "useAppStore",
                storeFieldId: "fld-display",
              },
            ],
            actions: [
              {
                id: "act-calc-click",
                name: "handleCalculatorButtonClick",
                event: "click",
                actionSteps: [
                  {
                    id: "step-apply",
                    order: 1,
                    type: "transform",
                    transformerNodeId: "tr-calc",
                    transformerName: "applyCalculatorButton",
                    outputVariable: "calcResult",
                    transformBindings: [
                      {
                        argName: "currentDisplay",
                        source: {
                          kind: "state_var",
                          sourceType: "store",
                          stateKey: "display",
                          storeName: "useAppStore",
                        },
                      },
                      {
                        argName: "button",
                        source: {
                          kind: "event_target",
                          targetRef: "target",
                          propPath: "dataset.value",
                        },
                      },
                    ],
                  },
                  {
                    id: "step-set",
                    order: 2,
                    type: "state_mutation",
                    stateTargetKind: "store",
                    stateStoreNodeId: "store-app",
                    stateKey: "display",
                    stateUpdateType: "set",
                    stateActionName: "set",
                    stateValueSource: {
                      kind: "prev_response",
                      stepId: "step-apply",
                      fieldPath: "nextDisplay",
                    },
                  },
                ],
              },
            ],
            componentBindings: [],
          },
        ],
      },
    };

    const result = compileMonorepo(
      [app, storeNode, transformerNode, pageNode],
      [],
      [],
      [],
      [],
      "CalcDelegationProject",
    );

    const studioFiles = result.files.filter(
      (f) =>
        f.filename.includes("/_components/studio/") &&
        (f.filename.endsWith(".ts") || f.filename.endsWith(".tsx")),
    );
    const uiFile = studioFiles.find((f) => f.filename.endsWith("/StudioPageView.tsx"));
    const ctrlFile = studioFiles.find((f) => f.filename.endsWith("/useStudioPageViewController.ts"));
    const actionFile = studioFiles.find((f) =>
      f.filename.toLowerCase().endsWith("action.tsx"),
    );

    expect(uiFile).toBeDefined();
    expect(ctrlFile).toBeDefined();
    expect(actionFile).toBeDefined();

    // Parent frame receives delegated onClick; buttons carry data-value without per-button onClick
    expect(uiFile!.content).toContain("onClick={(e) => void ctrl.actions.on_keypad_frame_click_event(e)}");
    expect(uiFile!.content).toContain('data-value="7"');
    expect(uiFile!.content).toContain('data-value="="');
    expect(uiFile!.content).not.toContain("ctrl.actions.on_btn_7");
    expect(uiFile!.content).not.toContain("ctrl.actions.on_btn_eq");

    // Controller captures eventTarget via closest('[data-value]') and forwards it to handle*
    expect(ctrlFile!.content).toContain("SyntheticEvent");
    expect(ctrlFile!.content).toContain("on_keypad_frame_click_event: async (e: SyntheticEvent");
    expect(ctrlFile!.content).toContain('e.target.closest("[data-value]")?.getAttribute("data-value")');
    expect(ctrlFile!.content).toMatch(
      /handleHandle[Cc]alculator[Bb]utton[Cc]lickAction\(\{ onTrigger, eventTarget,/,
    );

    // No any, unknown, or `as` casts in generated studio files
    for (const sf of studioFiles) {
      expect(sf.content).not.toMatch(/:\s*any\b|<any>|as\s+[A-Za-z0-9_]+/);
      expect(sf.content).not.toMatch(/\bunknown\b/);
    }

    // Full TypeScript check on generated studio files
    const stubs = `
      declare module "@workspace/ui/components/button" {
        import type { MouseEvent, ReactNode } from "react";
        export function Button(props: { variant?: string; size?: string; onClick?: (e: MouseEvent) => void; disabled?: boolean; className?: string; children?: ReactNode; "data-value"?: string }): ReactNode;
      }
      declare module "@workspace/transformers" {
        export function applyCalculatorButton(input: { currentDisplay: string; button: string }): { nextDisplay: string };
      }
      declare module "@/lib/stores" {
        interface AppStoreState { display: string; setDisplay: (v: string) => void; }
        export const useUseAppStore: {
          <T>(selector: (s: AppStoreState) => T): T;
          getState: () => AppStoreState;
        };
      }
      declare module "*.module.css" {
        const classes: Record<string, string>;
        export default classes;
      }
    `;

    const webRoot = path.resolve(__dirname, "../../..");
    const virtualRoot = path.join(webRoot, "__virtual_delegation_test__");
    const normalize = (p: string) => p.replace(/\\/g, "/");
    const fileMap = new Map<string, string>();
    fileMap.set(normalize(path.join(virtualRoot, "stubs.d.ts")), stubs);
    for (const sf of studioFiles) {
      fileMap.set(normalize(path.join(virtualRoot, sf.filename)), sf.content);
    }

    const options: ts.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      typeRoots: [path.join(webRoot, "node_modules/@types")],
    };

    const defaultHost = ts.createCompilerHost(options);
    const resolutionHost: ts.ModuleResolutionHost = {
      fileExists: (f) => fileMap.has(normalize(f)) || defaultHost.fileExists(f),
      readFile: (f) => fileMap.get(normalize(f)) ?? defaultHost.readFile(f),
      directoryExists: (d) =>
        normalize(d).startsWith(normalize(virtualRoot)) ||
        (defaultHost.directoryExists ? defaultHost.directoryExists(d) : true),
      realpath: (p) => (defaultHost.realpath ? defaultHost.realpath(p) : p),
    };
    const host: ts.CompilerHost = {
      ...defaultHost,
      fileExists: resolutionHost.fileExists,
      readFile: resolutionHost.readFile,
      directoryExists: resolutionHost.directoryExists,
      realpath: resolutionHost.realpath,
      getSourceFile: (f, langVersion) => {
        const txt = fileMap.get(normalize(f));
        if (txt !== undefined) return ts.createSourceFile(f, txt, langVersion);
        return defaultHost.getSourceFile(f, langVersion);
      },
      resolveModuleNameLiterals: (lits, containingFile) =>
        lits.map((lit) =>
          ts.resolveModuleName(lit.text, normalize(containingFile), options, resolutionHost),
        ),
    };

    const program = ts.createProgram(Array.from(fileMap.keys()), options, host);
    const diagnostics = ts
      .getPreEmitDiagnostics(program)
      .filter((d) => !d.file || normalize(d.file.fileName).startsWith(normalize(virtualRoot)));
    const formatted = diagnostics.map(
      (d) =>
        `${d.file?.fileName ?? ""}:${d.start ?? 0} TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`,
    );
    expect(formatted).toEqual([]);
  }, 30_000);

  it("emits onKeyDown and onDoubleClick from Studio eventBindings with keyFilter guards", () => {
    const app: BackendNode = {
      id: "webapp-chat",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "ChatApp", appSlug: "chat-app" },
    };

    const inputNode = buildDefaultStudioNode({
      id: "chat-prompt-input",
      name: "Chat Input",
      componentType: "input",
    });
    if (inputNode.nodeType === "component") {
      inputNode.valueStateName = "chatInput";
      inputNode.eventBindings = {
        submit: {
          event: "submit",
          targetKind: "action",
          actionId: "act-submit",
          actionName: "handleChatSubmit",
        },
        dblclick: {
          event: "dblclick",
          targetKind: "action",
          actionId: "act-dbl",
          actionName: "handleInputDoubleClick",
        },
      };
    }

    const keyInputNode = buildDefaultStudioNode({
      id: "shortcut-input",
      name: "Shortcut Input",
      componentType: "input",
    });
    if (keyInputNode.nodeType === "component") {
      keyInputNode.eventBindings = {
        keydown: {
          event: "keydown",
          targetKind: "action",
          actionId: "act-key",
          actionName: "handleEnterKeyDown",
        },
      };
    }

    let root = buildDefaultPageStudioRoot("/", false);
    root = insertStudioNode(root, root.id, inputNode, 0);
    root = insertStudioNode(root, root.id, keyInputNode, 1);

    const pageNode: BackendNode = {
      id: "page-home",
      type: "webPage",
      position: { x: 0, y: 200 },
      fractionalIndex: "a1",
      data: {
        label: "/",
        route: "/",
        isRoot: true,
        appSlug: "chat-app",
        zoneId: "public",
        studioEnabled: true,
        studioSchemaVersion: 2,
        studioRoot: root,
        sections: [
          {
            id: "sec-main",
            name: "Main",
            renderMode: "client",
            localHooks: [
              {
                id: "hook-chat",
                name: "chatInput",
                hookType: "useState",
                setterName: "setChatInput",
                valueType: "string",
                initialValue: '""',
              },
            ],
            actions: [
              {
                id: "act-submit",
                name: "handleChatSubmit",
                event: "submit",
                actionSteps: [
                  {
                    id: "step-clear",
                    order: 1,
                    type: "hook_call",
                    hookNodeId: "local:section:sec-main",
                    hookId: "hook-chat",
                    hookName: "chatInput",
                    hookSetterName: "setChatInput",
                    hookCallMode: "setter",
                    hookValueSource: { kind: "literal", value: "" },
                  },
                ],
              },
              {
                id: "act-dbl",
                name: "handleInputDoubleClick",
                event: "dblclick",
                actionSteps: [],
              },
              {
                id: "act-key",
                name: "handleEnterKeyDown",
                event: "keydown",
                eventHandlerConfig: {
                  keyFilter: ["Enter"],
                  ignoreComposing: true,
                  preventDefault: true,
                },
                actionSteps: [],
              },
            ],
            componentBindings: [],
          },
        ],
      },
    };

    const result = compileMonorepo(
      [app, pageNode],
      [],
      [],
      [],
      [],
      "StudioEventsProject",
    );

    const uiFile = result.files.find((f) => f.filename.endsWith("/StudioPageView.tsx"));
    const ctrlFile = result.files.find((f) =>
      f.filename.endsWith("/useStudioPageViewController.ts"),
    );

    expect(uiFile?.content).toContain('if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent?.isComposing)');
    expect(uiFile?.content).toContain("ctrl.actions.on_chat_prompt_input_submit()");
    expect(uiFile?.content).toContain("onDoubleClick={() => void ctrl.actions.on_chat_prompt_input_dblclick()}");
    expect(uiFile?.content).toContain("onKeyDown={(e) => void ctrl.actions.on_shortcut_input_keydown_event(e)}");
    expect(ctrlFile?.content).toContain('if ("key" in e && !["Enter"].includes(String(e.key))) return;');
  });
});
