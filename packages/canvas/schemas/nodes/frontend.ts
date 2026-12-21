import { z } from "zod";
import { baseNodeDataSchema } from "./base";
import { parameterSchema, parameterInputSchema } from "../shared";

export const reactHookTypeSchema = z.enum([
  // State Hooks
  "useState",
  "useReducer",
  "useActionState",
  "useOptimistic",
  // Context Hooks
  "useContext",
  // Ref Hooks
  "useRef",
  "useImperativeHandle",
  // Effect Hooks
  "useEffect",
  "useLayoutEffect",
  "useInsertionEffect",
  // Performance Hooks
  "useMemo",
  "useCallback",
  "useTransition",
  "useDeferredValue",
  // Other Hooks
  "useId",
  "useSyncExternalStore",
  "useDebugValue",
  // React DOM Hooks
  "useFormStatus",
  // React 19 API (not a Hook)
  "use",
  // Custom Hook
  "custom",
]);

export const hookReducerActionSchema = z.object({
  id: z.string(),
  name: z.string(),
  payloadType: z.string().optional(),
  description: z.string().optional(),
});

export const hookShareModeSchema = z.enum(["inline", "provider", "custom-hook"]);

export const hookImportItemSchema = z.object({
  id: z.string(),
  source: z.string(),
  specifiers: z.array(z.string()),
  isDefault: z.boolean().optional(),
});

export const hookPackageImportSchema = z.object({
  id: z.string(),
  packageName: z.string(),
  namedImports: z.array(z.string()).optional(),
  defaultImport: z.string().optional(),
  namespaceImport: z.string().optional(),
  isTypeOnly: z.boolean().optional(),
});

export const hookItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  hookType: reactHookTypeSchema.default("custom"),
  shareMode: hookShareModeSchema.optional(),
  description: z.string().optional(),
  valueType: z.string().optional(),
  setterName: z.string().optional(),
  initialValue: z.string().optional(),
  deps: z.array(z.string()).optional(),
  effectTrigger: z.enum(["mount", "deps", "render"]).optional(),
  providerName: z.string().optional(),
  actions: z.array(hookReducerActionSchema).optional(),
  inputParams: z.array(parameterSchema).optional(),
  returnSchema: z.array(parameterSchema).optional(),
  logicMode: z.enum(["natural_language", "code", "steps"]).optional(),
  prompt: z.string().optional(),
  code: z.string().optional(),
  actionSteps: z.array(z.any()).optional(),
  hasCleanup: z.boolean().optional(),
  cleanupMode: z.enum(["natural_language", "code", "steps"]).optional(),
  cleanupPrompt: z.string().optional(),
  cleanupCode: z.string().optional(),
  cleanupSteps: z.array(z.any()).optional(),
  imports: z.array(hookImportItemSchema).optional(),
  packageImports: z.array(hookPackageImportSchema).optional(),
  targetEndpointId: z.string().optional(),
  targetEventId: z.string().optional(),
});

export const hookItemInputSchema = hookItemSchema.extend({
  inputParams: z.array(parameterInputSchema).optional(),
  returnSchema: z.array(parameterInputSchema).optional(),
});

export type HookItemSchemaType = z.infer<typeof hookItemSchema>;

export const hookNodeDataSchema = baseNodeDataSchema
  .extend({
    description: z.string().optional(),
    scope: z.enum(["app", "zone"]).optional().default("zone"),
    targetWebAppId: z.string().optional(),
    zoneId: z.string().optional(),
    reactHooks: z.array(hookItemSchema).optional().default([]),
  })
  .passthrough();

export type HookNodeData = z.infer<typeof hookNodeDataSchema>;

export const hookNodeDataInputSchema = baseNodeDataSchema
  .extend({
    description: z.string().optional(),
    scope: z.enum(["app", "zone"]).optional().default("zone"),
    targetWebAppId: z.string().optional(),
    zoneId: z.string().optional(),
    reactHooks: z.array(hookItemInputSchema).optional(),
  })
  .passthrough();

export const globalStoreFieldSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  isArray: z.boolean().optional(),
  required: z.boolean().optional(),
  defaultValue: z.any().optional(),
  description: z.string().optional(),
  reducer: z.string().optional(),
  customReducerCode: z.string().optional(),
  actions: z.array(z.string()).optional(),
  customTypeId: z.string().optional(),
  customTypeGroupId: z.string().optional(),
  suggestedComponent: z.string().optional(),
  actionId: z.string().optional(),
  actionType: z.string().optional(),
});

export type GlobalStoreFieldSchemaType = z.infer<typeof globalStoreFieldSchema>;

export const globalStoreActionSchema = z.object({
  id: z.string(),
  name: z.string(),
  targetFieldId: z.string().optional(),
  targetFieldName: z.string().optional(),
  actionType: z.enum([
    "set",
    "append",
    "prepend",
    "pop",
    "remove",
    "toggle",
    "increment",
    "decrement",
    "update",
    "reset",
    "populate",
    "custom",
    "mutate",
  ]),
  code: z.string().optional(),
  parameters: z.array(parameterSchema).optional(),
  connectedEndpointId: z.string().optional(),
  responseMappingMode: z.enum(["replace", "merge", "custom"]).optional(),
  description: z.string().optional(),
  prompt: z.string().optional(),
  defaultManipulatorType: z.enum(["populate", "reset", "setter", "mutate", "append", "pop", "prepend"]).optional(),
});

export type GlobalStoreActionSchemaType = z.infer<typeof globalStoreActionSchema>;

export const stateStoreTestCaseSchema = z.object({
  id: z.string(),
  name: z.string(),
  manipulatorName: z.string(),
  payload: z.any().optional(),
  expectedField: z.string().optional(),
  expectedValue: z.any().optional(),
  status: z.enum(["passed", "failed", "idle"]).optional(),
  lastRunAt: z.string().optional(),
  error: z.string().optional(),
});

export type StateStoreTestCaseSchemaType = z.infer<typeof stateStoreTestCaseSchema>;

export const stateStoreNodeDataSchema = baseNodeDataSchema
  .extend({
    storeName: z.string().optional(),
    targetWebAppId: z.string().optional(),
    targetPageId: z.string().optional(),
    fields: z.array(globalStoreFieldSchema).optional(),
    actions: z.array(globalStoreActionSchema).optional(),
    testCases: z.array(stateStoreTestCaseSchema).optional(),
    description: z.string().optional(),
    disabledDefaultManipulators: z.array(z.string()).optional(),
    deletedDefaultManipulators: z.array(z.string()).optional(),
  })
  .passthrough();

export type StateStoreNodeData = z.infer<typeof stateStoreNodeDataSchema>;

export const browserStorageKeySchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.enum(["string", "number", "boolean", "object", "array"]).default("string"),
  defaultValue: z.union([z.string(), z.number(), z.boolean()]).optional(),
  description: z.string().optional(),
});

export type BrowserStorageKeySchemaType = z.infer<typeof browserStorageKeySchema>;

export const browserStorageNodeDataSchema = baseNodeDataSchema
  .extend({
    storageName: z.string().optional(),
    description: z.string().optional(),
    storageEngine: z.enum(["localStorage", "sessionStorage"]).default("localStorage").optional(),
    namespace: z.string().optional(),
    keys: z.array(browserStorageKeySchema).optional(),
    targetWebAppId: z.string().optional(),
    targetPageId: z.string().optional(),
    targetPageIds: z.array(z.string()).optional(),
  })
  .passthrough();

export type BrowserStorageNodeData = z.infer<typeof browserStorageNodeDataSchema>;

