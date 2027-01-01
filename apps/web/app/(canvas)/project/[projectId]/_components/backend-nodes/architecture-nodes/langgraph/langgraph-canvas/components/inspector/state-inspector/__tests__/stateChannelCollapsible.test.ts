import { describe, it, expect } from "vitest";
import {
  HumanMessage,
  SystemMessage,
  AIMessage,
} from "@langchain/core/messages";
import { getBuiltInReducerCode } from "../components/ChannelReducerConfig";
import { executeReducer } from "../utils/reducerSimulationEngine";
import {
  BUILT_IN_REDUCERS,
  REDUCER_CODE_PRESETS,
  getSuggestedReducerCodeForChannelType,
  generateSchemaAwareReducerCode,
  isReducerCodeCompatibleWithType,
  resolveChannelReducerInfo,
  collectLangGraphAvailableTypes,
} from "../constants";
import type { CustomTypeItem } from "@workspace/canvas";

describe("State Channel Reducer Configuration", () => {
  describe("getBuiltInReducerCode", () => {
    it("returns direct assignment for replace", () => {
      expect(getBuiltInReducerCode("replace")).toBe("(prev, next) => next");
    });

    it("returns chat deduplication and append for add_messages", () => {
      const code = getBuiltInReducerCode("add_messages");
      expect(code).toContain("Array.isArray(prev)");
      expect(code).toContain("Array.isArray(next)");
    });

    it("returns array concat for append and concat_array", () => {
      const appendCode = getBuiltInReducerCode("append");
      const concatCode = getBuiltInReducerCode("concat_array");
      expect(appendCode).toContain("[...(Array.isArray(prev)");
      expect(concatCode).toBe(appendCode);
    });

    it("returns shallow dict merge for merge_object", () => {
      expect(getBuiltInReducerCode("merge_object")).toBe(
        "(prev, next) => ({ ...(prev || {}), ...(next || {}) })",
      );
    });

    it("defaults to replace for unknown reducer name", () => {
      expect(getBuiltInReducerCode("custom_unknown")).toBe("(prev, next) => next");
    });
  });

  describe("getSuggestedReducerCodeForChannelType", () => {
    it("suggests action-aware reducer for number channels with replace, increment, decrement, reset", () => {
      const code = getSuggestedReducerCodeForChannelType("number");
      expect(code).toBe(REDUCER_CODE_PRESETS.number);
      expect(code).toContain('"action" in next');
      expect(code).toContain('action === "replace"');
      expect(code).toContain('action === "increment"');
      expect(code).toContain('action === "decrement"');
      expect(code).toContain('action === "reset"');
    });

    it("supports action-based counter reducer preset (increment, decrement, reset, replace)", () => {
      const code = REDUCER_CODE_PRESETS.counterActions;
      expect(code).toContain('action === "replace"');
      expect(code).toContain("increment");
      expect(code).toContain("decrement");
      expect(code).toContain("reset");
    });

    it("suggests append with replace action for array and messages channels", () => {
      const arrayCode = getSuggestedReducerCodeForChannelType("array");
      expect(arrayCode).toBe(REDUCER_CODE_PRESETS.array);
      expect(arrayCode).toContain('action === "replace"');
      expect(arrayCode).toContain("next.action");

      const chatCode = getSuggestedReducerCodeForChannelType("messages");
      expect(chatCode).toBe(REDUCER_CODE_PRESETS.chat);
      expect(chatCode).toContain('action === "replace"');
    });

    it("suggests object merge with replace action for object and json channels", () => {
      const objCode = getSuggestedReducerCodeForChannelType("object");
      expect(objCode).toBe(REDUCER_CODE_PRESETS.object);
      expect(objCode).toContain('action === "replace"');
      expect(getSuggestedReducerCodeForChannelType("json")).toBe(
        REDUCER_CODE_PRESETS.object,
      );
    });

    it("suggests string concat with replace action for string channels", () => {
      const strCode = getSuggestedReducerCodeForChannelType("string");
      expect(strCode).toBe(REDUCER_CODE_PRESETS.string);
      expect(strCode).toContain('action === "replace"');
      expect(strCode).toContain('action === "prepend"');

      // Test evaluation of the string reducer
      const fn = new Function("return " + strCode)();
      // Default: concats incoming text directly (with optional separator)
      expect(fn("", "first line")).toBe("first line");
      expect(fn("first", " second")).toBe("first second");
      expect(fn("first", { value: "second", separator: " " })).toBe("first second");
      expect(fn("first", { payload: { value: "second", separator: " " } })).toBe("first second");
      // Prepend
      expect(fn("world", { action: "prepend", value: "hello " })).toBe("hello world");
      expect(fn("world", { action: "prepend", payload: { value: "hello " } })).toBe("hello world");
      // Replace
      expect(fn("old", { action: "replace", value: "new" })).toBe("new");
      expect(fn("old", { action: "replace", payload: { value: "new" } })).toBe("new");
      // Reset / clear
      expect(fn("old", { action: "clear" })).toBe("");
      expect(fn("old", { action: "reset" })).toBe("");
    });

    it("evaluates number, array, object, and boolean templates with next.payload shape", () => {
      const numFn = new Function("return " + REDUCER_CODE_PRESETS.number)();
      expect(numFn(10, { action: "increment", payload: { amount: 3 } })).toBe(13);
      expect(numFn(10, { action: "replace", payload: { value: 99 } })).toBe(99);
      expect(numFn(10, { action: "reset" })).toBe(0);

      const arrFn = new Function("return " + REDUCER_CODE_PRESETS.array)();
      expect(arrFn(["a"], { action: "append", payload: { value: "b" } })).toEqual(["a", "b"]);
      expect(arrFn(["a", "b"], { action: "remove", payload: { index: 0 } })).toEqual(["b"]);
      expect(arrFn(["a"], { action: "replace", payload: { value: ["x"] } })).toEqual(["x"]);

      const objFn = new Function("return " + REDUCER_CODE_PRESETS.object)();
      expect(objFn({ a: 1 }, { action: "replace", payload: { value: { b: 2 } } })).toEqual({ b: 2 });
      expect(objFn({ a: 1 }, { action: "update", payload: { value: { b: 2 } } })).toEqual({ a: 1, b: 2 });

      const boolFn = new Function("return " + REDUCER_CODE_PRESETS.boolean)();
      expect(boolFn(false, { action: "replace", payload: { value: true } })).toBe(true);
      expect(boolFn(true, { action: "toggle" })).toBe(false);
    });

    it("suggests boolean toggle with replace action for boolean channels", () => {
      const boolCode = getSuggestedReducerCodeForChannelType("boolean");
      expect(boolCode).toBe(REDUCER_CODE_PRESETS.boolean);
      expect(boolCode).toContain('action === "replace"');
      expect(boolCode).toContain('action === "toggle"');
    });
  });

  describe("Built-in Reducers Catalog", () => {
    it("has 5 standard built-in reducers", () => {
      expect(BUILT_IN_REDUCERS).toHaveLength(5);
      const names = BUILT_IN_REDUCERS.map((r) => r.name);
      expect(names).toContain("replace");
      expect(names).toContain("add_messages");
      expect(names).toContain("append");
      expect(names).toContain("concat_array");
      expect(names).toContain("merge_object");
    });
  });

  describe("isReducerCodeCompatibleWithType", () => {
    it("detects string reducer code is incompatible with number channels", () => {
      const stringCode = REDUCER_CODE_PRESETS.string;
      expect(isReducerCodeCompatibleWithType(stringCode, "number")).toBe(false);
    });

    it("detects number reducer code is compatible with number channels", () => {
      const numberCode = REDUCER_CODE_PRESETS.number;
      expect(isReducerCodeCompatibleWithType(numberCode, "number")).toBe(true);
    });

    it("executes number reducer correctly without string coercion", () => {
      // Evaluate the generated number reducer function
      const fn = new Function("return " + REDUCER_CODE_PRESETS.number)();

      // Default set: passes raw number or object value
      expect(fn(0, 5)).toBe(5);
      expect(fn(5, { value: 42 })).toBe(42);

      // Replace / set action
      expect(fn(10, { action: "replace", value: 99 })).toBe(99);
      expect(fn(10, { action: "set", value: 100 })).toBe(100);

      // Increment / add action
      expect(fn(10, { action: "increment", amount: 3 })).toBe(13);
      expect(fn(10, { action: "add", value: 5 })).toBe(15);

      // Decrement / subtract action
      expect(fn(10, { action: "decrement", amount: 2 })).toBe(8);
      expect(fn(10, { action: "subtract", value: 4 })).toBe(6);

      // Reset / clear action
      expect(fn(10, { action: "reset" })).toBe(0);
      expect(fn(10, { action: "clear" })).toBe(0);
    });
  });

  describe("generateSchemaAwareReducerCode", () => {
    it("generates type-safe reducer for interface { id: string; name: string }", () => {
      const customType = {
        id: "type-user-1",
        name: "User",
        kind: "interface" as const,
        fields: [
          { id: "f1", name: "id", type: "string" },
          { id: "f2", name: "name", type: "string" },
        ],
      };

      const code = generateSchemaAwareReducerCode(customType);
      expect(code).toContain('id: ""');
      expect(code).toContain('name: ""');
      expect(code).toContain('action === "reset"');
      expect(code).toContain('action === "replace"');
      expect(code).toContain("Object.is(Reflect.get(");

      // Evaluate the generated reducer
      const fn = new Function("return " + code)();

      // 1. Initial state returns valid typed structure, never raw {}
      expect(fn(undefined, {})).toEqual({ id: "", name: "" });

      // 2. Partial updates merge cleanly
      const step1 = fn(undefined, { name: "Alice" });
      expect(step1).toEqual({ id: "", name: "Alice" });

      const step2 = fn(step1, { id: "user_1" });
      expect(step2).toEqual({ id: "user_1", name: "Alice" });

      // 3. Replace action overwrites and ensures missing fields get initial defaults
      const step3 = fn(step2, { action: "replace", value: { name: "Bob" } });
      expect(step3).toEqual({ id: "", name: "Bob" });

      // 4. Direct action envelope does NOT leak internal action property into the state
      const step4 = fn(step3, { action: "replace", id: "user_2", name: "Charlie" });
      expect(step4).toEqual({ id: "user_2", name: "Charlie" });
      expect((step4 as Record<string, unknown>).action).toBeUndefined();

      // 5. Reset action cleanly restores initial typed fields
      const step5 = fn(step4, { action: "reset" });
      expect(step5).toEqual({ id: "", name: "" });

      // 6. Action aliases (set, update, patch, clear)
      expect(fn(step4, { action: "update", value: { name: "Updated" } })).toEqual({
        id: "user_2",
        name: "Updated",
      });
      expect(fn(step4, { action: "patch", value: { id: "patched_id" } })).toEqual({
        id: "patched_id",
        name: "Charlie",
      });
      expect(fn(step4, { action: "clear" })).toEqual({ id: "", name: "" });
    });

    it("parses fields from raw TypeScript interface code when fields array is empty", () => {
      const rawType = {
        id: "type-user-raw",
        name: "Profile",
        kind: "interface" as const,
        rawCode: `interface Profile {
          id: string;
          name: string;
          score?: number;
        }`,
      };

      const code = generateSchemaAwareReducerCode(rawType);
      expect(code).toContain('id: ""');
      expect(code).toContain('name: ""');
      expect(code).toContain("score: undefined");

      const fn = new Function("return " + code)();
      const res = fn(undefined, { id: "p1", name: "User 1", score: 100 });
      expect(res).toEqual({ id: "p1", name: "User 1", score: 100 });
    });

    it("suggests schema-aware reducer when customTypeSchema is passed to getSuggestedReducerCodeForChannelType", () => {
      const customType = {
        id: "type-user-2",
        name: "User",
        kind: "interface" as const,
        fields: [
          { id: "f1", name: "id", type: "string" },
          { id: "f2", name: "name", type: "string" },
        ],
      };

      const code = getSuggestedReducerCodeForChannelType("object", customType);
      expect(code).toContain('id: ""');
      expect(code).toContain('name: ""');
      expect(code).toContain("Initial shape guaranteed by type schema for User");
      expect(code).not.toEqual(REDUCER_CODE_PRESETS.object);

      // Without customTypeSchema, it falls back to generic object preset
      const genericCode = getSuggestedReducerCodeForChannelType("object");
      expect(genericCode).toEqual(REDUCER_CODE_PRESETS.object);

      // Both schema-aware reducer and generic preset are compatible with object channel type
      expect(
        isReducerCodeCompatibleWithType(REDUCER_CODE_PRESETS.object, "object"),
      ).toBe(true);
      expect(
        isReducerCodeCompatibleWithType(code, "object"),
      ).toBe(true);
    });

    it("resolves BaseMessage from ArchitectureView package TypesNode and includes append action for messages", () => {
      const baseMessageType: CustomTypeItem = {
        id: "type-lg-msg-base-lg-1",
        name: "BaseMessage",
        kind: "interface",
        packageSource: "@workspace/langgraph-agent",
        fields: [
          { id: "f-msg-id", name: "id", type: "string" },
          { id: "f-msg-content", name: "content", type: "string" },
        ],
      };

      const availableTypes = collectLangGraphAvailableTypes([], [
        {
          id: "types-langgraph-lg-1",
          type: "types",
          data: {
            isPackageNode: true,
            isLangGraphPackage: true,
            packageName: "@workspace/langgraph-agent",
            types: [baseMessageType],
          },
        },
      ]);

      expect(availableTypes.map((t) => t.name)).toContain("BaseMessage");

      const code = getSuggestedReducerCodeForChannelType(
        "messages",
        baseMessageType,
      );
      expect(code).toContain("Array reducer for BaseMessage[]");
      expect(code).toContain('action === "append" || action === "add"');
      expect(isReducerCodeCompatibleWithType(code, "messages")).toBe(true);

      const resolved = resolveChannelReducerInfo(
        {
          key: "messages",
          type: "messages",
          reducer: "add_messages",
        },
        [],
        availableTypes,
      );
      expect(resolved?.actions.some((a) => a.action === "append")).toBe(true);

      const exec = executeReducer("custom", code, [], {
        action: "append",
        payload: { value: { role: "user", content: "hi" } },
      });
      expect(exec.success).toBe(true);
      const nextList = exec.result as HumanMessage[];
      expect(nextList).toHaveLength(1);
      expect(nextList[0]).toBeInstanceOf(HumanMessage);
      expect(nextList[0]?.content).toBe("hi");
    });

    it("coerces user, system, and assistant messages into HumanMessage, SystemMessage, and AIMessage instances via executeReducer", () => {
      const exec1 = executeReducer(
        "custom",
        REDUCER_CODE_PRESETS.chat,
        [],
        [
          { role: "system", content: "You are helpful." },
          { role: "user", content: "Hello!" },
          { role: "assistant", content: "Hi there!" },
        ],
      );
      expect(exec1.success).toBe(true);
      const msgs = exec1.result as unknown[];
      expect(msgs).toHaveLength(3);
      expect(msgs[0]).toBeInstanceOf(SystemMessage);
      expect(msgs[1]).toBeInstanceOf(HumanMessage);
      expect(msgs[2]).toBeInstanceOf(AIMessage);

      const exec2 = executeReducer(
        "custom",
        REDUCER_CODE_PRESETS.chat,
        msgs,
        { action: "append", value: "Follow-up question" },
      );
      expect(exec2.success).toBe(true);
      const msgs2 = exec2.result as unknown[];
      expect(msgs2).toHaveLength(4);
      expect(msgs2[3]).toBeInstanceOf(HumanMessage);

      const exec3 = executeReducer(
        "custom",
        REDUCER_CODE_PRESETS.chat,
        msgs2,
        { action: "addUserMessage", payload: { content: "User question from string input" } },
      );
      expect(exec3.success).toBe(true);
      const msgs3 = Array.isArray(exec3.result) ? exec3.result : [];
      expect(msgs3).toHaveLength(5);
      const uMsg = msgs3[4];
      expect(uMsg).toBeInstanceOf(HumanMessage);
      if (uMsg instanceof HumanMessage) {
        expect(uMsg.content).toBe("User question from string input");
        expect(typeof uMsg.id).toBe("string");
      }

      const exec4 = executeReducer(
        "custom",
        REDUCER_CODE_PRESETS.chat,
        msgs3,
        { action: "addAssistantMessage", payload: { content: "Assistant reply" } },
      );
      expect(exec4.success).toBe(true);
      const msgs4 = Array.isArray(exec4.result) ? exec4.result : [];
      expect(msgs4).toHaveLength(6);
      const aMsg = msgs4[5];
      expect(aMsg).toBeInstanceOf(AIMessage);
      if (aMsg instanceof AIMessage) {
        expect(aMsg.content).toBe("Assistant reply");
      }

      const exec5 = executeReducer(
        "custom",
        REDUCER_CODE_PRESETS.chat,
        msgs4,
        { action: "addSystemMessage", payload: { content: "System rule" } },
      );
      expect(exec5.success).toBe(true);
      const msgs5 = Array.isArray(exec5.result) ? exec5.result : [];
      expect(msgs5).toHaveLength(7);
      const sMsg = msgs5[6];
      expect(sMsg).toBeInstanceOf(SystemMessage);
      if (sMsg instanceof SystemMessage) {
        expect(sMsg.content).toBe("System rule");
      }
    });
  });
});

